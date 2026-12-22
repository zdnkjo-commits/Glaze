'use strict';
// Glaze — navigateur Windows basé sur Chromium (Electron)
const { app, BrowserWindow, WebContentsView, ipcMain, session, protocol, net, Menu, clipboard, shell, nativeTheme, dialog, webContents: allWebContents, screen, Tray, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');

// ---------- Réglages de vitesse (Chromium) ----------
// Mémoire : les onglets d'un même site partagent un processus (toutes les pages glaze:// n'en utilisent qu'un),
// le cache « retour arrière » garde 1 page au lieu de 6, et pas de processus de réserve en plus de notre onglet de réserve.
app.commandLine.appendSwitch('process-per-site');
app.commandLine.appendSwitch('enable-features', 'ParallelDownloading,BackForwardCache:cache_size/1');
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,MediaRouter,DialMediaRouteProvider,OptimizationHints,Translate');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('enable-quic');
if (process.platform === 'win32') app.setAppUserModelId('fr.glaze.browser');

protocol.registerSchemesAsPrivileged([
  { scheme: 'glaze', privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);

// ---------- Ancien nom (GoyNav) : on récupère ses données au premier lancement de Glaze ----------
(function migrateOldData() {
  try {
    const appData = app.getPath('appData');
    const neu = path.join(appData, 'Glaze');
    const old = path.join(appData, 'GoyNav');
    if (!fs.existsSync(old) || fs.existsSync(path.join(neu, 'settings.json'))) return;
    const skip = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'ShaderCache', 'GrShaderCache', 'Crashpad', 'blob_storage', 'Shared Dictionary', 'component_crx_cache']);
    fs.cpSync(old, neu, { recursive: true, force: false, errorOnExist: false, filter: (src) => !(path.dirname(src) === old && skip.has(path.basename(src))) });
    // les adresses internes ont changé : goynav:// devient glaze://
    for (const f of ['session.json', 'bookmarks.json', 'settings.json']) {
      const fp = path.join(neu, f);
      if (fs.existsSync(fp)) fs.writeFileSync(fp, fs.readFileSync(fp, 'utf8').split('goynav://').join('glaze://'));
    }
  } catch (e) { console.error('Migration des données :', e); }
})();

// ---------- Stockage ----------
const DATA = () => app.getPath('userData');
function readJSON(name, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA(), name), 'utf8')); } catch { return fallback; }
}
const saveTimers = {};
function writeJSON(name, value, now) {
  clearTimeout(saveTimers[name]);
  const doWrite = () => { try { fs.writeFileSync(path.join(DATA(), name), JSON.stringify(value)); } catch (e) { console.error(e); } };
  if (now) doWrite(); else saveTimers[name] = setTimeout(doWrite, 300);
}

const DEFAULT_SETTINGS = {
  theme: 'dark',            // 'dark' | 'light'
  anim: 'subtle',           // 'subtle' | 'spectacular'
  accent: '#6f9bff',
  wallpaper: null,          // nom du fichier dans userData
  wallpaperBlur: 0,
  wallpaperDim: 35,
  sounds: true,
  soundVolume: 0.5,
  sleepMinutes: 5,          // 0 = jamais
  sidebar: true,
  keepPanels: true,         // reconnecte WhatsApp & co au démarrage
  adblock: true,
  hideCookies: true,
  mouseGestures: true,
  seenWelcome: false,
  style: 'classique',
  uiSize: 'normal',         // taille de la barre du haut : compact | normal | large       // 'classique' | 'verre' (façon iPhone / Mac)
  overlayOpacity: 0.92,
  panicButton: true,        // bouton rouge qui ferme Glaze instantanément
  promoCodes: true,         // teste les codes promo dans les paniers
  overlayBounds: null,
  sideOrder: null,          // ordre des icônes de la barre latérale
  sideHidden: [],           // icônes retirées
  customPanels: [],         // sites ajoutés par l'utilisateur { id, title, url, mobile }
  background: true,         // reste prêt dans la zone de notification quand on ferme la fenêtre
  startWithWindows: false,  // se lance discrètement à l'ouverture de session       // masque les bandeaux de cookies
  adblockAllow: ['pinterest.com', 'pinterest.fr'], // sites où le bloqueur est coupé
  winBounds: null,
  search: 'google',
  gameMode: false,
  autoPip: true,
  passwordSave: true,
  ramLimitOn: false, ramLimitMB: 2048,
  cpuLimitOn: false, cpuLimitPct: 40,
  netLimitOn: false, netLimitMbps: 20,
  githubUser: 'zdnkjo-commits',
  restoreSession: true,
  autoUpdate: true,
  askedDefault: false
};
let settings, bookmarks, history, permissions;

const SEARCH = {
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  bing: 'https://www.bing.com/search?q='
};

// ---------- État ----------
const UI_TOP_BASE = 128; // catégories + onglets + barre d'outils (taille normale)
// Taille de l'interface du haut : Compacte / Normale / Grande (zoom de la barre)
const UI_ZOOMS = { compact: 0.86, normal: 1, large: 1.15 };
const uiZ = () => UI_ZOOMS[settings && settings.uiSize] || 1;
const uiTop = () => Math.round(UI_TOP_BASE * uiZ());
const MARGIN = 8;
const SIDEBAR_W_BASE = 56;
const PANEL_HEAD_BASE = 40;
const HOME = 'glaze://home/';

const PANELS = {
  instagram: { title: 'Instagram', url: 'https://www.instagram.com/', width: 420, mobile: true },
  facebook:  { title: 'Facebook',  url: 'https://www.facebook.com/',  width: 420, mobile: true },
  youtube:   { title: 'YouTube',   url: 'https://m.youtube.com/',     width: 440, mobile: true },
  whatsapp:  { title: 'WhatsApp',  url: 'https://web.whatsapp.com/',  width: 560, mobile: false },
  virustotal: { title: 'VirusTotal', url: 'https://www.virustotal.com/gui/home/upload', width: 640, mobile: false },
  hottabs:   { title: 'Onglets gourmands', url: 'glaze://hottabs/', width: 400, internal: true },
  limits:    { title: 'Limiteurs', url: 'glaze://limits/', width: 400, internal: true },
  notes:     { title: 'Bloc-notes', url: 'glaze://notes/', width: 380, internal: true, keep: true }
};
const BUILTIN_PANELS = Object.keys(PANELS);
const PANEL_PRESETS = [
  ['Discord', 'https://discord.com/app', false], ['Messenger', 'https://www.messenger.com/', false],
  ['TikTok', 'https://www.tiktok.com/', true], ['X (Twitter)', 'https://x.com/', true],
  ['Snapchat', 'https://web.snapchat.com/', false], ['Telegram', 'https://web.telegram.org/', false],
  ['Spotify', 'https://open.spotify.com/', false], ['Twitch', 'https://www.twitch.tv/', true],
  ['ChatGPT', 'https://chatgpt.com/', false], ['Gmail', 'https://mail.google.com/', true]
];
function syncCustomPanels() {
  for (const id of Object.keys(PANELS)) if (!BUILTIN_PANELS.includes(id)) delete PANELS[id];
  for (const c of settings.customPanels || []) PANELS[c.id] = { title: c.title, url: c.url, width: c.mobile ? 420 : 520, mobile: !!c.mobile, custom: true };
}
function sideItems() {
  const all = Object.keys(PANELS);
  const order = (settings.sideOrder || []).filter(id => PANELS[id]);
  for (const id of all) {
    if (order.includes(id)) continue;
    const firstTool = order.findIndex(x => PANELS[x].internal);
    if (!PANELS[id].internal && firstTool >= 0) order.splice(firstTool, 0, id); else order.push(id); // un site va avec les réseaux, pas avec les outils
  }
  return order.map(id => {
    const p = PANELS[id];
    let host = ''; try { host = new URL(p.url).hostname.replace(/^(www|m|web|open)\./, ''); } catch {}
    return { id, title: p.title, internal: !!p.internal, host, hidden: (settings.sideHidden || []).includes(id) };
  });
}
function saveSide() { settings.changedAt = Date.now(); ctx.saveSettings(); pushState(); }
function moveSide(id, dir) {
  const ids = sideItems().filter(x => !x.hidden).map(x => x.id);
  const i = ids.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  const hidden = sideItems().filter(x => x.hidden).map(x => x.id);
  settings.sideOrder = [...ids, ...hidden];
  saveSide();
}
function setSideHidden(id, hide) {
  const h = new Set(settings.sideHidden || []);
  if (hide) { h.add(id); if (panelViews[id]) { destroyPanel(id); layout(); } } else h.delete(id);
  settings.sideHidden = [...h];
  saveSide();
}
function normUrl(u) {
  u = String(u || '').trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { const x = new URL(u); if (!/^https?:$/.test(x.protocol) || !x.hostname.includes('.')) return null; return x.href; } catch { return null; }
}
function addCustomPanel(title, url, mobile) {
  url = normUrl(url); if (!url) return null;
  if (!title) { try { title = new URL(url).hostname.replace(/^www\./, ''); title = title[0].toUpperCase() + title.slice(1); } catch { title = 'Site'; } }
  const id = 'c' + Date.now().toString(36);
  settings.customPanels = [...(settings.customPanels || []), { id, title: String(title).slice(0, 40), url, mobile: !!mobile }];
  syncCustomPanels();
  saveSide();
  return id;
}
async function askCustomPanel(edit) {
  const c = edit ? (settings.customPanels || []).find(x => x.id === edit) : null;
  const r = await showDialog({
    icon: 'info', title: c ? 'Modifier le site' : 'Ajouter un site à la barre',
    message: c ? '' : 'Il s\'ouvrira dans un panneau à gauche, à côté de ta page.',
    inputs: [{ label: 'Adresse', placeholder: 'discord.com', value: c ? c.url : '' }, { label: 'Nom (facultatif)', placeholder: 'Discord', value: c ? c.title : '' }],
    select: { label: 'Affichage', options: [{ id: 'pc', label: 'Version ordinateur' }, { id: 'mobile', label: 'Version téléphone (plus compacte)' }].sort((a, b) => (c && c.mobile ? (a.id === 'mobile' ? -1 : 1) : 0)) },
    buttons: [{ id: 'cancel', label: 'Annuler' }, { id: 'ok', label: c ? 'Enregistrer' : 'Ajouter', kind: 'primary' }], defaultId: 'ok', cancelId: 'cancel'
  });
  if (!r || r.button !== 'ok') return;
  const [url, title] = r.inputs || [];
  if (!normUrl(url)) { showDialog({ icon: 'warn', title: 'Adresse invalide', message: 'Tape une adresse comme « discord.com ».', buttons: [{ id: 'ok', label: 'OK', kind: 'primary' }], cancelId: 'ok' }); return; }
  if (c) {
    c.url = normUrl(url); c.title = (title || c.title).slice(0, 40); c.mobile = r.select === 'mobile';
    if (panelViews[c.id]) destroyPanel(c.id);
    syncCustomPanels(); saveSide(); layout();
  } else {
    const id = addCustomPanel(title, url, r.select === 'mobile');
    if (id) togglePanel(id);
  }
}
async function removeCustomPanel(id) {
  const c = (settings.customPanels || []).find(x => x.id === id); if (!c) return;
  const r = await showDialog({ icon: 'trash', title: `Supprimer ${c.title} ?`, message: 'Le site sera retiré de la barre latérale. Tu pourras le rajouter quand tu veux.', buttons: [{ id: 'cancel', label: 'Annuler' }, { id: 'del', label: 'Supprimer', kind: 'danger' }], defaultId: 'del', cancelId: 'cancel' });
  if (!r || r.button !== 'del') return;
  if (panelViews[id]) destroyPanel(id);
  settings.customPanels = settings.customPanels.filter(x => x.id !== id);
  settings.sideHidden = (settings.sideHidden || []).filter(x => x !== id);
  syncCustomPanels(); saveSide(); layout();
}
function sideMenu(id) {
  if (!win) return;
  const items = sideItems();
  const it = id && items.find(x => x.id === id);
  const visible = items.filter(x => !x.hidden);
  const pos = it ? visible.findIndex(x => x.id === id) : -1;
  const t = [];
  if (it) {
    t.push({ label: it.title, enabled: false });
    if (panelViews[id] && !it.internal) t.push({ label: 'Recharger', click: () => { panelViews[id].webContents.reload(); } }, { label: 'Ouvrir dans un onglet', click: () => createTab(PANELS[id].url, true) });
    if (panelViews[id] && !it.internal) t.push({ label: 'Fermer (libère la mémoire)', click: () => { destroyPanel(id); layout(); pushState(); } });
    t.push({ type: 'separator' },
      { label: 'Monter', enabled: pos > 0, click: () => moveSide(id, -1) },
      { label: 'Descendre', enabled: pos >= 0 && pos < visible.length - 1, click: () => moveSide(id, 1) },
      { label: 'Retirer de la barre', click: () => setSideHidden(id, true) });
    if (PANELS[id].custom) t.push({ label: 'Modifier…', click: () => askCustomPanel(id) }, { label: 'Supprimer ce site…', click: () => removeCustomPanel(id) });
    t.push({ type: 'separator' });
  }
  const have = new Set((settings.customPanels || []).map(c => { try { return new URL(c.url).hostname; } catch { return ''; } }));
  t.push({ label: 'Ajouter un site', submenu: [
    ...PANEL_PRESETS.filter(([, u]) => !have.has(new URL(u).hostname)).map(([n, u, m]) => ({ label: n, click: () => { const nid = addCustomPanel(n, u, m); if (nid) togglePanel(nid); } })),
    { type: 'separator' },
    { label: 'Autre site…', click: () => askCustomPanel() }
  ] });
  t.push({ label: 'Afficher dans la barre', submenu: items.map(x => ({ label: x.title, type: 'checkbox', checked: !x.hidden, click: () => setSideHidden(x.id, !x.hidden) })) });
  t.push({ label: 'Réinitialiser la barre', click: () => { settings.sideOrder = null; settings.sideHidden = []; saveSide(); } });
  t.push({ type: 'separator' }, { label: 'Masquer la barre latérale', click: () => { settings.sidebar = false; if (openPanel) hidePanel(); ctx.saveSettings(); layout(); pushState(); } });
  Menu.buildFromTemplate(t).popup({ window: win });
}

// Google refuse la connexion dans les navigateurs « intégrés » : sur ses pages de connexion,
// Glaze se présente comme Firefox (méthode utilisée par d'autres navigateurs basés sur Chromium).
const FIREFOX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0';
const GOOGLE_AUTH = /^https:\/\/accounts\.(google|youtube)\.com\//i;
const SOCIAL_HOSTS = ['web.whatsapp.com', 'www.instagram.com', 'instagram.com', 'www.facebook.com', 'm.facebook.com', 'facebook.com'];

let win = null;
let tabs = [];
let activeId = null;
let nextId = 1;
let blocker = null;
let blockedTotal = 0;
let maximized = false;
const panelViews = {};
const badges = {};
let openPanel = null;
let notices = [];       // bandeaux dans la barre d'outils
let noticeSeq = 1;
let pipWin = null;
let categories = [];    // [{ id, name, color }]
let activeCat = null;
const catLastTab = {};
const CAT_COLORS = ['#6f9bff', '#ff6fb1', '#39d98a', '#ff9a3c', '#9b7bff', '#2fd0e0', '#ffd23c', '#ff3b5c'];
let startupUrls = [];

