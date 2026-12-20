'use strict';
const $ = (id) => document.getElementById(id);
const ICONS = {
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>'
};
let opts = null, chosen = null, finished = false;

function beep(on, vol) {
  if (!on) return;
  try {
    const ac = new AudioContext(), g = ac.createGain(); g.connect(ac.destination);
    [[740, 0], [988, .07]].forEach(([f, t]) => { const o = ac.createOscillator(); const gg = ac.createGain(); o.frequency.value = f; o.type = 'sine';
      gg.gain.setValueAtTime(.0001, ac.currentTime + t); gg.gain.exponentialRampToValueAtTime(.14 * vol, ac.currentTime + t + .01); gg.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + t + .2);
      o.connect(gg); gg.connect(g); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + .25); });
  } catch {}
}

function finish(button) {
  if (finished) return;
  finished = true;
  document.body.classList.add('closing');
  const inputs = [...document.querySelectorAll('.ins input')].map(i => i.value.trim());
  setTimeout(() => window.dlg.done({ button, select: chosen, inputs }), opts && opts.anim === 'none' ? 0 : 140);
}

window.dlg.onOpen((o) => {
  opts = o;
  document.body.className = `theme-${o.theme || 'dark'} anim-${o.anim || 'subtle'}`;
  document.body.style.setProperty('--a', o.accent || '#6f9bff');
  document.body.style.setProperty('--c', o.color || (o.icon === 'trash' ? '#ff4d66' : (o.accent || '#6f9bff')));
  $('ic').innerHTML = ICONS[o.icon] || ICONS.warn;
  $('t').textContent = o.title || '';
  $('m').textContent = o.message || '';
  if (o.select && o.select.options && o.select.options.length) {
    $('sel').hidden = false;
    $('selLabel').textContent = o.select.label || '';
    o.select.options.forEach((op, i) => {
      const b = document.createElement('button');
      b.className = 'opt'; b.setAttribute('role', 'radio');
      b.style.setProperty('--oc', op.color || 'var(--a)');
      b.innerHTML = '<i></i>'; b.append(document.createTextNode(op.label));
      b.onclick = () => { chosen = op.id; document.querySelectorAll('.opt').forEach(x => x.setAttribute('aria-checked', x === b ? 'true' : 'false')); };
      $('opts').appendChild(b);
      if (i === 0) b.click();
    });
  }
  if (o.inputs && o.inputs.length) {
    $('ins').hidden = false;
    for (const f of o.inputs) {
      const l = document.createElement('label'); l.textContent = f.label || '';
      const i = document.createElement('input'); i.placeholder = f.placeholder || ''; i.value = f.value || ''; i.spellcheck = false;
      i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(o.defaultId); } });
      l.appendChild(i); $('ins').appendChild(l);
    }
  }
  let def = null;
  for (const bt of o.buttons || []) {
    const b = document.createElement('button');
    b.className = 'b' + (bt.kind ? ' ' + bt.kind : '');
    b.textContent = bt.label;
    b.onclick = () => finish(bt.id);
    $('btns').appendChild(b);
    if (bt.id === o.defaultId) def = b;
  }
  const firstIn = document.querySelector('.ins input');
  if (firstIn) { firstIn.focus(); firstIn.select(); } else (def || $('btns').lastElementChild).focus();
  requestAnimationFrame(() => document.body.classList.add('open'));
  beep(o.sounds, o.volume == null ? .5 : o.volume);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); finish(opts ? opts.cancelId : null); }
  if (e.key === 'Tab') { // garde le focus dans la fenêtre
    const f = [...document.querySelectorAll('input,button')]; const i = f.indexOf(document.activeElement);
    e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
  }
});
$('wrap').addEventListener('mousedown', (e) => { if (e.target.id === 'wrap') finish(opts ? opts.cancelId : null); });
