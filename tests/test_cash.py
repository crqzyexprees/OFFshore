"""Cash Purchases: Spending that appears on no Statement, entered by hand."""

import pytest

from backend import ledger
from backend.ledger import LedgerError, NewCashPurchase


def lunch(**kw):
    return NewCashPurchase(**{"date": "2026-11-05", "description": "Food truck", "category": "Dining",
                              "amount_cents": 1250, **kw})


def test_a_cash_purchase_counts_as_spending_and_against_its_budget(conn):
    cash = ledger.add_cash_purchase(conn, lunch())
    assert ledger.spending(conn, "2026-11").by_category == {"Dining": 1250}
    ledger.update_cash_purchase(conn, cash, lunch(amount_cents=2000, category="Groceries"))
    assert ledger.spending(conn, "2026-11").by_category == {"Groceries": 2000}
    assert [c["description"] for c in ledger.cash_purchases(conn, "2026-11")] == ["Food truck"]
    assert ledger.cash_purchases(conn, "2026-10") == []
    ledger.delete_cash_purchase(conn, cash)
    assert ledger.spending(conn, "2026-11").by_category == {}


@pytest.mark.parametrize("bad, message", [
    ({"amount_cents": 0}, "above zero"),
    ({"description": "  "}, "what it was for"),
    ({"category": "Snacks"}, "Unknown Category"),
    ({"date": "Nov 5"}, "date"),
])
def test_bad_cash_purchases_are_refused(conn, bad, message):
    with pytest.raises(LedgerError, match=message):
        ledger.add_cash_purchase(conn, lunch(**bad))


def test_editing_a_missing_one_is_not_found(conn):
    with pytest.raises(ledger.NotFound):
        ledger.update_cash_purchase(conn, 99, lunch())
