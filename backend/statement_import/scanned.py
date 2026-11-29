"""Scanned and photographed Statements: text recognition on this computer reads
each page, and the text is then read like a PDF's: the same bank, Account,
period and row checks, so a misread line is rejected rather than invented.

Recognition is RapidOCR: small PaddleOCR models (about 30 MB, shipped with
the app) on ONNX Runtime, so it needs no download, no GPU and no other program,
and takes about a second a page.
"""

import io
import threading

import numpy as np

IMAGE_SUFFIXES = (".png", ".jpg", ".jpeg")

_MAX_SIDE = 2500  # pixels; larger photos are scaled down first (much faster, no less legible)
_MAX_PAGES = 30  # about half a minute
_RENDER_SCALE = 3  # a scanned PDF's pages are read at 216 dpi


class ScanError(ValueError):
    """Why a scan couldn't be read, worded for the user."""


def is_image(file_name: str) -> bool:
    return file_name.lower().endswith(IMAGE_SUFFIXES)


_engine = None
_engine_lock = threading.Lock()


def _ocr():
    """The recognizer, loaded on first use (about half a second)."""
    global _engine
    with _engine_lock:
        if _engine is None:
            from rapidocr import RapidOCR

            _engine = RapidOCR(params={"Global.log_level": "error"})
        return _engine


def _pixels(image: bytes) -> np.ndarray:
    """The image upright, no larger than _MAX_SIDE, as BGR pixels."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(image)) as img:
            img = ImageOps.exif_transpose(img)  # phones store photos sideways and say so in EXIF
            img = img.convert("RGB")
            img.thumbnail((_MAX_SIDE, _MAX_SIDE))
            return np.ascontiguousarray(np.asarray(img)[:, :, ::-1])
    except (UnidentifiedImageError, OSError) as e:
        raise ScanError("The image can't be opened. Use a PNG or JPEG.") from e


def lines(boxes, texts) -> list[str]:
    """Recognized words joined into printed lines: top to bottom, left to right.

    A photo is rarely straight, and on a tilted page a row's amount sits higher
    or lower than its date, so positions are first levelled by the page's tilt
    (the median slope of the words' top edges)."""
    boxes = [np.asarray(b, dtype=float) for b in boxes]
    slopes = [(b[1][1] - b[0][1]) / (b[1][0] - b[0][0]) for b in boxes if b[1][0] - b[0][0] > 1]
    tilt = float(np.median(slopes)) if slopes else 0.0

    words = []
    for box, text in zip(boxes, texts):
        level = box[:, 1] - tilt * box[:, 0]
        words.append((level.mean(), np.ptp(level), box[:, 0].min(), text))
    words.sort(key=lambda w: w[0])

    rows: list[list] = []  # [centre, height, [(x, text)]]
    for centre, height, x, text in words:
        if rows and abs(rows[-1][0] - centre) < max(rows[-1][1], height) * 0.6:
            row = rows[-1]
            row[2].append((x, text))
            row[0] += (centre - row[0]) / len(row[2])
        else:
            rows.append([centre, height, [(x, text)]])
    return [" ".join(t for _, t in sorted(row[2])) for row in rows]


def read_image(image: bytes) -> str:
    """The text on one page."""
    result = _ocr()(_pixels(image))
    if result.boxes is None or result.txts is None:
        return ""
    return "\n".join(lines(result.boxes, result.txts))


def pdf_pages_as_images(data: bytes) -> list[bytes]:
    """Each page of a PDF with no text in it (a scan), as a PNG."""
    import pypdfium2

    pdf = pypdfium2.PdfDocument(data)
    try:
        if len(pdf) > _MAX_PAGES:
            raise ScanError(f"The scan has {len(pdf)} pages; up to {_MAX_PAGES} can be read.")
        images = []
        for page in pdf:
            out = io.BytesIO()
            page.render(scale=_RENDER_SCALE).to_pil().save(out, "PNG")
            images.append(out.getvalue())
        return images
    finally:
        pdf.close()


def read_scanned(images: list[bytes], file_name: str):
    """A Document of the pages' text, read like a PDF from here on."""
    from backend.statement_import.document import Document, Page

    if len(images) > _MAX_PAGES:
        raise ScanError(f"Up to {_MAX_PAGES} pages can be read at once.")
    pages = [Page(read_image(image)) for image in images]
    if not any(page.text.strip() for page in pages):
        raise ScanError("No text could be read. Use a sharp, well-lit photo of the whole page, taken straight on.")
    return Document(file_name, pages)
