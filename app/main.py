from __future__ import annotations
import csv, io, json, sqlite3
from datetime import date, timedelta
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import db, engine as E, rules as R

app = FastAPI(title="GETOAIres — Gestão de Escalas")
STATIC = Path(__file__).resolve().parent.parent / "static"
WD = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]


# ------------------------------------------------------------ auth
class Auth(BaseModel):
    email: str
    password: str
    name: str = ""
    tenant_name: str = ""
    kind: str = "escritorio"


def current(authorization: str = Header(default="")):
    tok = authorization.removeprefix("Bearer ").strip()
    d = db.read_token(tok) if tok else None
    if not d:
        raise HTTPException(401, "Não autenticado")
    return d


def _migrate(c):
    """Autocorreção do esquema: garante colunas novas mesmo em bancos antigos (independe de db.py)."""
    for table, col, ddl in (("companies", "day_config", "TEXT DEFAULT '{}'"),
                            ("schedules", "locked", "TEXT DEFAULT '{}'")):
        cols = {r[1] for r in c.execute(f"PRAGMA table_info({table})")}
        if col not in cols:
            c.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")
    c.commit()


def tdb(user=Depends(current)):
    c = db.tenant_db(user["t"])
    _migrate(c)
    try:
        yield c
    finally:
        c.close()


@app.post("/api/register")
def register(a: Auth):
    if len(a.password) < 6 or not a.tenant_name.strip():
        raise HTTPException(400, "Informe nome da empresa/escritório e senha (mín. 6 caracteres)")
    m = db.master()
    try:
        base = db.slugify(a.tenant_name)
        slug, n = base, 1
        while m.execute("SELECT 1 FROM tenants WHERE slug=?", (slug,)).fetchone():
            n += 1
            slug = f"{base}-{n}"
        slug = slug if len(slug) >= 3 else slug + "-org"
        try:
            tid = m.execute("INSERT INTO tenants(slug,name,kind) VALUES(?,?,?)", (slug, a.tenant_name, a.kind)).lastrowid
            uid = m.execute("INSERT INTO users(tenant_id,email,name,pw) VALUES(?,?,?,?)",
                            (tid, a.email.lower(), a.name or a.email, db.hash_pw(a.password))).lastrowid
        except sqlite3.IntegrityError:
            raise HTTPException(409, "E-mail já cadastrado")
        m.commit()
    finally:
        m.close()
    t = db.tenant_db(slug)
    t.execute("INSERT OR REPLACE INTO settings VALUES('labor_rules',?)", (json.dumps(R.DEFAULT_LABOR_RULES),))
    t.commit(); t.close()
    return {"token": db.make_token(uid, slug), "tenant": a.tenant_name}


@app.post("/api/login")
def login(a: Auth):
    m = db.master()
    try:
        u = m.execute("SELECT u.*, t.slug, t.name tname FROM users u JOIN tenants t ON t.id=u.tenant_id WHERE email=?",
                      (a.email.lower(),)).fetchone()
    finally:
        m.close()
    if not u or not db.check_pw(a.password, u["pw"]):
        raise HTTPException(401, "E-mail ou senha inválidos")
    return {"token": db.make_token(u["id"], u["slug"]), "tenant": u["tname"]}


# ------------------------------------------------------------ cadastros
def rows(c, sql, *p):
    return [dict(r) for r in c.execute(sql, p).fetchall()]


class Company(BaseModel):
    name: str
    open_weekdays: list[int] = [0, 1, 2, 3, 4, 5, 6]
    open_time: str = "08:00"
    close_time: str = "20:00"
    holidays: list[str] = []
    day_config: dict = {}   # {"5": {"half": true, "hours": 4, "close": "12:00"}}


@app.get("/api/companies")
def list_companies(c=Depends(tdb)):
    return rows(c, "SELECT * FROM companies ORDER BY name")


