'use strict';
// Limiteurs façon Opera GX : RAM, processeur, réseau
const { app, session } = require('electron');
const os = require('os');

module.exports = (ctx) => {
  const hist = { ram: [], cpu: [] };   // 60 dernières mesures
  let cpuOverTicks = 0;
  let active = { ram: false, cpu: false, net: false };
  let floor = 0; // mémoire minimale atteinte quand tout ce qui pouvait l'être est libéré
  let lowered = new Set();

  function sample() {
    const metrics = ctx.appMetrics();
    const ram = Math.round(metrics.reduce((s, m) => s + (m.memory ? m.memory.workingSetSize : 0), 0) / 1024);
    const cores = os.cpus().length || 1;
    // percentCPUUsage = % d'un cœur ; on ramène au processeur entier
    const cpu = Math.min(100, Math.round(metrics.reduce((s, m) => s + (m.cpu ? m.cpu.percentCPUUsage : 0), 0) / cores * 10) / 10);
    hist.ram.push(ram); hist.cpu.push(cpu);
    if (hist.ram.length > 60) { hist.ram.shift(); hist.cpu.shift(); }
    return { metrics, ram, cpu };
  }

  function candidates() {
    // onglets en arrière-plan, du plus ancien au plus récent, sans son
    return ctx.tabs.filter(t => t.id !== ctx.activeId && !t.sleeping && t.view && !t.view.webContents.isCurrentlyAudible())
      .sort((a, b) => a.lastActive - b.lastActive);
  }

  function tick() {
    const s = ctx.settings;
    if (!s) return;
    const { metrics, ram, cpu } = sample();
    const game = s.gameMode;

    // --- RAM : au-dessus de la limite, on endort les onglets les plus anciens ---
    const ramLimit = s.ramLimitOn ? s.ramLimitMB : (game ? Math.max(1024, Math.round(os.totalmem() / 1048576 * 0.15)) : 0);
    active.ram = false;
    if (ramLimit && ram > ramLimit) {
      active.ram = true;
      // 1) onglets de fond, 2) onglet de réserve, 3) panneaux de la barre latérale (messageries en dernier)
      const c = candidates();
      let freed = false;
      if (c.length) { ctx.sleepTab(c[0]); freed = true; }
      else if (ctx.dropSpare && ctx.hasSpare && ctx.hasSpare()) { ctx.dropSpare(); freed = true; }
      else {
        const panels = Object.entries(ctx.panelViews).filter(([id, v]) => id !== ctx.openPanel && !['hottabs', 'limits'].includes(id) && !v.webContents.isCurrentlyAudible());
        panels.sort((a, b) => (/whatsapp|discord|messenger|telegram/.test(a[0]) ? 1 : 0) - (/whatsapp|discord|messenger|telegram/.test(b[0]) ? 1 : 0));
        if (panels.length) { ctx.destroyPanel(panels[0][0]); freed = true; }
      }
      if (freed) { floor = 0; ctx.pushState(); }
      else floor = ram; // plus rien à libérer : c'est le minimum avec l'onglet ouvert
    }

    // --- Processeur : au-dessus de la limite, on baisse la priorité de l'arrière-plan ---
    const cpuLimit = s.cpuLimitOn ? s.cpuLimitPct : (game ? 15 : 0);
    const activeTab = ctx.tabs.find(t => t.id === ctx.activeId);
    const activePid = activeTab && activeTab.view ? activeTab.view.webContents.getOSProcessId() : -1;
    if (cpuLimit && cpu > cpuLimit) cpuOverTicks++; else cpuOverTicks = Math.max(0, cpuOverTicks - 1);
    const shouldLimit = cpuLimit && cpuOverTicks >= 2;
    if (shouldLimit) {
      active.cpu = true;
      for (const m of metrics) {
        if (m.type === 'Browser' || m.pid === activePid) continue;
        if (!lowered.has(m.pid)) { try { os.setPriority(m.pid, os.constants.priority.PRIORITY_LOW); lowered.add(m.pid); } catch {} }
      }
      if (cpuOverTicks >= 6) { // surcharge qui dure : on endort l'onglet de fond le plus gourmand
        const byPid = new Map(metrics.map(m => [m.pid, m]));
        const c = candidates().map(t => ({ t, cpu: (byPid.get(t.view.webContents.getOSProcessId()) || { cpu: { percentCPUUsage: 0 } }).cpu.percentCPUUsage }))
          .sort((a, b) => b.cpu - a.cpu);
        if (c[0] && c[0].cpu > 5) { ctx.sleepTab(c[0].t); ctx.pushState(); }
        cpuOverTicks = 2;
      }
    } else if (active.cpu && cpuOverTicks === 0) {
      active.cpu = false;
      const pr = game ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL;
      for (const pid of lowered) { try { os.setPriority(pid, pr); } catch {} }
      lowered = new Set();
    }
    if (activePid > 0 && lowered.has(activePid)) { try { os.setPriority(activePid, os.constants.priority.PRIORITY_NORMAL); } catch {} lowered.delete(activePid); }
  }

  function apply() {
    const s = ctx.settings;
    if (!s) return;
    const mbps = s.netLimitOn ? s.netLimitMbps : 0;
    try {
      if (mbps > 0) {
        const bytes = Math.round(mbps * 1000 * 1000 / 8);
        session.defaultSession.enableNetworkEmulation({ latency: 0, downloadThroughput: bytes, uploadThroughput: bytes });
        active.net = true;
      } else { session.defaultSession.disableNetworkEmulation(); active.net = false; }
    } catch {}
  }

  function status() { return { ram: active.ram, cpu: active.cpu, net: active.net }; }

  function registerIpc(ipcMain) {
    ipcMain.handle('in:limits-stats', (e) => {
      if (!ctx.isInternal(e)) return null;
      return { ram: hist.ram, cpu: hist.cpu, totalRamMB: Math.round(os.totalmem() / 1048576), active: status(), settings: ctx.settings, floor };
    });
  }

  function start() { setInterval(tick, 2000); apply(); }
  return { start, apply, status, registerIpc };
};
