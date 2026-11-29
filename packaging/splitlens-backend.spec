# PyInstaller spec: bundles the Python backend into build/sidecar/splitlens-backend/
# (one-folder mode — starts instantly, unlike one-file which unpacks on every launch).
import os

from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs, collect_submodules

root = os.path.dirname(SPECPATH)


def _onnx_only(name):
    return not any(f".inference_engine.{e}" in name for e in ("pytorch", "paddle", "openvino", "tensorrt", "mnn"))


a = Analysis(
    [os.path.join(SPECPATH, "sidecar_entry.py")],
    pathex=[root],
    datas=[
        # Read at runtime via backend.config.MODEL_DIR (bundle-relative).
        (os.path.join(root, "backend", "models"), "backend/models"),
        *collect_data_files("pdfminer"),
        # pypdfium2 renders scanned PDFs' pages; it reads these version files at import.
        *collect_data_files("pypdfium2"),
        *collect_data_files("pypdfium2_raw"),
        # RapidOCR's models (*.onnx) and the YAML config it loads them by.
        *collect_data_files("rapidocr"),
    ],
    binaries=collect_dynamic_libs("pypdfium2_raw"),  # libpdfium.so
    # uvicorn picks its loop/protocol implementations by import string.
    # RapidOCR loads its inference engine by name; only ONNX Runtime is used.
    hiddenimports=[*collect_submodules("uvicorn"), *collect_submodules("rapidocr", filter=_onnx_only), "backend.api"],
    # uvicorn's optional extras (uvloop, httptools, ...) aren't needed for a local
    # app; exclude them so they're never bundled even if installed.
    excludes=["tkinter", "uvloop", "httptools", "websockets", "watchfiles", "dotenv"],
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="splitlens-backend",
    console=True,
    upx=False,
)
coll = COLLECT(exe, a.binaries, a.datas, name="splitlens-backend", upx=False)
