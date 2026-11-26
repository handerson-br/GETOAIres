const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const WD = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
let token = localStorage.getItem('tk') || '';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, {
    method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: body ? JSON.stringify(body) : undefined
  });
  if (r.status === 401 && token) { logout(); throw new Error('Sessão expirada'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { alert(j.detail || 'Erro'); throw new Error(j.detail); }
  return j;
}
function logout() { token = ''; localStorage.removeItem('tk'); location.reload(); }
$('#logout').onclick = e => { e.preventDefault(); logout(); };
$('#nav-home').onclick = e => { e.preventDefault(); home(); };
$('#nav-rules').onclick = e => { e.preventDefault(); rulesPage(); };

// ---------- login
function loginPage() {
  $('#top').hidden = true;
  app.innerHTML = `<div class="card" style="max-width:420px;margin:40px auto">
  <h2>GETOAIres</h2><p class="mut">Gestão e otimização de escalas de trabalho</p>
  <div class="row"><input id="em" placeholder="E-mail" style="flex:1"></div>
  <div class="row"><input id="pw" type="password" placeholder="Senha" style="flex:1"></div>
  <div class="row"><button id="in">Entrar</button></div><hr>
  <h3>Novo cadastro (cria seu banco isolado)</h3>
  <div class="row"><input id="tn" placeholder="Nome do escritório/empresa" style="flex:1"></div>
  <div class="row"><select id="kd"><option value="escritorio">Escritório de contabilidade</option><option value="empresa">Empresa</option></select>
  <input id="nm" placeholder="Seu nome"></div>
  <div class="row"><button class="sec" id="reg">Criar conta</button></div></div>`;
  const done = j => { token = j.token; localStorage.setItem('tk', token); $('#tenant').textContent = j.tenant; localStorage.setItem('tn', j.tenant); home(); };
  $('#in').onclick = async () => done(await api('/login', 'POST', { email: $('#em').value, password: $('#pw').value }));
  $('#reg').onclick = async () => done(await api('/register', 'POST', { email: $('#em').value, password: $('#pw').value, name: $('#nm').value, tenant_name: $('#tn').value, kind: $('#kd').value }));
}

// ---------- empresas
async function home() {
  $('#top').hidden = false; $('#tenant').textContent = localStorage.getItem('tn') || '';
  const cs = await api('/companies');
  app.innerHTML = `<div class="card"><h2>Empresas clientes</h2>
  <div class="row"><input id="cn" placeholder="Nome da nova empresa"><button id="ca">Adicionar</button></div>
  <table><tr><th class="l">Empresa</th><th></th></tr>${cs.map(c => `<tr><td class="l">${esc(c.name)}</td><td><button data-o="${c.id}">Abrir</button> <button class="danger" data-d="${c.id}">Excluir</button></td></tr>`).join('') || '<tr><td colspan=2 class="mut">Nenhuma empresa. Cadastre a primeira.</td></tr>'}</table></div>`;
  $('#ca').onclick = async () => { if ($('#cn').value.trim()) { await api('/companies', 'POST', { name: $('#cn').value }); home(); } };
  app.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { tab = 'inicio'; qstep = 0; company(+b.dataset.o, cs.find(c => c.id == b.dataset.o)); });
  app.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => { if (confirm('Excluir empresa e todos os dados?')) { await api('/companies/' + b.dataset.d, 'DELETE'); home(); } });
}

let CO, tab = 'inicio';
async function company(id, c) {
  if (c) CO = c; CO = CO || { id };
  const bar = ['inicio', 'estrutura', 'funcionarios', 'escala'];
  app.innerHTML = `<h2>${esc(CO.name)}</h2><div class="tabs">${bar.map(t => `<button class="${tab === t ? 'on' : ''}" data-t="${t}">${{ inicio: 'Início rápido', estrutura: 'Setores, funções e cobertura', funcionarios: 'Funcionários', escala: 'Escala' }[t]}</button>`).join('')}</div><div id="tabc"></div>`;
  app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; company(id); });
  ({ inicio, estrutura, funcionarios, escala })[tab](id);
}

