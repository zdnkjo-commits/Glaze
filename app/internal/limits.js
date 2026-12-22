'use strict';
const $ = (id) => document.getElementById(id);
const FMT = { ramLimitMB: (v) => (v >= 1024 ? (v / 1024).toFixed(1).replace('.', ',') + ' Go' : v + ' Mo'), cpuLimitPct: (v) => v + ' %', netLimitMbps: (v) => v + ' Mb/s' };
function graph(canvas, values, max, limit, on) {
  const c = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  c.clearRect(0, 0, W, H);
  c.strokeStyle = 'rgba(128,140,170,.18)'; c.lineWidth = 1;
  for (let i = 1; i < 4; i++) { const y = Math.round(H * i / 4) + .5; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  const cs = getComputedStyle(document.body);
  const acc = cs.getPropertyValue('--accent').trim() || '#6f9bff';
  const n = 60, step = W / (n - 1);
  const pts = values.slice(-n);
  const off = n - pts.length;
  c.beginPath();
  pts.forEach((v, i) => { const x = (i + off) * step, y = H - 4 - (Math.min(v, max) / max) * (H - 8); i ? c.lineTo(x, y) : c.moveTo(x, y); });
  c.strokeStyle = acc; c.lineWidth = 2; c.stroke();
  if (pts.length) { c.lineTo(W, H); c.lineTo(off * step, H); c.closePath(); c.globalAlpha = .18; c.fillStyle = acc; c.fill(); c.globalAlpha = 1; }
  if (on && limit) { const y = H - 4 - (Math.min(limit, max) / max) * (H - 8); c.setLineDash([4, 4]); c.strokeStyle = '#ffb454'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); c.setLineDash([]); }
}
async function tick() {
  const d = await window.aerogel.limitsStats();
  if (!d) return;
  const s = d.settings;
  const ramR = $('ramR');
  ramR.max = Math.max(1024, Math.round(d.totalRamMB * 0.75 / 128) * 128);
  document.querySelectorAll('.switch').forEach(x => x.setAttribute('aria-checked', s[x.dataset.key] ? 'true' : 'false'));
  document.querySelectorAll('input[type=range]').forEach(r => { if (document.activeElement !== r) r.value = s[r.dataset.key]; r.nextElementSibling.textContent = FMT[r.dataset.key](Number(r.value)); });
  const ram = d.ram[d.ram.length - 1] || 0, cpu = d.cpu[d.cpu.length - 1] || 0;
  $('ramNow').innerHTML = `${FMT.ramLimitMB(ram)} utilisés` + (d.active.ram ? ' · <b style="color:#ffb454">limitation active</b>' : '');
  if (s.ramLimitOn && d.floor && d.floor > s.ramLimitMB) $('ramNow').innerHTML += `<br><span style="color:#ffb454">Impossible de descendre sous ≈ ${FMT.ramLimitMB(Math.ceil(d.floor / 50) * 50)} : tous les onglets de fond sont déjà en veille. Le reste sert à l'onglet ouvert et au moteur (affichage, carte graphique, réseau). Ferme ou mets en veille l'onglet ouvert pour libérer plus.</span>`;
  $('cpuNow').innerHTML = `${String(cpu).replace('.', ',')} % du processeur` + (d.active.cpu ? ' · <b style="color:#ffb454">limitation active</b>' : '');
  $('netNow').innerHTML = d.active.net ? `<b style="color:#ffb454">Limité à ${FMT.netLimitMbps(s.netLimitMbps)}</b>` : 'Pratique pendant un téléchargement de jeu.';
  graph($('gRam'), d.ram, Math.max(s.ramLimitMB * 1.3, ...d.ram, 512), s.ramLimitMB, s.ramLimitOn);
  graph($('gCpu'), d.cpu, Math.max(100, ...d.cpu), s.cpuLimitPct, s.cpuLimitOn);
}
document.querySelectorAll('.switch').forEach(x => x.addEventListener('click', async () => { await window.aerogel.set({ [x.dataset.key]: x.getAttribute('aria-checked') !== 'true' }); tick(); }));
document.querySelectorAll('input[type=range]').forEach(r => {
  r.addEventListener('input', () => { r.nextElementSibling.textContent = FMT[r.dataset.key](Number(r.value)); });
  r.addEventListener('change', () => window.aerogel.set({ [r.dataset.key]: Number(r.value) }));
});
Aero.load().then(tick);
window.aerogel.onUpdate(() => Aero.load());
Aero.every(2000, tick);
