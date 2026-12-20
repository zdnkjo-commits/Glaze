'use strict';
const $ = (id) => document.getElementById(id);
function place() { // la barre se pose juste au-dessus de la page d'aperçu (calcul identique au processeur principal)
  const w = innerWidth, h = innerHeight, pw = Math.min(1100, Math.round(w * 0.82)), ph = Math.round(h * 0.8);
  const top = Math.round((h - ph) / 2);
  const bar = $('bar'); bar.style.top = (top - 22) + 'px'; bar.style.width = pw + 'px';
}
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
window.ov.onOpen((d) => {
  document.body.className = `theme-${d.theme || 'dark'}`;
  document.body.style.setProperty('--a', d.accent || '#6f9bff');
  $('u').textContent = host(d.url);
  place();
  requestAnimationFrame(() => document.body.classList.add('open'));
  $('open').focus();
});
window.ov.onUrl((u) => { $('u').textContent = host(u); });
window.ov.onTitle((t) => { $('t').textContent = t; });
addEventListener('resize', place);
$('open').onclick = () => window.ov.openPeek();
$('x').onclick = () => window.ov.close();
$('shade').addEventListener('mousedown', () => window.ov.close());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.ov.close(); });
