'use strict';
const $ = (id) => document.getElementById(id);
const ZZ = '<svg viewBox="0 0 24 24"><path d="M4 7h6l-6 8h6M14 4h6l-6 8h6"/></svg>';
const X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
let last = null;

function level(mb) { return mb >= 500 ? 'hot' : mb >= 250 ? 'warm' : ''; }
function fmt(mb) { return mb >= 1000 ? (mb / 1024).toFixed(1).replace('.', ',') + ' Go' : mb + ' Mo'; }

function rowFor(it, max) {
  const el = document.createElement('div');
  el.className = 'it';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  const tags = [];
  if (it.active) tags.push('<span class="tag">actif</span>');
  if (it.sleeping) tags.push('<span class="tag">en veille</span>');
  if (it.audible) tags.push('<span class="tag">son</span>');
  const lv = level(it.mem);
  const meta = it.sleeping ? '0 Mo · se recharge au clic' : `Processeur ${String(it.cpu).replace('.', ',')} %`;
  el.innerHTML = `<span class="ic"></span><div class="tx"><div class="tt">${Aero.esc(it.title)}${tags.join('')}</div><div class="meta">${meta}</div></div>
    <span class="mem ${lv}">${it.sleeping ? '—' : fmt(it.mem)}</span>
    ${it.kind === 'tab' ? `<button class="bt" data-a="sleep" aria-label="Mettre en veille" title="Mettre en veille" ${it.active || it.sleeping ? 'disabled' : ''}>${ZZ}</button>` : ''}
    <button class="bt kill" data-a="close" aria-label="Fermer ${Aero.esc(it.title)}" title="Fermer">${X}</button>
    <div class="bar"><i class="${lv}" style="width:${max ? Math.max(2, it.mem / max * 100) : 0}%"></i></div>`;
  const ic = el.querySelector('.ic');
  ic.textContent = (it.title || '?')[0].toUpperCase();
  const src = (it.favicon && /^(https:|data:)/.test(it.favicon) ? it.favicon : null) || (it.url && it.url.startsWith('http') ? Aero.icon(it.url) : null);
  if (src) { const img = new Image(); img.alt = ''; img.onload = () => { ic.textContent = ''; ic.appendChild(img); }; img.src = src; }
  const act = async (a) => {
    if (a === 'close') {
      el.classList.add('gone');
      setTimeout(async () => { it.kind === 'tab' ? await window.aerogel.closeTab(it.id) : await window.aerogel.closePanel(it.id); refresh(); }, 220);
    } else if (a === 'sleep') { await window.aerogel.sleepTab(it.id); refresh(); }
    else if (it.kind === 'tab') { await window.aerogel.activateTab(it.id); }
  };
  el.addEventListener('click', (e) => { const b = e.target.closest('.bt'); act(b ? b.dataset.a : 'open'); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) act('open'); });
  return el;
}

async function refresh() {
  const d = await window.aerogel.usage();
  if (!d) return;
  last = d;
  $('total').innerHTML = `${d.total.toLocaleString('fr-FR')} <small>Mo</small>`;
  const pages = Math.max(0, d.total - d.engine);
  $('sPages').style.width = (d.total ? pages / d.total * 100 : 0) + '%';
  $('sEngine').style.width = (d.total ? d.engine / d.total * 100 : 0) + '%';
  $('lPages').textContent = `Pages ${fmt(pages)}`;
  $('lEngine').textContent = `Moteur ${fmt(d.engine)}`;
  const max = Math.max(1, ...d.items.map(i => i.mem));
  const list = $('list');
  list.textContent = '';
  d.items.forEach(it => list.appendChild(rowFor(it, max)));
  const top = d.items.find(i => !i.active && !i.sleeping && i.mem > 0);
  $('killTop').disabled = !top;
  $('killTop').textContent = top ? `Fermer « ${top.title.slice(0, 14)}${top.title.length > 14 ? '…' : ''} »` : 'Rien à fermer';
}

$('sleepAll').onclick = async () => { await window.aerogel.sleepAll(); setTimeout(refresh, 300); };
$('killTop').onclick = async () => {
  const top = last && last.items.find(i => !i.active && !i.sleeping && i.mem > 0);
  if (!top) return;
  top.kind === 'tab' ? await window.aerogel.closeTab(top.id) : await window.aerogel.closePanel(top.id);
  setTimeout(refresh, 300);
};

Aero.load().then(refresh);
window.aerogel.onUpdate(() => Aero.load());
Aero.every(2000, refresh);
