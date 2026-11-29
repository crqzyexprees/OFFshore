"""Statement import: turns a Document into a stored Statement and its Transactions.

One call does everything a Statement needs before it can be trusted: match its
Account, find its billing period, validate each row, decide each Transaction's
kind and Category, and store it, replacing an earlier import of the same
period while carrying its Overrides over (docs/adr/0005).
"""

import hashlib
import json
import sqlite3
from collections import defaultdict
from dataclasses import asdict, dataclass, field
from datetime import date

from backend.ledger import known_purchases, unit_of_work
from backend.prediction import CategoryPredictor, NoModel
from backend.prediction.refunds import follow_purchases
from backend.statement_import.document import Document, Page, read_pdf
from backend.statement_import.exports import Export, ExportRow, is_export, read_export
from backend.statement_import.kinds import OtherAccounts, decide_kind
from backend.statement_import.reading import (
    _EARLIEST_BEFORE_PERIOD, _LATEST_AFTER_PERIOD, BANKS, Row, detect_bank, find_last_four, find_period, read_rows,
)
from backend.vocabulary import CATEGORIES, FALLBACK_CATEGORY, KINDS, has_category

__all__ = [
    "BANKS", "Document", "Page", "read_pdf", "Export", "ExportRow", "is_export", "read_export",
    "import_statement", "preview_statement", "Preview", "Review",
    "ImportResult", "ImportProblem", "NeedsAccount", "NeedsPeriod",
    "AccountMismatch", "NoTransactions", "PROBLEMS",
]


class ImportProblem(Exception):
    """The Statement can't be imported as asked. Nothing was stored.

    Each kind of problem declares the fields it carries in FIELDS; the UI's
    `ImportProblem` union (src/lib/db.ts) mirrors them, and a test keeps the
    two in step.
    """

    code = "import_failed"
    FIELDS: tuple[str, ...] = ()

    def __init__(self, message: str, **fields):
        if set(fields) != set(self.FIELDS):
            raise TypeError(f"{type(self).__name__} takes {self.FIELDS}, got {tuple(fields)}")
        super().__init__(message)
        self.fields = fields

    def to_json(self) -> dict:
        return {"problem": self.code, "message": str(self), **self.fields}


class NeedsAccount(ImportProblem):
    code = "needs_account"
    FIELDS = ("bank", "last_four")


class NeedsPeriod(ImportProblem):
    code = "needs_period"
    FIELDS = ("account_id",)


class AccountMismatch(ImportProblem):
    code = "account_mismatch"
    FIELDS = ("bank", "last_four")


class NoTransactions(ImportProblem):
    code = "no_transactions"
    FIELDS = ("rejected",)


PROBLEMS = (ImportProblem, NeedsAccount, NeedsPeriod, AccountMismatch, NoTransactions)


@dataclass
class UnmatchedOverride:
    """An Override from the replaced Statement with no matching Transaction."""

    date: str
    description: str
    amount_cents: int
    direction: str
    override_kind: str | None
    override_category: str | None


@dataclass
class UnmatchedLink:
    """A Shared Expense whose Linked Purchase isn't in the new import, so it
    was unlinked and is Unlinked again (docs/adr/0007)."""

    expense_id: int
    expense_description: str
    date: str
    description: str
    amount_cents: int


@dataclass
class Overlap:
    """Days this Statement shares with another of the Account's Statements
    whose billing period differs; Transactions on them may count twice."""
    statement_id: int
    file_name: str
    period_start: str
    period_end: str
    overlap_start: str
    overlap_end: str


@dataclass
class ImportResult:
    statement_id: int
    account_id: int
    bank: str | None
    period_start: date
    period_end: date
    imported: int
    replaced: bool
    rejected: list[dict] = field(default_factory=list)
    unmatched_overrides: list[UnmatchedOverride] = field(default_factory=list)
    unmatched_links: list[UnmatchedLink] = field(default_factory=list)
    overlaps: list[Overlap] = field(default_factory=list)

    def to_json(self) -> dict:
        return {
            **asdict(self),
            "period_start": self.period_start.isoformat(),
            "period_end": self.period_end.isoformat(),
        }