async function estrutura(id) {
  const [st, comp] = await Promise.all([api(`/companies/${id}/structure`), api('/companies')]);
  CO = comp.find(c => c.id == id);
  const open = JSON.parse(CO.open_weekdays);
  const DC = JSON.parse(CO.day_config || '{}');
  const covOf = (r, d) => st.coverage.find(x => x.role_id == r && x.weekday == d) || { min_staff: 0, desired_staff: 0 };
  $('#tabc').innerHTML = `<div class="grid2"><div class="card"><h3>Funcionamento</h3>
  <div class="row">Abre <input type="time" id="fo" value="${CO.open_time}"> Fecha <input type="time" id="fc" value="${CO.close_time}"></div>
  <table><tr><th class="l">Dia</th><th>Abre</th><th>Meio expediente</th><th>Fecha às</th></tr>${WD.map((w, i) => { const h = (DC[i] || {}); return `<tr><td class="l">${w}</td><td><input type="checkbox" class="od" data-d="${i}" ${open.includes(i) ? 'checked' : ''}></td><td><input type="checkbox" class="hd" data-d="${i}" ${h.half ? 'checked' : ''}></td><td><input type="time" class="hcl" data-d="${i}" value="${h.close || '12:00'}"></td></tr>`; }).join('')}</table>
  <p class="mut">Em meio expediente, o funcionário trabalha só as horas do dia e as demais horas semanais são compensadas nos outros dias.</p>
  <div class="row"><button id="so">Salvar funcionamento</button></div></div>
  <div class="card"><h3>Setores</h3><div class="row"><input id="sn" placeholder="Novo setor"><button id="sa">Adicionar</button></div>
  ${st.sectors.map(s => `<div class="row">${esc(s.name)} <button class="danger" data-sd="${s.id}">x</button></div>`).join('')}</div>
  <div class="card"><h3>Funções</h3><div class="row"><input id="rn" placeholder="Nova função"><select id="rs">${st.sectors.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select><button id="ra">Adicionar</button></div>
  ${st.roles.map(r => `<div class="row">${esc(r.name)} <span class="mut">(${esc((st.sectors.find(s => s.id == r.sector_id) || {}).name || '-')})</span> <button class="danger" data-rd="${r.id}">x</button></div>`).join('')}</div></div>
  <div class="card"><h3>Matriz de cobertura — mínimo / desejado por dia</h3>
  <p class="mut">Mínimo é obrigatório: o motor nunca viola. Desejado é preferência.</p>
  <table><tr><th class="l">Função</th>${WD.map(w => `<th>${w}</th>`).join('')}</tr>
  ${st.roles.map(r => `<tr><td class="l">${esc(r.name)}</td>${WD.map((w, d) => { const c = covOf(r.id, d); return `<td><input type="number" min="0" style="width:44px" data-cv="${r.id}:${d}:min" value="${c.min_staff}"> / <input type="number" min="0" style="width:44px" data-cv="${r.id}:${d}:des" value="${c.desired_staff}"></td>`; }).join('')}</tr>`).join('')}</table>
  <div class="row"><button id="cs">Salvar cobertura</button></div></div>`;
  $('#so').onclick = async () => {
    const o = [...app.querySelectorAll('.od')].filter(x => x.checked).map(x => +x.dataset.d);
    const op = $('#fo').value, cl = $('#fc').value, dc = {};
    app.querySelectorAll('.hd').forEach(x => { if (x.checked && o.includes(+x.dataset.d)) { const c = app.querySelector(`.hcl[data-d="${x.dataset.d}"]`).value; dc[x.dataset.d] = { half: true, hours: +hrsBetween(op, c).toFixed(2), close: c }; } });
    await api('/companies/' + id, 'PUT', { name: CO.name, open_weekdays: o, open_time: op, close_time: cl, holidays: JSON.parse(CO.holidays), day_config: dc }); estrutura(id);
  };
  $('#sa').onclick = async () => { if ($('#sn').value.trim()) { await api(`/companies/${id}/sectors`, 'POST', { name: $('#sn').value }); estrutura(id); } };
  $('#ra').onclick = async () => { if ($('#rn').value.trim()) { await api(`/companies/${id}/roles`, 'POST', { name: $('#rn').value, sector_id: +$('#rs').value || null }); estrutura(id); } };
  app.querySelectorAll('[data-sd]').forEach(b => b.onclick = async () => { await api('/sectors/' + b.dataset.sd, 'DELETE'); estrutura(id); });
  app.querySelectorAll('[data-rd]').forEach(b => b.onclick = async () => { await api('/roles/' + b.dataset.rd, 'DELETE'); estrutura(id); });
  $('#cs').onclick = async () => {
    const cells = {};
    app.querySelectorAll('[data-cv]').forEach(i => { const [r, d, k] = i.dataset.cv.split(':'); const key = r + ':' + d; cells[key] = cells[key] || { role_id: +r, weekday: +d }; cells[key][k === 'min' ? 'min_staff' : 'desired_staff'] = +i.value || 0; });
    await api('/coverage', 'PUT', { cells: Object.values(cells) }); alert('Cobertura salva'); estrutura(id);
  };
}