// Une seule lecture des processus toutes les 1,5 s (sinon les % processeur se faussent entre eux)
let metricsCache = { at: 0, list: [] };
function appMetrics(maxAge = 1500) {
  if (Date.now() - metricsCache.at > maxAge) metricsCache = { at: Date.now(), list: app.getAppMetrics() };
  return metricsCache.list;
}
function pidMemMB(pid) { const m = appMetrics().find(x => x.pid === pid); return m && m.memory ? m.memory.workingSetSize / 1024 : 0; }

// Contexte partagé avec les modules
const ctx = {
  applySettings: (prevAdblock) => { nativeTheme.themeSource = settings.theme; syncCustomPanels(); if (prevAdblock !== settings.adblock) setAdblock(settings.adblock); layout(); },
  tabWebPrefs: () => tabWebPrefs(), createTab: (u, a) => createTab(u, a), showWin: () => showWin(),
  wireOverlayView: (wc) => { wc.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && i.key === 'Escape') {} }); },
  openInternal: (u) => openInternal(u),
  HOME,
  quitApp: () => { quitting = true; app.quit(); },
  get hiddenLong() { return hiddenInTray && Date.now() - hiddenSince > 110000; },
  openVirusTotal: (t) => openVirusTotal(t), vtForHash: (h) => vtForHash(h),
  get win() { return win; }, get settings() { return settings; }, get tabs() { return tabs; },
  get activeId() { return activeId; }, get panelViews() { return panelViews; }, get openPanel() { return openPanel; },
  get bookmarks() { return bookmarks; }, set bookmarks(v) { bookmarks = v; },
  get history() { return history; }, set history(v) { history = v; },
  DATA, readJSON, writeJSON, HOME,
  pushState: () => schedulePush(), broadcastInternal: () => broadcastInternal(),
  addNotice: (n) => addNotice(n), removeNotice: (id) => removeNotice(id),
  createTab: (u, a) => createTab(u, a), sleepTab: (t) => sleepTab(t), destroyPanel: (id) => destroyPanel(id), dropSpare: () => dropSpare(), hasSpare: () => !!spareTab,
  saveSettings: () => writeJSON('settings.json', settings), memoryMB: () => memoryMB(),
  isInternal: (e) => isInternal(e),
  appMetrics: (a) => appMetrics(a)
};

const downloads = require('./features/downloads')(ctx);
const passwords = require('./features/passwords')(ctx);
const limits = require('./features/limits')(ctx);
const updater = require('./features/updater')(ctx);
const importer = require('./features/import')(ctx);
const stats = require('./features/stats')(ctx);
const vpn = require('./features/vpn')(ctx);
const overlay = require('./features/overlay')(ctx);
const sync = require('./features/sync')(ctx, passwords);
const promo = require('./features/promo')(ctx);

// ---------- Arrière-plan (zone de notification) ----------
let hiddenSince = 0;
let tray = null, quitting = false, hiddenInTray = false, trayTimer = null, trayTipShown = false;
function trayIcon() {
  try { return nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16, quality: 'best' }); } catch { return nativeImage.createEmpty(); }
}
function setupTray() {
  if (tray) return;
  try {
    tray = new Tray(trayIcon());
    tray.setToolTip('Glaze');
    const menu = () => Menu.buildFromTemplate([
      { label: 'Ouvrir Glaze', click: () => showWin() },
      { label: 'Nouvel onglet', click: () => { showWin(); createTab(HOME, true); } },
      ...(sync.isOn() ? [{ label: 'Synchroniser maintenant', click: () => sync.syncNow(false) }] : []),
      ...(overlay.isOpen() ? [{ label: 'Afficher / cacher l\'overlay (Alt+Maj+O)', click: () => overlay.toggle() }] : []),
      { type: 'checkbox', label: 'Mode jeu', checked: !!settings.gameMode, click: () => setGameMode(!settings.gameMode) },
      { type: 'separator' },
      { label: 'Quitter Glaze', click: () => { quitting = true; app.quit(); } }
    ]);
    tray.on('click', () => showWin());
    tray.on('right-click', () => tray.popUpContextMenu(menu()));
    tray.setContextMenu(menu());
  } catch (e) { tray = null; }
}
function showWin() {
  if (!win) return;
  hiddenInTray = false;
  clearTimeout(trayTimer);
  lastStateStr = ''; setTimeout(() => pushState(), 0);
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  const t = activeTab(); if (t && t.view) t.view.webContents.focus();
  prepareSpare(800);
}
function hideToTray() {
  if (!win) return;
  setupTray();
  win.hide();
  hiddenInTray = true; hiddenSince = Date.now();
  if (tray && !trayTipShown && process.platform === 'win32') {
    trayTipShown = true;
    try { tray.displayBalloon({ iconType: 'info', title: 'Glaze reste prêt', content: 'Glaze continue en arrière-plan pour s\'ouvrir instantanément. Clic droit sur son icône › Quitter pour le fermer complètement.' }); } catch {}
  }
  // au bout de 2 minutes cachée, on libère la mémoire (sauf ce qui joue du son et WhatsApp)
  clearTimeout(trayTimer);
  trayTimer = setTimeout(() => {
    if (!hiddenInTray) return;
    for (const t of tabs) if (t.id !== activeId && !(t.view && t.view.webContents.isCurrentlyAudible())) sleepTab(t);
    for (const id of Object.keys(panelViews)) if (id !== 'whatsapp' && !panelViews[id].webContents.isCurrentlyAudible()) destroyPanel(id);
    dropSpare();
    pushState();
    updater.installIfHidden(); // mise à jour prête : on l'installe pendant que personne ne regarde
  }, 120000);
}
function applyLoginItem() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  try { app.setLoginItemSettings({ openAtLogin: !!settings.startWithWindows, path: process.execPath, args: ['--hidden'] }); } catch {}
}

// ---------- Fenêtre ----------
function createWindow() {
  const isWin = process.platform === 'win32';
  const b = validBounds(settings.winBounds);
  win = new BrowserWindow({
    width: b ? b.width : 1320, height: b ? b.height : 860, x: b ? b.x : undefined, y: b ? b.y : undefined, minWidth: 720, minHeight: 460,
    frame: false,
    show: false,
    backgroundColor: isWin ? '#00000000' : '#0b1430',
    backgroundMaterial: isWin ? 'acrylic' : undefined,
    roundedCorners: true,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload-ui.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false
    }
  });
  win.loadFile(path.join(__dirname, 'ui', 'chrome.html'));
  win.once('ready-to-show', () => {
    if (process.argv.includes('--hidden')) { hiddenInTray = true; hiddenSince = Date.now(); setupTray(); return; } // lancé avec Windows : discret
    if (settings.winBounds && settings.winBounds.maximized) win.maximize();
    win.show();
  });
  win.on('close', (e) => { if (settings.background && !quitting) { e.preventDefault(); hideToTray(); } });
  const sendIdle = () => { if (win && !win.isDestroyed()) win.webContents.send('win-idle', !win.isFocused() || !win.isVisible() || win.isMinimized()); };
  for (const ev of ['focus', 'blur', 'show', 'hide', 'minimize', 'restore']) win.on(ev, sendIdle);
  const keepBounds = () => { if (!win || win.isDestroyed() || win.isFullScreen()) return; settings.winBounds = { ...(win.isMaximized() ? (settings.winBounds || {}) : win.getNormalBounds()), maximized: win.isMaximized() }; };
  win.on('resized', keepBounds); win.on('moved', keepBounds); win.on('maximize', keepBounds); win.on('unmaximize', keepBounds); win.on('close', keepBounds);
  // boutons Précédent / Suivant de la souris
  win.on('app-command', (e, cmd) => {
    const t = activeTab(); const wc = t && t.view && t.view.webContents;
    if (!wc) return;
    if (cmd === 'browser-backward' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    if (cmd === 'browser-forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  });
  win.on('resize', layout);
  win.on('maximize', () => { maximized = true; pushState(); layout(); });
  win.on('unmaximize', () => { maximized = false; pushState(); layout(); });
  win.on('focus', () => win.flashFrame(false));
  // Windows qui s'éteint ou redémarre : on enregistre tout de suite les onglets
  win.on('session-end', () => { try { if (settings.restoreSession) saveSession(true); writeJSON('categories.json', { categories, activeCat }, true); } catch {} });
  win.on('query-session-end', () => { try { if (settings.restoreSession) saveSession(true); } catch {} });
  win.on('closed', () => { win = null; if (pipWin && !pipWin.isDestroyed()) pipWin.close(); });
  win.webContents.on('before-input-event', (e, input) => handleShortcut(e, input));
  win.webContents.on('did-finish-load', () => {
    try { win.webContents.setZoomFactor(uiZ()); } catch {}
    lastStateStr = ''; // l'interface vient de (re)charger : on renvoie tout
    pushState();
    if (tabs.length) return;
    const restored = settings.restoreSession && !process.env.GLAZE_OPEN ? restoreSession() : false;
    if (!restored) createTab(HOME, true);
    for (const u of startupUrls) createTab(u, true);
    for (const u of (process.env.GLAZE_OPEN || '').split(',').filter(Boolean)) createTab(u, true);
    if (process.env.GLAZE_PANEL) setTimeout(() => togglePanel(process.env.GLAZE_PANEL), 1500);
    setTimeout(() => restorePanels(), 2500); // les réseaux sociaux après l'affichage
    prepareSpare(2000);
    if (!settings.seenWelcome || process.env.GLAZE_WELCOME) setTimeout(() => openWelcome(), 700);
    if (process.env.GLAZE_FIND) setTimeout(() => { win.webContents.send('find-open'); setTimeout(() => { const t = activeTab(); t.view.webContents.findInPage(process.env.GLAZE_FIND); }, 500); }, 3500);
    if (process.env.GLAZE_READER) setTimeout(() => readerMode(), 3500);
    if (process.env.GLAZE_SHOT) setTimeout(() => screenshot(), 3500);
    if (process.env.GLAZE_PAL) setTimeout(() => openPalette(), 3000);
    if (process.env.GLAZE_SPLIT) setTimeout(() => handleShortcutAction('split'), 3000);
    if (process.env.GLAZE_PEEK) setTimeout(() => openPeek(process.env.GLAZE_PEEK), 3000);
    if (process.env.GLAZE_DLGTEST) setTimeout(() => deleteCategory(activeCat), 3000);
    if (process.env.GLAZE_PIPTEST) setTimeout(async () => { const t = activeTab(); try { console.log('PIP', await t.view.webContents.executeJavaScript(PIP_JS, true)); } catch (e) { console.log('PIPERR', e.message); } }, 5000);
    if (process.env.GLAZE_NOTICE) addNotice({ icon: 'key', text: 'Enregistrer le mot de passe de jordan@mail.fr pour instagram.com ?', actions: [{ id: 'save', label: 'Enregistrer', primary: true }, { id: 'never', label: 'Jamais pour ce site' }] });
    if (!settings.askedDefault && process.platform === 'win32' && !app.isDefaultProtocolClient('https')) {
      setTimeout(() => askDefaultBrowser(), 4000);
    }
  });
}

function askDefaultBrowser() {
  settings.askedDefault = true; ctx.saveSettings();
  addNotice({
    icon: 'star', text: 'Faire de Glaze ton navigateur par défaut ?',
    actions: [{ id: 'yes', label: 'Oui', primary: true }, { id: 'no', label: 'Plus tard' }],
    onAction: (a) => { if (a === 'yes') openDefaultSettings(); }
  });
}
function openDefaultSettings() {
  shell.openExternal('ms-settings:defaultapps?registeredAppUser=Glaze').catch(() => shell.openExternal('ms-settings:defaultapps'));
}

function validBounds(bd) {
  if (!bd || !bd.width || !bd.height) return null;
  try {
    const ok = screen.getAllDisplays().some(d => { const a = d.workArea; return bd.x < a.x + a.width - 80 && bd.x + bd.width > a.x + 80 && bd.y >= a.y - 20 && bd.y < a.y + a.height - 60; });
    return ok ? bd : null;
  } catch { return null; }
}
let lastGestureAt = 0;
let htmlFull = false; // vidéo en plein écran (YouTube…)
let split = null;      // écran partagé : { left: idOnglet, right: idOnglet }
function inSplit(id) { return !!(split && (split.left === id || split.right === id)); }
function splitPartner(id) { return split ? tabs.find(t => t.id === (split.left === id ? split.right : split.left)) : null; }
function sideLeft() { return settings.sidebar ? Math.round(SIDEBAR_W_BASE * uiZ()) : MARGIN; }
function pageLeft() {
  let x = sideLeft();
  if (openPanel && panelViews[openPanel]) x += PANELS[openPanel].width + MARGIN;
  return x;
}
function layout() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  const left = sideLeft();
  if (openPanel && panelViews[openPanel]) {
    panelViews[openPanel].setBounds({ x: left, y: uiTop() + Math.round(PANEL_HEAD_BASE * uiZ()), width: PANELS[openPanel].width, height: Math.max(0, h - uiTop() - Math.round(PANEL_HEAD_BASE * uiZ()) - MARGIN) });
  }
  const x = pageLeft();
  const t = activeTab();
  const rightW = brView && !htmlFull ? brWidth() + MARGIN : 0;
  if (brView) { if (htmlFull) brView.setBounds({ x: 0, y: 0, width: 0, height: 0 }); else { win.contentView.addChildView(brView); brView.setBounds({ x: w - MARGIN - brWidth(), y: uiTop(), width: brWidth(), height: Math.max(0, h - uiTop() - MARGIN) }); } }
  if (t && t.view) {
    if (htmlFull) { t.view.setBounds({ x: 0, y: 0, width: w, height: h }); win.contentView.addChildView(t.view); }
    else if (inSplit(t.id) && splitPartner(t.id) && splitPartner(t.id).view) {
      const L = tabs.find(z => z.id === split.left), R = tabs.find(z => z.id === split.right);
      const total = Math.max(0, w - x - MARGIN - rightW), half = Math.floor((total - MARGIN) / 2);
      if (L && L.view) L.view.setBounds({ x, y: uiTop(), width: half, height: Math.max(0, h - uiTop() - MARGIN) });
      if (R && R.view) R.view.setBounds({ x: x + half + MARGIN, y: uiTop(), width: total - half - MARGIN, height: Math.max(0, h - uiTop() - MARGIN) });
    }
    else t.view.setBounds({ x, y: uiTop(), width: Math.max(0, w - x - MARGIN - rightW), height: Math.max(0, h - uiTop() - MARGIN) });
  }
  if (peek.backdrop) {
    win.contentView.addChildView(peek.backdrop); peek.backdrop.setBounds({ x: 0, y: 0, width: w, height: h });
    if (peek.view) { win.contentView.addChildView(peek.view); const pw = Math.min(1100, Math.round(w * 0.82)), ph = Math.round(h * 0.8); peek.view.setBounds({ x: Math.round((w - pw) / 2), y: Math.round((h - ph) / 2) + 26, width: pw, height: ph - 26 }); }
  }
  if (palView) { win.contentView.addChildView(palView); palView.setBounds({ x: 0, y: 0, width: w, height: h }); }
  if (dlpView) { win.contentView.addChildView(dlpView); dlpView.setBounds({ x: 0, y: 0, width: w, height: h }); }
  if (welView) { win.contentView.addChildView(welView); welView.setBounds({ x: 0, y: 0, width: w, height: h }); }
  if (dlgView) { win.contentView.addChildView(dlgView); dlgView.setBounds({ x: 0, y: 0, width: w, height: h }); } // toujours au-dessus
}
function viewBg() { return settings.theme === 'dark' ? '#0e1733' : '#eef3fb'; }

// ---------- Onglets ----------
function tabWebPrefs() {
  return {
    preload: path.join(__dirname, 'preload-page.js'),
    contextIsolation: true, sandbox: true, nodeIntegration: false, scrollBounce: true
  };
}

function wireCommon(wc) {
  wc.on('before-input-event', (e, input) => handleShortcut(e, input));
  wc.on('did-start-navigation', (e, url, inPlace, isMain) => {
    const u = (e && e.url) || url;
    const main = e && typeof e.isMainFrame === 'boolean' ? e.isMainFrame : isMain;
    if (!main || !u) return;
    const g = GOOGLE_AUTH.test(u);
    if (g && !wc._goyFF) { wc._goyUA = wc.getUserAgent(); wc.setUserAgent(FIREFOX_UA); wc._goyFF = true; }
    else if (!g && wc._goyFF) { wc.setUserAgent(wc._goyUA || app.userAgentFallback); wc._goyFF = false; }
  });
}
function setupGoogleSignIn(ses) {
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*', 'https://accounts.youtube.com/*'] }, (d, cb) => {
    const h = { ...d.requestHeaders };
    h['User-Agent'] = FIREFOX_UA;
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
    cb({ requestHeaders: h });
  });
}

