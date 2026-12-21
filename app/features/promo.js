'use strict';
// Codes promo automatiques : liste partagée (coupons.json sur GitHub) + codes que tu as tapés toi-même.
// Aucun lien d'affiliation n'est ajouté ni remplacé.
const { ipcMain, net } = require('electron');

module.exports = (ctx) => {
  const LIST_URL = 'https://raw.githubusercontent.com/zdnkjo-commits/Glaze/main/coupons.json';
  let remote = ctx.readJSON('promo-remote.json', { at: 0, list: {} });
  let mine = ctx.readJSON('promo-codes.json', {});
  let fetching = null;

  async function refresh() {
    if (Date.now() - (remote.at || 0) < 6 * 3600e3) return;
    if (fetching) return fetching;
    fetching = (async () => {
      try {
        const r = await net.fetch(LIST_URL, { headers: { 'Cache-Control': 'no-cache' } });
        if (!r.ok) return;
        const j = await r.json();
        const list = {};
        for (const [h, codes] of Object.entries(j || {})) {
          if (h.startsWith('_') || !Array.isArray(codes)) continue;
          list[h.toLowerCase().replace(/^www\./, '')] = codes.filter(c => typeof c === 'string' && /^[A-Za-z0-9_-]{2,40}$/.test(c)).slice(0, 40);
        }
        remote = { at: Date.now(), list }; ctx.writeJSON('promo-remote.json', remote);
      } catch {}
    })().finally(() => { fetching = null; });
    return fetching;
  }
  const keysFor = (host) => { const parts = String(host).toLowerCase().replace(/^www\./, '').split('.'); const out = []; for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join('.')); return out; };
  function codesFor(host) {
    const out = [];
    for (const k of keysFor(host)) for (const c of [...(mine[k] || []), ...(remote.list[k] || [])]) if (!out.some(x => x.toUpperCase() === c.toUpperCase())) out.push(c);
    return out.slice(0, 25);
  }
  const fromPage = (e) => { try { return e.senderFrame === e.sender.mainFrame && /^https?:/.test(e.senderFrame.url); } catch { return false; } };
  const hostOk = (e, host) => { try { return new URL(e.senderFrame.url).hostname === host; } catch { return false; } };

  function registerIpc() {
    ipcMain.handle('promo:codes', async (e, host) => {
      if (!fromPage(e) || !hostOk(e, host)) return { enabled: false, codes: [] };
      if (ctx.settings.promoCodes === false) return { enabled: false, codes: [] };
      await refresh();
      return { enabled: true, codes: codesFor(host) };
    });
    ipcMain.on('promo:typed', (e, d) => {
      if (!fromPage(e) || !d || !hostOk(e, d.host) || ctx.settings.promoCodes === false) return;
      const code = String(d.code || ''); if (!/^[A-Za-z0-9_-]{3,30}$/.test(code)) return;
      const k = keysFor(d.host)[0]; const list = mine[k] || [];
      if (list.some(x => x.toUpperCase() === code.toUpperCase())) return;
      mine[k] = [code, ...list].slice(0, 20);
      const hosts = Object.keys(mine); if (hosts.length > 300) delete mine[hosts[0]];
      ctx.writeJSON('promo-codes.json', mine);
    });
    ipcMain.on('promo:result', (e, d) => {
      if (!fromPage(e) || !d) return;
      const site = String(d.host || '').replace(/^www\./, '');
      if (d.code) {
        const euros = Number(d.saved) > 0 ? ` : ${Number(d.saved).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € d'économie` : '';
        ctx.addNotice({ key: 'promo', icon: 'star', timeout: 9000, text: `Code ${String(d.code).slice(0, 30)} appliqué sur ${site}${euros}` });
        try { ctx.addSavings && ctx.addSavings(Number(d.saved) || 0); } catch {}
      } else {
        ctx.addNotice({ key: 'promo', icon: 'info', timeout: 7000, text: d.noTotal ? `Glaze n'a pas trouvé le total du panier sur ${site} : vérifie le prix toi-même.` : `Aucun des ${Number(d.tried) || 0} codes connus ne marche sur ${site}.` });
      }
    });
  }
  return { registerIpc, refresh };
};
