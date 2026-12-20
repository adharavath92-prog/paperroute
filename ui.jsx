import React, { useState as state, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  LayoutDashboard,
  Building2,
  History,
  Search,
  ArrowDownToLine,
  Upload,
  CheckCircle2,
  ShieldCheck,
  ChevronRight,
  FileText,
  LogOut,
  X,
  TriangleAlert,
  Scale,
  ChevronsUpDown,
} from "lucide-react";
import writeExcelFile from "write-excel-file/browser";
const sample = DEMO;
const number = (n) =>
  n == null || n === ""
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }).format(n);
async function api(path, body) {
  const r = await fetch(
    "./api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (r.status === 401 && path !== "login") {
    if (path === "work") return null;
    location.reload();
  }
  const j = await r.json();
  if (!r.ok) throw Error(j.detail || "Request failed");
  return j;
}
function download(list, xlsx) {
  const data = [
    [
      "Order",
      "Vendor",
      "GSTIN",
      "Invoice",
      "Total INR",
      "Matched line difference INR",
      "Issues",
      "Reviewed",
    ],
    ...list.map((c) =>
      [
        c.po,
        c.vendor,
        c.gstin,
        c.invoice,
        c.total,
        c.delta,
        c.issues.join(", "),
        c.reviewed ? "Yes" : "No",
      ].map((v) => v ?? ""),
    ),
  ];
  if (xlsx)
    return writeExcelFile(
      data.map((r, i) =>
        r.map((value) => ({
          value: String(value),
          type: String,
          fontWeight: i ? "normal" : "bold",
        })),
      ),
      { columns: data[0].map(() => ({ width: 26 })) },
    ).toFile("paperroute.xlsx");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [
        "\ufeff",
        data
          .map((r) =>
            r
              .map(
                (v) =>
                  '"' +
                  String(v)
                    .replace(/^([\s]*[=+@-])/, "'$1")
                    .replaceAll('"', '""') +
                  '"',
              )
              .join(","),
          )
          .join("\r\n"),
      ],
      { type: "text/csv" },
    ),
  );
  a.download = "paperroute.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const status = (c) =>
  c.reviewed ? "Reviewed" : c.issues.length ? "Needs review" : "Matched";
