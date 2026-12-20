'use strict';
const $ = (id) => document.getElementById(id);
const X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
let firstRender = true;

function tick() {
  const d = new Date();
  const h = d.getHours();
  const hello = h < 6 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir';
  $('clock').textContent = `${hello} · ${String(h).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function plural(n, one, many) { return `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`; }

function renderTiles(bookmarks, spectacular) {
  const box = $('tiles');
  box.innerHTML = '';
  const list = bookmarks.filter(b => b.home !== false).slice(0, 14);
  list.forEach((b, i) => {
    const a = document.createElement('a');
    a.className = 'tile glass' + (firstRender ? ' rise' : '');
    a.href = b.url;
    if (firstRender) a.style.animationDelay = (0.16 + i * (spectacular ? 0.05 : 0.025)) + 's';
    a.innerHTML = `<span class="ic"></span><span class="nm">${Aero.esc(b.title || Aero.host(b.url))}</span><button class="rm" aria-label="Retirer ${Aero.esc(b.title)}">${X}</button>`;
    const ic = a.querySelector('.ic');
    const img = new Image();
    img.alt = '';
    img.onload = () => { ic.textContent = ''; ic.appendChild(img); };
    img.src = Aero.icon(b.url);
    ic.textContent = (b.title || Aero.host(b.url))[0].toUpperCase();
    a.addEventListener('mouseenter', () => window.aerogel.preconnect(b.url)); // préchargement au survol
    a.addEventListener('click', (e) => {
      if (e.target.closest('.rm')) { e.preventDefault(); window.aerogel.removeBookmark(b.url); return; }
      if (e.ctrlKey || e.button === 1) { e.preventDefault(); window.aerogel.navigate(b.url, true); }
    });
    if (spectacular) {
      a.addEventListener('mousemove', (e) => {
        const r = a.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        a.style.transform = `translateY(-4px) perspective(500px) rotateX(${-y * 10}deg) rotateY(${x * 12}deg)`;
      });
      a.addEventListener('mouseleave', () => { a.style.transform = ''; });
    }
    box.appendChild(a);
  });
  const add = document.createElement('button');
  add.className = 'tile glass addt' + (firstRender ? ' rise' : '');
  if (firstRender) add.style.animationDelay = (0.16 + list.length * 0.03) + 's';
  add.innerHTML = '<span class="ic"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span><span class="nm">Ajouter</span>';
  add.onclick = () => { $('addform').classList.add('show'); $('aUrl').value = ''; $('aName').value = ''; $('aName').focus(); };
  box.appendChild(add);
}

let tilesKey = '';
async function render() {
  const d = await Aero.load();
  const s = d.settings;
  const key = JSON.stringify([d.bookmarks.map(b => b.url + b.title), s.anim, s.gameMode]);
  if (key !== tilesKey) { tilesKey = key; renderTiles(d.bookmarks, s.anim === 'spectacular' && !s.gameMode); }
  firstRender = false;
  // fond d'écran perso
  const wall = $('wall');
  if (s.wallpaper) {
    document.body.dataset.extra = 'haswall';
    document.body.classList.add('haswall');
    const url = `goynav://wallpaper/?v=${encodeURIComponent(s.wallpaper)}`;
    if (wall.dataset.src !== url) { wall.dataset.src = url; wall.style.backgroundImage = `url("${url}")`; }
    wall.style.filter = s.wallpaperBlur ? `blur(${s.wallpaperBlur}px)` : '';
    $('walldim').style.opacity = String((s.wallpaperDim || 0) / 100);
  } else { document.body.dataset.extra = ''; document.body.classList.remove('haswall'); }
  $('sBlocked').textContent = s.adblock ? plural(d.blockedTotal, 'pub ou traqueur bloqué', 'pubs et traqueurs bloqués') : 'Bloqueur désactivé';
  $('sSleep').textContent = plural(d.sleeping, 'onglet en veille', 'onglets en veille');
  $('sMem').textContent = `Mémoire : ${d.memoryMB.toLocaleString('fr-FR')} Mo`;
  const g = $('game');
  g.classList.toggle('on', s.gameMode);
  g.setAttribute('aria-pressed', s.gameMode ? 'true' : 'false');
  $('gameTitle').textContent = s.gameMode ? 'Mode jeu activé' : 'Mode jeu';
  $('gameSub').textContent = s.gameMode ? 'Onglets en arrière-plan en veille · priorité basse · animations coupées' : 'Libère la RAM et le processeur pour tes jeux';
}

$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('q').value.trim();
  if (v) window.aerogel.navigate(v);
});
$('game').addEventListener('click', async () => {
  const d = Aero.data || await Aero.load();
  window.aerogel.set({ gameMode: !d.settings.gameMode });
});
$('aCancel').onclick = () => $('addform').classList.remove('show');
$('addform').addEventListener('click', (e) => { if (e.target.id === 'addform') $('addform').classList.remove('show'); });
$('addCard').addEventListener('submit', (e) => {
  e.preventDefault();
  window.aerogel.addBookmark($('aUrl').value.trim(), $('aName').value.trim());
  $('addform').classList.remove('show');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('addform').classList.remove('show'); });

window.aerogel.onUpdate(render);
tick(); setInterval(tick, 10000);
setInterval(render, 5000);
render();