function makeView(tab) {
  const view = new WebContentsView({ webPreferences: tabWebPrefs() });
  try { view.setBorderRadius(14); } catch {}
  view.setBackgroundColor(viewBg());
  const wc = view.webContents;
  tab.view = view;
  tab.wcId = wc.id;
  wireCommon(wc);
  wc.setWindowOpenHandler(({ url, disposition }) => {
    createTab(url, disposition !== 'background-tab');
    return { action: 'deny' };
  });
  wc.on('did-start-loading', () => { tab.loading = true; tab.startedAt = Date.now(); tab.blocked = 0; pushState(); });
  wc.on('did-stop-loading', () => {
    tab.loading = false;
    if (tab.startedAt) tab.loadMs = Date.now() - tab.startedAt;
    tab.url = wc.getURL() || tab.url;
    pushState();
  });
  wc.on('did-navigate', (e, url) => { view.setBackgroundColor(url.startsWith('glaze:') ? viewBg() : '#ffffff'); tab.url = url; tab.video = false; addHistory(url, tab.title); pushState(); });
  wc.on('did-navigate-in-page', (e, url, isMain) => { if (isMain) { tab.url = url; if (!history[0] || history[0].url !== url) addHistory(url, tab.title); pushState(); } });
  wc.on('page-title-updated', (e, title) => { tab.title = title; updateHistoryTitle(tab.url, title); pushState(); });
  wc.on('page-favicon-updated', (e, favs) => { tab.favicon = favs && favs[0]; pushState(); });
  wc.on('audio-state-changed', (e) => { tab.audible = !!(e && e.audible !== undefined ? e.audible : wc.isCurrentlyAudible()); if (tab.audible) checkVideo(tab); pushState(); });
  wc.on('media-started-playing', () => { checkVideo(tab); });
  wc.on('enter-html-full-screen', () => {
    if (tab.id !== activeId) return;
    htmlFull = true; try { view.setBorderRadius(0); } catch {}
    if (!win.isFullScreen()) { win.setFullScreen(true); tab.madeFull = true; }
    layout();
  });
  wc.on('leave-html-full-screen', () => {
    htmlFull = false; try { view.setBorderRadius(14); } catch {}
    if (tab.madeFull) { win.setFullScreen(false); tab.madeFull = false; }
    layout();
  });
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (!isMain || code === -3 || !url || url.startsWith('glaze:')) return; // -3 = navigation annulée
    tab.failedUrl = url;
    wc.loadURL(`glaze://error/?code=${code}&desc=${encodeURIComponent(desc)}&url=${encodeURIComponent(url)}`).catch(() => {});
  });
  wc.on('focus', () => { if (tab.id !== activeId && inSplit(tab.id) && inSplit(activeId)) { activeId = tab.id; catLastTab[tab.cat] = tab.id; pushState(); } });
  wc.on('found-in-page', (e, r) => { if (tab.id === activeId && win) win.webContents.send('find-result', { active: r.activeMatchOrdinal, total: r.matches }); });
  wc.on('context-menu', (e, p) => contextMenu(view, p));
  wc.on('render-process-gone', (e, d) => {
    if (d && d.reason === 'clean-exit') return;
    const url = tab.url;
    const again = tab.crashedAt && Date.now() - tab.crashedAt < 15000;
    tab.crashedAt = Date.now();
    setTimeout(() => { // 1er plantage : on recharge ; plantages répétés : page d'erreur
      if (wc.isDestroyed()) return;
      wc.loadURL(again ? `glaze://error/?code=crash&url=${encodeURIComponent(url)}` : url).catch(() => {});
    }, 300);
    pushState();
  });
  return view;
}

async function checkVideo(tab) {
  try {
    tab.video = await tab.view.webContents.executeJavaScript('!!document.querySelector("video") && [...document.querySelectorAll("video")].some(v => !v.paused && v.videoWidth > 0)');
    pushState();
  } catch {}
}

// Onglet « de réserve » déjà chargé : un nouvel onglet s'ouvre instantanément
let spareTab = null, spareTimer = null;
function prepareSpare(delay = 1500) {
  clearTimeout(spareTimer);
  spareTimer = setTimeout(() => {
    if (spareTab || !win || win.isDestroyed() || settings.gameMode || hiddenInTray) return;
    const t = { id: 0, url: HOME, title: 'Nouvel onglet', favicon: null, loading: true, sleeping: false, lastActive: Date.now(), loadMs: 0, blocked: 0, cat: null, spare: true };
    makeView(t);
    t.view.webContents.loadURL(HOME).catch(() => {});
    spareTab = t;
  }, delay);
}
function dropSpare() { clearTimeout(spareTimer); if (spareTab) { try { spareTab.view.webContents.close(); } catch {} spareTab = null; } }
function takeSpare(cat) {
  const t = spareTab;
  if (!t || !t.view || t.view.webContents.isDestroyed()) { spareTab = null; return null; }
  spareTab = null;
  t.id = nextId++; t.cat = cat || activeCat; t.spare = false; t.lastActive = Date.now();
  prepareSpare();
  return t;
}

function createTab(url = HOME, activate = true, cat, opts) {
  if (url === HOME && !(opts && opts.pinned)) {
    const sp = takeSpare(cat);
    if (sp) {
      let at = -1; tabs.forEach((t, i) => { if (t.cat === sp.cat) at = i; });
      if (at >= 0) tabs.splice(at + 1, 0, sp); else tabs.push(sp);
      if (activate) activateTab(sp.id); else pushState();
      return sp;
    }
  }
  const tab = { id: nextId++, url, title: url === HOME ? 'Nouvel onglet' : url, favicon: null, loading: true, sleeping: false, lastActive: Date.now(), loadMs: 0, blocked: 0, cat: cat || activeCat };
  // insère l'onglet juste après le dernier onglet de sa catégorie
  let at = -1;
  tabs.forEach((t, i) => { if (t.cat === tab.cat) at = i; });
  if (at >= 0) tabs.splice(at + 1, 0, tab); else tabs.push(tab);
  if (opts && opts.pinned) { tab.pinned = true; sortPinned(); }
  makeView(tab);
  tab.view.webContents.loadURL(url).catch(() => {});
  if (activate) activateTab(tab.id); else pushState();
  return tab;
}

function wake(tab) {
  if (!tab.sleeping) return;
  tab.sleeping = false;
  makeView(tab);
  tab.view.webContents.loadURL(tab.url).catch(() => {});
}

function sleepTab(tab) {
  if (!tab.view || tab.sleeping || tab.id === activeId) return;
  if (inSplit(tab.id) && inSplit(activeId)) return; // visible dans l'écran partagé
  try { const pid = tab.view.webContents.getOSProcessId(); const shared = tabs.filter(t => t.view && t.view.webContents.getOSProcessId() === pid).length; stats.saved(pidMemMB(pid) / Math.max(1, shared)); } catch {}
  try { win.contentView.removeChildView(tab.view); } catch {}
  try { tab.view.webContents.close(); } catch {}
  tab.view = null;
  tab.sleeping = true;
  tab.loading = false;
  tab.audible = false;
  tab.video = false;
}

const PIP_JS = `(async () => {
  try {
    if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return 'exit'; }
    const vids = [...document.querySelectorAll('video')].filter(v => v.videoWidth > 0);
    if (!vids.length) return 'none';
    vids.sort((a, b) => (b.paused ? 0 : 1) - (a.paused ? 0 : 1) || b.clientWidth - a.clientWidth);
    const v = vids[0];
    v.disablePictureInPicture = false;
    await v.requestPictureInPicture();
    return 'ok';
  } catch (e) { return 'error:' + e.message; }
})()`;

async function togglePip(tab, auto) {
  if (!tab || !tab.view) return;
  let res = 'error';
  try { res = await tab.view.webContents.executeJavaScript(PIP_JS, true); } catch {}
  if (String(res).startsWith('error') && /youtube\.com\/(watch|shorts)/.test(tab.url) && !auto) openMiniPlayer(tab);
}

// Lecteur flottant de secours pour YouTube
async function openMiniPlayer(tab) {
  let id = null, t = 0;
  try { const u = new URL(tab.url); id = u.searchParams.get('v') || (u.pathname.match(/\/shorts\/([^/?]+)/) || [])[1]; } catch {}
  if (!id) return;
  try { t = Math.floor(await tab.view.webContents.executeJavaScript('(() => { const v = document.querySelector("video"); if (!v) return 0; v.pause(); return v.currentTime; })()')); } catch {}
  if (pipWin && !pipWin.isDestroyed()) pipWin.close();
  pipWin = new BrowserWindow({
    width: 480, height: 300, minWidth: 260, minHeight: 170, frame: false, alwaysOnTop: true, skipTaskbar: false,
    backgroundColor: '#000000', title: 'Glaze – lecteur flottant', icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload-mini.js'), contextIsolation: true, sandbox: true }
  });
  pipWin.setAlwaysOnTop(true, 'floating');
  const [sx, sy, sw, sh] = (() => { const { screen } = require('electron'); const a = screen.getPrimaryDisplay().workArea; return [a.x, a.y, a.width, a.height]; })();
  pipWin.setPosition(sx + sw - 500, sy + sh - 320);
  pipWin.loadFile(path.join(__dirname, 'ui', 'mini.html'));
  const v = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true } });
  pipWin.contentView.addChildView(v);
  const fit = () => { const [w, h] = pipWin.getContentSize(); v.setBounds({ x: 0, y: 28, width: w, height: h - 28 }); };
  fit(); pipWin.on('resize', fit);
  v.webContents.loadURL(`https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&start=${t}`, { httpReferrer: 'https://www.youtube.com/' }).catch(() => {});
  pipWin.on('closed', () => { pipWin = null; });
}

function activateTab(id) {
  const tab = tabs.find(t => t.id === id);
  if (!tab || !win) return;
  const prev = activeTab();
  if (prev && prev.id !== id && prev.view && !(inSplit(prev.id) && inSplit(id))) {
    if (settings.autoPip && prev.video && prev.audible && !settings.gameMode) togglePip(prev, true);
    try { win.contentView.removeChildView(prev.view); } catch {}
    const pp = inSplit(prev.id) ? splitPartner(prev.id) : null;
    if (pp && pp.view) { try { win.contentView.removeChildView(pp.view); } catch {} }
  }
  activeId = id;
  if (tab.cat !== activeCat) activeCat = tab.cat;
  catLastTab[tab.cat] = id;
  tab.lastActive = Date.now();
  wake(tab);
  win.contentView.addChildView(tab.view);
  if (inSplit(id)) { const o = splitPartner(id); if (o) { wake(o); win.contentView.addChildView(o.view); } }
  layout();
  if (tab.url !== HOME) tab.view.webContents.focus();
  pushState();
}
function startSplit(otherId) {
  const a = activeTab(), b = tabs.find(t => t.id === otherId);
  if (!a || !b || a.id === b.id) return;
  if (split) endSplit(true);
  if (b.cat !== a.cat) { b.cat = a.cat; }
  split = { left: a.id, right: b.id };
  activateTab(a.id);
}
function endSplit(silent) {
  if (!split) return;
  const keep = activeId;
  const other = splitPartner(keep);
  split = null;
  if (other && other.view && other.id !== keep) { try { win.contentView.removeChildView(other.view); } catch {} }
  if (!silent) { layout(); pushState(); }
}

function closeTab(id) {
  const i = tabs.findIndex(t => t.id === id);
  if (i < 0) return;
  let preferId = null;
  if (inSplit(id)) { const o = splitPartner(id); split = null; if (o) preferId = o.id; }
  const [tab] = tabs.splice(i, 1);
  if (tab.view) {
    try { win.contentView.removeChildView(tab.view); } catch {}
    try { tab.view.webContents.close(); } catch {}
  }
  if (activeId === id) {
    activeId = null;
    if (preferId && tabs.some(t => t.id === preferId)) { activateTab(preferId); return; }
    const same = tabs.filter(t => t.cat === tab.cat);
    if (!same.length) { createTab(HOME, true, tab.cat); return; }
    const after = tabs.slice(i).find(t => t.cat === tab.cat);
    activateTab((after || same[same.length - 1]).id);
  } else pushState();
}

// ---------- Onglet détaché dans sa propre fenêtre (glisser un onglet hors de Glaze, comme Opera GX) ----------
const detached = new Map(); // id de fenêtre -> { dw, tab }
const DET_BAR = 44;
function detachTab(id, pt) {
  const i = tabs.findIndex(t => t.id === id);
  if (i < 0 || !win) return;
  const tab = tabs[i];
  if (inSplit(id)) endSplit();
  if (!tab.view) { makeView(tab); tab.sleeping = false; tab.view.webContents.loadURL(tab.url || HOME).catch(() => {}); }
  const p = pt || screen.getCursorScreenPoint();
  const [W, H] = win.getSize();
  const w = Math.min(1200, Math.max(720, Math.round(W * 0.8))), h = Math.min(820, Math.max(500, Math.round(H * 0.8)));
  const isWin = process.platform === 'win32';
  const dw = new BrowserWindow({
    x: Math.round(p.x - w / 2), y: Math.round(p.y - 20), width: w, height: h, minWidth: 420, minHeight: 300, frame: false, show: false,
    backgroundColor: isWin ? '#00000000' : '#0b1430', backgroundMaterial: isWin ? 'acrylic' : undefined, roundedCorners: true,
    icon: path.join(__dirname, 'assets', 'icon.png'), title: tab.title || 'Glaze',
    webPreferences: { preload: path.join(__dirname, 'preload-detached.js'), contextIsolation: true, sandbox: true }
  });
  dw.loadFile(path.join(__dirname, 'ui', 'detached.html'));
  // on retire l'onglet de la fenêtre principale sans fermer la page (elle garde son état : vidéo, formulaire…)
  tabs.splice(i, 1);
  try { win.contentView.removeChildView(tab.view); } catch {}
  if (activeId === id) {
    activeId = null;
    const same = tabs.filter(t => t.cat === tab.cat);
    if (!same.length) createTab(HOME, true, tab.cat); else activateTab((tabs.slice(i).find(t => t.cat === tab.cat) || same[same.length - 1]).id);
  } else pushState();
  const entry = { dw, tab, attaching: false };
  detached.set(dw.id, entry);
  dw.contentView.addChildView(tab.view);
  const fit = () => { if (dw.isDestroyed() || !tab.view) return; const [cw, ch] = dw.getContentSize(); tab.view.setBounds({ x: 6, y: DET_BAR, width: cw - 12, height: ch - DET_BAR - 6 }); };
  fit(); dw.on('resize', fit);
  const send = () => {
    if (dw.isDestroyed() || !tab.view) return;
    const wc = tab.view.webContents;
    dw.webContents.send('det:state', { title: tab.title, url: tab.url, favicon: tab.favicon, theme: settings.theme, canBack: wc.navigationHistory.canGoBack(), canForward: wc.navigationHistory.canGoForward() });
    dw.setTitle((tab.title || 'Glaze') + ' – Glaze');
  };
  entry.send = send;
  const wc = tab.view.webContents;
  const onChange = () => send();
  for (const ev of ['page-title-updated', 'did-navigate', 'did-navigate-in-page', 'page-favicon-updated', 'did-stop-loading']) wc.on(ev, onChange);
  entry.off = () => { for (const ev of ['page-title-updated', 'did-navigate', 'did-navigate-in-page', 'page-favicon-updated', 'did-stop-loading']) wc.removeListener(ev, onChange); };
  dw.webContents.on('did-finish-load', send);
  dw.once('ready-to-show', () => { dw.show(); wc.focus(); });
  dw.on('closed', () => {
    detached.delete(dw.id);
    if (!entry.attaching && tab.view) { try { tab.view.webContents.close(); } catch {} tab.view = null; }
  });
}
function attachTab(entry) {
  const { dw, tab } = entry;
  entry.attaching = true;
  if (entry.off) entry.off();
  try { dw.contentView.removeChildView(tab.view); } catch {}
  tab.cat = activeCat;
  tabs.push(tab);
  activateTab(tab.id);
  dw.close();
  showWin();
}