const Logo = () => (
  <div className="brand">
    <Layers />
    PaperRoute
  </div>
);
const Modal = ({ children, close, title }) => (
  <div className="shade">
    <section role="dialog" aria-modal="true" aria-label={title}>
      <div className="line">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </section>
  </div>
);
function App() {
  const [data, set] = state(undefined),
    [tab, T] = state(0),
    [query, Q] = state(""),
    [filter, F] = state("All"),
    [dialog, M] = state(""),
    [err, E] = state(""),
    [busy, B] = state(false);
  const run = async (fn) => {
    if (busy) return;
    B(true);
    E("");
    try {
      await fn();
    } catch (e) {
      E(e.message);
    } finally {
      B(false);
    }
  };
  const load = async () =>
    set(
      sample ? await (await fetch("./sample.json")).json() : await api("work"),
    );
  useEffect(() => {
    run(load);
  }, []);
  function reset(i) {
    T(i);
    Q("");
    F("All");
    M("");
    E("");
  }
  function submit(fn) {
    return (e) => {
      e.preventDefault();
      const obj = Object.fromEntries(new FormData(e.target));
      run(async () => {
        await fn(obj);
        await load();
        M("");
      });
    };
  }
  const error = err && <p role="alert">{err}</p>;
  if (data === undefined)
    return (
      <main>
        <Logo />
        {error || "Loading workspace…"}
      </main>
    );
  if (!data)
    return (
      <div className="auth">
        <form onSubmit={submit((v) => api("login", v))}>
          <Logo />
          <h1>Welcome back</h1>
          {["space", "login", "password"].map((k, i) => (
            <label key={k}>
              {["Workspace", "Username", "Password"][i]}
              <input required name={k} type={i === 2 ? "password" : "text"} />
            </label>
          ))}
          <button className="cta" disabled={busy}>
            Sign in
          </button>
          {error}
          <p>Ask your administrator for a workspace login.</p>
        </form>
      </div>
    );
  const { cases, history, vendors, role } = data;
  const list = cases.filter(
    (c) =>
      (filter === "All" || status(c) === filter) &&
      [c.vendor, c.po, c.invoice, c.gstin, ...c.issues]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const current = typeof dialog === "object" ? dialog : null;
  const close = () => {
    M("");
    E("");
  };
  const names = ["Reconciliation", "Vendors", "Audit trail"];
  async function importFiles({ file }) {
    if (file.size > 3500000) throw Error("Maximum 3.5 MB");
    const bytes = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result.split(",")[1]);
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
    await api("upload", {
      bytes,
      ext: file.name.split(".").pop().toLowerCase(),
    });
    reset(0);
  }
  return (
    <>
      <aside>
        <Logo />
        <nav>
          {[LayoutDashboard, Building2, History].map((Icon, i) => (
            <button
              key={i}
              onClick={() => reset(i)}
              className={tab === i ? "on" : ""}
            >
              <Icon />
              {names[i]}
            </button>
          ))}
        </nav>
        <div className="user">
          <ShieldCheck />
          <div>
            {data.space}
            <small>
              {sample ? "Synthetic demo" : data.user + " · " + role}
            </small>
          </div>
          {!sample && (
            <button
              aria-label="Sign out"
              onClick={() =>
                run(async () => {
                  await api("logout", {});
                  location.reload();
                })
              }
            >
              <LogOut />
            </button>
          )}
        </div>
      </aside>
      <main>
        <header className="line">
          <div>
            <small>PaperRoute &nbsp; / &nbsp; {data.space}</small>
            <h1>{names[tab]}</h1>
          </div>
          <div className="buttons">
            {tab === 0 && (
              <>
                <button onClick={() => M("export")}>
                  <ArrowDownToLine />
                  Export
                </button>
                {sample ? (
                  <button className="cta" onClick={() => M("guide")}>
                    Demo guide
                  </button>
                ) : (
                  role !== "viewer" && (
                    <button className="cta" onClick={() => M("import")}>
                      <Upload />
                      Import
                    </button>
                  )
                )}
              </>
            )}
            {tab === 1 && role === "admin" && (
              <button className="cta" onClick={() => M("vendor")}>
                Add or update vendor
              </button>
            )}
          </div>
        </header>
        {sample && (
          <div className="notice">
            <span>
              <strong>Interactive demo</strong> · Synthetic records only. Open a
              purchase order to compare all three documents.
            </span>
            <button onClick={() => M("guide")}>How it works</button>
          </div>
        )}
        {!dialog && error}
        {tab === 0 && (
          <>
            <div className="metrics">
              {["All", "Needs review", "Matched", "Reviewed"].map((f, i) => {
                const Icon = [Scale, TriangleAlert, CheckCircle2, ShieldCheck][
                  i
                ];
                return (
                  <button
                    key={i}
                    onClick={() => F(f)}
                    className={f === filter ? "selected" : ""}
                  >
                    <div className="line">
                      {i ? f : "Purchase orders"}
                      <Icon />
                    </div>
                    <strong>
                      {i
                        ? cases.filter((c) => status(c) === f).length
                        : cases.length}
                    </strong>
                  </button>
                );
              })}
            </div>
            <article>
              <div className="line tools">
                <h2>
                  {filter === "All" ? "All cases" : filter}{" "}
                  <small>{list.length}</small>
                </h2>
                <label className="search">
                  <Search />
                  <input
                    aria-label="Search cases"
                    placeholder="Search order, supplier, issue"
                    value={query}
                    onChange={(e) => Q(e.target.value)}
                  />
                </label>
              </div>
              <div className="row head">
                <span>Supplier & order</span>
                <span>Invoice total</span>
                <span>Finding</span>
                <span>Status</span>
              </div>
              {list.map((c, i) => (
                <button key={i} className="row" onClick={() => M(c)}>
                  <span className="vendor">
                    <i>{c.vendor.slice(0, 2).toUpperCase() || "?"}</i>
                    <div>
                      <b>{c.vendor || "Unknown supplier"}</b>
                      <small>
                        {c.po} · {c.invoice || "No invoice"}
                      </small>
                    </div>
                  </span>
                  <b>{number(c.total)}</b>
                  <span className="issue">
                    {c.issues[0] || "No flags"}
                    {c.issues.length > 1 ? " +" + (c.issues.length - 1) : ""}
                  </span>
                  <span
                    className={
                      status(c) === "Needs review" ? "pill amber" : "pill"
                    }
                  >
                    {status(c)}
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {!list.length && (
                <p>
                  No matching cases.{" "}
                  {cases.length
                    ? "Try another filter."
                    : "Import an invoice, order and goods receipt."}
                </p>
              )}
            </article>
            <p>
              INR amounts · Invoice totals include listed taxes. A match never
              authorises payment.
            </p>
          </>
        )}
        {tab === 1 && (
          <article>
            <h2>Supplier directory</h2>
            {vendors.map((v) => (
              <button
                className="entry"
                key={v.gstin}
                onClick={() => {
                  reset(0);
                  Q(v.gstin);
                }}
              >
                <Building2 />
                <div>
                  {v.name}
                  <small>{v.gstin}</small>
                </div>
                <ChevronRight />
              </button>
            ))}
            {!vendors.length && <p>No registered suppliers yet.</p>}
          </article>
        )}
        {tab === 2 && (
          <article>
            <h2>Latest events</h2>
            {history.map((h, i) => (
              <div className="entry" key={i}>
                <History />
                <div>
                  {h.action}
                  <small>
                    {h.actor} · {h.stamp}
                  </small>
                </div>
              </div>
            ))}
          </article>
        )}
        {dialog && (
          <Modal
            close={close}
            title={
              current
                ? current.po
                : {
                    export: "Export visible cases",
                    guide: "Three-way matching",
                    vendor: "Save supplier",
                    import: "Import document",
                  }[dialog]
            }
          >
            {dialog === "guide" && (
              <>
                <p>
                  Start with Deccan Office. Compare the invoiced rate against
                  the order. Then open Lotus Packaging to spot a short delivery.
                </p>
                <p>
                  PaperRoute groups by supplier GSTIN and order number. It
                  checks invoice arithmetic and compares quantities and unit
                  prices. Product name changes require manual confirmation.
                </p>
                <p>
                  This preview uses precomputed examples. The self-hosted
                  edition supports private workspaces, imports and audit notes.
                </p>
              </>
            )}
            {dialog === "export" && (
              <>
                <p>
                  {list.length} visible cases. Files include supplier and
                  invoice details.
                </p>
                <div className="buttons">
                  {["CSV", "Excel"].map((x, i) => (
                    <button
                      key={x}
                      onClick={() => run(() => download(list, i))}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </>
            )}
            {dialog === "import" && (
              <form onSubmit={submit(importFiles)}>
                <p>
                  One English PDF, image or TXT file. Up to 3.5 MB and 10 PDF
                  pages. Data is sent to this workspace server.
                </p>
                <input
                  type="file"
                  required
                  name="file"
                  accept=".jpg,.jpeg,.png,.pdf,.txt"
                />
                <button disabled={busy} className="cta">
                  {busy ? "Reading…" : "Import"}
                </button>
              </form>
            )}
            {dialog === "vendor" && (
              <form onSubmit={submit((v) => api("vendor", v))}>
                <label>
                  Business name
                  <input required name="name" />
                </label>
                <label>
                  GSTIN
                  <input required name="gstin" maxLength={15} />
                </label>
                <button className="cta" disabled={busy}>
                  Save supplier
                </button>
              </form>
            )}
            {current && (
              <>
                <h3>
                  {current.vendor} · {current.invoice}
                </h3>
                <p>
                  {current.gstin} · Invoice {number(current.total)}
                </p>
                <div className="banner">
                  Invoice minus order, before tax{" "}
                  <strong>
                    {current.delta === null
                      ? "Unresolved"
                      : number(current.delta)}
                  </strong>
                </div>
                <h3>
                  {current.issues.length
                    ? "Review findings"
                    : "No discrepancies detected"}
                </h3>
                {current.issues.map((x) => (
                  <div key={x} className="flag">
                    <TriangleAlert />
                    {x}
                  </div>
                ))}
                {current.checks.map((r, i) => (
                  <div key={i} className="check">
                    {["PO", "Invoice", "GRN"].map((k) => (
                      <div key={k}>
                        <small>
                          {
                            {
                              PO: "Order",
                              Invoice: "Invoice",
                              GRN: "Goods receipt",
                            }[k]
                          }
                        </small>
                        <b>{r[k]?.[0] || "Unmatched"}</b>
                        <div>
                          {r[k] ? r[k][1] + " × " + number(r[k][2]) : "—"}
                        </div>
                        {r.similarity[k] != null && r.similarity[k] < 1 && (
                          <small>Similarity {r.similarity[k]}</small>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
                <h3>Source text</h3>
                {current.docs.map((d) => (
                  <details key={d.id}>
                    <summary>
                      {d.kind} · {d.ref}{" "}
                      {d.ocr != null ? " · OCR minimum " + d.ocr : ""}
                    </summary>
                    <pre>{d.text}</pre>
                  </details>
                ))}
                {role !== "viewer" && !current.reviewed && (
                  <form
                    onSubmit={submit((v) =>
                      api("review", {
                        ...v,
                        ids: current.docs.map((d) => d.id),
                      }),
                    )}
                  >
                    <label>
                      Review note
                      <input name="note" required maxLength={300} />
                    </label>
                    <button className="cta" disabled={busy}>
                      Record review
                    </button>
                  </form>
                )}
              </>
            )}
            {error}
          </Modal>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
