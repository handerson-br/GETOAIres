"""Motor próprio de geração/validação de escalas (sem IA externa, sem dependências).

Abordagem: busca local com restrições (construção gulosa guiada por cobertura +
recozimento simulado), onde
  - restrições OBRIGATÓRIAS entram como custo "duro" (peso 1000) e a escala só é
    considerada válida com custo duro == 0;
  - preferências/equilíbrio entram como custo "suave".
A cobertura por dia usa emparelhamento máximo (funcionário -> função habilitada),
então funcionários multifuncionais cobrem funções alternativas corretamente.
Antes da busca há um diagnóstico de capacidade (tipo Hall) que explica
impossibilidades e sugere contratações.
"""
from __future__ import annotations
import math
import random
from dataclasses import dataclass, field
from datetime import date, timedelta
from itertools import combinations

from . import rules as R

HARD = 1000.0


@dataclass
class Employee:
    id: int
    name: str
    main_role: int
    extra_roles: list[int] = field(default_factory=list)
    weekly_hours: float = 40.0
    model: str = "5x2"
    cannot_work_weekdays: list[int] = field(default_factory=list)  # 0=seg..6=dom
    off_dates: list[str] = field(default_factory=list)  # folgas/ausências fixas
    shift_start: str = "08:00"
    shift_end: str = "17:00"

    @property
    def roles(self) -> set[int]:
        return {self.main_role, *self.extra_roles}


@dataclass
class Context:
    start: date  # sempre segunda-feira
    weeks: int
    open_weekdays: list[int]
    employees: list[Employee]
    roles: dict[int, str]
    # coverage[role_id][weekday] = (min, desired)
    coverage: dict[int, dict[int, tuple[int, int]]]
    labor: dict = field(default_factory=lambda: R.DEFAULT_LABOR_RULES)
    holidays: list[str] = field(default_factory=list)  # fechados
    open_time: str = "08:00"
    close_time: str = "20:00"
    # weekday -> {"half": True, "hours": 4.0, "close": "12:00"}  (meio expediente)
    day_config: dict = field(default_factory=dict)
    # (indice_funcionario, indice_dia) -> True (trabalha) / False (folga): edições manuais preservadas
    locked: dict = field(default_factory=dict)

    @property
    def ndays(self) -> int:
        return self.weeks * 7

    def day(self, i: int) -> date:
        return self.start + timedelta(days=i)

    def is_open(self, i: int) -> bool:
        d = self.day(i)
        return d.weekday() in self.open_weekdays and d.isoformat() not in self.holidays

    def demand(self, i: int) -> dict[int, tuple[int, int]]:
        wd = self.day(i).weekday()
        if not self.is_open(i):
            return {}
        out = {}
        for rid, per in self.coverage.items():
            mn, ds = per.get(wd, (0, 0))
            if mn or ds:
                out[rid] = (mn, max(mn, ds))
        return out

    def days_per_week(self, e: Employee) -> int:
        return R.work_days_for_model(e.model)

    def hours_week(self, e: Employee, w: int) -> float:
        """Horas efetivas: contrato limitado ao teto legal vigente (sem redução salarial)."""
        return min(e.weekly_hours, R.weekly_limit(self.day(w * 7), self.labor))

    def is_half(self, i: int) -> bool:
        return bool(self.day_config.get(self.day(i).weekday(), {}).get("half"))

    def half_hours(self, i: int) -> float:
        return float(self.day_config.get(self.day(i).weekday(), {}).get("hours", 4.0))

    def hours_by_day(self, e: Employee, w: int, worked: list[int]) -> dict[int, float]:
        """Distribui as horas semanais nos dias trabalhados: meio expediente tem horas fixas,
        os demais dias dividem o restante."""
        total = self.hours_week(e, w)
        halves = [i for i in worked if self.is_half(i)]
        fulls = [i for i in worked if not self.is_half(i)]
        hh = sum(self.half_hours(i) for i in halves)
        out = {i: self.half_hours(i) for i in halves}
        if fulls:
            fh = max(0.0, total - hh) / len(fulls)
            out.update({i: fh for i in fulls})
        elif halves:
            out = {i: total / len(halves) for i in halves}
        return out

    def allowed(self, e: Employee, i: int) -> bool:
        d = self.day(i)
        return (self.is_open(i) and d.weekday() not in e.cannot_work_weekdays
                and d.isoformat() not in e.off_dates)


