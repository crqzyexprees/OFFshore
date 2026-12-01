# SplitLens: where things stand

_Last updated 2026-12-01._

## Done

### On `main` (pushed, CI passing; last release tag is still v0.1.0)

- **Statements**
  - Import from PDF, CSV, OFX and QFX.
  - Statements are grouped by Account, with Gaps and Overlaps shown.
  - **Review before saving:** change a kind or Category, or leave out a misread line. Money out and Money in totals are shown to check against the paper statement.
- **Spending**
  - Category prediction runs on this computer (MiniLM).
  - Overrides survive re-imports.
  - Refunds take their purchase's Category.
- **Cash Purchases:** spending that's on no Statement, entered by hand.
- **Budgets:** one amount per Category, plus the "Spending without a Budget" list.
- **Dashboard**
  - Month-over-month bars with amounts.
  - A "Needs attention" list.
  - **Monthly report** as PDF or CSV.
- **Shared:** People, Groups and Links in tabs.
  - Splitwise import.
  - Settlements and part payments.
  - People can have an email address, and get a reminder email for what they owe.
- **Backups:** optionally encrypted, plus a Spreadsheet copy.
- **App lock:** an optional password at startup or after "Lock now". It doesn't encrypt the data, and the app says so.
- **Tests and CI**
  - Tests run on every push: pytest (147) and Vitest (10).
  - A `v*` tag builds and publishes a Release (AppImage, deb, rpm).
- **Versioning:** the version number lives only in `package.json` (`npm version X`).

### Updates (v0.2.0)

- The app checks GitHub's latest release at start (can be turned off in Settings) and from Settings → Updates, and offers **Install and restart**.
- Packages are signed; the app installs an update only if it's signed with the key at `~/.tauri/splitlens-updater.key` (also the `TAURI_SIGNING_PRIVATE_KEY` repo secret).
- **Back up that key file.** Losing it means installed copies can't be updated by the app.

### Image reading (merged into main for v0.2.0)

- **Scans and photos (PNG/JPEG), and PDFs without text,** are read by RapidOCR on this computer.
  - Small models (31 MB) on ONNX Runtime: about 1 s per page and about 500 MB of memory, with no GPU, download or Ollama.
  - Tilted pages are levelled, and phone photos are turned upright using their EXIF rotation tag.
  - The text then goes through the normal statement reader, followed by the review.
- **Fixes to the statement reader,** found by testing real sample statements. These also help normal PDF imports:
  - The bank is matched on whole words ("CARD PURCHASE" no longer means Chase).
  - With Debit and Credit columns, direction comes from the running balance.
  - American Express: the period comes from the closing date plus the days in the billing period; five-digit account endings and starred posting dates are handled.
  - A line dated like a row whose amount can't be read is reported as skipped, never dropped silently.
- **Tests:** 158 backend tests pass, including real OCR on generated statement pages.
- **Real samples tested** (official American Express sample; Mammoth's test-data checking statement):

  | Sample | Scan | Phone-style photo | Notes |
  |---|---|---|---|
  | Checking (48 transactions) | 48/48 | 48/48 | |
  | Amex (39 transactions) | 37 | all 39 | Scan: the 2 misses are listed as skipped. Photo: one minus sign lost |

## Left to do

### Image reading

1. **Test on real statements of your own:** 10–20 photos and scans of different banks, all kept local, to measure the real error rate.
2. **Check against the statement's printed totals.** Statements print totals such as "New Charges" and "Payments/Credits". Warn in the review when what was read doesn't add up. This catches a lost minus sign, a missed line, or a misread amount.
3. **Card payments read as purchases:** a blurry photo can lose the minus sign on "-$500.00". The totals check in item 2 would catch it. Possibly also treat "PAYMENT - THANK YOU" on a card as money in.
4. **Fine-tuning the OCR recognizer:** only if item 1 shows frequent character errors that item 2 can't catch.
   - The plan: generate statement-style training lines, fine-tune PaddleOCR's recognizer, export it to ONNX, and keep it only if it beats the current model on the real test set.
5. **App size:** OpenCV adds about 170 MB unpacked, probably 50–100 MB on the AppImage. Rebuild and check before releasing.

### Features

- **Merchant rules** (item 1 of the original list, never started): "always put STARBUCKS in Dining".
- Possibly: rows from PDFs whose date is damaged by watermarks or print artifacts are still lost. These are rare outside sample PDFs.

### Housekeeping

- Signing is set up: the repository secret `TAURI_SIGNING_PRIVATE_KEY` is set (2026-12-01), and the keys are also in `~/Documents/projects/signingkeys/`. v0.2.0 itself was built and signed locally and published by hand; the next tag builds in CI.
- **Keep a copy of the private key off this computer** (a password manager or offline drive). Without it, installed copies can't be updated.
- **Test the update end to end** at the next release (0.2.0 → 0.2.1): the banner appears, Install and restart replaces the AppImage, and it reopens as 0.2.1. v0.2.0's signatures were verified independently, but an install hasn't been run yet.
- **App size:** OCR took the AppImage from 172 MB to 271 MB, and the deb and rpm from 105 MB to 228 MB. Could be trimmed by bundling only the OpenCV parts RapidOCR uses.
- `npm audit` reports 12 vulnerabilities in dev/build dependencies; review them.

- **CI warning:** `actions/checkout@v4`, `setup-python@v5` and `setup-node@v4` run on the deprecated Node.js 20. Move them to the current major versions.
- **Next release:** `npm version 0.2.1` (or similar), then `git push origin main v0.2.1`. CI builds, signs and publishes the release, and installed copies offer the update.
- The installed Ollama models (moondream, qwen2.5) are no longer used by SplitLens and can be removed if you want the disk space back.

## How to pick up

```sh
.venv/bin/python -m pytest -q            # 158 tests
npm test                                 # Vitest
```

The Python dev environment has no pip. Install packages with `uv pip install --python .venv/bin/python <package>`.
