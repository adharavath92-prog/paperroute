const $ = (id) => document.getElementById(id);
const examples = {
  Invoice: [
    "tax invoice gst amount due payment terms",
    "invoice balance due payable net bill to",
    "invoice number vendor gst subtotal due date",
    "tax invoice total outstanding payment due",
  ],
  "Purchase order": [
    "purchase order po quantity delivery address",
    "order number buyer supplier delivery schedule",
    "purchase order ship to quantity ordered",
    "po number purchase order delivery terms units",
  ],
  Receipt: [
    "payment receipt paid cash received",
    "receipt transaction successful paid via upi",
    "receipt payment received thank you",
    "cash receipt transaction id paid in full",
  ],
};
const labels = Object.keys(examples),
  tokens = (s) => s.toLowerCase().match(/[a-z]+/g) || [];
const data = Object.values(examples).map((a) => tokens(a.join(" "))),
  vocab = new Set(data.flat());
const markers = [
  /\binvoice\b|\bbalance due\b/i,
  /\bpurchase order\b|\bpo\b/i,
  /\breceipt\b|\bpayment received\b/i,
];
function classify(s) {
  const words = [...new Set(tokens(s).filter((w) => vocab.has(w)))];
  const scores = data
    .map((a, i) => ({
      i,
      n: words.reduce(
        (sum, w) =>
          sum +
          Math.log(
            (1 + a.filter((x) => x === w).length) / (vocab.size + a.length),
          ),
        0,
      ),
    }))
    .sort((a, b) => b.n - a.n);
  const best = scores[0].i,
    ok =
      words.length >= 2 &&
      markers.filter((x) => x.test(s)).length === 1 &&
      markers[best].test(s) &&
      scores[0].n - scores[1].n >= 0.65;
  return {
    label: ok ? labels[best] : "Review",
    why:
      (ok
        ? "Matched words: "
        : "Weak or conflicting evidence. Check manually. Recognised: ") +
      (words.slice(0, 8).join(", ") || "none"),
  };
}
const svg = (n) => '<svg aria-hidden="true"><use href="#i-' + n + '"/></svg>',
  esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const folders = [...labels, "Other"],
  opts = folders.map((f) => "<option>" + f + "</option>").join("");
$("type").insertAdjacentHTML("beforeend", opts + "<option>Review</option>");
document
  .querySelectorAll("[data-i]")
  .forEach((e) => e.insertAdjacentHTML("afterbegin", svg(e.dataset.i)));
const box = $("modal"),
  views = ["Inbox", "Needs review", "Confirmed"],
  icons = ["inbox", "clock", "circle-check", "indian-rupee"];
let rows = [],
  visible = [],
  view = 0,
  account = "",
  key = null,
  salt,
  version,
  busy = false;
function report(msg) {
  $(box.open ? "err" : "feedback").textContent = msg;
}
function modal(title, html) {
  $("heading").textContent = title;
  $("body").innerHTML = html;
  $("err").textContent = "";
  if (!box.open) box.showModal();
}
$("close").onclick = () => {
  if (!busy) box.close();
};
box.oncancel = (e) => {
  if (busy) e.preventDefault();
};
box.onclose = () => {
  if (!box.open) $("body").replaceChildren();
};
function guard(fn) {
  return async (e) => {
    e?.preventDefault();
    if (busy) return;
    busy = true;
    try {
      await fn(e);
    } catch (err) {
      report(
        err.name === "QuotaExceededError"
          ? "Browser storage full. Remove documents or export your list."
          : err.message || "Unable to complete action.",
      );
    } finally {
      busy = false;
    }
  };
}
const rand = (n) => crypto.getRandomValues(new Uint8Array(n)),
  encoder = new TextEncoder(),
  prefix = "paperroute:v2:";
