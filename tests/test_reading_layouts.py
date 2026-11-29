"""Statement layouts met in real sample statements (an American Express
sample and a checking statement with Debit, Credit and Balance columns)."""

from datetime import date

from backend.statement_import import Document, Page
from backend.statement_import.reading import detect_bank, find_last_four, find_period, read_rows


def doc(*pages: str) -> Document:
    return Document("s.pdf", [Page(p) for p in pages])


CHECKING = """EXAMPLE COMMUNITY BANK
Account: XXXX-0000 Period: 08/01/2026 - 08/31/2026
Opening balance: $4,210.55 Closing balance: $5,866.85
Date Description Debit Credit Balance
08/02/2026 UTILITY ELECTRIC CO 124.82 4,085.73
08/02/2026 ACH PAYROLL ACME CORP 2,024.68 6,110.41
08/04/2026 CARD PURCHASE COFFEE HOUSE 15.47 6,094.94
08/11/2026 ATM WITHDRAWAL 228.09 5,866.85"""


def test_a_word_inside_another_isnt_a_bank():
    assert detect_bank(doc(CHECKING)) is None  # "PURCHASE" contains "chase"
    assert detect_bank(doc("JPMorgan Chase Bank, N.A.")) == "chase"


def test_debit_and_credit_columns_take_their_direction_from_the_balance():
    d = doc(CHECKING)
    assert find_last_four(d) == "0000" and find_period(d) == (date(2026, 8, 1), date(2026, 8, 31))
    rows, rejected = read_rows(d, find_period(d), "bank")
    assert [(r.description, r.cents, r.direction) for r in rows] == [
        ("UTILITY ELECTRIC CO", 12482, "out"),
        ("ACH PAYROLL ACME CORP", 202468, "in"),
        ("CARD PURCHASE COFFEE HOUSE", 1547, "out"),
        ("ATM WITHDRAWAL", 22809, "out"),
    ]
    assert rejected == []


def test_on_a_card_a_growing_balance_is_money_out():
    d = doc("Previous Balance $100.00\n11/02 SHOES 40.00 140.00\n11/05 PAYMENT 90.00 50.00")
    rows, _ = read_rows(d, (date(2026, 11, 1), date(2026, 11, 30)), "credit_card")
    assert [r.direction for r in rows] == ["out", "in"]


AMEX = """Blue from American Express p.3/13
Closing Date 01/17/14 AccountEnding-21001
Days in Billing Period: 31
Payments Amount
12/27/13* ONLINE PAYMENT - THANK YOU -$500.00
01/17/14* ONLINE PAYMENT - THANK YOU -$1,000.00
Credits Amount
12/31/13 GUITAR CTR MGMT CO IWESTLAKE VLG -$30.00
12/17/13 COURSEYS SMOKED MEATSAINT JOE AR $68.84
MISC/SPECIALTY RETAIL
01/12/14 ITUNES MUSICUSA ITUNCUPERTINO CA $99$
01/15/14 ExpPay AMEX NYC INFONEW YORK NY"""


def test_american_express_period_ending_and_starred_dates():
    d = doc(AMEX)
    assert detect_bank(d) == "amex"
    assert find_last_four(d) == "1001"  # Amex shows five digits; the card's last four end them
    assert find_period(d) == (date(2013, 12, 18), date(2014, 1, 17))  # closing date and 31 days
    rows, rejected = read_rows(d, find_period(d), "credit_card")
    assert [(str(r.date), r.cents, r.direction) for r in rows] == [
        ("2013-12-27", 50000, "in"), ("2014-01-17", 100000, "in"),
        ("2013-12-31", 3000, "in"), ("2013-12-17", 6884, "out"),
    ]
    # Lines dated like rows whose amount can't be read are reported, never dropped silently.
    assert [r["reason"] for r in rejected] == ["the amount can't be read"] * 2
    assert rejected[0]["line"].endswith("$99$")