# ---------------------------------------------------------------- cobertura

def _match_day(ctx: Context, workers: list[int], demand: dict[int, tuple[int, int]]):
    """Emparelha trabalhadores a vagas (mínimas primeiro, depois desejadas).
    Retorna (assign{emp_idx: role}, deficit_min{role:n}, deficit_desired{role:n})."""
    emps = ctx.employees
    match_slot: dict[tuple[int, int, int], int] = {}  # (role,kind,k) -> worker

    def try_slot(slot, seen):
        rid = slot[0]
        cand = [w for w in workers if rid in emps[w].roles]
        cand.sort(key=lambda w: 0 if emps[w].main_role == rid else 1)
        for w in cand:
            if w in seen:
                continue
            seen.add(w)
            cur = worker_slot.get(w)
            if cur is None or try_slot(cur, seen):
                worker_slot[w] = slot
                match_slot[slot] = w
                return True
        return False

    worker_slot: dict[int, tuple[int, int, int]] = {}
    # a ordem importa: primeiro todas as vagas mínimas
    for rid, (mn, ds) in demand.items():
        for k in range(mn):
            try_slot((rid, 0, k), set())
    for rid, (mn, ds) in demand.items():
        for k in range(ds - mn):
            try_slot((rid, 1, k), set())
    dmin, ddes = {}, {}
    for rid, (mn, ds) in demand.items():
        gm = sum(1 for k in range(mn) if (rid, 0, k) in match_slot)
        gd = sum(1 for k in range(ds - mn) if (rid, 1, k) in match_slot)
        if mn - gm:
            dmin[rid] = mn - gm
        if (ds - mn) - gd:
            ddes[rid] = (ds - mn) - gd
    assign = {w: s[0] for w, s in worker_slot.items()}
    for w in workers:
        assign.setdefault(w, emps[w].main_role)
    return assign, dmin, ddes


# ---------------------------------------------------------------- diagnóstico

