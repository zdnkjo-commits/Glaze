'use strict';
// Sons d'interface façon GX, synthétisés en direct (aucun fichier audio)
window.Sfx = (() => {
  let ac = null, master = null;
  let enabled = true, volume = 0.5;
  const init = () => {
    if (ac) return true;
    try { ac = new AudioContext(); master = ac.createGain(); master.connect(ac.destination); } catch { return false; }
    return true;
  };
  function tone({ type = 'sine', f0, f1, t = 0, dur = 0.12, gain = 0.2, q }) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    const now = ac.currentTime + t;
    o.frequency.setValueAtTime(f0, now);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    let node = o;
    if (q) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(q, now); f.frequency.exponentialRampToValueAtTime(q * 4, now + dur); o.connect(f); node = f; }
    node.connect(g); g.connect(master);
    o.start(now); o.stop(now + dur + 0.05);
  }
  const SOUNDS = {
    click: () => tone({ type: 'triangle', f0: 1900, f1: 1200, dur: 0.035, gain: 0.12 }),
    open: () => { tone({ f0: 420, f1: 760, dur: 0.14, gain: 0.16 }); tone({ type: 'triangle', f0: 840, f1: 1300, t: 0.05, dur: 0.12, gain: 0.07 }); },
    close: () => tone({ f0: 620, f1: 240, dur: 0.14, gain: 0.15 }),
    success: () => [660, 880, 1320].forEach((f, i) => tone({ type: 'triangle', f0: f, t: i * 0.07, dur: 0.16, gain: 0.12 })),
    notify: () => { tone({ f0: 1046, t: 0, dur: 0.22, gain: 0.12 }); tone({ f0: 1568, t: 0.09, dur: 0.3, gain: 0.1 }); },
    gameOn: () => { tone({ type: 'sawtooth', f0: 110, f1: 440, dur: 0.38, gain: 0.12, q: 400 }); tone({ type: 'square', f0: 880, t: 0.3, dur: 0.12, gain: 0.05 }); },
    gameOff: () => tone({ type: 'sawtooth', f0: 440, f1: 90, dur: 0.32, gain: 0.1, q: 600 }),
    whoosh: () => tone({ type: 'sine', f0: 300, f1: 900, dur: 0.18, gain: 0.08 })
  };
  return {
    configure(on, vol) { enabled = !!on; volume = vol; if (master) master.gain.value = volume; },
    play(name) {
      if (!enabled || !SOUNDS[name] || !init()) return;
      master.gain.value = volume;
      if (ac.state === 'suspended') ac.resume();
      // libère le service audio de Windows après 20 s de silence (≈ 70 Mo)
      clearTimeout(window.__sfxIdle); window.__sfxIdle = setTimeout(() => { try { ac.close(); } catch {} ac = null; master = null; }, 20000);
      try { SOUNDS[name](); } catch {}
    }
  };
})();