@app.post("/api/companies")
def add_company(b: Company, c=Depends(tdb)):
    cur = c.execute("INSERT INTO companies(name,open_weekdays,open_time,close_time,holidays,day_config) VALUES(?,?,?,?,?,?)",
                    (b.name, json.dumps(b.open_weekdays), b.open_time, b.close_time, json.dumps(b.holidays),
                     json.dumps(b.day_config)))
    c.commit()
    return {"id": cur.lastrowid}


@app.put("/api/companies/{cid}")
def upd_company(cid: int, b: Company, c=Depends(tdb)):
    c.execute("UPDATE companies SET name=?,open_weekdays=?,open_time=?,close_time=?,holidays=?,day_config=? WHERE id=?",
              (b.name, json.dumps(b.open_weekdays), b.open_time, b.close_time, json.dumps(b.holidays),
               json.dumps(b.day_config), cid))
    c.commit()
    return {"ok": True}


@app.delete("/api/companies/{cid}")
def del_company(cid: int, c=Depends(tdb)):
    for t in ("sectors", "employees", "schedules"):
        c.execute(f"DELETE FROM {t} WHERE company_id=?", (cid,))
    c.execute("DELETE FROM coverage WHERE role_id IN (SELECT id FROM roles WHERE company_id=?)", (cid,))
    c.execute("DELETE FROM roles WHERE company_id=?", (cid,))
    c.execute("DELETE FROM companies WHERE id=?", (cid,))
    c.commit()
    return {"ok": True}


class Named(BaseModel):
    name: str
    sector_id: int | None = None


@app.get("/api/companies/{cid}/structure")
def structure(cid: int, c=Depends(tdb)):
    roles = rows(c, "SELECT * FROM roles WHERE company_id=?", cid)
    cov = rows(c, "SELECT * FROM coverage WHERE role_id IN (SELECT id FROM roles WHERE company_id=?)", cid)
    return {"sectors": rows(c, "SELECT * FROM sectors WHERE company_id=?", cid), "roles": roles, "coverage": cov}


@app.post("/api/companies/{cid}/sectors")
def add_sector(cid: int, b: Named, c=Depends(tdb)):
    cur = c.execute("INSERT INTO sectors(company_id,name) VALUES(?,?)", (cid, b.name)); c.commit()
    return {"id": cur.lastrowid}


@app.delete("/api/sectors/{sid}")
def del_sector(sid: int, c=Depends(tdb)):
    if c.execute("SELECT 1 FROM roles WHERE sector_id=?", (sid,)).fetchone():
        raise HTTPException(409, "Remova as funções do setor primeiro")
    c.execute("DELETE FROM sectors WHERE id=?", (sid,)); c.commit()
    return {"ok": True}


@app.post("/api/companies/{cid}/roles")
def add_role(cid: int, b: Named, c=Depends(tdb)):
    cur = c.execute("INSERT INTO roles(company_id,sector_id,name) VALUES(?,?,?)", (cid, b.sector_id, b.name))
    for d in range(7):  # padrão: mínimo 1 de seg a sex
        c.execute("INSERT INTO coverage VALUES(?,?,?,?)", (cur.lastrowid, d, 1 if d < 5 else 0, 1 if d < 5 else 0))
    c.commit()
    return {"id": cur.lastrowid}


@app.delete("/api/roles/{rid}")
def del_role(rid: int, c=Depends(tdb)):
    if c.execute("SELECT 1 FROM employees WHERE main_role_id=?", (rid,)).fetchone():
        raise HTTPException(409, "Há funcionários com esta função principal")
    c.execute("DELETE FROM coverage WHERE role_id=?", (rid,)); c.execute("DELETE FROM roles WHERE id=?", (rid,)); c.commit()
    return {"ok": True}


class Cov(BaseModel):
    cells: list[dict]  # {role_id, weekday, min_staff, desired_staff}


