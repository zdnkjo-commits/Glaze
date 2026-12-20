'use strict';
// Statistiques : temps passé par site, pubs bloquées par jour, mémoire économisée par la mise en veille.
// Tout reste sur ton PC (stats.json dans le dossier de GoyNav).
const { powerMonitor } = require('electron');

const TICK = 5; // secondes
const KEEP_DAYS = 60;

module.exports = (ctx) => {
  let data = null; // { days: { 'AAAA-MM-JJ': { time: { host: s }, blocked, savedMB, sleeps } } }
  let dirty = false;

  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function load() { if (!data) { data = ctx.readJSON('stats.json', null) || { days: {}, since: Date.now() }; if (!data.days) data.days = {}; } return data; }
  function today() {
    load();
    const k = dayKey();
    if (!data.days[k]) {
      data.days[k] = { time: {}, blocked: 0, savedMB: 0, sleeps: 0 };
      const keys = Object.keys(data.days).sort();
      while (keys.length > KEEP_DAYS) delete data.days[keys.shift()];
    }
    return data.days[k];
  }
  function save(now) { if (dirty || now) { ctx.writeJSON('stats.json', data, now); dirty = false; } }
  const hostOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.hostname.replace(/^www\./, '') : null; } catch { return null; } };

  function tick() {
    const win = ctx.win;
    if (!win || win.isDestroyed() || !ctx.settings) return;
    const t = ctx.tabs.find(x => x.id === ctx.activeId);
    if (!t || !t.view) return;
    const host = hostOf(t.url);
    if (!host) return;
    let idle = 0; try { idle = powerMonitor.getSystemIdleTime(); } catch {}
    const watching = t.audible; // une vidéo qui joue compte même sans toucher la souris
    const looking = win.isFocused() && !win.isMinimized() && idle < 90;
    if (!looking && !watching) return;
    const d = today();
    d.time[host] = (d.time[host] || 0) + TICK;
    dirty = true;
  }

  function blocked() { today().blocked++; dirty = true; }
  function saved(mb) { const d = today(); d.savedMB += Math.max(0, Math.round(mb)); d.sleeps++; dirty = true; }

  function summary(range) {
    load();
    const n = range === 'today' ? 1 : range === 'month' ? 30 : 7;
    const days = [];
    for (let i = n - 1; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push(dayKey(d)); }
    const time = {}; let blockedSum = 0, savedSum = 0, sleeps = 0;
    const perDay = [];
    for (const k of days) {
      const d = data.days[k] || { time: {}, blocked: 0, savedMB: 0, sleeps: 0 };
      let dayTime = 0;
      for (const [h, s] of Object.entries(d.time)) { time[h] = (time[h] || 0) + s; dayTime += s; }
      blockedSum += d.blocked; savedSum += d.savedMB; sleeps += d.sleeps;
      perDay.push({ day: k, blocked: d.blocked, time: dayTime, savedMB: d.savedMB });
    }
    // la semaine en cours pour le graphique, quel que soit l'intervalle choisi
    const week = [];
    for (let i = 6; i >= 0; i--) { const dt = new Date(); dt.setDate(dt.getDate() - i); const k = dayKey(dt); const d = data.days[k] || {}; week.push({ day: k, blocked: d.blocked || 0, time: Object.values(d.time || {}).reduce((a, b) => a + b, 0), savedMB: d.savedMB || 0 }); }
    const sites = Object.entries(time).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([host, s]) => ({ host, seconds: s }));
    return { range, sites, totalTime: Object.values(time).reduce((a, b) => a + b, 0), blocked: blockedSum, savedMB: savedSum, sleeps, perDay, week, since: data.since };
  }

  function start() {
    setInterval(tick, TICK * 1000);
    setInterval(() => save(false), 30000);
  }

  function registerIpc(ipcMain) {
    ipcMain.handle('in:stats', (e, range) => (ctx.isInternal(e) ? summary(range) : null));
    ipcMain.handle('in:stats-reset', (e) => { if (!ctx.isInternal(e)) return; data = { days: {}, since: Date.now() }; save(true); });
  }

  return { start, blocked, saved, registerIpc, flush: () => { if (data) save(true); } };
};
