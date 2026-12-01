/* Componentes de interface: ícones, modal, confirmação, aviso, menus, carregamento. */
(function (root) {
  const GE = (root.GE = root.GE || {});
  const esc = GE.util.esc;
  const PATHS = {
    home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    building: 'M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M3 21h18M8 8h3M8 12h3M8 16h3',
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
    calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
    calcheck: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 16l2 2 4-4',
    shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
    database: 'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    plus: 'M12 5v14M5 12h14', trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
    edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
    download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
    upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
    printer: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
    refresh: 'M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15',
    alert: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
    check: 'M20 6 9 17l-5-5', info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
    chevron: 'm6 9 6 6 6-6', x: 'M18 6 6 18M6 6l12 12', menu: 'M3 12h18M3 6h18M3 18h18',
    clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2', undo: 'M3 7v6h6M3 13a9 9 0 1 0 3-7.7L3 8',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4', layers: 'm12 2 10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5',
    sparkle: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z', sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
    panel: 'M3 5h18v14H3zM9 5v14',
    folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  };
  const icon = (n, cls) => `<svg class="icon ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n] || ''}"/></svg>`;

  /* ---- avisos (toast) */
  function toast(msg, o) {
    o = o || {};
    let box = document.querySelector('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    const t = document.createElement('div'); t.className = 'toast';
    t.innerHTML = `<span>${esc(msg)}</span>${o.action ? `<button type="button">${esc(o.action.label)}</button>` : ''}`;
    box.appendChild(t);
    const kill = () => t.remove();
    if (o.action) t.querySelector('button').onclick = () => { o.action.fn(); kill(); };
    setTimeout(kill, o.ms || (o.action ? 7000 : 3800));
  }

  /* ---- modal */
  function modal(o) {
    const prev = document.activeElement;
    const ov = document.createElement('div'); ov.className = 'overlay';
    ov.innerHTML = `<div class="modal ${o.wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
      <div class="modal-head"><h2>${esc(o.title)}</h2><button class="btn ghost icon-only" data-close aria-label="Fechar">${icon('x')}</button></div>
      ${o.stepper ? `<div class="stepper">${o.stepper}</div>` : ''}
      <div class="modal-body">${o.body || ''}</div>
      <div class="modal-foot">${(o.foot || []).map((b, i) => `<button type="button" class="btn ${b.kind || ''}" data-b="${i}">${b.icon ? icon(b.icon) : ''}${esc(b.label)}</button>`).join('')}</div></div>`;
    document.body.appendChild(ov);
    const api = { el: ov, q: (s) => ov.querySelector(s), qa: (s) => [...ov.querySelectorAll(s)], close() { document.removeEventListener('keydown', onKey); ov.remove(); if (prev && prev.focus) try { prev.focus(); } catch (e) { /* ignore */ } } };
    const onKey = (e) => { if (e.key === 'Escape') { if (o.onClose) o.onClose(); api.close(); } };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) { if (o.onClose) o.onClose(); api.close(); } });
    ov.querySelector('[data-close]').onclick = () => { if (o.onClose) o.onClose(); api.close(); };
    (o.foot || []).forEach((b, i) => { ov.querySelector(`[data-b="${i}"]`).onclick = async () => { const r = b.onClick ? await b.onClick(api) : undefined; if (r !== false && !b.keep) api.close(); }; });
    const first = ov.querySelector('input:not([type=checkbox]):not([type=radio]), select, textarea') || ov.querySelector('.modal-foot .btn.primary');
    if (first) setTimeout(() => first.focus(), 30);
    if (o.onOpen) o.onOpen(api);
    return api;
  }
  const confirmBox = (o) => new Promise((resolve) => modal({
    title: o.title, body: `<p>${o.message}</p>`, onClose: () => resolve(false),
    foot: [{ label: 'Cancelar', onClick: () => resolve(false) }, { label: o.confirm || 'Confirmar', kind: o.danger ? 'danger' : 'primary', onClick: () => resolve(true) }],
  }));

  /* ---- carregamento (deixa o navegador pintar antes de trabalho pesado) */
  function busy(fn) {
    const el = document.createElement('div'); el.className = 'loading'; el.innerHTML = '<div class="spinner" role="progressbar" aria-label="Calculando"></div>';
    document.body.appendChild(el);
    return new Promise((resolve, reject) => requestAnimationFrame(() => setTimeout(() => {
      try { resolve(fn()); } catch (e) { reject(e); } finally { el.remove(); }
    }, 30)));
  }

  /* ---- menus suspensos: <div class="menu-wrap"><button data-menu>..</button><div class="menu">..</div></div> */
  function initMenus() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-menu]');
      document.querySelectorAll('.menu.open').forEach((m) => { if (!btn || m.parentElement !== btn.parentElement) { if (!m.contains(e.target) || e.target.closest('[data-close-menu]')) m.classList.remove('open'); } });
      if (btn) { const m = btn.parentElement.querySelector('.menu'); m.classList.toggle('open'); btn.setAttribute('aria-expanded', m.classList.contains('open')); }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')); });
  }

  GE.ui = { icon, toast, modal, confirm: confirmBox, busy, initMenus };
})(window);
