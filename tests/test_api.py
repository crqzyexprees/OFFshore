"""The HTTP adapter: routes map onto the ledger and Statement import, and
import problems reach the UI in the shape src/lib/db.ts expects."""

import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend import api, lock
from backend.db import connect
from backend.statement_import import PROBLEMS, Document, Page

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def client(tmp_path, monkeypatch):
    db_path = tmp_path / "splitlens.db"
    monkeypatch.setattr(api, "get_connection", lambda: connect(db_path))
    monkeypatch.setattr(api, "MODEL_DIR", tmp_path / "no-model")
    monkeypatch.setattr(api, "app_lock", lock.AppLock(tmp_path / "app-lock.json"))
    # Uploads carry a stub PDF; each test says which Document it "contains".
    monkeypatch.setattr(api, "read_pdf", lambda path: client.document)
    with TestClient(api.app, base_url="http://127.0.0.1") as client:
        yield client


def upload(client, document, **form):
    client.document = document
    return client.post("/api/import", files={"file": ("s.pdf", b"%PDF-1.4 stub")}, data=form)


def chase(*lines, period=True):
    header = ["Chase Freedom", "Account ending in 1234"]
    if period:
        header.append("Opening/Closing Date 12/05/25 - 01/04/26")
    return Document("s.pdf", [Page("\n".join([*header, *lines]))])


def add_card(client):
    return client.post("/api/accounts", json={"name": "Card", "kind": "credit_card", "bank": "chase", "last_four": "1234"}).json()["id"]


def test_reference_serves_the_vocabulary(client):
    ref = client.get("/api/reference").json()
    assert {"id": "internal_transfer", "name": "Internal Transfer"} in ref["kinds"]
    assert ref["categorized_kinds"] == ["purchase", "refund"]
    assert [k["id"] for k in ref["account_kinds"]] == ["credit_card", "bank"]
    assert "Housing" in ref["categories"]


def test_import_then_spending(client):
    add_card(client)
    result = upload(client, chase("12/10 SHOES 100.00", "12/20 SHOES -40.00", "12/22 ATM CASH ADVANCE 60.00"))
    assert result.status_code == 200, result.text
    assert result.json()["imported"] == 3 and result.json()["period_start"] == "2025-12-05"
    assert client.get("/api/spending/2025-12").json() == {
        "categories": [{"category": "Other", "cents": 6000}],
        "withdrawn_cents": 6000,
    }


def test_import_problems_carry_their_fields(client):
    account_id = add_card(client)
    response = upload(client, chase("12/10 SHOES 100.00", period=False))
    assert response.status_code == 422
    assert response.json()["detail"] == {
        "problem": "needs_period",
        "message": "The billing period isn't printed in a form we recognise. Enter it to continue.",
        "account_id": account_id,
    }

    response = upload(client, chase("12/10 SHOES 100.00", period=False),
                      account_id=account_id, period_start="2025-12-05", period_end="2026-01-04")
    assert response.status_code == 200


def test_override_errors_map_to_http_statuses(client):
    add_card(client)
    upload(client, chase("12/10 SHOES 100.00"))
    [tx] = client.get("/api/transactions").json()
    assert client.post(f"/api/transactions/{tx['id']}/override", json={"kind": "gift"}).status_code == 400
    assert client.post("/api/transactions/999/override", json={"category": "Dining"}).status_code == 404
    assert client.post(f"/api/transactions/{tx['id']}/override", json={"category": "Dining"}).status_code == 200
    assert client.get("/api/transactions").json()[0]["category"] == "Dining"


def test_unknown_account_kind_is_a_bad_request(client):
    response = client.post("/api/accounts", json={"name": "X", "kind": "debit_card", "bank": "chase"})
    assert response.status_code == 400


def test_the_ui_knows_every_import_problem_and_its_fields():
    db_ts = (ROOT / "src" / "lib" / "db.ts").read_text()
    union = db_ts[db_ts.index("export type ImportProblem"):]
    union = union[: union.index(");")]
    members = {
        m[1]: set(re.findall(r"(\w+)\??:", m[2])) - {"problem"}
        for m in re.finditer(r'\{\s*problem:\s*"(\w+)";?([^}]*)\}', union)
    }
    assert members == {p.code: set(p.FIELDS) for p in PROBLEMS}


def test_csv_export_import_and_unreadable_files(client):
    account_id = add_card(client)
    csv = b"Date,Description,Amount\n2025-12-10,SHOES,100.00\n"
    form = {"account_id": account_id, "period_start": "2025-12-05", "period_end": "2026-01-04"}
    response = client.post("/api/import", files={"file": ("card.csv", csv)}, data=form)
    assert response.status_code == 200 and response.json()["imported"] == 1

    response = client.post("/api/import", files={"file": ("card.csv", b"Date,Amount\n")}, data=form)
    assert response.status_code == 400
    response = client.post("/api/import", files={"file": ("notes.txt", b"hi")}, data=form)
    assert response.status_code == 400


