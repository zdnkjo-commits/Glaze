'use strict';
const $ = (id) => document.getElementById(id);
const tabsEl = $('tabs');
const omni = $('omni');
let state = null;
let winIdle = false;
let editing = false;
let lastLoading = false;
let lastBookmarked = false;
const tabNodes = new Map(); // id -> element

const ICON_AUDIO = '<svg class="audio" viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function letter(t) {
  if (t.home) return 'A';
  try { return new URL(t.url).hostname.replace(/^www\./, '')[0].toUpperCase(); } catch { return '•'; }
}

function buildTab(t) {
  const el = document.createElement('div');
  el.className = 'tab enter';
  el.setAttribute('role', 'tab');
  el.draggable = true;
  el.dataset.id = t.id;
  el.innerHTML = `<span class="spin"></span><span class="fav"></span><span class="title"></span><span class="zz">zZ</span>${ICON_AUDIO}<button class="x" aria-label="Fermer l'onglet">${ICON_X}</button>`;
  setTimeout(() => el.classList.remove('enter'), 650); // même si l'animation ne se joue pas (mode jeu, fenêtre cachée)
  el.addEventListener('mousedown', (e) => {
    if (e.button === 1) { e.preventDefault(); closeTab(t.id); }
    else if (e.button === 0 && !e.target.closest('.x')) window.aero.activate(t.id);
  });
  el.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); closeTab(t.id); });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); window.aero.tabMenu(t.id); });
  el.querySelector('.audio').addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); window.aero.mute(t.id); });
  el.addEventListener('dragstart', (e) => { el.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(t.id)); });
  el.addEventListener('dragend', (e) => { el.classList.remove('dragging'); sendOrder(); if (e.dataTransfer && e.dataTransfer.dropEffect === 'none') window.aero.detach(t.id); });
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    const dragging = tabsEl.querySelector('.dragging');
    if (!dragging || dragging === el) return;
    const r = el.getBoundingClientRect();
    const after = e.clientX > r.left + r.width / 2;
    tabsEl.insertBefore(dragging, after ? el.nextSibling : el);
  });
  return el;
}

function sendOrder() {
  const ids = [...tabsEl.querySelectorAll('.tab:not(.leaving)')].map(n => Number(n.dataset.id));
  window.aero.reorder(ids);
}

function closeTab(id) {
  const el = tabNodes.get(id);
  if (el) el.classList.add('leaving');
  setTimeout(() => window.aero.close(id), document.body.classList.contains('game') ? 0 : 170);
}

function renderTabs(s) {
  const seen = new Set();
  s.tabs.filter(t => t.cat === s.activeCat).forEach((t, i) => {
    seen.add(t.id);
    let el = tabNodes.get(t.id);
    if (!el) { el = buildTab(t); tabNodes.set(t.id, el); }
    if (tabsEl.children[i] !== el && !el.classList.contains('dragging')) tabsEl.insertBefore(el, tabsEl.children[i] || null);
    el.classList.toggle('active', t.id === s.activeId);
    el.classList.toggle('loading', !!t.loading);
    el.classList.toggle('sleeping', !!t.sleeping);
    el.classList.toggle('audible', !!t.audible);
    el.classList.toggle('split', !!t.split);
    el.classList.toggle('pinned', !!t.pinned);
    el.classList.toggle('muted', !!t.muted);
    el.setAttribute('aria-selected', t.id === s.activeId ? 'true' : 'false');
    el.title = t.title + (t.sleeping ? ' (en veille)' : '');
    const title = el.querySelector('.title');
    if (title.textContent !== t.title) title.textContent = t.title;
    const fav = el.querySelector('.fav');
    const key = t.favicon || letter(t);
    if (fav.dataset.key !== key) {
      fav.dataset.key = key;
      fav.textContent = '';
      if (t.favicon) {
        const img = document.createElement('img');
        img.src = t.favicon; img.alt = '';
        img.onerror = () => { fav.textContent = letter(t); };
        fav.appendChild(img);
        fav.style.background = 'transparent';
      } else { fav.textContent = letter(t); fav.style.background = ''; }
    }
  });
  for (const [id, el] of tabNodes) {
    if (!seen.has(id)) { tabNodes.delete(id); el.remove(); }
  }
}

