/* Regras trabalhistas (separadas do motor de cobertura). Editáveis pelo usuário em "Regras".
   Fonte da tabela padrão: Emenda Constitucional 141/2026 (PEC 221/2019):
   44h até 15/12/2026 · 42h e 2 dias de descanso desde 16/12/2026 · 40h desde 16/12/2027.
   Não é garantia de conformidade legal: valide com convenções/acordos coletivos. */
(function (root) {
  const GE = (root.GE = root.GE || {});
  const DEFAULT_LABOR_RULES = {
    version: 'EC141-2026',
    disclaimer: 'Parâmetros configuráveis. Não garantem conformidade legal: valide com as convenções e acordos coletivos aplicáveis.',
    maxDailyHours: 8,
    maxDailyHoursWithAgreement: 10,
    minInterjornadaHours: 11,
    maxConsecutiveDays: 6,
    periods: [
      { from: '1988-10-05', weeklyMax: 44, restDays: 1 },
      { from: '2026-12-16', weeklyMax: 42, restDays: 2 },
      { from: '2027-12-16', weeklyMax: 40, restDays: 2 },
    ],
  };
  const MODELS = { '5x2': 5, '6x1': 6, '4x3': 4 };
  const periodFor = (iso, rules) => {
    let cur = rules.periods[0];
    [...rules.periods].sort((a, b) => a.from.localeCompare(b.from)).forEach((p) => { if (p.from <= iso) cur = p; });
    return cur;
  };
  const rules = {
    DEFAULT_LABOR_RULES, MODELS, periodFor,
    weeklyLimit: (iso, r) => Number(periodFor(iso, r).weeklyMax),
    restDaysRequired: (iso, r) => Number(periodFor(iso, r).restDays),
    workDaysForModel: (m) => MODELS[m] || 5,
  };
  GE.rules = rules;
  if (typeof module !== 'undefined') module.exports = rules;
})(typeof window !== 'undefined' ? window : globalThis);
