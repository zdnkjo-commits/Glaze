'use strict';
const $ = (id) => document.getElementById(id);
let st = {};
window.ovl.onState((s) => {
  st = s;
  $('t').textContent = s.through ? `Clics vers le jeu · ${s.keyThrough} pour reprendre` : (s.title || 'Overlay');
  $('bar').classList.toggle('through', !!s.through);
  $('thr').classList.toggle('on', !!s.through);
  if (document.activeElement !== $('op')) $('op').value = Math.round((s.opacity || 0.92) * 100);
});
$('op').addEventListener('input', () => window.ovl.opacity(Number($('op').value) / 100));
$('thr').onclick = () => window.ovl.through();
$('tab').onclick = () => window.ovl.tab();
$('hide').onclick = () => window.ovl.hide();
$('x').onclick = () => window.ovl.close();
$('back').onclick = () => window.ovl.back();