def diagnose(ctx: Context) -> list[dict]:
    """Impossibilidades provadas (antes da busca). Cada item: código, mensagem, sugestão."""
    reasons: list[dict] = []
    emps = ctx.employees
    # 1) funcionário sem dias suficientes
    for e in emps:
        D = ctx.days_per_week(e)
        for w in range(ctx.weeks):
            av = sum(1 for i in range(w * 7, w * 7 + 7) if ctx.allowed(e, i))
            if av < D:
                reasons.append({"code": "FUNC_DIAS_INSUFICIENTES", "employee": e.name,
                                "week": w + 1,
                                "message": f"{e.name}: precisa de {D} dias trabalhados na semana {w+1}, "
                                           f"mas só há {av} dias disponíveis (dias de funcionamento/restrições).",
                                "suggestion": "Revisar restrições do funcionário ou dias de funcionamento."})
                break
    # 1b) edições manuais travadas que excedem os dias da semana
    for ei, e in enumerate(emps):
        D = ctx.days_per_week(e)
        for w in range(ctx.weeks):
            n_on = sum(1 for i in range(w * 7, w * 7 + 7) if ctx.locked.get((ei, i)) is True)
            if n_on > D:
                reasons.append({"code": "EDICAO_EXCEDE_DIAS", "employee": e.name, "week": w + 1,
                                "message": f"{e.name}: {n_on} dias de trabalho fixados manualmente na semana {w+1}, "
                                           f"mas o modelo {e.model} permite {D}.",
                                "suggestion": "Remova edições manuais dessa semana ou recalcule sem manter as edições."})
    # 2) capacidade por conjunto de funções (Hall)
    rids = sorted(r for r in ctx.coverage
                  if any(m for m, _ in ctx.coverage[r].values()))
    subsets = []
    for n in range(1, len(rids) + 1):
        if len(rids) <= 8 or n in (1, len(rids)):
            subsets.extend(combinations(rids, n))
    for w in range(ctx.weeks):
        days = [i for i in range(w * 7, w * 7 + 7) if ctx.is_open(i)]
        for S in subsets:
            Sset = set(S)
            qual = [e for e in emps if e.roles & Sset]
            names = "/".join(ctx.roles[r] for r in S)
            # semanal
            need = sum(ctx.demand(i).get(r, (0, 0))[0] for i in days for r in S)
            cap = sum(min(ctx.days_per_week(e),
                          sum(1 for i in days if ctx.allowed(e, i))) for e in qual)
            if need > cap:
                Dm = max((ctx.days_per_week(e) for e in qual), default=5)
                miss = math.ceil((need - cap) / Dm)
                reasons.append({"code": "CAPACIDADE_SEMANAL", "roles": [ctx.roles[r] for r in S],
                                "week": w + 1,
                                "message": f"{names}: a cobertura mínima exige {need} dias-pessoa na semana "
                                           f"{w+1}, mas a equipe habilitada ({len(qual)}) entrega no máximo {cap}.",
                                "suggestion": f"Contratar/disponibilizar ao menos {miss} profissional(is) habilitado(s) em {names}, "
                                              f"ou reduzir a cobertura mínima."})
            # diário
            for i in days:
                needd = sum(ctx.demand(i).get(r, (0, 0))[0] for r in S)
                avail = sum(1 for e in qual if ctx.allowed(e, i))
                if needd > avail:
                    reasons.append({"code": "CAPACIDADE_DIARIA", "roles": [ctx.roles[r] for r in S],
                                    "date": ctx.day(i).isoformat(),
                                    "message": f"{ctx.day(i):%d/%m} ({names}): mínimo {needd}, mas só {avail} "
                                               f"profissional(is) habilitado(s) podem trabalhar nesse dia.",
                                    "suggestion": "Liberar restrições, cadastrar habilitação adicional ou reduzir o mínimo."})
        if len(reasons) > 40:
            break
    # dedupe
    seen, out = set(), []
    for r in reasons:
        k = (r["code"], r["message"])
        if k not in seen:
            seen.add(k)
            out.append(r)
    return out


# ---------------------------------------------------------------- custo / busca

class _State:
    def __init__(self, ctx: Context, work: list[list[bool]]):
        self.ctx = ctx
        self.work = work
        n = ctx.ndays
        self.day_cost = [0.0] * n
        self.day_hard = [0.0] * n
        for i in range(n):
            self._calc_day(i)
        self.emp_cost = [0.0] * len(ctx.employees)
        self.emp_hard = [0.0] * len(ctx.employees)
        for e in range(len(ctx.employees)):
            self._calc_emp(e)
        self.cnt = [0] * n  # trabalhadores por dia

    def workers(self, i):
        return [e for e in range(len(self.ctx.employees)) if self.work[e][i]]

    def _calc_day(self, i):
        ws = self.workers(i)
        dem = self.ctx.demand(i)
        _, dmin, ddes = _match_day(self.ctx, ws, dem)
        hard = HARD * sum(dmin.values())
        soft = 12.0 * sum(ddes.values()) + 0.4 * len(ws) ** 2
        self.day_hard[i] = hard
        self.day_cost[i] = hard + soft

    def _calc_emp(self, e):
        ctx, row = self.ctx, self.work[e]
        maxc = ctx.labor.get("max_consecutive_days", 6)
        hard = soft = 0.0
        run = 0
        for i in range(ctx.ndays):
            if row[i]:
                run += 1
                if run > maxc:
                    hard += HARD
            else:
                run = 0
        sun = sat = 0
        for w in range(ctx.weeks):
            offs = [i for i in range(w * 7, w * 7 + 7) if not row[i]]
            # folgas agrupadas (blocos contíguos); 1 bloco é o ideal
            blocks = 0
            prev = -5
            for i in offs:
                if i != prev + 1:
                    blocks += 1
                prev = i
            soft += 3.0 * max(0, blocks - 1)
            s = w * 7 + 6
            if ctx.is_open(s) and row[s]:
                soft += 2.0
                sun += 1
            sa = w * 7 + 5
            if ctx.is_open(sa) and row[sa]:
                sat += 1
        soft += 2.0 * sun * sun + 1.0 * sat * sat
        self.emp_hard[e] = hard
        self.emp_cost[e] = hard + soft

    def total(self):
        return sum(self.day_cost) + sum(self.emp_cost)

    def hard_total(self):
        return sum(self.day_hard) + sum(self.emp_hard)