def _read(
    conn: sqlite3.Connection,
    document: Document | Export,
    *,
    account_id: int | None = None,
    period: tuple[date, date] | None = None,
    predictor: CategoryPredictor = NoModel(),
) -> "_Reading":
    exported = isinstance(document, Export)
    bank = document.bank if exported else detect_bank(document)
    last_four = document.last_four if exported else find_last_four(document)
    account = _resolve_account(conn, account_id, bank, last_four)

    period = period or (document.period if exported else find_period(document))
    if period is None:
        raise NeedsPeriod(
            "The billing period isn't printed in a form we recognise. Enter it to continue.",
            account_id=account["id"],
        )
    start, end = period
    if start > end:
        raise ImportProblem("The billing period ends before it starts.")

    others = _other_accounts(conn, account["id"])
    if exported:
        rows, rejected = _export_rows(document, period, account["kind"])
    else:
        rows, rejected = read_rows(document, period, account["kind"])
    kinds = [decide_kind(row.description, row.direction, account["kind"], others) for row in rows]
    categorized = [(row.description, row.cents, kind, row.date) for row, kind in zip(rows, kinds) if has_category(kind)]
    predictions = iter(follow_purchases(categorized, predictor.predict_many(categorized), known_purchases(conn)))
    transactions = [
        (row.date.isoformat(), row.description, row.cents, row.direction, kind,
         *(next(predictions) if has_category(kind) else (None, None)))
        for row, kind in zip(rows, kinds)
    ]

    if not transactions:
        raise NoTransactions(
            "No Transactions were found in this Statement. Nothing was imported.",
            rejected=rejected,
        )
    return _Reading(account, bank, start, end, transactions, rejected)

def import_statement(
    conn: sqlite3.Connection,
    document: Document | Export,
    *,
    account_id: int | None = None,
    period: tuple[date, date] | None = None,
    predictor: CategoryPredictor = NoModel(),
    review: "Review | None" = None,
) -> ImportResult:
    """Reads and stores a Statement. With `review` (from a Preview the user
    went through), lines are left out or given the kind and Category chosen."""
    r = _read(conn, document, account_id=account_id, period=period, predictor=predictor)
    account, bank, start, end, transactions, rejected = r.account, r.bank, r.start, r.end, r.transactions, r.rejected
    chosen = None
    if review is not None:
        if review.fingerprint != fingerprint(transactions):
            raise ImportProblem("The file reads differently than when you reviewed it. Upload it again.")
        kept = [i for i in range(len(transactions)) if i not in review.skip]
        if not kept:
            raise ImportProblem("Every line was left out, so there's nothing to import.")
        chosen = [_override(transactions[i], review.changes.get(i)) for i in kept]
        rejected = rejected + [
            {"line": f"{transactions[i][0]} {transactions[i][1]}", "reason": "left out when reviewed"}
            for i in sorted(review.skip)
        ]
        transactions = [transactions[i] for i in kept]

    statement_id, replaced, unmatched, unlinked = _store(
        conn, account["id"], start, end, document.file_name, transactions, chosen
    )
    return ImportResult(
        statement_id=statement_id,
        account_id=account["id"],
        bank=bank,
        period_start=start,
        period_end=end,
        imported=len(transactions),
        replaced=replaced,
        rejected=rejected,
        unmatched_overrides=unmatched,
        unmatched_links=unlinked,
        overlaps=overlaps(conn, account["id"], start, end, statement_id),
    )


@dataclass
class _Reading:
    account: sqlite3.Row
    bank: str | None
    start: date
    end: date
    transactions: list[tuple]  # (date, description, cents, direction, kind, category, confidence)
    rejected: list[dict]


@dataclass
class Review:
    """What the user decided while reviewing a Preview: lines (by position)
    to leave out, and the kind and Category to give others."""
    fingerprint: str
    skip: set[int] = field(default_factory=set)
    changes: dict[int, tuple[str, str | None]] = field(default_factory=dict)


@dataclass
class PreviewLine:
    date: str
    description: str
    amount_cents: int
    direction: str
    kind: str  # as it will be stored: an earlier Override of this line wins over import's choice
    category: str | None
    confidence: float | None
    edited: bool  # kind or Category comes from an earlier Override


@dataclass
class Preview:
    """A Statement read but not stored, for the user to check first."""
    account_id: int
    bank: str | None
    period_start: str
    period_end: str
    lines: list[PreviewLine]
    rejected: list[dict]
    replaces: dict | None  # the stored Statement with this period, which saving replaces
    overlaps: list[Overlap]
    fingerprint: str

    def to_json(self) -> dict:
        return asdict(self)


def fingerprint(transactions: list[tuple]) -> str:
    """Identifies the lines read, so a review is applied to the lines it was made on."""
    rows = [list(t[:4]) for t in transactions]
    return hashlib.sha256(json.dumps(rows).encode()).hexdigest()[:16]