async function derive(p, s) {
  const base = await crypto.subtle.importKey(
    "raw",
    encoder.encode(p),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: s, iterations: 600000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
async function encrypt(k, s, r) {
  const iv = rand(12),
    bytes = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        k,
        encoder.encode(JSON.stringify(r)),
      ),
    );
  let str = "";
  for (let i = 0; i < bytes.length; i += 16384)
    str += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return JSON.stringify({ iv: [...iv], salt: [...s], data: btoa(str) });
}
function login(create) {
  modal(
    create ? "Create local account" : "Log in locally",
    '<p class="hint">Records stay encrypted in this browser on this device. No cloud sync or password reset. Clearing site data erases the account. Use a unique passphrase.</p><form id="login"><label>Workspace name<input id="name" required autocomplete="username" maxlength="36" pattern="[A-Za-z0-9_]{2,36}" placeholder="Letters, numbers or underscore"></label><label>Passphrase<input type="password" id="pw" required minlength="12" maxlength="200" placeholder="At least 12 characters" autocomplete="' +
      (create ? "new" : "current") +
      '-password"></label>' +
      (create
        ? '<label>Repeat passphrase<input type="password" required id="repeat" autocomplete="new-password"></label>'
        : "") +
      '<p class="hint">Guest documents will be cleared on entry. Export anything you need first.</p><button class="primary">' +
      (create ? "Create account" : "Log in") +
      '</button></form><button class="link" id="switch">' +
      (create ? "Already registered? Log in" : "Create a local account") +
      "</button>",
  );
  $("switch").onclick = () => {
    if (!busy) login(!create);
  };
  $("login").onsubmit = guard(async () => {
    const name = $("name").value.toLowerCase(),
      p = $("pw").value,
      id = prefix + name,
      raw = localStorage.getItem(id);
    if (create && raw) throw Error("Workspace name already in use.");
    if (create && p !== $("repeat").value)
      throw Error("Passphrases do not match.");
    if (!create && !raw) throw Error("Check the name, passphrase and browser.");
    const v = raw ? JSON.parse(raw) : null,
      s = v ? Uint8Array.from(v.salt) : rand(16),
      k = await derive(p, s);
    let r = [],
      stored = raw;
    if (create) {
      stored = await encrypt(k, s, []);
      if (localStorage.getItem(id)) throw Error("Name already taken.");
      localStorage.setItem(id, stored);
    } else
      try {
        r = JSON.parse(
          new TextDecoder().decode(
            await crypto.subtle.decrypt(
              { name: "AES-GCM", iv: Uint8Array.from(v.iv) },
              k,
              Uint8Array.from(atob(v.data), (c) => c.charCodeAt(0)),
            ),
          ),
        );
      } catch {
        throw Error("Cannot unlock. Check the name and passphrase.");
      }
    key = k;
    salt = s;
    account = name;
    version = stored;
    rows = r;
    box.close();
    resetView();
  });
}
async function save(next) {
  if (key) {
    const stored = await encrypt(key, salt, next);
    if (localStorage.getItem(prefix + account) !== version)
      throw Error("Account changed in another tab. Log in again.");
    localStorage.setItem(prefix + account, stored);
    version = stored;
  }
  rows = next;
  draw();
}
function logout() {
  key = salt = version = null;
  account = "";
  rows = [];
  box.close();
  resetView();
}
$("auth").onclick = () => {
  if (!busy) account ? logout() : login(false);
};
$("join").onclick = () => login(true);
let activity = Date.now();
for (const event of ["pointerdown", "keydown", "input"])
  addEventListener(event, () => (activity = Date.now()));
