'use strict';
// VPN (bêta) façon Opera : le trafic de Glaze passe par un serveur proxy choisi par l'utilisateur.
// Ce n'est PAS un VPN pour tout le PC : seulement la navigation dans Glaze.
const { app, session, safeStorage, webContents } = require('electron');
const crypto = require('crypto');

module.exports = (ctx) => {
  let data = ctx.readJSON('vpn.json', { servers: [], active: null, on: false });
  if (!Array.isArray(data.servers)) data = { servers: [], active: null, on: false };
  const persist = () => ctx.writeJSON('vpn.json', data);
  const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable() || (process.env.GLAZE_DEBUG && process.platform === 'linux'); } catch { return false; } };
  if (process.env.GLAZE_DEBUG && process.platform === 'linux') { try { safeStorage.setUsePlainTextEncryption(true); } catch {} }
  const enc = (s) => { try { return safeStorage.encryptString(s).toString('base64'); } catch { return ''; } };
  const dec = (s) => { try { return s ? safeStorage.decryptString(Buffer.from(s, 'base64')) : ''; } catch { return ''; } };

  const SCHEMES = { socks5: 'SOCKS5', http: 'HTTP', https: 'HTTPS' };
  const current = () => data.servers.find(s => s.id === data.active) || null;
  const rule = (s) => `${s.scheme}://${s.host.includes(':') ? '[' + s.host + ']' : s.host}:${s.port}`;
  const isOn = () => !!(data.on && current());

  function policy(wc) {
    try { if (!wc.isDestroyed()) wc.setWebRTCIPHandlingPolicy(isOn() ? 'disable_non_proxied_udp' : 'default'); } catch {}
  }

  let applying = Promise.resolve();
  function apply() {
    applying = applying.then(async () => {
      const ses = session.defaultSession;
      try {
        if (isOn()) await ses.setProxy({ proxyRules: rule(current()), proxyBypassRules: '<local>,localhost,127.0.0.1,[::1]' });
        else await ses.setProxy({ mode: 'system' });
        await ses.closeAllConnections(); // sinon les anciennes connexions restent hors VPN
      } catch {}
      for (const wc of webContents.getAllWebContents()) policy(wc);
    });
    return applying;
  }

  const changed = () => { persist(); ctx.pushState(); ctx.broadcastInternal(); };
  const status = () => { const s = current(); return { on: isOn(), name: s ? s.name : '', count: data.servers.length }; };
  const view = () => ({
    on: data.on, active: data.active, canEncrypt: canEncrypt(),
    servers: data.servers.map(s => ({ id: s.id, name: s.name, scheme: s.scheme, host: s.host, port: s.port, user: s.user || '', hasPass: !!s.pass }))
  });

  function setOn(on) {
    if (on && !current()) return false;
    data.on = !!on;
    apply().then(() => { changed(); });
    changed();
    return true;
  }
  function select(id) {
    if (!data.servers.some(s => s.id === id)) return;
    data.active = id;
    apply().then(() => ctx.broadcastInternal());
    changed();
  }

  function save(o) {
    o = o || {};
    const scheme = SCHEMES[o.scheme] ? o.scheme : 'http';
    const host = String(o.host || '').trim().replace(/^[a-z0-9+.-]+:\/\//i, '').replace(/\/.*$/, '');
    const port = parseInt(o.port, 10);
    const user = String(o.user || '').trim();
    if (!host || !/^[a-z0-9.\-:_]+$/i.test(host) || host.length > 253) return { error: 'Adresse du serveur invalide.' };
    if (!(port > 0 && port < 65536)) return { error: 'Le port doit être un nombre entre 1 et 65535.' };
    if (scheme === 'socks5' && user) return { error: 'Le SOCKS5 avec identifiant n\'est pas géré par Glaze. Choisis HTTP ou HTTPS, ou un SOCKS5 sans identifiant.' };
    if (user && !canEncrypt()) return { error: 'Impossible de chiffrer le mot de passe sur cet ordinateur.' };
    let s = o.id ? data.servers.find(x => x.id === o.id) : null;
    if (!s) { s = { id: crypto.randomBytes(5).toString('hex') }; data.servers.push(s); }
    s.name = String(o.name || '').trim().slice(0, 40) || host;
    s.scheme = scheme; s.host = host; s.port = port; s.user = user;
    if (!user) s.pass = '';
    else if (o.pass) s.pass = enc(String(o.pass));
    if (!data.active) data.active = s.id;
    if (data.active === s.id && data.on) apply();
    changed();
    return { ok: true, id: s.id };
  }
  function remove(id) {
    data.servers = data.servers.filter(s => s.id !== id);
    if (data.active === id) { data.active = data.servers[0] ? data.servers[0].id : null; if (!data.active) data.on = false; apply(); }
    changed();
  }

  // Test : quelle adresse IP voient les sites ? (Cloudflare, uniquement quand on clique)
  async function checkIp() {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    try {
      const r = await session.defaultSession.fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: ctl.signal, headers: { 'Cache-Control': 'no-cache' } });
      const txt = await r.text();
      const get = (k) => ((txt.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1] || '').trim();
      return { ip: get('ip'), loc: get('loc'), via: isOn() };
    } catch { return { error: isOn() ? 'Le serveur ne répond pas. Vérifie l\'adresse, le port et tes identifiants.' : 'Pas de connexion à internet.' }; }
    finally { clearTimeout(t); }
  }

  let loginTries = [];
  function start() {
    app.on('web-contents-created', (e, wc) => policy(wc));
    // Authentification du proxy (HTTP / HTTPS)
    app.on('login', (event, wc, details, authInfo, cb) => {
      const s = current();
      if (!authInfo.isProxy || !isOn() || !s || !s.user || authInfo.host !== s.host) return;
      const now = Date.now();
      loginTries = loginTries.filter(x => now - x < 15000);
      if (loginTries.length >= 4) return; // mauvais identifiants : on arrête de réessayer
      loginTries.push(now);
      event.preventDefault();
      cb(s.user, dec(s.pass));
    });
    apply();
  }

  function registerIpc(ipcMain) {
    const guard = (fn) => (e, ...a) => (ctx.isInternal(e) ? fn(...a) : null);
    ipcMain.handle('in:vpn-get', guard(() => view()));
    ipcMain.handle('in:vpn-toggle', guard((on) => setOn(on)));
    ipcMain.handle('in:vpn-select', guard((id) => select(id)));
    ipcMain.handle('in:vpn-save', guard((o) => save(o)));
    ipcMain.handle('in:vpn-del', guard((id) => remove(id)));
    ipcMain.handle('in:vpn-ip', guard(() => checkIp()));
  }

  return { start, apply, status, view, setOn, select, save, remove, registerIpc };
};
