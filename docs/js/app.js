/* Aplicativo: estrutura, roteador, painel, empresas, assistente, regras e dados. */
(function () {
  const GE = window.GE, U = GE.util, ui = GE.ui, S = GE.store, M = GE.model, E = GE.engine, R = GE.rules;
  const esc = U.esc, ic = ui.icon;
  const pages = (GE.pages = {});
  const acts = (GE.acts = {});
  const $ = (s, r) => (r || document).querySelector(s);

  /* ---------- utilidades compartilhadas ---------- */
  GE.head = ({ crumbs, title, sub, actions }) => `<div class="page-head"><div>
    ${crumbs ? `<nav class="crumbs" aria-label="Trilha">${crumbs.map(([l, h], i) => (h ? `<a href="${h}">${esc(l)}</a>` : `<span>${esc(l)}</span>`) + (i < crumbs.length - 1 ? '<span aria-hidden="true">/</span>' : '')).join('')}</nav>` : ''}
    <h1>${esc(title)}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div><div class="head-actions">${actions || ''}</div></div>`;
  GE.nextMonday = () => U.addDays(U.mondayOf(U.todayISO()), 7);
  GE.fmtPeriod = (start, weeks) => `${U.fmtDM(start)} a ${U.fmtBR(U.addDays(start, weeks * 7 - 1))}`;
  GE.go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
  GE.rerender = () => render();
  const statusChip = (s) => (s === 'ok' ? '<span class="chip ok">Dentro das regras</span>' : '<span class="chip warn">Com déficit de cobertura</span>');
  GE.statusChip = statusChip;

  function companyInfo(c) {
    const last = c.schedules[0];
    let k = null;
    if (last && !M.isStale(c, last)) { try { k = M.summarize(c, last).a.kpi; } catch (e) { k = null; } }
    return { last, k, hasRoles: c.roles.length > 0, hasTeam: c.employees.length > 0 };
  }
  GE.companyInfo = companyInfo;

  /* ---------- estrutura (barra lateral) ---------- */
  const collapsed = () => { try { return localStorage.getItem('getoaires:ui:collapsed') === '1'; } catch (e) { return false; } };
  acts.collapse = () => {
    const app = $('.app'), on = app.classList.toggle('collapsed');
    try { localStorage.setItem('getoaires:ui:collapsed', on ? '1' : '0'); } catch (e) { /* ignora */ }
    const b = $('[data-act=collapse]'); b.title = on ? 'Expandir menu' : 'Recolher menu'; b.setAttribute('aria-label', b.title);
  };
  function shell() {
    document.getElementById('root').innerHTML = `<div class="app ${collapsed() ? 'collapsed' : ''}">
      <aside class="sidebar" id="sidebar" aria-label="Menu principal">
        <div class="brand"><span class="brand-mark">${ic('calcheck')}</span><span class="brand-name">GETOAIres</span></div>
        <nav class="nav" id="nav">
          <a href="#/painel" data-nav="painel" title="Painel">${ic('home')}<span>Painel</span></a>
          <a href="#/empresas" data-nav="empresas" title="Empresas">${ic('building')}<span>Empresas</span></a>
          <a href="#/assistente" data-nav="assistente" title="Assistente">${ic('sparkle')}<span>Assistente</span></a>
          <a href="#/regras" data-nav="regras" title="Regras trabalhistas">${ic('shield')}<span>Regras trabalhistas</span></a>
          <a href="#/dados" data-nav="dados" title="Dados e backup">${ic('database')}<span>Dados e backup</span></a>
        </nav>
        <div class="sidebar-foot"><button class="nav-btn" data-act="collapse" aria-label="Recolher menu" title="Recolher menu">${ic('panel')}<span>Recolher menu</span></button><div id="ws" style="display:contents"></div></div>
      </aside>
      <div class="main">
        <header class="topbar"><button class="btn ghost icon-only" data-act="menu" aria-label="Abrir menu">${ic('menu')}</button><b>GETOAIres</b></header>
        <main class="page" id="view" tabindex="-1"></main>
      </div></div><div id="scrim-host"></div>`;
    renderWs();
  }
  function renderWs() {
    const cur = S.current(), list = S.workspaces();
    $('#ws').innerHTML = `<div class="menu-wrap" style="width:100%">
      <button class="ws-switch" data-menu aria-haspopup="true" aria-expanded="false"><span class="ws-avatar">${esc(cur.name.slice(0, 1).toUpperCase())}</span>
        <span class="ws-meta" style="min-width:0;flex:1"><div class="ws-name">${esc(cur.name)}</div><div class="ws-sub">Espaço de trabalho</div></span>${ic('chevron', 'sm')}</button>
      <div class="menu up left" style="width:100%">${list.map((w) => `<button class="item" data-act="ws-switch" data-id="${w.id}" ${w.id === cur.id ? 'aria-current="true"' : ''} data-close-menu>${esc(w.name)}</button>`).join('')}
        <div class="sep"></div><button class="item" data-act="ws-new" data-close-menu>${ic('plus', 'sm')}Novo espaço de trabalho</button></div></div>
      <p class="hint" style="padding:0 4px">Os dados ficam neste navegador. Faça backup em <a href="#/dados">Dados e backup</a>.</p>`;
  }
  acts['ws-switch'] = (el) => { S.switchTo(el.dataset.id); renderWs(); GE.go('#/painel'); render(); };
  acts['ws-new'] = () => {
    const m = ui.modal({ title: 'Novo espaço de trabalho', body: `<p class="muted" style="margin-bottom:12px">Cada espaço tem suas próprias empresas, equipes e escalas, separados dos demais.</p>
      <div class="field"><label for="wsn">Nome</label><input class="input" id="wsn" placeholder="Ex.: Escritório Silva Contabilidade"></div>`,
      foot: [{ label: 'Cancelar' }, { label: 'Criar espaço', kind: 'primary', onClick: (mm) => { const n = mm.q('#wsn').value.trim(); if (!n) { mm.q('#wsn').focus(); return false; } S.createWorkspace(n); renderWs(); GE.go('#/painel'); render(); } }] });
    m.q('#wsn').addEventListener('keydown', (e) => { if (e.key === 'Enter') m.el.querySelector('.btn.primary').click(); });
  };
  acts.menu = () => {
    const sb = $('#sidebar'); const open = sb.classList.toggle('open');
    const host = $('#scrim-host'); host.innerHTML = open ? '<div class="scrim" data-act="menu"></div>' : '';
  };

  /* ---------- roteador ---------- */
  let lastHash = null;
  function render() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const name = parts[0] || 'painel';
    const page = pages[name] || pages.painel;
    const navKey = { painel: 'painel', empresas: 'empresas', empresa: 'empresas', escala: 'empresas', regras: 'regras', dados: 'dados', assistente: 'assistente' }[name] || 'painel';
    document.querySelectorAll('[data-nav]').forEach((a) => { if (a.dataset.nav === navKey) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('#view').innerHTML = page(parts.slice(1));
    if (page.after) page.after(parts.slice(1));
    if (lastHash !== location.hash) { window.scrollTo(0, 0); $('#view').focus({ preventScroll: true }); }
    lastHash = location.hash;
    $('#sidebar').classList.remove('open'); $('#scrim-host').innerHTML = '';
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (el && acts[el.dataset.act]) { if (el.tagName === 'A' || el.tagName === 'BUTTON') e.preventDefault(); acts[el.dataset.act](el, e); }
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-change]');
    if (el && acts[el.dataset.change]) acts[el.dataset.change](el, e);
  });

  /* ---------- painel ---------- */
  pages.painel = () => {
    const cs = S.data.companies, ws = S.current();
    if (!cs.length) {
      return GE.head({ title: 'Painel', sub: `Espaço de trabalho: ${esc(ws.name)}` }) + `<div class="card empty">
        <div class="ico">${ic('calcheck')}</div><h2>Monte a primeira escala em poucos minutos</h2>
        <p>Cadastre a empresa e a equipe. O sistema distribui as folgas sem deixar nenhuma função descoberta e avisa quando falta gente.</p>
        <div class="row" style="justify-content:center"><button class="btn primary" data-act="wizard">${ic('plus')}Criar empresa</button><button class="btn" data-act="demo">${ic('sparkle')}Ver um exemplo pronto</button></div></div>`;
    }
    const infos = cs.map((c) => [c, companyInfo(c)]);
    const emps = cs.reduce((n, c) => n + c.employees.length, 0), scheds = cs.reduce((n, c) => n + c.schedules.length, 0);
    const errs = infos.reduce((n, [, i]) => n + (i.k ? i.k.errors : 0), 0);
    return GE.head({ title: 'Painel', sub: `Espaço de trabalho: ${esc(ws.name)}`, actions: `<button class="btn primary" data-act="wizard">${ic('plus')}Nova empresa</button>` }) +
      `<div class="stack"><div class="kpis"><div class="kpi"><small>Empresas</small><b>${cs.length}</b></div><div class="kpi"><small>Funcionários</small><b>${emps}</b></div>
        <div class="kpi"><small>Escalas geradas</small><b>${scheds}</b></div><div class="kpi"><small>Problemas nas últimas escalas</small><b class="${errs ? 'bad' : 'ok'}">${errs}</b></div></div>
      <div><h2 style="margin-bottom:10px">Suas empresas</h2><div class="grid-cards">${infos.map(([c, i]) => companyCard(c, i)).join('')}</div></div></div>`;
  };
  function companyCard(c, i) {
    const steps = [['Funções e cobertura', i.hasRoles], ['Equipe', i.hasTeam], ['Escala gerada', !!i.last]];
    const done = steps.filter((s) => s[1]).length;
    const next = !i.hasRoles ? ['Cadastrar funções', `#/empresa/${c.id}/cobertura`] : !i.hasTeam ? ['Cadastrar equipe', `#/empresa/${c.id}/equipe`] : !i.last ? ['Gerar escala', `#/empresa/${c.id}/escalas`] : ['Abrir escala', `#/escala/${c.id}/${i.last.id}`];
    return `<article class="card card-pad stack" style="gap:12px">
      <div class="row" style="justify-content:space-between;align-items:flex-start"><div><h3><a href="#/empresa/${c.id}/escalas" style="color:inherit">${esc(c.name)}</a></h3>
        <p class="small muted">${c.employees.length} funcionário(s) · ${c.roles.length} função(ões)</p></div>${i.last && i.k ? (i.k.errors ? `<span class="chip bad">${i.k.errors} problema(s)</span>` : '<span class="chip ok">Sem problemas</span>') : ''}</div>
      <div><div class="progress" role="img" aria-label="${done} de 3 passos concluídos"><i style="width:${(done / 3) * 100}%"></i></div>
        <div class="small muted" style="margin-top:6px">${steps.map((s) => `${s[1] ? '✓' : '○'} ${s[0]}`).join(' &nbsp; ')}</div></div>
      ${i.last ? `<p class="small muted">Última escala: ${GE.fmtPeriod(i.last.start, i.last.weeks)}${i.k ? ` · cobertura ${i.k.coverage}%` : ''}</p>` : ''}
      <div class="row"><a class="btn primary sm" href="${next[1]}">${esc(next[0])}</a><a class="btn sm" href="#/empresa/${c.id}/escalas">Abrir empresa</a></div></article>`;
  }
  acts.demo = () => { const c = M.demo(); S.data.companies.push(c); S.save(); ui.toast('Exemplo criado. Gere a escala para ver o resultado.'); GE.go(`#/empresa/${c.id}/escalas`); };

  /* ---------- empresas ---------- */
  pages.empresas = () => {
    const cs = S.data.companies;
    return GE.head({ title: 'Empresas', sub: 'Cada empresa tem sua equipe, cobertura e escalas.', actions: `<button class="btn primary" data-act="wizard">${ic('plus')}Nova empresa</button>` }) +
      (cs.length ? `<div class="card table-wrap"><table class="t"><thead><tr><th>Empresa</th><th>Funcionários</th><th>Funções</th><th>Última escala</th><th></th></tr></thead><tbody>
        ${cs.map((c) => { const l = c.schedules[0]; return `<tr><td><a href="#/empresa/${c.id}/escalas"><b>${esc(c.name)}</b></a></td><td>${c.employees.length}</td><td>${c.roles.length}</td>
          <td>${l ? GE.fmtPeriod(l.start, l.weeks) : '<span class="faint">Nenhuma</span>'}</td>
          <td class="actions"><a class="btn sm" href="#/empresa/${c.id}/escalas">Abrir</a> <button class="btn sm ghost icon-only" data-act="company-rename" data-id="${c.id}" aria-label="Renomear ${esc(c.name)}">${ic('edit', 'sm')}</button>
          <button class="btn sm ghost icon-only" data-act="company-delete" data-id="${c.id}" aria-label="Excluir ${esc(c.name)}">${ic('trash', 'sm')}</button></td></tr>`; }).join('')}</tbody></table></div>`
        : `<div class="card empty"><div class="ico">${ic('building')}</div><h2>Nenhuma empresa ainda</h2><p>Crie a primeira empresa para cadastrar a equipe e gerar escalas.</p><button class="btn primary" data-act="wizard">${ic('plus')}Criar empresa</button></div>`);
  };
  acts['company-rename'] = (el) => {
    const c = S.company(el.dataset.id);
    const m = ui.modal({ title: 'Renomear empresa', body: `<div class="field"><label for="cn">Nome da empresa</label><input class="input" id="cn" value="${esc(c.name)}"></div>`,
      foot: [{ label: 'Cancelar' }, { label: 'Salvar', kind: 'primary', onClick: (mm) => { const n = mm.q('#cn').value.trim(); if (!n) return false; c.name = n; S.save(); render(); ui.toast('Empresa renomeada.'); } }] });
    m.q('#cn').select();
  };
  acts['company-delete'] = async (el) => {
    const c = S.company(el.dataset.id);
    if (await ui.confirm({ title: 'Excluir empresa', message: `Excluir <b>${esc(c.name)}</b> com toda a equipe e as escalas? Esta ação não pode ser desfeita.`, confirm: 'Excluir empresa', danger: true })) {
      S.data.companies = S.data.companies.filter((x) => x.id !== c.id); S.save(); GE.go('#/empresas'); render(); ui.toast('Empresa excluída.');
    }
  };

  /* ---------- assistente "Nova empresa" ---------- */
  acts.wizard = () => {
    const W = { step: 0, name: '', rule: 'transicao', activity: 'Comércio', days: [0, 1, 2, 3, 4, 5], open: '08:00', close: '20:00', half: {}, breakMin: 60, mode: 'cobrir', min: 2, count: 6, names: '' };
    const need = () => Math.max(1, Math.ceil(W.min * W.days.length / 5));
    const bars = () => [0, 1, 2].map((i) => `<i class="${i <= W.step ? 'on' : ''}"></i>`).join('');
    const body = () => {
      if (W.step === 0) return `<div class="stack">
        <div class="field"><label for="w-name">Nome da empresa</label><input class="input" id="w-name" value="${esc(W.name)}" placeholder="Ex.: Mercado Bom Preço"></div>
        <div class="field"><span class="label">Qual regra de jornada deseja usar?</span>
          <label class="choice"><input type="radio" name="rule" value="transicao" ${W.rule === 'transicao' ? 'checked' : ''}><span><b>Transição</b><br><span class="small muted">De 16/12/2026 a 15/12/2027</span></span><span class="big">42h</span></label>
          <label class="choice"><input type="radio" name="rule" value="definitiva" ${W.rule === 'definitiva' ? 'checked' : ''}><span><b>Definitiva</b><br><span class="small muted">A partir de 16/12/2027</span></span><span class="big">40h</span></label></div>
        <div class="field"><label for="w-act">Qual é a atividade?</label><select class="select" id="w-act">${['Comércio', 'Serviços', 'Alimentação', 'Indústria'].map((a) => `<option ${W.activity === a ? 'selected' : ''}>${a}</option>`).join('')}</select></div></div>`;
      if (W.step === 1) return `<div class="stack"><div class="field"><span class="label">Dias de funcionamento</span><div class="pills">${U.WD.map((w, i) => `<label class="pill"><input type="checkbox" data-d="${i}" ${W.days.includes(i) ? 'checked' : ''}><span>${w}</span></label>`).join('')}</div></div>
        <div class="row"><div class="field"><label for="w-o">A empresa abre às</label><input class="input time" type="time" id="w-o" value="${W.open}"></div><div class="field"><label for="w-c">A empresa fecha às</label><input class="input time" type="time" id="w-c" value="${W.close}"></div></div>
        <div class="field"><label for="w-b">Intervalo de almoço</label><select class="select" id="w-b">${[30, 45, 60, 90, 120].map((m) => `<option value="${m}" ${W.breakMin === m ? 'selected' : ''}>${m < 60 ? m + ' minutos' : m % 60 ? '1h30' : m / 60 + 'h'}</option>`).join('')}</select><span class="hint">“Fecha às” é o fim do expediente da empresa. O almoço é este intervalo, que você pode detalhar depois em Funcionamento.</span></div>
        ${[5, 6].filter((d) => W.days.includes(d)).map((d) => `<div class="choice" style="cursor:default"><label class="check grow"><input type="checkbox" data-half="${d}" ${W.half[d] ? 'checked' : ''}><span><b>${U.WD_LONG[d]} é meio expediente</b><br><span class="small muted">As horas que faltam são compensadas nos outros dias.</span></span></label>
          ${W.half[d] ? `<span class="field"><label class="small" for="h-${d}">Fecha às</label><input class="input time" type="time" id="h-${d}" data-hc="${d}" value="${W.half[d]}"></span>` : ''}</div>`).join('')}</div>`;
      return `<div class="stack"><div class="field"><span class="label">Como montar a escala?</span>
        <label class="choice"><input type="radio" name="mode" value="cobrir" ${W.mode === 'cobrir' ? 'checked' : ''}><span><b>Cobrir todo o horário</b><br><span class="small muted">Se faltar gente, o sistema explica o déficit e sugere contratação.</span></span></label>
        <label class="choice"><input type="radio" name="mode" value="equipe" ${W.mode === 'equipe' ? 'checked' : ''}><span><b>Usar a equipe que tenho</b><br><span class="small muted">Monta a melhor escala possível e sinaliza os dias descobertos.</span></span></label></div>
        <div class="form-grid"><div class="field"><label for="w-min">Mínimo trabalhando juntos por dia</label><input class="input" type="number" min="1" id="w-min" value="${W.min}"></div>
        <div class="field"><label for="w-cnt">Funcionários</label><input class="input" type="number" min="1" id="w-cnt" value="${W.count}"></div></div>
        <div class="notice info" id="w-rec">${ic('info')}<span>Para cobrir ${W.min} pessoa(s) por dia com 2 folgas por semana, são necessárias pelo menos <b>${need()}</b> pessoas.</span></div>
        <div class="field"><label for="w-names">Nomes (um por linha, opcional)</label><textarea class="textarea" id="w-names" placeholder="Ana&#10;Bruno&#10;Carla">${esc(W.names)}</textarea><span class="hint">Quem você não nomear aparece como “Funcionário 1”, “Funcionário 2”… e pode ser editado depois.</span></div></div>`;
    };
    const collect = (m) => {
      if (W.step === 0) { W.name = m.q('#w-name').value; W.rule = (m.q('[name=rule]:checked') || {}).value || W.rule; W.activity = m.q('#w-act').value; }
      if (W.step === 1) { W.days = m.qa('[data-d]').filter((x) => x.checked).map((x) => +x.dataset.d); W.open = m.q('#w-o').value; W.close = m.q('#w-c').value; W.breakMin = +m.q('#w-b').value; m.qa('[data-hc]').forEach((x) => { W.half[x.dataset.hc] = x.value; }); }
      if (W.step === 2) { W.mode = (m.q('[name=mode]:checked') || {}).value; W.min = Math.max(1, +m.q('#w-min').value || 1); W.count = Math.max(1, +m.q('#w-cnt').value || 1); W.names = m.q('#w-names').value; }
    };
    let m;
    const draw = () => {
      m.q('.modal-body').innerHTML = body(); m.q('.stepper').innerHTML = bars();
      m.q('.modal-head h2').textContent = ['Sobre a empresa', 'Quando a empresa funciona?', 'Quantas pessoas na equipe?'][W.step];
      m.q('[data-b="0"]').style.visibility = W.step ? 'visible' : 'hidden';
      m.q('[data-b="1"]').innerHTML = (W.step === 2 ? ic('sparkle') + 'Criar e gerar escala' : 'Continuar');
      const f = m.q('input:not([type=checkbox]):not([type=radio])'); if (f) f.focus();
      m.qa('[data-d]').forEach((x) => (x.onchange = () => { collect(m); draw(); }));
      m.qa('[data-half]').forEach((x) => (x.onchange = () => { if (x.checked) W.half[x.dataset.half] = '12:00'; else delete W.half[x.dataset.half]; collect(m); draw(); }));
      if (W.step === 2) { const up = () => { collect(m); m.q('#w-rec').innerHTML = `${ic('info')}<span>Para cobrir ${W.min} pessoa(s) por dia com 2 folgas por semana, são necessárias pelo menos <b>${need()}</b> pessoas.${W.count < need() ? ' Com a equipe atual o sistema vai apontar o déficit.' : ''}</span>`; }; m.q('#w-min').oninput = up; m.q('#w-cnt').oninput = up; }
    };
    m = ui.modal({ title: 'Sobre a empresa', body: '', stepper: bars(), wide: false,
      foot: [{ label: 'Voltar', keep: true, onClick: () => { collect(m); W.step -= 1; draw(); return false; } },
        { label: 'Continuar', kind: 'primary', onClick: async () => {
          collect(m);
          if (W.step === 0 && !W.name.trim()) { m.q('#w-name').focus(); ui.toast('Informe o nome da empresa.'); return false; }
          if (W.step === 1 && !W.days.length) { ui.toast('Escolha ao menos um dia de funcionamento.'); return false; }
          if (W.step < 2) { W.step += 1; draw(); return false; }
          m.close(); await finishWizard(W);
        } }] });
    draw();
  };

  async function finishWizard(W) {
    const c = M.newCompany(W.name.trim());
    c.openWeekdays = W.days.slice(); c.openTime = W.open; c.closeTime = W.close; c.breakMin = W.breakMin;
    Object.keys(W.half).forEach((d) => { if (W.days.includes(+d)) c.dayConfig[d] = { half: true, hours: +U.hoursBetween(W.open, W.half[d]).toFixed(2), close: W.half[d] }; });
    const sec = M.addSector(c, W.activity === 'Comércio' ? 'Operacional' : W.activity);
    const role = M.addRole(c, 'Equipe', sec.id);
    for (let d = 0; d < 7; d++) c.coverage[role.id][d] = c.openWeekdays.includes(d) ? [W.min, W.min] : [0, 0];
    const hours = W.rule === 'transicao' ? 42 : 40;
    const names = W.names.split('\n').map((n) => n.trim()).filter(Boolean);
    const count = Math.max(W.count, names.length);
    for (let i = 0; i < count; i++) M.addEmployee(c, { name: names[i] || `Funcionário ${i + 1}`, mainRole: role.id, weeklyHours: hours });
    S.data.companies.push(c); S.saveNow();
    await GE.generateFor(c, { start: GE.nextMonday(), weeks: 4, allowDeficit: W.mode === 'equipe', afterFail: true });
  }

  /** Gera uma escala nova; trata a inviabilidade explicando os motivos. */
  GE.generateFor = async (c, o) => {
    const ctx = M.buildContext(c, o.start, o.weeks);
    const res = await ui.busy(() => E.generate(ctx, { seed: o.seed || 1, allowDeficit: !!o.allowDeficit }));
    if (res.status === 'infeasible') { GE.showInfeasible(c, res, o); return null; }
    const s = M.createSchedule(c, ctx.start, o.weeks, res, ctx); S.saveNow();
    ui.toast('Escala gerada.'); GE.go(`#/escala/${c.id}/${s.id}`); return s;
  };
  GE.showInfeasible = (c, res, o) => {
    ui.modal({ title: 'Não foi possível montar uma escala válida', wide: true,
      body: `<p class="muted" style="margin-bottom:12px">Com a equipe e a cobertura atuais, alguma regra obrigatória ficaria descumprida. Veja o que ajustar:</p>
        <div class="card">${res.reasons.slice(0, 12).map((r) => `<div class="alert error" style="cursor:default"><span class="ai">${ic('alert', 'sm')}</span><div class="msg">${esc(r.message)}${r.suggestion ? `<br><b>Sugestão:</b> ${esc(r.suggestion)}` : ''}</div></div>`).join('')}</div>`,
      foot: [{ label: 'Ajustar equipe', onClick: () => GE.go(`#/empresa/${c.id}/equipe`) },
        { label: 'Gerar mesmo assim, sinalizando déficits', kind: 'primary', onClick: () => { GE.generateFor(c, Object.assign({}, o, { allowDeficit: true })); } }] });
    GE.go(`#/empresa/${c.id}/escalas`);
  };

  /* ---------- regras trabalhistas ---------- */
  pages.regras = () => {
    const L = S.data.labor;
    return GE.head({ title: 'Regras trabalhistas', sub: 'Limites de jornada usados na validação das escalas. Edite quando surgir norma ou convenção coletiva nova.' }) +
      `<div class="stack"><div class="notice info">${ic('info')}<span>${esc(L.disclaimer)}</span></div>
      <div class="card"><div class="card-head"><div><h2>Jornada semanal por vigência</h2><p class="small muted">Vale a regra mais recente cuja data de início já passou.</p></div><button class="btn sm" data-act="rule-add">${ic('plus', 'sm')}Adicionar período</button></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Vale a partir de</th><th>Máximo semanal (h)</th><th>Dias de descanso</th><th></th></tr></thead><tbody>
      ${L.periods.map((p, i) => `<tr><td><input class="input time" type="date" value="${p.from}" data-change="rule-edit" data-i="${i}" data-k="from" aria-label="Início da vigência"></td>
        <td><input class="input num" type="number" step="0.5" min="1" value="${p.weeklyMax}" data-change="rule-edit" data-i="${i}" data-k="weeklyMax" aria-label="Máximo semanal"></td>
        <td><input class="input num" type="number" min="1" max="3" value="${p.restDays}" data-change="rule-edit" data-i="${i}" data-k="restDays" aria-label="Dias de descanso"></td>
        <td class="actions">${L.periods.length > 1 ? `<button class="btn sm ghost icon-only" data-act="rule-del" data-i="${i}" aria-label="Remover período">${ic('trash', 'sm')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card card-pad"><h2 style="margin-bottom:12px">Outros limites</h2><div class="form-grid">
        <div class="field"><label>Jornada diária máxima (h)</label><input class="input" type="number" step="0.5" value="${L.maxDailyHours}" data-change="rule-param" data-k="maxDailyHours"></div>
        <div class="field"><label>Jornada diária máxima com acordo coletivo (h)</label><input class="input" type="number" step="0.5" value="${L.maxDailyHoursWithAgreement}" data-change="rule-param" data-k="maxDailyHoursWithAgreement"></div>
        <div class="field"><label>Intervalo mínimo entre jornadas (h)</label><input class="input" type="number" step="0.5" value="${L.minInterjornadaHours}" data-change="rule-param" data-k="minInterjornadaHours"></div>
        <div class="field"><label>Dias seguidos de trabalho (máximo)</label><input class="input" type="number" min="1" max="7" value="${L.maxConsecutiveDays}" data-change="rule-param" data-k="maxConsecutiveDays"></div></div></div>
      <div class="row"><button class="btn" data-act="rule-reset">Restaurar regras padrão (EC 141/2026)</button></div>
      <div class="card card-pad"><h3 style="margin-bottom:6px">De onde vêm os valores padrão</h3><p class="muted">Emenda Constitucional 141/2026: 44h até 15/12/2026; 42h com 2 dias de descanso a partir de 16/12/2026; 40h a partir de 16/12/2027. Não há redução adicional prevista para 2028 a 2030. Se o seu setor tem convenção coletiva diferente, ajuste a tabela acima.</p></div></div>`;
  };
  acts['rule-edit'] = (el) => {
    const p = S.data.labor.periods[+el.dataset.i], k = el.dataset.k;
    p[k] = k === 'from' ? el.value : Number(el.value);
    if (k === 'from' && !el.value) return;
    S.data.labor.periods.sort((a, b) => a.from.localeCompare(b.from)); S.save(); render(); ui.toast('Regra salva.');
  };
  acts['rule-param'] = (el) => { S.data.labor[el.dataset.k] = Number(el.value); S.save(); ui.toast('Regra salva.'); };
  acts['rule-add'] = () => { S.data.labor.periods.push({ from: U.todayISO(), weeklyMax: 40, restDays: 2 }); S.data.labor.periods.sort((a, b) => a.from.localeCompare(b.from)); S.save(); render(); };
  acts['rule-del'] = (el) => { S.data.labor.periods.splice(+el.dataset.i, 1); S.save(); render(); };
  acts['rule-reset'] = async () => { if (await ui.confirm({ title: 'Restaurar regras padrão', message: 'Substituir a tabela atual pelas regras da EC 141/2026?', confirm: 'Restaurar' })) { S.data.labor = JSON.parse(JSON.stringify(R.DEFAULT_LABOR_RULES)); S.save(); render(); ui.toast('Regras restauradas.'); } };

  /* ---------- dados e backup ---------- */
  pages.dados = () => {
    const cur = S.current(), n = S.workspaces().length;
    return GE.head({ title: 'Dados e backup', sub: 'Tudo o que você cadastra fica salvo neste navegador, neste computador.' }) + `<div class="stack">
      <div class="notice">${ic('alert')}<span>Limpar os dados do navegador apaga as escalas. Baixe um backup de vez em quando e guarde o arquivo em local seguro.</span></div>
      <div class="card card-pad"><div class="row" style="justify-content:space-between"><div><h2>Backup</h2><p class="muted">Salva todos os espaços de trabalho em um arquivo. Para restaurar, importe o arquivo em qualquer navegador.</p></div>
        <div class="row"><button class="btn primary" data-act="backup-export">${ic('download')}Baixar backup</button><button class="btn" data-act="backup-import">${ic('upload')}Importar backup</button><input type="file" id="bk-file" accept=".json,application/json" hidden></div></div></div>
      <div class="card card-pad"><h2 style="margin-bottom:4px">Espaço de trabalho atual</h2><p class="muted" style="margin-bottom:12px">Um espaço reúne empresas, equipes e escalas. Use um por escritório ou por cliente grande.</p>
        <div class="row"><b>${esc(cur.name)}</b><button class="btn sm" data-act="ws-rename">${ic('edit', 'sm')}Renomear</button><button class="btn sm" data-act="ws-new">${ic('plus', 'sm')}Novo espaço</button>
        ${n > 1 ? `<button class="btn sm danger" data-act="ws-delete">${ic('trash', 'sm')}Excluir este espaço</button>` : ''}<button class="btn sm danger" data-act="ws-clear">Apagar empresas deste espaço</button></div></div>
      <div class="card card-pad"><h3 style="margin-bottom:6px">Privacidade</h3><p class="muted">Nesta versão, nenhum dado sai do seu navegador: não há servidor nem login. Os espaços de trabalho são separados entre si, mas qualquer pessoa que use este navegador pode abri-los.</p></div></div>`;
  };
  pages.dados.after = () => {
    const f = $('#bk-file');
    if (f) f.onchange = async () => {
      try { const n = S.importAll(await f.files[0].text()); renderWs(); ui.toast(`${n} espaço(s) importado(s).`); render(); } catch (e) { ui.toast(e.message || 'Não foi possível importar o arquivo.'); }
    };
  };
  acts['backup-export'] = () => { U.download(`getoaires-backup-${U.todayISO()}.json`, S.exportAll(), 'application/json'); ui.toast('Backup baixado.'); };
  acts['backup-import'] = () => $('#bk-file').click();
  acts['ws-rename'] = () => {
    const cur = S.current();
    const m = ui.modal({ title: 'Renomear espaço', body: `<div class="field"><label for="wr">Nome</label><input class="input" id="wr" value="${esc(cur.name)}"></div>`,
      foot: [{ label: 'Cancelar' }, { label: 'Salvar', kind: 'primary', onClick: (mm) => { const n = mm.q('#wr').value.trim(); if (!n) return false; S.renameWorkspace(cur.id, n); renderWs(); render(); } }] });
    m.q('#wr').select();
  };
  acts['ws-delete'] = async () => { const cur = S.current(); if (await ui.confirm({ title: 'Excluir espaço de trabalho', message: `Excluir <b>${esc(cur.name)}</b> e tudo o que há nele?`, confirm: 'Excluir espaço', danger: true })) { S.deleteWorkspace(cur.id); renderWs(); GE.go('#/painel'); render(); } };
  acts['ws-clear'] = async () => { if (await ui.confirm({ title: 'Apagar empresas', message: 'Apagar todas as empresas, equipes e escalas deste espaço?', confirm: 'Apagar tudo', danger: true })) { S.resetCurrent(); GE.go('#/painel'); render(); ui.toast('Dados apagados.'); } };

  /* ---------- início ---------- */
  function start() {
    S.init(); S.on((k) => { if (k === 'error') ui.toast('Não foi possível salvar: o armazenamento do navegador está cheio. Baixe um backup.', { ms: 8000 }); });
    ui.initMenus(); shell(); window.addEventListener('hashchange', render); render();
  }
  window.addEventListener('DOMContentLoaded', start);
})();
