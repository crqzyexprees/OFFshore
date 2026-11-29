"""The Monthly report reads back as what it says (backend/report.py)."""

import csv
import io
from datetime import date

import pdfplumber
import pytest

from backend import ledger, report, sharing
from backend.ledger import NewCashPurchase
from backend.sharing import NewExpense
from backend.statement_import import import_statement, read_export
from tests.test_statement_import import add_account


@pytest.fixture
def november(conn):
    account = add_account(conn, name="Freedom")
    csv_text = b"Date,Description,Amount\n2026-11-02,TRADER JOE'S,72.35\n2026-11-09,DELTA AIR LINES,320.00\n" \
               b"2026-11-16,REFUND (PARTIAL),-19.99\n"
    import_statement(conn, read_export(csv_text, "nov.csv"), account_id=account,
                     period=(date(2026, 11, 1), date(2026, 11, 30)))
    for tx in ledger.transactions(conn):
        if tx["kind"] == "purchase":
            ledger.set_override(conn, tx["id"], kind=None, category="Travel" if "DELTA" in tx["description"] else "Groceries")
    ledger.set_budget(conn, "Travel", "2026-11", 20000)
    ledger.add_cash_purchase(conn, NewCashPurchase("2026-11-20", "Farmers market", "Groceries", 1850))
    alex = sharing.add_person(conn, "Alex")
    sharing.add_expense(conn, NewExpense(date="2026-11-05", description="Concert", category="Entertainment",
                                         total_cents=10000, your_share_cents=5000, paid_by=alex))
    return conn


def test_pdf_reads_back(november, tmp_path):
    path = report.save_report(november, "2026-11", "pdf", tmp_path)
    assert path.name == "splitlens-report-2026-11.pdf" and oct(path.stat().st_mode & 0o777) == "0o600"
    with pdfplumber.open(path) as pdf:
        text = "\n".join(page.extract_text() for page in pdf.pages)
    assert "SplitLens report: November 2026" in text
    assert "$120.00 over" in text            # Travel: $320 spent of $200
    assert "1 over" in text and "You owe" in text and "$50.00" in text
    assert "Farmers market" in text and "Cash" in text
    assert "REFUND (PARTIAL)" in text        # brackets survive PDF escaping
    assert "Concert" in text and "Shared" in text
    # A second report of the same month keeps the first.
    assert report.save_report(november, "2026-11", "pdf", tmp_path).name == "splitlens-report-2026-11-2.pdf"


def test_long_months_run_onto_more_pages(conn, tmp_path):
    for n in range(80):
        ledger.add_cash_purchase(conn, NewCashPurchase(f"2026-11-{n % 28 + 1:02d}", f"Item {n}", "Other", 100 + n))
    with pdfplumber.open(report.save_report(conn, "2026-11", "pdf", tmp_path)) as pdf:
        assert len(pdf.pages) >= 2
        assert "Page 2 of" in pdf.pages[1].extract_text()
        assert "Item 79" in "\n".join(p.extract_text() for p in pdf.pages)


def test_csv_is_one_table(november, tmp_path):
    path = report.save_report(november, "2026-11", "csv", tmp_path)
    rows = list(csv.reader(io.StringIO(path.read_bytes().decode("utf-8-sig"))))
    assert rows[0] == ["Section", "Date", "Description", "Category", "Amount", "Budget", "Left", "From"]
    assert ["Budget", "", "", "Travel", "320.00", "200.00", "-120.00", ""] in rows
    assert ["Spending", "2026-11-20", "Farmers market", "Groceries", "18.50", "", "", "Cash"] in rows
    assert all(len(r) == 8 for r in rows)


def test_bad_requests_are_refused(conn, tmp_path):
    with pytest.raises(ledger.LedgerError):
        report.save_report(conn, "2026-13", "pdf", tmp_path)
    with pytest.raises(ledger.LedgerError):
        report.save_report(conn, "2026-11", "docx", tmp_path)
