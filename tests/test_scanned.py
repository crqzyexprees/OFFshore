"""Scanned and photographed Statements (statement_import/scanned.py), read by
the real recogniser: generated statement pages, clean and photo-like, read
back into the Transactions printed on them."""

import io
import json
from datetime import date

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from backend import ledger
from backend.statement_import import import_statement, preview_statement, scanned
from backend.statement_import.scanned import ScanError, lines
from tests.test_statement_import import add_account

HEADER = ["Chase Freedom", "Account ending in 1234", "Opening/Closing Date 11/01/26 - 11/30/26", ""]
ROWS = [("11/03", "WHOLE FOODS MARKET", "84.20"), ("11/07", "SHELL OIL 57444", "45.00"),
        ("11/10", "PAYMENT THANK YOU", "-500.00"), ("11/15", "TARGET STORE 0042", "120.15"),
        ("11/21", "NETFLIX.COM", "15.49")]
EXPECTED = {("2026-11-03", 8420, "out"), ("2026-11-07", 4500, "out"), ("2026-11-10", 50000, "in"),
            ("2026-11-15", 12015, "out"), ("2026-11-21", 1549, "out")}


def page(rows=ROWS) -> Image.Image:
    """A statement page as a scanner would see it."""
    img = Image.new("RGB", (1240, 1100), "white")
    draw = ImageDraw.Draw(img)
    font, bold = ImageFont.load_default(26), ImageFont.load_default(32)
    y = 60
    for text in HEADER:
        draw.text((70, y), text, fill="black", font=bold if y == 60 else font)
        y += 50
    draw.text((70, y), "Date", fill="black", font=bold)
    draw.text((240, y), "Description", fill="black", font=bold)
    draw.text((920, y), "Amount", fill="black", font=bold)
    y += 60
    for when, description, amount in rows:
        draw.text((70, y), when, fill="black", font=font)
        draw.text((240, y), description, fill="black", font=font)
        draw.text((920, y), amount, fill="black", font=font)
        y += 48
    draw.text((70, y + 40), "New Balance $264.84", fill="black", font=bold)
    return img


def photo(img: Image.Image) -> Image.Image:
    """The same page photographed by hand: tilted, soft, unevenly lit, grainy."""
    img = img.rotate(3, expand=True, fillcolor=(196, 190, 178)).filter(ImageFilter.GaussianBlur(1.2))
    a = np.asarray(img).astype(float) * np.linspace(0.65, 1.0, img.width)[None, :, None]
    a += np.random.default_rng(0).normal(0, 12, a.shape)
    return Image.fromarray(a.clip(0, 255).astype("uint8"))


def encode(img: Image.Image, kind="PNG", **options) -> bytes:
    out = io.BytesIO()
    img.save(out, kind, **options)
    return out.getvalue()


def read(conn, data: bytes, name="scan.png"):
    return preview_statement(conn, scanned.read_scanned([data], name))


def found(preview) -> set:
    return {(line.date, line.amount_cents, line.direction) for line in preview.lines}


def test_a_scan_reads_into_its_transactions(conn):
    add_account(conn)  # chase, 1234
    p = read(conn, encode(page()))
    assert (p.bank, p.period_start, p.period_end) == ("chase", "2026-11-01", "2026-11-30")
    assert found(p) == EXPECTED and p.rejected == []
    assert "WHOLE FOODS MARKET" in [line.description for line in p.lines]


def test_a_hand_held_photo_reads_the_same(conn):
    add_account(conn)
    p = read(conn, encode(photo(page()), "JPEG", quality=60), "photo.jpg")
    assert found(p) == EXPECTED


def test_a_photo_stored_sideways_is_turned_upright(conn):
    add_account(conn)
    # Phones save the sensor's orientation and note the turn in EXIF (6 = turn 90° clockwise to view).
    exif = Image.Exif()
    exif[0x0112] = 6
    sideways = encode(page().rotate(90, expand=True), "JPEG", quality=90, exif=exif)
    assert found(read(conn, sideways, "phone.jpg")) == EXPECTED


def test_it_imports_like_any_statement(conn):
    add_account(conn)
    result = import_statement(conn, scanned.read_scanned([encode(page())], "scan.png"))
    assert result.imported == 5 and result.period_start == date(2026, 11, 1)
    kinds = {t["description"]: t["kind"] for t in ledger.transactions(conn)}
    assert kinds["WHOLE FOODS MARKET"] == "purchase"


def test_a_blank_page_says_what_to_do():
    with pytest.raises(ScanError, match="No text could be read"):
        scanned.read_scanned([encode(Image.new("RGB", (800, 1000), "white"))], "blank.png")
    with pytest.raises(ScanError, match="can't be opened"):
        scanned.read_scanned([b"not an image"], "x.png")


def test_lines_are_levelled_by_the_pages_tilt():
    def box(x, y, w, tilt):  # a word's corners on a page tilted by `tilt` (dy per dx)
        return [[x, y + tilt * x], [x + w, y + tilt * (x + w)], [x + w, y + 20 + tilt * (x + w)], [x, y + 20 + tilt * x]]
    words = [box(0, 100, 60, 0.06), box(100, 100, 300, 0.06), box(900, 100, 80, 0.06),
             box(0, 150, 60, 0.06), box(100, 150, 200, 0.06), box(900, 150, 80, 0.06)]
    texts = ["11/03", "WHOLE FOODS", "84.20", "11/07", "SHELL OIL", "45.00"]
    # Untilted, 84.20 (y≈154) would sit with 11/07's row (y≈150), not its own.
    assert lines(words, texts) == ["11/03 WHOLE FOODS 84.20", "11/07 SHELL OIL 45.00"]


from tests.test_api import add_card, client  # noqa: E402,F401  (fixture)


def test_a_scanned_pdf_uploads_through_preview_and_import(client, monkeypatch):  # noqa: F811
    from backend import api
    from backend.statement_import import read_pdf
    monkeypatch.setattr(api, "read_pdf", read_pdf)  # the real reader: this PDF has no text layer
    add_card(client)
    pdf = encode(page(), "PDF", resolution=150)
    preview = client.post("/api/import/preview", files={"file": ("scan.pdf", pdf)})
    assert preview.status_code == 200, preview.text
    assert {(l["date"], l["amount_cents"]) for l in preview.json()["lines"]} == {(d, c) for d, c, _ in EXPECTED}
    review = {"fingerprint": preview.json()["fingerprint"], "skip": [], "changes": {}}
    saved = client.post("/api/import", files={"file": ("scan.pdf", pdf)}, data={"review": json.dumps(review)})
    assert saved.status_code == 200 and saved.json()["imported"] == 5
    assert client.post("/api/import", files={"file": ("photo.jpg", b"junk")}).status_code == 400
