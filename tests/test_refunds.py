"""A Refund takes its merchant's Purchase Category (backend/prediction/refunds.py)."""

from datetime import date

from backend import ledger
from backend.prediction.base import NoModel
from backend.prediction.refunds import KnownPurchase, follow_purchases, merchant
from backend.statement_import import import_statement, read_export
from tests.test_statement_import import add_account

D = date(2026, 11, 20)


def test_merchant_ignores_refund_words():
    assert merchant("AMAZON MKTP US*2K4") == merchant("AMAZON MKTP REFUND") == "amazon"
    assert merchant("REFUND - DELTA AIR LINES") == "delta"


def test_refund_follows_purchase_in_the_same_batch():
    items = [("AMAZON MKTP US*2K4", 12999, "purchase", date(2026, 11, 9)),
             ("AMAZON MKTP REFUND", 1999, "refund", D)]
    predictions = [("Shopping", 0.8), ("Fees & Interest", 0.4)]
    assert follow_purchases(items, predictions, []) == [("Shopping", 0.8), ("Shopping", 0.8)]


def test_the_users_category_wins_and_unknown_merchants_keep_their_prediction():
    known = [KnownPurchase("AMAZON MKTP", date(2026, 1, 1), "Home", 1.0, True),
             KnownPurchase("AMAZON MKTP", date(2026, 11, 1), "Shopping", 0.7, False)]
    items = [("AMAZON REFUND", 500, "refund", D), ("TARGET RETURN", 500, "refund", D)]
    assert follow_purchases(items, [("Other", None), ("Other", None)], known) == [("Home", 1.0), ("Other", None)]


def test_import_files_a_refund_with_earlier_purchases(conn):
    account = add_account(conn)
    november = (date(2026, 11, 1), date(2026, 11, 30))
    import_statement(conn, read_export(b"Date,Description,Amount\n2026-11-09,AMAZON MKTP US*2K4,129.99\n", "a.csv"),
                     account_id=account, period=november)
    [purchase] = ledger.transactions(conn)
    ledger.set_override(conn, purchase["id"], kind=None, category="Shopping")
    import_statement(conn, read_export(b"Date,Description,Amount\n2026-12-02,TARGET,50.00\n2026-12-03,AMAZON MKTP REFUND,-19.99\n", "b.csv"),
                     account_id=account, period=(date(2026, 12, 1), date(2026, 12, 31)), predictor=NoModel())
    refund = next(t for t in ledger.transactions(conn) if t["kind"] == "refund")
    assert refund["category"] == "Shopping"