// ---------- Mode Brainrot : une vidéo de gameplay à côté de la page, comme les vidéos TikTok ----------
const BRAINROT = [
  ['subway', 'Subway Surfers', 'subway surfers gameplay no copyright'],
  ['parkour', 'Parkour Minecraft (sauts)', 'minecraft parkour gameplay no copyright'],
  ['jumps', 'Sauts satisfaisants (GTA / voitures)', 'gta ramp jumps gameplay no copyright'],
  ['facetoface', 'Face to face La Salle', 'face to face la salle'],
  ['soap', 'Découpe de savon (satisfaisant)', 'soap cutting satisfying no talking']
];
let brView = null, brKind = null;
const brWidth = () => { const [w] = win.getContentSize(); return Math.max(260, Math.min(420, Math.round(w * 0.26))); };
async function brainrotIds(query) {
  try {
    const r = await net.fetch('https://www.youtube.com/results?search_query=' + encodeURIComponent(query) + '&sp=EgIYAg%253D%253D', { headers: { 'Accept-Language': 'fr-FR,fr;q=0.9' } });
    const html = await r.text();
    const ids = [...new Set([...html.matchAll(/"videoId":"([\w-]{11})"/g)].map(m => m[1]))];
    return ids.slice(0, 12);
  } catch { return []; }
}
async function startBrainrot(kind) {
  const item = BRAINROT.find(b => b[0] === kind) || BRAINROT[0];
  brKind = item[0];
  if (!brView) {
    brView = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, autoplayPolicy: 'no-user-gesture-required' } });
    brView.setBackgroundColor('#000000');
    try { brView.setBorderRadius(14); } catch {}
    brView.webContents.setWindowOpenHandler(({ url }) => { createTab(url, true); return { action: 'deny' }; });
    // vidéo en plein cadre vertical, comme sur TikTok, sans les titres par-dessus
    brView.webContents.on('dom-ready', () => { brView && brView.webContents.insertCSS('html,body{background:#000!important}.html5-video-container,.html5-main-video,video{width:100%!important;height:100%!important;left:0!important;top:0!important}video{object-fit:cover!important}.ytp-chrome-top,.ytp-pause-overlay,.ytp-watermark,.ytp-gradient-top,.ytp-youtube-button,.ytp-show-cards-title{display:none!important}').catch(() => {}); });
    brView.webContents.on('will-navigate', (e, url) => { if (!/youtube(-nocookie)?\.com\/embed\//.test(url)) { e.preventDefault(); createTab(url, true); } });
  }
  layout(); pushState();
  const ids = await brainrotIds(item[2]);
  if (!brView) return;
  if (!ids.length) { brView.webContents.loadURL('https://www.youtube.com/results?search_query=' + encodeURIComponent(item[2])); return; }
  const id = ids[Math.floor(Math.random() * Math.min(ids.length, 6))];
  const pl = ids.filter(x => x !== id).slice(0, 8).join(',');
  brView.webContents.loadURL(`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&controls=0&loop=1&playlist=${id},${pl}&modestbranding=1&rel=0&playsinline=1`, { httpReferrer: 'https://glaze.app/' });
}
function stopBrainrot() {
  if (!brView) return;
  try { win.contentView.removeChildView(brView); } catch {}
  try { brView.webContents.close(); } catch {}
  brView = null; brKind = null; layout(); pushState();
}
function brainrotMenu() {
  const t = BRAINROT.map(([k, n]) => ({ type: 'radio', label: n, checked: brKind === k, click: () => startBrainrot(k) }));
  t.unshift({ label: 'Mode Brainrot : une vidéo à côté de ta page', enabled: false });
  if (brView) t.push({ type: 'separator' }, { label: 'Autre vidéo', click: () => startBrainrot(brKind) }, { label: 'Arrêter', click: () => stopBrainrot() });
  Menu.buildFromTemplate(t).popup({ window: win });
}

// ---------- Bouton panique : Glaze disparaît instantanément ----------
function panic() {
  try { saveSession(true); } catch {}
  for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.setAudioMuted(true); w.hide(); } catch {} }
  try { if (tray) tray.destroy(); } catch {}
  quitting = true;
  setImmediate(() => app.exit(0));
}

function sortPinned() { // onglets épinglés toujours en tête de leur catégorie
  const order = new Map(tabs.map((t, i) => [t, i]));
  tabs.sort((a, b) => (a.cat === b.cat ? ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || order.get(a) - order.get(b) : order.get(a) - order.get(b)));
}
function togglePin(id) { const t = tabs.find(x => x.id === id); if (!t) return; t.pinned = !t.pinned; sortPinned(); pushState(); }
function toggleMute(id) {
  const t = tabs.find(x => x.id === id);
  if (!t || !t.view) return;
  t.muted = !t.view.webContents.isAudioMuted();
  t.view.webContents.setAudioMuted(t.muted);
  pushState();
}

// ---------- Capture d'écran ----------
async function screenshot() {
  const t = activeTab();
  if (!t || !t.view) return;
  try {
    const img = await t.view.webContents.capturePage();
    try {
      if (typeof clipboard.writeImage === 'function') clipboard.writeImage(img);
      else { const { ClipboardItem } = require('electron'); await clipboard.write([new ClipboardItem({ 'image/png': new Blob([img.toPNG()], { type: 'image/png' }) })]); }
    } catch (e) { console.error('presse-papiers', e.message); }
    const dir = path.join(app.getPath('pictures'), 'Glaze');
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date(), pad = (n) => String(n).padStart(2, '0');
    const file = path.join(dir, `Capture ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}h${pad(d.getMinutes())}m${pad(d.getSeconds())}.png`);
    fs.writeFileSync(file, img.toPNG());
    if (win) win.webContents.send('flash');
    addNotice({ key: 'shot', icon: 'star', text: 'Capture copiée et enregistrée dans Images › Glaze', timeout: 8000,
      actions: [{ id: 'open', label: 'Ouvrir', primary: true }, { id: 'folder', label: 'Dossier' }],
      onAction: (a) => { if (a === 'open') shell.openPath(file); else shell.showItemInFolder(file); } });
  } catch (e) { console.error(e); }
}

// ---------- Traduction ----------
function translatePage() {
  const t = activeTab();
  if (!t || !/^https?:/.test(t.url)) return;
  navigate(`https://translate.google.com/translate?sl=auto&tl=fr&u=${encodeURIComponent(t.url)}`);
}

// ---------- Mode lecture ----------
const readerCache = new Map();
let readabilitySrc = null;
function sanitizeHtml(html) {
  return String(html || '')
    .replace(/<(script|style|iframe|object|template|noscript|textarea|select|button)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(script|style|iframe|object|embed|template|noscript|form|input|button|textarea|select|link|meta|base)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}
async function readerMode() {
  const t = activeTab();
  if (!t || !t.view || !/^https?:/.test(t.url)) return;
  if (!readabilitySrc) readabilitySrc = fs.readFileSync(path.join(__dirname, 'features', 'readability.js'), 'utf8');
  let r = null;
  try {
    r = await t.view.webContents.executeJavaScriptInIsolatedWorld(1999, [{ code: readabilitySrc + `
;(() => { try { const doc = document.cloneNode(true); const res = new Readability(doc, { charThreshold: 300 }).parse();
  return res ? { title: res.title, content: res.content, byline: res.byline, siteName: res.siteName, length: res.length, lang: document.documentElement.lang || '' } : null; } catch (e) { return null; } })();` }]);
  } catch {}
  if (!r || !r.content || r.length < 300) {
    addNotice({ key: 'reader', icon: 'star', text: 'Pas d\'article à mettre en mode lecture sur cette page', timeout: 5000, actions: [] });
    return;
  }
  const id = Math.random().toString(36).slice(2, 10);
  readerCache.set(id, { ...r, content: sanitizeHtml(r.content), url: t.url });
  if (readerCache.size > 20) readerCache.delete(readerCache.keys().next().value);
  t.readerSrc = t.url;
  t.view.webContents.loadURL(`glaze://reader/?id=${id}`).catch(() => {});
}

// ---------- Catégories ----------
function saveCategories() { writeJSON('categories.json', { categories, activeCat }); }
function selectCat(id) {
  if (!categories.some(c => c.id === id)) return;
  activeCat = id;
  const inCat = tabs.filter(t => t.cat === id);
  const last = inCat.find(t => t.id === catLastTab[id]) || inCat[inCat.length - 1];
  if (last) activateTab(last.id); else createTab(HOME, true, id);
  saveCategories();
}
function addCategory(name) {
  const used = new Set(categories.map(c => c.color));
  const c = { id: 'c' + Date.now().toString(36), name: (name || `Catégorie ${categories.length + 1}`).slice(0, 30), color: CAT_COLORS.find(x => !used.has(x)) || CAT_COLORS[categories.length % CAT_COLORS.length] };
  categories.push(c);
  saveCategories();
  selectCat(c.id);
  return c.id;
}
function renameCategory(id, name) {
  const c = categories.find(x => x.id === id);
  name = String(name || '').trim().slice(0, 30);
  if (c && name) { c.name = name; saveCategories(); pushState(); }
}
async function deleteCategory(id) {
  const c = categories.find(x => x.id === id);
  if (!c || !win) return;
  if (categories.length <= 1) {
    await showDialog({ icon: 'info', color: c.color, title: 'Impossible de supprimer', message: 'C\'est ta dernière catégorie : il en faut au moins une.', buttons: [{ id: 'ok', label: 'OK', kind: 'primary' }], cancelId: 'ok' });
    return;
  }
  const inCat = tabs.filter(t => t.cat === id && t.url !== HOME);
  const others = categories.filter(x => x.id !== id);
  const n = inCat.length;
  const r = await showDialog({
    icon: 'trash', color: c.color,
    title: `Supprimer « ${c.name} » ?`,
    message: n ? `Cette catégorie contient ${n} onglet${n > 1 ? 's' : ''}. Que veux-tu en faire ?` : 'Cette catégorie est vide.',
    select: n ? { label: 'Déplacer les onglets vers', options: others.map(o => ({ id: o.id, label: o.name, color: o.color })) } : null,
    buttons: n
      ? [{ id: 'cancel', label: 'Annuler' }, { id: 'close', label: 'Fermer les onglets', kind: 'danger' }, { id: 'move', label: 'Déplacer les onglets', kind: 'primary' }]
      : [{ id: 'cancel', label: 'Annuler' }, { id: 'delete', label: 'Supprimer', kind: 'danger' }],
    cancelId: 'cancel', defaultId: n ? 'move' : 'delete'
  });
  if (!r || r.button === 'cancel') return;
  const move = n && r.button === 'move';
  const target = categories.find(x => x.id === (r.select || others[0].id)) || others[0];
  categories = categories.filter(x => x.id !== id);
  delete catLastTab[id];
  for (const t of tabs.filter(x => x.cat === id)) {
    if (move && t.url !== HOME) t.cat = target.id;
    else { tabs = tabs.filter(x => x !== t); if (t.view) { try { win.contentView.removeChildView(t.view); } catch {} try { t.view.webContents.close(); } catch {} } }
  }
  if (activeId && !tabs.some(t => t.id === activeId)) activeId = null;
  if (activeCat === id || !activeId) selectCat(move ? target.id : categories[0].id);
  saveCategories(); pushState();
}

// ---------- Aperçu d'un lien (Maj + clic) ----------
const peek = { backdrop: null, view: null };
function openPeek(url) {
  if (!win || !/^https?:/i.test(url)) return;
  closePeek();
  const b = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-overlay.js'), contextIsolation: true, sandbox: true } });
  b.setBackgroundColor('#00000000');
  peek.backdrop = b;
  b.webContents.loadFile(path.join(__dirname, 'ui', 'peek.html'));
  b.webContents.once('did-finish-load', () => b.webContents.send('ov:open', { url, theme: settings.theme, accent: settings.accent }));
  const v = new WebContentsView({ webPreferences: tabWebPrefs() });
  try { v.setBorderRadius(16); } catch {}
  v.setBackgroundColor('#ffffff');
  peek.view = v;
  wireCommon(v.webContents);
  v.webContents.setWindowOpenHandler(({ url: u }) => { createTab(u, true); return { action: 'deny' }; });
  v.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'Escape') { e.preventDefault(); closePeek(); } });
  v.webContents.on('did-navigate', (e, u) => { if (peek.backdrop) peek.backdrop.webContents.send('ov:url', u); });
  v.webContents.on('page-title-updated', (e, t) => { if (peek.backdrop) peek.backdrop.webContents.send('ov:title', t); });
  v.webContents.loadURL(url).catch(() => {});
  layout();
}
function closePeek(open) {
  const url = peek.view ? peek.view.webContents.getURL() : '';
  for (const k of ['view', 'backdrop']) { const x = peek[k]; if (x) { try { win.contentView.removeChildView(x); } catch {} try { x.webContents.close(); } catch {} peek[k] = null; } }
  if (open && url) createTab(url, true);
}

// ---------- Présentation animée (premier lancement, rejouable) ----------
let welView = null;
function openWelcome() {
  if (!win || welView) return;
  const v = new WebContentsView({ webPreferences: tabWebPrefs() });
  v.setBackgroundColor(viewBg());
  welView = v;
  layout();
  v.webContents.loadURL('glaze://welcome/').catch(() => {});
  v.webContents.once('did-finish-load', () => v.webContents.focus());
  v.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'Escape') { /* géré par la page */ } });
}
function closeWelcome() {
  if (!welView) return;
  try { win.contentView.removeChildView(welView); } catch {}
  try { welView.webContents.close(); } catch {}
  welView = null;
  if (!settings.seenWelcome) { settings.seenWelcome = true; ctx.saveSettings(); }
  const t = activeTab(); if (t && t.view) t.view.webContents.focus();
}