def test_backup_then_restore(client, tmp_path, monkeypatch):
    monkeypatch.setattr(api, "BACKUP_DIR", tmp_path / "backups")
    monkeypatch.setattr(api, "SAFETY_DIR", tmp_path / "safety")
    add_card(client)
    saved = client.post("/api/backups", json={"password": "correct horse"}).json()
    assert saved["encrypted"] and saved["path"].endswith(".splitlens-backup")

    client.delete(f"/api/accounts/{client.get('/api/accounts').json()[0]['id']}")
    data = Path(saved["path"]).read_bytes()
    response = client.post("/api/restore", files={"file": ("b", data)}, data={"password": "nope nope"})
    assert response.status_code == 400 and "Wrong password" in response.json()["detail"]
    response = client.post("/api/restore", files={"file": ("b", data)}, data={"password": "correct horse"})
    assert response.status_code == 200
    assert [a["name"] for a in client.get("/api/accounts").json()] == ["Card"]

    assert client.post("/api/backups", json={"password": "short"}).status_code == 400


def test_budgets_beside_spending(client):
    add_card(client)
    upload(client, chase("12/10 RESTAURANT 100.00"))
    assert client.put("/api/budgets/2025-12", json={"category": "Travel", "amount_cents": 50000}).status_code == 200
    rows = client.get("/api/budgets/2025-12").json()["categories"]
    assert rows[0] == {"category": "Travel", "budget_cents": 50000, "spent_cents": 0}
    assert [r["budget_cents"] for r in rows[1:]] == [None] and rows[1]["spent_cents"] == 10000

    assert client.put("/api/budgets/2025-12", json={"category": "Nope", "amount_cents": 1}).status_code == 400
    assert client.get("/api/budgets/not-a-month").status_code == 400


def test_statements_listed_then_deleted(client):
    add_card(client)
    upload(client, chase("12/10 SHOES 100.00", "12/11 HAT 20.00"))
    [statement] = client.get("/api/statements").json()
    assert (statement["period_start"], statement["period_end"], statement["transactions"]) == ("2025-12-05", "2026-01-04", 2)
    assert client.delete(f"/api/statements/{statement['id']}").status_code == 200
    assert client.get("/api/statements").json() == [] and client.get("/api/transactions").json() == []
    assert client.delete(f"/api/statements/{statement['id']}").status_code == 404


def test_sharing_round_trip(client):
    add_card(client)
    upload(client, chase("12/10 OLIVE GARDEN 90.00"))
    alex = client.post("/api/people", json={"name": "Alex"}).json()["id"]
    assert client.post("/api/people", json={"name": "alex"}).status_code == 400
    expense = client.post("/api/shared", json={
        "date": "2025-12-10", "description": "Olive Garden dinner", "category": "Dining",
        "total_cents": 9000, "your_share_cents": 4500, "shares": [{"person_id": alex, "cents": 4500}],
    }).json()["id"]
    links = client.get("/api/links").json()
    [suggestion] = links["suggestions"]
    assert [e["id"] for e in links["unlinked"]] == [expense]
    assert client.post(f"/api/shared/{expense}/link", json={"transaction_id": suggestion["transaction_id"]}).status_code == 200
    # Counted in the Purchase's own Category (no model here, so Other): the Share, not the $90.
    assert [c["cents"] for c in client.get("/api/spending/2025-12").json()["categories"]] == [4500]
    assert client.get("/api/people").json()[0]["balance_cents"] == 4500
    client.post(f"/api/people/{alex}/settle", json={"date": "2025-12-20"})
    assert client.get("/api/people").json()[0]["balance_cents"] == 0


def test_splitwise_preview_then_import(client):
    csv = b"Date,Description,Category,Cost,Currency,Sam,Alex\n2026-11-02,Dinner,Dining out,90.00,USD,-45.00,45.00\n"
    preview = client.post("/api/splitwise/preview", files={"file": ("s.csv", csv)}).json()
    assert preview["members"] == ["Sam", "Alex"] and preview["rows"] == 1
    result = client.post("/api/splitwise/import", files={"file": ("s.csv", csv)}, data={"your_name": "Sam"}).json()
    assert result["imported"] == 1
    assert client.post("/api/splitwise/import", files={"file": ("s.csv", csv)}, data={"your_name": "Bob"}).status_code == 400