async function funcionarios(id) {
  const [st, es] = await Promise.all([api(`/companies/${id}/structure`), api(`/companies/${id}/employees`)]);
  const rname = i => (st.roles.find(r => r.id == i) || {}).name || '-';
  $('#tabc').innerHTML = `<div class="card"><h3>Novo funcionário</h3>
  <div class="row"><input id="en" placeholder="Nome"><select id="er">${st.roles.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select>
  <input id="eh" type="number" value="40" step="0.5" style="width:70px" title="Carga semanal contratual"> h/sem
  <select id="em"><option>5x2</option><option>6x1</option><option>4x3</option></select></div>
  <div class="row">Funções adicionais: ${st.roles.map(r => `<label><input type="checkbox" class="ex" value="${r.id}"> ${esc(r.name)}</label>`).join(' ')}</div>
  <div class="row">Não pode trabalhar: ${WD.map((w, i) => `<label><input type="checkbox" class="nw" value="${i}"> ${w}</label>`).join(' ')}</div>
  <div class="row"><button id="ea">Adicionar</button></div></div>
  <div class="card"><table><tr><th class="l">Nome</th><th>Função principal</th><th>Adicionais</th><th>Horas</th><th>Modelo</th><th>Restrições</th><th></th></tr>
  ${es.map(e => `<tr><td class="l">${esc(e.name)}</td><td>${esc(rname(e.main_role_id))}</td><td>${JSON.parse(e.extra_role_ids).map(rname).join(', ') || '-'}</td><td>${e.weekly_hours}</td><td>${e.model}</td><td>${JSON.parse(e.cannot_work_weekdays).map(i => WD[i]).join(', ') || '-'}</td><td><button class="danger" data-x="${e.id}">x</button></td></tr>`).join('')}</table></div>`;
  $('#ea').onclick = async () => {
    if (!$('#en').value.trim() || !$('#er').value) return alert('Informe nome e função (cadastre funções antes).');
    const main = +$('#er').value;
    await api(`/companies/${id}/employees`, 'POST', { name: $('#en').value, main_role_id: main, weekly_hours: +$('#eh').value, model: $('#em').value, extra_role_ids: [...app.querySelectorAll('.ex')].filter(x => x.checked && +x.value != main).map(x => +x.value), cannot_work_weekdays: [...app.querySelectorAll('.nw')].filter(x => x.checked).map(x => +x.value) });
    funcionarios(id);
  };
  app.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => { await api('/employees/' + b.dataset.x, 'DELETE'); funcionarios(id); });
}

