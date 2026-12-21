// Préchargement des pages.
// - Pages internes (glaze://) : API de Glaze.
// - Sites web : remplissage des mots de passe (monde isolé, la page n'a accès à rien).
const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'glaze:') {
  const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
  contextBridge.exposeInMainWorld('aerogel', {
    get: inv('in:get'),
    set: inv('in:set'),
    navigate: (input, newTab) => ipcRenderer.invoke('in:navigate', input, !!newTab),
    preconnect: inv('in:preconnect'),
    addBookmark: inv('in:add-bookmark'),
    removeBookmark: inv('in:remove-bookmark'),
    pinBookmark: inv('in:pin-bookmark'),
    removeHistory: inv('in:remove-history'),
    clearHistory: inv('in:clear-history'),
    usage: inv('in:usage'),
    closeTab: inv('in:tab-close'),
    sleepTab: inv('in:tab-sleep'),
    activateTab: inv('in:tab-activate'),
    closePanel: inv('in:panel-close'),
    sleepAll: inv('in:sleep-all'),
    defaultBrowser: inv('in:default-browser'),
    confirm: inv('in:confirm'),
    reader: inv('in:reader'),
    welcomeDone: inv('in:welcome-done'),
    welcomeShow: inv('in:welcome-show'),
    notesGet: inv('in:notes-get'),
    notesSet: inv('in:notes-set'),
    stats: inv('in:stats'),
    statsReset: inv('in:stats-reset'),
    allowRemove: inv('in:allow-remove'),
    allowAdd: inv('in:allow-add'),
    pickWallpaper: inv('in:pick-wallpaper'),
    clearWallpaper: inv('in:clear-wallpaper'),
    limitsStats: inv('in:limits-stats'),
    vpn: { get: inv('in:vpn-get'), toggle: inv('in:vpn-toggle'), select: inv('in:vpn-select'), country: inv('in:vpn-country'), save: inv('in:vpn-save'), del: inv('in:vpn-del'), ip: inv('in:vpn-ip') },
    updateCheck: inv('in:update-check'),
    updateInstall: inv('in:update-install'),
    dl: {
      list: inv('in:dl-list'), open: inv('in:dl-open'), show: inv('in:dl-show'), folder: inv('in:dl-folder'),
      cancel: inv('in:dl-cancel'), pause: inv('in:dl-pause'), retry: inv('in:dl-retry'), remove: inv('in:dl-remove'), clear: inv('in:dl-clear'), vt: inv('in:dl-vt')
    },
    pw: {
      list: inv('in:pw-list'), reveal: inv('in:pw-reveal'), copy: inv('in:pw-copy'), remove: inv('in:pw-delete'),
      update: inv('in:pw-update'), add: inv('in:pw-add'), neverRemove: inv('in:pw-never-remove'), importCSV: inv('in:pw-import'), check: inv('in:pw-check'), change: inv('in:pw-change'), leaks: inv('in:pw-leaks')
    },
    sync: { status: inv('in:sync-status'), enable: inv('in:sync-enable'), disable: inv('in:sync-disable'), now: inv('in:sync-now'), code: inv('in:sync-code'), rename: inv('in:sync-rename'), pick: inv('in:sync-pick'), openTab: inv('in:sync-open-tab') },
    importer: { detect: inv('in:import-detect'), run: inv('in:import-run') },
    onUpdate: (fn) => ipcRenderer.on('internal-update', () => fn())
  });
} else if (/^https?:$/.test(location.protocol)) {
  // Pages de connexion Google : même identité « Firefox » côté JavaScript
  if (/^accounts\.(google|youtube)\.com$/i.test(location.hostname)) {
    const { webFrame } = require('electron');
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0';
    webFrame.executeJavaScript(`(() => {
      const ua = ${JSON.stringify(ua)};
      const def = (k, v) => { try { Object.defineProperty(Navigator.prototype, k, { get: () => v, configurable: true }); } catch (e) {} };
      def('userAgentData', undefined); def('userAgent', ua); def('appVersion', '5.0 (Windows)'); def('vendor', ''); def('platform', 'Win32');
      try { delete window.chrome; } catch (e) {}
    })()`).catch(() => {});
  }
  // ---------------- Mots de passe ----------------
  let accounts = null;
  let lastUser = '';
  let box = null;
  let sentAt = 0;
  const USER_RE = /user|mail|login|identifiant|pseudo|account|compte|phone|tel|nom d/i;

  const getAccounts = async () => {
    if (accounts === null) { try { accounts = await ipcRenderer.invoke('pw:list'); } catch { accounts = []; } }
    return accounts;
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const isUserField = (el) => el instanceof HTMLInputElement && ['text', 'email', 'tel', ''].includes(el.type) &&
    (el.autocomplete === 'username' || el.type === 'email' || USER_RE.test([el.name, el.id, el.autocomplete, el.placeholder, el.getAttribute('aria-label')].join(' ')));
  const scope = (el) => el.form || el.closest('form') || document;
  const pwField = (root) => [...root.querySelectorAll('input[type=password]')].find(visible);
  const userField = (root, pw) => {
    const inputs = [...root.querySelectorAll('input')].filter(i => visible(i) && ['text', 'email', 'tel', ''].includes(i.type));
    if (!pw) return inputs.find(isUserField) || null;
    const before = inputs.filter(i => i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING);
    return before.reverse().find(isUserField) || before[0] || null;
  };
  const setValue = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    el.focus();
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const hide = () => { if (box) { box.remove(); box = null; } };

  async function show(el) {
    const acc = await getAccounts();
    if (!acc.length || document.activeElement !== el) return;
    hide();
    const r = el.getBoundingClientRect();
    box = document.createElement('div');
    box.style.cssText = `position:fixed;z-index:2147483647;margin:0;padding:0;border:0;background:transparent;overflow:visible;inset:auto;left:${Math.round(r.left)}px;top:${Math.round(r.bottom + 6)}px;min-width:${Math.max(220, Math.round(r.width))}px;`;
    box._for = el;
    const sh = box.attachShadow({ mode: 'closed' });
    sh.innerHTML = `<style>
      .w{font:500 13px/1.3 "Segoe UI",system-ui,sans-serif;color:#eef3ff;background:rgba(14,22,52,.92);backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.16);border-radius:14px;padding:6px;box-shadow:0 18px 40px rgba(0,0,0,.35);animation:in .18s ease}
      @keyframes in{from{opacity:0;transform:translateY(-4px)}}
      .h{font-size:11px;color:#a9b6d6;padding:4px 8px 6px;display:flex;gap:6px;align-items:center}
      button{all:unset;display:flex;gap:10px;align-items:center;width:calc(100% - 16px);padding:8px;border-radius:10px;cursor:pointer}
      button:hover,button:focus{background:rgba(255,255,255,.1)}
      .a{width:26px;height:26px;border-radius:8px;background:linear-gradient(135deg,#6f9bff,#47d7ff);display:flex;align-items:center;justify-content:center;font-weight:800;color:#fff}
      .d{color:#a9b6d6;font-size:11.5px}</style>
      <div class="w"><div class="h">🔑 Glaze · mots de passe enregistrés</div></div>`;
    const w = sh.querySelector('.w');
    for (const a of acc) {
      const b = document.createElement('button');
      const av = document.createElement('span'); av.className = 'a'; av.textContent = (a.username || '?')[0].toUpperCase();
      const t = document.createElement('span'); t.innerHTML = '<div></div><div class="d">••••••••</div>'; t.firstChild.textContent = a.username || '(sans identifiant)';
      b.append(av, t);
      b.addEventListener('mousedown', async (ev) => {
        ev.preventDefault();
        const c = await ipcRenderer.invoke('pw:fill', a.id);
        hide();
        if (!c) return;
        const root = scope(el);
        const pw = el.type === 'password' ? el : pwField(root);
        const us = el.type === 'password' ? userField(root, el) : el;
        if (us && c.username) setValue(us, c.username);
        if (pw) setValue(pw, c.password);
        lastUser = c.username;
      });
      w.appendChild(b);
    }
    document.documentElement.appendChild(box);
    // au-dessus de tout, même des fenêtres de connexion modales du site
    try { box.popover = 'manual'; box.showPopover(); } catch {}
  }
  function place() {
    if (!box || !box._for || !box._for.isConnected) return hide();
    const r = box._for.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return hide();
    box.style.left = Math.round(r.left) + 'px'; box.style.top = Math.round(r.bottom + 6) + 'px';
  }
  // Pré-remplissage automatique (comme Chrome) : dès qu'un formulaire de connexion visible apparaît
  const autoDone = new WeakSet();
  async function autofill() {
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    const pw = pwField(document);
    if (!pw || autoDone.has(pw) || pw.value || pw.autocomplete === 'new-password') return;
    autoDone.add(pw);
    const acc = await getAccounts();
    if (!acc.length) return;
    const root = scope(pw);
    const us = userField(root, pw);
    // plusieurs comptes : on remplit seulement si l'identifiant déjà tapé en désigne un
    let pick = acc.length === 1 ? acc[0] : (us && us.value ? acc.find(a => a.username.toLowerCase() === us.value.trim().toLowerCase()) : null);
    if (!pick) return;
    const c = await ipcRenderer.invoke('pw:fill', pick.id);
    if (!c || pw.value) return;
    const active = document.activeElement;
    if (us && c.username && !us.value) setValue(us, c.username);
    setValue(pw, c.password);
    pw.style.backgroundColor = 'rgba(111,155,255,.14)';
    if (active && active !== document.body) try { active.focus(); } catch {} else pw.blur();
  }
  let afT = null;
  const kickAuto = () => { clearTimeout(afT); afT = setTimeout(autofill, 400); };
  addEventListener('DOMContentLoaded', kickAuto); addEventListener('load', kickAuto);
  new MutationObserver(() => { if (document.querySelector('input[type=password]')) kickAuto(); }).observe(document, { childList: true, subtree: true });

  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement)) return;
    if (el.type === 'password' || isUserField(el)) show(el); else hide();
  }, true);
  document.addEventListener('mousedown', (e) => {
    const el = e.target;
    if (el instanceof HTMLInputElement && el === document.activeElement && !box && (el.type === 'password' || isUserField(el))) setTimeout(() => show(el), 0);
  }, true);
  document.addEventListener('focusout', () => setTimeout(() => { if (box && !box.matches(':hover')) hide(); }, 120), true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); }, true);
  window.addEventListener('scroll', place, true); window.addEventListener('resize', place);
  document.addEventListener('change', (e) => { if (isUserField(e.target) && e.target.value) lastUser = e.target.value; }, true);

  function capture(root) {
    const pw = pwField(root || document) || pwField(document);
    if (!pw || !pw.value) return;
    if (Date.now() - sentAt < 1500) return;
    sentAt = Date.now();
    const us = userField(scope(pw), pw);
    const username = (us && us.value) || lastUser || '';
    ipcRenderer.send('pw:captured', { username, password: pw.value });
    accounts = null;
  }
  // Gestes de souris : clic droit maintenu + glisser
  let g = null, gestureDone = 0, gesturesOn = true;
  ipcRenderer.invoke('gesture-enabled').then(v => { gesturesOn = !!v; }).catch(() => {});
  document.addEventListener('mousedown', (e) => { if (e.button === 2 && gesturesOn) g = { x: e.clientX, y: e.clientY, path: '' }; }, true);
  document.addEventListener('mousemove', (e) => {
    if (!g || !(e.buttons & 2)) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (Math.hypot(dx, dy) < 40) return;
    const d = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U');
    if (g.path.slice(-1) !== d) g.path += d;
    g.x = e.clientX; g.y = e.clientY;
  }, true);
  document.addEventListener('mouseup', (e) => {
    if (e.button !== 2 || !g) return;
    const p = g.path; g = null;
    if (['L', 'R', 'U', 'D', 'DR'].includes(p)) { gestureDone = Date.now(); ipcRenderer.send('gesture', p); }
  }, true);
  document.addEventListener('contextmenu', (e) => { if (Date.now() - gestureDone < 600) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  // Survol d'un lien : on prépare la connexion au site pour que le clic soit instantané
  let hoverT = null;
  document.addEventListener('mouseover', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    clearTimeout(hoverT);
    if (!a || !/^https?:/i.test(a.href)) return;
    hoverT = setTimeout(() => { try { const u = new URL(a.href); if (u.origin !== location.origin) ipcRenderer.send('hover-link', u.origin); } catch {} }, 90);
  }, { capture: true, passive: true });

  // Maj + clic sur un lien : aperçu sans quitter la page
  document.addEventListener('click', (e) => {
    if (!e.shiftKey || e.button !== 0 || e.ctrlKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || !/^https?:/i.test(a.href)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    ipcRenderer.send('peek', a.href);
  }, true);
  document.addEventListener('submit', (e) => capture(e.target), true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'password') capture(scope(e.target)); }, true);
  // clic sur un vrai bouton de connexion (pas sur l'œil « afficher le mot de passe »)
  const LOGIN_RE = /connexion|connecter|se connecter|log ?in|sign ?in|suivant|next|continuer|continue|valider|envoyer|s'inscrire|inscription|sign ?up|créer|register|ok$/i;
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button, input[type=submit], [role=button]');
    if (!b) return;
    const isSubmit = (b.tagName === 'BUTTON' && (b.type === 'submit' || !b.getAttribute('type')) && b.form) || (b.tagName === 'INPUT' && b.type === 'submit');
    const label = (b.innerText || b.value || b.getAttribute('aria-label') || '').trim().slice(0, 40);
    if (!isSubmit && !LOGIN_RE.test(label)) return;
    const root = scope(b);
    if (pwField(root)) setTimeout(() => capture(root), 0);
  }, true);

  // ---------------- Codes promo automatiques ----------------
  // Repère la case « code promo » d'un panier, teste les codes connus un par un et garde celui qui fait le plus baisser le total.
  if (window.top === window) setupPromo();
  function setupPromo() {
    const FIELD_RE = /promo|coupon|voucher|discount|r[ée]duc|code ?(cadeau|avantage|de r[ée]duction)|bon d.achat|gift ?code|codepromo/i;
    const BTN_RE = /^(appliquer|apply|valider|ok|utiliser|ajouter|use|redeem|submit|activer|envoyer|go|►|→|>)$/i;
    const KEY = 'glaze-promo-run';
    let pill = null, running = false, codes = null, enabled = null;
    const attrs = (el) => [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.getAttribute('autocomplete'), el.className, (el.labels && el.labels[0] && el.labels[0].innerText) || ''].join(' ');
    function findField() {
      for (const el of document.querySelectorAll('input:not([type=hidden]):not([type=password]):not([type=checkbox]):not([type=radio]):not([type=email])')) {
        if (!el.offsetParent || el.disabled || el.readOnly) continue;
        if (FIELD_RE.test(attrs(el))) return el;
      }
      return null;
    }
    function findButton(input) {
      const near = [];
      let node = input.parentElement;
      for (let d = 0; node && d < 4; d++, node = node.parentElement) near.push(...node.querySelectorAll('button, input[type=submit], [role=button]'));
      const vis = near.filter(b => b.offsetParent && !b.disabled);
      return vis.find(b => BTN_RE.test((b.innerText || b.value || b.getAttribute('aria-label') || '').trim())) || (input.form && [...input.form.querySelectorAll('button, input[type=submit]')].find(b => b.offsetParent)) || vis[0] || null;
    }
    const PRICE = /(\d{1,3}(?:[ \u00a0.\u202f]\d{3})*(?:[.,]\d{2})|\d+(?:[.,]\d{2})?)\s*(?:€|eur|\$|£)|(?:€|\$|£)\s*(\d{1,3}(?:[ ,.\u00a0]\d{3})*(?:[.,]\d{2})?)/i;
    const num = (t) => { const m = String(t).match(PRICE); if (!m) return null; let v = (m[1] || m[2]).replace(/[ \u00a0\u202f]/g, ''); if (/,\d{2}$/.test(v)) v = v.replace(/\./g, '').replace(',', '.'); else v = v.replace(/,/g, ''); const n = parseFloat(v); return isFinite(n) ? n : null; };
    function readTotal() {
      let best = null;
      for (const el of document.querySelectorAll('div, span, td, th, p, li, dd, dt, strong, b')) {
        if (!el.offsetParent || el.children.length > 6) continue;
        const t = (el.innerText || '').trim();
        if (t.length > 80 || !/total|à payer|montant/i.test(t) || /sous[- ]?total|subtotal|hors|ht\b|économ|savings?/i.test(t)) continue;
        let v = num(t);
        if (v === null) { const sib = el.nextElementSibling || (el.parentElement && el.parentElement.lastElementChild); if (sib) v = num(sib.innerText || ''); }
        if (v !== null) best = v; // le dernier « total » de la page est en général le total final
      }
      return best;
    }
    function setValue(input, v) {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      input.focus(); set.call(input, v);
      input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    async function settle() { // attend que la page ait fini de réagir
      let last = document.body.innerHTML.length, still = 0;
      for (let i = 0; i < 25 && still < 3; i++) { await wait(200); const n = document.body.innerHTML.length; still = n === last ? still + 1 : 0; last = n; }
    }
    async function apply(code) {
      const input = findField(); if (!input) return false;
      setValue(input, code);
      const btn = findButton(input);
      if (btn) btn.click(); else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await settle();
      return true;
    }
    function saveRun(r) { try { sessionStorage.setItem(KEY, JSON.stringify(r)); } catch {} }
    function loadRun() { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } }
    function clearRun() { try { sessionStorage.removeItem(KEY); } catch {} }
    async function run(resume) {
      if (running) return; running = true;
      const r = resume || { codes: codes.slice(0, 25), i: 0, base: readTotal(), results: [] };
      saveRun(r);
      for (; r.i < r.codes.length; r.i++) {
        label(`Glaze teste ${r.i + 1}/${r.codes.length}…`, true);
        saveRun({ ...r, i: r.i + 1 }); // si la page se recharge, on reprend au code suivant
        if (!await apply(r.codes[r.i])) break;
        r.results.push({ code: r.codes[r.i], total: readTotal() });
        saveRun({ ...r, i: r.i + 1 });
      }
      finish(r);
    }
    async function finish(r) {
      clearRun();
      const ok = r.results.filter(x => x.total !== null && r.base !== null && x.total < r.base - 0.009).sort((a, b) => a.total - b.total);
      const best = ok[0];
      if (best) { await apply(best.code); ipcRenderer.send('promo:result', { host: location.hostname, code: best.code, saved: Math.round((r.base - best.total) * 100) / 100, tried: r.results.length }); label(`Code ${best.code} appliqué`, false); }
      else { const input = findField(); if (input) setValue(input, ''); ipcRenderer.send('promo:result', { host: location.hostname, code: null, tried: r.results.length, noTotal: r.base === null }); label('Aucun code n\'a marché', false); }
      running = false; enabled = false; // une seule fois par page
      setTimeout(() => { if (pill) { pill.remove(); pill = null; } }, 6000);
    }
    function label(text, busy) {
      if (!pill) return;
      const b = pill.shadowRoot.querySelector('button'); b.textContent = text; b.disabled = !!busy;
    }
    function showPill(input) {
      if (pill || !codes || !codes.length) return;
      pill = document.createElement('glaze-promo');
      const sh = pill.attachShadow({ mode: 'closed' });
      sh.innerHTML = `<style>button{all:initial;font:600 12.5px system-ui,"Segoe UI",sans-serif;color:#fff;background:linear-gradient(135deg,#5fd0ff,#7a6bff);padding:7px 12px;border-radius:999px;cursor:pointer;box-shadow:0 8px 22px -8px #6a6bff;white-space:nowrap}button:disabled{opacity:.85;cursor:default}span{all:initial;font:600 14px system-ui;color:#fff;margin-left:6px;cursor:pointer}</style><button></button><span title="Fermer">×</span>`;
      sh.querySelector('button').textContent = `Glaze : tester ${codes.length} code${codes.length > 1 ? 's' : ''} promo`;
      sh.querySelector('button').onclick = () => run(null);
      sh.querySelector('span').onclick = () => { pill.remove(); pill = null; enabled = false; };
      Object.assign(pill.style, { position: 'fixed', zIndex: 2147483647, display: 'flex', alignItems: 'center' });
      const place = () => { if (!pill) return; const r = input.getBoundingClientRect(); pill.style.left = Math.max(8, Math.min(innerWidth - 300, r.left)) + 'px'; pill.style.top = (r.bottom + 6 > innerHeight - 40 ? r.top - 40 : r.bottom + 6) + 'px'; };
      place(); addEventListener('scroll', place, { passive: true }); addEventListener('resize', place);
      document.documentElement.appendChild(pill);
    }
    async function check() {
      if (enabled === false || running) return;
      const input = findField(); if (!input) return;
      if (codes === null) {
        codes = [];
        try { const r = await ipcRenderer.invoke('promo:codes', location.hostname); enabled = r.enabled; codes = r.codes || []; } catch {}
      }
      if (!enabled) return;
      const resume = loadRun();
      if (resume && resume.i < resume.codes.length) { showPill(input); run(resume); return; }
      if (resume) { showPill(input); finish(resume); return; }
      showPill(input);
    }
    // retient les codes que tu tapes toi-même (pour les retester plus tard sur ce site)
    document.addEventListener('change', (e) => {
      const el = e.target; if (running || !(el instanceof HTMLInputElement) || !FIELD_RE.test(attrs(el))) return;
      const v = el.value.trim(); if (/^[A-Za-z0-9_-]{3,30}$/.test(v)) ipcRenderer.send('promo:typed', { host: location.hostname, code: v });
    }, true);
    let t = null;
    const kick = () => { clearTimeout(t); t = setTimeout(check, 700); };
    addEventListener('DOMContentLoaded', kick);
    new MutationObserver(() => { if (!pill && enabled !== false) kick(); }).observe(document, { childList: true, subtree: true });
  }
}