// ---------- Mini-panneau des téléchargements (façon Opera GX) ----------
let dlpView = null, dlpTimer = null, dlpRight = 120;
function sendDlp() {
  if (!dlpView) return;
  dlpView.webContents.send('dlp:data', { items: downloads.act.list(), theme: settings.theme, accent: settings.accent, right: dlpRight * uiZ(), top: uiTop() - 8 });
}
function openDlPop(right) {
  if (!win) return;
  if (dlpView) { closeDlPop(); return; }
  dlpRight = Number(right) || 120;
  const v = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-dlpop.js'), contextIsolation: true, sandbox: true } });
  v.setBackgroundColor('#00000000');
  dlpView = v; layout();
  v.webContents.loadFile(path.join(__dirname, 'ui', 'dlpop.html'));
  v.webContents.once('did-finish-load', () => { sendDlp(); v.webContents.focus(); });
  dlpTimer = setInterval(sendDlp, 700);
}
function closeDlPop() {
  clearInterval(dlpTimer);
  if (!dlpView) return;
  try { win.contentView.removeChildView(dlpView); } catch {}
  try { dlpView.webContents.close(); } catch {}
  dlpView = null;
}

// ---------- Recherche éclair (Ctrl+K) ----------
let palView = null;
function openPalette() {
  if (!win) return;
  if (palView) { closePalette(); return; }
  const v = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-overlay.js'), contextIsolation: true, sandbox: true } });
  v.setBackgroundColor('#00000000');
  palView = v;
  layout();
  v.webContents.loadFile(path.join(__dirname, 'ui', 'palette.html'));
  v.webContents.once('did-finish-load', () => {
    const cat = (id) => (categories.find(c => c.id === id) || {}).name || '';
    v.webContents.send('ov:open', {
      theme: settings.theme, accent: settings.accent,
      tabs: tabs.map(t => ({ id: t.id, title: t.title || t.url, url: t.url === HOME ? '' : t.url, cat: cat(t.cat), active: t.id === activeId, sleeping: t.sleeping })),
      bookmarks: bookmarks.map(b => ({ title: b.title, url: b.url })),
      history: history.slice(0, 3000).map(h => ({ title: h.title, url: h.url, time: h.time })),
      categories: categories.map(c => ({ id: c.id, name: c.name, color: c.color })),
      search: settings.search
    });
    v.webContents.focus();
  });
}
function closePalette() {
  if (!palView) return;
  try { win.contentView.removeChildView(palView); } catch {}
  try { palView.webContents.close(); } catch {}
  palView = null;
  const t = activeTab(); if (t && t.view) t.view.webContents.focus();
}
const PAL_ACTIONS = {
  newtab: () => createTab(HOME, true), game: () => setGameMode(!settings.gameMode), split: () => handleShortcutAction('split'),
  history: () => openInternal('glaze://history/'), downloads: () => openInternal('glaze://downloads/'), settings: () => openInternal('glaze://settings/'),
  stats: () => openInternal('glaze://stats/'), passwords: () => openInternal('glaze://passwords/'), bookmarks: () => openInternal('glaze://bookmarks/'),
  newcat: () => { const id = addCategory(); win.webContents.send('rename-cat', id); }, sleepall: () => { for (const t of tabs) if (t.id !== activeId) sleepTab(t); pushState(); },
  theme: () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; nativeTheme.themeSource = settings.theme; ctx.saveSettings(); pushState(); broadcastInternal(); },
  vpn: () => openInternal('glaze://vpn/'), brainrot: () => { if (brView) stopBrainrot(); else startBrainrot('subway'); }, panic: () => panic(), sync: () => { if (sync.isOn()) sync.syncNow(false); else openInternal('glaze://sync/'); }, overlay: () => { const t = activeTab(); if (t && /^https?:/.test(t.url)) overlay.open(t.url); }, reopen: () => reopenClosed(), pip: () => togglePip(activeTab()),
  welcome: () => openWelcome(), shot: () => screenshot(), translate: () => translatePage(), reader: () => readerMode(), pin: () => { if (activeId) togglePin(activeId); }, mute: () => { if (activeId) toggleMute(activeId); }
};
function handleShortcutAction(a) {
  if (a === 'split') { if (split) endSplit(); else { const other = tabs.filter(x => x.cat === activeCat && x.id !== activeId).sort((p, q) => q.lastActive - p.lastActive)[0]; if (other) startSplit(other.id); } }
}

// ---------- Fenêtres de confirmation dans le style Glaze ----------
let dlgView = null, dlgResolve = null;
function showDialog(opts) {
  return new Promise((resolve) => {
    if (!win) return resolve(null);
    closeDialog(null);
    dlgResolve = resolve;
    const v = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-dialog.js'), contextIsolation: true, sandbox: true } });
    v.setBackgroundColor('#00000000');
    dlgView = v;
    win.contentView.addChildView(v);
    layout();
    v.webContents.loadFile(path.join(__dirname, 'ui', 'dialog.html'));
    v.webContents.once('did-finish-load', () => {
      v.webContents.send('dlg:open', { ...opts, theme: settings.theme, accent: settings.accent, anim: settings.gameMode ? 'none' : settings.anim, sounds: settings.sounds && !settings.gameMode, volume: settings.soundVolume });
      v.webContents.focus();
    });
  });
}
function closeDialog(result) {
  if (dlgView) {
    try { win.contentView.removeChildView(dlgView); } catch {}
    try { dlgView.webContents.close(); } catch {}
    dlgView = null;
  }
  if (dlgResolve) { const r = dlgResolve; dlgResolve = null; r(result); }
}
ctx.showDialog = (o) => showDialog(o);

function moveTab(tabId, catId) {
  const t = tabs.find(x => x.id === tabId);
  if (!t || t.cat === catId || !categories.some(c => c.id === catId)) return;
  const wasActive = t.id === activeId;
  const from = t.cat;
  tabs = tabs.filter(x => x !== t);
  t.cat = catId;
  let at = -1; tabs.forEach((x, i) => { if (x.cat === catId) at = i; });
  if (at >= 0) tabs.splice(at + 1, 0, t); else tabs.push(t);
  if (wasActive) {
    const rest = tabs.filter(x => x.cat === from);
    if (rest.length) activateTab(rest[rest.length - 1].id);
    else createTab(HOME, true, from);
  } else pushState();
}
function tabMenu(tabId) {
  const t = tabs.find(x => x.id === tabId);
  if (!t || !win) return;
  const others = categories.filter(c => c.id !== t.cat);
  Menu.buildFromTemplate([
    { label: 'Déplacer vers', submenu: [
      ...others.map(c => ({ label: c.name, click: () => moveTab(t.id, c.id) })),
      ...(others.length ? [{ type: 'separator' }] : []),
      { label: 'Nouvelle catégorie…', click: () => { const prevCat = t.cat; const id = addCategory(); moveTab(t.id, id); activateTab(t.id); const blank = tabs.find(x => x.cat === id && x.url === HOME && x.id !== t.id); if (blank) closeTab(blank.id); win.webContents.send('rename-cat', id); void prevCat; } }
    ] },
    ...(t.id !== activeId && !inSplit(t.id) ? [{ label: 'Écran partagé avec l\'onglet actif', click: () => startSplit(t.id) }] : []),
    ...(inSplit(t.id) ? [{ label: 'Quitter l\'écran partagé', click: () => endSplit() }] : []),
    { label: t.pinned ? 'Détacher l\'onglet' : 'Épingler l\'onglet', click: () => togglePin(t.id) },
    ...(t.view ? [{ label: t.muted ? 'Réactiver le son' : 'Couper le son de l\'onglet', click: () => toggleMute(t.id) }] : []),
    { label: 'Dupliquer', click: () => createTab(t.url, true, t.cat) },
    { label: 'Ouvrir dans une nouvelle fenêtre', click: () => { const b = win.getBounds(); detachTab(t.id, { x: b.x + b.width / 2 + 60, y: b.y + 80 }); } },
    ...(/^https?:/.test(t.url) ? [{ label: 'Ouvrir en overlay (par-dessus les jeux)', click: () => overlay.open(t.url) }] : []),
    { label: t.sleeping ? 'Onglet en veille' : 'Mettre en veille', enabled: !t.sleeping && t.id !== activeId, click: () => { sleepTab(t); pushState(); } },
    { type: 'separator' },
    { label: 'Fermer les autres onglets de la catégorie', click: () => { for (const x of tabs.filter(x => x.cat === t.cat && x.id !== t.id)) closeTab(x.id); } },
    { label: 'Fermer', click: () => closeTab(t.id) }
  ]).popup({ window: win });
}

// ---------- Session (onglets rouverts au démarrage) ----------
let sessionTimer = null;
let lastSessionStr = '';
function saveSession(now) {
  clearTimeout(sessionTimer);
  const doSave = () => {
    const data = {
      tabs: [...tabs, ...[...detached.values()].map(d => d.tab)].filter(t => t.url && !t.url.startsWith('about:') && !t.url.startsWith('glaze://error') && !(t.url.startsWith('glaze://reader') && !t.readerSrc)).map(t => ({ url: (t.url.startsWith('glaze://reader') && t.readerSrc) ? t.readerSrc : t.url, title: t.title, favicon: t.favicon, cat: t.cat, active: t.id === catLastTab[t.cat], pinned: !!t.pinned })),
      activeCat
    };
    const str = JSON.stringify(data);
    if (str === lastSessionStr) return; // rien n'a changé : pas d'écriture disque
    lastSessionStr = str;
    writeJSON('session.json', data, true);
  };
  if (now) doSave(); else sessionTimer = setTimeout(doSave, 1500);
}
function restoreSession() {
  const ses = readJSON('session.json', null);
  if (!ses || !Array.isArray(ses.tabs) || !ses.tabs.length) return false;
  for (const st of ses.tabs) {
    if (typeof st.url === 'string' && st.url.startsWith('goynav://')) st.url = 'glaze://' + st.url.slice(9);
    if (!categories.some(c => c.id === st.cat)) st.cat = categories[0].id;
    const tab = { id: nextId++, url: st.url, title: st.title || st.url, favicon: st.favicon || null, loading: false, sleeping: true, view: null, lastActive: Date.now() - 1000, loadMs: 0, blocked: 0, cat: st.cat, pinned: !!st.pinned };
    tabs.push(tab);
    if (st.active) catLastTab[st.cat] = tab.id;
  }
  activeCat = categories.some(c => c.id === ses.activeCat) ? ses.activeCat : categories[0].id;
  selectCat(activeCat);
  return true;
}

function activeTab() { return tabs.find(t => t.id === activeId); }

// Veille des onglets inactifs
setInterval(() => {
  if (!settings) return;
  const minutes = settings.gameMode ? 0.5 : settings.sleepMinutes;
  if (!minutes) return;
  const limit = Date.now() - minutes * 60000;
  let changed = false;
  for (const t of tabs) {
    if (t.id !== activeId && !t.sleeping && t.view && t.lastActive < limit && !t.view.webContents.isCurrentlyAudible()) { sleepTab(t); changed = true; }
  }
  if (changed) pushState();
}, 20000);

// ---------- Barre latérale ----------
function mobileUA() {
  return `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Mobile Safari/537.36`;
}
function ensurePanel(id) {
  if (panelViews[id]) return panelViews[id];
  const p = PANELS[id];
  const view = new WebContentsView({ webPreferences: tabWebPrefs() });
  try { view.setBorderRadius(14); } catch {}
  view.setBackgroundColor(viewBg());
  const wc = view.webContents;
  if (p.mobile) wc.setUserAgent(mobileUA());
  if (!p.internal) wc.setBackgroundThrottling(false); // garde WhatsApp & co réactifs en arrière-plan
  wireCommon(wc);
  wc.setWindowOpenHandler(({ url }) => { createTab(url, true); return { action: 'deny' }; });
  wc.on('context-menu', (e, params) => contextMenu(view, params));
  wc.on('did-stop-loading', () => pushState());
  wc.on('page-title-updated', (e, title) => {
    const m = /^\((\d+)\+?\)/.exec(title || '');
    const n = m ? parseInt(m[1], 10) : 0;
    const before = badges[id] || 0;
    badges[id] = n;
    if (n > before && win && !win.isFocused()) win.flashFrame(true);
    if (n !== before) pushState();
  });
  wc.loadURL(p.url).catch(() => {});
  panelViews[id] = view;
  if (!p.internal) savePanels();
  return view;
}
// Messageries : gardées en mémoire pour les notifications. Les autres se libèrent quand on ne s'en sert plus.
const KEEP_ALIVE = /whatsapp|discord|messenger|telegram|snapchat|instagram/i;
const keepAlive = (id) => PANELS[id] && !PANELS[id].internal && KEEP_ALIVE.test(id + ' ' + PANELS[id].url);
function savePanels() {
  writeJSON('panels.json', Object.keys(panelViews).filter(id => keepAlive(id)));
}
const panelHiddenAt = {};
setInterval(() => {
  for (const id of Object.keys(panelViews)) {
    if (id === openPanel || keepAlive(id)) { delete panelHiddenAt[id]; continue; }
    const v = panelViews[id];
    if (v.webContents.isCurrentlyAudible()) { panelHiddenAt[id] = Date.now(); continue; }
    if (!panelHiddenAt[id]) panelHiddenAt[id] = Date.now();
    else if (Date.now() - panelHiddenAt[id] > 8 * 60000) { delete panelHiddenAt[id]; destroyPanel(id); pushState(); }
  }
}, 60000);
function restorePanels() {
  if (!settings.keepPanels || !settings.sidebar) return;
  for (const id of readJSON('panels.json', [])) if (keepAlive(id)) ensurePanel(id);
  pushState();
}
function destroyPanel(id) {
  const v = panelViews[id];
  if (!v) return;
  if (openPanel === id) openPanel = null;
  try { win.contentView.removeChildView(v); } catch {}
  try { v.webContents.close(); } catch {}
  delete panelViews[id];
  delete badges[id];
  if (!PANELS[id].internal) savePanels();
}
function hidePanel() {
  if (!openPanel) return;
  const id = openPanel;
  openPanel = null;
  if (PANELS[id].internal) destroyPanel(id);
  else if (panelViews[id]) { try { win.contentView.removeChildView(panelViews[id]); } catch {} }
}
// Ouvre VirusTotal dans la barre latérale sur une adresse précise (fichier, lien ou site)
function openVirusTotal(target) {
  if (!win) return;
  if ((settings.sideHidden || []).includes('virustotal')) { settings.sideHidden = settings.sideHidden.filter(x => x !== 'virustotal'); ctx.saveSettings(); }
  if (!settings.sidebar) { settings.sidebar = true; ctx.saveSettings(); }
  if (openPanel !== 'virustotal') togglePanel('virustotal');
  const v = ensurePanel('virustotal');
  v.webContents.loadURL(target || PANELS.virustotal.url).catch(() => {});
}
function vtForUrl(u) { return 'https://www.virustotal.com/gui/search/' + encodeURIComponent(encodeURIComponent(u)); }
function vtForHash(h) { return 'https://www.virustotal.com/gui/file/' + h; }

function togglePanel(id) {
  if (!PANELS[id] || !win) return;
  if (openPanel === id) { hidePanel(); layout(); pushState(); return; }
  hidePanel();
  openPanel = id;
  win.contentView.addChildView(ensurePanel(id));
  layout(); pushState();
}

// ---------- Bandeaux (questions dans la barre d'outils) ----------
function addNotice(n) {
  n.id = noticeSeq++;
  if (n.key) { for (const old of notices.filter(x => x.key === n.key)) { if (old.onDismiss) { try { old.onDismiss(); } catch {} } } notices = notices.filter(x => x.key !== n.key); }
  notices.push(n);
  pushState();
  if (n.timeout) setTimeout(() => removeNotice(n.id), n.timeout);
  return n.id;
}
function removeNotice(id) {
  const before = notices.length;
  notices = notices.filter(n => n.id !== id);
  if (notices.length !== before) pushState();
}

