'use strict';
const list = document.getElementById('list');
const filter = document.getElementById('f');
const X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
let items = [];

function dayLabel(t) {
  const d = new Date(t), now = new Date();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Aujourd'hui";
  if (d.toDateString() === y.toDateString()) return 'Hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

function draw() {
  const q = filter.value.trim().toLowerCase();
  const rows = items.filter(h => !q || (h.title + ' ' + h.url).toLowerCase().includes(q));
  if (!rows.length) { list.innerHTML = `<div class="empty">${q ? 'Aucun résultat.' : 'Ton historique est vide.'}</div>`; return; }
  let html = '', last = '';
  for (const h of rows) {
    const day = dayLabel(h.time);
    if (day !== last) { html += `<div class="day">${Aero.esc(day)}</div>`; last = day; }
    const t = new Date(h.time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    html += `<div class="hrow"><span class="t">${t}</span><a href="${Aero.esc(h.url)}"><span>${Aero.esc(h.title || h.url)}</span><em>${Aero.esc(Aero.host(h.url))}</em></a><button class="del" data-time="${h.time}" aria-label="Supprimer de l'historique">${X}</button></div>`;
  }
  list.innerHTML = html;
}

list.addEventListener('click', async (e) => {
  const b = e.target.closest('.del');
  if (!b) return;
  const time = Number(b.dataset.time);
  await window.aerogel.removeHistory(time);
  items = items.filter(h => h.time !== time);
  draw();
});
filter.addEventListener('input', draw);
document.getElementById('clear').onclick = async () => {
  if (!await window.aerogel.confirm({ icon: 'trash', title: 'Effacer tout l\'historique ?', message: 'L\'historique et le cache seront supprimés. Tes favoris et mots de passe ne bougent pas.', ok: 'Tout effacer', danger: true })) return;
  await window.aerogel.clearHistory();
  items = []; draw();
};

async function load() { const d = await Aero.load(); items = d.history; draw(); }
window.aerogel.onUpdate(load);
load();
