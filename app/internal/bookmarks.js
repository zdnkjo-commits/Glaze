'use strict';
const $ = (id) => document.getElementById(id);
const PIN = '<svg viewBox="0 0 24 24"><path d="M12 17v5M8 3h8l-1 7 3 3H6l3-3z"/></svg>';
const X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
let items = [];
function draw() {
  const q = $('f').value.trim().toLowerCase();
  const rows = items.filter(b => !q || (b.title + ' ' + b.url + ' ' + (b.folder || '')).toLowerCase().includes(q));
  const box = $('list');
  if (!rows.length) { box.innerHTML = `<div class="empty">${q ? 'Aucun résultat.' : 'Pas encore de favoris. Clique sur l\'étoile dans la barre d\'adresse.'}</div>`; return; }
  const groups = {};
  for (const b of rows) (groups[b.folder || (b.imported ? 'Importés' : 'Mes favoris')] ||= []).push(b);
  let html = '';
  for (const [g, list] of Object.entries(groups)) {
    html += `<div class="day">${Aero.esc(g)}</div>`;
    for (const b of list) {
      html += `<div class="hrow"><img src="${Aero.esc(Aero.icon(b.url))}" alt="" width="16" height="16" style="border-radius:4px;flex:none"><a href="${Aero.esc(b.url)}"><span>${Aero.esc(b.title)}</span><em>${Aero.esc(Aero.host(b.url))}</em></a>
        <button class="icbtn pin" data-u="${Aero.esc(b.url)}" aria-pressed="${b.home !== false}" title="${b.home !== false ? 'Retirer de l\'accueil' : 'Épingler sur l\'accueil'}" style="${b.home !== false ? 'color:var(--accent)' : ''}">${PIN}</button>
        <button class="icbtn del" data-u="${Aero.esc(b.url)}" aria-label="Supprimer ${Aero.esc(b.title)}">${X}</button></div>`;
    }
  }
  box.innerHTML = html;
}
$('list').addEventListener('click', async (e) => {
  const p = e.target.closest('.pin'), d = e.target.closest('.del');
  if (p) { await window.aerogel.pinBookmark(p.dataset.u, p.getAttribute('aria-pressed') !== 'true'); load(); }
  if (d) { await window.aerogel.removeBookmark(d.dataset.u); load(); }
});
$('f').addEventListener('input', draw);
async function load() { const d = await Aero.load(); items = d.bookmarks; draw(); }
window.aerogel.onUpdate(load);
load();