// ---------- Autorisations (caméra, micro, position, notifications…) ----------
const PERM_LABELS = {
  media: 'veut accéder à ta caméra et/ou ton micro', geolocation: 'veut connaître ta position', notifications: 'veut t\'envoyer des notifications',
  midi: 'veut accéder à tes appareils MIDI', midiSysex: 'veut accéder à tes appareils MIDI', 'clipboard-read': 'veut lire ton presse-papiers',
  'display-capture': 'veut partager ton écran', hid: 'veut accéder à tes périphériques', serial: 'veut accéder à tes ports série', usb: 'veut accéder à tes appareils USB',
  'idle-detection': 'veut savoir quand tu es inactif', 'window-management': 'veut gérer tes fenêtres'
};
// storage-access : demandé en silence par les captchas et connexions intégrées (Chrome l'accorde aussi sans question)
const ALWAYS_OK = ['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'keyboardLock', 'speaker-selection', 'storage-access', 'top-level-storage-access'];
function originOf(u) { try { return new URL(u).origin; } catch { return ''; } }
function permKey(origin, perm, details) {
  if (perm === 'media' && details && details.mediaTypes) return `${origin}|media:${[...details.mediaTypes].sort().join(',')}`;
  return `${origin}|${perm}`;
}
function setupPermissions(ses) {
  ses.setPermissionRequestHandler((wc, perm, cb, details) => {
    if (ALWAYS_OK.includes(perm)) return cb(true);
    const origin = originOf(details.requestingUrl || (wc && wc.getURL()));
    if (origin.startsWith('glaze:')) return cb(true);
    const host = (() => { try { return new URL(origin).hostname; } catch { return ''; } })();
    if (perm === 'notifications' && SOCIAL_HOSTS.includes(host)) return cb(true);
    const key = permKey(origin, perm, details);
    if (key in permissions) return cb(!!permissions[key]);
    if (!PERM_LABELS[perm]) return cb(false);
    let what = PERM_LABELS[perm];
    if (perm === 'media' && details.mediaTypes) {
      const v = details.mediaTypes.includes('video'), a = details.mediaTypes.includes('audio');
      what = 'veut accéder à ' + (v && a ? 'ta caméra et ton micro' : v ? 'ta caméra' : 'ton micro');
    }
    let answered = false;
    addNotice({
      key: 'perm:' + key, icon: 'lock', text: `${host.replace(/^www\./, '')} ${what}`,
      actions: [{ id: 'allow', label: 'Autoriser', primary: true }, { id: 'deny', label: 'Bloquer' }],
      onAction: (a) => { answered = true; permissions[key] = a === 'allow'; writeJSON('permissions.json', permissions); cb(a === 'allow'); },
      onDismiss: () => { if (!answered) cb(false); }
    });
  });
  ses.setPermissionCheckHandler((wc, perm, requestingOrigin) => {
    if (ALWAYS_OK.includes(perm)) return true;
    const origin = originOf(requestingOrigin);
    if (origin.startsWith('glaze:') || origin.startsWith('file:')) return true;
    const host = (() => { try { return new URL(origin).hostname; } catch { return ''; } })();
    if (perm === 'notifications' && SOCIAL_HOSTS.includes(host)) return true;
    if (perm === 'media') return Object.keys(permissions).some(k => k.startsWith(origin + '|media') && permissions[k]);
    return !!permissions[`${origin}|${perm}`];
  });
}

// ---------- Navigation ----------
function toUrl(input) {
  const v = (input || '').trim();
  if (!v) return HOME;
  if (/^(https?|file|glaze|about|chrome):/i.test(v)) return v;
  if (/^localhost(:\d+)?(\/|$)/i.test(v)) return 'http://' + v;
  if (!/\s/.test(v) && /^[^\s]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(v)) return 'https://' + v;
  return (SEARCH[settings.search] || SEARCH.google) + encodeURIComponent(v);
}
ctx.toUrl = toUrl;

function navigate(input) {
  let tab = activeTab();
  if (!tab) tab = createTab(HOME, true);
  const url = toUrl(input);
  wake(tab);
  tab.url = url;
  tab.view.webContents.loadURL(url).catch(() => {});
  tab.view.webContents.focus();
}

// ---------- Historique & favoris ----------
function addHistory(url, title) {
  if (!url || url.startsWith('glaze:') || url.startsWith('about:')) return;
  history.unshift({ url, title: title || url, time: Date.now() });
  if (history.length > 5000) history.length = 5000;
  writeJSON('history.json', history);
}
function updateHistoryTitle(url, title) {
  const h = history[0];
  if (h && h.url === url) { h.title = title; writeJSON('history.json', history); }
}
function isBookmarked(url) { return bookmarks.some(b => b.url === url); }
function markBookmarkDeleted(url) { const d = readJSON('bookmarks-deleted.json', {}); d[url] = Date.now(); const keys = Object.keys(d); if (keys.length > 2000) delete d[keys[0]]; writeJSON('bookmarks-deleted.json', d); }
function toggleBookmark(url, title, favicon) {
  if (!url || url.startsWith('glaze:')) return;
  const i = bookmarks.findIndex(b => b.url === url);
  if (i >= 0) { bookmarks.splice(i, 1); markBookmarkDeleted(url); }
  else bookmarks.push({ url, title: title || url, favicon: favicon || null, time: Date.now(), home: bookmarks.filter(b => b.home).length < 14 });
  writeJSON('bookmarks.json', bookmarks);
  pushState(); broadcastInternal();
}

// ---------- Mode jeu ----------
function applyPriority(on) {
  const pr = on ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL;
  for (const m of appMetrics()) { try { os.setPriority(m.pid, pr); } catch {} }
}
function setGameMode(on) {
  settings.gameMode = !!on;
  ctx.saveSettings();
  if (on) {
    for (const t of tabs) if (t.id !== activeId && !(t.view && t.view.webContents.isCurrentlyAudible())) sleepTab(t);
    for (const id of Object.keys(panelViews)) if (id !== openPanel && !PANELS[id].internal && id !== 'whatsapp' && !panelViews[id].webContents.isCurrentlyAudible()) destroyPanel(id);
  }
  if (on) dropSpare(); else prepareSpare();
  applyPriority(on);
  limits.apply();
  pushState(); broadcastInternal();
}
setInterval(() => { if (settings && settings.gameMode) applyPriority(true); }, 15000);

function memoryMB() {
  return Math.round(appMetrics().reduce((s, m) => s + (m.memory ? m.memory.workingSetSize : 0), 0) / 1024);
}

// ---------- Bloqueur ----------
function hostOfUrl(u) { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } }
function siteAllowed(u) {
  const h = hostOfUrl(u);
  if (!h) return false;
  return (settings.adblockAllow || []).some(d => h === d || h.endsWith('.' + d));
}
function topUrlOf(details) {
  if (details.resourceType === 'mainFrame') return details.url;
  try { const wc = details.webContentsId ? allWebContents.fromId(details.webContentsId) : null; return wc ? wc.getURL() : ''; } catch { return ''; }
}
function hookBlocker() {
  // le bloqueur installe ses propres écouteurs : on les enveloppe pour sauter les sites autorisés
  const ses = session.defaultSession;
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => (siteAllowed(topUrlOf(d)) ? cb({}) : blocker.onBeforeRequest(d, cb)));
  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (d, cb) => (siteAllowed(topUrlOf(d)) ? cb({}) : blocker.onHeadersReceived(d, cb)));
  const C = '@ghostery/adblocker/inject-cosmetic-filters', M = '@ghostery/adblocker/is-mutation-observer-enabled';
  ipcMain.removeHandler(C); ipcMain.removeHandler(M);
  ipcMain.handle(C, (e, url, msg) => (siteAllowed(e.sender.getURL()) ? undefined : blocker.onInjectCosmeticFilters(e, url, msg)));
  ipcMain.handle(M, (e) => (siteAllowed(e.sender.getURL()) ? false : blocker.onIsMutationObserverEnabled(e)));
}
async function setupBlocker() {
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron');
    const full = settings.hideCookies !== false;
    const opts = { path: path.join(DATA(), full ? 'adblock-engine-full.bin' : 'adblock-engine.bin'), read: fs.promises.readFile, write: fs.promises.writeFile };
    blocker = full ? await ElectronBlocker.fromPrebuiltFull(net.fetch.bind(net), opts) : await ElectronBlocker.fromPrebuiltAdsAndTracking(net.fetch.bind(net), opts);
    blocker.on('request-blocked', (req) => {
      blockedTotal++;
      stats.blocked();
      const t = tabs.find(x => x.wcId === req.tabId);
      if (t) t.blocked = (t.blocked || 0) + 1;
      schedulePush();
    });
    if (settings.adblock) { blocker.enableBlockingInSession(session.defaultSession); hookBlocker(); }
  } catch (e) { console.error('Bloqueur indisponible :', e); }
}
async function reloadBlocker() {
  if (blocker) { try { blocker.disableBlockingInSession(session.defaultSession); } catch {} blocker = null; }
  await setupBlocker();
}
function setAdblock(on) {
  settings.adblock = !!on;
  ctx.saveSettings();
  if (!blocker) return;
  try {
    if (on) { blocker.enableBlockingInSession(session.defaultSession); hookBlocker(); }
    else blocker.disableBlockingInSession(session.defaultSession);
  } catch {}
}
function toggleSiteAllowed(url) {
  const h = hostOfUrl(url).replace(/^www\./, '');
  if (!h) return;
  const list = settings.adblockAllow || [];
  const existing = list.find(d => h === d || h.endsWith('.' + d));
  settings.adblockAllow = existing ? list.filter(d => d !== existing) : [...list, h];
  ctx.saveSettings();
  pushState(); broadcastInternal();
}
function vpnMenu() {
  if (!win) return;
  const v = vpn.view();
  const label = v.state === 'connecting' ? `Connexion… ${v.pct} %` : v.state === 'on' ? `Activé : ${v.name}` : 'Activer le VPN';
  const t = [{ label: 'VPN gratuit (bêta)', enabled: false }];
  if (!v.torOk && !v.servers.length) {
    t.push({ label: 'VPN indisponible sur cette installation', enabled: false });
  } else {
    t.push({ type: 'checkbox', label, checked: !!v.on, click: () => vpn.setOn(!v.on) });
    if (v.err) t.push({ label: v.err, enabled: false });
    t.push({ type: 'separator' });
    if (v.torOk) for (const [c, n] of v.countries) t.push({ type: 'radio', label: n, checked: v.mode === 'tor' && v.country === c, click: () => vpn.country(c) });
    if (v.servers.length) {
      t.push({ type: 'separator' }, { label: 'Mes serveurs', enabled: false });
      for (const s of v.servers) t.push({ type: 'radio', label: s.name, checked: v.mode === 'custom' && s.id === v.active, click: () => vpn.select(s.id) });
    }
  }
  t.push({ type: 'separator' }, { label: 'Vérifier mon adresse IP et réglages…', click: () => openInternal('glaze://vpn/') });
  t.push({ label: 'Protège la navigation dans Glaze uniquement', enabled: false });
  Menu.buildFromTemplate(t).popup({ window: win });
}

function shieldMenu() {
  const t = activeTab();
  const url = t ? t.url : '';
  const h = hostOfUrl(url).replace(/^www\./, '');
  const web = /^https?:/.test(url);
  const allowed = web && siteAllowed(url);
  const items = [];
  if (!settings.adblock) items.push({ label: 'Bloqueur désactivé partout', enabled: false });
  else if (web) {
    items.push({ label: allowed ? `Bloqueur coupé sur ${h}` : `${t.blocked || 0} pubs et traqueurs bloqués ici`, enabled: false });
    items.push({ type: 'checkbox', label: `Bloquer les pubs sur ${h}`, checked: !allowed, click: () => { toggleSiteAllowed(url); if (t.view) t.view.webContents.reload(); } });
  }
  if (web) items.push({ label: `Analyser ${h} avec VirusTotal`, click: () => openVirusTotal(vtForUrl(url)) });
  items.push({ type: 'separator' });
  items.push({ type: 'checkbox', label: 'Bloqueur activé', checked: !!settings.adblock, click: () => { setAdblock(!settings.adblock); pushState(); broadcastInternal(); if (t && t.view) t.view.webContents.reload(); } });
  items.push({ label: 'Statistiques…', click: () => openInternal('glaze://stats/') });
  items.push({ label: 'Réglages du bloqueur…', click: () => openInternal('glaze://settings/') });
  Menu.buildFromTemplate(items).popup({ window: win });
}
function openInternal(url) {
  const existing = tabs.find(t => t.url === url);
  if (existing) activateTab(existing.id); else createTab(url, true);
}

// ---------- Raccourcis ----------
function handleShortcut(e, input) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  const k = (input.key || '').toLowerCase();
  const tab = activeTab();
  const wc = tab && tab.view && tab.view.webContents;
  let handled = true;
  if (ctrl && input.shift && k === 't') reopenClosed();
  else if (ctrl && k === 't') createTab(HOME, true);
  else if (ctrl && k === 'w') { if (tab) closeTab(tab.id); }
  else if (ctrl && (k === 'l' || k === 'e')) { win.webContents.focus(); win.webContents.send('focus-address'); }
  else if ((ctrl && k === 'r') || k === 'f5') { if (wc) wc.reload(); }
  else if (ctrl && k === 'tab') {
    const list = tabs.filter(t => t.cat === activeCat);
    const i = list.findIndex(t => t.id === activeId);
    const n = list[(i + (input.shift ? -1 : 1) + list.length) % list.length];
    if (n) activateTab(n.id);
  }
  else if (input.alt && k === 'arrowleft') { if (wc) wc.navigationHistory.goBack(); }
  else if (input.alt && k === 'arrowright') { if (wc) wc.navigationHistory.goForward(); }
  else if (ctrl && k === 'k') openPalette();
  else if (ctrl && input.shift && k === 'x') screenshot();
  else if (ctrl && input.shift && k === 'r') readerMode();
  else if (k === 'f9') readerMode();
  else if (ctrl && input.shift && k === 's') { const t = activeTab(); if (split) endSplit(); else { const other = tabs.filter(x => x.cat === activeCat && x.id !== activeId).sort((a, b) => b.lastActive - a.lastActive)[0]; if (other && t) startSplit(other.id); } }
  else if (ctrl && k === 'f') { win.webContents.focus(); win.webContents.send('find-open'); }
  else if (ctrl && k === 'p') { if (wc) wc.print(); }
  else if (k === 'escape' && htmlFull && wc) { wc.executeJavaScript('document.fullscreenElement && document.exitFullscreen()', true).catch(() => {}); handled = false; }
  else if (ctrl && k === 'h') createTab('glaze://history/', true);
  else if (ctrl && k === 'j') createTab('glaze://downloads/', true);
  else if (ctrl && k === 'd') { if (tab) toggleBookmark(tab.url, tab.title, tab.favicon); }
  else if (ctrl && input.shift && k === 'g') setGameMode(!settings.gameMode);
  else if (ctrl && input.shift && k === 'q') panic();
  else if (ctrl && input.shift && k === 'p') { if (tab) togglePip(tab); }
  else if (k === 'f11') win.setFullScreen(!win.isFullScreen());
  else if (k === 'f12' && wc) wc.toggleDevTools();
  else if (ctrl && (k === '+' || k === '=')) { if (wc) wc.setZoomLevel(wc.getZoomLevel() + 0.5); }
  else if (ctrl && k === '-') { if (wc) wc.setZoomLevel(wc.getZoomLevel() - 0.5); }
  else if (ctrl && k === '0') { if (wc) wc.setZoomLevel(0); }
  else handled = false;
  if (handled) e.preventDefault();
}
const closedStack = [];
const _closeTab = closeTab;
closeTab = function (id) { // eslint-disable-line no-func-assign
  const t = tabs.find(x => x.id === id);
  if (t && t.url && t.url !== HOME) { closedStack.push(t.url); if (closedStack.length > 20) closedStack.shift(); }
  _closeTab(id);
};
function reopenClosed() { const u = closedStack.pop(); if (u) createTab(u, true); }

