'use strict';
const $ = (id) => document.getElementById(id);
const scenes = [...document.querySelectorAll('.scene')];
const DUR = [2800, 2500, 2700, 2400, 2400, 2500, 2400, 0]; // la dernière reste affichée
const TOTAL = DUR.reduce((a, b) => a + b, 0) + 2200;
let cur = -1, t0 = 0, timer = null, finished = false, sounds = true, vol = 0.5, ac = null;

function whoosh(up) {
  if (!sounds) return;
  try {
    ac = ac || new AudioContext();
    const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
    o.type = 'sawtooth'; f.type = 'lowpass';
    const n = ac.currentTime;
    o.frequency.setValueAtTime(up ? 180 : 260, n); o.frequency.exponentialRampToValueAtTime(up ? 620 : 140, n + .35);
    f.frequency.setValueAtTime(500, n); f.frequency.exponentialRampToValueAtTime(2400, n + .3);
    g.gain.setValueAtTime(.0001, n); g.gain.exponentialRampToValueAtTime(.06 * vol, n + .05); g.gain.exponentialRampToValueAtTime(.0001, n + .4);
    o.connect(f); f.connect(g); g.connect(ac.destination); o.start(n); o.stop(n + .45);
  } catch {}
}

function typeText(el, text, delay) {
  el.textContent = '';
  [...text].forEach((ch, i) => setTimeout(() => { if (cur === 2) el.textContent += ch; }, delay + i * 110));
}
function countUp(el, to, ms) {
  const start = performance.now();
  const step = (now) => { const p = Math.min(1, (now - start) / ms); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString('fr-FR'); if (p < 1 && cur === 5) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

function show(i) {
  if (i === cur || i >= scenes.length) return;
  const prev = scenes[cur];
  if (prev) { prev.classList.remove('on'); prev.classList.add('out'); setTimeout(() => prev.classList.remove('out'), 700); }
  cur = i;
  const s = scenes[i];
  void s.offsetWidth;
  s.classList.add('on');
  whoosh(i % 2 === 0);
  if (i === 2) typeText($('typed'), 'youtube', 300);
  if (i === 5) setTimeout(() => countUp($('count'), 1284, 1500), 400);
  if (i === scenes.length - 1) setTimeout(() => $('go').focus(), 900);
  clearTimeout(timer);
  if (DUR[i]) timer = setTimeout(() => show(i + 1), DUR[i]);
}

function progress(now) {
  if (finished) return;
  const p = Math.min(1, (now - t0) / TOTAL);
  $('prog').style.width = (p * 100) + '%';
  requestAnimationFrame(progress);
}

function done() {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  document.body.style.transition = 'opacity .4s';
  document.body.style.opacity = '0';
  setTimeout(() => window.aerogel.welcomeDone(), 380);
}

$('skip').onclick = done;
$('go').onclick = done;
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') done();
  else if ((e.key === 'ArrowRight' || e.key === ' ') && cur < scenes.length - 1) { e.preventDefault(); show(cur + 1); }
  else if (e.key === 'ArrowLeft' && cur > 0) show(cur - 1);
});

(async () => {
  try {
    const d = await Aero.load();
    sounds = !!d.settings.sounds; vol = d.settings.soundVolume ?? 0.5;
  } catch {}
  document.body.classList.remove('game', 'anim-subtle');
  document.body.classList.add('anim-spectacular');
  t0 = performance.now();
  requestAnimationFrame(progress);
  show(0);
})();
