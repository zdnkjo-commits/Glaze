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
      update: inv('in:pw-update'), add: inv('in:pw-add'), neverRemove: inv('in:pw-never-remove'), importCSV: inv('in:pw-import')
    },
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
    box.style.cssText = `position:fixed;z-index:2147483647;left:${Math.round(r.left)}px;top:${Math.round(r.bottom + 6)}px;min-width:${Math.max(220, Math.round(r.width))}px;`;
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
  }

  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement)) return;
    if (el.type === 'password' || isUserField(el)) show(el); else hide();
  }, true);
  document.addEventListener('focusout', () => setTimeout(() => { if (box && !box.matches(':hover')) hide(); }, 120), true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); }, true);
  window.addEventListener('scroll', hide, true);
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
}
