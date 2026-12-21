'use strict';
// Gestionnaire de mots de passe : coffre chiffré par Windows (safeStorage / DPAPI), proposition d'enregistrement,
// remplissage au clic, import CSV (export Chrome / Edge / Brave / Firefox).
const { safeStorage, dialog, clipboard, net } = require('electron');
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
  if (process.env.GLAZE_DEBUG && process.platform === 'linux') { try { safeStorage.setUsePlainTextEncryption(true); } catch {} }
  const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable() || (process.env.GLAZE_DEBUG && process.platform === 'linux'); } catch { return false; } };
  const enc = (s) => safeStorage.encryptString(String(s)).toString('base64');
  const dec = (b) => { try { return safeStorage.decryptString(Buffer.from(b, 'base64')); } catch { return ''; } };
  const host = (o) => { try { return new URL(o).hostname.replace(/^www\./, ''); } catch { return o; } };
  const originOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : null; } catch { return null; } };
  // même site au sens large : www.site.fr, login.site.fr et site.fr partagent leurs mots de passe (comme Chrome)
  const SLD2 = /\.(co|com|org|net|gouv|ac|gov|edu)\.[a-z]{2}$/i;
  const siteOf = (origin) => { try { const h = new URL(origin).hostname.toLowerCase(); if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || !h.includes('.')) return h; const p = h.split('.'); return p.slice(SLD2.test(h) ? -3 : -2).join('.'); } catch { return ''; } };
  const sameSite = (a, b) => !!a && !!b && siteOf(a) === siteOf(b) && new URL(a).protocol === new URL(b).protocol;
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

  // ---------- Alerte mots de passe piratés (Have I Been Pwned, k-anonymat) ----------
  // Seuls les 5 premiers caractères de l'empreinte SHA-1 partent sur internet : le mot de passe, jamais.
  let audit = ctx.readJSON('passwords-audit.json', { at: 0, res: {} }); // res[id] = { pwned, weak, reused }
  const sha1 = (s) => crypto.createHash('sha1').update(s, 'utf8').digest('hex').toUpperCase();
  const rangeCache = new Map();
  async function pwnedCount(pw) {
    const h = sha1(pw), pre = h.slice(0, 5), suf = h.slice(5);
    let body = rangeCache.get(pre);
    if (!body) {
      const r = await net.fetch('https://api.pwnedpasswords.com/range/' + pre, { headers: { 'Add-Padding': 'true', 'User-Agent': 'Glaze-browser' } });
      if (!r.ok) throw new Error('hibp ' + r.status);
      body = await r.text(); rangeCache.set(pre, body);
    }
    const line = body.split('\n').find(l => l.startsWith(suf));
    return line ? parseInt(line.split(':')[1], 10) || 0 : 0;
  }
  function weakness(pw) {
    if (pw.length < 8) return true;
    const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter(r => r.test(pw)).length;
    return pw.length < 12 && kinds < 3;
  }
  let checking = null;
  function checkAll(notify) {
    if (checking) return checking;
    checking = (async () => {
      load();
      const plain = new Map(vault.map(v => [v.id, dec(v.pw)]));
      const count = {}; for (const pw of plain.values()) if (pw) count[pw] = (count[pw] || 0) + 1;
      const res = {}; let failed = false;
      for (const v of vault) {
        const pw = plain.get(v.id); if (!pw) continue;
        let pwned = 0;
        try { pwned = await pwnedCount(pw); } catch { failed = true; pwned = (audit.res[v.id] || {}).pwned || 0; }
        res[v.id] = { pwned, weak: weakness(pw), reused: count[pw] > 1 };
      }
      const before = new Set(Object.keys(audit.res).filter(k => audit.res[k].pwned));
      audit = { at: Date.now(), res, failed };
      ctx.writeJSON('passwords-audit.json', audit);
      const fresh = Object.keys(res).filter(k => res[k].pwned && !before.has(k));
      if (notify && fresh.length) ctx.addNotice({
        key: 'pwned', icon: 'key', timeout: 0,
        text: fresh.length === 1 ? 'Un de tes mots de passe a été piraté : change-le vite' : `${fresh.length} de tes mots de passe ont été piratés : change-les vite`,
        actions: [{ id: 'see', label: 'Voir lesquels', primary: true }],
        onAction: () => ctx.openInternal('glaze://passwords/')
      });
      ctx.broadcastInternal();
      return summary();
    })().finally(() => { checking = null; });
    return checking;
  }
  function summary() {
    const r = audit.res, ids = new Set(vault.map(v => v.id));
    const list = Object.keys(r).filter(k => ids.has(k));
    return { at: audit.at, failed: !!audit.failed, total: vault.length,
      pwned: list.filter(k => r[k].pwned).length, weak: list.filter(k => r[k].weak).length, reused: list.filter(k => r[k].reused).length };
  }
  // vérifie le nouveau mot de passe tout de suite, et tout le coffre une fois par semaine
  async function checkOne(origin, username) {
    try {
      load(); const v = vault.find(x => x.origin === origin && x.username === username); if (!v) return;
      const n = await pwnedCount(dec(v.pw));
      audit.res[v.id] = { ...(audit.res[v.id] || {}), pwned: n, weak: weakness(dec(v.pw)) };
      ctx.writeJSON('passwords-audit.json', audit);
      if (n) ctx.addNotice({ key: 'pwned1', icon: 'key', timeout: 0, text: `Attention : ce mot de passe pour ${host(origin)} est connu des pirates (vu ${n.toLocaleString('fr-FR')} fois).`, actions: [{ id: 'change', label: 'Le changer', primary: true }, { id: 'see', label: 'Voir' }], onAction: (a) => { if (a === 'change') changePassword(v.id); else ctx.openInternal('glaze://passwords/'); } });
    } catch {}
  }
  // ---------- Changer un mot de passe piraté ----------
  function strongPassword() {
    const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!#$%&*+-=?@_'];
    const all = sets.join(''); const b = crypto.randomBytes(18); let out = sets.map((set, i) => set[b[i] % set.length]);
    for (let i = 4; i < 18; i++) out.push(all[b[i] % all.length]);
    for (let i = out.length - 1; i > 0; i--) { const j = crypto.randomBytes(1)[0] % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out.join('');
  }
  function changePassword(id) {
    load(); const v = vault.find(x => x.id === id); if (!v) return false;
    const pw = strongPassword();
    clipboard.writeText(pw);
    setTimeout(() => { if (clipboard.readText() === pw) clipboard.clear(); }, 120000);
    // la plupart des sites renvoient cette adresse standard vers leur page « changer le mot de passe »
    ctx.createTab(v.origin + '/.well-known/change-password', true);
    ctx.addNotice({ key: 'pwchange', icon: 'key', timeout: 0,
      text: `Nouveau mot de passe solide copié : colle-le (Ctrl+V) dans « nouveau mot de passe » sur ${host(v.origin)}. Glaze proposera de l'enregistrer.`,
      actions: [{ id: 'ok', label: 'Compris', primary: true }], onAction: () => {} });
    return true;
  }
  // ---------- D'où vient la fuite ? (fuites connues pour l'adresse e-mail du compte) ----------
  const leakCache = new Map();
  async function leaksFor(id) {
    load(); const v = vault.find(x => x.id === id); if (!v) return null;
    const email = String(v.username || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return { noEmail: true };
    const c = leakCache.get(email); if (c && Date.now() - c.at < 864e5) return c.res;
    let res;
    try {
      const r = await net.fetch('https://api.xposedornot.com/v1/check-email/' + encodeURIComponent(email), { headers: { 'User-Agent': 'Glaze-browser' } });
      const j = await r.json();
      const list = j && Array.isArray(j.breaches) ? (Array.isArray(j.breaches[0]) ? j.breaches[0] : j.breaches) : [];
      res = { email, breaches: list.slice(0, 60), total: list.length };
    } catch { res = { error: true }; }
    if (!res.error) leakCache.set(email, { at: Date.now(), res });
    return res;
  }

  function start() {
    setTimeout(() => { load(); if (vault.length && Date.now() - (audit.at || 0) > 7 * 864e5) checkAll(true); }, 90000);
  }

  function registerIpc(ipcMain) {
    // ---- depuis les pages web (script de remplissage) ----
    ipcMain.handle('pw:list', (e) => {
      const origin = senderOrigin(e);
      if (!origin || !canEncrypt()) return [];
      load();
      return vault.filter(v => sameSite(v.origin, origin)).sort((a, b) => ((b.origin === origin) - (a.origin === origin)) || b.used - a.used).map(v => ({ id: v.id, username: v.username, exact: v.origin === origin }));
    });
    ipcMain.handle('pw:fill', (e, id) => {
      const origin = senderOrigin(e);
      load();
      const v = vault.find(x => x.id === id);
      if (!origin || !v || !sameSite(v.origin, origin)) return null;
      v.used = Date.now(); save();
      return { username: v.username, password: dec(v.pw) };
    });
    ipcMain.on('pw:captured', (e, data) => {
      const origin = senderOrigin(e);
      if (process.env.GLAZE_DEBUG) console.log('pw:captured', origin, !!data, canEncrypt());
      if (!origin || !data || !data.password || !ctx.settings.passwordSave || !canEncrypt()) return;
      load();
      if (never.includes(origin)) return;
      const username = String(data.username || '').slice(0, 300);
      const password = String(data.password).slice(0, 1000);
      const ex = vault.find(v => v.origin === origin && v.username === username);
      if (ex && dec(ex.pw) === password) return;
      if (process.env.GLAZE_AUTOSAVE) { upsert(origin, username, password); return; }
      ctx.addNotice({
        key: 'pw', icon: 'key',
        text: ex ? `Mettre à jour le mot de passe de ${username || 'ce compte'} sur ${host(origin)} ?` : `Enregistrer le mot de passe${username ? ' de ' + username : ''} pour ${host(origin)} ?`,
        actions: [{ id: 'save', label: ex ? 'Mettre à jour' : 'Enregistrer', primary: true }, { id: 'never', label: 'Jamais pour ce site' }],
        onAction: (a) => {
          if (a === 'save') { upsert(origin, username, password); checkOne(origin, username); }
          else if (a === 'never') { never.push(origin); save(); }
          ctx.broadcastInternal();
        }
      });
    });

    // ---- depuis glaze://passwords ----
    const guard = (fn) => (e, ...a) => (ctx.isInternal(e) ? fn(...a) : null);
    ipcMain.handle('in:pw-list', guard(() => {
      load();
      return { available: canEncrypt(), never, audit: summary(), items: vault.map(v => ({ id: v.id, origin: v.origin, host: host(v.origin), username: v.username, updated: v.updated, risk: audit.res[v.id] || null })) };
    }));
    ipcMain.handle('in:pw-reveal', guard((id) => { load(); const v = vault.find(x => x.id === id); return v ? dec(v.pw) : ''; }));
    ipcMain.handle('in:pw-copy', guard((id) => {
      load(); const v = vault.find(x => x.id === id);
      if (!v) return;
      const pw = dec(v.pw);
      clipboard.writeText(pw);
      setTimeout(() => { if (clipboard.readText() === pw) clipboard.clear(); }, 30000); // efface au bout de 30 s
    }));
    ipcMain.handle('in:pw-check', guard(() => checkAll(false)));
    ipcMain.handle('in:pw-change', guard((id) => changePassword(id)));
    ipcMain.handle('in:pw-leaks', guard((id) => leaksFor(id)));
    ipcMain.handle('in:pw-delete', guard((id) => { load(); vault = vault.filter(v => v.id !== id); save(); }));
    ipcMain.handle('in:pw-update', guard((id, username, password) => {
      load(); const v = vault.find(x => x.id === id);
      if (!v) return;
      if (typeof username === 'string') v.username = username.slice(0, 300);
      if (typeof password === 'string' && password) v.pw = enc(password.slice(0, 1000));
      v.updated = Date.now(); save();
      if (typeof password === 'string' && password) checkOne(v.origin, v.username);
    }));
    ipcMain.handle('in:pw-add', guard((url, username, password) => {
      const origin = originOf(/^https?:/.test(url) ? url : 'https://' + url);
      if (!origin || !password) return false;
      upsert(origin, String(username || ''), String(password)); checkOne(origin, String(username || '')); return true;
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
  // pour la synchronisation
  function exportPlain() { load(); return vault.map(v => ({ origin: v.origin, username: v.username, password: dec(v.pw), updated: v.updated, created: v.created })); }
  function mergePlain(list) {
    if (!canEncrypt() || !Array.isArray(list)) return 0;
    load(); let n = 0;
    for (const it of list) {
      if (!it || !it.origin || !it.password) continue;
      const ex = vault.find(v => v.origin === it.origin && v.username === it.username);
      if (!ex) { vault.push({ id: crypto.randomUUID(), origin: it.origin, username: it.username || '', pw: enc(it.password), created: it.created || Date.now(), updated: it.updated || Date.now(), used: 0 }); n++; }
      else if ((it.updated || 0) > (ex.updated || 0) && dec(ex.pw) !== it.password) { ex.pw = enc(it.password); ex.updated = it.updated; n++; }
    }
    if (n) save();
    return n;
  }
  return { registerIpc, start, checkAll, exportPlain, mergePlain };
};
