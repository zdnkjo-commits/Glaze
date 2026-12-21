'use strict';
const $ = (id) => document.getElementById(id);
window.det.onState((s) => {
  document.body.className = s.theme === 'light' ? 'light' : 'dark';
  $('t').textContent = s.title || ''; $('u').textContent = (s.url || '').replace(/^https?:\/\/(www\.)?/, '');
  document.title = (s.title || 'Glaze') + ' – Glaze';
  $('b').disabled = !s.canBack; $('f').disabled = !s.canForward;
  if (s.favicon) { $('fav').src = s.favicon; $('fav').hidden = false; } else $('fav').hidden = true;
});
for (const [id, c] of [['b', 'back'], ['f', 'forward'], ['r', 'reload'], ['att', 'attach'], ['min', 'min'], ['max', 'max'], ['x', 'close']]) $(id).onclick = () => window.det.cmd(c);
document.querySelector('.bar').addEventListener('dblclick', (e) => { if (!e.target.closest('button,.url')) window.det.cmd('max'); });
