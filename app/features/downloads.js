'use strict';
// Téléchargements : enregistrement automatique dans "Téléchargements", progression, page glaze://downloads
const { app, shell } = require('electron');
const path = require('path');
const fs = require('fs');

module.exports = (ctx) => {
  let list = [];        // { id, filename, path, url, total, received, state, start, end, speed, paused }
  const items = new Map();
  let seq = 1;
  let completedCount = 0;
  // Empreinte SHA-256 du fichier : VirusTotal montre l'analyse sans envoyer le fichier
  function checkVT(d) {
    if (d.sha256) return ctx.openVirusTotal(ctx.vtForHash(d.sha256));
    const h = require('crypto').createHash('sha256');
    const st = fs.createReadStream(d.path);
    st.on('data', (c) => h.update(c));
    st.on('error', () => ctx.openVirusTotal());
    st.on('end', () => { d.sha256 = h.digest('hex'); persist(); ctx.openVirusTotal(ctx.vtForHash(d.sha256)); });
  }

  function persist() { ctx.writeJSON('downloads.json', list.filter(d => d.state !== 'progressing').slice(0, 200)); }

  function uniquePath(dir, name) {
    const safe = (name || 'fichier').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180) || 'fichier';
    let p = path.join(dir, safe);
    const ext = path.extname(safe), base = safe.slice(0, safe.length - ext.length);
    let i = 1;
    while (fs.existsSync(p) || list.some(d => d.path === p && d.state === 'progressing')) p = path.join(dir, `${base} (${i++})${ext}`);
    return p;
  }

  function setup(ses) {
    list = ctx.readJSON('downloads.json', []).map(d => ({ ...d, state: d.state === 'progressing' ? 'interrupted' : d.state }));
    seq = list.reduce((m, d) => Math.max(m, d.id), 0) + 1;
    ses.on('will-download', (e, item, wc) => {
      if (ctx.closeEmptyTab) setTimeout(() => ctx.closeEmptyTab(wc), 50);
      const id = seq++;
      const savePath = uniquePath(app.getPath('downloads'), item.getFilename());
      item.setSavePath(savePath);
      const d = { id, filename: path.basename(savePath), path: savePath, url: item.getURL(), total: item.getTotalBytes(), received: 0, state: 'progressing', start: Date.now(), speed: 0, paused: false };
      list.unshift(d);
      items.set(id, item);
      let lastBytes = 0, lastT = Date.now();
      item.on('updated', (ev, state) => {
        d.received = item.getReceivedBytes();
        d.total = item.getTotalBytes();
        d.paused = item.isPaused();
        const now = Date.now();
        if (now - lastT >= 500) { d.speed = Math.max(0, (d.received - lastBytes) / ((now - lastT) / 1000)); lastBytes = d.received; lastT = now; }
        if (state === 'interrupted') d.state = 'interrupted';
        ctx.pushState(); ctx.broadcastInternal();
      });
      item.once('done', (ev, state) => {
        d.state = state; // completed | cancelled | interrupted
        d.end = Date.now();
        d.received = item.getReceivedBytes();
        items.delete(id);
        if (state === 'completed') {
          completedCount++;
          if (ctx.win && !ctx.win.isFocused()) ctx.win.flashFrame(true);
          const risky = /\.(exe|msi|bat|cmd|ps1|scr|vbs|js|jar|zip|rar|7z|apk|dll|iso)$/i.test(d.filename);
          ctx.addNotice({
            key: 'dl', icon: 'download', text: `${d.filename} est téléchargé`, timeout: 9000,
            actions: [{ id: 'open', label: 'Ouvrir', primary: !risky }, { id: 'folder', label: 'Afficher' }, ...(risky ? [{ id: 'vt', label: 'Vérifier (VirusTotal)', primary: true }] : [])],
            onAction: (a) => { if (a === 'open') shell.openPath(d.path); else if (a === 'vt') checkVT(d); else shell.showItemInFolder(d.path); }
          });
        }
        persist(); ctx.pushState(); ctx.broadcastInternal();
      });
      ctx.pushState(); ctx.broadcastInternal();
    });
  }

  function summary() {
    const active = list.filter(d => d.state === 'progressing');
    const total = active.reduce((s, d) => s + (d.total || 0), 0);
    const rec = active.reduce((s, d) => s + d.received, 0);
    return { active: active.length, progress: total ? rec / total : (active.length ? -1 : 0), completed: completedCount, any: list.length > 0 };
  }

  // Ouvrir des dossiers de façon fiable sous Windows (avec repli sur l'Explorateur)
  async function openFolder(dir) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}
    const err = await shell.openPath(dir);
    if (err && process.platform === 'win32') { try { require('child_process').spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref(); } catch {} }
  }
  function showFile(d) {
    if (d && d.path && fs.existsSync(d.path)) shell.showItemInFolder(d.path);
    else openFolder(d && d.path ? path.dirname(d.path) : app.getPath('downloads'));
  }
  const view = () => list.map(d => ({ ...d, exists: d.state === 'completed' ? fs.existsSync(d.path) : true }));
  const act = {
    list: () => view(),
    open: (id) => { const d = list.find(x => x.id === id); if (d && fs.existsSync(d.path)) shell.openPath(d.path); else showFile(d); },
    show: (id) => showFile(list.find(x => x.id === id)),
    folder: () => openFolder(app.getPath('downloads')),
    cancel: (id) => { const it = items.get(id); if (it) it.cancel(); },
    pause: (id) => { const it = items.get(id); if (it) { it.isPaused() ? it.resume() : it.pause(); } },
    vt: (id) => { const d = list.find(x => x.id === id); if (d) checkVT(d); }
  };

  function registerIpc(ipcMain) {
    const guard = (fn) => (e, ...a) => (ctx.isInternal(e) ? fn(...a) : null);
    ipcMain.handle('in:dl-vt', guard(act.vt));
    ipcMain.handle('in:dl-list', guard(act.list));
    ipcMain.handle('in:dl-open', guard(act.open));
    ipcMain.handle('in:dl-show', guard(act.show));
    ipcMain.handle('in:dl-folder', guard(act.folder));
    ipcMain.handle('in:dl-cancel', guard(act.cancel));
    ipcMain.handle('in:dl-pause', guard(act.pause));
    ipcMain.handle('in:dl-retry', guard((id) => {
      const d = list.find(x => x.id === id);
      if (d && ctx.win) { list = list.filter(x => x.id !== id); ctx.win.webContents.downloadURL(d.url); }
    }));
    ipcMain.handle('in:dl-remove', guard((id) => { list = list.filter(x => x.id !== id || x.state === 'progressing'); persist(); ctx.pushState(); }));
    ipcMain.handle('in:dl-clear', guard(() => { list = list.filter(x => x.state === 'progressing'); persist(); ctx.pushState(); }));
  }

  return { setup, summary, registerIpc, act };
};