def _initial(ctx: Context, rng: random.Random) -> list[list[bool]]:
    n, E = ctx.ndays, len(ctx.employees)
    work = [[False] * n for _ in range(E)]
    staffed: dict[tuple[int, int], int] = {}  # (dia, role) -> n

    def score(e: Employee, i: int) -> float:
        dem = ctx.demand(i)
        s = 0.0
        for r in e.roles:
            if r in dem:
                need = dem[r][0] - staffed.get((i, r), 0)
                s += need * (2.0 if r == e.main_role else 1.0)
        return s + rng.random() * 0.5

    for w in range(ctx.weeks):
        order = list(range(E))
        rng.shuffle(order)
        for ei in order:
            e = ctx.employees[ei]
            D = ctx.days_per_week(e)
            days = range(w * 7, w * 7 + 7)
            fixed_on = [i for i in days if ctx.locked.get((ei, i)) is True]
            for i in fixed_on:
                work[ei][i] = True
                staffed[(i, e.main_role)] = staffed.get((i, e.main_role), 0) + 1
            cand = [i for i in days if ctx.allowed(e, i) and (ei, i) not in ctx.locked]
            cand.sort(key=lambda i: -score(e, i))
            for i in cand[:max(0, D - len(fixed_on))]:
                work[ei][i] = True
                staffed[(i, e.main_role)] = staffed.get((i, e.main_role), 0) + 1
    return work


