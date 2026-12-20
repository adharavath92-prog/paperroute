import os, secrets, hashlib, threading, time, getpass, sys
from pathlib import Path
from contextlib import contextmanager
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import FileResponse
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from engine import parse, read_file, reconcile
from demo import demo

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
hasher = PasswordHasher()
origin = os.environ.get("ORIGIN", "http://localhost:7860")
local = origin in ("http://localhost:7860", "http://127.0.0.1:7860")
if not local and not origin.startswith("https://"):
    raise RuntimeError("HTTPS origin required")
secret_placeholder = hasher.hash(secrets.token_hex(32))
lock = threading.Lock()


@contextmanager
def db():
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as con:
        yield con


def init():
    with db() as c:
        c.execute("""
        CREATE TABLE IF NOT EXISTS pr_users(space text,login text,role text CHECK(role IN ('admin','reviewer','viewer')),pw text,PRIMARY KEY(space,login));
        CREATE TABLE IF NOT EXISTS pr_session(token text PRIMARY KEY,space text,login text,expires timestamptz);
        CREATE TABLE IF NOT EXISTS pr_vendors(space text,gstin text,name text,PRIMARY KEY(space,gstin));
        CREATE TABLE IF NOT EXISTS pr_docs(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,space text,data jsonb);
        CREATE TABLE IF NOT EXISTS pr_log(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,space text,actor text,action text,stamp timestamptz default now());
        CREATE TABLE IF NOT EXISTS pr_attempts(client text,stamp timestamptz default now());
        """)


def provision(space, user, role, password):
    if len(password) < 12 or not space.strip() or not user.strip():
        raise ValueError("Use a workspace, login and 12+ character password")
    with db() as c:
        c.execute(
            "INSERT INTO pr_users VALUES(%s,%s,%s,%s)",
            (space, user, role, hasher.hash(password)),
        )
        log(c, space, "operator", "Added " + role + " " + user)


def log(c, s, u, a):
    c.execute("INSERT INTO pr_log(space,actor,action) VALUES(%s,%s,%s)", (s, u, a))


def token_hash(r):
    return hashlib.sha256(r.cookies.get("pr_session", "").encode()).hexdigest()


def identity(c, r, roles=None):
    a = c.execute(
        "SELECT space,login,role FROM pr_session JOIN pr_users USING(space,login) WHERE token=%s AND expires>now()",
        (token_hash(r),),
    ).fetchone()
    if not a:
        raise HTTPException(401, "Log in first")
    if roles and a["role"] not in roles:
        raise HTTPException(403, "Insufficient permissions")
    return a["space"], a["login"], a["role"]


def docs(c, s):
    return [
        dict(r["data"], id=str(r["id"]))
        for r in c.execute(
            "SELECT id,data FROM pr_docs WHERE space=%s ORDER BY id", (s,)
        )
    ]


@app.middleware("http")
async def headers(r, call):
    from fastapi.responses import JSONResponse

    if r.method != "GET" and r.headers.get("origin") != origin:
        return JSONResponse({"detail": "Origin rejected"}, 403)
    if r.method == "POST" and (
        not r.headers.get("content-length", "").isdigit()
        or int(r.headers["content-length"]) > 5000000
    ):
        return JSONResponse({"detail": "Request too large"}, 413)
    res = await call(r)
    res.headers["Cache-Control"] = "no-store"
    res.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
    )
    res.headers["X-Content-Type-Options"] = "nosniff"
    return res


@app.get("/")
def home():
    return FileResponse("index.html")


@app.get("/{asset}")
def asset(asset: str):
    if asset not in ("bundle.js", "design.css"):
        raise HTTPException(404)
    return FileResponse(asset)


@app.post("/api/login")
def login(r: Request, p: dict):
    from fastapi.responses import JSONResponse

    s, u, pw = [str(p.get(x, "")) for x in ["space", "login", "password"]]
    addr = r.client.host
    with db() as c:
        c.execute("DELETE FROM pr_attempts WHERE stamp<now()-interval '5 minutes'")
        if (
            c.execute(
                "SELECT count(*) n FROM pr_attempts WHERE client=%s", (addr,)
            ).fetchone()["n"]
            >= 15
        ):
            raise HTTPException(429, "Try again in five minutes")
        c.execute("INSERT INTO pr_attempts(client) VALUES(%s)", (addr,))
        row = c.execute(
            "SELECT pw FROM pr_users WHERE space=%s AND login=%s", (s, u)
        ).fetchone()
    try:
        hasher.verify(row["pw"] if row else secret_placeholder, pw)
    except VerifyMismatchError:
        raise HTTPException(401, "Invalid login")
    if not row:
        raise HTTPException(401, "Invalid login")
    token = secrets.token_urlsafe(32)
    with db() as c:
        c.execute(
            "DELETE FROM pr_session WHERE expires<now() OR token=%s", (token_hash(r),)
        )
        c.execute(
            "INSERT INTO pr_session VALUES(%s,%s,%s,now()+interval '8 hours')",
            (hashlib.sha256(token.encode()).hexdigest(), s, u),
        )
        log(c, s, u, "Signed in")
    res = JSONResponse({"ok": True})
    res.set_cookie(
        "pr_session",
        token,
        httponly=True,
        secure=not local,
        samesite="strict",
        max_age=28800,
    )
    return res