@app.put("/api/coverage")
def set_cov(b: Cov, c=Depends(tdb)):
    for x in b.cells:
        mn = max(0, int(x["min_staff"])); ds = max(mn, int(x.get("desired_staff", mn)))
        c.execute("INSERT OR REPLACE INTO coverage VALUES(?,?,?,?)", (x["role_id"], x["weekday"], mn, ds))
    c.commit()
    return {"ok": True}


class Emp(BaseModel):
    name: str
    sector_id: int | None = None
    main_role_id: int
    extra_role_ids: list[int] = []
    weekly_hours: float = 40
    model: str = "5x2"
    cannot_work_weekdays: list[int] = []
    off_dates: list[str] = []
    shift_start: str = "08:00"
    shift_end: str = "17:00"


def _emp_vals(b: Emp):
    return (b.name, b.sector_id, b.main_role_id, json.dumps(b.extra_role_ids), b.weekly_hours, b.model,
            json.dumps(b.cannot_work_weekdays), json.dumps(b.off_dates), b.shift_start, b.shift_end)


@app.get("/api/companies/{cid}/employees")
def list_emps(cid: int, c=Depends(tdb)):
    return rows(c, "SELECT * FROM employees WHERE company_id=? ORDER BY name", cid)


@app.post("/api/companies/{cid}/employees")
def add_emp(cid: int, b: Emp, c=Depends(tdb)):
    cur = c.execute("INSERT INTO employees(company_id,name,sector_id,main_role_id,extra_role_ids,weekly_hours,model,"
                    "cannot_work_weekdays,off_dates,shift_start,shift_end) VALUES(?,?,?,?,?,?,?,?,?,?,?)", (cid, *_emp_vals(b)))
    c.commit()
    return {"id": cur.lastrowid}


@app.put("/api/employees/{eid}")
def upd_emp(eid: int, b: Emp, c=Depends(tdb)):
    c.execute("UPDATE employees SET name=?,sector_id=?,main_role_id=?,extra_role_ids=?,weekly_hours=?,model=?,"
              "cannot_work_weekdays=?,off_dates=?,shift_start=?,shift_end=? WHERE id=?", (*_emp_vals(b), eid))
    c.commit()
    return {"ok": True}


@app.delete("/api/employees/{eid}")
def del_emp(eid: int, c=Depends(tdb)):
    c.execute("DELETE FROM employees WHERE id=?", (eid,)); c.commit()
    return {"ok": True}


@app.get("/api/labor-rules")
def get_rules(c=Depends(tdb)):
    return _labor(c)


@app.put("/api/labor-rules")
def put_rules(b: dict, c=Depends(tdb)):
    if not b.get("periods"):
        raise HTTPException(400, "periods obrigatório")
    c.execute("INSERT OR REPLACE INTO settings VALUES('labor_rules',?)", (json.dumps(b),)); c.commit()
    return {"ok": True}


def _labor(c):
    r = c.execute("SELECT value FROM settings WHERE key='labor_rules'").fetchone()
    return json.loads(r["value"]) if r else R.DEFAULT_LABOR_RULES


# ------------------------------------------------------------ escalas
def build_ctx(c, cid: int, start: date, weeks: int) -> E.Context:
    comp = c.execute("SELECT * FROM companies WHERE id=?", (cid,)).fetchone()
    if not comp:
        raise HTTPException(404, "Empresa não encontrada")
    roles = {r["id"]: r["name"] for r in c.execute("SELECT * FROM roles WHERE company_id=?", (cid,))}
    cov: dict[int, dict[int, tuple[int, int]]] = {}
    for r in c.execute("SELECT * FROM coverage WHERE role_id IN (SELECT id FROM roles WHERE company_id=?)", (cid,)):
        cov.setdefault(r["role_id"], {})[r["weekday"]] = (r["min_staff"], r["desired_staff"])
    emps = [E.Employee(id=e["id"], name=e["name"], main_role=e["main_role_id"],
                       extra_roles=json.loads(e["extra_role_ids"]), weekly_hours=e["weekly_hours"], model=e["model"],
                       cannot_work_weekdays=json.loads(e["cannot_work_weekdays"]), off_dates=json.loads(e["off_dates"]),
                       shift_start=e["shift_start"], shift_end=e["shift_end"])
            for e in c.execute("SELECT * FROM employees WHERE company_id=? ORDER BY name", (cid,))]
    if not emps:
        raise HTTPException(400, "Cadastre funcionários antes de gerar a escala")
    return E.Context(start=start, weeks=weeks, open_weekdays=json.loads(comp["open_weekdays"]), employees=emps,
                     roles=roles, coverage=cov, labor=_labor(c), holidays=json.loads(comp["holidays"]),
                     open_time=comp["open_time"], close_time=comp["close_time"],
                     day_config={int(k): v for k, v in json.loads(comp["day_config"] or "{}").items()})


def monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


class Gen(BaseModel):
    start_date: str
    weeks: int = 4
    seed: int = 1
    allow_deficit: bool = False


def _hm(m: int) -> str:
    m %= 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def _shifts(ctx: E.Context, work):
    """Turnos de apresentação: Abertura (AB) e Fechamento (FE), divididos por dia/função."""
    oh, om = map(int, ctx.open_time.split(":")); ch, cm = map(int, ctx.close_time.split(":"))
    o, c_ = oh * 60 + om, ch * 60 + cm
    shifts: dict[str, dict[str, str]] = {str(e.id): {} for e in ctx.employees}
    info = {}
    for i in range(ctx.ndays):
        w = i // 7
        groups: dict[int, list[int]] = {}
        for ei, e in enumerate(ctx.employees):
            if work[ei][i]:
                groups.setdefault(e.main_role, []).append(ei)
        if ctx.is_half(i):
            for lst in groups.values():
                for ei in lst:
                    shifts[str(ctx.employees[ei].id)][ctx.day(i).isoformat()] = "MD"
            continue
        for lst in groups.values():
            lst.sort(key=lambda ei: (ei + w) % 97)
            half = (len(lst) + 1) // 2
            for k, ei in enumerate(lst):
                shifts[str(ctx.employees[ei].id)][ctx.day(i).isoformat()] = "AB" if k < half else "FE"
    ws = [ctx.hours_week(e, 0) / max(1, ctx.days_per_week(e)) for e in ctx.employees]
    daily = max(ws) if ws else 8
    info["AB"] = {"label": "Abertura", "time": f"{_hm(o)}–{_hm(int(o + daily * 60 + 60))}",
                  "desc": f"{daily:.1f}h de trabalho + 1h de pausa"}
    info["FE"] = {"label": "Fechamento", "time": f"{_hm(int(c_ - daily * 60 - 60))}–{_hm(c_)}",
                  "desc": f"{daily:.1f}h de trabalho + 1h de pausa"}
    halves = {wd: cfg for wd, cfg in ctx.day_config.items() if cfg.get("half")}
    if halves:
        cfg = next(iter(halves.values()))
        info["MD"] = {"label": "Meio expediente", "time": f"{ctx.open_time}–{cfg.get('close', '12:00')}",
                      "desc": f"{float(cfg.get('hours', 4)):g}h em " + ", ".join(WD[k] for k in sorted(halves))}
    return shifts, info


