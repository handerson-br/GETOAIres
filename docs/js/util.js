/* Utilidades gerais (datas ISO, escape, ids, download). Sem dependências. */
(function (root) {
  const GE = (root.GE = root.GE || {});
  const pad2 = (n) => String(n).padStart(2, '0');
  const parseISO = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const toISO = (dt) => `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  const addDays = (iso, n) => { const d = parseISO(iso); d.setUTCDate(d.getUTCDate() + n); return toISO(d); };
  const weekday = (iso) => (parseISO(iso).getUTCDay() + 6) % 7; // 0 = segunda
  const mondayOf = (iso) => addDays(iso, -weekday(iso));
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  const fmtDM = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const fmtBR = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const WD = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
  const WD_LONG = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hm = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const minToHM = (m) => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`; };
  const hoursBetween = (a, b) => Math.max(0, (hm(b) - hm(a)) / 60);
  const fmtH = (h) => { const r = Math.round(h * 10) / 10; return `${String(r).replace('.', ',')}h`; };
  function download(name, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const util = { pad2, parseISO, toISO, addDays, weekday, mondayOf, todayISO, fmtDM, fmtBR, WD, WD_LONG, esc, hm, minToHM, hoursBetween, fmtH, download };
  GE.util = util;
  if (typeof module !== 'undefined') module.exports = util;
})(typeof window !== 'undefined' ? window : globalThis);
