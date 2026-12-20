import os, io, time, statistics, secrets, base64
from demo import *
from engine import read_file
from reportlab.pdfgen.canvas import Canvas
from PIL import Image, ImageDraw, ImageFont


def metrics():
    t = []
    n = 0
    tp = fp = fn = correct = 0
    for i in range(12):
        for k in ["Invoice", "PO", "GRN"]:
            name = f"Sample Supplier {i}"
            gst = f"36TESTX{1234+i}B1Z0"
            text = example(k, i, "Printer paper", 20, 50, name, gst)
            if i % 3 == 1:
                text = text.replace("Supplier:", "Vendor:").replace(
                    "Date:", "Invoice date:"
                )
            if i % 3 == 2:
                text = text.replace("Supplier:", "Issued by:").replace(
                    "GSTIN:", "GST No:"
                )
            if i == 11:
                text = text.replace("Date:", "Document issued on:")
            b = io.BytesIO()
            c = Canvas(b)
            for j, line in enumerate(text.splitlines()):
                c.drawString(25, 780 - j * 24, line)
            c.save()
            start = time.perf_counter()
            d = parse(*read_file(b.getvalue(), "pdf"))
            t.append((time.perf_counter() - start) * 1000)
            n += 1
            correct += d["kind"] == k
            ref = {
                "Invoice": f"INV-{800+i}",
                "PO": f"PO-{4100+i}",
                "GRN": f"GR-{900+i}",
            }[k]
            truth = dict(
                po=f"PO-{4100+i}",
                ref=ref,
                gstin=gst,
                vendor=name,
                date="10 Dec 2026",
                items=[["Printer paper", "20", "50"]],
            )
            if k == "Invoice":
                truth.update(
                    total="1180", taxes=dict(CGST="90", SGST="90", IGST="", GST="")
                )
            for f, v in truth.items():
                tp += d[f] == v
                fp += bool(d[f]) and d[f] != v
                fn += d[f] != v
    print(
        "PDF",
        n,
        "correct",
        correct,
        "TP/FP/FN",
        tp,
        fp,
        fn,
        "precision",
        tp / (tp + fp),
        "recall",
        tp / (tp + fn),
        "median ms",
        round(statistics.median(t), 3),
    )
    cases = demo()["cases"]
    assert (
        cases[0]["delta"] == "3000.00"
        and "GRN quantity" in cases[1]["issues"]
        and "Missing GRN" in cases[3]["issues"]
    )
    print(
        "False alerts among clean cases",
        sum(bool(cases[i]["issues"]) for i in [2, 5]),
        "/2; semantic review",
        cases[4]["issues"],
    )
    if os.environ.get("TEST_OCR"):
        img = Image.new("RGB", (820, 280), "white")
        ImageDraw.Draw(img).multiline_text(
            (25, 25),
            "TAX INVOICE 284\nTotal: INR 3100.50",
            font=ImageFont.truetype("DejaVuSans.ttf", 48),
            fill="black",
            spacing=25,
        )
        b = io.BytesIO()
        img.save(b, "PNG")
        start = time.perf_counter()
        txt, score = read_file(b.getvalue(), "png")
        print(
            "Single cold OCR seconds", round(time.perf_counter() - start, 3), txt, score
        )
        assert parse(txt)["total"] == "3100.50"


def integration():
    from app import app, init, provision, origin
    from fastapi.testclient import TestClient

    init()
    s = secrets.token_hex(6)
    pw = secrets.token_urlsafe(20)

    def user(space, role):
        provision(space, role, role, pw)
        c = TestClient(app, headers={"Origin": origin})
        assert c.get("/api/work").status_code == 401
        assert (
            c.post(
                "/api/login", json=dict(space=space, login=role, password=pw)
            ).status_code
            == 200
        )
        return c

    admin = user(s, "admin")
    reader = user(s, "viewer")
    reviewer = user(s, "reviewer")
    other = user(s + "2", "reviewer")

    def push(c, t):
        return c.post(
            "/api/upload",
            json={"ext": "txt", "bytes": base64.b64encode(t.encode()).decode()},
        )

    docs = fixture()
    assert push(reader, docs[0]["text"]).status_code == 403
    for d in docs[:3]:
        a = push(admin, d["text"])
        assert a.status_code == 200 and not a.json()["duplicate"]
    assert push(admin, docs[0]["text"].upper()).status_code == 409
    assert other.get("/api/work").json()["cases"] == []
    ids = [d["id"] for d in reader.get("/api/work").json()["cases"][0]["docs"]]
    body = dict(ids=ids, note="Reviewed synthetic batch")
    assert other.post("/api/review", json=body).status_code == 409
    assert reader.post("/api/review", json=body).status_code == 403
    assert reviewer.post("/api/review", json=body).status_code == 200
    assert reader.get("/api/work").json()["cases"][0]["reviewed"]
    assert push(admin, docs[0]["text"] + "\nRevision").json()["duplicate"]
    assert (
        admin.post(
            "/api/vendor", json=dict(gstin=docs[0]["gstin"], name="Test")
        ).status_code
        == 200
    )
    assert other.get("/api/work").json()["vendors"] == []
    assert reader.post("/api/logout", json={}).status_code == 200
    assert reader.get("/api/work").status_code == 401
    print(
        "Postgres API pass. 2 repeat candidates flagged, 3 distinct imports unflagged."
    )


if __name__ == "__main__":
    metrics()
    if os.getenv("TEST_DB"):
        integration()