function fmtMs(ms) {
  if (!ms) return 'Turbo';
  if (ms < 1000) return '0,' + String(Math.round(ms / 10)).padStart(2, '0') + ' s';
  return (ms / 1000).toFixed(1).replace('.', ',') + ' s';
}

function render(s) {
  state = s;
  const verre = s.settings.style === 'verre';
  if (verre && !document.getElementById('glassCss')) { const l = document.createElement('link'); l.id = 'glassCss'; l.rel = 'stylesheet'; l.href = 'glass.css'; document.head.appendChild(l); }
  document.body.className = `theme-${s.settings.theme} anim-${s.settings.anim}${s.settings.gameMode ? ' game' : ''}${winIdle ? ' idle' : ''}${verre ? ' style-verre' : ''}`;
  renderTabs(s);
  $('back').disabled = !s.canBack;
  $('forward').disabled = !s.canForward;
  if (!editing) omni.value = s.url;
  const lock = $('lock');
  lock.classList.toggle('insecure', !!s.url && !s.secure);
  lock.title = s.secure || !s.url ? 'Connexion sécurisée' : 'Connexion non sécurisée';

  // vitesse + barre de chargement
  const prog = $('progress');
  if (s.loading && !lastLoading) {
    prog.className = 'progress'; void prog.offsetWidth; prog.className = 'progress run';
    $('speedTxt').textContent = '…';
  } else if (!s.loading && lastLoading) {
    prog.className = 'progress done';
    const sp = $('speed');
    $('speedTxt').textContent = s.url ? fmtMs(s.loadMs) : 'Turbo';
    sp.classList.remove('pop'); void sp.offsetWidth; sp.classList.add('pop');
  } else if (!s.loading) {
    $('speedTxt').textContent = s.url ? fmtMs(s.loadMs) : 'Turbo';
  }
  lastLoading = s.loading;
  $('reloadIcon').innerHTML = s.loading
    ? '<path d="M6 6l12 12M18 6L6 18"/>'
    : '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>';
  $('reload').setAttribute('aria-label', s.loading ? 'Arrêter' : 'Recharger (F5)');

  const star = $('star');
  star.classList.toggle('on', s.bookmarked);
  star.hidden = !s.url || s.url.startsWith('glaze:');
  if (s.bookmarked && !lastBookmarked) { star.classList.remove('burst'); void star.offsetWidth; star.classList.add('burst'); }
  lastBookmarked = s.bookmarked;

  $('blocked').textContent = !s.settings.adblock ? 'off' : (s.siteAllowed ? 'off' : s.blockedTab);
  $('shield').classList.toggle('allowed', !!s.siteAllowed);
  const vp = s.vpn || {};
  $('vpn').classList.toggle('on', vp.state === 'on');
  $('vpn').classList.toggle('connecting', vp.state === 'connecting');
  $('vpnCc').textContent = vp.state === 'on' && vp.cc ? vp.cc : '';
  $('vpn').title = vp.state === 'on' ? `VPN (bêta) activé : ${vp.name}` : vp.state === 'connecting' ? `VPN (bêta) : connexion… ${vp.pct} %` : 'VPN (bêta) désactivé : clic pour choisir un pays';
  document.body.classList.toggle('fullscreen', !!s.fullscreen);
  $('shield').classList.toggle('off', !s.settings.adblock);
  $('shield').title = s.siteAllowed ? 'Bloqueur coupé sur ce site (clic pour changer)' : s.settings.adblock ? `${s.blockedTab} pubs/traqueurs bloqués sur cette page · ${s.blockedTotal} depuis l'ouverture` : 'Bloqueur désactivé';
  $('game').classList.toggle('on', !!s.settings.gameMode);
  $('brain').classList.toggle('on', !!s.brainrot);
  $('panic').hidden = !s.panicBtn;
  $('game').setAttribute('aria-pressed', s.settings.gameMode ? 'true' : 'false');
  $('maxIcon').innerHTML = s.maximized
    ? '<rect x="7.5" y="7.5" width="11" height="11" rx="2"/><path d="M5.5 15.5v-8a2 2 0 0 1 2-2h8"/>'
    : '<rect x="5.5" y="5.5" width="13" height="13" rx="2"/>';
}

