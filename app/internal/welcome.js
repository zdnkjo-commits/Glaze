'use strict';
const $ = (id) => document.getElementById(id);
const scenes = [...document.querySelectorAll('.scene')];
const DUR = [2300, 1700, 1900, 1800, 1800, 0]; // ≈ 10 s, la dernière reste affichée
const TOTAL = DUR.reduce((a, b) => a + b, 0) + 1200;
// ---------- Moteur d'effets (une seule toile, calculée par la carte graphique) ----------
const FX = (() => {
  const cv = document.getElementById('fx'), g = cv.getContext('2d');
  let W = 0, H = 0, dpr = Math.min(devicePixelRatio || 1, 1.5), speed = 1, target = 1, parts = [], running = true;
  const css = getComputedStyle(document.body);
  const acc = () => [css.getPropertyValue('--accent').trim() || '#6f9bff', css.getPropertyValue('--accent2').trim() || '#b46bff', '#ffffff'];
  const resize = () => { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); };
  resize(); addEventListener('resize', resize);
  const N = Math.min(260, Math.round(innerWidth * innerHeight / 7000));
  const stars = Array.from({ length: N }, () => ({ x: (Math.random() - .5) * 2, y: (Math.random() - .5) * 2, z: Math.random() }));
  let last = performance.now();
  function frame(now) {
    if (!running) return;
    const dt = Math.min(50, now - last) / 16.7; last = now;
    speed += (target - speed) * 0.06 * dt; target += (1 - target) * 0.05 * dt;
    g.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H * .45, cols = acc();
    // étoiles en hyper-espace : traînées plus longues quand ça accélère
    g.lineCap = 'round';
    for (const s of stars) {
      const pz = s.z; s.z -= 0.0035 * speed * dt;
      if (s.z <= 0.02) { s.x = (Math.random() - .5) * 2; s.y = (Math.random() - .5) * 2; s.z = 1; continue; }
      const k = 0.5 * Math.max(W, H);
      const x = cx + s.x / s.z * k, y = cy + s.y / s.z * k, px = cx + s.x / pz * k, py = cy + s.y / pz * k;
      if (x < -50 || x > W + 50 || y < -50 || y > H + 50) { s.z = 1; continue; }
      const a = Math.min(1, (1 - s.z) * 1.4);
      g.strokeStyle = `rgba(200,220,255,${a})`; g.lineWidth = (1 - s.z) * 2.4;
      g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
    }
    // éclats et confettis
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.vx *= p.drag; p.vy = p.vy * p.drag + p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; p.rot += p.vr * dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      const a = Math.min(1, p.life / 25);
      g.globalAlpha = a; g.fillStyle = p.c;
      if (p.conf) { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.s, -p.s / 2.5, p.s * 2, p.s / 1.25); g.restore(); }
      else { g.shadowBlur = 12; g.shadowColor = p.c; g.beginPath(); g.arc(p.x, p.y, p.s, 0, 7); g.fill(); g.shadowBlur = 0; }
      g.globalAlpha = 1;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return {
    warp(v) { target = v; },
    burst(x, y, n, pow, colors) {
      const cs = colors || acc();
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = (0.3 + Math.random()) * pow;
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: .94, grav: .05, life: 40 + Math.random() * 30, s: 1.5 + Math.random() * 2.5, c: cs[i % cs.length], rot: 0, vr: 0 }); }
    },
    confetti() {
      const cs = [...acc(), '#ff6fb1', '#39d98a', '#ffcf5a'];
      for (let i = 0; i < 220; i++) { const left = i % 2 === 0, a = (left ? -Math.PI / 3 : -2 * Math.PI / 3) + (Math.random() - .5) * .7, v = 10 + Math.random() * 12;
        parts.push({ x: left ? 0 : W, y: H * .9, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: .975, grav: .28, life: 110 + Math.random() * 60, s: 4 + Math.random() * 4, c: cs[i % cs.length], conf: true, rot: Math.random() * 6, vr: (Math.random() - .5) * .4 }); }
    },
    stop() { running = false; }
  };
})();
function flash() { const f = $('flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
function shock() { const d = document.createElement('div'); d.className = 'shock'; document.body.appendChild(d); setTimeout(() => d.remove(), 950); }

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
  [...text].forEach((ch, i) => setTimeout(() => { if (cur === 2) el.textContent += ch; }, delay + i * 70));
}
function countUp(el, to, ms) {
  const start = performance.now();
  const step = (now) => { const p = Math.min(1, (now - start) / ms); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString('fr-FR'); if (p < 1 && cur === 3) requestAnimationFrame(step); };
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
  FX.warp(i === 0 ? 30 : 18);
  shock();
  if (i === 0) { setTimeout(() => { flash(); FX.burst(innerWidth / 2, innerHeight * .42, 140, 9); shock(); }, 520); }
  if (i === 2) typeText($('typed'), 'youtube', 200);
  if (i === 3) {
    setTimeout(() => countUp($('count'), 1284, 1100), 250);
    // chaque pub explose en particules quand le bouclier la bloque
    document.querySelectorAll('.scene[data-s="3"] .ad').forEach((ad, k) => setTimeout(() => {
      if (cur !== 3) return; const r = ad.getBoundingClientRect(); FX.burst(r.left + r.width / 2, r.top + r.height / 2, 45, 6, ['#ffcf5a', '#ff7a59', '#fff']);
    }, 760 + k * 240));
  }
  if (i === scenes.length - 1) { setTimeout(() => { flash(); FX.confetti(); }, 250); setTimeout(() => $('go').focus(), 700); }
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