def _search(ctx: Context, seed: int, iters: int):
    rng = random.Random(seed)
    work = _initial(ctx, rng)
    st = _State(ctx, work)
    E, W = len(ctx.employees), ctx.weeks
    best_work = [r[:] for r in work]
    best_cost, best_hard = st.total(), st.hard_total()
    T0 = 6.0
    last_improve = 0
    for it in range(iters):
        if best_hard == 0 and it - last_improve > max(3000, iters // 6):
            break
        T = T0 * (1 - it / iters) + 0.05
        ei = rng.randrange(E)
        e = ctx.employees[ei]
        w = rng.randrange(W)
        base = w * 7
        on = [i for i in range(base, base + 7) if work[ei][i] and (ei, i) not in ctx.locked]
        off = [i for i in range(base, base + 7) if not work[ei][i] and ctx.allowed(e, i) and (ei, i) not in ctx.locked]
        if not on or not off:
            continue
        a, b = rng.choice(on), rng.choice(off)
        before = st.day_cost[a] + st.day_cost[b] + st.emp_cost[ei]
        bh = st.day_hard[a] + st.day_hard[b] + st.emp_hard[ei]
        old = (st.day_cost[a], st.day_cost[b], st.day_hard[a], st.day_hard[b],
               st.emp_cost[ei], st.emp_hard[ei])
        work[ei][a], work[ei][b] = False, True
        st._calc_day(a); st._calc_day(b); st._calc_emp(ei)
        after = st.day_cost[a] + st.day_cost[b] + st.emp_cost[ei]
        delta = after - before
        if delta <= 0 or rng.random() < math.exp(-delta / T):
            tot, hh = st.total(), st.hard_total()
            if (hh, tot) < (best_hard, best_cost):
                best_hard, best_cost = hh, tot
                best_work = [r[:] for r in work]
                last_improve = it
        else:
            work[ei][a], work[ei][b] = True, False
            (st.day_cost[a], st.day_cost[b], st.day_hard[a], st.day_hard[b],
             st.emp_cost[ei], st.emp_hard[ei]) = old
    return best_work, best_hard, best_cost


# ---------------------------------------------------------------- validação

def validate(ctx: Context, work: list[list[bool]]) -> tuple[list[dict], dict]:
    """Valida qualquer escala (gerada ou editada manualmente). Retorna (alertas, cobertura)."""
    alerts: list[dict] = []
    emps = ctx.employees
    cov: dict[str, dict] = {}
    assign_by_day: dict[int, dict[int, int]] = {}

    def add(sev, code, msg, **kw):
        alerts.append({"severity": sev, "code": code, "message": msg, **kw})

    for i in range(ctx.ndays):
        d = ctx.day(i)
        ws = [e for e in range(len(emps)) if work[e][i]]
        dem = ctx.demand(i)
        assign, dmin, ddes = _match_day(ctx, ws, dem)
        assign_by_day[i] = assign
        row = {}
        for rid, (mn, ds) in dem.items():
            got = sum(1 for w in ws if assign.get(w) == rid)
            row[str(rid)] = {"min": mn, "desired": ds, "assigned": got,
                             "deficit": max(0, mn - got)}
            if got < mn:
                add("error", "COBERTURA_MINIMA",
                    f"{d:%d/%m} ({d.strftime('%a')}): função {ctx.roles[rid]} com {got} de {mn} "
                    f"profissional(is) mínimo(s). Folgas simultâneas prejudicam a operação.",
                    date=d.isoformat(), role=ctx.roles[rid])
            elif got < ds:
                add("info", "COBERTURA_DESEJADA",
                    f"{d:%d/%m}: {ctx.roles[rid]} abaixo do desejado ({got}/{ds}).",
                    date=d.isoformat(), role=ctx.roles[rid])
        cov[d.isoformat()] = {"open": ctx.is_open(i), "roles": row, "workers": len(ws)}
        for e in ws:
            if not ctx.allowed(emps[e], i):
                add("error", "RESTRICAO_INDIVIDUAL",
                    f"{emps[e].name} escalado em {d:%d/%m} contra restrição/folga cadastrada.",
                    date=d.isoformat(), employee=emps[e].name)

    over: dict[int, list] = {}
    cap_agr = ctx.labor.get("max_daily_hours_with_agreement", 10.0)
    maxc = ctx.labor.get("max_consecutive_days", 6)
    maxdaily = ctx.labor.get("max_daily_hours", 8.0)
    for ei, e in enumerate(emps):
        run = 0
        for i in range(ctx.ndays):
            run = run + 1 if work[ei][i] else 0
            if run == maxc + 1:
                add("error", "DESCANSO_SEMANAL",
                    f"{e.name}: mais de {maxc} dias consecutivos de trabalho até {ctx.day(i):%d/%m}.",
                    date=ctx.day(i).isoformat(), employee=e.name)
        D = ctx.days_per_week(e)
        for w in range(ctx.weeks):
            days = [i for i in range(w * 7, w * 7 + 7) if work[ei][i]]
            wk_date = ctx.day(w * 7)
            limit = R.weekly_limit(wk_date, ctx.labor)
            rest_req = R.rest_days_required(wk_date, ctx.labor)
            if len(days) != D:
                add("error", "DIAS_TRABALHADOS",
                    f"{e.name}: semana {w+1} com {len(days)} dias trabalhados (modelo {e.model} = {D}).",
                    employee=e.name, week=w + 1)
            if 7 - len(days) < rest_req:
                add("error", "DESCANSO_SEMANAL",
                    f"{e.name}: semana {w+1} com {7-len(days)} dia(s) de descanso; exigido {rest_req} "
                    f"(vigência {R.period_for(wk_date, ctx.labor)['from']}).",
                    employee=e.name, week=w + 1)
            if e.weekly_hours > limit + 1e-9:
                add("warning", "CARGA_ACIMA_DO_TETO",
                    f"{e.name}: contrato de {e.weekly_hours:g}h excede o teto de {limit:g}h vigente na "
                    f"semana {w+1}. A escala usa {limit:g}h (sem redução salarial).",
                    employee=e.name, week=w + 1)
            dh = ctx.hours_by_day(e, w, days)
            if dh:
                mx = max(dh.values())
                if mx > maxdaily + 1e-9:
                    over.setdefault(ei, []).append((w + 1, mx, any(ctx.is_half(i) for i in days)))
        # interjornada (turno fixo por funcionário: só falha se a jornada atravessa a meia-noite)
        sh, sm = map(int, e.shift_start.split(":")); eh, em = map(int, e.shift_end.split(":"))
        end = eh * 60 + em; start = sh * 60 + sm
        rest = (start + 1440 - end) % 1440 if end > start else (start - end)
        if rest < ctx.labor.get("min_interjornada_hours", 11) * 60:
            add("warning", "INTERJORNADA",
                f"{e.name}: intervalo entre jornadas de {rest/60:.1f}h (mínimo "
                f"{ctx.labor.get('min_interjornada_hours', 11):g}h).", employee=e.name)
    for ei, lst in over.items():
        mx = max(x[1] for x in lst)
        wk = ", ".join(str(x[0]) for x in lst)
        half = any(x[2] for x in lst)
        sev = "warning" if mx <= cap_agr + 1e-9 else "error"
        why = (" Há dia(s) de meio expediente: os demais dias compensam as horas." if half else "")
        add(sev, "JORNADA_DIARIA",
            f"{emps[ei].name}: até {mx:.1f}h em um dia (semanas {wk}), acima das {maxdaily:g}h diárias."
            + why + (" Só é permitido com acordo/convenção coletiva (compensação)." if sev == "warning"
                     else f" Excede o limite de {cap_agr:g}h mesmo com acordo."),
            employee=emps[ei].name)
    sev_order = {"error": 0, "warning": 1, "info": 2}
    alerts.sort(key=lambda a: sev_order[a["severity"]])
    return alerts, {"by_day": cov, "assign": {str(i): {str(k): v for k, v in a.items()}
                                              for i, a in assign_by_day.items()}}


# ---------------------------------------------------------------- API principal

def generate(ctx: Context, seed: int = 1, allow_deficit: bool = False, effort: int = 1):
    """Gera a escala. Retorna dict com status: ok | infeasible | partial."""
    reasons = diagnose(ctx)
    if reasons and not allow_deficit:
        return {"status": "infeasible", "reasons": reasons, "work": None}
    E = len(ctx.employees)
    iters = int(min(120000, 4000 + 180 * E * ctx.weeks) * effort)
    best = None
    for s in range(seed, seed + 4):
        w, hard, cost = _search(ctx, s, iters)
        if best is None or (hard, cost) < (best[1], best[2]):
            best = (w, hard, cost)
        if hard == 0 and s >= seed + 1:
            break
    work, hard, cost = best
    if hard > 0 and not allow_deficit:
        alerts, _ = validate(ctx, work)
        return {"status": "infeasible",
                "reasons": reasons or [{"code": "SEM_SOLUCAO", "message":
                    "Não foi encontrada escala que cumpra todas as restrições obrigatórias.",
                    "suggestion": "Reduza coberturas mínimas, flexibilize restrições ou aumente a equipe."}]
                + [{"code": a["code"], "message": a["message"], "suggestion": ""}
                   for a in alerts if a["severity"] == "error"][:10],
                "work": None}
    return {"status": "ok" if hard == 0 else "partial", "reasons": reasons, "work": work,
            "cost": cost}
