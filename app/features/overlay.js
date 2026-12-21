'use strict';
// Overlay en jeu : une petite fenêtre Glaze toujours au-dessus des jeux (mode fenêtré ou plein écran sans bordure).
// Alt+Maj+O : afficher / cacher. Alt+Maj+T : laisser passer les clics vers le jeu.
const { BrowserWindow, WebContentsView, globalShortcut, screen, ipcMain } = require('electron');
const path = require('path');

module.exports = (ctx) => {
  let ow = null, view = null, through = false;
  const BAR = 34;
  const KEY_SHOW = 'Alt+Shift+O', KEY_THROUGH = 'Alt+Shift+T';

  function sendBar() {
    if (!ow || ow.isDestroyed()) return;
    const s = ctx.settings;
    ow.webContents.send('ovl:state', { opacity: s.overlayOpacity || 0.92, through, title: view ? view.webContents.getTitle() : '', keyShow: 'Alt+Maj+O', keyThrough: 'Alt+Maj+T' });
  }
  function fit() {
    if (!ow || !view) return;
    const [w, h] = ow.getContentSize();
    view.setBounds({ x: 0, y: BAR, width: w, height: Math.max(0, h - BAR) });
  }
  function saveBounds() {
    if (!ow || ow.isDestroyed()) return;
    ctx.settings.overlayBounds = ow.getBounds(); ctx.saveSettings();
  }
  function setThrough(on) {
    through = !!on;
    if (!ow || ow.isDestroyed()) return;
    // les clics traversent la fenêtre, sauf ceux sur la barre (forward:true garde le survol)
    ow.setIgnoreMouseEvents(through, { forward: true });
    ow.setFocusable(!through);
    sendBar();
    ctx.addNotice({ key: 'ovl', icon: 'info', timeout: 3500, text: through ? 'Overlay : les clics passent au jeu (Alt+Maj+T pour reprendre la main)' : 'Overlay : tu peux de nouveau cliquer dedans' });
  }

  function open(url) {
    if (!url || !/^https?:/i.test(url)) return;
    if (!ow || ow.isDestroyed()) create();
    view.webContents.loadURL(url).catch(() => {});
    ow.showInactive(); ow.moveTop();
    registerKeys();
  }
  function create() {
    const wa = screen.getPrimaryDisplay().workArea;
    const b = ctx.settings.overlayBounds || { width: 460, height: 340, x: wa.x + wa.width - 480, y: wa.y + 20 };
    ow = new BrowserWindow({
      ...b, minWidth: 240, minHeight: 160, frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: true,
      backgroundColor: '#0b1026', title: 'Glaze – overlay', show: false, fullscreenable: false, hasShadow: true,
      icon: path.join(__dirname, '..', 'assets', 'icon.png'),
      webPreferences: { preload: path.join(__dirname, '..', 'preload-ovl.js'), contextIsolation: true, sandbox: true }
    });
    ow.setAlwaysOnTop(true, 'screen-saver'); // au-dessus des jeux en plein écran sans bordure
    ow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    ow.setOpacity(ctx.settings.overlayOpacity || 0.92);
    ow.loadFile(path.join(__dirname, '..', 'ui', 'ovl.html'));
    view = new WebContentsView({ webPreferences: ctx.tabWebPrefs() });
    ow.contentView.addChildView(view);
    ctx.wireOverlayView(view.webContents);
    view.webContents.on('page-title-updated', sendBar);
    view.webContents.setWindowOpenHandler(({ url }) => { ctx.createTab(url, true); return { action: 'deny' }; });
    fit();
    ow.on('resize', fit);
    ow.on('moved', saveBounds); ow.on('resized', saveBounds);
    ow.webContents.on('did-finish-load', sendBar);
    ow.on('closed', () => { ow = null; view = null; through = false; unregisterKeys(); });
  }
  function close() { if (ow && !ow.isDestroyed()) { saveBounds(); ow.close(); } }
  function toggle() {
    if (!ow || ow.isDestroyed()) return;
    if (ow.isVisible()) ow.hide(); else { ow.showInactive(); ow.moveTop(); }
  }
  let keys = false;
  function registerKeys() {
    if (keys) return;
    try { globalShortcut.register(KEY_SHOW, toggle); globalShortcut.register(KEY_THROUGH, () => setThrough(!through)); keys = true; } catch {}
  }
  function unregisterKeys() { if (!keys) return; try { globalShortcut.unregister(KEY_SHOW); globalShortcut.unregister(KEY_THROUGH); } catch {} keys = false; }

  function registerIpc() {
    const fromBar = (e) => ow && !ow.isDestroyed() && e.sender === ow.webContents;
    ipcMain.on('ovl:close', (e) => { if (fromBar(e)) close(); });
    ipcMain.on('ovl:hide', (e) => { if (fromBar(e)) ow.hide(); });
    ipcMain.on('ovl:through', (e) => { if (fromBar(e)) setThrough(!through); });
    ipcMain.on('ovl:tab', (e) => { if (fromBar(e) && view) { ctx.createTab(view.webContents.getURL(), true); close(); ctx.showWin(); } });
    ipcMain.on('ovl:opacity', (e, v) => {
      if (!fromBar(e)) return;
      const o = Math.min(1, Math.max(0.3, Number(v) || 0.92));
      ctx.settings.overlayOpacity = o; ow.setOpacity(o); ctx.saveSettings();
    });
    ipcMain.on('ovl:back', (e) => { if (fromBar(e) && view && view.webContents.navigationHistory.canGoBack()) view.webContents.navigationHistory.goBack(); });
  }
  return { open, close, toggle, registerIpc, isOpen: () => !!(ow && !ow.isDestroyed()) };
};