let view = 'func';
async function escala(id) {
  const list = await api(`/companies/${id}/schedules`);
  const today = new Date().toISOString().slice(0, 10);
  $('#tabc').innerHTML = `<div class="card noprint"><h3>Gerar escala</h3><div class="row">Início <input type="date" id="gs" value="${today}"> Semanas <input type="number" id="gw" value="4" min="1" max="12" style="width:60px">
  Variação <input type="number" id="gseed" value="1" min="1" style="width:60px"> <label><input type="checkbox" id="gd"> Usar equipe disponível mesmo se insuficiente</label>
  <button id="gg">Gerar</button></div>
  <div class="row">Anteriores: ${list.map(s => `<button class="sec" data-s="${s.id}">#${s.id} ${s.start_date} (${s.weeks}s)</button>`).join(' ') || '<span class="mut">nenhuma</span>'}</div></div><div id="sc"></div>`;
  $('#gg').onclick = async () => {
    $('#sc').innerHTML = '<div class="card">Gerando…</div>';
    const r = await api(`/companies/${id}/schedules/generate`, 'POST', { start_date: $('#gs').value, weeks: +$('#gw').value, seed: +$('#gseed').value, allow_deficit: $('#gd').checked });
    if (r.status === 'infeasible') return showInfeasible(r);
    showSchedule(r);
  };
  app.querySelectorAll('[data-s]').forEach(b => b.onclick = async () => showSchedule(await api('/schedules/' + b.dataset.s)));
  if (list[0]) showSchedule(await api('/schedules/' + list[0].id).catch(() => null));
}

function showInfeasible(r) {
  $('#sc').innerHTML = `<div class="card"><h3 class="err">Não é possível gerar uma escala válida</h3>
  <p>As restrições obrigatórias não podem ser atendidas com a equipe atual:</p>
  ${r.reasons.map(x => `<div class="alert error">${esc(x.message)}${x.suggestion ? `<br><b>Sugestão:</b> ${esc(x.suggestion)}` : ''}</div>`).join('')}
  <p class="mut">Você pode marcar “Usar equipe disponível mesmo se insuficiente” para gerar a melhor escala possível com déficits sinalizados.</p></div>`;
}

