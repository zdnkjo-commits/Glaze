'use strict';
// Synchronisation en un bouton, sans serveur : un fichier chiffré (AES-256-GCM, clé tirée du code secret par scrypt)
// rangé dans un dossier déjà synchronisé par Windows (OneDrive, Google Drive, Dropbox…).
const { app, safeStorage, dialog } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SYNC_SETTINGS = ['theme', 'style', 'uiSize', 'anim', 'accent', 'search', 'sounds', 'soundVolume', 'adblock', 'hideCookies', 'mouseGestures', 'autoPip',
  'sleepMinutes', 'sideOrder', 'sideHidden', 'customPanels', 'adblockAllow', 'sidebar', 'restoreSession'];

module.exports = (ctx, passwords) => {
  let st = ctx.readJSON('sync.json', {});
  if (!st.deviceId) st.deviceId = crypto.randomBytes(6).toString('hex');
  if (!st.device) st.device = os.hostname() || 'Mon PC';
  const save = () => ctx.writeJSON('sync.json', st, true);
  let lastError = '', running = null, remoteDevices = {};

  const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable() || (process.env.GLAZE_DEBUG && process.platform === 'linux'); } catch { return false; } };
  if (process.env.GLAZE_DEBUG && process.platform === 'linux') { try { safeStorage.setUsePlainTextEncryption(true); } catch {} }
  const getCode = () => { try { return st.code ? safeStorage.decryptString(Buffer.from(st.code, 'base64')) : ''; } catch { return ''; } };
  const setCode = (c) => { st.code = safeStorage.encryptString(c).toString('base64'); };

  function cloudFolders() {
    const home = os.homedir(), out = [];
    const add = (p, name) => { try { if (p && fs.existsSync(p) && !out.some(x => x.path === p)) out.push({ path: p, name }); } catch {} };
    add(process.env.OneDriveConsumer, 'OneDrive'); add(process.env.OneDrive, 'OneDrive'); add(process.env.OneDriveCommercial, 'OneDrive (pro)');
    add(path.join(home, 'OneDrive'), 'OneDrive');
    for (const d of ['G:\\Mon Drive', 'G:\\My Drive']) add(d, 'Google Drive');
    add(path.join(home, 'Google Drive'), 'Google Drive'); add(path.join(home, 'Dropbox'), 'Dropbox'); add(path.join(home, 'iCloudDrive'), 'iCloud');
    if (process.env.GLAZE_SYNC_DIR) add(process.env.GLAZE_SYNC_DIR, 'Dossier de test');
    return out;
  }
  const file = () => st.folder ? path.join(st.folder, 'Glaze Sync', 'glaze-sync.dat') : '';
  const newCode = () => { const b = crypto.randomBytes(12); let s = ''; for (let i = 0; i < 12; i++) s += ALPHA[b[i] % 32]; return `GLZ-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`; };
  const norm = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '');

  function seal(obj, code) {
    const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
    const key = crypto.scryptSync(code, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return JSON.stringify({ glaze: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
  }
  function open(text, code) {
    const o = JSON.parse(text);
    if (!o || o.glaze !== 1) throw new Error('format');
    const key = crypto.scryptSync(code, Buffer.from(o.salt, 'base64'), 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(o.iv, 'base64'));
    d.setAuthTag(Buffer.from(o.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(o.data, 'base64')), d.final()]).toString('utf8'));
  }
  function readRemote(code) {
    const f = file(); if (!f || !fs.existsSync(f)) return null;
    try { return open(fs.readFileSync(f, 'utf8'), code); }
    catch (e) { const err = new Error('code'); err.code = 'BADCODE'; throw err; }
  }

  function merge(remote) {
    // favoris : union, le plus récent gagne ; une suppression récente l'emporte sur un ancien favori
    const tomb = { ...(remote.bmDeleted || {}) };
    for (const [u, t] of Object.entries(ctx.readJSON('bookmarks-deleted.json', {}))) tomb[u] = Math.max(tomb[u] || 0, t);
    const byUrl = new Map();
    for (const b of [...(remote.bookmarks || []), ...ctx.bookmarks]) {
      if (!b || !b.url) continue;
      const ex = byUrl.get(b.url);
      if (!ex || (b.time || 0) > (ex.time || 0)) byUrl.set(b.url, b);
    }
    const merged = [...byUrl.values()].filter(b => !(tomb[b.url] && tomb[b.url] >= (b.time || 0)));
    const changedBm = JSON.stringify(merged.map(b => b.url).sort()) !== JSON.stringify(ctx.bookmarks.map(b => b.url).sort());
    if (changedBm) { ctx.bookmarks = merged; ctx.writeJSON('bookmarks.json', merged, true); }
    ctx.writeJSON('bookmarks-deleted.json', tomb, true);
    // mots de passe
    const pw = passwords.mergePlain(remote.passwords || []);
    // bloc-notes : le plus récent gagne
    const local = ctx.readJSON('notes.json', { text: '', at: 0 });
    if (remote.notes && (remote.notes.at || 0) > (local.at || 0)) ctx.writeJSON('notes.json', remote.notes, true);
    // réglages : les derniers changés gagnent
    let setChanged = false; const prevAdblock = ctx.settings.adblock;
    if (remote.settings && (remote.settingsAt || 0) > (ctx.settings.changedAt || 0)) {
      for (const k of SYNC_SETTINGS) if (k in remote.settings) ctx.settings[k] = remote.settings[k];
      ctx.settings.changedAt = remote.settingsAt; setChanged = true;
    }
    return { bookmarks: changedBm, passwords: pw, settings: setChanged, tomb, prevAdblock };
  }
  function build(remote, tomb) {
    let notes = ctx.readJSON('notes.json', { text: '', at: 0 });
    if (remote && remote.notes && (remote.notes.at || 0) > (notes.at || 0)) notes = remote.notes;
    const localNewer = (ctx.settings.changedAt || 0) >= ((remote && remote.settingsAt) || 0);
    const settings = {}; for (const k of SYNC_SETTINGS) settings[k] = ctx.settings[k];
    const devices = { ...((remote && remote.devices) || {}) };
    devices[st.deviceId] = { name: st.device, at: Date.now(), tabs: ctx.tabs.filter(t => /^https?:/.test(t.url || '')).slice(0, 60).map(t => ({ url: t.url, title: t.title })) };
    for (const [id, d] of Object.entries(devices)) if (Date.now() - (d.at || 0) > 60 * 864e5) delete devices[id];
    return {
      updated: Date.now(), bookmarks: ctx.bookmarks, bmDeleted: tomb, passwords: passwords.exportPlain(),
      notes, settings: localNewer ? settings : remote.settings, settingsAt: localNewer ? (ctx.settings.changedAt || Date.now()) : remote.settingsAt, devices
    };
  }

  function syncNow(quiet) {
    if (running) return running;
    running = (async () => {
      if (!st.on || !st.folder) return status();
      const code = getCode();
      if (!code) { lastError = 'Entre ton code de synchronisation.'; return status(); }
      try {
        const remote = readRemote(code);
        const r = remote ? merge(remote) : { tomb: ctx.readJSON('bookmarks-deleted.json', {}) };
        const out = build(remote, r.tomb);
        remoteDevices = out.devices;
        const f = file(); fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f + '.tmp', seal(out, code)); fs.renameSync(f + '.tmp', f);
        st.last = Date.now(); lastError = ''; save();
        if (r.settings) { ctx.saveSettings(); ctx.applySettings(r.prevAdblock); }
        if (r.bookmarks || r.settings || r.passwords) { ctx.pushState(); ctx.broadcastInternal(); }
        if (!quiet && (r.bookmarks || r.passwords)) ctx.addNotice({ key: 'sync', icon: 'info', timeout: 4000, text: 'Synchronisé avec tes autres PC' });
      } catch (e) {
        lastError = e.code === 'BADCODE' ? 'Ce code ne correspond pas au fichier de synchronisation. Vérifie le code de ton autre PC.' : 'La synchronisation a échoué : le dossier est-il accessible ?';
      }
      ctx.broadcastInternal();
      return status();
    })().finally(() => { running = null; });
    return running;
  }

  function status() {
    const f = file();
    return {
      on: !!st.on, folder: st.folder || '', device: st.device, deviceId: st.deviceId, last: st.last || 0, error: lastError,
      hasCode: !!getCode(), remoteExists: !!(f && fs.existsSync(f)), folders: cloudFolders(), canEncrypt: canEncrypt(),
      others: Object.entries(remoteDevices).filter(([id]) => id !== st.deviceId).map(([id, d]) => ({ id, name: d.name, at: d.at, tabs: d.tabs || [] }))
    };
  }

  async function enable(o) {
    o = o || {};
    if (!canEncrypt()) return { error: 'Le chiffrement Windows n\'est pas disponible sur ce PC.' };
    if (o.folder) st.folder = String(o.folder);
    if (!st.folder) return { error: 'Choisis un dossier synchronisé (OneDrive, Google Drive…).' };
    let code = norm(o.code);
    const exists = fs.existsSync(file());
    if (!code && !exists) code = newCode();          // premier PC : on crée le code
    if (!code) return { error: 'Un fichier de synchronisation existe déjà : entre le code affiché sur ton autre PC.' };
    if (code.length < 10) return { error: 'Le code doit faire au moins 10 caractères.' };
    if (exists) { try { readRemote(code); } catch { return { error: 'Ce code ne correspond pas. Copie exactement celui de ton autre PC.' }; } }
    setCode(code); st.on = true; if (o.device) st.device = String(o.device).slice(0, 40); save();
    await syncNow(true);
    return { ok: true, code };
  }
  function disable() { st.on = false; st.code = ''; save(); lastError = ''; ctx.broadcastInternal(); }

  let timer = null;
  function start() {
    clearInterval(timer);
    timer = setInterval(() => { if (st.on) syncNow(true); }, 5 * 60000);
    setTimeout(() => { if (st.on) syncNow(true); }, 20000);
  }

  function registerIpc(ipcMain) {
    const guard = (fn) => (e, ...a) => (ctx.isInternal(e) ? fn(...a) : null);
    ipcMain.handle('in:sync-status', guard(() => status()));
    ipcMain.handle('in:sync-enable', guard((o) => enable(o)));
    ipcMain.handle('in:sync-disable', guard(() => disable()));
    ipcMain.handle('in:sync-now', guard(() => syncNow(false)));
    ipcMain.handle('in:sync-code', guard(() => getCode()));
    ipcMain.handle('in:sync-rename', guard((n) => { st.device = String(n || '').trim().slice(0, 40) || st.device; save(); return status(); }));
    ipcMain.handle('in:sync-pick', guard(async () => {
      const r = await dialog.showOpenDialog(ctx.win, { title: 'Choisir le dossier de synchronisation', properties: ['openDirectory', 'createDirectory'] });
      return r.canceled ? null : r.filePaths[0];
    }));
    ipcMain.handle('in:sync-open-tab', guard((u) => { if (/^https?:/.test(String(u))) ctx.createTab(u, true); }));
  }
  return { start, syncNow, registerIpc, status, isOn: () => !!st.on };
};
