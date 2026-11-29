"""Reviewing a Statement before it's saved (statement_import.preview_statement
and import_statement's `review`)."""

import pytest

from backend import ledger
from backend.statement_import import ImportProblem, Review, import_statement, preview_statement
from tests.test_statement_import import add_account, statement

LINES = ("12/10 WHOLE FOODS 84.20", "12/12 MISREAD TOTAL LINE 999.99", "12/20 DELTA AIR 300.00")


def test_preview_stores_nothing(conn):
    add_account(conn)
    p = preview_statement(conn, statement(*LINES))
    assert [line.description for line in p.lines] == ["WHOLE FOODS", "MISREAD TOTAL LINE", "DELTA AIR"]
    assert p.replaces is None and p.lines[0].kind == "purchase" and p.lines[0].category == "Other"
    assert conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM statements").fetchone()[0] == 0


def test_review_leaves_out_lines_and_stores_choices_as_overrides(conn):
    add_account(conn)
    p = preview_statement(conn, statement(*LINES))
    result = import_statement(conn, statement(*LINES), review=Review(
        p.fingerprint, skip={1}, changes={0: ("purchase", "Groceries"), 2: ("purchase", "Other")}))
    assert result.imported == 2
    assert {"line": "2025-12-12 MISREAD TOTAL LINE", "reason": "left out when reviewed"} in result.rejected
    rows = {t["description"]: t for t in ledger.transactions(conn)}
    assert set(rows) == {"WHOLE FOODS", "DELTA AIR"}
    assert rows["WHOLE FOODS"]["category"] == "Groceries"
    # Unchanged from import's own choice, so no Override: a later model may still improve it.
    stored = conn.execute("SELECT override_category FROM transactions WHERE description = 'DELTA AIR'").fetchone()
    assert stored[0] is None


def test_a_kind_without_a_category_drops_the_category(conn):
    add_account(conn)
    p = preview_statement(conn, statement(*LINES))
    import_statement(conn, statement(*LINES), review=Review(p.fingerprint, changes={1: ("internal_transfer", "Shopping")}))
    row = conn.execute("SELECT override_kind, override_category FROM transactions WHERE description LIKE 'MISREAD%'").fetchone()
    assert tuple(row) == ("internal_transfer", None)


def test_reimport_preview_shows_carried_overrides_and_review_can_change_them(conn):
    add_account(conn)
    import_statement(conn, statement(*LINES))
    whole_foods = next(t for t in ledger.transactions(conn) if t["description"] == "WHOLE FOODS")
    ledger.set_override(conn, whole_foods["id"], kind=None, category="Groceries")

    p = preview_statement(conn, statement(*LINES))
    assert p.replaces is not None and p.replaces["file_name"] == "statement.pdf"
    assert (p.lines[0].category, p.lines[0].edited) == ("Groceries", True)
    assert p.overlaps == []  # the Statement being replaced doesn't overlap itself

    import_statement(conn, statement(*LINES), review=Review(p.fingerprint, changes={0: ("purchase", "Dining")}))
    assert next(t for t in ledger.transactions(conn) if t["description"] == "WHOLE FOODS")["category"] == "Dining"


def test_unreviewed_reimport_still_carries_overrides(conn):
    add_account(conn)
    import_statement(conn, statement(*LINES))
    tx = next(t for t in ledger.transactions(conn) if t["description"] == "DELTA AIR")
    ledger.set_override(conn, tx["id"], kind=None, category="Travel")
    import_statement(conn, statement(*LINES))
    assert next(t for t in ledger.transactions(conn) if t["description"] == "DELTA AIR")["category"] == "Travel"


def test_review_refuses_a_different_file_or_nothing_left(conn):
    add_account(conn)
    p = preview_statement(conn, statement(*LINES))
    with pytest.raises(ImportProblem, match="reads differently"):
        import_statement(conn, statement(*LINES[:2]), review=Review(p.fingerprint))
    with pytest.raises(ImportProblem, match="Every line"):
        import_statement(conn, statement(*LINES), review=Review(p.fingerprint, skip={0, 1, 2}))
    with pytest.raises(ImportProblem, match="Unknown Category"):
        import_statement(conn, statement(*LINES), review=Review(p.fingerprint, changes={0: ("purchase", "Yachts")}))
    assert conn.execute("SELECT COUNT(*) FROM statements").fetchone()[0] == 0