def _render(ctx: E.Context, work, sid=None, status="ok", locked=None):
    alerts, cov = E.validate(ctx, work)
    emps = ctx.employees
    grid = {}
    totals = {}
    for ei, e in enumerate(emps):
        grid[str(e.id)] = {}
        for i in range(ctx.ndays):
            if work[ei][i]:
                grid[str(e.id)][ctx.day(i).isoformat()] = cov["assign"][str(i)][str(ei)]
        totals[str(e.id)] = [round(ctx.hours_week(e, w), 1) if any(work[ei][w * 7:w * 7 + 7]) else 0
                             for w in range(ctx.weeks)]
    shifts, shift_info = _shifts(ctx, work)
    day_hours: dict[str, dict[str, float]] = {}
    for ei, e in enumerate(emps):
        day_hours[str(e.id)] = {}
        for w in range(ctx.weeks):
            idx = [i for i in range(w * 7, w * 7 + 7) if work[ei][i]]
            for i, h in ctx.hours_by_day(e, w, idx).items():
                day_hours[str(e.id)][ctx.day(i).isoformat()] = round(h, 2)
    tot_min = sum(r["min"] for d in cov["by_day"].values() for r in d["roles"].values())
    tot_def = sum(r["deficit"] for d in cov["by_day"].values() for r in d["roles"].values())
    kpi = {"people": len(emps), "coverage": round(100 * (1 - tot_def / tot_min)) if tot_min else 100,
           "alerts": sum(1 for a in alerts if a["severity"] == "error"),
           "hours": R.weekly_limit(ctx.start, ctx.labor)}
    return {"id": sid, "status": status, "start": ctx.start.isoformat(), "weeks": ctx.weeks,
            "locked": locked or {}, "shifts": shifts, "day_hours": day_hours, "shift_info": shift_info, "kpi": kpi,
            "days": [{"date": ctx.day(i).isoformat(), "wd": WD[ctx.day(i).weekday()], "open": ctx.is_open(i)}
                     for i in range(ctx.ndays)],
            "employees": [{"id": e.id, "name": e.name, "main_role": e.main_role, "model": e.model,
                           "weekly_hours": e.weekly_hours} for e in emps],
            "roles": ctx.roles, "grid": grid, "week_hours": totals,
            "coverage": cov["by_day"], "alerts": alerts,
            "limits": [R.weekly_limit(ctx.day(w * 7), ctx.labor) for w in range(ctx.weeks)]}


@app.post("/api/companies/{cid}/schedules/generate")
def generate(cid: int, b: Gen, c=Depends(tdb)):
    start = monday(date.fromisoformat(b.start_date))
    ctx = build_ctx(c, cid, start, max(1, min(b.weeks, 12)))
    res = E.generate(ctx, seed=b.seed, allow_deficit=b.allow_deficit)
    if res["status"] == "infeasible":
        return {"status": "infeasible", "reasons": res["reasons"]}
    cur = c.execute("INSERT INTO schedules(company_id,start_date,weeks,status,work) VALUES(?,?,?,?,?)",
                    (cid, start.isoformat(), ctx.weeks, res["status"], json.dumps(res["work"])))
    c.execute("INSERT INTO history(schedule_id,who,what) VALUES(?,?,?)",
              (cur.lastrowid, "sistema", f"Escala gerada (seed {b.seed}, status {res['status']})"))
    c.commit()
    return _render(ctx, res["work"], cur.lastrowid, res["status"])


class Quick(BaseModel):
    rule: str = "transicao"          # transicao (42h) | definitiva (40h)
    activity: str = "Comércio"
    open_weekdays: list[int] = [0, 1, 2, 3, 4, 5]
    open_time: str = "08:00"
    close_time: str = "20:00"
    mode: str = "cobrir"             # cobrir | equipe
    min_simultaneous: int = 2
    names: list[str] = []
    count: int = 6
    start_date: str = ""
    weeks: int = 4
    day_config: dict = {}


