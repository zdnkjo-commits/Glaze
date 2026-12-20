'use strict';
// Import depuis Chrome, Edge, Brave, Opera, Opera GX : favoris + historique
const path = require('path');
const fs = require('fs');
const os = require('os');

const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const ROAMING = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const SOURCES = [
  { id: 'chrome', name: 'Google Chrome', root: path.join(LOCAL, 'Google', 'Chrome', 'User Data') },
  { id: 'edge', name: 'Microsoft Edge', root: path.join(LOCAL, 'Microsoft', 'Edge', 'User Data') },
  { id: 'brave', name: 'Brave', root: path.join(LOCAL, 'BraveSoftware', 'Brave-Browser', 'User Data') },
  { id: 'opera', name: 'Opera', single: path.join(ROAMING, 'Opera Software', 'Opera Stable') },
  { id: 'operagx', name: 'Opera GX', single: path.join(ROAMING, 'Opera Software', 'Opera GX Stable') }
];

function detect() {
  const out = [];
  for (const s of SOURCES) {
    if (s.single) {
      if (fs.existsSync(path.join(s.single, 'Bookmarks')) || fs.existsSync(path.join(s.single, 'History'))) out.push({ key: `${s.id}|`, browser: s.name, profile: 'Profil principal' });
      continue;
    }
    if (!fs.existsSync(s.root)) continue;
    let names = {};
    try { names = JSON.parse(fs.readFileSync(path.join(s.root, 'Local State'), 'utf8')).profile.info_cache || {}; } catch {}
    let dirs = [];
    try { dirs = fs.readdirSync(s.root).filter(d => d === 'Default' || /^Profile \d+$/.test(d)); } catch {}
    for (const d of dirs) {
      if (!fs.existsSync(path.join(s.root, d, 'Bookmarks')) && !fs.existsSync(path.join(s.root, d, 'History'))) continue;
      out.push({ key: `${s.id}|${d}`, browser: s.name, profile: (names[d] && names[d].name) || d });
    }
  }
  return out;
}

function dirFor(key) {
  const [id, d] = String(key).split('|');
  const s = SOURCES.find(x => x.id === id);
  if (!s) return null;
  if (s.single) return s.single;
  if (!/^(Default|Profile \d+)$/.test(d)) return null;
  return path.join(s.root, d);
}

function flatten(node, out, folder) {
  if (!node) return;
  if (node.type === 'url' && /^https?:/i.test(node.url)) out.push({ url: node.url, title: node.name || node.url, folder });
  for (const c of node.children || []) flatten(c, out, node.type === 'folder' ? node.name : folder);
}

module.exports = (ctx) => {
  async function importBookmarks(dir) {
    const file = path.join(dir, 'Bookmarks');
    if (!fs.existsSync(file)) return 0;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = [];
    for (const r of ['bookmark_bar', 'other', 'synced']) flatten(data.roots && data.roots[r], list, '');
    const have = new Set(ctx.bookmarks.map(b => b.url));
    let n = 0;
    for (const b of list) {
      if (have.has(b.url)) continue;
      have.add(b.url);
      ctx.bookmarks.push({ url: b.url, title: b.title, folder: b.folder || 'Importés', time: Date.now(), home: false, imported: true });
      n++;
    }
    ctx.writeJSON('bookmarks.json', ctx.bookmarks);
    return n;
  }

  async function importHistory(dir) {
    const file = path.join(dir, 'History');
    if (!fs.existsSync(file)) return 0;
    const tmp = path.join(os.tmpdir(), `goynav-history-${Date.now()}.db`);
    try { fs.copyFileSync(file, tmp); }
    catch { throw new Error('Ferme complètement le navigateur d\'origine (il verrouille son historique), puis réessaie.'); }
    try {
      const initSqlJs = require('sql.js');
      const SQL = await initSqlJs({ locateFile: () => require.resolve('sql.js/dist/sql-wasm.wasm') });
      const db = new SQL.Database(fs.readFileSync(tmp));
      const res = db.exec('SELECT url, title, last_visit_time FROM urls WHERE hidden = 0 ORDER BY last_visit_time DESC LIMIT 4000');
      db.close();
      const rows = res[0] ? res[0].values : [];
      const seen = new Set(ctx.history.map(h => h.url + '|' + Math.round(h.time / 60000)));
      let n = 0;
      for (const [url, title, t] of rows) {
        if (!/^https?:/i.test(url)) continue;
        const time = Math.round(Number(t) / 1000 - 11644473600000); // horloge Chrome -> ms Unix
        if (!(time > 0)) continue;
        const k = url + '|' + Math.round(time / 60000);
        if (seen.has(k)) continue;
        seen.add(k);
        ctx.history.push({ url, title: title || url, time, imported: true });
        n++;
      }
      ctx.history.sort((a, b) => b.time - a.time);
      if (ctx.history.length > 5000) ctx.history.length = 5000;
      ctx.writeJSON('history.json', ctx.history);
      return n;
    } finally { try { fs.unlinkSync(tmp); } catch {} }
  }

  function registerIpc(ipcMain) {
    ipcMain.handle('in:import-detect', (e) => (ctx.isInternal(e) ? detect() : null));
    ipcMain.handle('in:import-run', async (e, key, what) => {
      if (!ctx.isInternal(e)) return null;
      const dir = dirFor(key);
      if (!dir) return { error: 'Profil introuvable.' };
      const out = { bookmarks: 0, history: 0, errors: [] };
      if (what.bookmarks) { try { out.bookmarks = await importBookmarks(dir); } catch (err) { out.errors.push('Favoris : ' + err.message); } }
      if (what.history) { try { out.history = await importHistory(dir); } catch (err) { out.errors.push('Historique : ' + err.message); } }
      ctx.broadcastInternal(); ctx.pushState();
      return out;
    });
  }
  return { registerIpc };
};
