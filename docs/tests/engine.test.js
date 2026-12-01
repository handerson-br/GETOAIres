const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/engine.js');
const R = require('../js/rules.js');

const emp = (id, name, mainRole, extra = [], weeklyHours = 40, o = {}) => ({ id, name, mainRole, extraRoles: extra, weeklyHours, ...o });
const covAll = (role, mn, ds) => ({ [role]: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [mn, ds ?? mn]])) });
const mk = (employees, roles, coverage, o = {}) => E.makeContext({ start: '2027-01-04', weeks: 4, employees, roles, coverage, ...o });
function valid(ctx, res) {
  assert.strictEqual(res.status, 'ok', JSON.stringify(res.reasons));
  const { alerts } = E.validate(ctx, res.work);
  assert.deepStrictEqual(alerts.filter((a) => a.severity === 'error'), []);
}

test('dois caixas, mínimo um: nunca folgam juntos', () => {
  const ctx = mk([emp(1, 'Edilma', 1), emp(2, 'Vanessa', 1)], { 1: 'Caixa' }, covAll(1, 1));
  const res = E.generate(ctx); valid(ctx, res);
  for (let i = 0; i < ctx.ndays; i++) assert.ok(res.work[0][i] || res.work[1][i], 'dia ' + i + ' sem caixa');
});

test('três caixas, mínimo dois', () => {
  const ctx = mk([1, 2, 3].map((i) => emp(i, 'C' + i, 1)), { 1: 'Caixa' }, covAll(1, 2));
  const res = E.generate(ctx); valid(ctx, res);
  for (let i = 0; i < ctx.ndays; i++) assert.ok(res.work[0][i] + res.work[1][i] + res.work[2][i] >= 2);
});

test('duas funções no mesmo setor são tratadas separadamente', () => {
  const emps = [emp(1, 'A', 1), emp(2, 'B', 1), emp(3, 'C', 2), emp(4, 'D', 2), emp(5, 'E', 2)];
  const cov = { 1: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [1, 1]])), 2: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [2, 2]])) };
  const ctx = mk(emps, { 1: 'Caixa', 2: 'Estoque' }, cov);
  const res = E.generate(ctx); valid(ctx, res);
  for (let i = 0; i < ctx.ndays; i++) {
    assert.ok(res.work[0][i] || res.work[1][i]);
    assert.ok(res.work[2][i] + res.work[3][i] + res.work[4][i] >= 2);
  }
});

test('funcionário com duas habilidades cobre função alternativa', () => {
  const emps = [emp(1, 'Maria', 1), emp(2, 'Joana', 2, [1]), emp(3, 'Roque', 2)];
  const one = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [1, 1]]));
  const ctx = mk(emps, { 1: 'Caixa', 2: 'Estoque' }, { 1: one, 2: one });
  valid(ctx, E.generate(ctx));
});

test('equipe insuficiente explica o déficit e sugere contratação', () => {
  const ctx = mk([emp(1, 'A', 1), emp(2, 'B', 1)], { 1: 'Caixa' }, covAll(1, 2));
  const res = E.generate(ctx);
  assert.strictEqual(res.status, 'infeasible');
  const txt = res.reasons.map((r) => r.message + (r.suggestion || '')).join(' ');
  assert.ok(txt.includes('Caixa') && txt.includes('Contratar'));
});

test('equipe insuficiente gera com déficit quando autorizado', () => {
  const ctx = mk([emp(1, 'A', 1), emp(2, 'B', 1)], { 1: 'Caixa' }, covAll(1, 2));
  const res = E.generate(ctx, { allowDeficit: true });
  assert.ok(['partial', 'ok'].includes(res.status));
  assert.ok(E.validate(ctx, res.work).alerts.some((a) => a.code === 'COBERTURA_MINIMA'));
});

test('edição manual é revalidada', () => {
  const ctx = mk([emp(1, 'A', 1), emp(2, 'B', 1)], { 1: 'Caixa' }, covAll(1, 1), { weeks: 1 });
  const res = E.generate(ctx); valid(ctx, res);
  const w = res.work.map((r) => r.slice());
  const day = [...Array(7).keys()].find((i) => w[0][i]);
  w[0][day] = 0; w[1][day] = 0;
  assert.ok(E.validate(ctx, w).alerts.some((a) => a.code === 'COBERTURA_MINIMA'));
});

