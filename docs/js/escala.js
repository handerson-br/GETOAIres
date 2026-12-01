/* Tela da escala: grade por pessoa / por dia, cobertura, conformidade, recálculo, exportação. */
(function () {
  const GE = window.GE, U = GE.util, ui = GE.ui, S = GE.store, M = GE.model, E = GE.engine;
  const esc = U.esc, ic = ui.icon;
  const st = { sid: null, week: 0, mode: 'pessoa' };
  const ctxOf = (el) => { const r = el.closest('[data-cid]'); return { c: S.company(r.dataset.cid), s: S.schedule(r.dataset.cid, r.dataset.sid) }; };
  const dateAt = (ctx, i) => U.addDays(ctx.start, i);
  const covClass = (r) => (r.deficit > 0 ? 'bad' : r.assigned < r.desired ? 'mid' : 'ok');

  GE.pages.escala = (args) => {
    const [cid, sid] = args, c = S.company(cid), s = c && S.schedule(cid, sid);
    if (!s) return GE.head({ crumbs: [['Empresas', '#/empresas']], title: 'Escala não encontrada' }) + '<div class="card empty"><h2>Não encontramos esta escala</h2><p>Ela pode ter sido excluída.</p><a class="btn primary" href="#/empresas">Ver empresas</a></div>';
    if (st.sid !== s.id) { st.sid = s.id; st.week = 0; st.mode = 'pessoa'; }
    st.week = Math.min(st.week, s.weeks - 1);
    const head = GE.head({ crumbs: [['Empresas', '#/empresas'], [c.name, `#/empresa/${c.id}/escalas`], ['Escala']], title: `Escala de ${GE.fmtPeriod(s.start, s.weeks)}`,
      sub: `${esc(c.name)} · ${s.weeks} semana(s)`,
      actions: `<span class="screen-only row"><button class="btn" data-act="recalc" data-cid="${c.id}" data-sid="${s.id}">${ic('refresh')}Recalcular</button>
        <div class="menu-wrap"><button class="btn" data-menu aria-haspopup="true" aria-expanded="false">${ic('download')}Exportar${ic('chevron', 'sm')}</button>
          <div class="menu right"><button class="item" data-act="exp-csv" data-cid="${c.id}" data-sid="${s.id}" data-close-menu>${ic('download', 'sm')}Planilha (CSV, abre no Excel)</button>
          <button class="item" data-act="exp-print" data-close-menu>${ic('printer', 'sm')}Imprimir ou salvar em PDF</button></div></div>
        <button class="btn ghost" data-act="history" data-cid="${c.id}" data-sid="${s.id}">${ic('clock')}Histórico</button></span>` });
    if (M.isStale(c, s)) {
      return head + `<div class="notice warn">${ic('alert')}<span>A equipe mudou depois que esta escala foi gerada. Recalcule para incluir as alterações.</span></div>
        <div style="margin-top:12px" data-cid="${c.id}" data-sid="${s.id}"><button class="btn primary" data-act="recalc" data-cid="${c.id}" data-sid="${s.id}">${ic('refresh')}Recalcular agora</button></div>`;
    }
    const { ctx, a } = M.summarize(c, s), k = a.kpi;
    const kp = `<div class="kpis screen-only"><div class="kpi"><small>Cobertura mínima atendida</small><b class="${k.coverage < 100 ? 'bad' : 'ok'}">${k.coverage}%</b></div>
      <div class="kpi"><small>Problemas</small><b class="${k.errors ? 'bad' : 'ok'}">${k.errors}</b></div><div class="kpi"><small>Avisos</small><b>${k.warnings}</b></div>
      <div class="kpi"><small>Pessoas · horas por semana</small><b>${k.people} · ${U.fmtH(k.weeklyHours)}</b></div></div>`;
    const weekSeg = `<div class="seg" role="group" aria-label="Semana">${Array.from({ length: s.weeks }, (_, w) => `<button aria-pressed="${w === st.week}" data-act="week" data-w="${w}">Semana ${w + 1}</button>`).join('')}</div>`;
    const modeSeg = `<div class="seg" role="group" aria-label="Visualização"><button aria-pressed="${st.mode === 'pessoa'}" data-act="mode" data-m="pessoa">Por pessoa</button><button aria-pressed="${st.mode === 'dia'}" data-act="mode" data-m="dia">Por dia</button></div>`;
    return head + `<div class="stack" data-cid="${c.id}" data-sid="${s.id}">${s.status === 'partial' ? `<div class="notice warn screen-only">${ic('alert')}<span>Esta escala foi montada com a equipe disponível e tem dias abaixo da cobertura mínima. Veja os problemas ao lado.</span></div>` : ''}${kp}
      <div class="sched-layout screen-only"><div class="card"><div class="card-head" style="flex-wrap:wrap;gap:10px">${weekSeg}${modeSeg}</div>
        <div class="table-wrap" id="grid">${st.mode === 'pessoa' ? gridPessoa(c, s, ctx, a) : gridDia(c, s, ctx, a)}</div>${legend(a)}</div>
        <aside class="card panel" aria-label="Conformidade">${panel(a, ctx)}</aside></div>${printSheets(c, s, ctx, a)}</div>`;
  };

  function headRow(ctx, w, first) {
    return `<tr><th class="who">${first}</th>${Array.from({ length: 7 }, (_, i) => { const d = dateAt(ctx, w * 7 + i); return `<th class="center">${U.WD[i]}<br><span class="faint small" style="font-weight:500">${U.fmtDM(d)}</span></th>`; }).join('')}<th class="center">Horas</th></tr>`;
  }
  function gridPessoa(c, s, ctx, a, w) {
    w = w === undefined ? st.week : w;
    const rn = (id) => ctx.roles[id] || '';
    const rows = ctx.employees.map((e, ei) => `<tr><th class="who" scope="row"><b>${esc(e.name)}</b><small>${esc(rn(e.mainRole))}${e.extraRoles.length ? ' · ' + e.extraRoles.map(rn).map(esc).join(', ') : ''}</small></th>
      ${Array.from({ length: 7 }, (_, i) => {
        const di = w * 7 + i, d = dateAt(ctx, di), open = a.byDay[d] && a.byDay[d].open;
        if (!open) return `<td class="center"><span class="cell CLOSED" style="display:grid;place-items:center" title="Fechado">—</span></td>`;
        const sh = (a.shifts[e.id] || {})[d], lk = s.locked[e.id + '|' + d], info = sh && a.shiftInfo[sh];
        const title = sh ? `${esc(e.name)}, ${U.WD_LONG[i]} ${U.fmtDM(d)}: ${info.label} ${info.time}${a.assign[e.id] && a.assign[e.id][d] ? ' · ' + esc(rn(a.assign[e.id][d])) : ''}` : `${esc(e.name)}, ${U.WD_LONG[i]} ${U.fmtDM(d)}: folga`;
        return `<td class="center"><button class="cell ${sh || 'OFF'} ${lk !== undefined ? 'locked' : ''}" data-act="toggle" data-e="${e.id}" data-d="${d}" data-ei="${ei}" title="${title}" aria-label="${title}. Clique para alternar.">${sh || 'Folga'}</button></td>`;
      }).join('')}
      <td class="center"><b>${U.fmtH(a.weekHours[e.id][w])}</b></td></tr>`).join('');
    const covRows = Object.keys(ctx.roles).map((rid) => `<tr class="cov-row"><th class="who" scope="row"><b>${esc(ctx.roles[rid])}</b><small>pessoas na função</small></th>
      ${Array.from({ length: 7 }, (_, i) => { const d = dateAt(ctx, w * 7 + i), b = a.byDay[d]; if (!b || !b.open) return '<td></td>'; const r = b.roles[rid];
        return `<td class="center"><span class="cov ${covClass(r)}" title="Mínimo ${r.min}, desejado ${r.desired}">${r.assigned}<small>mín. ${r.min}</small></span></td>`; }).join('')}<td></td></tr>`).join('');
    return `<table class="grid"><thead>${headRow(ctx, w, 'Funcionário')}</thead><tbody>${rows}${covRows}</tbody></table>`;
  }
  function gridDia(c, s, ctx, a, w) {
    w = w === undefined ? st.week : w;
    const roleIds = Object.keys(ctx.roles);
    const cols = Array.from({ length: 7 }, (_, i) => dateAt(ctx, w * 7 + i));
    return `<table class="grid byday"><thead><tr><th class="who">Função</th>${cols.map((d, i) => `<th class="center">${U.WD[i]}<br><span class="faint small" style="font-weight:500">${U.fmtDM(d)}</span></th>`).join('')}</tr></thead><tbody>
      ${roleIds.map((rid) => `<tr><th class="who" scope="row"><b>${esc(ctx.roles[rid])}</b></th>${cols.map((d) => {
        const b = a.byDay[d]; if (!b || !b.open) return '<td class="closed"><span class="faint">Fechado</span></td>';
        const r = b.roles[rid];
        const names = ctx.employees.filter((e) => (a.assign[e.id] || {})[d] == rid).map((e) => `<div>${esc(e.name)} <span class="faint small">${a.shifts[e.id][d]}</span></div>`).join('');
        return `<td><span class="cv ${covClass(r)}"><b>${r.assigned}/${r.min}${r.deficit ? ` · falta ${r.deficit}` : ''}</b>${names || '<span class="faint">Ninguém</span>'}</span></td>`; }).join('')}</tr>`).join('')}
      <tr><th class="who" scope="row"><b>Folgas</b></th>${cols.map((d) => { const b = a.byDay[d]; if (!b || !b.open) return '<td class="closed"></td>';
        const off = ctx.employees.filter((e) => !(a.shifts[e.id] || {})[d]).map((e) => esc(e.name)); return `<td class="small muted">${off.join(', ') || '—'}</td>`; }).join('')}</tr></tbody></table>`;
  }
  function legend(a) {
    const i = a.shiftInfo;
    return `<div class="legend">${['AB', 'FE', 'MD'].filter((k) => i[k]).map((k) => `<span><span class="sw cell ${k}" style="display:inline-block;height:auto;cursor:default">${k}</span><span>${i[k].label} ${i[k].time}<br><span class="small muted">${esc(i[k].desc)}</span></span></span>`).join('')}
      <span><span class="sw cell OFF" style="display:inline-block;height:auto;cursor:default">Folga</span>Dia de descanso</span><span><span class="sw cell locked" style="display:inline-block;height:auto;cursor:default;background:#fff;border:1px solid var(--line)">&nbsp;</span>Ajuste manual</span>
      <span class="muted">Clique em um dia para trocar trabalho e folga. O sistema revalida na hora.</span></div>`;
  }
  function panel(a, ctx) {
    const daily = a.alerts.filter((x) => x.severity === 'warning' && x.code === 'JORNADA_DIARIA');
    if (daily.length > 1) {
      const first = daily[0]; a = Object.assign({}, a, { alerts: a.alerts.filter((x) => !daily.includes(x)).concat([{ severity: 'warning', code: 'JORNADA_DIARIA', message: `${daily.length} funcionários têm dias de mais de 8h (a carga semanal é concentrada em 5 dias). Só vale com acordo ou convenção coletiva de compensação.`, employeeId: first.employeeId }]) });
    }
    const errs = a.alerts.filter((x) => x.severity === 'error'), others = a.alerts.filter((x) => x.severity !== 'error');
    const nm = (id) => (ctx.employees.find((e) => e.id === id) || {}).name;
    const row = (x) => `<button class="alert ${x.severity}" style="width:100%;text-align:left" data-act="jump" data-e="${x.employeeId || ''}" data-d="${x.date || ''}" data-w="${x.week || ''}"><span class="ai">${ic(x.severity === 'error' ? 'alert' : 'info', 'sm')}</span><div class="msg">${x.date && !x.message.startsWith(U.fmtDM(x.date)) ? `<b>${U.fmtDM(x.date)}</b> · ` : ''}${esc(x.message)}</div></button>`;
    return `<div class="card-head"><h2>Conformidade</h2></div>${a.alerts.length ? '' : `<div class="okbox"><span class="ai">${ic('check', 'sm')}</span><div><b>Tudo certo</b><br><span class="muted small">Cobertura mínima, descanso e limites de jornada atendidos.</span></div></div>`}
      ${errs.length ? `<div class="small muted" style="padding:10px 14px 0"><b>Problemas (${errs.length})</b></div>${errs.map(row).join('')}` : (a.alerts.length ? `<div class="okbox"><span class="ai">${ic('check', 'sm')}</span><div><b>Sem problemas</b><br><span class="muted small">Só há avisos para conferir.</span></div></div>` : '')}
      ${others.length ? `<div class="small muted" style="padding:10px 14px 0"><b>Avisos (${others.length})</b></div>${others.map(row).join('')}` : ''}
      <p class="hint" style="padding:10px 14px">${esc(S.data.labor.disclaimer)}</p>`;
  }
  function printSheets(c, s, ctx, a) {
    return `<div class="print-only"><h1>${esc(c.name)}</h1><p>Escala de ${GE.fmtPeriod(s.start, s.weeks)}</p>${Array.from({ length: s.weeks }, (_, w) => `<div class="print-week"><h3>Semana ${w + 1}</h3>${gridPessoa(c, s, ctx, a, w).replace(/<button class="cell ([^"]*)"[^>]*>([^<]*)<\/button>/g, '<span class="cell $1" style="display:grid;place-items:center">$2</span>')}</div>`).join('')}<p class="small">${esc(S.data.labor.disclaimer)}</p></div>`;
  }

  /* ---- interações */
  const A = GE.acts;
  A.week = (el) => { st.week = +el.dataset.w; GE.rerender(); };
  A.mode = (el) => { st.mode = el.dataset.m; GE.rerender(); };
  A.toggle = (el) => {
    const { c, s } = ctxOf(el), ei = +el.dataset.ei, d = el.dataset.d, e = +el.dataset.e;
    const ctx = M.contextFor(c, s), di = Math.round((U.parseISO(d) - U.parseISO(ctx.start)) / 86400000);
    const rows = M.decodeWork(s.work), prev = rows[ei][di], prevLock = s.locked[e + '|' + d];
    rows[ei][di] = prev ? 0 : 1; s.work = M.encodeWork(rows); s.locked[e + '|' + d] = !prev;
    const name = ctx.employees[ei].name;
    s.history.unshift({ at: Date.now(), text: `${name}: ${U.fmtDM(d)} alterado para ${prev ? 'folga' : 'trabalho'}` }); S.save(); GE.rerender();
    const cell = document.querySelector(`.cell[data-e="${e}"][data-d="${d}"]`); if (cell) cell.classList.add('flash');
    const { a } = M.summarize(c, s);
    ui.toast(a.kpi.errors ? `Alterado. Atenção: ${a.kpi.errors} problema(s) na escala.` : 'Alterado. Escala continua dentro das regras.', { action: { label: 'Desfazer', fn: () => {
      const r2 = M.decodeWork(s.work); r2[ei][di] = prev; s.work = M.encodeWork(r2);
      if (prevLock === undefined) delete s.locked[e + '|' + d]; else s.locked[e + '|' + d] = prevLock;
      s.history.shift(); S.save(); GE.rerender(); } }, ms: 6000 });
  };
  A.jump = (el) => {
    const { c, s } = ctxOf(el); const ctx = M.contextFor(c, s);
    let w = +el.dataset.w ? +el.dataset.w - 1 : null;
    if (el.dataset.d) w = Math.floor(Math.round((U.parseISO(el.dataset.d) - U.parseISO(ctx.start)) / 86400000) / 7);
    if (w === null || isNaN(w)) return;
    st.week = Math.max(0, Math.min(s.weeks - 1, w)); st.mode = 'pessoa'; GE.rerender();
    const q = el.dataset.d ? `.cell[data-d="${el.dataset.d}"]${el.dataset.e ? `[data-e="${el.dataset.e}"]` : ''}` : (el.dataset.e ? `.cell[data-e="${el.dataset.e}"]` : null);
    const t = q && document.querySelector(q); if (t) { t.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); t.classList.add('flash'); }
  };
  A['exp-print'] = () => window.print();
  A['exp-csv'] = (el) => {
    const { c, s } = ctxOf(el), { ctx, a } = M.summarize(c, s);
    const days = Array.from({ length: ctx.ndays }, (_, i) => dateAt(ctx, i));
    const rows = [['Funcionário', 'Função', ...days.map((d) => `${U.WD[U.weekday(d)]} ${U.fmtDM(d)}`), ...Array.from({ length: s.weeks }, (_, w) => `Horas sem. ${w + 1}`)]];
    ctx.employees.forEach((e) => rows.push([e.name, ctx.roles[e.mainRole] || '', ...days.map((d) => (a.byDay[d] && !a.byDay[d].open ? 'Fechado' : (a.shifts[e.id] || {})[d] || 'Folga')), ...a.weekHours[e.id].map((h) => String(h).replace('.', ','))]));
    const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    U.download(`escala-${c.name.replace(/[^\w]+/g, '-').toLowerCase()}-${s.start}.csv`, csv, 'text/csv;charset=utf-8'); ui.toast('Planilha baixada.');
  };
  A.history = (el) => {
    const { s } = ctxOf(el);
    ui.modal({ title: 'Histórico de alterações', body: `<div class="steps">${s.history.slice(0, 60).map((h) => `<div class="step done"><span class="dot">${ic('clock', 'sm')}</span><div class="t">${esc(h.text)}<br><span class="small muted">${new Date(h.at).toLocaleString('pt-BR')}</span></div></div>`).join('') || '<p class="muted">Sem registros.</p>'}</div>`, foot: [{ label: 'Fechar' }] });
  };
  A.recalc = (el) => {
    const { c, s } = ctxOf(el), nLocked = Object.keys(s.locked).length, stale = M.isStale(c, s);
    const m = ui.modal({ title: 'Recalcular escala', body: `<div class="stack"><p class="muted">O sistema monta a escala de novo com a equipe, a cobertura e as regras de hoje.</p>
      <label class="choice"><input type="radio" name="rc" value="keep" ${nLocked ? 'checked' : 'disabled'}><span><b>Manter meus ajustes manuais</b><br><span class="small muted">${nLocked ? `${nLocked} dia(s) ajustado(s) à mão ficam como estão.` : 'Você ainda não fez ajustes manuais.'}</span></span></label>
      <label class="choice"><input type="radio" name="rc" value="fresh" ${nLocked ? '' : 'checked'}><span><b>Começar do zero</b><br><span class="small muted">Descarta os ajustes manuais e gera uma nova distribuição.</span></span></label>
      <label class="check"><input type="checkbox" id="rc-def" ${s.status === 'partial' ? 'checked' : ''}>Permitir déficit se a equipe não for suficiente</label></div>`,
      foot: [{ label: 'Cancelar' }, { label: 'Recalcular', kind: 'primary', icon: 'refresh', onClick: (mm) => {
        const keep = (mm.q('[name=rc]:checked') || {}).value === 'keep', allow = mm.q('#rc-def').checked;
        setTimeout(async () => {
          const locked = keep && !stale ? s.locked : (keep ? s.locked : {});
          const ctx = M.buildContext(c, s.start, s.weeks, keep ? locked : null);
          const res = await ui.busy(() => E.generate(ctx, { seed: (Date.now() % 9973) + 1, allowDeficit: allow }));
          if (res.status === 'infeasible') return GE.showInfeasible(c, res, { start: s.start, weeks: s.weeks, allowDeficit: allow });
          s.work = M.encodeWork(res.work); s.employeeIds = ctx.employees.map((e) => e.id); s.status = res.status;
          s.locked = keep ? s.locked : {}; s.history.unshift({ at: Date.now(), text: keep ? 'Recalculada mantendo ajustes manuais' : 'Recalculada do zero' });
          S.saveNow(); GE.rerender(); ui.toast('Escala recalculada.');
        }, 0);
      } }] });
  };
})();
