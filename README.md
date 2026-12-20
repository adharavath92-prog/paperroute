# PaperRoute

[Open the live document inbox](https://adharavath92-prog.github.io/paperroute/)

A browser-based prototype for sorting invoices, purchase orders and receipts. Try the four guest examples first. Open a row to inspect the text, correct its folder and INR amount, then confirm. Only confirmed invoices contribute to the invoice total. This is not a ledger or payment authorisation system.

## Workflows
- Paste text or import up to 20 English TXT or text-based PDFs at once. Limit per file is 5 MB, 25 PDF pages and 50,000 extracted characters. Scans need separate OCR. Some PDFs have unreliable reading order.
- Review every new record. Duplicate checks compare lowercased text with normalised whitespace. Amounts use simple labelled INR patterns and must be checked manually.
- Search by text, name, note or folder. Filter by status or category. Export visible rows to an unencrypted CSV, including names and notes but excluding source text.
- Create a local account **before** importing anything to keep. Entering a workspace clears guest data. Lock when leaving. Auto-lock checks every 10 seconds after 15 minutes of inactivity while the page is running.

## Storage limits and privacy
Guest changes disappear on refresh. Local accounts are specific to this browser profile, device and origin. No server account, email recovery, cross-device sync or remote backup exists. A forgotten passphrase or erased browser data can permanently lose access. Keep originals separately. A CSV cannot restore source text.

Account names are visible in local storage. Each workspace stores an encrypted JSON snapshot using browser Web Crypto, PBKDF2-SHA256 (600,000 iterations, random salt) and AES-GCM with a fresh IV per save. No network upload of document content. Storage is limited by browser quota. Use one tab at a time. Other scripts hosted on the same GitHub Pages origin share storage access. This prototype has not undergone a security audit. Use redacted examples, avoid confidential or regulated data and use a separate origin before real customer pilots.

## How suggestions work
A multinomial naïve Bayes model uses 12 synthetic examples, distinct known tokens, equal priors and Laplace smoothing. Suggestions require at least two recognised words, one consistent category marker and a log-score gap of 0.65. Otherwise manual choice is required. No real-world accuracy claim. Test time saved, errors per category and review rate against manual filing using consented redacted documents from unseen vendors.

## Run locally
Serve the repository over localhost with Python 3 using python -m http.server 8095 --bind 127.0.0.1 and visit http://127.0.0.1:8095/. Use HTTPS for hosted workspaces. Direct file opening does not support all features.

## Tests
Install playwright and reportlab with pip, run python -m playwright install chromium and run python test.py while the local server runs. Tests use temporary browser contexts at 360 and 1280 pixels. No customer records are needed.

## Sources
Vanilla JavaScript and CSS. Bundled Mozilla PDF.js 5.4.624 and Lucide icons. See PDFJS-LICENSE.txt and LUCIDE-LICENSE.txt.
