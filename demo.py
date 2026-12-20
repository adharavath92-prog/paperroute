from engine import parse, reconcile, digest


def example(kind, idx, product, qty, rate, name, gst):
    po = "PO-" + str(4100 + idx)
    title = {
        "Invoice": f"Tax invoice: INV-{800+idx}",
        "PO": "Purchase order: " + po,
        "GRN": f"Goods receipt: GR-{900+idx}",
    }[kind]
    linked = "" if kind == "PO" else "PO: " + po + "\n"
    text = f"{title}\n{linked}Date: 10 Dec 2026\nSupplier: {name}\nGSTIN: {gst}\nItem: {product} | {qty} | {rate}"
    if kind == "Invoice":
        text += f"\nCGST: {qty*rate*9//100}\nSGST: {qty*rate*9//100}\nGrand total: INR {qty*rate*118//100}"
    return text


def fixture():
    docs = []
    for i, (name, item, q, rate) in enumerate(
        [
            ("Deccan Office", "Printer cartridges", 20, 1500),
            ("Lotus Packaging", "Cardboard boxes", 100, 40),
            ("Granite Works", "Floor tiles", 40, 800),
            ("Blue Loom", "Cotton rolls", 50, 300),
            ("Lake Paper", "A4 copy paper", 60, 250),
            ("Orbit Supply", "Steel shelves", 8, 2500),
        ]
    ):
        gst = f"36DEMOA{1000+i}A1Z0"
        for k in ["Invoice", "PO", "GRN"]:
            if i == 3 and k == "GRN":
                continue
            s = example(
                k,
                i,
                "A4 copier paper" if i == 4 and k == "PO" else item,
                q - 10 if i == 1 and k == "GRN" else q,
                rate + 150 if i == 0 and k == "Invoice" else rate,
                name,
                gst,
            )
            docs.append(dict(parse(s), id=str(len(docs)), reviewed=False))
    return docs


def demo():
    docs = fixture()
    return dict(
        user="Demo",
        role="viewer",
        space="Sample company",
        demo=True,
        cases=reconcile(docs),
        vendors=[
            dict(name=d["vendor"], gstin=d["gstin"])
            for d in docs
            if d["kind"] == "Invoice"
        ],
        history=[
            dict(action="Imported synthetic batch", actor="Demo", stamp="10 Dec 2026")
        ],
    )


if __name__ == "__main__":
    import json

    open("sample.json", "w").write(json.dumps(demo(), ensure_ascii=False))
