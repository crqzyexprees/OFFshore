"""The Monthly report: one month's Spending, Budgets and Balances, as a PDF to
read or print, or as a CSV for a spreadsheet.

The PDF is written by hand (text, lines and filled boxes in the standard
Helvetica fonts) so the app needs no PDF library to make one."""

import csv
import io
import sqlite3
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from backend import ledger, sharing
from backend.backup import write_private

# ── What the report says ────────────────────────────────────────────────────


@dataclass
class BudgetRow:
    category: str
    budget_cents: int
    spent_cents: int


@dataclass
class Item:
    date: str
    description: str
    category: str
    cents: int
    source: str  # the Account, "Cash", or "Shared"


@dataclass
class Report:
    month: str
    spending: dict[str, int]
    previous_total: int
    withdrawn_cents: int
    budgets: list[BudgetRow]
    items: list[Item]
    owed_to_you: int
    you_owe: int

    @property
    def total(self) -> int:
        return sum(self.spending.values())


def _previous(month: str) -> str:
    year, m = map(int, month.split("-"))
    return f"{year - 1}-12" if m == 1 else f"{year}-{m - 1:02d}"


def report(conn: sqlite3.Connection, month: str) -> Report:
    if not ledger._MONTH.match(month):
        raise ledger.LedgerError("Choose a month as YYYY-MM.")
    spent = ledger.spending(conn, month)
    previous = ledger.spending(conn, _previous(month))
    budgets = [
        BudgetRow(category, cents, spent.by_category.get(category, 0))
        for category, cents in sorted(ledger.budgets(conn, month).items())
    ]
    items = [
        Item(r["date"], r["description"] or "", r["category"], r["cents"], r["source"])
        for r in conn.execute(
            """SELECT i.date, i.category, i.cents,
                      COALESCE(t.description, e.description, c.description) AS description,
                      CASE WHEN i.cash_id IS NOT NULL THEN 'Cash'
                           WHEN i.transaction_id IS NOT NULL AND i.expense_id IS NOT NULL THEN a.name || ' (shared)'
                           WHEN i.transaction_id IS NOT NULL THEN a.name
                           ELSE 'Shared' END AS source
               FROM spending_items i
               LEFT JOIN transactions t ON t.id = i.transaction_id
               LEFT JOIN accounts a ON a.id = t.account_id
               LEFT JOIN shared_expenses e ON e.id = i.expense_id
               LEFT JOIN cash_purchases c ON c.id = i.cash_id
               WHERE strftime('%Y-%m', i.date) = ?
               ORDER BY i.date, description""",
            (month,),
        )
    ]
    balances = [p["balance_cents"] for p in sharing.people(conn)]
    return Report(
        month=month,
        spending=spent.by_category,
        previous_total=sum(previous.by_category.values()),
        withdrawn_cents=spent.withdrawn_cents,
        budgets=budgets,
        items=items,
        owed_to_you=sum(b for b in balances if b > 0),
        you_owe=-sum(b for b in balances if b < 0),
    )


def money(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    return f"{sign}${abs(cents) / 100:,.2f}"


def month_name(month: str) -> str:
    return date.fromisoformat(f"{month}-01").strftime("%B %Y")


def change_line(r: Report) -> str:
    before = month_name(_previous(r.month))
    if r.previous_total <= 0:
        return f"Nothing in {before} to compare with."
    pct = (r.total - r.previous_total) / r.previous_total * 100
    return f"{'Up' if pct > 0 else 'Down'} {abs(pct):.1f}% from {before} ({money(r.previous_total)})."


# ── CSV ─────────────────────────────────────────────────────────────────────


def report_csv(r: Report) -> bytes:
    """One table: Budget rows first, then each item that counted as Spending."""
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["Section", "Date", "Description", "Category", "Amount", "Budget", "Left", "From"])
    for b in r.budgets:
        w.writerow(["Budget", "", "", b.category, f"{b.spent_cents / 100:.2f}",
                    f"{b.budget_cents / 100:.2f}", f"{(b.budget_cents - b.spent_cents) / 100:.2f}", ""])
    for category, cents in r.spending.items():
        w.writerow(["Category total", "", "", category, f"{cents / 100:.2f}", "", "", ""])
    for i in r.items:
        w.writerow(["Spending", i.date, i.description, i.category, f"{i.cents / 100:.2f}", "", "", i.source])
    return ("﻿" + out.getvalue()).encode("utf-8")


# ── PDF ─────────────────────────────────────────────────────────────────────

