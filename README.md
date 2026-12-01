# SplitLens — Local Spending Tracker

A fully local desktop app (**Tauri + React** UI, **Python** backend) that reads credit card and bank PDF Statements, predicts each transaction's Category on-device (learning from your corrections), stores everything in SQLite, and visualizes spending across your Accounts.

**No cloud. No telemetry. Everything stays on your machine.**

## Features

- **PDF import** — finds the Account, billing period and Transactions; bad lines are reported, never silently stored
- **CSV / OFX / QFX import** — bank Exports; OFX files name their Account and period, CSV files ask for them
- **Scanned and photographed statements** — PNG/JPEG photos and PDFs without text are read on this computer by [RapidOCR](https://github.com/RapidAI/RapidOCR) (small PaddleOCR models, ~30 MB, on ONNX Runtime: no GPU, no download, about a second a page), then read like a PDF
- **Review before saving** — every import opens for checking first: change a kind or Category, or leave out a misread line, with Money out and Money in totals to compare against the statement
- **On-device Category prediction** — a small sentence-embedding model (MiniLM, ONNX Runtime) matches each transaction to its most similar labelled example, your own corrections first
- **SQLite storage** — Accounts, transactions, duplicate statement detection; Statements are listed per Account with any Gap or Overlap between them
- **Spending dashboard** — Category breakdown, Budgets over, Unlinked shared expenses, and Statement Gaps and Overlaps in one "Needs attention" list
- **Credit cards and bank accounts** — every Transaction is a Purchase, Refund, Transfer, Income, Withdrawal or Reward (see [GLOSSARY.md](GLOSSARY.md))
- **Budgets** — a monthly amount per Category, carried forward until you change it, shown against Spending
- **Updates** — SplitLens checks GitHub for a newer release when it starts (or from Settings) and offers to install it; an update installs only if it's signed with the project's key
- **App lock** — an optional password asked for when SplitLens starts, or after Lock now; it keeps others at this computer out of the app but doesn't encrypt the data on disk
- **Backups** — save everything to `~/Documents/SplitLens Backups/`, optionally encrypted with a password (scrypt + AES-256-GCM); restoring keeps a copy of the data it replaces
- **Overrides** — correct a Transaction's kind or Category; re-importing a Statement keeps them
- **Cash Purchases** — spending that's on no Statement, such as cash, entered by hand; it counts toward Spending and Budgets
- **Shared expenses** — split costs with People and Groups, by hand or imported from Splitwise; only your Share counts as Spending ([ADR 0007](docs/adr/0007-spending-counts-your-share-of-shared-expenses.md)). Split a Purchase straight from Transactions, edit an expense, and record full or partial Settlements
- **Links** — link each shared expense you paid to the Purchase that paid for it; Links survive re-importing a Statement, and any that can't are reported
- **Spreadsheet copy** — all your data as a zip of CSV files, readable in any spreadsheet app
- **Monthly report** — one month's Spending, Budgets and Balances as a PDF (written without a PDF library) or a CSV, from the Dashboard

## Architecture

```
Tauri shell (Rust, src-tauri/)
    ├── window: React frontend (Vite) rendered by WebKitGTK
    └── spawns the Python backend as a sidecar process
          python -m backend --sidecar
            ├── FastAPI on a random 127.0.0.1 port, per-launch auth token
            ├── Statement import (pdfplumber)
            ├── Category prediction (onnxruntime)
            └── SQLite database
```

The shell reads the backend's port and token from its stdout and hands them to the UI.
The backend exits when the shell does (it watches its stdin), even if the shell crashes.

## Quick Start

### Prerequisites

- **Node.js** 18+, **Python** 3.10+, **Rust** (stable, via [rustup](https://rustup.rs))
- Tauri's Linux build dependencies — on Fedora:
  `sudo dnf install webkit2gtk4.1-devel openssl-devel librsvg2-devel`
  (others: see the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/))

### Install

```bash
npm install
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements-dev.txt
```

### Develop

```bash
npm run app:dev    # desktop app with hot reload (Tauri runs .venv/bin/python as the backend)
npm run dev        # or: browser only — API + Vite, open http://localhost:1420
```

Fetch the embedding model once (23 MB, pinned and checksummed; the package build does this itself):

```bash
.venv/bin/python -m backend.prediction.fetch
```

Without it the app still runs, and Categories default to **Other** until corrected.

### Build the Linux packages

```bash
npm run app:build
```

Builds in an Ubuntu 22.04 container with [podman](https://podman.io), so the AppImage runs on
distros from ~2022 onward regardless of what you build on. Output in `release/`:

| File | Use it on |
|------|-----------|
| `SplitLens_*.AppImage` | Any distro — `chmod +x` and run, or manage it with [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) |
| `SplitLens-*.x86_64.rpm` | Fedora — uses the system's WebKit, the most reliable option on NVIDIA |
| `SplitLens_*_amd64.deb` | Debian / Ubuntu |

The Python backend is bundled with PyInstaller (`packaging/splitlens-backend.spec`), so nothing
needs to be installed on the target machine. The first build takes a while; dependency caches are
kept in podman volumes (`splitlens-build-*`) so later builds are faster.

### Graphics problems (blank window, NVIDIA)

WebKitGTK has known rendering bugs with some drivers. The app handles them in layers:

1. **NVIDIA detected** (`/proc/driver/nvidia/version`): sets `__NV_DISABLE_EXPLICIT_SYNC=1` on
   Wayland or `WEBKIT_DISABLE_DMABUF_RENDERER=1` on X11.
2. **Safe mode**: if the window hasn't loaded within 12 seconds, the app saves `safe_mode` to
   `~/.config/app.splitlens/settings.json` and restarts with software rendering. Toggle it
   under **Settings**, or launch once with `--safe-mode`.
3. **Native packages**: if the AppImage still misbehaves, use the `.rpm`/`.deb`.

Variables you set yourself are never overridden. The app logs what it applied to stderr:
`[splitlens] graphics: nvidia=… wayland=… safe_mode=… set=[…]`.

### How Categories are predicted

Each Purchase or Refund takes the Category of its most similar labelled example
(`backend/prediction/`): your own corrections first, then a built-in starter set.
Correcting one transaction re-predicts the others you haven't edited, so the
rest of that merchant's transactions follow. To measure it on your own data:

```bash
cd ml && ../.venv/bin/python evaluate.py export labelled.csv   # fix the category column, then:
../.venv/bin/python evaluate.py score labelled.csv
```

A trained classifier (`ml/`, needs torch and the Kaggle datasets) is still
supported and used when no embedding model is installed; see
[ml/README.md](ml/README.md) and [docs/adr/0006](docs/adr/0006-predict-categories-from-examples.md).

### Releasing a version

The version lives in `package.json` only: Tauri reads it from there, and
`npm version` copies it into the Rust crate.

```bash
npm version 0.2.0      # bumps package.json and src-tauri/Cargo.toml, commits, tags v0.2.0
git push origin main v0.2.0
```

Pushing the tag builds and publishes the Release (`.github/workflows/release.yml`),
including `latest.json`, which installed copies read to offer the update.

**Update signing.** Release builds sign each package; the app installs an update
only if its signature matches the public key in `src-tauri/tauri.conf.json`
(`plugins.updater.pubkey`). The private key is at `~/.tauri/splitlens-updater.key`
(local builds read it from there) and in the repository secret
`TAURI_SIGNING_PRIVATE_KEY` (CI). Keep a copy somewhere safe: without it, new
versions can't be signed, and installed copies won't accept a differently
signed update.

## Project Structure

```
├── src-tauri/         # Tauri shell — window, sidecar management, graphics workarounds
├── backend/           # Python — FastAPI, DB, ML inference
│   ├── statement_import/  # Statement import: reading, validation, kinds, replacing
│   └── models/        # embedding model (fetched) or a trained model bundle
├── tests/             # pytest (`.venv/bin/python -m pytest`)
├── docs/adr/          # Architecture decision records
├── GLOSSARY.md        # Domain language: Account, Statement, Transaction, ...
├── src/               # React frontend
├── packaging/         # Container build, PyInstaller spec, icon source
└── ml/                # Training pipeline (not required at runtime)
```

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Backend health check |
| GET | `/api/reference` | Banks, Transaction kinds and Categories |
| GET | `/api/accounts` | List Accounts |
| POST | `/api/accounts` | Add an Account (`kind`: `credit_card` or `bank`) |
| DELETE | `/api/accounts/{id}` | Remove an Account and its Statements |
| GET | `/api/transactions` | List Transactions (filters: `account_id`, `month`, `category`, `kind`) |
| GET | `/api/spending/{month}` | Spending per Category (Purchases − Refunds) and cash withdrawn |
| POST | `/api/transactions/{id}/override` | Set or clear the Override (`kind`, `category`) |
| GET | `/api/budgets/{month}` | Each Category's Budget beside its Spending |
| PUT | `/api/budgets/{month}` | Set a Category's Budget from that month on (`amount_cents`, null removes it) |
| GET | `/api/backups` | Where Backups are saved |
| POST | `/api/backups` | Save a Backup (`password` optional; without one it's a plain SQLite copy) |
| POST | `/api/restore` | Replace all data with a Backup (multipart: `file`, `password` if encrypted) |
| GET, POST, PUT | `/api/lock` | The App lock: whether it's set and locked; lock now; set or change the password (`new`, `current`) |
| POST | `/api/lock/unlock`, `/api/lock/remove` | Unlock, or turn the App lock off (`password`). While locked, every other route answers 423 |
| POST | `/api/spreadsheets` | Save a Spreadsheet copy (a zip of CSV files) beside the Backups |
| POST | `/api/reports` | Save a Monthly report (`month`, `kind`: `pdf` or `csv`) beside the Backups |
| GET | `/api/statements` | List Statements, with how many of their charges pay for shared expenses |
| DELETE | `/api/statements/{id}` | Remove a Statement; returns the shared expenses it unlinks |
| GET, POST | `/api/cash` | Cash Purchases (`?month=YYYY-MM`); add one (`date`, `description`, `category`, `amount_cents`) |
| PUT, DELETE | `/api/cash/{id}` | Edit or remove a Cash Purchase |
| GET, POST | `/api/people` | People with their Balances; add one (`name`, `note`, `email`) |
| PUT, DELETE | `/api/people/{id}` | Edit or remove a Person |
| POST | `/api/people/{id}/settle` | Record the Settlement that brings a Balance to zero |
| GET, POST | `/api/groups` | Groups with their members; add one (`name`, `member_ids`) |
| GET, POST | `/api/shared` | Shared expenses (`?month=`); add one (`paid_by` null when you paid, `shares`, optional `transaction_id`) |
| PUT, DELETE | `/api/shared/{id}` | Edit or remove a shared expense |
| POST | `/api/shared/{id}/link` | Link to the Purchase that paid for it (`transaction_id`, null unlinks) |
| GET, POST | `/api/settlements` | Payments between you and a Person, any amount (`person_id`, `cents`, `direction`) |
| GET | `/api/links` | Suggested Links and the Unlinked shared expenses |
| POST | `/api/splitwise/preview`, `/api/splitwise/import` | Read a Splitwise export, then import it |
| POST | `/api/import/preview` | Read a Statement without saving it, for review (same fields as `/api/import`) |
| POST | `/api/import` | Import a Statement — PDF, CSV, OFX or QFX (multipart: `file`, optional `account_id`, `period_start`, `period_end`, and `review`: JSON `{fingerprint, skip, changes}` from a preview) |

An import the backend can't complete on its own returns `422` with a `problem` code:
`needs_account`, `needs_period`, `account_mismatch` or `no_transactions`. Nothing is stored.

## Privacy

- All data stored in `~/.local/share/splitlens/splitlens.db` (data from before the rename, in `~/.local/share/finance-app/`, is moved there on first start)
- Backups without a password are readable by anyone who has the file; encrypted ones need the password, which is never stored
- No network requests at runtime (localhost only)
- The API listens on `127.0.0.1` only, requires a random per-launch token, and only allows the app's own origin (CORS), so other programs and websites can't use it
- Your statements never leave your machine

## License

MIT — see [LICENSE](LICENSE)
