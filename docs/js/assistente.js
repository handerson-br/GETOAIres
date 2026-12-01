/* Assistente: dicas e cálculo de jornada e equipe ideal.
   Tudo é calculado pelo próprio sistema (regras + o motor de escalas), sem IA externa. */
(function () {
  const GE = window.GE, U = GE.util, ui = GE.ui, S = GE.store, M = GE.model, E = GE.engine, R = GE.rules;
  const esc = U.esc, ic = ui.icon;
  const nextStart = () => GE.nextMonday();
  const limitAt = (d) => R.weeklyLimit(d, S.data.labor);
  /** Limite mais rígido dentro das 4 semanas da próxima escala (a regra pode mudar no meio do período). */
  const horizonLimit = () => Math.min(limitAt(nextStart()), limitAt(U.addDays(nextStart(), 27)));

  /* ---------- equipe ideal ---------- */
  function demandOf(c, rid, level) {
    const out = [];
    for (let d = 0; d < 7; d++) if (c.openWeekdays.includes(d)) out.push(((c.coverage[rid] || {})[d] || [0, 0])[level]);
    return out;
  }
  /** Quantas pessoas cada função precisa, validando com o próprio motor (4 semanas). level: 0 = mínimo, 1 = desejado. */
  function idealTeam(c, level) {
    const start = nextStart(), H = limitAt(start), per = 5;
    return c.roles.map((r) => {
      const dm = demandOf(c, r.id, level), peak = Math.max(0, ...dm), sum = dm.reduce((a, b) => a + b, 0);
      const current = c.employees.filter((e) => e.mainRole === r.id).length;
      if (!peak) return { role: r, needed: 0, current, add: 0, peak: 0, lb: 0, exact: true };
      const lb = Math.max(peak, Math.ceil(sum / per));
      let needed = null;
      for (let n = lb; n <= lb + 8 && needed === null; n++) {
        const cov = {}; cov[r.id] = {}; for (let d = 0; d < 7; d++) { const v = c.openWeekdays.includes(d) ? ((c.coverage[r.id] || {})[d] || [0, 0])[level] : 0; cov[r.id][d] = [v, v]; }
        const tmp = { openWeekdays: c.openWeekdays, openTime: c.openTime, closeTime: c.closeTime, holidays: c.holidays, dayConfig: c.dayConfig,
          roles: [r], coverage: cov, employees: Array.from({ length: n }, (_, i) => ({ id: -(i + 1), name: `T${String(i + 1).padStart(2, '0')}`, mainRole: r.id, extraRoles: [], weeklyHours: H, model: '5x2', cannotWorkWeekdays: [], offDates: [] })) };
        const res = E.generate(M.buildContext(tmp, start, 4), { seed: 1 });
        if (res.status === 'ok') needed = n;
      }
      return { role: r, needed: needed === null ? lb : needed, current, add: Math.max(0, (needed === null ? lb : needed) - current), peak, lb, exact: needed !== null };
    });
  }
  GE.advisor = { idealTeam };

  GE.acts['team-ideal'] = (el) => {
    const c = S.company(el.dataset.cid);
    if (!c.roles.length) { ui.toast('Cadastre as funções e a cobertura antes.'); return GE.go(`#/empresa/${c.id}/cobertura`); }
    let level = 0, plan = [];
    const m = ui.modal({ title: 'Equipe ideal para esta cobertura', wide: true, body: '<div id="ti"></div>', foot: [{ label: 'Fechar' }, { label: 'Adicionar à equipe', kind: 'primary', icon: 'plus', onClick: () => {
      let n = 0; plan.forEach((p) => { for (let i = 0; i < p.add; i++) { n += 1; M.addEmployee(c, { name: `${p.role.name} ${p.current + i + 1}`, mainRole: p.role.id, weeklyHours: horizonLimit() }); } });
      if (!n) return false; S.save(); GE.rerender(); ui.toast(`${n} funcionário(s) adicionado(s). Renomeie e gere a escala.`, { ms: 5000 });
    } }] });
    const draw = async () => {
      plan = await ui.busy(() => idealTeam(c, level));
      const tot = plan.reduce((a, p) => a + p.add, 0), btn = m.q('.modal-foot .btn.primary'); btn.disabled = !tot; btn.lastChild.textContent = tot ? `Adicionar ${tot} funcionário(s)` : 'Nada a adicionar';
      m.q('#ti').innerHTML = `<p class="muted" style="margin-bottom:12px">Calculamos o menor número de pessoas por função que permite montar 4 semanas sem violar a cobertura, o descanso e o limite de ${U.fmtH(horizonLimit())} semanais.</p>
        <div class="field" style="margin-bottom:12px"><span class="label">Cobrir</span><div class="pills"><label class="pill"><input type="radio" name="ti-l" value="0" ${level === 0 ? 'checked' : ''}><span>Só o mínimo</span></label><label class="pill"><input type="radio" name="ti-l" value="1" ${level === 1 ? 'checked' : ''}><span>O desejado</span></label></div></div>
        <div class="card table-wrap"><table class="t"><thead><tr><th>Função</th><th>Pico por dia</th><th>Equipe ideal</th><th>Hoje</th><th>Situação</th></tr></thead><tbody>
        ${plan.map((p) => `<tr><td><b>${esc(p.role.name)}</b></td><td>${p.peak}</td><td><b>${p.needed}</b></td><td>${p.current}</td><td>${!p.needed ? '<span class="faint">Sem demanda</span>' : p.add ? `<span class="chip bad">Faltam ${p.add}</span>` : p.current > p.needed ? `<span class="chip ok">Sobram ${p.current - p.needed}</span>` : '<span class="chip ok">Completa</span>'}</td></tr>`).join('')}</tbody></table></div>
        <p class="hint" style="margin-top:10px">Considera cada função isolada, sem contar quem atua em duas funções; se você tem pessoas com funções extras, a necessidade real pode ser menor. Os novos funcionários entram com o nome da função e podem ser renomeados.</p>`;
      m.qa('[name=ti-l]').forEach((x) => (x.onchange = () => { level = +x.value; draw(); }));
    };
    draw();
  };

  /* ---------- dicas ---------- */
  function tips(c) {
    const out = [], add = (level, title, text, action) => out.push({ level, title, text, action });
    const cid = c.id, H = horizonLimit();
    if (!c.roles.length) { add('bad', 'Cadastre as funções', 'Sem funções, o sistema não sabe o que precisa ser coberto. Crie, por exemplo, Caixa e Estoque.', { label: 'Cadastrar funções', href: `#/empresa/${cid}/cobertura` }); return out; }
    const noDemand = c.roles.filter((r) => !demandOf(c, r.id, 0).some((v) => v > 0));
    if (noDemand.length) add('warn', 'Cobertura mínima zerada', `${noDemand.map((r) => r.name).join(', ')} está sem pessoas mínimas em todos os dias. Sem mínimo, o sistema não protege essa função de ficar descoberta.`, { label: 'Ajustar cobertura', href: `#/empresa/${cid}/cobertura` });
    if (!c.employees.length) { add('bad', 'Cadastre a equipe', 'Ainda não há funcionários. Você pode pedir ao sistema a equipe ideal para a cobertura definida.', { label: 'Sugerir equipe ideal', act: 'team-ideal', cid }); return out; }
    const short = c.roles.map((r) => { const dm = demandOf(c, r.id, 0), peak = Math.max(0, ...dm), lb = Math.max(peak, Math.ceil(dm.reduce((a, b) => a + b, 0) / 5)); const cur = c.employees.filter((e) => e.mainRole === r.id).length; return { r, lb, cur }; }).filter((x) => x.lb > x.cur);
    if (short.length) add('bad', 'A equipe não cobre o mínimo', short.map((x) => `${x.r.name}: precisa de pelo menos ${x.lb}, tem ${x.cur}`).join('; ') + '. Contratar ou emprestar pessoas de outra função resolve.', { label: 'Sugerir equipe ideal', act: 'team-ideal', cid });
    const over = c.employees.filter((e) => e.weeklyHours > H + 0.001);
    if (over.length) add('warn', 'Carga acima do limite semanal', `${over.length} funcionário(s) têm mais de ${U.fmtH(H)} por semana, o limite que vale para o início da próxima escala.`, { label: `Ajustar todos para ${U.fmtH(H)}`, act: 'adv-fix-hours', cid });
    const daily = H / 5;
    if (daily > S.data.labor.maxDailyHours + 0.001) add('info', `Jornada de ${U.fmtH(H)} em 5 dias passa de 8h por dia`, `Dá ${U.fmtH(Math.round(daily * 100) / 100)} por dia. Isso só vale com acordo ou convenção coletiva de compensação. Uma alternativa é usar sábado de meio expediente e reduzir as horas dos outros dias.`, { label: 'Ver funcionamento', href: `#/empresa/${cid}/funcionamento` });
    if (c.openWeekdays.length === 7 && c.employees.length < 6) add('info', 'Funcionando todos os dias', 'Com 7 dias abertos, cada pessoa folga 2 dias por semana e a equipe precisa ser maior para manter a cobertura nos fins de semana.', null);
    const last = c.schedules[0];
    if (!last) add('info', 'Gere a primeira escala', 'Tudo está pronto para montar a escala de 4 semanas.', { label: 'Gerar escala', act: 'sched-new', cid });
    else if (M.isStale(c, last)) add('warn', 'A escala está desatualizada', 'A equipe mudou depois que ela foi gerada.', { label: 'Abrir e recalcular', href: `#/escala/${cid}/${last.id}` });
    else { const k = M.summarize(c, last).a.kpi; if (k.errors) add('bad', `A última escala tem ${k.errors} problema(s)`, 'Abra a escala e veja a lista de conformidade. Dias de cobertura abaixo do mínimo costumam pedir mais gente.', { label: 'Abrir escala', href: `#/escala/${cid}/${last.id}` }); }
    if (!out.length) add('ok', 'Tudo em ordem', 'Funções, equipe e escala estão consistentes. Lembre de conferir convenções coletivas do seu setor.', null);
    return out;
  }
  GE.acts['adv-fix-hours'] = (el) => { const c = S.company(el.dataset.cid), H = horizonLimit(); c.employees.forEach((e) => { if (e.weeklyHours > H) e.weeklyHours = H; }); S.save(); GE.rerender(); ui.toast(`Cargas ajustadas para ${U.fmtH(H)}. Recalcule as escalas existentes.`); };

  /* ---------- calculadora de jornada ---------- */
  function jornada(weekly, days, halfSat) {
    const rows = [], satH = halfSat ? Math.min(4, weekly / days) : null;
    const full = halfSat ? (weekly - satH) / (days - 1) : weekly / days;
    const L = S.data.labor;
    const pause = (h) => (h > 6 ? 'intervalo de 1h (mínimo de 1h e máximo de 2h)' : h > 4 ? 'intervalo de 15 minutos' : 'sem intervalo obrigatório');
    rows.push(`Dias de trabalho por semana: <b>${days}</b> (${7 - days} de descanso)`);
    rows.push(`Jornada diária: <b>${U.fmtH(Math.round(full * 100) / 100)}</b>${halfSat ? ` de segunda a sexta e <b>${U.fmtH(satH)}</b> no sábado` : ''}`);
    rows.push(`Para ${U.fmtH(Math.round(full * 100) / 100)}: ${pause(full)}`);
    const tip = [];
    if (full > L.maxDailyHoursWithAgreement) tip.push({ l: 'bad', t: `Passa do teto de ${U.fmtH(L.maxDailyHoursWithAgreement)} por dia, mesmo com acordo. Use mais dias de trabalho ou reduza as horas.` });
    else if (full > L.maxDailyHours + 0.001) tip.push({ l: 'warn', t: `Passa de ${U.fmtH(L.maxDailyHours)} por dia: só vale com acordo ou convenção coletiva de compensação.` });
    else tip.push({ l: 'ok', t: `Dentro do limite diário de ${U.fmtH(L.maxDailyHours)}.` });
    const lim = horizonLimit();
    if (weekly > lim + 0.001) tip.push({ l: 'bad', t: `${U.fmtH(weekly)} por semana passa do limite de ${U.fmtH(lim)} que vale para a próxima escala.` });
    const l27 = R.weeklyLimit('2027-12-16', L);
    if (weekly > l27 + 0.001) tip.push({ l: 'info', t: `A partir de 16/12/2027 o limite cai para ${U.fmtH(l27)} por semana.` });
    return { rows, tip };
  }

  GE.pages.assistente = (args) => {
    const cs = S.data.companies, sel = cs.find((c) => String(c.id) === String(args[0])) || cs[0];
    const lim = horizonLimit();
    const company = !cs.length ? `<div class="card empty"><div class="ico">${ic('sparkle')}</div><h2>Crie uma empresa para receber dicas</h2><p>O assistente analisa funções, equipe, cobertura e escalas e diz o que ajustar.</p><button class="btn primary" data-act="wizard">${ic('plus')}Criar empresa</button></div>`
      : `<div class="card"><div class="card-head"><div><h2>Dicas para a sua empresa</h2><p class="small muted">Análise automática do cadastro e da última escala.</p></div>
        ${cs.length > 1 ? `<select class="select" style="width:auto" data-change="adv-company" aria-label="Empresa">${cs.map((c) => `<option value="${c.id}" ${c.id === sel.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : `<b>${esc(sel.name)}</b>`}</div>
        ${tips(sel).map((t) => `<div class="adv-tip ${t.level}"><span class="ai">${ic(t.level === 'ok' ? 'check' : t.level === 'info' ? 'info' : 'alert', 'sm')}</span><div class="body"><b>${esc(t.title)}</b><p>${esc(t.text)}</p>
          ${t.action ? `<div class="row">${t.action.href ? `<a class="btn sm" href="${t.action.href}">${esc(t.action.label)}</a>` : `<button class="btn sm" data-act="${t.action.act}" data-cid="${t.action.cid}">${esc(t.action.label)}</button>`}</div>` : ''}</div></div>`).join('')}</div>`;
    return GE.head({ title: 'Assistente', sub: 'Dicas e cálculos para montar a jornada e a equipe. Tudo é calculado pelo próprio sistema, sem enviar dados para fora.' }) +
      `<div class="stack">${company}
      <div class="card card-pad" id="jr"><h2 style="margin-bottom:4px">Calculadora de jornada</h2><p class="muted small" style="margin-bottom:14px">Informe a carga semanal e os dias de trabalho para ver a jornada diária e se ela cabe nas regras.</p>
        <div class="form-grid"><div class="field"><label for="j-h">Horas por semana</label><input class="input" id="j-h" type="number" step="0.5" min="1" value="${lim}" data-input="adv-calc"></div>
        <div class="field"><label for="j-d">Dias de trabalho por semana</label><select class="select" id="j-d" data-input="adv-calc"><option value="5">5 (5x2)</option><option value="6">6 (6x1)</option><option value="4">4 (4x3)</option></select></div>
        <label class="check full"><input type="checkbox" id="j-s" data-input="adv-calc">Sábado é meio expediente (4h)</label></div>
        <div id="j-out" style="margin-top:14px"></div></div>
      <div class="card card-pad"><div class="row" style="justify-content:space-between"><div><h2>Equipe ideal</h2><p class="muted small">Descubra quantas pessoas cada função precisa para a cobertura definida.</p></div>
        ${cs.length ? `<button class="btn primary" data-act="team-ideal" data-cid="${sel.id}">${ic('users')}Calcular equipe ideal</button>` : ''}</div></div></div>`;
  };
  GE.pages.assistente.after = () => calc();
  GE.acts['adv-company'] = (el) => GE.go(`#/assistente/${el.value}`);
  function calc() {
    const out = document.getElementById('j-out'); if (!out) return;
    const w = Number(document.getElementById('j-h').value) || 0, d = +document.getElementById('j-d').value, hs = document.getElementById('j-s').checked && d >= 6;
    if (!w) { out.innerHTML = ''; return; }
    const r = jornada(w, d, hs);
    out.innerHTML = `<div class="stack" style="gap:6px">${r.rows.map((x) => `<div>${x}</div>`).join('')}</div><div class="card" style="margin-top:12px">${r.tip.map((t) => `<div class="adv-tip ${t.l}"><span class="ai">${ic(t.l === 'ok' ? 'check' : t.l === 'info' ? 'info' : 'alert', 'sm')}</span><div class="body"><p style="margin:0;color:var(--ink)">${esc(t.t)}</p></div></div>`).join('')}</div>
      <p class="hint" style="margin-top:8px">${esc(S.data.labor.disclaimer)}</p>`;
  }
  document.addEventListener('input', (e) => { if (e.target.closest('[data-input="adv-calc"]')) calc(); });
  document.addEventListener('change', (e) => { if (e.target.closest('[data-input="adv-calc"]')) calc(); });

})();
