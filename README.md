# PaperRoute Intelligence 3.0
A review tool for Indian small businesses. Compare English INR invoices, purchase orders and goods receipts. No automated payments. Keep version 2 on main. The 3.0 branch is a separate pilot with separate storage. It cannot read version 2 accounts.

## Quick start • self-hosted pilot
Use an x86-64 Linux machine with AVX2, Docker Compose, internet access for setup and several GB of free storage. The following starts a loopback-only demo with a persistent local PostgreSQL volume. Create .env once in a clean checkout and keep it private.

    git clone --branch intelligence-v3 https://github.com/adharavath92-prog/paperroute.git
    cd paperroute
    umask 077
    test -e .env || echo "DB_PASSWORD=$(openssl rand -hex 24)" >.env
    docker compose up --build -d
    docker compose exec web python app.py shop owner admin
    docker compose exec web python app.py shop clerk reviewer
    docker compose exec web python app.py shop observer viewer

Enter a different long passphrase at each prompt. Visit http://localhost:7860 in the same machine. Workspace shop, username owner. Repeat with another workspace slug to provision a separate customer. Admins edit the supplier directory, reviewers and admins import and record reviews, viewers can read and export. Vendor edits use GSTIN as key. The review note records the decision, and discrepancies remain visible. Never infer payment approval from Reviewed.

## Native setup (tested components)
Python 3.12, Node 24, PostgreSQL 16 and Linux system libraries listed in Dockerfile. Create an empty disposable database with a dedicated database owner. Set DATABASE_URL in the process environment via a secret store. No database secrets belong in Git. Run in the checkout:

    python -m venv .venv
    . .venv/bin/activate
    pip install -r requirements.txt
    python fetch_models.py
    npm ci
    npm run build
    python app.py shop owner admin
    uvicorn app:app --host 127.0.0.1 --port 7860

Open http://localhost:7860. Use that exact origin. The frontend only talks to its own API. For reproducible synthetic documents, run the following in a temporary private directory with demo.py on your Python path, or in an untracked checkout:

    python -c "from demo import fixture; from pathlib import Path; [Path('sample-'+d['id']+'.txt').write_text(d['text']) for d in fixture()]"

Import sample-0.txt, sample-1.txt and sample-2.txt. Open Deccan Office. Compare 20 × 1,650 with 20 × 1,500, a difference of INR 3,000 before taxes. Try the following three files for a short delivery. Only use generated or consented redacted data. Files are read into memory. Extracted text is persisted in PostgreSQL. Previews display extracted text only.

## Input limits
English labelled records, one document per file. TXT, PNG, JPEG, selectable or scanned PDF up to 10 pages, 3.5 MB and 50,000 characters. Provide supplier, supplier GSTIN, PO number, document number, date and one line per product in the example format. Receipts also require a unit rate in this pilot. No arbitrary table reconstruction or GST registration lookup. Example:

    Tax invoice: INV-800
    PO: PO-4100
    Date: 10 Dec 2026
    Supplier: Deccan Office
    GSTIN: 36DEMOA1000A1Z0
    Item: Printer cartridges | 20 | 1650
    CGST: 2970
    SGST: 2970
    Grand total: INR 38940

## How it works
PDFium extracts embedded text. Image-only or very sparse pages use PaddleOCR. A heading recogniser classifies document type. Label patterns extract fields. Normalised exact text repeats are rejected. Same GSTIN, reference and type with different text are flagged. Grouping uses supplier GSTIN and order reference. Decimal arithmetic with half-up rounding checks totals and differences. Exact product names take priority, then greedy MiniLM cosine similarity at 0.65. Non-identical names always require review, as do OCR scores below 0.90. Neither threshold is calibrated. OCR can omit lines entirely. Multiple shipments, discounts, freight, foreign currencies and tax rounding may need manual reconciliation.

## Reproduction and release
Run python validate.py with the downloaded models. Set TEST_OCR=1 for image inference with DejaVu Sans installed. TEST_DB=1 writes synthetic records and random test users, so set DATABASE_URL to an isolated test database first. See VALIDATION.md.

To create a static Space, use a separate checkout, run python demo.py with the models present, then npm ci and npm run demo. Publish only index.html, design.css, bundle.js, sample.json and the Space metadata README. The static build uses read-only synthetic data. Run npm run build again before serving the authenticated version. No model weights, credentials or uploads belong on the Space.

## Pilot boundary
Sessions expire after eight hours. Argon2id, HTTP-only cookies, strict origin checks, rate limiting and workspace-scoped SQL are implemented. This is not independently audited. The local Compose setup uses the database owner account. Before any public customer deployment add least-privilege database roles, row-level policies, isolated parsing workers, resource limits, TLS with exact ORIGIN, account revocation, retention and deletion controls, backup restoration tests and a security review. Do not expose the Compose database or use production documents.