function contextMenu(view, p) {
  const wc = view && view.webContents;
  if (!wc) return;
  const items = [];
  if (p.linkURL) {
    items.push({ label: 'Ouvrir le lien dans un nouvel onglet', click: () => createTab(p.linkURL, false) });
    items.push({ label: 'Copier l\'adresse du lien', click: () => clipboard.writeText(p.linkURL) });
    items.push({ label: 'Télécharger le lien', click: () => wc.downloadURL(p.linkURL) });
    if (/^https?:/i.test(p.linkURL)) items.push({ label: 'Ouvrir le lien en overlay (par-dessus les jeux)', click: () => overlay.open(p.linkURL) });
    if (/^https?:/i.test(p.linkURL)) items.push({ label: 'Analyser le lien avec VirusTotal', click: () => openVirusTotal(vtForUrl(p.linkURL)) });
    items.push({ type: 'separator' });
  }
  if (p.mediaType === 'image' && p.srcURL) {
    items.push({ label: 'Ouvrir l\'image dans un nouvel onglet', click: () => createTab(p.srcURL, false) });
    items.push({ label: 'Enregistrer l\'image', click: () => wc.downloadURL(p.srcURL) });
    items.push({ label: 'Copier l\'image', click: () => wc.copyImageAt(p.x, p.y) });
    items.push({ type: 'separator' });
  }
  if (p.mediaType === 'video') {
    items.push({ label: 'Lecteur flottant', click: () => { const t = tabs.find(x => x.view === view); if (t) togglePip(t); } });
    items.push({ type: 'separator' });
  }
  if (p.selectionText) {
    items.push({ label: 'Copier', role: 'copy' });
    items.push({ label: `Rechercher « ${p.selectionText.slice(0, 24)}${p.selectionText.length > 24 ? '…' : ''} »`, click: () => createTab(toUrl(p.selectionText), true) });
    items.push({ type: 'separator' });
  }
  if (p.isEditable) items.push({ label: 'Couper', role: 'cut' }, { label: 'Copier', role: 'copy' }, { label: 'Coller', role: 'paste' }, { type: 'separator' });
  if (Date.now() - lastGestureAt < 600) return; // geste de souris : pas de menu
  if (/^https?:/.test(wc.getURL())) {
    items.push({ label: 'Mode lecture', click: () => readerMode() });
    items.push({ label: 'Traduire en français', click: () => translatePage() });
    items.push({ label: 'Capture d\'écran', click: () => screenshot() });
    items.push({ type: 'separator' });
  }
  items.push({ label: 'Précédent', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() });
  items.push({ label: 'Suivant', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() });
  items.push({ label: 'Recharger', click: () => wc.reload() });
  items.push({ type: 'separator' });
  items.push({ label: 'Inspecter', click: () => wc.inspectElement(p.x, p.y) });
  Menu.buildFromTemplate(items).popup({ window: win });
}

// ---------- Communication avec l'interface ----------
let pushTimer = null;
function schedulePush() { if (!pushTimer) pushTimer = setTimeout(() => { pushTimer = null; pushState(); }, 120); }
let lastStateStr = '';
function pushState() {
  if (!win || win.isDestroyed()) return;
  if (settings && settings.restoreSession) saveSession();
  if (hiddenInTray) return; // fenêtre cachée : inutile de redessiner l'interface
  const t = activeTab();
  const wc = t && t.view && t.view.webContents;
  const payload = {
    tabs: tabs.map(x => ({ id: x.id, title: x.title || x.url, url: x.url, favicon: x.favicon, loading: x.loading, sleeping: x.sleeping, audible: !!x.audible, home: x.url === HOME, cat: x.cat, split: inSplit(x.id), pinned: !!x.pinned, muted: !!x.muted })),
    split: !!(split && inSplit(activeId)),
    categories: categories.map(c => ({ ...c, count: tabs.filter(t => t.cat === c.id && t.url !== HOME).length, audible: tabs.some(t => t.cat === c.id && t.audible) })),
    activeCat,
    activeId,
    url: t ? (t.url === HOME ? '' : (t.url.startsWith('glaze://error') ? (new URL(t.url).searchParams.get('url') || t.url) : t.url)) : '',
    canBack: !!(wc && wc.navigationHistory.canGoBack()),
    canForward: !!(wc && wc.navigationHistory.canGoForward()),
    loading: !!(t && t.loading),
    loadMs: t ? t.loadMs : 0,
    blockedTab: t ? (t.blocked || 0) : 0,
    siteAllowed: !!(t && /^https?:/.test(t.url) && siteAllowed(t.url)),
    fullscreen: htmlFull,
    blockedTotal,
    brainrot: !!brView, panicBtn: settings.panicButton !== false,
    vpn: vpn.status(),
    bookmarked: t ? isBookmarked(t.url) : false,
    secure: !!(t && (/^https:/.test(t.url) || (/^glaze:/.test(t.url) && !t.url.startsWith('glaze://error')))),
    video: !!(t && t.video),
    maximized,
    settings,
    downloads: downloads.summary(),
    notice: notices.length ? { id: notices[0].id, icon: notices[0].icon, text: notices[0].text, progress: notices[0].progress, actions: notices[0].actions || [] } : null,
    noticeCount: notices.length,
    limiting: limits.status(),
    update: updater.status(),
    sidebar: {
      left: sideLeft() / uiZ(), open: openPanel,
      title: openPanel ? PANELS[openPanel].title : '',
      width: openPanel ? PANELS[openPanel].width / uiZ() : 0,
      internal: !!(openPanel && PANELS[openPanel].internal),
      loaded: Object.keys(panelViews), badges, items: sideItems().filter(x => !x.hidden),
      pageLeft: pageLeft() / uiZ()
    }
  };
  const str = JSON.stringify(payload);
  if (str === lastStateStr) return; // rien n'a changé : pas d'envoi
  lastStateStr = str;
  win.webContents.send('state', payload);
}
ctx.pushNow = pushState;
ctx.closeEmptyTab = (wc) => {
  if (!wc || wc.isDestroyed()) return;
  const t = tabs.find(x => x.view && x.view.webContents === wc);
  if (!t) return;
  let len = 0; try { len = wc.navigationHistory.length(); } catch {}
  if (!wc.getURL() || len === 0) closeTab(t.id);
};
function internalViews() {
  const list = tabs.filter(t => t.view && (t.url || '').startsWith('glaze:')).map(t => t.view.webContents);
  for (const [id, v] of Object.entries(panelViews)) if (PANELS[id].internal) list.push(v.webContents);
  if (spareTab && spareTab.view && !spareTab.view.webContents.isDestroyed()) list.push(spareTab.view.webContents); // l'onglet de réserve suit aussi le thème
  return list.filter(wc => !wc.isDestroyed());
}
function broadcastInternal() { for (const wc of internalViews()) { try { wc.send('internal-update'); } catch {} } }
function isInternal(e) { try { return new URL(e.senderFrame.url).protocol === 'glaze:'; } catch { return false; } }

