"""Persistência multi-tenant: um SQLite master (tenants/usuários) + um banco por tenant."""
from __future__ import annotations
import hashlib, hmac, json, os, re, secrets, sqlite3, time, base64
from pathlib import Path

DATA_DIR = Path(os.environ.get("GETOAIRES_DATA", Path(__file__).resolve().parent.parent / "data"))
TENANT_DIR = DATA_DIR / "tenants"


def _secret() -> bytes:
    env = os.environ.get("SECRET_KEY")
    if env:
        return env.encode()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    f = DATA_DIR / ".secret"
    if not f.exists():
        f.write_text(secrets.token_hex(32))
    return f.read_text().encode()


def master() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(DATA_DIR / "master.db", check_same_thread=False)
    c.row_factory = sqlite3.Row
    c.executescript("""
    CREATE TABLE IF NOT EXISTS tenants(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name TEXT, kind TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, tenant_id INTEGER, email TEXT UNIQUE, name TEXT, pw TEXT, role TEXT DEFAULT 'admin');
    """)
    return c


TENANT_SCHEMA = """
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS companies(id INTEGER PRIMARY KEY, name TEXT, open_weekdays TEXT DEFAULT '[0,1,2,3,4,5,6]',
  open_time TEXT DEFAULT '08:00', close_time TEXT DEFAULT '20:00', holidays TEXT DEFAULT '[]', day_config TEXT DEFAULT '{}');
CREATE TABLE IF NOT EXISTS sectors(id INTEGER PRIMARY KEY, company_id INTEGER, name TEXT);
CREATE TABLE IF NOT EXISTS roles(id INTEGER PRIMARY KEY, company_id INTEGER, sector_id INTEGER, name TEXT);
CREATE TABLE IF NOT EXISTS coverage(role_id INTEGER, weekday INTEGER, min_staff INTEGER DEFAULT 0, desired_staff INTEGER DEFAULT 0, PRIMARY KEY(role_id, weekday));
CREATE TABLE IF NOT EXISTS employees(id INTEGER PRIMARY KEY, company_id INTEGER, name TEXT, sector_id INTEGER, main_role_id INTEGER,
  extra_role_ids TEXT DEFAULT '[]', weekly_hours REAL DEFAULT 40, model TEXT DEFAULT '5x2',
  cannot_work_weekdays TEXT DEFAULT '[]', off_dates TEXT DEFAULT '[]', shift_start TEXT DEFAULT '08:00', shift_end TEXT DEFAULT '17:00');
CREATE TABLE IF NOT EXISTS schedules(id INTEGER PRIMARY KEY, company_id INTEGER, start_date TEXT, weeks INTEGER, status TEXT,
  work TEXT, snapshot TEXT, locked TEXT DEFAULT '{}', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, schedule_id INTEGER, who TEXT, what TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP);
"""


def tenant_db(slug: str) -> sqlite3.Connection:
    if not re.fullmatch(r"[a-z0-9-]{3,40}", slug):
        raise ValueError("slug inválido")
    TENANT_DIR.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(TENANT_DIR / f"{slug}.db", check_same_thread=False)
    c.row_factory = sqlite3.Row
    c.executescript(TENANT_SCHEMA)
    cols = {r[1] for r in c.execute("PRAGMA table_info(companies)")}
    if "day_config" not in cols:  # migração de bancos criados antes do meio expediente
        c.execute("ALTER TABLE companies ADD COLUMN day_config TEXT DEFAULT '{}'")
        c.commit()
    scols = {r[1] for r in c.execute("PRAGMA table_info(schedules)")}
    if "locked" not in scols:
        c.execute("ALTER TABLE schedules ADD COLUMN locked TEXT DEFAULT '{}'")
        c.commit()
    return c


# -------- senha e token
def hash_pw(pw: str) -> str:
    salt = secrets.token_hex(8)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 120_000).hex()
    return f"{salt}${h}"


def check_pw(pw: str, stored: str) -> bool:
    salt, h = stored.split("$")
    return hmac.compare_digest(hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 120_000).hex(), h)


def make_token(user_id: int, slug: str, ttl=60 * 60 * 24 * 7) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"u": user_id, "t": slug, "e": int(time.time()) + ttl}).encode()).decode()
    sig = hmac.new(_secret(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def read_token(tok: str) -> dict | None:
    try:
        payload, sig = tok.rsplit(".", 1)
        if not hmac.compare_digest(hmac.new(_secret(), payload.encode(), hashlib.sha256).hexdigest(), sig):
            return None
        d = json.loads(base64.urlsafe_b64decode(payload))
        return d if d["e"] > time.time() else None
    except Exception:
        return None


def slugify(s: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return (s or "tenant")[:30]
