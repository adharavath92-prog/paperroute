"""PaperRoute: conservative, single-currency three-way matching."""

import os, re, hashlib, io
from functools import lru_cache
from decimal import Decimal as D, ROUND_HALF_UP
from pathlib import Path
import numpy as np
from PIL import Image
import pypdfium2 as pdf

ROOT = Path(os.environ.get("MODEL_DIR", "models"))


def money(n):
    return str(D(n).quantize(D(".01"), rounding=ROUND_HALF_UP))


def norm(s):
    return " ".join(s.casefold().split())


def digest(s):
    return hashlib.sha256(norm(s).encode()).hexdigest()


@lru_cache(1)
def embeddings():
    import onnxruntime as ort
    from tokenizers import Tokenizer

    t = Tokenizer.from_file(str(ROOT / "mini/tokenizer.json"))
    t.enable_truncation(max_length=256)
    t.enable_padding()
    opt = ort.SessionOptions()
    opt.intra_op_num_threads = 2
    return t, ort.InferenceSession(
        str(ROOT / "mini/model_quint8_avx2.onnx"),
        opt,
        providers=["CPUExecutionProvider"],
    )


def similarity(a, b):
    if norm(a) == norm(b):
        return 1.0
    if not (ROOT / "mini/model_quint8_avx2.onnx").exists():
        return None
    t, m = embeddings()
    enc = t.encode_batch([a, b])
    x = {
        k: np.array([getattr(e, v) for e in enc], dtype=np.int64)
        for k, v in [
            ("input_ids", "ids"),
            ("attention_mask", "attention_mask"),
            ("token_type_ids", "type_ids"),
        ]
    }
    mask = x["attention_mask"][:, :, None]
    vectors = (m.run(None, {i.name: x[i.name] for i in m.get_inputs()})[0] * mask).sum(
        1
    ) / mask.sum(1)
    u, v = vectors
    return round(float(u @ v / (np.linalg.norm(u) * np.linalg.norm(v))), 3)


@lru_cache(1)
def ocr_model():
    os.environ["PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK"] = "True"
    from paddleocr import PaddleOCR

    det, rec = "PP-OCRv5_mobile_det", "en_PP-OCRv5_mobile_rec"
    return PaddleOCR(
        text_detection_model_name=det,
        text_recognition_model_name=rec,
        text_detection_model_dir=str(ROOT / det),
        text_recognition_model_dir=str(ROOT / rec),
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        device="cpu",
        enable_mkldnn=False,
        cpu_threads=2,
    )


def read_file(data, ext):
    scores = []

    def scan(image):
        if image.width * image.height > 14000000:
            raise ValueError("Image too large")
        r = ocr_model().predict(np.array(image.convert("RGB"))[:, :, ::-1].copy())[0]
        scores.extend(map(float, r["rec_scores"]))
        return "\n".join(r["rec_texts"])

    if ext == "txt":
        s = data.decode("utf-8-sig")
    elif ext == "pdf":
        chunks = []
        with pdf.PdfDocument(data) as document:
            if len(document) > 10:
                raise ValueError("10 pages maximum")
            for p in document:
                tp = p.get_textpage()
                txt = tp.get_text_bounded()
                tp.close()
                if len(txt.strip()) < 10:
                    if p.get_width() * p.get_height() * 4 > 14000000:
                        raise ValueError("Page too large")
                    txt = scan(p.render(scale=2).to_pil())
                chunks.append(txt)
        s = "\n".join(chunks)
    elif ext in ["png", "jpg", "jpeg"]:
        s = scan(Image.open(io.BytesIO(data), formats=["PNG", "JPEG"]))
    else:
        raise ValueError("Use PDF, PNG, JPG or TXT")
    if not s.strip() or len(s) > 50000:
        raise ValueError("No readable text or over 50k characters")
    return s, round(min(scores), 3) if scores else None