let curWeek = 0;
async function doRecalc(s) {
  const keep = $('#rk') ? $('#rk').checked : true, other = $('#rv') && $('#rv').checked;
  const btn = $('#rc'); btn.disabled = true; btn.textContent = 'Recalculando…';
  const r = await api(`/schedules/${s.id}/recalculate`, 'POST', { keep_manual: keep, seed: other ? 2 + Math.floor(Math.random() * 900) : 1 }).catch(() => null);
  if (!r) { btn.disabled = false; btn.textContent = '↻ Recalcular'; return; }
  if (r.status === 'infeasible') {
    btn.disabled = false; btn.textContent = '↻ Recalcular';
    $('#rcmsg').innerHTML = `<div class="card"><b class="err">Não foi possível recalcular — a escala atual foi mantida.</b>${r.reasons.map(x => `<div class="alert error">${esc(x.message)}${x.suggestion ? `<br><b>Sugestão:</b> ${esc(x.suggestion)}` : ''}</div>`).join('')}</div>`;
    return;
  }
  showSchedule(r, true);
  $('#rcmsg').innerHTML = '<div class="alert info">Escala recalculada com os dados atuais.</div>';
}
function showSchedule(s, keepWeek) {
  if (!s) return;
  if (s.status === 'stale') {
    $('#sc').innerHTML = `<div class="card"><h3>Escala #${s.id} desatualizada</h3><p>${esc(s.message)}</p><div id="rcmsg"></div><button id="rc">↻ Recalcular</button></div>`;
    $('#rc').onclick = () => doRecalc(s); return;
  }
  if (!keepWeek) curWeek = 0;
  const nLock = Object.values(s.locked || {}).reduce((n, o) => n + Object.keys(o).length, 0);
  const k = s.kpi, warns = s.alerts.filter(a => a.severity === 'warning').length;
  const kc = (t, v, cls = '') => `<div class="kpi"><small>${t}</small><b class="${cls}">${v}</b></div>`;
  $('#sc').innerHTML = `<div class="kpis">${kc('Pessoas', k.people)}${kc('Cobertura', k.coverage + '%', k.coverage < 100 ? 'err' : 'okc')}${kc('Alertas', k.alerts, k.alerts ? 'err' : 'okc')}${kc('Jornada', k.hours + 'h')}</div>
  <div class="card"><div class="row noprint"><b>Escala #${s.id}</b> <span class="mut">${s.start.split('-').reverse().slice(0, 2).join('/')} · ciclo de ${s.weeks} semanas</span>
  <span style="flex:1"></span><label class="mut"><input type="checkbox" id="rk" checked> manter minhas edições (${nLock})</label> <label class="mut"><input type="checkbox" id="rv"> outra combinação</label> <button id="rc" title="Refaz o cálculo com a equipe, cobertura e regras atuais">↻ Recalcular</button> <a href="#" id="csv">Excel (CSV)</a><button class="sec" onclick="print()">PDF / Imprimir</button></div>
  <div id="rcmsg" class="noprint"></div>
  <div class="tabs noprint">${Array.from({ length: s.weeks }, (_, w) => `<button class="${w === curWeek ? 'on' : ''}" data-w="${w}">Semana ${w + 1} <small>${s.days[w * 7].date.slice(8)}/${s.days[w * 7].date.slice(5, 7)}</small></button>`).join('')}</div>
  <div class="row noprint"><button class="${view === 'func' ? '' : 'sec'}" id="vf">Por pessoa</button><button class="${view === 'dia' ? '' : 'sec'}" id="vd">Por dia</button></div>
  <div class="sched">${view === 'func' ? byEmp(s) : byDay(s)}</div>
  <div class="legend"><b>O que significa cada sigla</b>${Object.entries(s.shift_info).map(([c, i]) => `<div><span class="chip ${c}">${c}</span> <b>${i.label} ${i.time}</b> <small class="mut">${i.desc}</small></div>`).join('')}<div><span class="chip F">–</span> <b>Folga</b> <small class="mut">dia de descanso remunerado</small></div>
  <p class="mut noprint">Toque em um dia para alternar trabalho/folga — a escala é revalidada na hora. <span class="chip" style="outline:2px solid #7c3aed">contorno roxo</span> = edição manual, mantida ao recalcular.</p></div></div>
  <div class="card"><h3>Conformidade</h3>${s.alerts.filter(a => a.severity !== 'info').map(a => `<div class="alert ${a.severity}">${esc(a.message)}</div>`).join('') || '<span class="okc">Escala dentro das regras obrigatórias.</span>'}
  <details><summary class="mut">Preferências não atendidas (${s.alerts.filter(a => a.severity === 'info').length})</summary>${s.alerts.filter(a => a.severity === 'info').map(a => `<div class="alert info">${esc(a.message)}</div>`).join('')}</details></div>`;
  $('#rc').onclick = () => doRecalc(s);
  $('#vf').onclick = () => { view = 'func'; showSchedule(s, true); }; $('#vd').onclick = () => { view = 'dia'; showSchedule(s, true); };
  app.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { curWeek = +b.dataset.w; showSchedule(s, true); });
  $('#csv').onclick = async e => { e.preventDefault(); const r = await fetch(`/api/schedules/${s.id}/export.csv`, { headers: { Authorization: 'Bearer ' + token } }); const u = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = u; a.download = `escala_${s.id}.csv`; a.click(); };
  app.querySelectorAll('[data-e]').forEach(td => td.onclick = async () => showSchedule(await api(`/schedules/${s.id}/toggle`, 'POST', { employee_id: +td.dataset.e, date: td.dataset.d }), true));
}
const wkDays = s => s.days.slice(curWeek * 7, curWeek * 7 + 7);
function byEmp(s) {
  const ds = wkDays(s);
  return `<table><tr><th class="l">Equipe</th>${ds.map(d => `<th class="${d.wd === 'Dom' ? 'sun' : ''}">${d.wd}<br><small>${d.date.slice(8)}/${d.date.slice(5, 7)}</small></th>`).join('')}</tr>
  ${s.employees.map(e => `<tr><td class="l"><b>${esc(e.name)}</b><br><small class="mut">${esc(s.roles[e.main_role])} · ${s.week_hours[e.id][curWeek]}h</small></td>${ds.map(d => {
    const r = s.grid[e.id][d.date], sh = (s.shifts[e.id] || {})[d.date];
    if (!d.open) return '<td class="C">·</td>';
    return `<td class="${r ? sh : 'F'} cell ${(s.locked[e.id] || {})[d.date] !== undefined ? 'lk' : ''}" data-e="${e.id}" data-d="${d.date}" title="${r ? esc(s.roles[r]) + ' · ' + ((s.day_hours[e.id] || {})[d.date] ?? '') + 'h' : 'Folga'}">${r ? sh : 'folga'}</td>`;
  }).join('')}</tr>`).join('')}
  <tr><td class="l mut">Trabalhando</td>${ds.map(d => `<td class="mut">${d.open ? s.coverage[d.date].workers : '–'}</td>`).join('')}</tr></table>`;
}
function byDay(s) {
  return `<table><tr><th class="l">Dia</th>${Object.entries(s.roles).map(([id, n]) => `<th>${esc(n)}</th>`).join('')}<th class="l">Folgas</th></tr>${wkDays(s).filter(d => d.open).map(d => {
    const cv = s.coverage[d.date].roles;
    return `<tr><td class="l">${d.wd} ${d.date.slice(8)}/${d.date.slice(5, 7)}</td>${Object.keys(s.roles).map(id => {
      const c = cv[id]; if (!c) return '<td class="mut">-</td>';
      const names = s.employees.filter(e => s.grid[e.id][d.date] == id).map(e => `${esc(e.name.split(' ')[0])} <small>${(s.shifts[e.id] || {})[d.date] || ''}</small>`).join(', ');
      return `<td class="${c.assigned < c.min ? 'cov-bad' : c.assigned < c.desired ? 'cov-mid' : 'cov-ok'}">${c.assigned}/${c.min}${c.desired > c.min ? `(${c.desired})` : ''}<br><small>${names}</small></td>`;
    }).join('')}<td class="l"><small>${s.employees.filter(e => !s.grid[e.id][d.date]).map(e => esc(e.name.split(' ')[0])).join(', ')}</small></td></tr>`;
  }).join('')}</table>`;
}

