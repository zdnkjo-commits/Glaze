'use strict';
const $ = (id) => document.getElementById(id);
const COL = { exe: '#ff7a59', msi: '#ff7a59', zip: '#f5b83d', rar: '#f5b83d', '7z': '#f5b83d', pdf: '#ff5a6e', mp4: '#9b7bff', mkv: '#9b7bff', mp3: '#39d98a', png: '#2fd0e0', jpg: '#2fd0e0', jpeg: '#2fd0e0' };
const I = {
  folder: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></svg>', play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};
const size = (b) => { if (!b) return '0 o'; const u = ['o', 'Ko', 'Mo', 'Go']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return (i ? b.toFixed(b < 10 ? 1 : 0) : b).toString().replace('.', ',') + ' ' + u[i]; };
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let first = true;
window.dlp.onData((d) => {
  document.body.className = (d.theme === 'light' ? 'light' : 'dark') + (first ? '' : ' on');
  document.body.style.setProperty('--a', d.accent || '#6f9bff');
  $('card').style.right = Math.max(8, d.right) + 'px';
  if (d.top) $('card').style.top = d.top + 'px';
  const box = $('list');
  const items = (d.items || []).slice().reverse().slice(0, 8);
  if (!items.length) box.innerHTML = '<div class="empty">Aucun téléchargement pour l\'instant.</div>';
  else {
    box.textContent = '';
    for (const it of items) {
      const ext = (it.filename.split('.').pop() || '').toLowerCase();
      const row = document.createElement('div'); row.className = 'row'; row.title = it.state === 'completed' ? 'Ouvrir' : '';
      const prog = it.state === 'progressing';
      const pct = it.total ? Math.round(it.received / it.total * 100) : 0;
      const sub = prog ? `${size(it.received)}${it.total ? ' / ' + size(it.total) : ''}${it.paused ? ' · en pause' : it.speed ? ' · ' + size(it.speed) + '/s' : ''}`
        : it.state === 'completed' ? (it.exists ? size(it.received || it.total) + ' · clic pour ouvrir' : 'Fichier déplacé ou supprimé') : it.state === 'cancelled' ? 'Annulé' : 'Interrompu';
      row.innerHTML = `<span class="ic" style="background:${COL[ext] || 'var(--a)'}">${esc(ext.slice(0, 4).toUpperCase() || '?')}</span>
        <div class="mid"><div class="name">${esc(it.filename)}</div><div class="sub">${esc(sub)}</div>${prog ? `<div class="bar"><i style="width:${it.total ? pct : 30}%"></i></div>` : ''}</div>`;
      const btn = (icon, label, fn) => { const b = document.createElement('button'); b.className = 'ib'; b.innerHTML = I[icon]; b.title = label; b.setAttribute('aria-label', label); b.onclick = (e) => { e.stopPropagation(); fn(); }; row.appendChild(b); };
      if (prog) { btn(it.paused ? 'play' : 'pause', it.paused ? 'Reprendre' : 'Pause', () => window.dlp.act('pause', it.id)); btn('x', 'Annuler', () => window.dlp.act('cancel', it.id)); }
      else btn('folder', 'Afficher dans le dossier', () => window.dlp.act('show', it.id));
      if (it.state === 'completed') row.onclick = () => window.dlp.act('open', it.id);
      box.appendChild(row);
    }
  }
  if (first) { first = false; requestAnimationFrame(() => document.body.classList.add('on')); }
});
$('shade').onclick = () => window.dlp.close();
$('x').onclick = () => window.dlp.close();
$('folder').onclick = () => window.dlp.act('folder');
$('more').onclick = () => window.dlp.act('more');
addEventListener('keydown', (e) => { if (e.key === 'Escape') window.dlp.close(); });