PAGE_W, PAGE_H, MARGIN = 612, 792, 48  # US Letter, in points
INK, MUTED, FAINT = (0.11, 0.1, 0.09), (0.42, 0.4, 0.37), (0.85, 0.83, 0.8)
RED, AMBER, GREEN = (0.78, 0.12, 0.12), (0.85, 0.55, 0.05), (0.02, 0.47, 0.34)

# Helvetica advance widths (per 1000 em) for the characters in amounts, so
# they can be right-aligned exactly; other text uses an average width.
_WIDTHS = {**{d: 556 for d in "0123456789"}, "$": 556, ",": 278, ".": 278, "-": 333, "%": 889, " ": 278}


def _width(text: str, size: float) -> float:
    return sum(_WIDTHS.get(ch, 520) for ch in text) * size / 1000


def _fit(text: str, size: float, width: float) -> str:
    if _width(text, size) <= width:
        return text
    while text and _width(text + "...", size) > width:
        text = text[:-1]
    return text.rstrip() + "..."


def _pdf_string(text: str) -> bytes:
    raw = text.encode("cp1252", "replace")  # WinAnsiEncoding
    return b"(" + raw.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)") + b")"


class _Pdf:
    def __init__(self):
        self.pages: list[list[bytes]] = []
        self.new_page()

    def new_page(self):
        self.pages.append([])
        self.y = PAGE_H - MARGIN

    def _op(self, line: str | bytes):
        self.pages[-1].append(line.encode("latin-1") if isinstance(line, str) else line)

    def text(self, x, y, text, size=10, bold=False, color=INK, right=False):
        if right:
            x -= _width(text, size)
        font = "F2" if bold else "F1"
        self._op(f"BT /{font} {size} Tf {color[0]} {color[1]} {color[2]} rg {x:.2f} {y:.2f} Td ".encode() + _pdf_string(text) + b" Tj ET")

    def line(self, x1, y1, x2, y2, color=FAINT, width=0.6):
        self._op(f"{color[0]} {color[1]} {color[2]} RG {width} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S")

    def box(self, x, y, w, h, color):
        self._op(f"{color[0]} {color[1]} {color[2]} rg {x:.2f} {y:.2f} {w:.2f} {h:.2f} re f")

    def need(self, height: float):
        """Starts a new page unless `height` more points fit on this one."""
        if self.y - height < MARGIN + 20:
            self.new_page()

    def build(self, footer: str) -> bytes:
        objects = [b"<< /Type /Catalog /Pages 2 0 R >>", None,
                   b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
                   b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"]
        kids = []
        for n, ops in enumerate(self.pages, 1):
            label = f"{footer}  ·  Page {n} of {len(self.pages)}"
            ops = [*ops, b"BT /F1 8 Tf 0.42 0.4 0.37 rg " + f"{MARGIN} {MARGIN - 16} Td ".encode() + _pdf_string(label) + b" Tj ET"]
            stream = b"\n".join(ops)
            objects.append(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
            objects.append(
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W} {PAGE_H}] "
                f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {len(objects)} 0 R >>".encode()
            )
            kids.append(f"{len(objects)} 0 R")
        objects[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>".encode()

        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = []
        for n, body in enumerate(objects, 1):
            offsets.append(len(out))
            out += f"{n} 0 obj\n".encode() + body + b"\nendobj\n"
        xref = len(out)
        out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
        out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
        out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
        return bytes(out)


def report_pdf(r: Report, made: date | None = None) -> bytes:
    made = made or date.today()
    pdf = _Pdf()
    left, right = MARGIN, PAGE_W - MARGIN

    pdf.text(left, pdf.y, f"SplitLens report: {month_name(r.month)}", size=18, bold=True)
    pdf.y -= 16
    pdf.text(left, pdf.y, "Spending is Purchases and Cash Purchases minus Refunds, counting only your share of shared expenses.",
             size=8.5, color=MUTED)
    pdf.y -= 30

    # Summary: two columns of label / value pairs.
    over = [b for b in r.budgets if b.spent_cents > b.budget_cents]
    pairs = [
        ("Spending", money(r.total), INK),
        ("Budgets", (f"{len(over)} over" if over else "None over") if r.budgets else "None set", RED if over else INK),
        ("Owed to you", money(r.owed_to_you), GREEN if r.owed_to_you else INK),
        ("You owe", money(r.you_owe), RED if r.you_owe else INK),
    ]
    col = (right - left) / 4
    for n, (label, value, color) in enumerate(pairs):
        x = left + n * col
        pdf.text(x, pdf.y, label, size=8.5, color=MUTED)
        pdf.text(x, pdf.y - 18, value, size=14, bold=True, color=color)
    pdf.y -= 36
    pdf.text(left, pdf.y, change_line(r) + (f"  Cash withdrawn: {money(r.withdrawn_cents)}." if r.withdrawn_cents else ""),
             size=9, color=MUTED)
    pdf.y -= 28

    def heading(title: str, columns: list[tuple[str, float, bool]]):
        pdf.need(48)
        pdf.text(left, pdf.y, title, size=12, bold=True)
        pdf.y -= 18
        for name, x, align_right in columns:
            pdf.text(x, pdf.y, name, size=8, color=MUTED, right=align_right)
        pdf.y -= 6
        pdf.line(left, pdf.y, right, pdf.y)
        pdf.y -= 13

    def row_gap():
        pdf.y -= 15

    if r.budgets:
        cols = [("Category", left, False), ("Budget", left + 190, True), ("Spent", left + 270, True),
                ("Left", left + 360, True), ("", 0, False)]
        heading("Budgets", cols)
        for b in r.budgets:
            pdf.need(15)
            share = max(0, b.spent_cents) / b.budget_cents
            pdf.text(left, pdf.y, b.category, size=9.5)
            pdf.text(left + 190, pdf.y, money(b.budget_cents), size=9.5, right=True)
            pdf.text(left + 270, pdf.y, money(b.spent_cents), size=9.5, right=True)
            left_cents = b.budget_cents - b.spent_cents
            pdf.text(left + 360, pdf.y, money(left_cents) if left_cents >= 0 else f"{money(-left_cents)} over",
                     size=9.5, right=True, color=RED if left_cents < 0 else INK)
            bar_x, bar_w = left + 380, right - left - 380
            pdf.box(bar_x, pdf.y, bar_w, 4, FAINT)
            pdf.box(bar_x, pdf.y, bar_w * min(share, 1), 4, RED if share > 1 else AMBER if share >= 0.9 else MUTED)
            row_gap()
        pdf.y -= 14

    if r.spending:
        heading("Spending by category", [("Category", left, False), ("Amount", left + 270, True), ("Share", left + 360, True)])
        for category, cents in r.spending.items():
            pdf.need(15)
            pdf.text(left, pdf.y, category, size=9.5)
            pdf.text(left + 270, pdf.y, money(cents), size=9.5, right=True, color=GREEN if cents < 0 else INK)
            if r.total > 0 and cents > 0:
                pdf.text(left + 360, pdf.y, f"{cents / r.total * 100:.0f}%", size=9.5, right=True, color=MUTED)
            row_gap()
        pdf.text(left, pdf.y, "Total", size=9.5, bold=True)
        pdf.text(left + 270, pdf.y, money(r.total), size=9.5, bold=True, right=True)
        pdf.y -= 28

    columns = [("Date", left, False), ("Description", left + 50, False), ("Category", left + 245, False),
               ("From", left + 335, False), ("Amount", right, True)]
    heading("Everything that counted", columns)
    if not r.items:
        pdf.text(left, pdf.y, f"Nothing counted as Spending in {month_name(r.month)}.", size=9.5, color=MUTED)
    for i in r.items:
        if pdf.y - 15 < MARGIN + 20:
            pdf.new_page()
            heading("Everything that counted (continued)", columns)
        pdf.text(left, pdf.y, date.fromisoformat(i.date).strftime("%b %d"), size=9, color=MUTED)
        pdf.text(left + 50, pdf.y, _fit(i.description, 9, 185), size=9)
        pdf.text(left + 245, pdf.y, _fit(i.category, 9, 85), size=9)
        pdf.text(left + 335, pdf.y, _fit(i.source, 9, 125), size=9, color=MUTED)
        pdf.text(right, pdf.y, money(i.cents), size=9, right=True, color=GREEN if i.cents < 0 else INK)
        row_gap()

    return pdf.build(f"SplitLens · {month_name(r.month)} · made {made.strftime('%b %d, %Y')}")


def save_report(conn: sqlite3.Connection, month: str, kind: str, directory: Path) -> Path:
    """Writes the month's report ("pdf" or "csv"), readable only by its owner, and returns where."""
    if kind not in ("pdf", "csv"):
        raise ledger.LedgerError("A report is a PDF or a CSV.")
    r = report(conn, month)
    data = report_pdf(r) if kind == "pdf" else report_csv(r)
    path = directory / f"splitlens-report-{month}.{kind}"
    n = 1
    while path.exists():  # keep earlier copies; they may have been sent to someone
        n += 1
        path = directory / f"splitlens-report-{month}-{n}.{kind}"
    write_private(path, data)
    return path

