# PaperRoute
A local English document classifier for small businesses. Open index.html directly in a modern browser. No sign-up, API keys or installation. Try Order, Receipt and Other, then confirm or override the suggestion and export the list.

## What it does
Paste plain text or open one UTF-8 .txt file up to 50 KB. A multinomial naive Bayes model trained on 12 synthetic examples scores distinct known words with Laplace smoothing and equal priors. A suggestion requires two known words, a single matching document marker and a log-score gap of at least 0.65. Otherwise an operator must choose a folder. This threshold is a heuristic, not a calibrated probability.

No network requests or permanent storage. CSV row numbers follow review order and exclude source text. The app does not move files. Refreshing clears the session. No OCR, PDF parsing, tax verification or bookkeeping. Never use a prediction as payment authorization.

## Reproduce checks
Use Python 3 with playwright installed. Run python -m playwright install chromium, then python test.py from this folder. These are functional checks using synthetic examples, not real-world accuracy measurements.

## Pilot question
Does review-assisted sorting save time compared with manual sorting? Test with permission on redacted documents from several vendors. Split by vendor, measure median seconds per document, incorrect suggestions per class and manual review rate. Keep human approval mandatory. Reject the idea if corrections consume the time saved.

## Prompt for the next experiment
Act as a skeptical ML evaluator. Given only the redacted examples I provide, separate templates by vendor, identify ambiguous labels and compare a keyword baseline with PaperRoute. Report sample counts, false positives and manual reviews. Never invent accuracy, user interviews or revenue. Propose one change and a test that could disprove its value.
