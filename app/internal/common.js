'use strict';
// Applique le thème, la couleur d'accent, les animations et le mode jeu choisis dans les paramètres
(function () {
  function hexToHsl(hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
    if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
    return [h, s * 100, l * 100];
  }
  window.Aero = {
    data: null,
    async load() {
      this.data = await window.aerogel.get();
      const s = this.data.settings;
      const verre = s.style === 'verre';
      // le style Verre n'est chargé que s'il est choisi
      if (verre && !document.getElementById('glassCss')) { const l = document.createElement('link'); l.id = 'glassCss'; l.rel = 'stylesheet'; l.href = 'glass.css'; document.head.appendChild(l); }
      document.body.className = `theme-${s.theme} anim-${s.anim}${s.gameMode ? ' game' : ''}${verre ? ' style-verre' : ''}` + (document.body.dataset.extra ? ' ' + document.body.dataset.extra : '');
      const light = s.theme === 'light';
      const [h, sat, l] = hexToHsl(/^#[0-9a-f]{6}$/i.test(s.accent) ? s.accent : '#6f9bff');
      const st = document.body.style;
      st.setProperty('--accent', light ? `hsl(${h} ${sat}% ${Math.min(l, 48)}%)` : s.accent);
      st.setProperty('--accent2', `hsl(${(h + 28) % 360} ${Math.min(100, sat + 5)}% ${light ? 40 : Math.min(72, l + 8)}%)`);
      st.setProperty('--o1', `hsl(${h} ${Math.min(100, sat)}% ${light ? 78 : 52}%)`);
      st.setProperty('--o2', `hsl(${(h + 35) % 360} ${Math.min(100, sat)}% ${light ? 80 : 55}%)`);
      st.setProperty('--o3', `hsl(${(h - 40 + 360) % 360} ${Math.min(100, sat)}% ${light ? 82 : 58}%)`);
      return this.data;
    },
    host(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } },
    icon(url) { return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(this.host(url))}&sz=64`; },
    esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
    size(b) {
      if (!b) return '0 o';
      const u = ['o', 'Ko', 'Mo', 'Go']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; }
      return (i ? b.toFixed(b < 10 ? 1 : 0) : b).toString().replace('.', ',') + ' ' + u[i];
    },
    // minuterie qui ne tourne que si la page est visible (économise le processeur)
    every(ms, fn) {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) fn(); }); // à jour dès qu'on revient sur la page
      return setInterval(() => { if (!document.hidden) fn(); }, ms);
    },
    toast(msg) {
      let t = document.getElementById('toast');
      if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast glass'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
      t.textContent = msg; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
      clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600);
    }
  };
})();

// Animations en pause quand la fenêtre de Glaze n'est pas au premier plan ou que la page est cachée
(function () {
  const set = () => document.body && document.body.classList.toggle('idle', document.hidden || !document.hasFocus());
  addEventListener('blur', set); addEventListener('focus', set); document.addEventListener('visibilitychange', set);
  // garde la classe après chaque changement de thème (Aero.load réécrit la classe du body)
  const orig = window.Aero.load.bind(window.Aero);
  window.Aero.load = async function () { const d = await orig(); set(); return d; };
})();
