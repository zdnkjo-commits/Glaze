'use strict';
const $ = (id) => document.getElementById(id);
const id = new URLSearchParams(location.search).get('id');
let data = null, theme = localStorage.getItem('gnReaderTheme') || null, size = Number(localStorage.getItem('gnReaderSize') || 19);
let rate = Number(localStorage.getItem('gnReaderRate') || 1);
let chunks = [], idx = 0, speaking = false, paused = false;

function applyLook() {
  const base = Aero.data ? Aero.data.settings.theme : 'dark';
  const th = theme || base;
  document.body.classList.remove('paper');
  document.body.classList.remove('theme-dark', 'theme-light');
  document.body.classList.add(th === 'paper' ? 'theme-light' : 'theme-' + th);
  if (th === 'paper') document.body.classList.add('paper');
  document.body.style.setProperty('--rs', size + 'px');
  document.querySelectorAll('[data-th]').forEach(b => b.setAttribute('aria-pressed', b.dataset.th === th ? 'true' : 'false'));
  $('rate').textContent = String(rate).replace('.', ',') + '×';
}
function voice() {
  const lang = (data && data.lang ? data.lang : 'fr').slice(0, 2).toLowerCase();
  const vs = speechSynthesis.getVoices();
  return vs.find(v => v.lang.toLowerCase().startsWith(lang) && /natural|online|neural/i.test(v.name)) || vs.find(v => v.lang.toLowerCase().startsWith(lang)) || null;
}
function buildChunks() {
  chunks = [...$('content').querySelectorAll('p, h1, h2, h3, h4, li, blockquote')].filter(el => el.innerText.trim().length > 1 && !el.querySelector('p, li'));
  if ($('title').innerText) chunks.unshift($('title'));
}
function speakNext() {
  document.querySelectorAll('.speaking').forEach(e => e.classList.remove('speaking'));
  if (!speaking || idx >= chunks.length) { stop(); return; }
  const el = chunks[idx];
  el.classList.add('speaking'); el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const u = new SpeechSynthesisUtterance(el.innerText);
  const v = voice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'fr-FR';
  u.rate = rate;
  u.onend = () => { idx++; speakNext(); };
  u.onerror = () => { idx++; speakNext(); };
  speechSynthesis.speak(u);
}
function stop() { speaking = false; paused = false; speechSynthesis.cancel(); idx = 0; document.querySelectorAll('.speaking').forEach(e => e.classList.remove('speaking')); $('speakTxt').textContent = 'Écouter'; $('speak').setAttribute('aria-pressed', 'false'); }
$('speak').onclick = () => {
  if (!speaking) { buildChunks(); speaking = true; paused = false; idx = 0; speakNext(); $('speakTxt').textContent = 'Pause'; $('speak').setAttribute('aria-pressed', 'true'); }
  else if (!paused) { speechSynthesis.pause(); paused = true; $('speakTxt').textContent = 'Reprendre'; }
  else { speechSynthesis.resume(); paused = false; $('speakTxt').textContent = 'Pause'; }
};
$('stop').onclick = stop;
$('rate').onclick = () => { const r = [0.8, 1, 1.25, 1.5, 2]; rate = r[(r.indexOf(rate) + 1) % r.length]; localStorage.setItem('gnReaderRate', rate); applyLook(); if (speaking) { speechSynthesis.cancel(); } };
$('smaller').onclick = () => { size = Math.max(14, size - 1); localStorage.setItem('gnReaderSize', size); applyLook(); };
$('bigger').onclick = () => { size = Math.min(30, size + 1); localStorage.setItem('gnReaderSize', size); applyLook(); };
document.querySelectorAll('[data-th]').forEach(b => b.onclick = () => { theme = b.dataset.th; localStorage.setItem('gnReaderTheme', theme); applyLook(); });
$('orig').onclick = () => { if (data) location.href = data.url; };
addEventListener('beforeunload', () => speechSynthesis.cancel());

(async () => {
  await Aero.load();
  data = await window.aerogel.reader(id);
  applyLook();
  if (!data) { $('title').textContent = 'Article expiré'; $('meta').textContent = 'Recharge la page d\'origine puis relance le mode lecture.'; return; }
  document.title = data.title || 'Mode lecture';
  $('title').textContent = data.title || '';
  const mins = Math.max(1, Math.round((data.length || 0) / 1100));
  $('meta').textContent = [data.siteName || Aero.host(data.url), data.byline, `${mins} min de lecture`].filter(Boolean).join(' · ');
  $('content').innerHTML = data.content; // déjà nettoyé par GoyNav, et les scripts sont bloqués sur cette page
  $('content').querySelectorAll('a[href]').forEach(a => { try { a.href = new URL(a.getAttribute('href'), data.url).href; } catch {} });
  $('content').querySelectorAll('img[src]').forEach(i => { try { i.src = new URL(i.getAttribute('src'), data.url).href; } catch {} i.loading = 'lazy'; });
})();