@app.post("/api/companies/{cid}/quickstart")
def quickstart(cid: int, b: Quick, c=Depends(tdb)):
    """Assistente de 3 passos: cria estrutura mínima + equipe e gera a escala."""
    hours = 42.0 if b.rule == "transicao" else 40.0
    names = [n.strip() for n in b.names if n.strip()]
    count = max(len(names), b.count) if b.mode == "equipe" or names else b.count
    names += [f"Funcionário {i}" for i in range(len(names) + 1, count + 1)]
    names = names[:count]
    c.execute("UPDATE companies SET open_weekdays=?, open_time=?, close_time=?, day_config=? WHERE id=?",
              (json.dumps(b.open_weekdays), b.open_time, b.close_time, json.dumps(b.day_config), cid))
    sec = c.execute("SELECT id FROM sectors WHERE company_id=? ORDER BY id LIMIT 1", (cid,)).fetchone()
    sid = sec["id"] if sec else c.execute("INSERT INTO sectors(company_id,name) VALUES(?,?)", (cid, b.activity)).lastrowid
    role = c.execute("SELECT id FROM roles WHERE company_id=? ORDER BY id LIMIT 1", (cid,)).fetchone()
    rid = role["id"] if role else c.execute("INSERT INTO roles(company_id,sector_id,name) VALUES(?,?,?)",
                                            (cid, sid, "Equipe")).lastrowid
    for d in range(7):
        mn = b.min_simultaneous if d in b.open_weekdays else 0
        c.execute("INSERT OR REPLACE INTO coverage VALUES(?,?,?,?)", (rid, d, mn, mn))
    c.execute("DELETE FROM employees WHERE company_id=?", (cid,))
    for n in names:
        c.execute("INSERT INTO employees(company_id,name,sector_id,main_role_id,weekly_hours,model,shift_start,shift_end) "
                  "VALUES(?,?,?,?,?,?,?,?)", (cid, n, sid, rid, hours, "5x2", b.open_time, b.close_time))
    c.commit()
    start = monday(date.fromisoformat(b.start_date)) if b.start_date else monday(date.today() + timedelta(days=7))
    ctx = build_ctx(c, cid, start, max(1, min(b.weeks, 12)))
    res = E.generate(ctx, allow_deficit=(b.mode == "equipe"))
    if res["status"] == "infeasible":
        return {"status": "infeasible", "reasons": res["reasons"]}
    cur = c.execute("INSERT INTO schedules(company_id,start_date,weeks,status,work) VALUES(?,?,?,?,?)",
                    (cid, start.isoformat(), ctx.weeks, res["status"], json.dumps(res["work"])))
    c.commit()
    return _render(ctx, res["work"], cur.lastrowid, res["status"])


@app.get("/api/companies/{cid}/schedules")
def list_schedules(cid: int, c=Depends(tdb)):
    return rows(c, "SELECT id,start_date,weeks,status,created_at FROM schedules WHERE company_id=? ORDER BY id DESC", cid)


def _load(c, sid: int):
    s = c.execute("SELECT * FROM schedules WHERE id=?", (sid,)).fetchone()
    if not s:
        raise HTTPException(404, "Escala não encontrada")
    ctx = build_ctx(c, s["company_id"], date.fromisoformat(s["start_date"]), s["weeks"])
    return s, ctx, json.loads(s["work"])


def _locked(s) -> dict:
    return json.loads((s["locked"] if "locked" in s.keys() else None) or "{}")  # {"emp_id|YYYY-MM-DD": bool}


def _apply_locks(ctx: E.Context, locked: dict):
    idx = {e.id: i for i, e in enumerate(ctx.employees)}
    for key, val in locked.items():
        eid, d = key.split("|")
        di = (date.fromisoformat(d) - ctx.start).days
        if int(eid) in idx and 0 <= di < ctx.ndays:
            ctx.locked[(idx[int(eid)], di)] = bool(val)


def _lock_view(locked: dict) -> dict:
    out: dict[str, dict[str, bool]] = {}
    for key, val in locked.items():
        eid, d = key.split("|")
        out.setdefault(eid, {})[d] = val
    return out


@app.get("/api/schedules/{sid}")
def get_schedule(sid: int, c=Depends(tdb)):
    s, ctx, work = _load(c, sid)
    if len(work) != len(ctx.employees):
        return {"status": "stale", "id": sid, "start": s["start_date"], "weeks": s["weeks"],
                "message": "A equipe mudou depois da geração desta escala. Use Recalcular para atualizá-la."}
    return _render(ctx, work, sid, s["status"], _lock_view(_locked(s)))