@app.post("/api/logout")
def logout(r: Request):
    from fastapi.responses import JSONResponse

    with db() as c:
        c.execute("DELETE FROM pr_session WHERE token=%s", (token_hash(r),))
    res = JSONResponse({"ok": True})
    res.delete_cookie("pr_session")
    return res


@app.get("/api/work")
def work(r: Request):
    with db() as c:
        s, u, role = identity(c, r)
        return dict(
            user=u,
            space=s,
            role=role,
            cases=reconcile(docs(c, s)),
            vendors=c.execute(
                "SELECT name,gstin FROM pr_vendors WHERE space=%s ORDER BY name", (s,)
            ).fetchall(),
            history=c.execute(
                "SELECT actor,action,stamp FROM pr_log WHERE space=%s ORDER BY id DESC LIMIT 200",
                (s,),
            ).fetchall(),
        )


@app.post("/api/vendor")
def vendor(r: Request, p: dict):
    import re

    with db() as c:
        s, u, _ = identity(c, r, ["admin"])
        gst = str(p.get("gstin", "")).strip().upper()
        name = str(p.get("name", "")).strip()
        if not re.fullmatch("[A-Z0-9]{15}", gst) or not 0 < len(name) <= 120:
            raise HTTPException(422, "Check vendor name and 15 character GSTIN")
        c.execute(
            "INSERT INTO pr_vendors VALUES(%s,%s,%s) ON CONFLICT(space,gstin) DO UPDATE SET name=excluded.name",
            (s, gst, name),
        )
        log(c, s, u, "Saved vendor " + gst)
    return {"ok": True}


def ingest(c, s, u, item):
    c.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (s,))
    existing = docs(c, s)
    if any(x["fingerprint"] == item["fingerprint"] for x in existing):
        raise HTTPException(409, "Exact duplicate skipped")
    item["duplicate"] = bool(
        item["gstin"]
        and item["ref"]
        and any(
            (x["gstin"], x["kind"], x["ref"])
            == (item["gstin"], item["kind"], item["ref"])
            for x in existing
        )
    )
    i = c.execute(
        "INSERT INTO pr_docs(space,data) VALUES(%s,%s) RETURNING id", (s, Jsonb(item))
    ).fetchone()["id"]
    log(c, s, u, "Imported " + item["kind"] + " #" + str(i))
    return {"id": i, "duplicate": item["duplicate"]}


@app.post("/api/upload")
def upload(r: Request, p: dict):
    import base64

    with db() as c:
        s, u, _ = identity(c, r, ["admin", "reviewer"])
    try:
        data = base64.b64decode(p["bytes"], validate=True)
        with lock:
            text, confidence = read_file(data, p["ext"])
        d = parse(text, confidence)
        reconcile([dict(d, id="new")])
    except Exception:
        raise HTTPException(
            422, "Cannot read file. Check format, model installation and page limits."
        )
    with db() as c:
        identity(c, r, ["admin", "reviewer"])
        return ingest(c, s, u, d)


@app.post("/api/review")
def review(r: Request, p: dict):
    with db() as c:
        s, u, _ = identity(c, r, ["admin", "reviewer"])
        ids = p.get("ids", [])
        note = str(p.get("note", "")).strip()
        if not ids or not note or len(note) > 300:
            raise HTTPException(422, "Review note required, maximum 300 characters")
        c.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (s,))
        case = next(
            (x for x in reconcile(docs(c, s)) if [d["id"] for d in x["docs"]] == ids),
            None,
        )
        if not case:
            raise HTTPException(409, "Case changed. Reload before reviewing.")
        for i in ids:
            c.execute(
                """UPDATE pr_docs SET data=data||'{"reviewed":true}'::jsonb WHERE space=%s AND id=%s""",
                (s, int(i)),
            )
        log(c, s, u, "Reviewed #" + ",".join(ids) + " · " + note)
        return {"ok": True}


if __name__ == "__main__":
    init()
    if len(sys.argv) > 1:
        provision(*sys.argv[1:], getpass.getpass("New password: "))
