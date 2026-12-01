/* Página da empresa: Escalas · Equipe · Funções e cobertura · Funcionamento */
(function () {
  const GE = window.GE, U = GE.util, ui = GE.ui, S = GE.store, M = GE.model, R = GE.rules;
  const esc = U.esc, ic = ui.icon;
  const TABS = [['escalas', 'Escalas'], ['equipe', 'Equipe'], ['cobertura', 'Funções e cobertura'], ['funcionamento', 'Funcionamento']];
  const cur = (el) => S.company(el.dataset.cid || el.closest('[data-cid]').dataset.cid);

  GE.pages.empresa = (args) => {
    const c = S.company(args[0]);
    if (!c) return GE.head({ title: 'Empresa não encontrada', crumbs: [['Empresas', '#/empresas']] }) + '<div class="card empty"><h2>Não encontramos esta empresa</h2><p>Ela pode ter sido excluída ou pertencer a outro espaço de trabalho.</p><a class="btn primary" href="#/empresas">Ver empresas</a></div>';
    const tab = TABS.some((t) => t[0] === args[1]) ? args[1] : 'escalas';
    const body = { escalas, equipe, cobertura, funcionamento }[tab](c);
    return GE.head({ crumbs: [['Empresas', '#/empresas'], [c.name]], title: c.name,
      sub: `${c.employees.length} funcionário(s) · ${c.roles.length} função(ões) · ${c.schedules.length} escala(s)`,
      actions: `<button class="btn primary" data-act="sched-new" data-cid="${c.id}">${ic('plus')}Nova escala</button>` }) +
      `<div data-cid="${c.id}"><nav class="tabs" aria-label="Seções da empresa">${TABS.map(([k, l]) => `<a class="tab" href="#/empresa/${c.id}/${k}" ${k === tab ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>${body}</div>`;
  };

  /* ---------------- Escalas ---------------- */
  function escalas(c) {
    if (!c.schedules.length) {
      const steps = [['Cadastre as funções e a cobertura mínima', c.roles.length > 0, `#/empresa/${c.id}/cobertura`], ['Cadastre a equipe', c.employees.length > 0, `#/empresa/${c.id}/equipe`], ['Confira os dias e horários de funcionamento', true, `#/empresa/${c.id}/funcionamento`]];
      const ready = steps[0][1] && steps[1][1];
      return `<div class="card card-pad" style="max-width:640px"><h2>Gere a primeira escala</h2><p class="muted" style="margin:4px 0 8px">O sistema usa a equipe e a cobertura mínima para distribuir as folgas.</p>
        <div class="steps">${steps.map(([t, d, h]) => `<div class="step ${d ? 'done' : ''}"><span class="dot">${d ? ic('check', 'sm') : ''}</span><div class="t"><a href="${h}">${esc(t)}</a></div></div>`).join('')}</div>
        <div style="margin-top:14px"><button class="btn primary" data-act="sched-new" data-cid="${c.id}" ${ready ? '' : 'disabled'}>${ic('calendar')}Gerar escala</button></div></div>`;
    }
    return `<div class="card table-wrap"><table class="t"><thead><tr><th>Período</th><th>Semanas</th><th>Situação</th><th>Cobertura</th><th>Criada em</th><th></th></tr></thead><tbody>
      ${c.schedules.map((s) => {
        const stale = M.isStale(c, s); let k = null; if (!stale) { try { k = M.summarize(c, s).a.kpi; } catch (e) { k = null; } }
        const sit = stale ? '<span class="chip warn">Desatualizada</span>' : !k ? '' : k.errors ? `<span class="chip bad">${k.errors} problema(s)</span>` : '<span class="chip ok">Dentro das regras</span>';
        return `<tr><td><a href="#/escala/${c.id}/${s.id}"><b>${GE.fmtPeriod(s.start, s.weeks)}</b></a></td><td>${s.weeks}</td><td>${sit}</td><td>${k ? k.coverage + '%' : '—'}</td>
          <td class="muted">${new Date(s.createdAt).toLocaleDateString('pt-BR')}</td><td class="actions"><a class="btn sm" href="#/escala/${c.id}/${s.id}">Abrir</a>
          <button class="btn sm ghost icon-only" data-act="sched-del" data-cid="${c.id}" data-sid="${s.id}" aria-label="Excluir escala">${ic('trash', 'sm')}</button></td></tr>`;
      }).join('')}</tbody></table></div>`;
  }
  GE.acts['sched-new'] = (el) => {
    const c = S.company(el.dataset.cid);
    if (!c.roles.length) { ui.toast('Cadastre as funções antes de gerar a escala.'); return GE.go(`#/empresa/${c.id}/cobertura`); }
    if (!c.employees.length) { ui.toast('Cadastre a equipe antes de gerar a escala.'); return GE.go(`#/empresa/${c.id}/equipe`); }
    const m = ui.modal({ title: 'Nova escala', body: `<div class="stack">
      <div class="form-grid"><div class="field"><label for="ns-d">Início</label><input class="input" type="date" id="ns-d" value="${GE.nextMonday()}"><span class="hint" id="ns-h"></span></div>
      <div class="field"><label for="ns-w">Duração</label><select class="select" id="ns-w">${[1, 2, 3, 4, 5, 6, 8, 12].map((n) => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${n} semana${n > 1 ? 's' : ''}</option>`).join('')}</select></div></div>
      <div class="field"><span class="label">Como montar?</span>
        <label class="choice"><input type="radio" name="ns-m" value="cobrir" checked><span><b>Cobrir todo o horário</b><br><span class="small muted">Se faltar gente, mostramos o que falta e sugerimos o que fazer.</span></span></label>
        <label class="choice"><input type="radio" name="ns-m" value="equipe"><span><b>Usar a equipe que tenho</b><br><span class="small muted">Monta a melhor escala possível e marca os dias descobertos.</span></span></label></div></div>`,
      foot: [{ label: 'Cancelar' }, { label: 'Gerar escala', kind: 'primary', icon: 'sparkle', onClick: (mm) => {
        const d = mm.q('#ns-d').value; if (!d) { mm.q('#ns-d').focus(); return false; }
        const o = { start: U.mondayOf(d), weeks: +mm.q('#ns-w').value, allowDeficit: mm.q('[name=ns-m]:checked').value === 'equipe' };
        setTimeout(() => GE.generateFor(c, o), 0);
      } }] });
    const hint = () => { const d = m.q('#ns-d').value; m.q('#ns-h').textContent = d ? `A escala começa na segunda-feira, ${U.fmtBR(U.mondayOf(d))}.` : ''; };
    m.q('#ns-d').oninput = hint; hint();
  };
  GE.acts['sched-del'] = async (el) => {
    const c = S.company(el.dataset.cid);
    if (await ui.confirm({ title: 'Excluir escala', message: 'Excluir esta escala? As edições manuais feitas nela também serão perdidas.', confirm: 'Excluir escala', danger: true })) {
      c.schedules = c.schedules.filter((s) => s.id !== +el.dataset.sid); S.save(); GE.rerender(); ui.toast('Escala excluída.');
    }
  };

  /* ---------------- Equipe ---------------- */
  function equipe(c) {
    const rn = (id) => (c.roles.find((r) => r.id === id) || {}).name || '—';
    if (!c.roles.length) return `<div class="card empty"><div class="ico">${ic('layers')}</div><h2>Cadastre as funções primeiro</h2><p>Cada funcionário tem uma função principal, como Caixa ou Estoque. Crie as funções e depois cadastre a equipe.</p><a class="btn primary" href="#/empresa/${c.id}/cobertura">Cadastrar funções</a></div>`;
    const bar = `<div class="row" style="justify-content:space-between;margin-bottom:12px"><h2>Equipe (${c.employees.length})</h2><div class="row"><button class="btn" data-act="team-ideal" data-cid="${c.id}">${ic('sparkle')}Sugerir equipe ideal</button><button class="btn" data-act="emp-bulk" data-cid="${c.id}">${ic('users')}Adicionar vários</button><button class="btn primary" data-act="emp-edit" data-cid="${c.id}">${ic('plus')}Adicionar funcionário</button></div></div>`;
    if (!c.employees.length) return bar + `<div class="card empty"><div class="ico">${ic('users')}</div><h2>Ainda não há funcionários</h2><p>Adicione um a um, cole vários nomes ou peça ao sistema a equipe ideal para a cobertura.</p><div class="row" style="justify-content:center"><button class="btn primary" data-act="team-ideal" data-cid="${c.id}">${ic('sparkle')}Sugerir equipe ideal</button><button class="btn" data-act="emp-bulk" data-cid="${c.id}">Adicionar vários</button></div></div>`;
    return bar + `<div class="card table-wrap"><table class="t"><thead><tr><th>Nome</th><th>Função</th><th>Também atua em</th><th>Horas por semana</th><th>Modelo</th><th>Não pode trabalhar</th><th></th></tr></thead><tbody>
      ${c.employees.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((e) => `<tr><td><b>${esc(e.name)}</b></td><td>${esc(rn(e.mainRole))}</td><td>${e.extraRoles.map(rn).map(esc).join(', ') || '<span class="faint">—</span>'}</td>
        <td>${U.fmtH(e.weeklyHours)}</td><td>${e.model}</td><td>${e.cannotWorkWeekdays.map((d) => U.WD[d]).join(', ') || '<span class="faint">—</span>'}</td>
        <td class="actions"><button class="btn sm ghost icon-only" data-act="emp-edit" data-cid="${c.id}" data-id="${e.id}" aria-label="Editar ${esc(e.name)}">${ic('edit', 'sm')}</button>
        <button class="btn sm ghost icon-only" data-act="emp-del" data-cid="${c.id}" data-id="${e.id}" aria-label="Excluir ${esc(e.name)}">${ic('trash', 'sm')}</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  GE.acts['emp-edit'] = (el) => {
    const c = S.company(el.dataset.cid), e = el.dataset.id ? c.employees.find((x) => x.id === +el.dataset.id) : null;
    const v = e || { name: '', mainRole: c.roles[0].id, extraRoles: [], weeklyHours: 42, model: '5x2', cannotWorkWeekdays: [] };
    const lim = R.weeklyLimit(U.todayISO(), S.data.labor);
    const m = ui.modal({ title: e ? 'Editar funcionário' : 'Novo funcionário', body: `<div class="form-grid">
      <div class="field full"><label for="e-n">Nome</label><input class="input" id="e-n" value="${esc(v.name)}"></div>
      <div class="field"><label for="e-r">Função principal</label><select class="select" id="e-r">${c.roles.map((r) => `<option value="${r.id}" ${r.id === v.mainRole ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="e-m">Modelo de jornada</label><select class="select" id="e-m">${Object.keys(R.MODELS).map((k) => `<option ${k === v.model ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
      <div class="field"><label for="e-h">Carga semanal contratada (h)</label><input class="input" type="number" step="0.5" min="1" id="e-h" value="${v.weeklyHours}"><span class="hint">Limite legal hoje: ${U.fmtH(lim)} por semana.</span></div>
      <div class="field"><span class="label">Também pode atuar como</span><div class="stack" style="gap:6px" id="e-x">${c.roles.map((r) => `<label class="check"><input type="checkbox" value="${r.id}" ${v.extraRoles.includes(r.id) ? 'checked' : ''}>${esc(r.name)}</label>`).join('')}</div><span class="hint">Cobre a função alternativa quando faltar alguém.</span></div>
      <div class="field full"><span class="label">Não pode trabalhar em</span><div class="pills" id="e-w">${U.WD.map((w, i) => `<label class="pill"><input type="checkbox" value="${i}" ${v.cannotWorkWeekdays.includes(i) ? 'checked' : ''}><span>${w}</span></label>`).join('')}</div></div></div>`,
      foot: [{ label: 'Cancelar' }, { label: e ? 'Salvar' : 'Adicionar', kind: 'primary', onClick: (mm) => {
        const name = mm.q('#e-n').value.trim(); if (!name) { mm.q('#e-n').focus(); return false; }
        const main = +mm.q('#e-r').value;
        const data = { name, mainRole: main, model: mm.q('#e-m').value, weeklyHours: Math.max(1, Number(mm.q('#e-h').value) || 40),
          extraRoles: mm.qa('#e-x input').filter((x) => x.checked).map((x) => +x.value).filter((x) => x !== main), cannotWorkWeekdays: mm.qa('#e-w input').filter((x) => x.checked).map((x) => +x.value) };
        if (e) Object.assign(e, data); else M.addEmployee(c, data);
        S.save(); GE.rerender(); ui.toast(e ? 'Funcionário atualizado.' : 'Funcionário adicionado.');
        if (c.schedules.length) ui.toast('A equipe mudou: recalcule as escalas existentes para incluir a alteração.', { ms: 5000 });
      } }] });
    m.q('#e-n').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') m.el.querySelector('.btn.primary').click(); });
  };
  GE.acts['emp-bulk'] = (el) => {
    const c = S.company(el.dataset.cid);
    ui.modal({ title: 'Adicionar vários funcionários', body: `<div class="stack"><div class="field"><label for="b-n">Nomes (um por linha)</label><textarea class="textarea" id="b-n" rows="6" placeholder="Ana&#10;Bruno&#10;Carla"></textarea></div>
      <div class="form-grid"><div class="field"><label for="b-r">Função principal</label><select class="select" id="b-r">${c.roles.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="b-h">Carga semanal (h)</label><input class="input" id="b-h" type="number" step="0.5" value="42"></div></div></div>`,
      foot: [{ label: 'Cancelar' }, { label: 'Adicionar', kind: 'primary', onClick: (mm) => {
        const names = mm.q('#b-n').value.split('\n').map((n) => n.trim()).filter(Boolean); if (!names.length) { mm.q('#b-n').focus(); return false; }
        names.forEach((n) => M.addEmployee(c, { name: n, mainRole: +mm.q('#b-r').value, weeklyHours: Number(mm.q('#b-h').value) || 40 }));
        S.save(); GE.rerender(); ui.toast(`${names.length} funcionário(s) adicionado(s).`);
      } }] });
  };
  GE.acts['emp-del'] = async (el) => {
    const c = S.company(el.dataset.cid), e = c.employees.find((x) => x.id === +el.dataset.id);
    if (await ui.confirm({ title: 'Excluir funcionário', message: `Excluir <b>${esc(e.name)}</b> da equipe? As escalas existentes ficarão desatualizadas até serem recalculadas.`, confirm: 'Excluir', danger: true })) {
      c.employees = c.employees.filter((x) => x.id !== e.id); S.save(); GE.rerender(); ui.toast('Funcionário excluído.');
    }
  };

  /* ---------------- Funções e cobertura ---------------- */
  function cobertura(c) {
    const open = c.openWeekdays;
    const bySector = c.sectors.map((s) => [s, c.roles.filter((r) => r.sectorId === s.id)]).concat([[{ id: 0, name: 'Sem setor' }, c.roles.filter((r) => !c.sectors.some((s) => s.id === r.sectorId))]]).filter(([s, rs]) => rs.length || s.id);
    return `<div class="stack"><div class="card card-pad"><div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:12px"><div><h2>Setores e funções</h2><p class="muted small">O setor agrupa funções (ex.: Operacional). A função é o que a pessoa faz (ex.: Caixa).</p></div></div>
      <div class="form-grid" style="margin-bottom:14px"><div class="row"><input class="input grow" id="sec-n" placeholder="Novo setor (ex.: Operacional)" aria-label="Nome do setor"><button class="btn" data-act="sector-add" data-cid="${c.id}">Adicionar setor</button></div>
      <div class="row"><input class="input grow" id="role-n" placeholder="Nova função (ex.: Caixa)" aria-label="Nome da função"><select class="select" id="role-s" style="width:auto" aria-label="Setor da função"><option value="">Sem setor</option>${c.sectors.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select><button class="btn primary" data-act="role-add" data-cid="${c.id}">Adicionar função</button></div></div>
      ${bySector.length ? bySector.map(([s, rs]) => `<div style="margin-top:10px"><div class="row" style="gap:6px"><b>${esc(s.name)}</b>${s.id ? `<button class="btn sm ghost icon-only" data-act="sector-del" data-cid="${c.id}" data-id="${s.id}" aria-label="Excluir setor ${esc(s.name)}">${ic('trash', 'sm')}</button>` : ''}</div>
        <div class="pills" style="margin-top:6px">${rs.map((r) => `<span class="chip brand" style="font-size:13px;padding:3px 6px 3px 11px">${esc(r.name)}<button class="btn sm ghost icon-only" style="min-height:22px;width:22px" data-act="role-del" data-cid="${c.id}" data-id="${r.id}" aria-label="Excluir função ${esc(r.name)}">${ic('x', 'sm')}</button></span>`).join('') || '<span class="faint small">Nenhuma função</span>'}</div></div>`).join('') : '<p class="muted">Nenhuma função cadastrada ainda. Comece adicionando uma, como “Caixa”.</p>'}</div>
      ${c.roles.length ? `<div class="card"><div class="card-head"><div><h2>Cobertura por dia</h2><p class="small muted"><b>Mínimo</b> é obrigatório: o sistema nunca monta uma escala abaixo dele. <b>Desejado</b> é uma preferência. As alterações são salvas na hora.</p></div></div>
        <div class="table-wrap"><table class="t matrix"><thead><tr><th>Função</th>${U.WD.map((w, i) => `<th class="center">${w}${open.includes(i) ? '' : '<br><span class="faint small" style="font-weight:500">fechado</span>'}</th>`).join('')}<th></th></tr></thead><tbody>
        ${c.roles.map((r) => `<tr><td><b>${esc(r.name)}</b></td>${U.WD.map((w, d) => { const [mn, ds] = (c.coverage[r.id] || {})[d] || [0, 0]; const cl = !open.includes(d);
          return `<td class="${cl ? 'closed' : ''}"><span class="pair"><input class="input" type="number" min="0" value="${mn}" ${cl ? 'disabled' : ''} data-change="cov-set" data-cid="${c.id}" data-r="${r.id}" data-d="${d}" data-k="min" aria-label="${esc(r.name)}, ${U.WD_LONG[d]}: mínimo"><span class="sl">/</span><input class="input" type="number" min="0" value="${ds}" ${cl ? 'disabled' : ''} data-change="cov-set" data-cid="${c.id}" data-r="${r.id}" data-d="${d}" data-k="des" aria-label="${esc(r.name)}, ${U.WD_LONG[d]}: desejado"></span></td>`; }).join('')}
          <td class="actions"><button class="btn sm" data-act="cov-copy" data-cid="${c.id}" data-r="${r.id}" title="Copia os valores do primeiro dia aberto para todos os dias abertos">Igualar dias</button></td></tr>`).join('')}</tbody></table></div>
        <div class="legend"><span>Cada célula mostra <b>mínimo / desejado</b> de pessoas trabalhando no dia.</span></div></div>` : ''}</div>`;
  }
  GE.acts['sector-add'] = (el) => { const c = S.company(el.dataset.cid), n = document.getElementById('sec-n').value.trim(); if (!n) return document.getElementById('sec-n').focus(); M.addSector(c, n); S.save(); GE.rerender(); };
  GE.acts['role-add'] = (el) => { const c = S.company(el.dataset.cid), n = document.getElementById('role-n').value.trim(); if (!n) return document.getElementById('role-n').focus(); M.addRole(c, n, +document.getElementById('role-s').value || null); S.save(); GE.rerender(); ui.toast('Função adicionada. Ajuste a cobertura mínima abaixo.'); };
  GE.acts['role-del'] = async (el) => {
    const c = S.company(el.dataset.cid), r = c.roles.find((x) => x.id === +el.dataset.id);
    if (c.employees.some((e) => e.mainRole === r.id)) return ui.toast('Há funcionários com esta função. Mude a função deles antes de excluir.', { ms: 5000 });
    if (await ui.confirm({ title: 'Excluir função', message: `Excluir a função <b>${esc(r.name)}</b>?`, confirm: 'Excluir', danger: true })) { M.removeRole(c, r.id); S.save(); GE.rerender(); }
  };
  GE.acts['sector-del'] = (el) => {
    const c = S.company(el.dataset.cid), id = +el.dataset.id;
    if (c.roles.some((r) => r.sectorId === id)) return ui.toast('Mova ou exclua as funções deste setor antes de excluí-lo.', { ms: 5000 });
    c.sectors = c.sectors.filter((s) => s.id !== id); S.save(); GE.rerender();
  };
  GE.acts['cov-set'] = (el) => {
    const c = S.company(el.dataset.cid), r = +el.dataset.r, d = +el.dataset.d;
    const cell = (c.coverage[r] = c.coverage[r] || {}), cv = (cell[d] = cell[d] || [0, 0]);
    let v = Math.max(0, Math.floor(Number(el.value) || 0));
    if (el.dataset.k === 'min') { cv[0] = v; if (cv[1] < v) cv[1] = v; } else { cv[1] = Math.max(v, cv[0]); }
    const pair = el.closest('.pair').querySelectorAll('input'); pair[0].value = cv[0]; pair[1].value = cv[1];
    S.save();
  };
  GE.acts['cov-copy'] = (el) => {
    const c = S.company(el.dataset.cid), r = +el.dataset.r, first = c.openWeekdays.slice().sort()[0];
    const src = (c.coverage[r] || {})[first] || [0, 0];
    c.openWeekdays.forEach((d) => { c.coverage[r][d] = src.slice(); }); S.save(); GE.rerender(); ui.toast('Valores copiados para todos os dias abertos.');
  };

  /* ---------------- Funcionamento ---------------- */
  function funcionamento(c) {
    return `<div class="stack" style="max-width:760px"><div class="card card-pad"><h2 style="margin-bottom:4px">Dias e horários</h2><p class="muted small" style="margin-bottom:14px">Defina quando a empresa abre. Em dias de meio expediente, as horas que faltam são compensadas nos demais dias de cada funcionário.</p>
      <div class="row" style="margin-bottom:14px"><div class="field"><label for="f-o">A empresa abre às</label><input class="input time" type="time" id="f-o" value="${c.openTime}"></div><div class="field"><label for="f-c">A empresa fecha às</label><input class="input time" type="time" id="f-c" value="${c.closeTime}"></div></div>
      <div class="notice info" style="margin-bottom:14px">${ic('info')}<span>“Fecha às” é o fim do expediente da empresa, não o almoço. O intervalo de almoço dos funcionários você define no cartão abaixo.</span></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Dia</th><th>Funciona</th><th>Meio expediente</th><th>Fecha às (só no meio expediente)</th></tr></thead><tbody>
      ${U.WD_LONG.map((n, d) => { const h = (c.dayConfig || {})[d] || {}; return `<tr><td>${n}</td><td><input type="checkbox" class="f-open" data-d="${d}" ${c.openWeekdays.includes(d) ? 'checked' : ''} aria-label="${n}: funciona"></td>
        <td><input type="checkbox" class="f-half" data-d="${d}" ${h.half ? 'checked' : ''} aria-label="${n}: meio expediente"></td><td><input class="input time f-close" type="time" data-d="${d}" value="${h.close || '12:00'}" aria-label="${n}: fecha às"></td></tr>`; }).join('')}</tbody></table></div>
      <div style="margin-top:14px"><button class="btn primary" data-act="func-save" data-cid="${c.id}">Salvar funcionamento</button></div></div>
      <div class="card card-pad"><h2 style="margin-bottom:4px">Intervalo de almoço</h2><p class="muted small" style="margin-bottom:14px">Tempo de pausa dentro da jornada. A lei prevê de 1h a 2h quando a jornada passa de 6h, e 15 min entre 4h e 6h.</p>
      <div class="form-grid"><div class="field"><label for="f-b">Duração do intervalo</label><select class="select" id="f-b">${[15, 30, 45, 60, 90, 120].map((m) => `<option value="${m}" ${(c.breakMin ?? 60) === m ? 'selected' : ''}>${m < 60 ? m + ' minutos' : m % 60 ? '1h30' : m / 60 + 'h'}</option>`).join('')}</select></div><div></div>
      <div class="field"><label for="f-la">Almoço de quem abre (opcional)</label><input class="input time" type="time" id="f-la" value="${c.lunchAB || ''}"><span class="hint">Em branco: o sistema põe no meio do turno.</span></div>
      <div class="field"><label for="f-lf">Almoço de quem fecha (opcional)</label><input class="input time" type="time" id="f-lf" value="${c.lunchFE || ''}"><span class="hint">Em branco: o sistema põe no meio do turno.</span></div></div>
      <div style="margin-top:14px"><button class="btn primary" data-act="func-save" data-cid="${c.id}">Salvar funcionamento</button></div></div>
      <div class="card card-pad"><h2 style="margin-bottom:4px">Feriados e dias fechados</h2><p class="muted small" style="margin-bottom:12px">Nessas datas a empresa fica fechada e ninguém é escalado.</p>
      <div class="row" style="margin-bottom:10px"><input class="input time" style="width:150px" type="date" id="hol-d" aria-label="Data do feriado"><button class="btn" data-act="hol-add" data-cid="${c.id}">Adicionar data</button></div>
      <div class="pills">${(c.holidays || []).slice().sort().map((h) => `<span class="chip" style="font-size:13px;padding:3px 6px 3px 11px">${U.fmtBR(h)}<button class="btn sm ghost icon-only" style="min-height:22px;width:22px" data-act="hol-del" data-cid="${c.id}" data-d="${h}" aria-label="Remover ${U.fmtBR(h)}">${ic('x', 'sm')}</button></span>`).join('') || '<span class="faint small">Nenhuma data cadastrada.</span>'}</div></div></div>`;
  }
  GE.acts['func-save'] = (el) => {
    const c = S.company(el.dataset.cid);
    const open = [...document.querySelectorAll('.f-open')].filter((x) => x.checked).map((x) => +x.dataset.d);
    if (!open.length) return ui.toast('Escolha ao menos um dia de funcionamento.');
    const o = document.getElementById('f-o').value, cl = document.getElementById('f-c').value;
    if (U.hm(cl) <= U.hm(o)) return ui.toast('O horário de fechamento precisa ser depois da abertura.');
    const dc = {};
    document.querySelectorAll('.f-half').forEach((x) => { const d = +x.dataset.d; if (x.checked && open.includes(d)) { const close = document.querySelector(`.f-close[data-d="${d}"]`).value; dc[d] = { half: true, hours: +U.hoursBetween(o, close).toFixed(2), close }; } });
    c.openWeekdays = open; c.openTime = o; c.closeTime = cl; c.dayConfig = dc;
    c.breakMin = +document.getElementById('f-b').value; c.lunchAB = document.getElementById('f-la').value; c.lunchFE = document.getElementById('f-lf').value;
    c.roles.forEach((r) => { for (let d = 0; d < 7; d++) { if (!open.includes(d)) c.coverage[r.id][d] = [0, 0]; } });
    S.save(); GE.rerender(); ui.toast('Funcionamento salvo. Recalcule as escalas existentes para aplicar.');
  };
  GE.acts['hol-add'] = (el) => { const c = S.company(el.dataset.cid), d = document.getElementById('hol-d').value; if (!d) return document.getElementById('hol-d').focus(); c.holidays = Array.from(new Set([...(c.holidays || []), d])); S.save(); GE.rerender(); };
  GE.acts['hol-del'] = (el) => { const c = S.company(el.dataset.cid); c.holidays = c.holidays.filter((h) => h !== el.dataset.d); S.save(); GE.rerender(); };
})();
