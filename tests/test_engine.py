from datetime import date

from app import engine as E
from app import rules as R


def mk(emps, roles, cov, weeks=4, open_wd=(0, 1, 2, 3, 4, 5, 6), start=date(2027, 1, 4), **kw):
    return E.Context(start=start, weeks=weeks, open_weekdays=list(open_wd), employees=emps,
                     roles=roles, coverage=cov, **kw)


def emp(i, name, main, extra=(), hours=40, **kw):
    return E.Employee(id=i, name=name, main_role=main, extra_roles=list(extra), weekly_hours=hours, **kw)


def cov_all(role, mn, ds=None):
    return {role: {d: (mn, ds or mn) for d in range(7)}}


def check_valid(ctx, res):
    assert res["status"] == "ok", res.get("reasons")
    alerts, _ = E.validate(ctx, res["work"])
    assert not [a for a in alerts if a["severity"] == "error"], alerts


def test_dois_caixas_minimo_um():
    ctx = mk([emp(1, "Edilma", 1), emp(2, "Vanessa", 1)], {1: "Caixa"}, cov_all(1, 1))
    res = E.generate(ctx)
    check_valid(ctx, res)
    w = res["work"]
    for i in range(ctx.ndays):
        assert w[0][i] or w[1][i], f"dia {i} sem caixa"


def test_tres_caixas_minimo_dois():
    ctx = mk([emp(i, f"C{i}", 1) for i in range(1, 4)], {1: "Caixa"}, cov_all(1, 2))
    # 3 pessoas x 5 dias = 15 >= 2 x 7 = 14 -> viável, mas apertado
    res = E.generate(ctx)
    check_valid(ctx, res)
    for i in range(ctx.ndays):
        assert sum(res["work"][e][i] for e in range(3)) >= 2


def test_duas_funcoes_mesmo_setor_separadas():
    emps = [emp(1, "A", 1), emp(2, "B", 1), emp(3, "C", 2), emp(4, "D", 2), emp(5, "E", 2)]
    cov = {1: {d: (1, 1) for d in range(7)}, 2: {d: (2, 2) for d in range(7)}}
    ctx = mk(emps, {1: "Caixa", 2: "Estoque"}, cov)
    res = E.generate(ctx)
    check_valid(ctx, res)
    for i in range(ctx.ndays):
        assert any(res["work"][e][i] for e in (0, 1))
        assert sum(res["work"][e][i] for e in (2, 3, 4)) >= 2


def test_multifuncao_cobre_alternativa():
    # só 1 caixa, mas Joana (estoque) também é habilitada em caixa -> viável
    emps = [emp(1, "Maria", 1), emp(2, "Joana", 2, extra=[1]), emp(3, "Roque", 2)]
    cov = {1: {d: (1, 1) for d in range(7)}, 2: {d: (1, 1) for d in range(7)}}
    ctx = mk(emps, {1: "Caixa", 2: "Estoque"}, cov)
    res = E.generate(ctx)
    check_valid(ctx, res)


def test_equipe_insuficiente_explica_deficit():
    ctx = mk([emp(1, "A", 1), emp(2, "B", 1)], {1: "Caixa"}, cov_all(1, 2))
    res = E.generate(ctx)
    assert res["status"] == "infeasible"
    msgs = " ".join(r["message"] + r.get("suggestion", "") for r in res["reasons"])
    assert "Caixa" in msgs and "Contratar" in msgs


def test_equipe_insuficiente_permite_deficit_quando_autorizado():
    ctx = mk([emp(1, "A", 1), emp(2, "B", 1)], {1: "Caixa"}, cov_all(1, 2))
    res = E.generate(ctx, allow_deficit=True)
    assert res["status"] in ("partial", "ok")
    alerts, _ = E.validate(ctx, res["work"])
    assert any(a["code"] == "COBERTURA_MINIMA" for a in alerts)


def test_edicao_manual_revalida_cobertura():
    ctx = mk([emp(1, "A", 1), emp(2, "B", 1)], {1: "Caixa"}, cov_all(1, 1), weeks=1)
    res = E.generate(ctx)
    check_valid(ctx, res)
    w = [r[:] for r in res["work"]]
    # força A e B folgando no mesmo dia
    day = next(i for i in range(7) if w[0][i])
    w[0][day] = False
    w[1][day] = False
    alerts, _ = E.validate(ctx, w)
    assert any(a["code"] == "COBERTURA_MINIMA" for a in alerts)


