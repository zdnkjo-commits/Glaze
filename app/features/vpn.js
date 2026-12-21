'use strict';
// VPN (bêta) façon Opera : le trafic de Glaze passe par un serveur proxy choisi par l'utilisateur.
// Ce n'est PAS un VPN pour tout le PC : seulement la navigation dans Glaze.
const { app, session, safeStorage, webContents } = require('electron');
const crypto = require('crypto');

module.exports = (ctx) => {
  let data = ctx.readJSON('vpn.json', {});
  if (!Array.isArray(data.servers)) data.servers = [];
  if (!data.mode) data.mode = 'tor';          // 'tor' = VPN gratuit intégré, 'custom' = serveur perso
  if (!data.country) data.country = 'auto';
  const COUNTRIES = [['auto', 'Le plus rapide'], ['fr', 'France'], ['de', 'Allemagne'], ['nl', 'Pays-Bas'], ['ch', 'Suisse'], ['gb', 'Royaume-Uni'], ['se', 'Suède'], ['us', 'États-Unis'], ['ca', 'Canada']];
  const cname = (c) => (COUNTRIES.find(x => x[0] === c) || COUNTRIES[0])[1];
  const persist = () => ctx.writeJSON('vpn.json', data);
  const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable() || (process.env.GLAZE_DEBUG && process.platform === 'linux'); } catch { return false; } };
  if (process.env.GLAZE_DEBUG && process.platform === 'linux') { try { safeStorage.setUsePlainTextEncryption(true); } catch {} }
  const enc = (s) => { try { return safeStorage.encryptString(s).toString('base64'); } catch { return ''; } };
  const dec = (s) => { try { return s ? safeStorage.decryptString(Buffer.from(s, 'base64')) : ''; } catch { return ''; } };

  const SCHEMES = { socks5: 'SOCKS5', http: 'HTTP', https: 'HTTPS' };
  const current = () => data.servers.find(s => s.id === data.active) || null;
  const rule = (s) => `${s.scheme}://${s.host.includes(':') ? '[' + s.host + ']' : s.host}:${s.port}`;
  const isOn = () => !!(data.on && (data.mode === 'tor' ? torAvailable() : current()));

  // ---------- Réseau Tor intégré ----------
  const path = require('path'), fs = require('fs'), net = require('net'), { spawn } = require('child_process');
  function torBin() {
    if (process.env.GLAZE_TOR) return process.env.GLAZE_TOR;
    if (app.isPackaged) return path.join(process.resourcesPath, 'tor', process.platform === 'win32' ? 'tor.exe' : 'tor');
    for (const p of ['/usr/sbin/tor', '/usr/bin/tor']) if (fs.existsSync(p)) return p;
    return '';
  }
  function torAvailable() { const b = torBin(); return !!b && fs.existsSync(b); }
  let tor = null; // { proc, port, country, pct, ready, err }
  const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
  function stopTor() { if (tor && tor.proc) { try { tor.proc.kill(); } catch {} } tor = null; }
  async function startTor() {
    stopTor();
    const me = tor = { proc: null, port: 0, country: data.country, pct: 0, ready: false, err: '' };
    const dir = path.join(app.getPath('userData'), 'tor');
    fs.mkdirSync(dir, { recursive: true });
    me.port = await freePort();
    const geo = path.join(path.dirname(torBin()), 'geoip');
    const conf = [
      `SocksPort 127.0.0.1:${me.port} IsolateSOCKSAuth`,
      `DataDirectory ${dir.replace(/\\/g, '/')}`,
      'ClientOnly 1', 'AvoidDiskWrites 1', 'Log notice stdout',
      `__OwningControllerProcess ${process.pid}`
    ];
    if (fs.existsSync(geo)) conf.push(`GeoIPFile ${geo.replace(/\\/g, '/')}`, `GeoIPv6File ${(geo + '6').replace(/\\/g, '/')}`);
    if (data.country !== 'auto') conf.push(`ExitNodes {${data.country}}`, 'StrictNodes 1');
    const rc = path.join(dir, 'glaze-torrc');
    fs.writeFileSync(rc, conf.join('\n') + '\n');
    if (tor !== me) return;
    let proc;
    try { proc = spawn(torBin(), ['-f', rc, '--ignore-missing-torrc', '--defaults-torrc', path.join(dir, 'none')], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { me.err = 'Impossible de lancer le VPN.'; changed(); return; }
    me.proc = proc;
    let buf = '';
    const onData = (d) => {
      buf += d.toString(); const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) {
        const m = l.match(/Bootstrapped (\d+)%/);
        if (m && tor === me) {
          me.pct = +m[1];
          if (me.pct >= 100 && !me.ready) { me.ready = true; clearTimeout(me.slow); onReady(me); }
          changed(true);
        }
      }
    };
    proc.stdout.on('data', onData); proc.stderr.on('data', onData);
    proc.on('exit', () => { if (tor === me) { me.proc = null; me.ready = false; me.err = 'Le VPN s\'est arrêté.'; changed(); } });
    me.slow = setTimeout(() => { if (tor === me && !me.ready) { me.err = 'Connexion lente : le réseau met du temps à répondre.'; changed(); } }, 45000);
  }
  function onReady(me) {
    session.defaultSession.closeAllConnections().catch(() => {});
    ctx.addNotice({ key: 'vpn', icon: 'lock', text: `VPN connecté : ${cname(me.country)}`, timeout: 4000 });
    // recharge les pages qui ont échoué pendant la connexion
    for (const t of ctx.tabs) if (t.view && (t.url || '').startsWith('glaze://error')) { try { t.view.webContents.loadURL(t.failedUrl || ctx.HOME); } catch {} }
  }

  function policy(wc) {
    try { if (!wc.isDestroyed()) wc.setWebRTCIPHandlingPolicy(isOn() ? 'disable_non_proxied_udp' : 'default'); } catch {}
  }

  let applying = Promise.resolve();
  function apply() {
    applying = applying.then(async () => {
      const ses = session.defaultSession;
      try {
        if (isOn() && data.mode === 'tor') {
          if (!tor || tor.country !== data.country || !tor.proc) await startTor();
          // même pendant la connexion, tout passe par le VPN : jamais de fuite en direct
          await ses.setProxy({ proxyRules: `socks5://127.0.0.1:${tor.port}`, proxyBypassRules: '<local>' });
        } else {
          stopTor();
          if (isOn()) await ses.setProxy({ proxyRules: rule(current()), proxyBypassRules: '<local>,localhost,127.0.0.1,[::1]' });
          else await ses.setProxy({ mode: 'system' });
        }
        await ses.closeAllConnections(); // sinon les anciennes connexions restent hors VPN
      } catch {}
      for (const wc of webContents.getAllWebContents()) policy(wc);
    });
    return applying;
  }

  let bcT = null;
  const changed = (light) => {
    if (!light) persist();
    ctx.pushState();
    clearTimeout(bcT); bcT = setTimeout(() => ctx.broadcastInternal(), light ? 300 : 0);
  };
  const status = () => {
    const s = current(), on = isOn();
    if (data.mode === 'tor') {
      const st = !on ? 'off' : tor && tor.ready ? 'on' : 'connecting';
      return { on, mode: 'tor', state: st, pct: tor ? tor.pct : 0, err: on && tor ? tor.err : '', name: cname(data.country), cc: data.country === 'auto' ? '' : data.country.toUpperCase(), count: data.servers.length };
    }
    return { on, mode: 'custom', state: on ? 'on' : 'off', pct: 100, err: '', name: s ? s.name : '', cc: '', count: data.servers.length };
  };
  const view = () => ({
    ...status(), on: data.on, mode: data.mode, country: data.country, countries: COUNTRIES, torOk: torAvailable(),
    active: data.active, canEncrypt: canEncrypt(),
    servers: data.servers.map(s => ({ id: s.id, name: s.name, scheme: s.scheme, host: s.host, port: s.port, user: s.user || '', hasPass: !!s.pass }))
  });

  function setOn(on) {
    if (on && data.mode === 'custom' && !current()) data.mode = 'tor';
    if (on && data.mode === 'tor' && !torAvailable()) return false;
    data.on = !!on;
    apply().then(() => { changed(); });
    changed();
    return true;
  }
  // choisir un pays = activer le VPN dessus (2 clics depuis le bouton globe)
  function country(c) {
    if (!COUNTRIES.some(x => x[0] === c)) return;
    data.mode = 'tor'; data.country = c; data.on = true;
    apply(); changed();
  }
  function select(id) {
    if (!data.servers.some(s => s.id === id)) return;
    data.active = id; data.mode = 'custom'; data.on = true;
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
    if (data.active === id) { data.active = data.servers[0] ? data.servers[0].id : null; if (!data.active && data.mode === 'custom') { data.mode = 'tor'; data.on = false; } apply(); }
    changed();
  }

  // Test : quelle adresse IP voient les sites ? (Cloudflare, uniquement quand on clique)
  async function checkIp() {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    try {
      const r = await session.defaultSession.fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: ctl.signal, headers: { 'Cache-Control': 'no-cache' } });
      const txt = await r.text();
      const get = (k) => ((txt.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1] || '').trim();
      return { ip: get('ip'), loc: get('loc'), via: isOn() && (data.mode !== 'tor' || !!(tor && tor.ready)) };
    } catch { return { error: !isOn() ? 'Pas de connexion à internet.' : data.mode === 'tor' ? 'Le VPN est encore en train de se connecter, réessaie dans quelques secondes.' : 'Le serveur ne répond pas. Vérifie l\'adresse, le port et tes identifiants.' }; }
    finally { clearTimeout(t); }
  }

  let loginTries = [];
  function start() {
    app.on('web-contents-created', (e, wc) => policy(wc));
    app.on('will-quit', () => stopTor());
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
    ipcMain.handle('in:vpn-country', guard((c) => country(c)));
    ipcMain.handle('in:vpn-save', guard((o) => save(o)));
    ipcMain.handle('in:vpn-del', guard((id) => remove(id)));
    ipcMain.handle('in:vpn-ip', guard(() => checkIp()));
  }

  return { start, apply, status, view, setOn, select, country, save, remove, stop: stopTor, registerIpc, COUNTRIES };
};