def parse(text, ocr=None):
    def get(pattern):
        m = re.search(pattern, text, re.I | re.M)
        return m[1].strip() if m else ""

    kind = get(
        r"^\s*(tax invoice|invoice|purchase order|goods receipt(?: note)?|GRN)\b"
    ).lower()
    k = {
        "tax invoice": "Invoice",
        "invoice": "Invoice",
        "purchase order": "PO",
        "goods receipt": "GRN",
        "goods receipt note": "GRN",
        "grn": "GRN",
    }.get(kind, "Unknown")

    def field(label):
        return get(
            r"^\s*(?:"
            + label
            + r")[ \t]*(?:no\.?|number)?[ \t]*[:#-]?[ \t]*\n?[ \t]*([^\r\n]+)"
        )

    gst = get(r"\b(\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9])\b").upper()

    def amount(label):
        n = get(
            r"^[ \t]*(?:"
            + label
            + r")\b\s*:?\s*(?:INR|Rs\.?|₹)?\s*([0-9,]{1,16}(?:\.\d{1,3})?)[ \t]*\r?$"
        )
        return n.replace(",", "")

    po = field("PO|purchase order").upper()
    ref = (
        po
        if k == "PO"
        else field("(?:tax )?invoice|GRN|goods receipt(?: note)?").upper()
    )
    items = []
    for name, q, p in re.findall(
        r"^\s*(?:Item\s*:\s*)?([^|\r\n]{1,100})\s*\|\s*(\d{1,8}(?:\.\d{1,3})?)\s*\|\s*(?:₹|INR)?\s*([\d,]{1,14}(?:\.\d{1,2})?)\s*$",
        text,
        re.M | re.I,
    ):
        items.append([name.strip(), q, p.replace(",", "")])
    if (
        not items
        and field("Item|Product|Description")
        and amount("Qty|Quantity")
        and amount("Unit price|Rate")
    ):
        items = [
            [
                field("Item|Product|Description"),
                amount("Qty|Quantity"),
                amount("Unit price|Rate"),
            ]
        ]
    taxes = {x: amount(x) for x in ("CGST", "SGST", "IGST", "GST")}
    return dict(
        kind=k,
        ref=ref,
        po=po,
        vendor=field("Supplier|Vendor|Seller|Issued by"),
        gstin=gst,
        date=field("Date|Invoice date"),
        total=amount("Grand total|Invoice total|Total"),
        taxes=taxes,
        items=items,
        text=text,
        ocr=ocr,
        fingerprint=digest(text),
    )


def reconcile(docs):
    groups = {}
    for d in docs:
        groups.setdefault((d["gstin"], d["po"] or d["id"]), []).append(d)
    cases = []
    for (gst, po), ds in groups.items():
        flags = []
        checks = []
        values = {}
        delta = D(0)
        for kind in ("Invoice", "PO", "GRN"):
            matches = [d for d in ds if d["kind"] == kind]
            if not matches:
                flags.append("Missing " + kind)
            if len(matches) > 1:
                flags.append("Multiple " + kind + " documents")
            if matches:
                values[kind] = matches[0]
        inv = values.get("Invoice", {})
        for d in ds:
            if d.get("duplicate"):
                flags.append("Possible duplicate")
            if (
                not all(d.get(k) for k in ("gstin", "po", "ref", "vendor", "items"))
                or d["kind"] == "Unknown"
            ):
                flags.append("Incomplete extraction")
            if d.get("ocr") is not None and d["ocr"] < 0.90:
                flags.append("Low OCR confidence")
            if any(D(q) <= 0 or D(p) <= 0 for _, q, p in d["items"]):
                flags.append("Check zero values")
            if len({norm(x[0]) for x in d["items"]}) != len(d["items"]):
                flags.append("Repeated product")
        if len({norm(d["vendor"]) for d in ds}) > 1:
            flags.append("Vendor mismatch")
        if inv:
            tax = inv["taxes"]
            if tax["GST"] and any(tax[t] for t in ("CGST", "SGST", "IGST")):
                flags.append("Check overlapping tax labels")
            if not inv["total"] or not inv["date"]:
                flags.append("Missing invoice total or date")
            base = sum((D(q) * D(p) for _, q, p in inv["items"]), D(0))
            if inv["total"] and money(
                base + sum(D(t or 0) for t in tax.values())
            ) != money(inv["total"]):
                flags.append("Invoice arithmetic")
        if len(values) == 3:
            remaining = {k: list(values[k]["items"]) for k in ("PO", "GRN")}
            for name, q, p in inv["items"]:
                row = {"Invoice": [name, q, p], "similarity": {}, "issues": []}
                for k, lines in remaining.items():
                    ranks = sorted(
                        [
                            ((similarity(name, line[0]) or 0), i)
                            for i, line in enumerate(lines)
                        ],
                        reverse=True,
                    )
                    if not ranks or ranks[0][0] < 0.65:
                        row["issues"].append("Unmatched " + k)
                        continue
                    score, i = ranks[0]
                    line = lines.pop(i)
                    row[k] = line
                    row["similarity"][k] = score
                    if norm(name) != norm(line[0]):
                        row["issues"].append("Verify " + k + " description")
                    if D(q) != D(line[1]):
                        row["issues"].append(k + " quantity")
                    if k == "PO":
                        if D(p) != D(line[2]):
                            row["issues"].append("Unit price")
                        delta += D(q) * D(p) - D(line[1]) * D(line[2])
                checks.append(row)
                flags.extend(row["issues"])
            if any(remaining.values()):
                flags.append("Extra order or receipt lines")
        cases.append(
            dict(
                po=po,
                gstin=gst,
                vendor=ds[0]["vendor"],
                invoice=inv.get("ref", ""),
                docs=ds,
                checks=checks,
                issues=list(dict.fromkeys(flags)),
                delta=(
                    money(delta)
                    if checks
                    and all("PO" in x for x in checks)
                    and not any(
                        x.startswith(("Extra", "Multiple", "Verify PO", "Repeated"))
                        for x in flags
                    )
                    else None
                ),
                total=inv.get("total", ""),
                reviewed=all(d.get("reviewed") for d in ds),
            )
        )
    return cases