def _carried_overrides(conn, statement_id: int) -> defaultdict:
    """The Overrides on a stored Statement's Transactions, by line, to carry over."""
    overrides = defaultdict(list)
    for r in conn.execute(
        """SELECT date, description, amount_cents, direction, override_kind, override_category
           FROM transactions WHERE statement_id = ?
             AND (override_kind IS NOT NULL OR override_category IS NOT NULL) ORDER BY id""",
        (statement_id,),
    ):
        key = (r["date"], r["description"], r["amount_cents"], r["direction"])
        overrides[key].append((r["override_kind"], r["override_category"]))
    return overrides


def _override(transaction: tuple, change: tuple[str, str | None] | None) -> tuple[str | None, str | None]:
    """The Override for a reviewed line: only what differs from import's own choice."""
    _, _, _, _, kind, category, _ = transaction
    if change is None:
        return (None, None)
    new_kind, new_category = change
    if new_kind not in KINDS:
        raise ImportProblem(f"Unknown kind: {new_kind}")
    if not has_category(new_kind):
        new_category = None
    elif new_category not in CATEGORIES:
        raise ImportProblem(f"Unknown Category: {new_category}")
    return (new_kind if new_kind != kind else None,
            new_category if new_category is not None and new_category != category else None)


def preview_statement(
    conn: sqlite3.Connection,
    document: Document | Export,
    *,
    account_id: int | None = None,
    period: tuple[date, date] | None = None,
    predictor: CategoryPredictor = NoModel(),
) -> Preview:
    """Everything import would store, without storing it."""
    r = _read(conn, document, account_id=account_id, period=period, predictor=predictor)
    old = conn.execute(
        "SELECT id, file_name, imported_at FROM statements WHERE account_id = ? AND period_start = ? AND period_end = ?",
        (r.account["id"], r.start.isoformat(), r.end.isoformat()),
    ).fetchone()
    carried = _carried_overrides(conn, old["id"]) if old else defaultdict(list)
    lines = []
    for when, description, cents, direction, kind, category, confidence in r.transactions:
        pending = carried.get((when, description, cents, direction))
        o_kind, o_category = pending.pop(0) if pending else (None, None)
        shown_kind = o_kind or kind
        shown_category = (o_category or category or FALLBACK_CATEGORY) if has_category(shown_kind) else None
        lines.append(PreviewLine(when, description, cents, direction, shown_kind, shown_category, confidence,
                                 bool(o_kind or o_category)))
    return Preview(
        account_id=r.account["id"],
        bank=r.bank,
        period_start=r.start.isoformat(),
        period_end=r.end.isoformat(),
        lines=lines,
        rejected=r.rejected,
        replaces=dict(old) if old else None,
        overlaps=overlaps(conn, r.account["id"], r.start, r.end, old["id"] if old else -1),
        fingerprint=fingerprint(r.transactions),
    )


def overlaps(conn, account_id: int, start: date, end: date, statement_id: int) -> list[Overlap]:
    """The Account's other Statements that cover any of start..end."""
    return [
        Overlap(r["id"], r["file_name"], r["period_start"], r["period_end"],
                max(r["period_start"], start.isoformat()), min(r["period_end"], end.isoformat()))
        for r in conn.execute(
            """SELECT id, file_name, period_start, period_end FROM statements
               WHERE account_id = ? AND id != ? AND period_start <= ? AND period_end >= ?
               ORDER BY period_start""",
            (account_id, statement_id, end.isoformat(), start.isoformat()),
        )
    ]


def _export_rows(export: Export, period, account_kind) -> tuple[list[Row], list[dict]]:
    """An Export's rows inside the billing period, with the same allowance for
    late-posting Transactions as a PDF; rows outside it belong to another
    Statement and are rejected so two Exports can't store them twice."""
    start, end = period
    earliest, latest = start - _EARLIEST_BEFORE_PERIOD, end + _LATEST_AFTER_PERIOD
    rows, rejected = [], list(export.rejected)
    for row, direction in zip(export.rows, export.directions(account_kind)):
        if earliest <= row.date <= latest:
            rows.append(Row(row.date, row.description, row.cents, direction))
        else:
            rejected.append({"line": row.source, "reason": f"date {row.date.isoformat()} is outside the billing period"})
    return rows, rejected


