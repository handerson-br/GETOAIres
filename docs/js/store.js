/* Persistência local (localStorage) por "espaço de trabalho" + ligação cadastro → motor.
   Cada espaço de trabalho é isolado (equivale a um tenant). Toda a camada passa por GE.store,
   para ser trocada por uma API/banco hospedado na migração para uma plataforma robusta. */
(function (root) {
  const GE = (root.GE = root.GE || {});
  const U = GE.util || require('./util.js');
  const R = GE.rules || require('./rules.js');
  const E = GE.engine || require('./engine.js');
  const KEY_INDEX = 'getoaires:v1:index';
  const KEY_WS = (id) => `getoaires:v1:ws:${id}`;
  const mem = {}; // fallback quando localStorage não está disponível
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return mem[k] ?? null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; throw e; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { delete mem[k]; } },
  };
  const rid = () => Math.random().toString(36).slice(2, 10);
  const listeners = [];
  let index = null, data = null, saveTimer = null;

  const blankData = () => ({ version: 1, seq: 0, labor: JSON.parse(JSON.stringify(R.DEFAULT_LABOR_RULES)), companies: [] });

  function loadIndex() {
    try { index = JSON.parse(ls.get(KEY_INDEX) || 'null'); } catch (e) { index = null; }
    if (!index || !index.workspaces || !index.workspaces.length) {
      const id = rid();
      index = { current: id, workspaces: [{ id, name: 'Meu espaço', createdAt: Date.now() }] };
      ls.set(KEY_INDEX, JSON.stringify(index));
    }
  }
  function loadData() {
    try { data = JSON.parse(ls.get(KEY_WS(index.current)) || 'null'); } catch (e) { data = null; }
    if (!data) data = blankData();
    if (!data.labor) data.labor = JSON.parse(JSON.stringify(R.DEFAULT_LABOR_RULES));
  }
  function persistNow() {
    try { ls.set(KEY_WS(index.current), JSON.stringify(data)); } catch (e) { listeners.forEach((f) => f('error', e)); }
  }

  const store = {
    init() { loadIndex(); loadData(); },
    on(fn) { listeners.push(fn); },
    get data() { return data; },
    save() { clearTimeout(saveTimer); saveTimer = setTimeout(persistNow, 80); },
    saveNow() { clearTimeout(saveTimer); persistNow(); },
    nextId() { data.seq += 1; return data.seq; },
    workspaces() { return index.workspaces.slice(); },
    current() { return index.workspaces.find((w) => w.id === index.current); },
    switchTo(id) { store.saveNow(); index.current = id; ls.set(KEY_INDEX, JSON.stringify(index)); loadData(); },
    createWorkspace(name) {
      store.saveNow();
      const id = rid(); index.workspaces.push({ id, name: name || 'Novo espaço', createdAt: Date.now() }); index.current = id;
      ls.set(KEY_INDEX, JSON.stringify(index)); data = blankData(); persistNow(); return id;
    },
    renameWorkspace(id, name) { const w = index.workspaces.find((x) => x.id === id); if (w) { w.name = name; ls.set(KEY_INDEX, JSON.stringify(index)); } },
    deleteWorkspace(id) {
      index.workspaces = index.workspaces.filter((w) => w.id !== id); ls.del(KEY_WS(id));
      if (!index.workspaces.length) { index = null; loadIndex(); } else if (index.current === id) index.current = index.workspaces[0].id;
      ls.set(KEY_INDEX, JSON.stringify(index)); loadData();
    },
    exportAll() {
      store.saveNow();
      const spaces = index.workspaces.map((w) => ({ ...w, data: JSON.parse(ls.get(KEY_WS(w.id)) || 'null') || blankData() }));
      return JSON.stringify({ app: 'getoaires', format: 1, exportedAt: new Date().toISOString(), current: index.current, workspaces: spaces }, null, 1);
    },
    importAll(text) {
      const obj = JSON.parse(text);
      if (!obj || obj.app !== 'getoaires' || !Array.isArray(obj.workspaces)) throw new Error('Arquivo de backup inválido.');
      store.saveNow();
      obj.workspaces.forEach((w) => {
        const id = rid();
        index.workspaces.push({ id, name: (w.name || 'Importado') + ' (importado)', createdAt: Date.now() });
        ls.set(KEY_WS(id), JSON.stringify(w.data || blankData()));
      });
      ls.set(KEY_INDEX, JSON.stringify(index));
      return obj.workspaces.length;
    },
    resetCurrent() { data = blankData(); persistNow(); },
    // ---- consultas
    company(id) { return data.companies.find((c) => c.id === Number(id)); },
    schedule(cid, sid) { const c = store.company(cid); return c && c.schedules.find((s) => s.id === Number(sid)); },
  };

  /* ---------------------------------------------------------------- modelo: cadastro → motor */
  const model = {
    newCompany(name) {
      return { id: store.nextId(), name, openWeekdays: [0, 1, 2, 3, 4, 5], openTime: '08:00', closeTime: '20:00', breakMin: 60, lunchAB: '', lunchFE: '', holidays: [], dayConfig: {},
        sectors: [], roles: [], coverage: {}, employees: [], schedules: [], createdAt: Date.now() };
    },
    addSector(c, name) { const s = { id: store.nextId(), name }; c.sectors.push(s); return s; },
    addRole(c, name, sectorId) {
      const r = { id: store.nextId(), sectorId: sectorId || null, name };
      c.roles.push(r); c.coverage[r.id] = {};
      for (let d = 0; d < 7; d++) c.coverage[r.id][d] = [c.openWeekdays.includes(d) ? 1 : 0, c.openWeekdays.includes(d) ? 1 : 0];
      return r;
    },
    addEmployee(c, o) {
      const e = Object.assign({ id: store.nextId(), name: '', mainRole: null, extraRoles: [], weeklyHours: 40, model: '5x2', cannotWorkWeekdays: [], offDates: [] }, o);
      c.employees.push(e); return e;
    },
    removeRole(c, id) { c.roles = c.roles.filter((r) => r.id !== id); delete c.coverage[id]; c.employees.forEach((e) => { e.extraRoles = e.extraRoles.filter((x) => x !== id); }); },
    buildContext(c, start, weeks, locked, order) {
      const emps = c.employees.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      if (order) emps.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); // mantém a ordem das colunas salvas
      const roles = {}; c.roles.forEach((r) => { roles[r.id] = r.name; });
      const cov = {}; c.roles.forEach((r) => { cov[r.id] = {}; for (let d = 0; d < 7; d++) cov[r.id][d] = (c.coverage[r.id] || {})[d] || [0, 0]; });
      const dayConfig = {}; Object.keys(c.dayConfig || {}).forEach((k) => { dayConfig[Number(k)] = c.dayConfig[k]; });
      const ctx = E.makeContext({ start, weeks, employees: emps.map((e) => ({ ...e })), roles, coverage: cov, labor: data.labor,
        holidays: c.holidays || [], openWeekdays: c.openWeekdays, openTime: c.openTime, closeTime: c.closeTime, breakMin: c.breakMin ?? 60, lunchAB: c.lunchAB || '', lunchFE: c.lunchFE || '', dayConfig });
      if (locked) {
        const idx = {}; ctx.employees.forEach((e, i) => { idx[e.id] = i; });
        Object.keys(locked).forEach((key) => {
          const [eid, date] = key.split('|');
          const di = Math.round((U.parseISO(date) - U.parseISO(ctx.start)) / 86400000);
          if (idx[eid] !== undefined && di >= 0 && di < ctx.ndays) ctx.locked.set(idx[eid] + '|' + di, !!locked[key]);
        });
      }
      return ctx;
    },
    encodeWork: (work) => work.map((row) => Array.from(row).join('')),
    decodeWork: (strs) => strs.map((s) => Uint8Array.from(s.split('').map(Number))),
    /** Escala "atual" (não desatualizada): mesmos funcionários da geração. */
    isStale(c, s) {
      const ids = c.employees.map((e) => e.id).sort((a, b) => a - b).join(',');
      return ids !== s.employeeIds.slice().sort((a, b) => a - b).join(',');
    },
    contextFor(c, s) { return model.buildContext(c, s.start, s.weeks, s.locked, s.employeeIds); },
    workOf(c, s) {
      // work é salvo na ordem de ctx.employees (nome); reconstruímos igual
      return model.decodeWork(s.work);
    },
    summarize(c, s) {
      const ctx = model.contextFor(c, s);
      const a = E.analyze(ctx, model.workOf(c, s));
      return { ctx, a };
    },
    createSchedule(c, start, weeks, res, ctx, label) {
      const s = { id: store.nextId(), start: ctx.start, weeks, status: res.status, work: model.encodeWork(res.work), locked: {},
        employeeIds: ctx.employees.map((e) => e.id), createdAt: Date.now(), history: [{ at: Date.now(), text: label || 'Escala gerada' }] };
      c.schedules.unshift(s); return s;
    },
  };

  /** Dados de exemplo para conhecer o sistema. */
  model.demo = function () {
    const c = model.newCompany('Mercado Exemplo');
    c.openWeekdays = [0, 1, 2, 3, 4, 5, 6]; c.openTime = '07:00'; c.closeTime = '21:00';
    const sec = model.addSector(c, 'Operacional');
    const caixa = model.addRole(c, 'Caixa', sec.id), estoque = model.addRole(c, 'Estoque', sec.id);
    for (let d = 0; d < 7; d++) { c.coverage[caixa.id][d] = [2, 3]; c.coverage[estoque.id][d] = [1, 2]; }
    ['Edilma', 'Vanessa', 'Neto', 'Maria'].forEach((n) => model.addEmployee(c, { name: n, mainRole: caixa.id, weeklyHours: 42 }));
    model.addEmployee(c, { name: 'Roque', mainRole: estoque.id, weeklyHours: 42 });
    model.addEmployee(c, { name: 'Joana', mainRole: estoque.id, extraRoles: [caixa.id], weeklyHours: 42 });
    model.addEmployee(c, { name: 'Paulo', mainRole: estoque.id, weeklyHours: 42 });
    return c;
  };

  GE.store = store; GE.model = model;
  if (typeof module !== 'undefined') module.exports = { store, model };
})(typeof window !== 'undefined' ? window : globalThis);