test('quatro semanas preservam as regras', () => {
  const emps = [...Array(8).keys()].map((i) => emp(i + 1, 'F' + i, i < 4 ? 1 : 2));
  const cov = { 1: Object.fromEntries([...Array(7).keys()].map((d) => [d, [2, 3]])), 2: Object.fromEntries([...Array(7).keys()].map((d) => [d, [1, 2]])) };
  const ctx = mk(emps, { 1: 'Caixa', 2: 'Estoque' }, cov);
  const res = E.generate(ctx); valid(ctx, res);
  res.work.forEach((row) => {
    for (let w = 0; w < 4; w++) assert.strictEqual(row.slice(w * 7, w * 7 + 7).reduce((a, b) => a + b, 0), 5);
    let run = 0, best = 0; row.forEach((v) => { run = v ? run + 1 : 0; best = Math.max(best, run); });
    assert.ok(best <= 6);
  });
});

test('regras trabalhistas: vigência 2026–2030', () => {
  const L = R.DEFAULT_LABOR_RULES;
  assert.strictEqual(R.weeklyLimit('2026-12-15', L), 44);
  assert.strictEqual(R.weeklyLimit('2026-12-16', L), 42);
  assert.strictEqual(R.weeklyLimit('2027-12-15', L), 42);
  assert.strictEqual(R.weeklyLimit('2027-12-16', L), 40);
  assert.strictEqual(R.weeklyLimit('2030-06-01', L), 40);
  assert.strictEqual(R.restDaysRequired('2027-01-01', L), 2);
});

test('carga acima do teto gera aviso', () => {
  const ctx = mk([emp(1, 'A', 1, [], 44)], { 1: 'Caixa' }, covAll(1, 0, 0), { weeks: 1 });
  const { alerts } = E.validate(ctx, [Uint8Array.from([1, 1, 1, 1, 1, 0, 0])]);
  assert.ok(alerts.some((a) => a.code === 'CARGA_ACIMA_DO_TETO'));
});

test('meio expediente do sábado compensa horas e avisa jornada diária', () => {
  const cfg = { 5: { half: true, hours: 4, close: '12:00' } };
  const ctx = mk([emp(1, 'A', 1, [], 40)], { 1: 'Caixa' }, covAll(1, 0, 0), { weeks: 1, dayConfig: cfg });
  const dh = E.hoursByDay(ctx, ctx.employees[0], 0, [0, 1, 2, 3, 5]);
  assert.strictEqual(dh[5], 4); assert.ok(Math.abs(dh[0] - 9) < 1e-9);
  const { alerts } = E.validate(ctx, [Uint8Array.from([1, 1, 1, 1, 0, 1, 0])]);
  const a = alerts.find((x) => x.code === 'JORNADA_DIARIA');
  assert.ok(a && a.severity === 'warning' && a.message.includes('meio expediente'));
});

test('jornada diária acima de 10h com meio expediente é erro', () => {
  const cfg = { 5: { half: true, hours: 2, close: '10:00' } };
  const ctx = mk([emp(1, 'A', 1, [], 42)], { 1: 'Caixa' }, covAll(1, 0, 0), { weeks: 1, dayConfig: cfg });
  const { alerts } = E.validate(ctx, [Uint8Array.from([1, 1, 0, 1, 0, 1, 0])]);
  assert.ok(alerts.some((x) => x.code === 'JORNADA_DIARIA' && x.severity === 'error'));
});

test('células travadas (edições manuais) são preservadas', () => {
  const ctx = mk([1, 2, 3].map((i) => emp(i, 'F' + i, 1)), { 1: 'Caixa' }, covAll(1, 1), { weeks: 2 });
  ctx.locked = new Map([['0|0', false], ['0|1', false], ['1|2', true]]);
  const res = E.generate(ctx); valid(ctx, res);
  assert.ok(!res.work[0][0] && !res.work[0][1] && res.work[1][2]);
});

test('travas acima dos dias do modelo tornam a geração inviável', () => {
  const ctx = mk([emp(1, 'A', 1), emp(2, 'B', 1)], { 1: 'Caixa' }, covAll(1, 0, 0), { weeks: 1 });
  ctx.locked = new Map([...Array(6).keys()].map((i) => ['0|' + i, true]));
  const res = E.generate(ctx);
  assert.strictEqual(res.status, 'infeasible');
  assert.ok(res.reasons.some((r) => r.code === 'EDICAO_EXCEDE_DIAS'));
});

test('desempenho: 30 pessoas, 4 semanas', () => {
  const emps = [...Array(30).keys()].map((i) => emp(i + 1, 'F' + i, 1 + (i % 4), i % 3 === 0 ? [1 + ((i + 1) % 4)] : []));
  const cov = {}; [1, 2, 3, 4].forEach((r) => { cov[r] = Object.fromEntries([...Array(7).keys()].map((d) => [d, [3, 4]])); });
  const ctx = mk(emps, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' }, cov);
  const t = Date.now(); const res = E.generate(ctx); const ms = Date.now() - t;
  valid(ctx, res); console.log('  30x4 em ' + ms + ' ms');
  assert.ok(ms < 20000);
});