function renderSide(s) {
  const sb = s.sidebar;
  document.body.classList.toggle('noside', !s.settings.sidebar);
  document.documentElement.style.setProperty('--page-left', sb.pageLeft + 'px');
  buildSide(sb.items || []);
  document.querySelectorAll('.sb[data-panel]').forEach(b => {
    b.classList.toggle('active', sb.open === b.dataset.panel);
    b.classList.toggle('loaded', sb.loaded.includes(b.dataset.panel));
    b.setAttribute('aria-pressed', sb.open === b.dataset.panel ? 'true' : 'false');
    const badge = b.querySelector('.badge');
    const n = (sb.badges || {})[b.dataset.panel] || 0;
    if (badge) { badge.hidden = !n; badge.textContent = n > 99 ? '99+' : String(n); }
  });
  const lim = document.querySelector('.sb[data-panel="limits"]');
  if (lim) lim.classList.toggle('limited', !!(s.limiting && (s.limiting.ram || s.limiting.cpu || s.limiting.net)));
  const head = $('phead'), frame = $('panelframe');
  const show = !!sb.open && s.settings.sidebar;
  if (show) {
    head.style.left = frame.style.left = sb.left + 'px';
    head.style.width = frame.style.width = sb.width + 'px';
    $('ptitle').textContent = sb.title;
    $('pPop').hidden = $('pHome').hidden = !!sb.internal;
  }
  head.classList.toggle('show', show);
  frame.classList.toggle('show', show);
}
window.aero.onState((s) => { renderCats(s); render(s); renderSide(s); renderExtras(s); });
// Barre latérale construite à partir de la liste choisie (clic droit pour la gérer)
const SIDE_SVG = {
  limits: '<svg viewBox="0 0 24 24"><path d="M12 14l4-4"/><path d="M3.3 17a9 9 0 1 1 17.4 0"/><circle cx="12" cy="14" r="1.5"/></svg>',
  notes: '<svg viewBox="0 0 24 24"><path d="M5 4h10l4 4v12H5z"/><path d="M15 4v4h4M8 12h8M8 16h6"/></svg>',
  hottabs: '<svg viewBox="0 0 24 24"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3-1-3 0-6 1-8.5z"/></svg>'
};
let sideKey = '';
function buildSide(items) {
  const key = items.map(x => x.id + ':' + x.title + ':' + x.host).join('|');
  if (key === sideKey) return;
  sideKey = key;
  const box = $('sideItems'); box.textContent = '';
  let prevInternal = null;
  for (const it of items) {
    if (prevInternal !== null && prevInternal !== it.internal) box.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
    prevInternal = it.internal;
    const b = document.createElement('button');
    b.className = 'sb' + (it.id === 'hottabs' ? ' hot' : '');
    b.dataset.panel = it.id; b.title = it.title; b.setAttribute('aria-label', it.title);
    if (it.internal && SIDE_SVG[it.id]) b.innerHTML = SIDE_SVG[it.id];
    else {
      const img = document.createElement('img'); img.alt = '';
      img.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(it.host)}&sz=64`;
      img.onerror = () => img.replaceWith(Object.assign(document.createElement('b'), { className: 'ltr', textContent: (it.title || '?')[0].toUpperCase() }));
      b.appendChild(img);
    }
    b.insertAdjacentHTML('beforeend', '<i class="pip"></i><b class="badge" hidden></b>');
    b.onclick = () => window.aero.panel(it.id);
    b.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); window.aero.sideMenu(it.id); };
    box.appendChild(b);
  }
}
document.querySelector('.side').addEventListener('contextmenu', (e) => { e.preventDefault(); window.aero.sideMenu(null); });
$('sbSettings').onclick = () => window.aero.open('glaze://settings/');
$('pClose').onclick = () => window.aero.panelClose();
$('pReload').onclick = () => window.aero.panelReload();
$('pHome').onclick = () => window.aero.panelHome();
$('pPop').onclick = () => window.aero.panelPopout();
window.aero.onFocusAddress(() => { omni.focus(); omni.select(); });

$('newTab').onclick = () => window.aero.newTab();
$('back').onclick = () => window.aero.back();
$('forward').onclick = () => window.aero.forward();
$('reload').onclick = () => window.aero.reload();
$('home').onclick = () => window.aero.home();
$('star').onclick = () => window.aero.bookmark();
$('game').onclick = () => window.aero.game();
$('brain').onclick = () => window.aero.brainrot();
$('panic').onclick = () => window.aero.panic();
$('historyBtn').onclick = () => window.aero.open('glaze://history/');
$('settingsBtn').onclick = () => window.aero.open('glaze://settings/');
$('shield').onclick = () => window.aero.shield();
$('vpn').onclick = () => window.aero.vpn();
$('wMin').onclick = () => window.aero.min();
$('wMax').onclick = () => window.aero.max();
$('wClose').onclick = () => window.aero.quit();
document.querySelector('.strip').addEventListener('dblclick', (e) => { if (e.target.classList.contains('drag') || e.target === e.currentTarget) window.aero.max(); });

omni.addEventListener('focus', () => { window.aero.omniFocus(); editing = true; setTimeout(() => omni.select(), 0); });
omni.addEventListener('blur', () => { editing = false; if (state) omni.value = state.url; });
omni.addEventListener('keydown', (e) => { if (e.key === 'Escape') { omni.value = state ? state.url : ''; omni.blur(); } });
$('omniForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = omni.value.trim();
  if (!v) return;
  window.aero.navigate(v);
  editing = false; omni.blur();
});


// ---------- Couleur d'accent ----------
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s2 = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s2 = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s2 * 100, l * 100];
}
function accentVars(hex, light) {
  const [h, s2, l] = hexToHsl(hex);
  const a1 = light ? `hsl(${h} ${s2}% ${Math.min(l, 50)}%)` : hex;
  const a2 = `hsl(${(h + 28) % 360} ${Math.min(100, s2 + 5)}% ${light ? 42 : Math.min(72, l + 8)}%)`;
  return [a1, a2, `hsl(${h} ${Math.min(100, s2)}% ${light ? 70 : 60}% / .55)`];
}

// ---------- Bandeaux, téléchargements, lecteur flottant, sons ----------
const NICONS = {
  key: '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
  update: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>'
};
let prev = null;
let noticeId = null;
function renderExtras(s) {
  const st = s.settings;
  const [a1, a2, glow] = accentVars(st.accent || '#6f9bff', st.theme === 'light');
  document.body.style.setProperty('--accent', a1);
  document.body.style.setProperty('--accent2', a2);
  document.body.style.setProperty('--glow1', glow);
  Sfx.configure(st.sounds && !st.gameMode, st.soundVolume);

  // bandeau
  const box = $('notice');
  if (s.notice) {
    if (noticeId !== s.notice.id) {
      noticeId = s.notice.id;
      $('nIcon').innerHTML = NICONS[s.notice.icon] || NICONS.star;
      $('nText').textContent = s.notice.text + (s.noticeCount > 1 ? `  (+${s.noticeCount - 1})` : '');
      $('nText').title = s.notice.text;
      const btns = $('nBtns'); btns.textContent = '';
      for (const a of s.notice.actions) {
        const b = document.createElement('button');
        b.textContent = a.label; if (a.primary) b.className = 'primary';
        b.onclick = () => { Sfx.play('click'); window.aero.notice(s.notice.id, a.id); };
        btns.appendChild(b);
      }
      box.hidden = false;
      box.style.animation = 'none'; void box.offsetWidth; box.style.animation = '';
      if (prev) Sfx.play('notify');
    }
  } else { box.hidden = true; noticeId = null; }

  // lecteur flottant
  $('pip').hidden = !s.video;

  // téléchargements
  const d = s.downloads, dl = $('dl');
  dl.classList.toggle('active', d.active > 0);
  dl.classList.toggle('indeterminate', d.progress < 0);
  $('ringFg').style.strokeDashoffset = d.progress >= 0 ? String(94.25 * (1 - d.progress)) : '';
  dl.title = d.active ? `${d.active} téléchargement(s) en cours${d.progress >= 0 ? ' · ' + Math.round(d.progress * 100) + ' %' : ''}` : 'Téléchargements (Ctrl+J)';

  // sons liés aux événements
  if (prev) {
    if (s.tabs.length > prev.tabs.length) Sfx.play('open');
    else if (s.tabs.length < prev.tabs.length) Sfx.play('close');
    if (st.gameMode !== prev.settings.gameMode) { Sfx.configure(st.sounds, st.soundVolume); Sfx.play(st.gameMode ? 'gameOn' : 'gameOff'); Sfx.configure(st.sounds && !st.gameMode, st.soundVolume); }
    if (d.completed > prev.downloads.completed) { Sfx.play('success'); dl.classList.remove('done'); void dl.offsetWidth; dl.classList.add('done'); }
    if (s.sidebar.open !== prev.sidebar.open && s.sidebar.open) Sfx.play('whoosh');
    const pb = prev.sidebar.badges || {}, nb = s.sidebar.badges || {};
    if (Object.keys(nb).some(k => (nb[k] || 0) > (pb[k] || 0))) Sfx.play('notify');
  }
  prev = s;
}
$('nClose').onclick = () => { if (noticeId) window.aero.notice(noticeId, 'dismiss'); };
$('pip').onclick = () => window.aero.pip();
$('dl').onclick = () => { const r = $('dl').getBoundingClientRect(); window.aero.dlPop(Math.round(innerWidth - r.right - 4)); };
$('sbPw').onclick = () => window.aero.open('glaze://passwords/');
document.addEventListener('mousedown', (e) => { if (e.button === 0 && e.target.closest('.nb, .sb, .winbtns button, .star')) Sfx.play('click'); });


// ---------- Catégories ----------
const catsEl = $('cats');
const catNodes = new Map();
let lastCat = null;
let renaming = null;
const ICON_SND = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6"/></svg>';

function startRename(id) {
  const el = catNodes.get(id);
  if (!el) return;
  const nm = el.querySelector('.nm');
  renaming = id;
  nm.contentEditable = 'true';
  nm.focus();
  const r = document.createRange(); r.selectNodeContents(nm);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  const done = (save) => {
    nm.contentEditable = 'false';
    renaming = null;
    nm.removeEventListener('keydown', onKey); nm.removeEventListener('blur', onBlur);
    if (save) window.aero.catRename(id, nm.textContent.trim());
    else if (lastState) renderCats(lastState, true);
  };
  const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); done(false); } };
  const onBlur = () => done(true);
  nm.addEventListener('keydown', onKey); nm.addEventListener('blur', onBlur);
}

function buildCat(c) {
  const el = document.createElement('div');
  el.className = 'cat enter';
  el.dataset.id = c.id;
  el.setAttribute('role', 'tab');
  el.tabIndex = 0;
  el.innerHTML = `<span class="dot"></span><span class="nm" spellcheck="false"></span><span class="snd">${ICON_SND}</span><span class="cnt"></span>
    <button class="del" aria-label="Supprimer la catégorie" title="Supprimer la catégorie">${ICON_X}</button>`;
  setTimeout(() => el.classList.remove('enter'), 650); // même si l'animation ne se joue pas (mode jeu, fenêtre cachée)
  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('.del') || renaming === c.id) return;
    window.aero.catSelect(c.id);
  });
  el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && renaming !== c.id) { e.preventDefault(); window.aero.catSelect(c.id); } if (e.key === 'F2') startRename(c.id); });
  el.addEventListener('dblclick', (e) => { if (!e.target.closest('.del')) startRename(c.id); });
  el.querySelector('.del').addEventListener('click', (e) => { e.stopPropagation(); window.aero.catDelete(c.id); });
  // déposer un onglet sur une catégorie
  el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/plain')) { e.preventDefault(); el.classList.add('drop'); } });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => {
    e.preventDefault(); el.classList.remove('drop');
    const tabId = Number(e.dataTransfer.getData('text/plain'));
    if (tabId) { window.aero.tabMove(tabId, c.id); Sfx.play('whoosh'); }
  });
  return el;
}

let lastState = null;
function renderCats(s, force) {
  lastState = s;
  const seen = new Set();
  s.categories.forEach((c, i) => {
    seen.add(c.id);
    let el = catNodes.get(c.id);
    if (!el) { el = buildCat(c); catNodes.set(c.id, el); }
    if (catsEl.children[i] !== el) catsEl.insertBefore(el, catsEl.children[i] || null);
    el.style.setProperty('--c', c.color);
    el.classList.toggle('active', c.id === s.activeCat);
    el.classList.toggle('audible', !!c.audible);
    el.setAttribute('aria-selected', c.id === s.activeCat ? 'true' : 'false');
    const nm = el.querySelector('.nm');
    if ((renaming !== c.id || force) && nm.textContent !== c.name) nm.textContent = c.name;
    el.querySelector('.cnt').textContent = c.count;
    el.title = `${c.name} · ${c.count} onglet${c.count > 1 ? 's' : ''} (double-clic pour renommer)`;
  });
  for (const [id, el] of catNodes) {
    if (!seen.has(id)) { catNodes.delete(id); el.classList.add('leaving'); setTimeout(() => el.remove(), 260); }
  }
  if (lastCat !== null && lastCat !== s.activeCat) {
    tabsEl.classList.remove('swap'); void tabsEl.offsetWidth; tabsEl.classList.add('swap');
    setTimeout(() => tabsEl.classList.remove('swap'), 600);
    Sfx.play('whoosh');
  }
  lastCat = s.activeCat;
}
$('addCat').onclick = async () => { const id = await window.aero.catAdd(); setTimeout(() => startRename(id), 80); };
window.aero.onRenameCat((id) => setTimeout(() => startRename(id), 120));


// ---------- Recherche dans la page (Ctrl+F) ----------
const findF = $('find'), findIn = $('findIn');
let findTimer = null;
function openFind() { findF.hidden = false; findIn.focus(); findIn.select(); if (findIn.value) window.aero.find(findIn.value, {}); }
function closeFind() { findF.hidden = true; $('fCount').textContent = ''; window.aero.findStop(); }
window.aero.onFindOpen(openFind);
window.aero.onFindResult((r) => {
  $('fCount').textContent = findIn.value ? `${r.active}/${r.total}` : '';
  findF.classList.toggle('none', !!findIn.value && r.total === 0);
});
findIn.addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(() => window.aero.find(findIn.value, {}), 120); });
findF.addEventListener('submit', (e) => { e.preventDefault(); window.aero.find(findIn.value, { next: true }); });
findIn.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
  if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); window.aero.find(findIn.value, { next: true, back: true }); }
});
$('fNext').onclick = () => window.aero.find(findIn.value, { next: true });
$('fPrev').onclick = () => window.aero.find(findIn.value, { next: true, back: true });
$('fClose').onclick = closeFind;
$('sbStats').onclick = () => window.aero.open('glaze://stats/');
let lastFindTab = null;
window.aero.onState((s) => { if (lastFindTab !== null && s.activeId !== lastFindTab && !findF.hidden) closeFind(); lastFindTab = s.activeId; });

// flash blanc rapide pour une capture d'écran
window.aero.onFlash(() => { const f = document.createElement('div'); f.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:.7;pointer-events:none;transition:opacity .4s;z-index:99'; document.body.appendChild(f); requestAnimationFrame(() => { f.style.opacity = '0'; }); setTimeout(() => f.remove(), 450); Sfx.play('success'); });

// pause des animations quand Glaze n'est pas au premier plan
window.aero.onWinIdle((idle) => { winIdle = !!idle; document.body.classList.toggle('idle', winIdle); });