function registerIpc() {
  ipcMain.on('ui:new-tab', () => createTab(HOME, true));
  ipcMain.on('ui:activate', (e, id) => activateTab(id));
  ipcMain.on('ui:close', (e, id) => closeTab(id));
  ipcMain.on('ui:navigate', (e, input) => navigate(input));
  ipcMain.on('ui:back', () => { const t = activeTab(); if (t && t.view) t.view.webContents.navigationHistory.goBack(); });
  ipcMain.on('ui:forward', () => { const t = activeTab(); if (t && t.view) t.view.webContents.navigationHistory.goForward(); });
  ipcMain.on('ui:reload', () => { const t = activeTab(); if (t && t.view) { t.loading ? t.view.webContents.stop() : t.view.webContents.reload(); } });
  ipcMain.on('ui:home', () => navigate(HOME));
  ipcMain.on('ui:bookmark', () => { const t = activeTab(); if (t) toggleBookmark(t.url, t.title, t.favicon); });
  ipcMain.on('ui:open', (e, url) => {
    const existing = tabs.find(t => t.url === url && url.startsWith('glaze:'));
    if (existing) activateTab(existing.id); else createTab(url, true);
  });
  ipcMain.on('ui:game', () => setGameMode(!settings.gameMode));
  ipcMain.on('ui:pip', () => togglePip(activeTab()));
  ipcMain.on('ui:shield', () => shieldMenu());
  ipcMain.on('ui:find', (e, text, opts) => {
    const t = activeTab(); const wc = t && t.view && t.view.webContents;
    if (!wc) return;
    if (!text) { wc.stopFindInPage('clearSelection'); win.webContents.send('find-result', { active: 0, total: 0 }); return; }
    wc.findInPage(String(text).slice(0, 200), { forward: !(opts && opts.back), findNext: !!(opts && opts.next) });
  });
  ipcMain.on('ui:find-stop', () => { const t = activeTab(); if (t && t.view) t.view.webContents.stopFindInPage('keepSelection'); });
  ipcMain.on('ui:omni-focus', () => { try { session.defaultSession.preconnect({ url: (SEARCH[settings.search] || SEARCH.google).split('/search')[0].split('/?')[0], numSockets: 2 }); } catch {} });
  ipcMain.on('ui:reorder', (e, ids) => {
    // ids = ordre des onglets visibles (catégorie active)
    const map = new Map(tabs.map(t => [t.id, t]));
    const vis = ids.map(id => map.get(id)).filter(t => t && t.cat === activeCat);
    if (vis.length !== tabs.filter(t => t.cat === activeCat).length) return;
    let k = 0;
    tabs = tabs.map(t => (t.cat === activeCat ? vis[k++] : t));
    pushState();
  });
  ipcMain.on('ui:cat-select', (e, id) => selectCat(id));
  ipcMain.handle('ui:cat-add', () => addCategory());
  ipcMain.on('ui:cat-rename', (e, id, name) => renameCategory(id, name));
  ipcMain.on('ui:cat-delete', (e, id) => deleteCategory(id));
  ipcMain.on('ui:tab-move', (e, tabId, catId) => moveTab(tabId, catId));
  ipcMain.on('ui:tab-menu', (e, tabId) => tabMenu(tabId));
  ipcMain.on('ui:notice', (e, id, action) => {
    const n = notices.find(x => x.id === id);
    if (!n) return;
    removeNotice(id);
    if (action === 'dismiss') { if (n.onDismiss) n.onDismiss(); }
    else if (n.onAction) n.onAction(action);
    if (n.onDismiss && action !== 'dismiss') { /* déjà traité */ }
  });
  ipcMain.on('ui:panel', (e, id) => togglePanel(id));
  ipcMain.on('ui:side-menu', (e, id) => sideMenu(typeof id === 'string' ? id : null));
  ipcMain.on('ui:panel-close', () => { hidePanel(); layout(); pushState(); });
  ipcMain.on('ui:panel-reload', () => { const v = openPanel && panelViews[openPanel]; if (v) v.webContents.reload(); });
  ipcMain.on('ui:panel-home', () => { const v = openPanel && panelViews[openPanel]; if (v) v.webContents.loadURL(PANELS[openPanel].url).catch(() => {}); });
  ipcMain.on('ui:panel-popout', () => {
    const v = openPanel && panelViews[openPanel];
    if (!v || PANELS[openPanel].internal) return;
    const url = v.webContents.getURL().replace('://m.youtube.com', '://www.youtube.com');
    hidePanel(); createTab(url, true);
  });
  ipcMain.on('ov:close', (e) => {
    if (palView && e.sender === palView.webContents) closePalette();
    else if (peek.backdrop && e.sender === peek.backdrop.webContents) closePeek(false);
  });
  ipcMain.on('ov:peek-open', (e) => { if (peek.backdrop && e.sender === peek.backdrop.webContents) closePeek(true); });
  ipcMain.on('ov:pick', (e, item) => {
    if (!palView || e.sender !== palView.webContents || !item) return;
    closePalette();
    if (item.type === 'tab') activateTab(item.id);
    else if (item.type === 'cat') selectCat(item.id);
    else if (item.type === 'action' && PAL_ACTIONS[item.id]) PAL_ACTIONS[item.id]();
    else if (item.type === 'url') { const t = activeTab(); if (t && t.url === HOME) navigate(item.url); else createTab(toUrl(item.url), true); }
    else if (item.type === 'search') { const t = activeTab(); if (t && t.url === HOME) navigate(item.q); else createTab(toUrl(item.q), true); }
  });
  const preconnected = new Map();
  ipcMain.on('hover-link', (e, origin) => {
    if (typeof origin !== 'string' || !/^https?:\/\/[^/]+$/.test(origin)) return;
    const last = preconnected.get(origin) || 0;
    if (Date.now() - last < 30000) return;
    preconnected.set(origin, Date.now());
    if (preconnected.size > 300) preconnected.clear();
    try { session.defaultSession.preconnect({ url: origin, numSockets: 1 }); } catch {}
  });
  ipcMain.on('peek', (e, url) => { if (typeof url === 'string') openPeek(url); });
  ipcMain.on('gesture', (e, g) => {
    if (!settings.mouseGestures) return;
    lastGestureAt = Date.now();
    const t = tabs.find(x => x.view && x.view.webContents === e.sender) || activeTab();
    const wc = t && t.view && t.view.webContents;
    if (!wc) return;
    if (g === 'L' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (g === 'R' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    else if (g === 'U') wc.reload();
    else if (g === 'D') createTab(HOME, true);
    else if (g === 'DR') closeTab(t.id);
    else return;
    if (win) win.webContents.send('gesture-done', g);
  });
  ipcMain.handle('gesture-enabled', () => !!(settings && settings.mouseGestures));
  ipcMain.on('ui:mute', (e, id) => toggleMute(id));
  ipcMain.on('ui:palette', () => openPalette());
  ipcMain.on('dlg:result', (e, res) => { if (dlgView && e.sender === dlgView.webContents) closeDialog(res); });
  ipcMain.on('win:min', () => win && win.minimize());
  ipcMain.on('win:max', () => { if (!win) return; win.isMaximized() ? win.unmaximize() : win.maximize(); });
  ipcMain.on('win:close', () => win && win.close());
  ipcMain.on('mini:close', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) w.close(); });

  // Pages internes (glaze://)
  ipcMain.handle('in:get', (e) => {
    if (!isInternal(e)) return null;
    return {
      settings, bookmarks, history: history.slice(0, 800), blockedTotal,
      sleeping: tabs.filter(t => t.sleeping).length, tabCount: tabs.length, memoryMB: memoryMB(),
      version: app.getVersion(), isDefault: process.platform === 'win32' ? app.isDefaultProtocolClient('https') : false,
      installed: updater.installed(), update: updater.status()
    };
  });
  ipcMain.handle('in:set', (e, patch) => {
    if (!isInternal(e) || !patch || typeof patch !== 'object') return;
    const allowed = ['theme', 'anim', 'sleepMinutes', 'search', 'sidebar', 'keepPanels', 'accent', 'wallpaperBlur', 'wallpaperDim',
      'sounds', 'soundVolume', 'autoPip', 'passwordSave', 'ramLimitOn', 'ramLimitMB', 'cpuLimitOn', 'cpuLimitPct', 'netLimitOn', 'netLimitMbps', 'githubUser', 'autoUpdate', 'restoreSession', 'hideCookies', 'mouseGestures', 'background', 'startWithWindows', 'promoCodes', 'style', 'uiSize', 'panicButton'];
    for (const k of allowed) if (k in patch) settings[k] = patch[k];
    settings.changedAt = Date.now(); // pour la synchronisation
    if (!['classique', 'verre'].includes(settings.style)) settings.style = 'classique';
    if (!UI_ZOOMS[settings.uiSize]) settings.uiSize = 'normal';
    if ('uiSize' in patch && win) { try { win.webContents.setZoomFactor(uiZ()); } catch {} layout(); lastStateStr = ''; }
    if (typeof settings.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(settings.accent)) settings.accent = DEFAULT_SETTINGS.accent;
    settings.githubUser = String(settings.githubUser || '').trim().replace(/[^A-Za-z0-9-]/g, '').slice(0, 39);
    if ('adblock' in patch) setAdblock(patch.adblock);
    if ('hideCookies' in patch && blocker) reloadBlocker();
    if ('startWithWindows' in patch) applyLoginItem();
    if ('background' in patch && settings.background) setupTray();
    if ('background' in patch && !settings.background && tray) { try { tray.destroy(); } catch {} tray = null; }
    if ('gameMode' in patch) setGameMode(patch.gameMode);
    if (!settings.sidebar && openPanel) hidePanel();
    nativeTheme.themeSource = settings.theme;
    ctx.saveSettings();
    for (const t of tabs) if (t.view && (t.url || '').startsWith('glaze:')) t.view.setBackgroundColor(viewBg());
    for (const v of Object.values(panelViews)) v.setBackgroundColor(viewBg());
    limits.apply();
    layout(); pushState(); broadcastInternal();
  });
  ipcMain.handle('in:navigate', (e, input, newTab) => { if (!isInternal(e)) return; newTab ? createTab(toUrl(input), true) : navigate(input); });
  ipcMain.handle('in:preconnect', (e, url) => { if (!isInternal(e)) return; try { session.defaultSession.preconnect({ url, numSockets: 2 }); } catch {} });
  ipcMain.handle('in:remove-bookmark', (e, url) => {
    if (!isInternal(e)) return;
    bookmarks = bookmarks.filter(b => b.url !== url);
    markBookmarkDeleted(url);
    writeJSON('bookmarks.json', bookmarks); pushState(); broadcastInternal();
  });
  ipcMain.handle('in:add-bookmark', (e, url, title) => {
    if (!isInternal(e)) return;
    const u = toUrl(url);
    if (!isBookmarked(u)) { bookmarks.push({ url: u, title: title || u.replace(/^https?:\/\/(www\.)?/, '').split('/')[0], time: Date.now(), home: true }); writeJSON('bookmarks.json', bookmarks); }
    pushState(); broadcastInternal();
  });
  ipcMain.handle('in:pin-bookmark', (e, url, home) => {
    if (!isInternal(e)) return;
    const b = bookmarks.find(x => x.url === url);
    if (b) { b.home = !!home; writeJSON('bookmarks.json', bookmarks); broadcastInternal(); }
  });
  ipcMain.handle('in:remove-history', (e, time) => { if (!isInternal(e)) return; history = history.filter(h => h.time !== time); writeJSON('history.json', history); });
  ipcMain.handle('in:clear-history', (e) => {
    if (!isInternal(e)) return;
    history = []; writeJSON('history.json', history);
    session.defaultSession.clearCache().catch(() => {});
  });
  ipcMain.handle('in:confirm', async (e, o) => {
    if (!isInternal(e) || !o) return false;
    const r = await showDialog({
      icon: o.icon || 'warn', title: String(o.title || ''), message: String(o.message || ''),
      buttons: [{ id: 'cancel', label: 'Annuler' }, { id: 'ok', label: String(o.ok || 'Confirmer'), kind: o.danger ? 'danger' : 'primary' }],
      cancelId: 'cancel', defaultId: 'ok'
    });
    return !!(r && r.button === 'ok');
  });
  ipcMain.handle('in:allow-remove', (e, d) => { if (!isInternal(e)) return; settings.adblockAllow = (settings.adblockAllow || []).filter(x => x !== d); ctx.saveSettings(); broadcastInternal(); pushState(); });
  ipcMain.handle('in:allow-add', (e, d) => {
    if (!isInternal(e)) return;
    const h = hostOfUrl(/^https?:/.test(d) ? d : 'https://' + d).replace(/^www\./, '');
    if (h && !(settings.adblockAllow || []).includes(h)) { settings.adblockAllow = [...(settings.adblockAllow || []), h]; ctx.saveSettings(); broadcastInternal(); pushState(); }
  });
  ipcMain.handle('in:notes-get', (e) => (isInternal(e) ? readJSON('notes.json', { text: '' }) : null));
  ipcMain.handle('in:notes-set', (e, text) => { if (isInternal(e) && typeof text === 'string') writeJSON('notes.json', { text: text.slice(0, 500000), at: Date.now() }); });
  ipcMain.handle('in:welcome-done', (e) => { if (isInternal(e)) closeWelcome(); });
  ipcMain.handle('in:welcome-show', (e) => { if (isInternal(e)) openWelcome(); });
  ipcMain.handle('in:reader', (e, id) => (isInternal(e) ? readerCache.get(id) || null : null));
  ipcMain.handle('in:default-browser', (e) => { if (isInternal(e)) openDefaultSettings(); });
  ipcMain.handle('in:pick-wallpaper', async (e) => {
    if (!isInternal(e)) return;
    const r = await dialog.showOpenDialog(win, { title: 'Choisir un fond d\'écran', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }] });
    if (r.canceled || !r.filePaths[0]) return;
    const src = r.filePaths[0];
    if (fs.statSync(src).size > 25 * 1024 * 1024) { showDialog({ icon: 'info', title: 'Image trop lourde', message: 'Choisis une image de 25 Mo maximum.', buttons: [{ id: 'ok', label: 'OK', kind: 'primary' }], cancelId: 'ok' }); return; }
    const ext = path.extname(src).toLowerCase();
    if (settings.wallpaper) { try { fs.unlinkSync(path.join(DATA(), settings.wallpaper)); } catch {} }
    const name = `wallpaper-${Date.now()}${ext}`;
    fs.copyFileSync(src, path.join(DATA(), name));
    settings.wallpaper = name; ctx.saveSettings(); broadcastInternal(); pushState();
  });
  ipcMain.handle('in:clear-wallpaper', (e) => {
    if (!isInternal(e)) return;
    if (settings.wallpaper) { try { fs.unlinkSync(path.join(DATA(), settings.wallpaper)); } catch {} }
    settings.wallpaper = null; ctx.saveSettings(); broadcastInternal();
  });

  // Onglets gourmands
  ipcMain.handle('in:usage', (e) => {
    if (!isInternal(e)) return null;
    const metrics = appMetrics();
    const byPid = new Map(metrics.map(m => [m.pid, m]));
    const users = new Map();
    const items = [];
    for (const t of tabs) {
      const pid = t.view ? t.view.webContents.getOSProcessId() : 0;
      items.push({ kind: 'tab', id: t.id, title: t.title || t.url, url: t.url, favicon: t.favicon, sleeping: t.sleeping, active: t.id === activeId, audible: !!(t.view && t.view.webContents.isCurrentlyAudible()), pid });
      if (pid) users.set(pid, (users.get(pid) || 0) + 1);
    }
    for (const [id, v] of Object.entries(panelViews)) {
      if (PANELS[id].internal) continue;
      const pid = v.webContents.getOSProcessId();
      items.push({ kind: 'panel', id, title: PANELS[id].title + ' (barre latérale)', url: PANELS[id].url, pid, open: openPanel === id });
      if (pid) users.set(pid, (users.get(pid) || 0) + 1);
    }
    let pageMem = 0;
    for (const it of items) {
      const m = it.pid && byPid.get(it.pid);
      const share = it.pid ? users.get(it.pid) : 1;
      it.mem = m ? Math.round(m.memory.workingSetSize / 1024 / share) : 0;
      it.cpu = m ? Math.round((m.cpu.percentCPUUsage / share) * 10) / 10 : 0;
      pageMem += it.mem;
      delete it.pid;
    }
    const total = memoryMB();
    items.sort((a, b) => b.mem - a.mem);
    return { items, total, engine: Math.max(0, total - pageMem) };
  });
  ipcMain.handle('in:tab-close', (e, id) => { if (isInternal(e)) closeTab(id); });
  ipcMain.handle('in:tab-sleep', (e, id) => { if (!isInternal(e)) return; const t = tabs.find(x => x.id === id); if (t && t.id !== activeId) { sleepTab(t); pushState(); } });
  ipcMain.handle('in:tab-activate', (e, id) => { if (isInternal(e)) activateTab(id); });
  ipcMain.handle('in:panel-close', (e, id) => { if (!isInternal(e) || !PANELS[id]) return; destroyPanel(id); layout(); pushState(); });
  ipcMain.handle('in:sleep-all', (e) => {
    if (!isInternal(e)) return;
    for (const t of tabs) if (t.id !== activeId && !(t.view && t.view.webContents.isCurrentlyAudible())) sleepTab(t);
    pushState();
  });

  downloads.registerIpc(ipcMain);
  passwords.registerIpc(ipcMain);
  limits.registerIpc(ipcMain);
  vpn.registerIpc(ipcMain);
  ipcMain.on('ui:detach', (e, id) => {
    if (!win) return;
    const p = screen.getCursorScreenPoint(), b = win.getBounds();
    const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
    if (!inside) detachTab(id, p);
  });
  ipcMain.on('det:cmd', (e, c) => {
    const dw = BrowserWindow.fromWebContents(e.sender); if (!dw) return;
    const entry = detached.get(dw.id); if (!entry || !entry.tab.view) return;
    const wc = entry.tab.view.webContents;
    if (c === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (c === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    else if (c === 'reload') wc.reload();
    else if (c === 'attach') attachTab(entry);
    else if (c === 'min') dw.minimize();
    else if (c === 'max') dw.isMaximized() ? dw.unmaximize() : dw.maximize();
    else if (c === 'close') dw.close();
  });
  ipcMain.on('ui:dl-pop', (e, right) => openDlPop(right));
  ipcMain.on('ui:brainrot', () => brainrotMenu());
  ipcMain.on('ui:panic', (e) => { if (e.sender === win.webContents) panic(); });
  ipcMain.on('dlp:close', (e) => { if (dlpView && e.sender === dlpView.webContents) closeDlPop(); });
  ipcMain.on('dlp:act', (e, name, id) => {
    if (!dlpView || e.sender !== dlpView.webContents) return;
    if (name === 'more') { closeDlPop(); openInternal('glaze://downloads/'); return; }
    if (name === 'open' || name === 'folder') closeDlPop();
    if (downloads.act[name]) downloads.act[name](id);
    setTimeout(sendDlp, 150);
  });
  overlay.registerIpc();
  sync.registerIpc(ipcMain);
  promo.registerIpc();
  ipcMain.on('ui:vpn', () => vpnMenu());
  updater.registerIpc(ipcMain);
  importer.registerIpc(ipcMain);
  stats.registerIpc(ipcMain);
}

// Raccourci du menu Démarrer avec l'identifiant de l'appli (nécessaire aux notifications Windows)
function ensureStartMenuShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Glaze.lnk');
    shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'update' : 'create', {
      target: process.execPath, appUserModelId: 'fr.glaze.browser', description: 'Glaze', icon: process.execPath, iconIndex: 0
    });
  } catch {}
}

function urlsFromArgv(argv) {
  const out = [];
  for (const a of argv.slice(1)) {
    if (/^https?:\/\//i.test(a)) out.push(a);
    else if (/\.(html?|pdf|svg|png|jpe?g|gif|webp|txt)$/i.test(a) && fs.existsSync(a)) out.push(pathToFileURL(a).toString());
  }
  return out;
}

// ---------- Démarrage ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); }
else {
  app.on('second-instance', (e, argv) => {
    if (!win) return;
    showWin();
    for (const u of urlsFromArgv(argv)) createTab(u, true);
  });

  app.whenReady().then(async () => {
    app.userAgentFallback = app.userAgentFallback.replace(/ Electron\/[\d.]+/i, '').replace(/ (aerogel|glaze)\/[\d.]+/i, '');
    settings = Object.assign({}, DEFAULT_SETTINGS, readJSON('settings.json', {}));
    settings.gameMode = false;
    syncCustomPanels();
    bookmarks = readJSON('bookmarks.json', null) || [
      ['https://www.youtube.com/', 'YouTube'], ['https://mail.google.com/', 'Gmail'], ['https://www.twitch.tv/', 'Twitch'],
      ['https://www.netflix.com/', 'Netflix'], ['https://fr.wikipedia.org/', 'Wikipédia'], ['https://www.amazon.fr/', 'Amazon'],
      ['https://www.reddit.com/', 'Reddit'], ['https://www.lemonde.fr/', 'Le Monde']
    ].map(([url, title]) => ({ url, title, home: true }));
    for (const b of bookmarks) if (b.home === undefined) b.home = true;
    history = readJSON('history.json', []);
    permissions = readJSON('permissions.json', {});
    const cs = readJSON('categories.json', null);
    categories = (cs && Array.isArray(cs.categories) && cs.categories.length) ? cs.categories : [
      { id: 'general', name: 'Général', color: '#6f9bff' },
      { id: 'divertissement', name: 'Divertissement', color: '#ff6fb1' },
      { id: 'jeux', name: 'Jeux', color: '#39d98a' }
    ];
    activeCat = (cs && categories.some(c => c.id === cs.activeCat)) ? cs.activeCat : categories[0].id;
    nativeTheme.themeSource = settings.theme;
    Menu.setApplicationMenu(null);
    startupUrls = urlsFromArgv(process.argv);

    const internalDir = path.join(__dirname, 'internal');
    protocol.handle('glaze', (req) => {
      const u = new URL(req.url);
      if (u.hostname === 'wallpaper') {
        if (!settings.wallpaper) return new Response('', { status: 404 });
        return net.fetch(pathToFileURL(path.join(DATA(), settings.wallpaper)).toString());
      }
      const file = u.pathname === '/' || u.pathname === '' ? `${u.hostname}.html` : u.pathname.replace(/^\/+/, '');
      const full = path.normalize(path.join(internalDir, file));
      if (!full.startsWith(internalDir) || !fs.existsSync(full)) return new Response('Page introuvable', { status: 404 });
      return net.fetch(pathToFileURL(full).toString());
    });

    vpn.start(); // avant tout chargement de page : le VPN doit être actif dès le début
    setupPermissions(session.defaultSession);
    setupGoogleSignIn(session.defaultSession);
    try { session.defaultSession.setSpellCheckerLanguages(['fr', 'en-US']); } catch {}
    downloads.setup(session.defaultSession);
    registerIpc();
    createWindow();
    setupBlocker();
    setTimeout(() => { limits.start(); stats.start(); passwords.start(); sync.start(); }, 4000);
    if (settings.background) setupTray();
    applyLoginItem();
    updater.start();
    setTimeout(() => ensureStartMenuShortcut(), 8000);
  });

  app.on('window-all-closed', () => { if (!settings.background || quitting) app.quit(); });
  app.on('before-quit', () => { quitting = true; stats.flush(); for (const k of Object.keys(saveTimers)) clearTimeout(saveTimers[k]); if (settings.restoreSession) saveSession(true); else writeJSON('session.json', null, true); saveCategories(); writeJSON('categories.json', { categories, activeCat }, true); writeJSON('settings.json', settings, true); writeJSON('history.json', history, true); writeJSON('bookmarks.json', bookmarks, true); });
  app.on('will-quit', () => updater.onQuit());
  app.on('web-contents-created', (e, wc) => { wc.on('will-attach-webview', (ev) => ev.preventDefault()); });
}
