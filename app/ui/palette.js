'use strict';
const $ = (id) => document.getElementById(id);
const ACTIONS = [
  ['newtab', 'Nouvel onglet', 'Ctrl+T', 'onglet nouveau'], ['game', 'Mode jeu (activer / couper)', 'Ctrl+Maj+G', 'jeu gaming gamer performance'],
  ['split', 'Écran partagé (activer / quitter)', 'Ctrl+Maj+S', 'split diviser deux côte'], ['newcat', 'Nouvelle catégorie', '', 'catégorie groupe'],
  ['sleepall', 'Mettre en veille tous les onglets de fond', '', 'veille mémoire ram libérer'], ['reopen', 'Rouvrir l\'onglet fermé', 'Ctrl+Maj+T', 'restaurer annuler'],
  ['sync', 'Synchroniser avec mes autres PC', '', 'sync synchronisation onedrive favoris autre pc'], ['brainrot', 'Mode Brainrot (gameplay à côté de la page)', '', 'subway surfers minecraft parkour tiktok video'], ['panic', 'Bouton panique : fermer Glaze', 'Ctrl+Maj+Q', 'panique fermer cacher'], ['vpn', 'VPN (bêta)', '', 'proxy vpn ip confidentialité'], ['overlay', 'Ouvrir cette page en overlay par-dessus les jeux', 'Alt+Maj+O', 'jeu game overlay guide fenêtre dessus'], ['pip', 'Lecteur flottant', 'Ctrl+Maj+P', 'vidéo pip picture'], ['theme', 'Changer de thème (sombre / clair)', '', 'thème dark light nuit'],
  ['history', 'Historique', 'Ctrl+H', ''], ['downloads', 'Téléchargements', 'Ctrl+J', ''], ['bookmarks', 'Favoris', '', 'marque-pages'],
  ['reader', 'Mode lecture (+ lecture à voix haute)', 'F9', 'lire article reader voix audio'], ['translate', 'Traduire la page en français', '', 'traduction anglais langue'],
  ['shot', 'Capture d\'écran', 'Ctrl+Maj+X', 'screenshot image photo'], ['pin', 'Épingler / détacher l\'onglet', '', 'pin fixer'], ['mute', 'Couper / remettre le son de l\'onglet', '', 'muet audio son'],
  ['welcome', 'Revoir la présentation de Glaze', '', 'bienvenue tuto aide découvrir animation'],
  ['passwords', 'Mots de passe', '', 'identifiants'], ['stats', 'Statistiques', '', 'temps pubs'], ['settings', 'Paramètres', '', 'réglages options']
];
let D = null, items = [], sel = 0;
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
function score(text, q) {
  const t = norm(text); if (!q) return 1;
  const i = t.indexOf(q); if (i >= 0) return 100 - Math.min(i, 50) + (i === 0 ? 30 : 0);
  let k = 0; for (const ch of t) { if (ch === q[k]) k++; if (k === q.length) return 20; } // lettres dans l'ordre
  return 0;
}
function hl(text, q) {
  const s = String(text || ''); if (!q) return esc(s);
  const i = norm(s).indexOf(q); if (i < 0) return esc(s);
  return esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + q.length)) + '</mark>' + esc(s.slice(i + q.length));
}
function build() {
  const raw = $('q').value.trim(), q = norm(raw);
  const groups = [];
  const add = (name, arr, max) => { const r = arr.filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, max); if (r.length) groups.push([name, r]); };
  add('Onglets ouverts', D.tabs.map(t => ({ type: 'tab', id: t.id, title: t.title, sub: (t.cat ? t.cat + ' · ' : '') + (host(t.url) || 'Accueil') + (t.sleeping ? ' · en veille' : ''), url: t.url, tag: t.active ? 'actif' : '', s: Math.max(score(t.title, q), score(t.url, q)) })), q ? 5 : 6);
  if (q) add('Catégories', D.categories.map(c => ({ type: 'cat', id: c.id, title: c.name, sub: 'Aller à la catégorie', color: c.color, s: score(c.name, q) })), 3);
  add('Actions', ACTIONS.map(([id, label, key, kw]) => ({ type: 'action', id, title: label, sub: key, s: Math.max(score(label, q), score(kw, q) * 0.8) })), q ? 4 : 0);
  if (q) {
    add('Favoris', D.bookmarks.map(b => ({ type: 'url', url: b.url, title: b.title, sub: host(b.url), s: Math.max(score(b.title, q), score(b.url, q)) })), 5);
    const seen = new Set();
    const hist = [];
    for (const h of D.history) { if (seen.has(h.url)) continue; seen.add(h.url); hist.push({ type: 'url', url: h.url, title: h.title, sub: host(h.url), s: Math.max(score(h.title, q), score(h.url, q)) }); if (hist.length > 1500) break; }
    add('Historique', hist, 6);
    const looksUrl = /^[^\s]+\.[a-z]{2,}(\/.*)?$/i.test(raw);
    groups.push([looksUrl ? 'Aller à' : 'Web', [{ type: looksUrl ? 'url' : 'search', url: raw, q: raw, title: looksUrl ? raw : `Rechercher « ${raw} »`, sub: looksUrl ? 'Ouvrir le site' : (D.search === 'duckduckgo' ? 'DuckDuckGo' : D.search === 'bing' ? 'Bing' : 'Google'), s: 1, web: true }]]);
  }
  items = []; let html = '';
  for (const [name, arr] of groups) {
    html += `<div class="grp">${esc(name)}</div>`;
    for (const it of arr) {
      const n = items.push(it) - 1;
      const icon = it.type === 'tab' || it.type === 'url' ? (it.url && /^https?:/.test(it.url) ? `<img alt="" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(host(it.url))}&sz=32">` : 'G')
        : it.type === 'cat' ? `<span style="width:10px;height:10px;border-radius:50%;background:${esc(it.color)}"></span>`
        : it.type === 'search' ? '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>'
        : '<svg viewBox="0 0 24 24"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>';
      html += `<button class="it" role="option" data-i="${n}"><span class="ic">${icon}</span><span class="tx"><div class="t">${hl(it.title, q)}</div><div class="u">${esc(it.sub || '')}</div></span><span class="tag">${esc(it.tag || '')}</span></button>`;
    }
  }
  $('list').innerHTML = html || '<div class="empty">Rien trouvé.</div>';
  sel = items.length && items[0].type === 'tab' && items[0].tag === 'actif' && items.length > 1 && !q ? 1 : 0;
  mark();
}
function mark() {
  document.querySelectorAll('.it').forEach(el => { const on = Number(el.dataset.i) === sel; el.classList.toggle('sel', on); el.setAttribute('aria-selected', on); if (on) el.scrollIntoView({ block: 'nearest' }); });
}
function choose(i) { const it = items[i]; if (it) window.ov.pick(it); }
window.ov.onOpen((d) => {
  D = d;
  document.body.className = `theme-${d.theme || 'dark'}`;
  document.body.style.setProperty('--a', d.accent || '#6f9bff');
  build();
  requestAnimationFrame(() => document.body.classList.add('open'));
  $('q').focus();
});
$('q').addEventListener('input', build);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || (e.ctrlKey && e.key.toLowerCase() === 'k')) { e.preventDefault(); window.ov.close(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); mark(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
  else if (e.key === 'Enter') { e.preventDefault(); choose(sel); }
});
$('list').addEventListener('click', (e) => { const b = e.target.closest('.it'); if (b) choose(Number(b.dataset.i)); });
$('list').addEventListener('mousemove', (e) => { const b = e.target.closest('.it'); if (b && Number(b.dataset.i) !== sel) { sel = Number(b.dataset.i); mark(); } });
$('shade').addEventListener('mousedown', () => window.ov.close());
