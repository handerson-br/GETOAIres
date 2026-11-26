import os, tempfile
os.environ["GETOAIRES_DATA"] = tempfile.mkdtemp()
from fastapi.testclient import TestClient
from app.main import app

c = TestClient(app)


def reg(email, org):
    r = c.post("/api/register", json={"email": email, "password": "secret1", "tenant_name": org})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


def setup(h, n_caixa=3, minimo=2):
    cid = c.post("/api/companies", json={"name": "Mercado"}, headers=h).json()["id"]
    sid = c.post(f"/api/companies/{cid}/sectors", json={"name": "Operacional"}, headers=h).json()["id"]
    rid = c.post(f"/api/companies/{cid}/roles", json={"name": "Caixa", "sector_id": sid}, headers=h).json()["id"]
    c.put("/api/coverage", json={"cells": [{"role_id": rid, "weekday": d, "min_staff": minimo, "desired_staff": minimo} for d in range(7)]}, headers=h)
    for i in range(n_caixa):
        c.post(f"/api/companies/{cid}/employees", json={"name": f"Caixa {i}", "main_role_id": rid, "weekly_hours": 40}, headers=h)
    return cid


def test_fluxo_e_isolamento():
    a, b = reg("a@x.com", "Escritorio A"), reg("b@x.com", "Escritorio B")
    cid = setup(a)
    assert c.get("/api/companies", headers=b).json() == []  # isolamento por tenant
    r = c.post(f"/api/companies/{cid}/schedules/generate", json={"start_date": "2027-01-06", "weeks": 4}, headers=a).json()
    assert r["status"] == "ok" and r["start"] == "2027-01-04"
    assert not [x for x in r["alerts"] if x["severity"] == "error"]
    sid = r["id"]
    emp = r["employees"][0]["id"]
    day = next(d for d in r["grid"][str(emp)])
    r2 = c.post(f"/api/schedules/{sid}/toggle", json={"employee_id": emp, "date": day}, headers=a).json()
    assert any(x["severity"] == "error" for x in r2["alerts"])  # revalidou
    assert c.get(f"/api/schedules/{sid}/export.csv", headers=a).status_code == 200
    assert c.get(f"/api/schedules/{sid}", headers=b).status_code == 404
    assert c.post("/api/login", json={"email": "a@x.com", "password": "secret1"}).status_code == 200
    assert c.get("/api/companies").status_code == 401


def test_inviavel_retorna_motivos():
    h = reg("c@x.com", "Org C")
    cid = setup(h, n_caixa=2, minimo=2)
    r = c.post(f"/api/companies/{cid}/schedules/generate", json={"start_date": "2027-01-04", "weeks": 2}, headers=h).json()
    assert r["status"] == "infeasible" and r["reasons"]


def test_quickstart_assistente():
    h = reg("q@x.com", "Org Q")
    cid = c.post("/api/companies", json={"name": "Loja"}, headers=h).json()["id"]
    r = c.post(f"/api/companies/{cid}/quickstart", headers=h, json={
        "rule": "transicao", "open_weekdays": [0, 1, 2, 3, 4, 5], "min_simultaneous": 2, "count": 4,
        "names": ["Ana", "Bruno"], "start_date": "2027-01-04", "weeks": 4})
    assert r.status_code == 200, r.text
    r = r.json()
    assert r["status"] == "ok" and r["kpi"]["people"] == 4 and r["kpi"]["coverage"] == 100
    assert r["kpi"]["hours"] == 42 and set(r["shift_info"]) == {"AB", "FE"}
    # equipe insuficiente em modo "cobrir" explica; em modo "equipe" gera com déficit
    r2 = c.post(f"/api/companies/{cid}/quickstart", headers=h, json={
        "min_simultaneous": 3, "count": 3, "start_date": "2027-01-04", "mode": "cobrir"}).json()
    assert r2["status"] == "infeasible"
    r3 = c.post(f"/api/companies/{cid}/quickstart", headers=h, json={
        "min_simultaneous": 3, "count": 3, "start_date": "2027-01-04", "mode": "equipe"}).json()
    assert r3["kpi"]["coverage"] < 100


def test_quickstart_sabado_meio_expediente():
    h = reg("m@x.com", "Org M")
    cid = c.post("/api/companies", json={"name": "Padaria"}, headers=h).json()["id"]
    r = c.post(f"/api/companies/{cid}/quickstart", headers=h, json={
        "rule": "definitiva", "open_weekdays": [0, 1, 2, 3, 4, 5], "min_simultaneous": 1, "count": 3,
        "start_date": "2027-01-04", "weeks": 2, "open_time": "08:00",
        "day_config": {"5": {"half": True, "hours": 4, "close": "12:00"}}}).json()
    assert r["status"] == "ok"
    assert "MD" in r["shift_info"]
    sab = [d["date"] for d in r["days"] if d["wd"] == "Sáb"][0]
    for e in r["employees"]:
        if sab in r["grid"][str(e["id"])]:
            assert r["shifts"][str(e["id"])][sab] == "MD" and r["day_hours"][str(e["id"])][sab] == 4
    # migração: empresa criada com day_config reaparece na listagem
    comp = c.get("/api/companies", headers=h).json()[0]
    assert "5" in __import__("json").loads(comp["day_config"])


def test_recalcular_preserva_edicoes_manuais_e_detecta_equipe_alterada():
    h = reg("r@x.com", "Org R")
    cid = setup(h, n_caixa=4, minimo=2)
    r = c.post(f"/api/companies/{cid}/schedules/generate", json={"start_date": "2027-01-04", "weeks": 2}, headers=h).json()
    sid, emp = r["id"], r["employees"][0]["id"]
    day = next(d for d in r["grid"][str(emp)])          # um dia em que ele trabalha
    r2 = c.post(f"/api/schedules/{sid}/toggle", json={"employee_id": emp, "date": day}, headers=h).json()
    assert r2["locked"][str(emp)][day] is False           # virou folga travada
    r3 = c.post(f"/api/schedules/{sid}/recalculate", json={"keep_manual": True, "seed": 7}, headers=h).json()
    assert r3["status"] == "ok" and day not in r3["grid"][str(emp)]  # folga mantida
    assert not [a for a in r3["alerts"] if a["severity"] == "error"]
    r4 = c.post(f"/api/schedules/{sid}/recalculate", json={"keep_manual": False}, headers=h).json()
    assert r4["locked"] == {}
    # equipe muda -> escala fica "stale" até recalcular
    c.post(f"/api/companies/{cid}/employees", json={"name": "Novo", "main_role_id": 1, "weekly_hours": 40}, headers=h)
    structure = c.get(f"/api/companies/{cid}/structure", headers=h).json()
    rid = structure["roles"][0]["id"]
    c.post(f"/api/companies/{cid}/employees", json={"name": "Novo2", "main_role_id": rid}, headers=h)
    assert c.get(f"/api/schedules/{sid}", headers=h).json()["status"] == "stale"
    r5 = c.post(f"/api/schedules/{sid}/recalculate", json={}, headers=h).json()
    assert r5["status"] == "ok" and r5["kpi"]["people"] == 6
    assert c.get(f"/api/schedules/{sid}/history", headers=h).json()