setInterval(() => {
  if (account && !busy && Date.now() - activity > 900000) logout();
}, 10000);
addEventListener("pagehide", () => {
  if (account) logout();
});
function money(n) {
  return n === null
    ? "—"
    : n.toLocaleString("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      });
}
function resetView(n = 0) {
  view = n;
  $("q").value = "";
  $("type").value = "";
  $("feedback").textContent = "";
  draw();
}
function draw() {
  $("guest").style.display = account ? "none" : "";
  $("who").textContent = account || "Guest";
  $("mode").textContent = account ? "Encrypted locally" : "Session only";
  $("auth").innerHTML =
    svg(account ? "lock" : "log-in") + (account ? "Lock" : "Log in");
  $("eyebrow").textContent = (account || "Workspace") + "   /   " + views[view];
  $("title").textContent = ["Document inbox", "Needs review", "Confirmed"][
    view
  ];
  let confirmed = rows.filter((r) => r.ok),
    c = [
      rows.length,
      rows.length - confirmed.length,
      confirmed.length,
      money(
        confirmed
          .filter((r) => r.folder === "Invoice")
          .reduce((n, r) => n + (r.amount || 0), 0),
      ),
    ];
  $("nav").innerHTML = views
    .map(
      (v, i) =>
        '<button data-v="' +
        i +
        '" class="' +
        (view === i ? "active" : "") +
        '">' +
        svg(icons[i]) +
        v +
        "<span>" +
        c[i] +
        "</span></button>",
    )
    .join("");
  $("stats").innerHTML = [
    "Documents",
    "Needs review",
    "Confirmed",
    "Invoice total",
  ]
    .map(
      (v, i) =>
        '<button class="metric" data-v="' +
        Math.min(i, 2) +
        '"><div>' +
        v +
        "<b data-i>" +
        svg(icons[i]) +
        "</b></div><strong>" +
        c[i] +
        "</strong></button>",
    )
    .join("");
  document.querySelectorAll("[data-v]").forEach(
    (b) =>
      (b.onclick = () => {
        resetView(Math.min(+b.dataset.v, 2));
        if (+b.dataset.v === 3) {
          $("type").value = "Invoice";
          draw();
        }
      }),
  );
  const query = $("q").value.toLowerCase().trim(),
    f = $("type").value;
  visible = rows.filter(
    (r) =>
      (!view || r.ok === (view === 2)) &&
      (!f || r.folder === f) &&
      [r.name, r.text, r.note, r.folder]
        .join(" ")
        .toLowerCase()
        .includes(query),
  );
  $("num").textContent = visible.length;
  $("csv").disabled = !visible.length;
  $("rows").innerHTML =
    visible
      .map(
        (r, i) =>
          '<button class="grid" data-row="' +
          i +
          '"><span class="file"><b data-i class="' +
          r.folder +
          '">' +
          svg(r.folder === "Receipt" ? "receipt" : "file-text") +
          "</b><div><strong>" +
          esc(r.name) +
          '</strong><span class="sub">' +
          (r.demo ? "Example · " : "") +
          esc(r.date) +
          "</span></div></span><span>" +
          r.folder +
          "</span><span>" +
          money(r.amount) +
          '</span><span class="pill ' +
          (r.ok ? "done" : "amber") +
          '">' +
          (r.ok ? "Confirmed" : "Review") +
          "</span>" +
          svg("chevron-right") +
          "</button>",
      )
      .join("") ||
    '<div class="empty">' +
      (rows.length
        ? "No matches. Try another filter."
        : "Add a document or load examples to start.") +
      "</div>";
  $("summary").textContent = "Showing " + visible.length + " of " + rows.length;
  document.querySelectorAll("[data-row]").forEach(
    (b) =>
      (b.onclick = () => {
        if (!busy) edit(visible[b.dataset.row]);
      }),
  );
  $("samples").hidden = !!account || rows.some((r) => r.demo);
  $("samples").style.display = $("samples").hidden ? "none" : "";
}
$("q").oninput = draw;
$("type").onchange = draw;
function record(name, text, demo = false) {
  const m = text.match(
    /(?:grand total|amount due|balance due|total|paid|amount)\s*[:=]?\s*(?:₹|INR|Rs\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
  );
  const n = m ? Number(m[1].replaceAll(",", "")) : null;
  return {
    name,
    text,
    folder: classify(text).label,
    amount: n !== null && n <= 1e10 ? n : null,
    note: "",
    ok: false,
    date: new Date().toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    demo,
  };
}
function samples() {
  if (account) return;
  rows = [
    record(
      "Cedar Office Supplies",
      "Tax invoice #1042\nGST: ₹180\nBalance due: ₹1,180",
      true,
    ),
    record(
      "Atlas Print Studio",
      "Purchase order PO-72\nQuantity: 30 units\nDelivery address: Hyderabad\nTotal: ₹4,500",
      true,
    ),
    record(
      "Metro Stationery",
      "Receipt #39\nPayment received via UPI\nPaid: ₹620",
      true,
    ),
    record("April note", "Please call our office tomorrow.", true),
    ...rows,
  ];
  rows[0].ok = true;
  rows[2].ok = true;
  resetView();
}
$("samples").onclick = samples;
function checkDuplicate(t, self) {
  if (rows.some((r) => r !== self && clean(r.text) === clean(t)))
    throw Error("This text already exists in your inbox.");
}
function clean(t) {
  return t.toLowerCase().replace(/\s+/g, " ").trim();
}
function edit(old) {
  modal(
    old ? "Review document" : "Add document",
    '<form id="edit"><label>Document name<input id="filename" maxlength="160" required></label><label>Document text<textarea id="text" rows="5" required maxlength="50000" placeholder="Paste invoice, receipt or order text"></textarea></label><div id="why" class="hint"></div><div class="editor"><label>Folder<select id="folder"><option>Review</option>' +
      opts +
      '</select></label><label>Amount (₹)<input id="amount" type="number" step=".01" min="0" max="10000000000" placeholder="Optional"></label></div><label>Notes<input id="notes" maxlength="400" placeholder="Vendor, reference or next action"></label><button class="primary" id="submit">Confirm document</button><button class="link" id="later" type="submit">Save for review</button></form>' +
      (old
        ? '<button class="danger" id="delete">Delete document</button>'
        : ""),
  );
  const t = $("text"),
    folder = $("folder"),
    amount = $("amount");
  function suggest() {
    const r = record("", t.value);
    folder.value = r.folder;
    amount.value = r.amount ?? "";
    $("why").textContent = classify(t.value).why;
  }
  t.oninput = suggest;
  if (old) {
    $("filename").value = old.name;
    t.value = old.text;
    suggest();
    folder.value = old.folder;
    amount.value = old.amount ?? "";
    $("notes").value = old.note;
    $("delete").onclick = guard(async () => {
      if (confirm("Delete this document from this workspace?")) {
        await save(rows.filter((r) => r !== old));
        box.close();
      }
    });
  }
  $("edit").onsubmit = guard(async (e) => {
    const name = $("filename").value.trim(),
      text = t.value.trim(),
      ok = e.submitter !== $("later");
    if (!name || !text) throw Error("Enter a name and document text.");
    checkDuplicate(text, old);
    if (ok && folder.value === "Review")
      throw Error("Choose a folder before confirming.");
    const item = {
      ...(old || record(name, text)),
      name,
      text,
      ok,
      folder: folder.value,
      amount: amount.value === "" ? null : Number(amount.value),
      note: $("notes").value,
    };
    await save(old ? rows.map((r) => (r === old ? item : r)) : [item, ...rows]);
    box.close();
    resetView();
    report(ok ? "Document confirmed." : "Saved for review.");
  });
}
$("new").onclick = () => {
  if (!busy) edit();
};
async function extract(file) {
  if (file.size > 5000000) throw Error("over 5 MB");
  if (/\.txt$/i.test(file.name)) return file.text();
  if (!/\.pdf$/i.test(file.name)) throw Error("unsupported file type");
  const pdf = await import("./pdf.min.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL(
    "./pdf.worker.min.mjs",
    location.href,
  ).href;
  const job = pdf.getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
  });
  try {
    const doc = await job.promise;
    if (doc.numPages > 25) throw Error("over 25 pages");
    let s = "";
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i),
        content = await page.getTextContent();
      s += content.items.map((x) => x.str).join(" ") + "\n";
      if (s.length > 50000) throw Error("over 50,000 characters");
    }
    return s;
  } finally {
    await job.destroy();
  }
}
const importFiles = guard(async (e) => {
  let files = Array.from(e.dataTransfer?.files || $("files").files);
  $("files").value = "";
  if (files.length > 20) throw Error("Choose 20 files or fewer.");
  let batch = [],
    errors = [],
    seen = new Set(rows.map((r) => clean(r.text)));
  for (const f of files) {
    report("Reading " + f.name);
    try {
      const t = (await extract(f)).trim();
      if (!t) throw Error("no readable text, try OCR first");
      if (t.length > 50000) throw Error("over 50,000 characters");
      if (seen.has(clean(t))) throw Error("duplicate");
      batch.push(record(f.name, t));
      seen.add(clean(t));
    } catch (ex) {
      errors.push(f.name + " — " + ex.message);
    }
  }
  if (batch.length) {
    await save([...batch, ...rows]);
    resetView(1);
  }
  report(batch.length + " added for review. " + errors.join(" · "));
});
$("drop").onclick = () => $("files").click();
$("files").onchange = importFiles;
$("drop").ondragover = (e) => {
  e.preventDefault();
  $("drop").classList.add("over");
};
$("drop").ondragleave = () => $("drop").classList.remove("over");
$("drop").ondrop = (e) => {
  e.preventDefault();
  $("drop").classList.remove("over");
  if (!box.open) importFiles(e);
};
$("csv").onclick = () => {
  const cell = (x) =>
    '"' +
    String(x ?? "")
      .replace(/^([\s\uFEFF]*[=+@-])/, "'$1")
      .replaceAll('"', '""') +
    '"';
  const csv = [
    ["Name", "Folder", "INR", "Status", "Date", "Notes", "Example"],
    ...visible.map((r) => [
      r.name,
      r.folder,
      r.amount,
      r.ok ? "Confirmed" : "Review",
      r.date,
      r.note,
      r.demo ? "Yes" : "No",
    ]),
  ]
    .map((a) => a.map(cell).join(","))
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
  );
  a.download = "paperroute.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$("help").onclick = () =>
  modal(
    "Using PaperRoute",
    "<p>Try the sample records in guest mode, or create a local account before importing. Lock your workspace when finished. Inactive accounts lock after about 15 minutes.</p><p>Import English TXT or selectable-text PDFs up to 25 pages and 50,000 characters per file. Scans need OCR first. The app stores extracted text, not original files.</p><p>Open a row to check the folder and INR amount. These are suggestions from a small synthetic model and simple text rules. The invoice total uses all confirmed invoices, regardless of filters.</p><p>Export CSV saves visible rows, including names and notes, as an unencrypted file. It excludes full document text. Keep your originals. Use redacted samples for this prototype.</p>",
  );
samples();