def test_quatro_semanas_preserva_regras():
    emps = [emp(i, f"F{i}", 1 if i <= 4 else 2) for i in range(1, 9)]
    cov = {1: {d: (2, 3) for d in range(7)}, 2: {d: (1, 2) for d in range(7)}}
    ctx = mk(emps, {1: "Caixa", 2: "Estoque"}, cov, weeks=4)
    res = E.generate(ctx)
    check_valid(ctx, res)
    for e in range(8):
        for w in range(4):
            assert sum(res["work"][e][w * 7:(w + 1) * 7]) == 5
        run = best = 0
        for i in range(ctx.ndays):
            run = run + 1 if res["work"][e][i] else 0
            best = max(best, run)
        assert best <= 6


def test_regras_trabalhistas_vigencia_2026_2030():
    L = R.DEFAULT_LABOR_RULES
    assert R.weekly_limit(date(2026, 12, 15), L) == 44
    assert R.weekly_limit(date(2026, 12, 16), L) == 42
    assert R.weekly_limit(date(2027, 12, 15), L) == 42
    assert R.weekly_limit(date(2027, 12, 16), L) == 40
    assert R.weekly_limit(date(2030, 6, 1), L) == 40
    assert R.rest_days_required(date(2027, 1, 1), L) == 2


def test_carga_acima_do_teto_alerta():
    ctx = mk([emp(1, "A", 1, hours=44)], {1: "Caixa"}, cov_all(1, 0, 0), weeks=1)
    alerts, _ = E.validate(ctx, [[True] * 5 + [False] * 2])
    assert any(a["code"] == "CARGA_ACIMA_DO_TETO" for a in alerts)


def test_meio_expediente_sabado_compensa_horas():
    cfg = {5: {"half": True, "hours": 4.0, "close": "12:00"}}
    ctx = mk([emp(1, "A", 1, hours=40)], {1: "Caixa"}, cov_all(1, 0, 0), weeks=1, day_config=cfg)
    # trabalha seg-qua + qui + sáb(meio): 4 dias cheios + sáb 4h
    work = [[True, True, True, True, False, True, False]]
    dh = ctx.hours_by_day(ctx.employees[0], 0, [0, 1, 2, 3, 5])
    assert dh[5] == 4.0 and abs(dh[0] - 9.0) < 1e-9 and abs(sum(dh.values()) - 40) < 1e-9
    alerts, _ = E.validate(ctx, work)
    a = [x for x in alerts if x["code"] == "JORNADA_DIARIA"]
    assert a and a[0]["severity"] == "warning" and "meio expediente" in a[0]["message"]


def test_meio_expediente_acima_do_limite_com_acordo_e_erro():
    cfg = {5: {"half": True, "hours": 2.0, "close": "10:00"}}
    ctx = mk([emp(1, "A", 1, hours=42)], {1: "Caixa"}, cov_all(1, 0, 0), weeks=1, day_config=cfg)
    alerts, _ = E.validate(ctx, [[True, True, False, True, False, True, False]])  # só 4 dias: 3 cheios + sáb
    assert any(x["code"] == "JORNADA_DIARIA" and x["severity"] == "error" for x in alerts)


def test_celulas_travadas_sao_preservadas():
    ctx = mk([emp(1, "A", 1), emp(2, "B", 1), emp(3, "C", 1)], {1: "Caixa"}, cov_all(1, 1), weeks=2)
    ctx.locked = {(0, 0): False, (0, 1): False, (1, 2): True}   # A folga seg/ter; B trabalha qua
    res = E.generate(ctx)
    check_valid(ctx, res)
    w = res["work"]
    assert not w[0][0] and not w[0][1] and w[1][2]


def test_travas_excedendo_dias_do_modelo_sao_inviaveis():
    ctx = mk([emp(1, "A", 1), emp(2, "B", 1)], {1: "Caixa"}, cov_all(1, 0, 0), weeks=1)
    ctx.locked = {(0, i): True for i in range(6)}  # 6 dias fixos em 5x2
    res = E.generate(ctx)
    assert res["status"] == "infeasible" and any(r["code"] == "EDICAO_EXCEDE_DIAS" for r in res["reasons"])
