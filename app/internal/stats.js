'use strict';
const $ = (id) => document.getElementById(id);
let range = 'week';
const DAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
function dur(s) {
  if (s < 60) return s + ' s';
  const m = Math.round(s / 60);
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  return `${h} h${r ? ' ' + String(r).padStart(2, '0') : ''}`;
}
function mem(mb) { return mb >= 1024 ? (mb / 1024).toFixed(1).replace('.', ',') + ' Go' : mb + ' Mo'; }
function bars(el, list, key, fmt) {
  const max = Math.max(1, ...list.map(d => d[key]));
  el.innerHTML = list.map(d => {
    const dt = new Date(d.day + 'T12:00');
    return `<div class="bar" title="${Aero.esc(fmt(d[key]))}"><small>${d[key] ? Aero.esc(fmt(d[key])) : ''}</small><i style="height:${Math.max(2, d[key] / max * 100)}%"></i><em>${DAYS[dt.getDay()]}</em></div>`;
  }).join('');
}
async function draw() {
  await Aero.load();
  const d = await window.aerogel.stats(range);
  if (!d) return;
  $('kTime').textContent = dur(d.totalTime);
  $('kBlocked').textContent = d.blocked.toLocaleString('fr-FR');
  $('kSaved').textContent = mem(d.savedMB);
  $('kSleeps').textContent = d.sleeps.toLocaleString('fr-FR');
  bars($('bars'), d.week, 'blocked', (v) => v.toLocaleString('fr-FR'));
  bars($('tbars'), d.week, 'time', dur);
  const max = Math.max(1, ...d.sites.map(s => s.seconds));
  $('sites').innerHTML = d.sites.length ? d.sites.map(s => `<div class="site"><img src="${Aero.esc(Aero.icon('https://' + s.host))}" alt="" width="18" height="18" style="border-radius:5px"><span class="nm">${Aero.esc(s.host)}</span><span class="t">${dur(s.seconds)}</span><div class="track"><i style="width:${s.seconds / max * 100}%"></i></div></div>`).join('')
    : '<div class="empty">Pas encore de données : navigue un peu et reviens ici.</div>';
}
$('range').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  range = b.dataset.v;
  $('range').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
  draw();
});
$('reset').onclick = async () => {
  if (await window.aerogel.confirm({ icon: 'trash', title: 'Remettre les statistiques à zéro ?', message: 'Le temps passé, les pubs bloquées et la mémoire économisée seront effacés.', ok: 'Remettre à zéro', danger: true })) { await window.aerogel.statsReset(); draw(); }
};
window.aerogel.onUpdate(() => Aero.load());
setInterval(draw, 15000);
draw();