// ---------- assistente (3 passos)
const Q = { rule: 'transicao', activity: 'Comércio', days: [0, 1, 2, 3, 4, 5], open: '08:00', close: '20:00', mode: 'cobrir', min: 2, count: 6, names: '', half: {} };
const hrsBetween = (a, b) => { const m = t => +t.slice(0, 2) * 60 + +t.slice(3, 5); return Math.max(0, (m(b) - m(a)) / 60); };
const halfCfg = (half, days, open) => Object.fromEntries(Object.entries(half).filter(([d]) => days.includes(+d)).map(([d, cl]) => [d, { half: true, hours: +hrsBetween(open, cl).toFixed(2), close: cl }]));
let qstep = 0;
function inicio(id) {
  const steps = [wiz1, wiz2, wiz3];
  const bars = `<div class="bars">${[0, 1, 2].map(i => `<i class="${i <= qstep ? 'on' : ''}"></i>`).join('')}</div>`;
  $('#tabc').innerHTML = `<div class="card wiz">${bars}<div id="wz"></div><div class="row wnav">${qstep ? '<button class="sec" id="wb">← Voltar</button>' : ''}<button id="wn" style="flex:1">${qstep === 2 ? '✦ Gerar escala' : 'Continuar →'}</button></div></div><div id="sc"></div>`;
  steps[qstep]();
  $('#wb') && ($('#wb').onclick = () => { qstep--; inicio(id); });
  $('#wn').onclick = async () => {
    if (qstep < 2) { qstep++; return inicio(id); }
    $('#wn').disabled = true; $('#wn').textContent = 'Gerando…';
    const r = await api(`/companies/${id}/quickstart`, 'POST', { rule: Q.rule, activity: Q.activity, open_weekdays: Q.days, open_time: Q.open, close_time: Q.close, mode: Q.mode, min_simultaneous: Q.min, count: Q.count, names: Q.names.split('\n'), day_config: halfCfg(Q.half, Q.days, Q.open) }).catch(() => null);
    $('#wn').disabled = false; $('#wn').textContent = '✦ Gerar escala';
    if (!r) return;
    if (r.status === 'infeasible') return showInfeasible(r);
    $('.wiz').hidden = true; showSchedule(r);
    $('#sc').insertAdjacentHTML('afterbegin', '<div class="row noprint"><button class="sec" id="again">← Refazer assistente</button></div>');
    $('#again').onclick = () => { qstep = 0; inicio(id); };
  };
}
function wiz1() {
  $('#wz').innerHTML = `<h2>Vamos montar sua escala 5x2.</h2><p class="mut">Três passos rápidos. Tudo pode ser alterado depois.</p>
  <h4>QUAL REGRA DESEJA USAR?</h4>
  <label class="opt ${Q.rule === 'transicao' ? 'sel' : ''}"><input type="radio" name="r" value="transicao" ${Q.rule === 'transicao' ? 'checked' : ''}><span><b>Transição</b><br><small>De 16/12/2026 a 15/12/2027</small></span><b class="big">42h</b></label>
  <label class="opt ${Q.rule === 'definitiva' ? 'sel' : ''}"><input type="radio" name="r" value="definitiva" ${Q.rule === 'definitiva' ? 'checked' : ''}><span><b>Definitiva</b><br><small>A partir de 16/12/2027</small></span><b class="big">40h</b></label>
  <h4>QUAL É A ATIVIDADE?</h4><div class="grid2s">${[['Comércio', 'Lojas e varejo'], ['Serviços', 'Escritórios e atendimento'], ['Alimentação', 'Restaurantes e cozinhas'], ['Indústria', 'Produção e operação']].map(([a, d]) => `<button type="button" class="opt ${Q.activity === a ? 'sel' : ''}" data-a="${a}"><b>${a}</b><br><small>${d}</small></button>`).join('')}</div>`;
  app.querySelectorAll('[name=r]').forEach(x => x.onchange = () => { Q.rule = x.value; wiz1(); });
  app.querySelectorAll('[data-a]').forEach(x => x.onclick = () => { Q.activity = x.dataset.a; wiz1(); });
}
function wiz2() {
  const halfable = [5, 6].filter(d => Q.days.includes(d));
  $('#wz').innerHTML = `<h2>Quando a empresa funciona?</h2><p class="mut">Toque nos dias de abertura.</p>
  <div class="days">${WD.map((w, i) => `<button type="button" class="day ${Q.days.includes(i) ? 'on' : ''}" data-d="${i}">${w}</button>`).join('')}</div>
  <div class="row"><label>Abre às<br><input type="time" id="qo" value="${Q.open}"></label><label>Fecha às<br><input type="time" id="qc" value="${Q.close}"></label></div>
  ${halfable.map(d => `<div class="opt ${Q.half[d] ? 'sel' : ''}" style="cursor:default"><label style="flex:1"><input type="checkbox" class="hf" data-d="${d}" ${Q.half[d] ? 'checked' : ''}> <b>${d === 5 ? 'Sábado' : 'Domingo'} é meio expediente</b><br><small class="mut">Funciona só parte do dia; as horas restantes são compensadas nos outros dias.</small></label>
    ${Q.half[d] ? `<span>Fecha às <input type="time" class="hc" data-d="${d}" value="${Q.half[d]}"><br><small class="mut">${hrsBetween(Q.open, Q.half[d])}h no dia</small></span>` : ''}</div>`).join('')}`;
  app.querySelectorAll('.day').forEach(b => b.onclick = () => { const d = +b.dataset.d; Q.days = Q.days.includes(d) ? Q.days.filter(x => x != d) : [...Q.days, d].sort(); wiz2(); });
  app.querySelectorAll('.hf').forEach(x => x.onchange = () => { if (x.checked) Q.half[x.dataset.d] = '12:00'; else delete Q.half[x.dataset.d]; wiz2(); });
  app.querySelectorAll('.hc').forEach(x => x.onchange = () => { Q.half[x.dataset.d] = x.value; wiz2(); });
  $('#qo').onchange = e => { Q.open = e.target.value; wiz2(); }; $('#qc').onchange = e => Q.close = e.target.value;
}
function wiz3() {
  const rec = Math.max(1, Math.ceil(Q.min * Q.days.length / 5));
  $('#wz').innerHTML = `<h2>Quantas pessoas na equipe?</h2><p class="mut">Escolha como montar a escala, quantas pessoas precisam trabalhar juntas e quantos funcionários a empresa tem.</p>
  <label class="opt ${Q.mode === 'cobrir' ? 'sel' : ''}"><input type="radio" name="m" value="cobrir" ${Q.mode === 'cobrir' ? 'checked' : ''}><span><b>Cobrir todo o horário</b><br><small>Se faltar gente, o app explica o déficit e sugere contratação.</small></span></label>
  <label class="opt ${Q.mode === 'equipe' ? 'sel' : ''}"><input type="radio" name="m" value="equipe" ${Q.mode === 'equipe' ? 'checked' : ''}><span><b>Usar a equipe que tenho</b><br><small>Monta a melhor escala possível, sinalizando os déficits.</small></span></label>
  <div class="step"><span><b>Mínimo ao mesmo tempo</b><br><small>pessoas trabalhando juntas por dia</small></span><span><button class="sec" data-s="min-">−</button> <b>${Q.min}</b> <button class="sec" data-s="min+">+</button></span></div>
  <div class="step"><span><b>Funcionários</b><br><small>total da equipe</small></span><span><button class="sec" data-s="cnt-">−</button> <b>${Q.count}</b> <button class="sec" data-s="cnt+">+</button></span></div>
  <div class="recbox">✦ <b>${rec} pessoas</b> no mínimo para cobrir com 2 folgas por pessoa</div>
  <label>Nomes (um por linha, opcional)<br><textarea id="qn" rows="4" style="width:100%" placeholder="Ana&#10;Bruno&#10;Carla">${esc(Q.names)}</textarea></label>`;
  app.querySelectorAll('[name=m]').forEach(x => x.onchange = () => { Q.mode = x.value; wiz3(); });
  app.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { const k = b.dataset.s; if (k == 'min-') Q.min = Math.max(1, Q.min - 1); if (k == 'min+') Q.min++; if (k == 'cnt-') Q.count = Math.max(1, Q.count - 1); if (k == 'cnt+') Q.count++; Q.names = $('#qn').value; wiz3(); });
  $('#qn').oninput = e => { Q.names = e.target.value; const n = e.target.value.split('\n').filter(x => x.trim()).length; if (n > Q.count) { Q.count = n; } };
}

async function rulesPage() {
  const r = await api('/labor-rules');
  app.innerHTML = `<div class="card"><h2>Regras trabalhistas (configuráveis)</h2><p class="mut">${esc(r.disclaimer)}</p>
  <table><tr><th>Vigência a partir de</th><th>Teto semanal (h)</th><th>Dias de descanso</th></tr>${r.periods.map(p => `<tr><td>${p.from}</td><td>${p.weekly_max}</td><td>${p.rest_days}</td></tr>`).join('')}</table>
  <p>Jornada diária máx.: ${r.max_daily_hours}h · Interjornada mín.: ${r.min_interjornada_hours}h · Dias consecutivos máx.: ${r.max_consecutive_days}</p>
  <p class="mut">Base: Emenda Constitucional 141/2026 (fim da escala 6x1): 42h a partir de 16/12/2026 e 40h a partir de 16/12/2027. Edite via PUT /api/labor-rules ao surgir novas normas ou CCT.</p></div>`;
}

if (token) home().catch(loginPage); else loginPage();