def _resolve_account(conn, account_id, bank, last_four) -> sqlite3.Row:
    detected = {"bank": bank, "last_four": last_four}
    if account_id is None:
        if last_four is None:
            raise NeedsAccount("Choose which Account this Statement belongs to.", **detected)
        matches = conn.execute(
            "SELECT * FROM accounts WHERE last_four = ? AND (? IS NULL OR bank IN (?, 'other'))",
            (last_four, bank, bank),
        ).fetchall()
        if len(matches) != 1:
            raise NeedsAccount("Choose which Account this Statement belongs to.", **detected)
        return matches[0]

    account = conn.execute("SELECT * FROM accounts WHERE id = ?", (account_id,)).fetchone()
    if account is None:
        raise ImportProblem("That Account doesn't exist.")
    if last_four and account["last_four"] and last_four != account["last_four"]:
        raise AccountMismatch(
            f"This Statement is for an account ending in {last_four}, "
            f"but {account['name']} ends in {account['last_four']}.",
            **detected,
        )
    if bank and account["bank"] not in (bank, "other"):
        raise AccountMismatch(
            f"This looks like a {BANKS[bank]} Statement, "
            f"but {account['name']} is a {BANKS.get(account['bank'], account['bank'])} Account.",
            **detected,
        )
    return account


def _other_accounts(conn, account_id: int) -> OtherAccounts:
    kinds = {r[0] for r in conn.execute("SELECT kind FROM accounts WHERE id != ?", (account_id,))}
    return OtherAccounts(bank="bank" in kinds, credit_card="credit_card" in kinds)


def _store(conn, account_id, start, end, file_name, transactions, chosen=None):
    """Store atomically, replacing an earlier import of the same period.
    Overrides and Links on the old Transactions carry over to the matching new
    ones; those that match nothing are returned, never dropped silently.
    `chosen` (from a review) gives each Transaction's Override instead."""
    with unit_of_work(conn):
        old = conn.execute(
            "SELECT id FROM statements WHERE account_id = ? AND period_start = ? AND period_end = ?",
            (account_id, start.isoformat(), end.isoformat()),
        ).fetchone()
        overrides = _carried_overrides(conn, old["id"]) if old else defaultdict(list)
        links = defaultdict(list)  # Shared Expenses Linked to the old Transactions (docs/adr/0007)
        if old:
            for r in conn.execute(
                """SELECT e.id, e.description AS expense_description,
                          t.date, t.description, t.amount_cents, t.direction
                   FROM shared_expenses e JOIN transactions t ON t.id = e.transaction_id
                   WHERE t.statement_id = ? ORDER BY e.id""",
                (old["id"],),
            ):
                links[(r["date"], r["description"], r["amount_cents"], r["direction"])].append(
                    (r["id"], r["expense_description"])
                )
            conn.execute("DELETE FROM statements WHERE id = ?", (old["id"],))

        statement_id = conn.execute(
            "INSERT INTO statements (account_id, period_start, period_end, file_name) VALUES (?, ?, ?, ?)",
            (account_id, start.isoformat(), end.isoformat(), file_name),
        ).lastrowid

        for n, (when, description, cents, direction, kind, category, confidence) in enumerate(transactions):
            # Identical Transactions (two $4.50 coffees) each take one Override.
            pending = overrides.get((when, description, cents, direction))
            override_kind, override_category = pending.pop(0) if pending else (None, None)
            if chosen is not None:  # the review showed the carried Override, so its choice replaces it
                override_kind, override_category = chosen[n]
            new_id = conn.execute(
                """INSERT INTO transactions
                   (statement_id, account_id, date, description, amount_cents, direction,
                    kind, category, category_confidence, override_kind, override_category)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (statement_id, account_id, when, description, cents, direction,
                 kind, category, confidence, override_kind, override_category),
            ).lastrowid
            linked = links.get((when, description, cents, direction))
            if linked:
                conn.execute("UPDATE shared_expenses SET transaction_id = ? WHERE id = ?", (new_id, linked.pop(0)[0]))

        unmatched = [
            UnmatchedOverride(*key, o_kind, o_category)
            for key, remaining in overrides.items()
            for o_kind, o_category in remaining
        ]
        # Their Transactions were deleted with the old Statement, so they're unlinked already.
        unlinked = [
            UnmatchedLink(expense_id, expense_description, when, description, cents)
            for (when, description, cents, _direction), remaining in links.items()
            for expense_id, expense_description in remaining
        ]
    return statement_id, old is not None, unmatched, unlinked
