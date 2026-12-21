'use strict';
// Mise à jour automatique via les "Releases" GitHub de <pseudo>/glaze
const { app, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const REPOS = ['glaze', 'goynav']; // nouveau nom du dépôt, puis l'ancien tant qu'il n'est pas renommé

function newer(a, b) { // a > b ?
  const pa = String(a).replace(/^v/i, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) > (pb[i] || 0)) return true; if ((pa[i] || 0) < (pb[i] || 0)) return false; }
  return false;
}

module.exports = (ctx) => {
  let st = { state: 'idle', current: app.getVersion() };
  let file = null;
  let launched = false;
  let busy = false;

  const installed = () => process.platform === 'win32' && fs.existsSync(path.join(path.dirname(process.execPath), 'installed.flag'));
  const set = (patch) => { st = { ...st, ...patch, current: app.getVersion() }; ctx.pushState(); ctx.broadcastInternal(); };

  async function check(manual) {
    if (busy) return st;
    const user = ctx.settings.githubUser;
    if (!user) { set({ state: 'noconfig' }); return st; }
    busy = true;
    set({ state: 'checking', error: null });
    try {
      let r = null;
      for (const repo of REPOS) {
        r = await net.fetch(`https://api.github.com/repos/${user}/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Glaze' } });
        if (r.status !== 404) break;
      }
      if (r.status === 404) { set({ state: 'norelease' }); return st; }
      if (!r.ok) throw new Error('GitHub a répondu ' + r.status);
      const rel = await r.json();
      const version = String(rel.tag_name || '').replace(/^v/i, '');
      if (!newer(version, app.getVersion())) { set({ state: 'uptodate', version, checkedAt: Date.now() }); return st; }
      const asset = (rel.assets || []).find(a => /^Glaze-Setup-.*\.exe$/i.test(a.name));
      const sumAsset = (rel.assets || []).find(a => /\.sha256$/i.test(a.name));
      if (!installed() || !asset) {
        set({ state: 'available', version, page: rel.html_url });
        ctx.addNotice({
          key: 'update', icon: 'update', text: `Glaze ${version} est disponible`,
          actions: [{ id: 'get', label: 'Télécharger', primary: true }, { id: 'later', label: 'Plus tard' }],
          onAction: (a) => { if (a === 'get') ctx.createTab(rel.html_url, true); }
        });
        return st;
      }
      if (!ctx.settings.autoUpdate && !manual) { set({ state: 'available', version, page: rel.html_url }); return st; }
      await download(asset, sumAsset, version);
    } catch (e) {
      set({ state: 'error', error: e.message });
    } finally { busy = false; }
    return st;
  }

  async function download(asset, sumAsset, version) {
    set({ state: 'downloading', version, progress: 0 });
    const dest = path.join(os.tmpdir(), asset.name);
    const r = await net.fetch(asset.browser_download_url, { headers: { 'User-Agent': 'Glaze' } });
    if (!r.ok || !r.body) throw new Error('Téléchargement impossible (' + r.status + ')');
    const total = asset.size || Number(r.headers.get('content-length')) || 0;
    const out = fs.createWriteStream(dest);
    const hash = crypto.createHash('sha256');
    const reader = r.body.getReader();
    let got = 0, lastPush = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const buf = Buffer.from(value);
      hash.update(buf); out.write(buf); got += buf.length;
      if (Date.now() - lastPush > 400) { lastPush = Date.now(); set({ progress: total ? got / total : 0 }); }
    }
    await new Promise((res) => out.end(res));
    const digest = hash.digest('hex');
    if (sumAsset) {
      const s = await (await net.fetch(sumAsset.browser_download_url, { headers: { 'User-Agent': 'Glaze' } })).text();
      const expected = (s.match(/[a-f0-9]{64}/i) || [])[0];
      if (expected && expected.toLowerCase() !== digest) { try { fs.unlinkSync(dest); } catch {} throw new Error('Fichier de mise à jour corrompu (empreinte différente).'); }
    }
    file = dest;
    set({ state: 'ready', progress: 1 });
    if (ctx.hiddenLong && installIfHidden()) return;
    ctx.addNotice({
      key: 'update', icon: 'update', text: `Glaze ${version} est prête à être installée`,
      actions: [{ id: 'now', label: 'Redémarrer', primary: true }, { id: 'later', label: 'À la fermeture' }],
      onAction: (a) => { if (a === 'now') installNow(); }
    });
  }

  function installNow() {
    if (!file || !fs.existsSync(file)) return;
    launched = true;
    spawn(file, ['/S', '--run'], { detached: true, stdio: 'ignore' }).unref();
    app.quit();
  }

  // Glaze rangé dans la zone de notification : on installe en douce et on se relance caché
  function installIfHidden() {
    if (!file || launched || !fs.existsSync(file)) return false;
    launched = true;
    spawn(file, ['/S', '--run', '--hidden'], { detached: true, stdio: 'ignore' }).unref();
    ctx.quitApp();
    return true;
  }

  function onQuit() {
    if (file && !launched && fs.existsSync(file)) {
      launched = true;
      try { spawn(file, ['/S'], { detached: true, stdio: 'ignore' }).unref(); } catch {}
    }
  }

  function start() {
    setTimeout(() => { if (ctx.settings.autoUpdate) check(false); }, 15000);
    setInterval(() => { if (ctx.settings.autoUpdate && st.state !== 'ready') check(false); }, 6 * 3600 * 1000);
  }

  function registerIpc(ipcMain) {
    ipcMain.handle('in:update-check', (e) => (ctx.isInternal(e) ? check(true) : null));
    ipcMain.handle('in:update-install', (e) => { if (ctx.isInternal(e)) installNow(); });
  }

  return { start, status: () => st, installed, registerIpc, onQuit, installIfHidden };
};