class Toggle(BaseModel):
    employee_id: int
    date: str


@app.post("/api/schedules/{sid}/toggle")
def toggle(sid: int, b: Toggle, user=Depends(current), c=Depends(tdb)):
    s, ctx, work = _load(c, sid)
    ei = next((i for i, e in enumerate(ctx.employees) if e.id == b.employee_id), None)
    di = (date.fromisoformat(b.date) - ctx.start).days
    if ei is None or not 0 <= di < ctx.ndays:
        raise HTTPException(400, "Célula inválida")
    work[ei][di] = not work[ei][di]
    locked = _locked(s)
    locked[f"{b.employee_id}|{b.date}"] = work[ei][di]
    c.execute("UPDATE schedules SET work=?, locked=? WHERE id=?", (json.dumps(work), json.dumps(locked), sid))
    c.execute("INSERT INTO history(schedule_id,who,what) VALUES(?,?,?)",
              (sid, f"usuário {user['u']}", f"{ctx.employees[ei].name} em {b.date}: {'trabalho' if work[ei][di] else 'folga'}"))
    c.commit()
    return _render(ctx, work, sid, s["status"], _lock_view(locked))


class Recalc(BaseModel):
    keep_manual: bool = True
    seed: int = 1
    allow_deficit: bool = False


@app.post("/api/schedules/{sid}/recalculate")
def recalculate(sid: int, b: Recalc, user=Depends(current), c=Depends(tdb)):
    """Recalcula a escala com a equipe/cobertura/regras ATUAIS, preservando (opcionalmente) as edições manuais.
    Se não houver solução válida, a escala atual permanece intacta e os motivos são devolvidos."""
    s = c.execute("SELECT * FROM schedules WHERE id=?", (sid,)).fetchone()
    if not s:
        raise HTTPException(404, "Escala não encontrada")
    ctx = build_ctx(c, s["company_id"], date.fromisoformat(s["start_date"]), s["weeks"])
    locked = _locked(s) if b.keep_manual else {}
    _apply_locks(ctx, locked)
    res = E.generate(ctx, seed=b.seed, allow_deficit=b.allow_deficit)
    if res["status"] == "infeasible":
        return {"status": "infeasible", "reasons": res["reasons"]}
    c.execute("UPDATE schedules SET work=?, status=?, locked=? WHERE id=?",
              (json.dumps(res["work"]), res["status"], json.dumps(locked), sid))
    c.execute("INSERT INTO history(schedule_id,who,what) VALUES(?,?,?)",
              (sid, f"usuário {user['u']}", f"Escala recalculada (variação {b.seed}, "
               f"{len(locked)} edição(ões) manual(is) {'mantida(s)' if b.keep_manual else 'descartada(s)'})"))
    c.commit()
    return _render(ctx, res["work"], sid, res["status"], _lock_view(locked))


@app.get("/api/schedules/{sid}/history")
def history(sid: int, c=Depends(tdb)):
    return rows(c, "SELECT who,what,at FROM history WHERE schedule_id=? ORDER BY id DESC", sid)


@app.get("/api/schedules/{sid}/export.csv")
def export_csv(sid: int, c=Depends(tdb)):
    s, ctx, work = _load(c, sid)
    out = io.StringIO()
    w = csv.writer(out, delimiter=";")
    w.writerow(["Funcionário", "Função principal"] + [f"{ctx.day(i):%d/%m} {WD[ctx.day(i).weekday()]}" for i in range(ctx.ndays)])
    for ei, e in enumerate(ctx.employees):
        w.writerow([e.name, ctx.roles.get(e.main_role, "")] + ["T" if work[ei][i] else "F" for i in range(ctx.ndays)])
    return Response("﻿" + out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f"attachment; filename=escala_{sid}.csv"})


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")


app.mount("/static", StaticFiles(directory=STATIC), name="static")
