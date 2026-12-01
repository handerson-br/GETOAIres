/* Motor próprio de geração/validação de escalas (JavaScript puro, roda no navegador).
   Restrições obrigatórias = custo duro (1000); preferências/equilíbrio = custo suave.
   Cobertura por emparelhamento funcionário→função (multifuncionalidade real).
   Antes da busca há diagnóstico de capacidade que explica impossibilidades. */
(function (root) {
  const GE = (root.GE = root.GE || {});
  const U = root.GE.util || (typeof require !== 'undefined' ? require('./util.js') : null);
  const R = root.GE.rules || (typeof require !== 'undefined' ? require('./rules.js') : null);
  const HARD = 1000;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------------------------------------------------------- contexto */
  function makeContext(o) {
    const ctx = Object.assign({
      weeks: 4, openWeekdays: [0, 1, 2, 3, 4, 5, 6], employees: [], roles: {}, coverage: {},
      labor: R.DEFAULT_LABOR_RULES, holidays: [], openTime: '08:00', closeTime: '20:00',
      dayConfig: {}, locked: new Map(),
    }, o);
    if (U.weekday(ctx.start) !== 0) ctx.start = U.mondayOf(ctx.start);
    ctx.ndays = ctx.weeks * 7;
    ctx.employees = ctx.employees.map((e) => Object.assign({
      extraRoles: [], weeklyHours: 40, model: '5x2', cannotWorkWeekdays: [], offDates: [],
      shiftStart: '08:00', shiftEnd: '17:00',
    }, e));
    ctx.employees.forEach((e) => { e._roles = new Set([e.mainRole, ...e.extraRoles]); });
    ctx._day = Array.from({ length: ctx.ndays }, (_, i) => U.addDays(ctx.start, i));
    ctx._open = ctx._day.map((d, i) => ctx.openWeekdays.includes(i % 7) && !ctx.holidays.includes(d));
    ctx._demand = ctx._day.map((d, i) => {
      if (!ctx._open[i]) return {};
      const out = {};
      Object.keys(ctx.coverage).forEach((rid) => {
        const [mn, ds] = (ctx.coverage[rid] || {})[i % 7] || [0, 0];
        if (mn || ds) out[rid] = [mn, Math.max(mn, ds)];
      });
      return out;
    });
    return ctx;
  }
  const day = (ctx, i) => ctx._day[i];
  const isOpen = (ctx, i) => ctx._open[i];
  const demand = (ctx, i) => ctx._demand[i];
  const daysPerWeek = (e) => R.workDaysForModel(e.model);
  const hoursWeek = (ctx, e, w) => Math.min(Number(e.weeklyHours), R.weeklyLimit(day(ctx, w * 7), ctx.labor));
  const isHalf = (ctx, i) => !!(ctx.dayConfig[i % 7] && ctx.dayConfig[i % 7].half);
  const halfHours = (ctx, i) => Number((ctx.dayConfig[i % 7] || {}).hours ?? 4);
  const allowed = (ctx, e, i) => ctx._open[i] && !e.cannotWorkWeekdays.includes(i % 7) && !e.offDates.includes(ctx._day[i]);

  function hoursByDay(ctx, e, w, worked) {
    const total = hoursWeek(ctx, e, w);
    const halves = worked.filter((i) => isHalf(ctx, i));
    const fulls = worked.filter((i) => !isHalf(ctx, i));
    const hh = halves.reduce((s, i) => s + halfHours(ctx, i), 0);
    const out = {};
    halves.forEach((i) => { out[i] = halfHours(ctx, i); });
    if (fulls.length) { const fh = Math.max(0, total - hh) / fulls.length; fulls.forEach((i) => { out[i] = fh; }); }
    else if (halves.length) halves.forEach((i) => { out[i] = total / halves.length; });
    return out;
  }

  /* ---------------------------------------------------------------- cobertura (emparelhamento) */
  function matchDay(ctx, workers, dem) {
    const emps = ctx.employees;
    const workerSlot = new Map();
    const slotWorker = new Map();
    function trySlot(slot, seen) {
      const cand = workers.filter((w) => emps[w]._roles.has(slot.rid))
        .sort((a, b) => (emps[a].mainRole === slot.rid ? 0 : 1) - (emps[b].mainRole === slot.rid ? 0 : 1));
      for (const w of cand) {
        if (seen.has(w)) continue;
        seen.add(w);
        const cur = workerSlot.get(w);
        if (cur === undefined || trySlot(cur, seen)) { workerSlot.set(w, slot); slotWorker.set(slot, w); return true; }
      }
      return false;
    }
    const rids = Object.keys(dem).map(Number);
    const mins = {}, extras = {};
    rids.forEach((rid) => {
      const [mn, ds] = dem[rid];
      mins[rid] = Array.from({ length: mn }, () => ({ rid }));
      extras[rid] = Array.from({ length: ds - mn }, () => ({ rid }));
    });
    rids.forEach((rid) => mins[rid].forEach((s) => trySlot(s, new Set())));
    rids.forEach((rid) => extras[rid].forEach((s) => trySlot(s, new Set())));
    const dmin = {}, ddes = {};
    let dminTotal = 0, ddesTotal = 0;
    rids.forEach((rid) => {
      const gm = mins[rid].filter((s) => slotWorker.has(s)).length;
      const gd = extras[rid].filter((s) => slotWorker.has(s)).length;
      if (mins[rid].length - gm) { dmin[rid] = mins[rid].length - gm; dminTotal += dmin[rid]; }
      if (extras[rid].length - gd) { ddes[rid] = extras[rid].length - gd; ddesTotal += ddes[rid]; }
    });
    const assign = {};
    workerSlot.forEach((s, w) => { assign[w] = s.rid; });
    workers.forEach((w) => { if (assign[w] === undefined) assign[w] = emps[w].mainRole; });
    return { assign, dmin, ddes, dminTotal, ddesTotal };
  }

  /* ---------------------------------------------------------------- diagnóstico */
  function combinations(arr, n) {
    const out = [];
    (function rec(start, cur) {
      if (cur.length === n) { out.push(cur.slice()); return; }
      for (let i = start; i < arr.length; i++) { cur.push(arr[i]); rec(i + 1, cur); cur.pop(); }
    })(0, []);
    return out;
  }

  function diagnose(ctx) {
    const reasons = [];
    const emps = ctx.employees;
    emps.forEach((e) => {
      const D = daysPerWeek(e);
      for (let w = 0; w < ctx.weeks; w++) {
        let av = 0;
        for (let i = w * 7; i < w * 7 + 7; i++) if (allowed(ctx, e, i)) av++;
        if (av < D) {
          reasons.push({ code: 'FUNC_DIAS_INSUFICIENTES', employeeId: e.id, week: w + 1,
            message: `${e.name}: precisa de ${D} dias trabalhados na semana ${w + 1}, mas só há ${av} dias disponíveis (dias de funcionamento ou restrições).`,
            suggestion: 'Revise as restrições do funcionário ou os dias de funcionamento.' });
          break;
        }
      }
    });
    ctx.employees.forEach((e, ei) => {
      const D = daysPerWeek(e);
      for (let w = 0; w < ctx.weeks; w++) {
        let nOn = 0;
        for (let i = w * 7; i < w * 7 + 7; i++) if (ctx.locked.get(ei + '|' + i) === true) nOn++;
        if (nOn > D) {
          reasons.push({ code: 'EDICAO_EXCEDE_DIAS', employeeId: e.id, week: w + 1,
            message: `${e.name}: ${nOn} dias de trabalho fixados manualmente na semana ${w + 1}, mas o modelo ${e.model} permite ${D}.`,
            suggestion: 'Remova edições manuais dessa semana ou recalcule sem manter as edições.' });
        }
      }
    });
    const rids = Object.keys(ctx.coverage).map(Number).filter((r) => Object.values(ctx.coverage[r]).some(([m]) => m));
    let subsets = [];
    for (let n = 1; n <= rids.length; n++) if (rids.length <= 8 || n === 1 || n === rids.length) subsets = subsets.concat(combinations(rids, n));
    for (let w = 0; w < ctx.weeks && reasons.length <= 40; w++) {
      const days = [];
      for (let i = w * 7; i < w * 7 + 7; i++) if (isOpen(ctx, i)) days.push(i);
      subsets.forEach((S) => {
        const Sset = new Set(S);
        const qual = emps.filter((e) => [...e._roles].some((r) => Sset.has(r)));
        const names = S.map((r) => ctx.roles[r]).join('/');
        const need = days.reduce((s, i) => s + S.reduce((t, r) => t + ((demand(ctx, i)[r] || [0])[0]), 0), 0);
        const cap = qual.reduce((s, e) => s + Math.min(daysPerWeek(e), days.filter((i) => allowed(ctx, e, i)).length), 0);
        if (need > cap) {
          const Dm = Math.max(5, ...qual.map(daysPerWeek));
          reasons.push({ code: 'CAPACIDADE_SEMANAL', week: w + 1,
            message: `${names}: a cobertura mínima exige ${need} dias de trabalho na semana ${w + 1}, mas a equipe habilitada (${qual.length}) entrega no máximo ${cap}.`,
            suggestion: `Contratar ou disponibilizar ao menos ${Math.ceil((need - cap) / Dm)} profissional(is) habilitado(s) em ${names}, ou reduzir a cobertura mínima.` });
        }
        days.forEach((i) => {
          const needd = S.reduce((t, r) => t + ((demand(ctx, i)[r] || [0])[0]), 0);
          const avail = qual.filter((e) => allowed(ctx, e, i)).length;
          if (needd > avail) {
            reasons.push({ code: 'CAPACIDADE_DIARIA', date: day(ctx, i),
              message: `${U.fmtDM(day(ctx, i))} (${names}): mínimo ${needd}, mas só ${avail} profissional(is) habilitado(s) podem trabalhar nesse dia.`,
              suggestion: 'Libere restrições, cadastre habilitação adicional ou reduza o mínimo.' });
          }
        });
      });
    }
    const seen = new Set();
    return reasons.filter((r) => { const k = r.code + r.message; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  /* ---------------------------------------------------------------- custo e busca local */
  function makeState(ctx, work) {
    const n = ctx.ndays, E = ctx.employees.length;
    const st = { ctx, work, dayCost: new Array(n).fill(0), dayHard: new Array(n).fill(0), empCost: new Array(E).fill(0), empHard: new Array(E).fill(0) };
    st.calcDay = (i) => {
      const ws = [];
      for (let e = 0; e < E; e++) if (work[e][i]) ws.push(e);
      const m = matchDay(ctx, ws, demand(ctx, i));
      const hard = HARD * m.dminTotal;
      st.dayHard[i] = hard;
      st.dayCost[i] = hard + 12 * m.ddesTotal + 0.4 * ws.length * ws.length;
    };
    st.calcEmp = (e) => {
      const row = work[e];
      const maxc = ctx.labor.maxConsecutiveDays ?? 6;
      let hard = 0, soft = 0, run = 0;
      for (let i = 0; i < n; i++) { if (row[i]) { run++; if (run > maxc) hard += HARD; } else run = 0; }
      let sun = 0, sat = 0;
      for (let w = 0; w < ctx.weeks; w++) {
        let blocks = 0, prev = -5;
        for (let i = w * 7; i < w * 7 + 7; i++) if (!row[i]) { if (i !== prev + 1) blocks++; prev = i; }
        soft += 3 * Math.max(0, blocks - 1);
        const s = w * 7 + 6, sa = w * 7 + 5;
        if (isOpen(ctx, s) && row[s]) { soft += 2; sun++; }
        if (isOpen(ctx, sa) && row[sa]) sat++;
      }
      soft += 2 * sun * sun + sat * sat;
      st.empHard[e] = hard; st.empCost[e] = hard + soft;
    };
    for (let i = 0; i < n; i++) st.calcDay(i);
    for (let e = 0; e < E; e++) st.calcEmp(e);
    st.total = () => st.dayCost.reduce((a, b) => a + b, 0) + st.empCost.reduce((a, b) => a + b, 0);
    st.hardTotal = () => st.dayHard.reduce((a, b) => a + b, 0) + st.empHard.reduce((a, b) => a + b, 0);
    return st;
  }

  function initial(ctx, rnd) {
    const n = ctx.ndays, E = ctx.employees.length;
    const work = Array.from({ length: E }, () => new Uint8Array(n));
    const staffed = new Map();
    const bump = (i, r) => staffed.set(i + '|' + r, (staffed.get(i + '|' + r) || 0) + 1);
    const score = (e, i) => {
      const dem = demand(ctx, i);
      let s = 0;
      e._roles.forEach((r) => { if (dem[r]) s += (dem[r][0] - (staffed.get(i + '|' + r) || 0)) * (r === e.mainRole ? 2 : 1); });
      return s + rnd() * 0.5;
    };
    for (let w = 0; w < ctx.weeks; w++) {
      const order = [...Array(E).keys()];
      for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
      order.forEach((ei) => {
        const e = ctx.employees[ei], D = daysPerWeek(e);
        const fixedOn = [];
        for (let i = w * 7; i < w * 7 + 7; i++) if (ctx.locked.get(ei + '|' + i) === true) fixedOn.push(i);
        fixedOn.forEach((i) => { work[ei][i] = 1; bump(i, e.mainRole); });
        const cand = [];
        for (let i = w * 7; i < w * 7 + 7; i++) if (allowed(ctx, e, i) && !ctx.locked.has(ei + '|' + i)) cand.push(i);
        const scored = cand.map((i) => [score(e, i), i]).sort((a, b) => b[0] - a[0]);
        scored.slice(0, Math.max(0, D - fixedOn.length)).forEach(([, i]) => { work[ei][i] = 1; bump(i, e.mainRole); });
      });
    }
    return work;
  }

  function search(ctx, seed, iters) {
    const rnd = mulberry32(seed);
    const work = initial(ctx, rnd);
    const st = makeState(ctx, work);
    const E = ctx.employees.length, W = ctx.weeks;
    let bestWork = work.map((r) => r.slice());
    let bestCost = st.total(), bestHard = st.hardTotal(), lastImprove = 0;
    const T0 = 6;
    for (let it = 0; it < iters; it++) {
      if (bestHard === 0 && it - lastImprove > Math.max(3000, Math.floor(iters / 6))) break;
      const T = T0 * (1 - it / iters) + 0.05;
      const ei = Math.floor(rnd() * E), e = ctx.employees[ei], w = Math.floor(rnd() * W), base = w * 7;
      const on = [], off = [];
      for (let i = base; i < base + 7; i++) {
        if (ctx.locked.has(ei + '|' + i)) continue;
        if (work[ei][i]) on.push(i); else if (allowed(ctx, e, i)) off.push(i);
      }
      if (!on.length || !off.length) continue;
      const a = on[Math.floor(rnd() * on.length)], b = off[Math.floor(rnd() * off.length)];
      const before = st.dayCost[a] + st.dayCost[b] + st.empCost[ei];
      const old = [st.dayCost[a], st.dayCost[b], st.dayHard[a], st.dayHard[b], st.empCost[ei], st.empHard[ei]];
      work[ei][a] = 0; work[ei][b] = 1;
      st.calcDay(a); st.calcDay(b); st.calcEmp(ei);
      const delta = st.dayCost[a] + st.dayCost[b] + st.empCost[ei] - before;
      if (delta <= 0 || rnd() < Math.exp(-delta / T)) {
        const tot = st.total(), hh = st.hardTotal();
        if (hh < bestHard || (hh === bestHard && tot < bestCost)) {
          bestHard = hh; bestCost = tot; bestWork = work.map((r) => r.slice()); lastImprove = it;
        }
      } else {
        work[ei][a] = 1; work[ei][b] = 0;
        [st.dayCost[a], st.dayCost[b], st.dayHard[a], st.dayHard[b], st.empCost[ei], st.empHard[ei]] = old;
      }
    }
    return { work: bestWork, hard: bestHard, cost: bestCost };
  }

  /* ---------------------------------------------------------------- validação e análise */
  function validate(ctx, work) {
    const alerts = [];
    const emps = ctx.employees;
    const byDay = {};
    const assignByDay = [];
    const add = (severity, code, message, extra) => alerts.push(Object.assign({ severity, code, message }, extra || {}));
    for (let i = 0; i < ctx.ndays; i++) {
      const d = day(ctx, i);
      const ws = [];
      emps.forEach((e, ei) => { if (work[ei][i]) ws.push(ei); });
      const dem = demand(ctx, i);
      const m = matchDay(ctx, ws, dem);
      assignByDay.push(m.assign);
      const roles = {};
      Object.keys(dem).forEach((rid) => {
        const [mn, ds] = dem[rid];
        const got = ws.filter((w) => m.assign[w] === Number(rid)).length;
        roles[rid] = { min: mn, desired: ds, assigned: got, deficit: Math.max(0, mn - got) };
        if (got < mn) add('error', 'COBERTURA_MINIMA', `${U.fmtDM(d)} (${U.WD[i % 7]}): ${ctx.roles[rid]} com ${got} de ${mn} profissionais no mínimo. Folgas simultâneas deixam a função descoberta.`, { date: d, role: ctx.roles[rid] });
        else if (got < ds) add('info', 'COBERTURA_DESEJADA', `${U.fmtDM(d)}: ${ctx.roles[rid]} abaixo do desejado (${got} de ${ds}).`, { date: d, role: ctx.roles[rid] });
      });
      byDay[d] = { open: isOpen(ctx, i), roles, workers: ws.length };
      ws.forEach((ei) => {
        if (!allowed(ctx, emps[ei], i)) add('error', 'RESTRICAO_INDIVIDUAL', `${emps[ei].name} está escalado em ${U.fmtDM(d)} contra uma restrição ou folga cadastrada.`, { date: d, employeeId: emps[ei].id });
      });
    }
    const maxc = ctx.labor.maxConsecutiveDays ?? 6;
    const maxDaily = ctx.labor.maxDailyHours ?? 8;
    const capAgr = ctx.labor.maxDailyHoursWithAgreement ?? 10;
    const over = {};
    emps.forEach((e, ei) => {
      let run = 0;
      for (let i = 0; i < ctx.ndays; i++) {
        run = work[ei][i] ? run + 1 : 0;
        if (run === maxc + 1) add('error', 'DESCANSO_SEMANAL', `${e.name}: mais de ${maxc} dias seguidos de trabalho até ${U.fmtDM(day(ctx, i))}.`, { date: day(ctx, i), employeeId: e.id });
      }
      const D = daysPerWeek(e);
      for (let w = 0; w < ctx.weeks; w++) {
        const days = [];
        for (let i = w * 7; i < w * 7 + 7; i++) if (work[ei][i]) days.push(i);
        const wkDate = day(ctx, w * 7);
        const limit = R.weeklyLimit(wkDate, ctx.labor), restReq = R.restDaysRequired(wkDate, ctx.labor);
        if (days.length !== D) add('error', 'DIAS_TRABALHADOS', `${e.name}: semana ${w + 1} com ${days.length} dias de trabalho (modelo ${e.model} = ${D}).`, { employeeId: e.id, week: w + 1 });
        if (7 - days.length < restReq) add('error', 'DESCANSO_SEMANAL', `${e.name}: semana ${w + 1} com ${7 - days.length} dia(s) de descanso; a regra vigente exige ${restReq}.`, { employeeId: e.id, week: w + 1 });
        if (Number(e.weeklyHours) > limit + 1e-9) add('warning', 'CARGA_ACIMA_DO_TETO', `${e.name}: contrato de ${U.fmtH(e.weeklyHours)} acima do teto de ${U.fmtH(limit)} da semana ${w + 1}. A escala usa ${U.fmtH(limit)}, sem redução salarial.`, { employeeId: e.id, week: w + 1 });
        const dh = hoursByDay(ctx, e, w, days);
        const vals = Object.values(dh);
        if (vals.length) {
          const mx = Math.max(...vals);
          if (mx > maxDaily + 1e-9) (over[ei] = over[ei] || []).push([w + 1, mx, days.some((i) => isHalf(ctx, i))]);
        }
      }
      const end = U.hm(e.shiftEnd), start = U.hm(e.shiftStart);
      const rest = end > start ? (start + 1440 - end) % 1440 : start - end;
      const minRest = (ctx.labor.minInterjornadaHours ?? 11) * 60;
      if (rest < minRest) add('warning', 'INTERJORNADA', `${e.name}: intervalo de ${U.fmtH(rest / 60)} entre jornadas (mínimo ${U.fmtH(minRest / 60)}).`, { employeeId: e.id });
    });
    { const bm = ctx.breakMin ?? 60, dmax = Math.max(0, ...ctx.employees.map((e) => hoursWeek(ctx, e, 0) / Math.max(1, daysPerWeek(e))));
      if (dmax > 6 && bm < 60) add('warning', 'INTERVALO_REDUZIDO', `Intervalo de ${bm} min com jornada acima de 6h. O mínimo legal é 1h; reduzir só com autorização e acordo coletivo.`);
      if (bm > 120) add('warning', 'INTERVALO_EXCESSIVO', `Intervalo de ${U.fmtH(bm / 60)} é maior que o máximo de 2h previsto em lei, salvo acordo.`); }
    Object.keys(over).forEach((ei) => {
      const lst = over[ei], mx = Math.max(...lst.map((x) => x[1])), wk = lst.map((x) => x[0]).join(', ');
      const half = lst.some((x) => x[2]);
      const sev = mx <= capAgr + 1e-9 ? 'warning' : 'error';
      add(sev, 'JORNADA_DIARIA',
        `${emps[ei].name}: até ${U.fmtH(mx)} em um dia (semanas ${wk}), acima de ${U.fmtH(maxDaily)} por dia.` +
        (half ? ' Há dia de meio expediente: os demais dias compensam as horas.' : '') +
        (sev === 'warning' ? ' Só vale com acordo ou convenção coletiva (compensação).' : ` Passa do limite de ${U.fmtH(capAgr)} mesmo com acordo.`), { employeeId: emps[ei].id });
    });
    const order = { error: 0, warning: 1, info: 2 };
    alerts.sort((a, b) => order[a.severity] - order[b.severity]);
    return { alerts, byDay, assignByDay };
  }

  function buildShifts(ctx, work, assignByDay) {
    const [oh, ch] = [U.hm(ctx.openTime), U.hm(ctx.closeTime)];
    const shifts = {};
    ctx.employees.forEach((e) => { shifts[e.id] = {}; });
    for (let i = 0; i < ctx.ndays; i++) {
      const w = Math.floor(i / 7);
      const groups = {};
      ctx.employees.forEach((e, ei) => { if (work[ei][i]) (groups[e.mainRole] = groups[e.mainRole] || []).push(ei); });
      if (isHalf(ctx, i)) { Object.values(groups).forEach((l) => l.forEach((ei) => { shifts[ctx.employees[ei].id][day(ctx, i)] = 'MD'; })); continue; }
      Object.values(groups).forEach((lst) => {
        lst.sort((a, b) => ((a + w) % 97) - ((b + w) % 97));
        const half = Math.ceil(lst.length / 2);
        lst.forEach((ei, k) => { shifts[ctx.employees[ei].id][day(ctx, i)] = k < half ? 'AB' : 'FE'; });
      });
    }
    const daily = Math.max(0, ...ctx.employees.map((e) => hoursWeek(ctx, e, 0) / Math.max(1, daysPerWeek(e))));
    const bm = ctx.breakMin ?? 60, bmTxt = bm % 60 === 0 ? `${bm / 60}h` : bm === 90 ? '1h30' : `${bm} min`;
    const lunchAt = (fixed, startMin) => U.minToHM(fixed ? U.hm(fixed) : Math.round((startMin + (daily * 60) / 2) / 5) * 5);
    const abS = oh, feS = ch - daily * 60 - bm;
    const info = {
      AB: { label: 'Abertura', time: `${U.minToHM(abS)}–${U.minToHM(abS + daily * 60 + bm)}`, desc: `${U.fmtH(daily)} de trabalho + ${bmTxt} de intervalo (almoço às ${lunchAt(ctx.lunchAB, abS)})` },
      FE: { label: 'Fechamento', time: `${U.minToHM(feS)}–${U.minToHM(ch)}`, desc: `${U.fmtH(daily)} de trabalho + ${bmTxt} de intervalo (almoço às ${lunchAt(ctx.lunchFE, feS)})` },
    };
    const halves = Object.entries(ctx.dayConfig).filter(([, c]) => c && c.half);
    if (halves.length) {
      const c = halves[0][1];
      info.MD = { label: 'Meio expediente', time: `${ctx.openTime}–${c.close || '12:00'}`, desc: `${U.fmtH(c.hours ?? 4)} em ${halves.map(([k]) => U.WD[k]).join(', ')}` };
    }
    return { shifts, info };
  }

  /** Visão completa para a interface. */
  function analyze(ctx, work) {
    const v = validate(ctx, work);
    const { shifts, info } = buildShifts(ctx, work, v.assignByDay);
    const dayHours = {}, weekHours = {};
    ctx.employees.forEach((e, ei) => {
      dayHours[e.id] = {}; weekHours[e.id] = [];
      for (let w = 0; w < ctx.weeks; w++) {
        const idx = [];
        for (let i = w * 7; i < w * 7 + 7; i++) if (work[ei][i]) idx.push(i);
        const dh = hoursByDay(ctx, e, w, idx);
        Object.keys(dh).forEach((i) => { dayHours[e.id][day(ctx, Number(i))] = Math.round(dh[i] * 100) / 100; });
        weekHours[e.id].push(idx.length ? Math.round(hoursWeek(ctx, e, w) * 10) / 10 : 0);
      }
    });
    let totMin = 0, totDef = 0;
    Object.values(v.byDay).forEach((d) => Object.values(d.roles).forEach((r) => { totMin += r.min; totDef += r.deficit; }));
    const assign = {};
    ctx.employees.forEach((e, ei) => {
      assign[e.id] = {};
      for (let i = 0; i < ctx.ndays; i++) if (work[ei][i]) assign[e.id][day(ctx, i)] = v.assignByDay[i][ei];
    });
    return {
      alerts: v.alerts, byDay: v.byDay, assign, shifts, shiftInfo: info, dayHours, weekHours,
      kpi: {
        people: ctx.employees.length,
        coverage: totMin ? Math.round(100 * (1 - totDef / totMin)) : 100,
        errors: v.alerts.filter((a) => a.severity === 'error').length,
        warnings: v.alerts.filter((a) => a.severity === 'warning').length,
        weeklyHours: R.weeklyLimit(ctx.start, ctx.labor),
      },
    };
  }

  /* ---------------------------------------------------------------- geração */
  function generate(ctx, opts) {
    opts = Object.assign({ seed: 1, allowDeficit: false, effort: 1 }, opts);
    const reasons = diagnose(ctx);
    if (reasons.length && !opts.allowDeficit) return { status: 'infeasible', reasons, work: null };
    const E = ctx.employees.length;
    const iters = Math.floor(Math.min(120000, 4000 + 180 * E * ctx.weeks) * opts.effort);
    let best = null;
    for (let s = opts.seed; s < opts.seed + 4; s++) {
      const r = search(ctx, s, iters);
      if (!best || r.hard < best.hard || (r.hard === best.hard && r.cost < best.cost)) best = r;
      if (r.hard === 0 && s >= opts.seed + 1) break;
    }
    if (best.hard > 0 && !opts.allowDeficit) {
      const v = validate(ctx, best.work);
      return { status: 'infeasible', work: null, reasons: (reasons.length ? reasons : [{ code: 'SEM_SOLUCAO', message: 'Não foi encontrada uma escala que cumpra todas as regras obrigatórias.', suggestion: 'Reduza a cobertura mínima, flexibilize restrições ou aumente a equipe.' }])
        .concat(v.alerts.filter((a) => a.severity === 'error').slice(0, 10).map((a) => ({ code: a.code, message: a.message, suggestion: '' }))) };
    }
    return { status: best.hard === 0 ? 'ok' : 'partial', reasons, work: best.work, cost: best.cost };
  }

  const engine = { makeContext, generate, validate, analyze, diagnose, hoursByDay, hoursWeek, isHalf, allowed };
  GE.engine = engine;
  if (typeof module !== 'undefined') module.exports = engine;
})(typeof window !== 'undefined' ? window : globalThis);
