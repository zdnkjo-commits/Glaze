'use strict';
// Gestionnaire de mots de passe : coffre chiffré par Windows (safeStorage / DPAPI), proposition d'enregistrement,
// remplissage au clic, import CSV (export Chrome / Edge / Brave / Firefox).
const { safeStorage, dialog, clipboard } = require('electron');
const fs = require('fs');
const crypto = require('crypto');

function parseCSV(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x !== ''));
}

module.exports = (ctx) => {
  let vault = null;     // [{ id, origin, username, pw, created, updated, used }]
  let never = null;     // origines pour lesquelles on ne demande plus
  const load = () => {
    if (!vault) vault = ctx.readJSON('passwords.json', []);
    if (!never) never = ctx.readJSON('passwords-never.json', []);
  };
  const save = () => { ctx.writeJSON('passwords.json', vault, true); ctx.writeJSON('passwords-never.json', never, true); };
  if (process.env.GOYNAV_DEBUG && process.platform === 'linux') { try { safeStorage.setUsePlainTextEncryption(true); } catch {} }
  const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable() || (process.env.GOYNAV_DEBUG && process.platform === 'linux'); } catch { return false; } };
  const enc = (s) => safeStorage.encryptString(String(s)).toString('base64');
  const dec = (b) => { try { return safeStorage.decryptString(Buffer.from(b, 'base64')); } catch { return ''; } };
  const host = (o) => { try { return new URL(o).hostname.replace(/^www\./, ''); } catch { return o; } };
  const originOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : null; } catch { return null; } };
  const senderOrigin = (e) => {
    try { if (e.senderFrame !== e.sender.mainFrame) return null; } catch { return null; }
    return originOf(e.senderFrame.url);
  };

  function upsert(origin, username, password, silent) {
    load();
    const ex = vault.find(v => v.origin === origin && v.username === username);
    if (ex) { ex.pw = enc(password); ex.updated = Date.now(); }
    else vault.push({ id: crypto.randomUUID(), origin, username, pw: enc(password), created: Date.now(), updated: Date.now(), used: 0 });
    if (!silent) save();
  }

  function registerIpc(ipcMain) {
    // ---- depuis les pages web (script de remplissage) ----
    ipcMain.handle('pw:list', (e) => {
      const origin = senderOrigin(e);
      if (!origin || !canEncrypt()) return [];
      load();
      return vault.filter(v => v.origin === origin).sort((a, b) => b.used - a.used).map(v => ({ id: v.id, username: v.username }));
    });
    ipcMain.handle('pw:fill', (e, id) => {
      const origin = senderOrigin(e);
      load();
      const v = vault.find(x => x.id === id);
      if (!origin || !v || v.origin !== origin) return null;
      v.used = Date.now(); save();
      return { username: v.username, password: dec(v.pw) };
    });
    ipcMain.on('pw:captured', (e, data) => {
      const origin = senderOrigin(e);
      if (process.env.GOYNAV_DEBUG) console.log('pw:captured', origin, !!data, canEncrypt());
      if (!origin || !data || !data.password || !ctx.settings.passwordSave || !canEncrypt()) return;
      load();
      if (never.includes(origin)) return;
      const username = String(data.username || '').slice(0, 300);
      const password = String(data.password).slice(0, 1000);
      const ex = vault.find(v => v.origin === origin && v.username === username);
      if (ex && dec(ex.pw) === password) return;
      if (process.env.GOYNAV_AUTOSAVE) { upsert(origin, username, password); return; }
      ctx.addNotice({
        key: 'pw', icon: 'key',
        text: ex ? `Mettre à jour le mot de passe de ${username || 'ce compte'} sur ${host(origin)} ?` : `Enregistrer le mot de passe${username ? ' de ' + username : ''} pour ${host(origin)} ?`,
        actions: [{ id: 'save', label: ex ? 'Mettre à jour' : 'Enregistrer', primary: true }, { id: 'never', label: 'Jamais pour ce site' }],
        onAction: (a) => {
          if (a === 'save') upsert(origin, username, password);
          else if (a === 'never') { never.push(origin); save(); }
          ctx.broadcastInternal();
        }
      });
    });

    // ---- depuis goynav://passwords ----
    const guard = (fn) => (e, ...a) => (ctx.isInternal(e) ? fn(...a) : null);
    ipcMain.handle('in:pw-list', guard(() => {
      load();
      return { available: canEncrypt(), never, items: vault.map(v => ({ id: v.id, origin: v.origin, host: host(v.origin), username: v.username, updated: v.updated })) };
    }));
    ipcMain.handle('in:pw-reveal', guard((id) => { load(); const v = vault.find(x => x.id === id); return v ? dec(v.pw) : ''; }));
    ipcMain.handle('in:pw-copy', guard((id) => {
      load(); const v = vault.find(x => x.id === id);
      if (!v) return;
      const pw = dec(v.pw);
      clipboard.writeText(pw);
      setTimeout(() => { if (clipboard.readText() === pw) clipboard.clear(); }, 30000); // efface au bout de 30 s
    }));
    ipcMain.handle('in:pw-delete', guard((id) => { load(); vault = vault.filter(v => v.id !== id); save(); }));
    ipcMain.handle('in:pw-update', guard((id, username, password) => {
      load(); const v = vault.find(x => x.id === id);
      if (!v) return;
      if (typeof username === 'string') v.username = username.slice(0, 300);
      if (typeof password === 'string' && password) v.pw = enc(password.slice(0, 1000));
      v.updated = Date.now(); save();
    }));
    ipcMain.handle('in:pw-add', guard((url, username, password) => {
      const origin = originOf(/^https?:/.test(url) ? url : 'https://' + url);
      if (!origin || !password) return false;
      upsert(origin, String(username || ''), String(password)); return true;
    }));
    ipcMain.handle('in:pw-never-remove', guard((origin) => { load(); never = never.filter(o => o !== origin); save(); }));
    ipcMain.handle('in:pw-import', guard(async () => {
      if (!canEncrypt()) return { error: 'Le chiffrement Windows n\'est pas disponible.' };
      const r = await dialog.showOpenDialog(ctx.win, { title: 'Importer des mots de passe (CSV)', properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      const rows = parseCSV(fs.readFileSync(r.filePaths[0], 'utf8').replace(/^\uFEFF/, ''));
      if (rows.length < 2) return { error: 'Fichier vide ou illisible.' };
      const head = rows[0].map(h => h.trim().toLowerCase());
      const iu = head.findIndex(h => h === 'url' || h === 'origin' || h === 'website' || h === 'login_uri');
      const iname = head.findIndex(h => h === 'username' || h === 'login' || h === 'login_username' || h === 'email');
      const ipw = head.findIndex(h => h === 'password' || h === 'login_password');
      if (iu < 0 || ipw < 0) return { error: 'Colonnes "url" et "password" introuvables.' };
      let n = 0;
      load();
      for (const row of rows.slice(1)) {
        const origin = originOf(row[iu]);
        const pw = row[ipw];
        if (!origin || !pw) continue;
        upsert(origin, iname >= 0 ? row[iname] : '', pw, true); n++;
      }
      save();
      return { imported: n, file: r.filePaths[0] };
    }));
  }
  return { registerIpc };
};
