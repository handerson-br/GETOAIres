const test = require('node:test');
const assert = require('node:assert');
global.localStorage = (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })();
const E = require('../js/engine.js');
const { store, model } = require('../js/store.js');

test('espaços de trabalho são isolados e persistem', () => {
  store.init();
  const a = store.current().id;
  store.data.companies.push(model.demo()); store.saveNow();
  store.createWorkspace('Outro');
  assert.strictEqual(store.data.companies.length, 0);
  store.switchTo(a);
  assert.strictEqual(store.data.companies.length, 1);
});

test('gera escala do exemplo, salva, recarrega e valida igual', () => {
  store.init();
  const c = store.data.companies[0];
  const ctx = model.buildContext(c, '2027-01-04', 4);
  const res = E.generate(ctx);
  assert.strictEqual(res.status, 'ok');
  const s = model.createSchedule(c, '2027-01-04', 4, res, ctx);
  store.saveNow();
  const raw = JSON.parse(localStorage.getItem('getoaires:v1:ws:' + store.current().id));
  const back = raw.companies[0].schedules[0];
  const { a } = model.summarize(raw.companies[0], back);
  assert.strictEqual(a.kpi.errors, 0); assert.strictEqual(a.kpi.coverage, 100);
  assert.ok(!model.isStale(c, s));
});

test('renomear funcionário não embaralha as colunas da escala', () => {
  const c = store.data.companies[0]; const s = c.schedules[0];
  const before = model.summarize(c, s).a.kpi;
  c.employees.find((e) => e.name === 'Edilma').name = 'Zuleica'; // muda a ordem alfabética
  const after = model.summarize(c, s).a.kpi;
  assert.deepStrictEqual(after, before);
});

test('travas por funcionário/data são convertidas e respeitadas', () => {
  const c = store.data.companies[0];
  const emp = c.employees[0];
  const locked = { [emp.id + '|2027-01-05']: false };
  const ctx = model.buildContext(c, '2027-01-04', 4, locked);
  const res = E.generate(ctx);
  const ei = ctx.employees.findIndex((e) => e.id === emp.id);
  assert.strictEqual(res.status, 'ok'); assert.strictEqual(res.work[ei][1], 0);
});

test('backup: exportar e importar', () => {
  const txt = store.exportAll();
  const n = store.importAll(txt);
  assert.ok(n >= 1 && store.workspaces().length >= 3);
  assert.throws(() => store.importAll('{"x":1}'));
});
