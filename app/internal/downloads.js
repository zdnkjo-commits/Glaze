'use strict';
const $ = (id) => document.getElementById(id);
const I = {
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>',
  retry: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>'
};
const EXT_COLORS = { pdf: '#ff5a5f', zip: '#f2a33a', rar: '#f2a33a', '7z': '#f2a33a', exe: '#6f9bff', msi: '#6f9bff', mp4: '#9b7bff', mkv: '#9b7bff', mp3: '#39d98a', png: '#2fd0e0', jpg: '#2fd0e0', jpeg: '#2fd0e0' };

async function draw() {
  await Aero.load();
  const list = await window.aerogel.dl.list();
  const box = $('list');
  if (!list.length) { box.innerHTML = '<div class="empty">Aucun téléchargement pour l\'instant.</div>'; return; }
  box.textContent = '';
  for (const d of list) {
    const ext = (d.filename.split('.').pop() || '').toLowerCase().slice(0, 4);
    const row = document.createElement('div');
    row.className = 'hrow';
    row.style.alignItems = 'flex-start';
    const pct = d.total ? Math.round(d.received / d.total * 100) : 0;
    let meta = '';
    if (d.state === 'progressing') meta = d.paused ? `En pause · ${Aero.size(d.received)} sur ${Aero.size(d.total)}` : `${Aero.size(d.received)} sur ${d.total ? Aero.size(d.total) : '?'} · ${Aero.size(d.speed)}/s`;
    else if (d.state === 'completed') meta = d.exists ? `${Aero.size(d.total || d.received)} · terminé` : 'Fichier supprimé ou déplacé';
    else if (d.state === 'cancelled') meta = 'Annulé';
    else meta = 'Interrompu';
    row.innerHTML = `<span class="ic" style="width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;flex:none;font-weight:800;font-size:11px;line-height:1;color:#fff;background:${EXT_COLORS[ext] || 'var(--accent)'}">${Aero.esc(ext.toUpperCase() || '?')}</span>
      <div style="flex:1;min-width:0"><div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${Aero.esc(d.filename)}</div>
      <div class="status" style="font-size:12px">${Aero.esc(meta)} · ${Aero.esc(Aero.host(d.url))}</div>
      ${d.state === 'progressing' ? `<div class="prog${d.total ? '' : ' ind'}"><i style="width:${pct}%"></i></div>` : ''}</div>
      <div class="acts" style="display:flex;gap:2px"></div>`;
    const acts = row.querySelector('.acts');
    const btn = (icon, label, fn) => { const b = document.createElement('button'); b.className = 'icbtn'; b.innerHTML = I[icon]; b.title = label; b.setAttribute('aria-label', label); b.onclick = async () => { await fn(); draw(); }; acts.appendChild(b); };
    if (d.state === 'progressing') { btn(d.paused ? 'play' : 'pause', d.paused ? 'Reprendre' : 'Pause', () => window.aerogel.dl.pause(d.id)); btn('x', 'Annuler', () => window.aerogel.dl.cancel(d.id)); }
    else {
      const tbtn = (text, label, fn, primary) => { const b = document.createElement('button'); b.className = 'btn' + (primary ? ' primary' : ''); b.style.cssText = 'height:32px;padding:0 12px;font-size:12.5px;margin-left:4px'; b.textContent = text; b.title = label; b.onclick = async (e) => { e.stopPropagation(); await fn(); draw(); }; acts.appendChild(b); };
      if (d.state === 'completed' && d.exists) {
        tbtn('Ouvrir', 'Ouvrir le fichier', () => window.aerogel.dl.open(d.id), true);
        tbtn('Dossier', 'Afficher le fichier dans son dossier', () => window.aerogel.dl.show(d.id));
        btn('shield', 'Vérifier avec VirusTotal', () => window.aerogel.dl.vt(d.id));
        row.style.cursor = 'pointer'; row.title = 'Clic pour ouvrir';
        row.onclick = (e) => { if (!e.target.closest('button')) window.aerogel.dl.open(d.id); };
      } else if (d.state === 'completed') tbtn('Dossier', 'Ouvrir le dossier Téléchargements', () => window.aerogel.dl.folder());
      if (d.state !== 'completed') btn('retry', 'Réessayer', () => window.aerogel.dl.retry(d.id));
      btn('x', 'Retirer de la liste', () => window.aerogel.dl.remove(d.id));
    }
    box.appendChild(row);
  }
}
$('folder').onclick = () => window.aerogel.dl.folder();
$('clear').onclick = async () => { await window.aerogel.dl.clear(); draw(); };
let t = 0;
window.aerogel.onUpdate(() => { const now = Date.now(); if (now - t > 400) { t = now; draw(); } });
Aero.every(1500, draw);
draw();