def test_edit_split_from_a_charge_and_pay_part(client):
    add_card(client)
    upload(client, chase("12/10 OLIVE GARDEN 90.00"))
    [charge] = client.get("/api/transactions").json()
    assert charge["shared_expense_id"] is None
    alex = client.post("/api/people", json={"name": "Alex"}).json()["id"]
    # "Split this": an expense made from the charge is linked from the start.
    body = {"date": "2025-12-10", "description": "OLIVE GARDEN", "category": "Dining", "total_cents": 9000,
            "your_share_cents": 4500, "shares": [{"person_id": alex, "cents": 4500}], "transaction_id": charge["id"]}
    expense = client.post("/api/shared", json=body).json()["id"]
    assert client.get("/api/transactions").json()[0]["shared_expense_id"] == expense
    assert client.post("/api/shared", json=body).status_code == 400  # one expense per charge

    edited = {**body, "description": "Dinner", "your_share_cents": 3000, "shares": [{"person_id": alex, "cents": 6000}]}
    assert client.put(f"/api/shared/{expense}", json=edited).status_code == 200
    assert client.get("/api/people").json()[0]["balance_cents"] == 6000
    assert client.put("/api/shared/999", json=edited).status_code == 404

    paid = {"date": "2025-12-12", "person_id": alex, "cents": 2500, "direction": "from_them", "note": "Venmo"}
    assert client.post("/api/settlements", json=paid).status_code == 200
    assert client.get("/api/people").json()[0]["balance_cents"] == 3500

    [statement] = client.get("/api/statements").json()
    assert statement["linked_shared"] == 1
    unlinked = client.delete(f"/api/statements/{statement['id']}").json()["unlinked_shared"]
    assert [e["description"] for e in unlinked] == ["Dinner"]


def test_spreadsheet_copy_is_readable(client, tmp_path, monkeypatch):
    import csv
    import io
    import zipfile

    monkeypatch.setattr(api, "BACKUP_DIR", tmp_path / "copies")
    add_card(client)
    upload(client, chase("12/10 OLIVE GARDEN 90.00"))
    alex = client.post("/api/people", json={"name": "Alex"}).json()["id"]
    client.post("/api/shared", json={
        "date": "2025-12-11", "description": "Concert", "category": "Entertainment",
        "total_cents": 5000, "your_share_cents": 2500, "paid_by": alex})
    path = Path(client.post("/api/spreadsheets").json()["path"])
    assert path.parent == tmp_path / "copies" and oct(path.stat().st_mode & 0o777) == "0o600"
    with zipfile.ZipFile(path) as z:
        read = lambda name: list(csv.reader(io.StringIO(z.read(name).decode("utf-8-sig"))))  # noqa: E731
        assert read("transactions.csv")[1][2:5] == ["OLIVE GARDEN", "90.00", "out"]
        assert read("spending.csv")[1:] == [["2025-12-10", "Other", "90.00", "OLIVE GARDEN"],
                                            ["2025-12-11", "Entertainment", "25.00", "Concert"]]
        assert read("people.csv")[1] == ["Alex", "", "-25.00", ""]


def test_cash_purchases_round_trip(client):
    body = {"date": "2025-12-03", "description": "Farmers market", "category": "Groceries", "amount_cents": 1800}
    cash = client.post("/api/cash", json=body).json()["id"]
    assert client.get("/api/cash", params={"month": "2025-12"}).json()[0]["description"] == "Farmers market"
    assert client.get("/api/spending/2025-12").json()["categories"] == [{"category": "Groceries", "cents": 1800}]
    assert client.put(f"/api/cash/{cash}", json={**body, "amount_cents": -5}).status_code == 400
    assert client.delete(f"/api/cash/{cash}").status_code == 200
    assert client.delete(f"/api/cash/{cash}").status_code == 404


def test_preview_then_reviewed_import(client):
    add_card(client)
    doc = chase("12/10 SHOES 100.00", "12/11 JUNK 5.00")
    client.document = doc
    preview = client.post("/api/import/preview", files={"file": ("s.pdf", b"%PDF-1.4 stub")}).json()
    assert [line["description"] for line in preview["lines"]] == ["SHOES", "JUNK"]
    assert client.get("/api/statements").json() == []

    review = {"fingerprint": preview["fingerprint"], "skip": [1], "changes": {"0": ["purchase", "Shopping"]}}
    result = upload(client, doc, review=json.dumps(review))
    assert result.status_code == 200, result.text
    assert result.json()["imported"] == 1
    assert client.get("/api/spending/2025-12").json()["categories"] == [{"category": "Shopping", "cents": 10000}]
    assert upload(client, doc, review="not json").status_code == 400
