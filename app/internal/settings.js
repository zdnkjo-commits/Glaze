'use strict';
const $ = (id) => document.getElementById(id);
const ACCENTS = [
  ['#6f9bff', 'Bleu glacier'], ['#9b7bff', 'Violet'], ['#2fd0e0', 'Cyan'], ['#39d98a', 'Menthe'],
  ['#ff6fb1', 'Rose'], ['#ff9a3c', 'Orange'], ['#ff3b5c', 'Rouge GX'], ['#ffd23c', 'Or']
];
const sw = $('swatches');
for (const [c, name] of ACCENTS) {
  const b = document.createElement('button');
  b.className = 'sw'; b.style.background = c; b.dataset.c = c; b.title = name; b.setAttribute('aria-label', name);
  b.onclick = () => window.aerogel.set({ accent: c });
  sw.insertBefore(b, $('customColor').parentNode);
}
$('customColor').addEventListener('change', (e) => window.aerogel.set({ accent: e.target.value }));

const FMT = {
  wallpaperBlur: (v) => v + ' px', wallpaperDim: (v) => v + ' %', soundVolume: (v) => Math.round(v * 100) + ' %'
};
let ghTimer = null;

async function draw() {
  const d = await Aero.load();
  const s = d.settings;
  document.querySelectorAll('.seg').forEach(seg => {
    seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v) === String(s[seg.dataset.key]) ? 'true' : 'false'));
  });
  document.querySelectorAll('.switch').forEach(x => x.setAttribute('aria-checked', s[x.dataset.key] ? 'true' : 'false'));
  document.querySelectorAll('input[type=range]').forEach(r => {
    if (document.activeElement !== r) r.value = s[r.dataset.key];
    r.nextElementSibling.textContent = FMT[r.dataset.key](Number(r.value));
  });
  document.querySelectorAll('.sw').forEach(b => b.setAttribute('aria-pressed', b.dataset.c.toLowerCase() === s.accent.toLowerCase() ? 'true' : 'false'));
  $('customColor').value = s.accent;
  $('customColor').parentNode.classList.toggle('on', !ACCENTS.some(([c]) => c.toLowerCase() === String(s.accent).toLowerCase()));
  $('blockedCount').textContent = s.adblock ? `${d.blockedTotal.toLocaleString('fr-FR')} bloqués depuis l'ouverture.` : '';
  $('wallState').textContent = s.wallpaper ? 'Image personnelle sur la page d\'accueil.' : 'Aucun : le fond animé est utilisé.';
  $('wallClear').hidden = !s.wallpaper;
  $('wallOpts').hidden = !s.wallpaper;
  $('defState').innerHTML = d.isDefault ? '<span class="badge-ok">Glaze est ton navigateur par défaut.</span>' : 'Ouvre les liens (Discord, mails…) directement dans Glaze.';
  $('makeDefault').hidden = d.isDefault;
  $('version').textContent = d.version;
  if (document.activeElement !== $('ghUser')) $('ghUser').value = s.githubUser || '';
  $('ghUserTxt').textContent = s.githubUser || 'ton-pseudo';
  drawUpdate(d.update, d.installed);
  const al = $('allowList');
  al.innerHTML = (s.adblockAllow || []).map(h => `<span class="stat glass" style="height:32px;padding:0 6px 0 12px">${Aero.esc(h)}<button class="icbtn arm" data-h="${Aero.esc(h)}" aria-label="Réactiver le bloqueur sur ${Aero.esc(h)}" style="width:24px;height:24px"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>`).join('') || '<span class="status">Aucun : le bloqueur agit partout.</span>';
}

function drawUpdate(u, installed) {
  const st = $('updState'), prog = $('updProg');
  prog.hidden = true; $('updInstall').hidden = true;
  const msgs = {
    idle: 'Pas encore vérifié.', checking: 'Vérification…', uptodate: 'Tu as la dernière version. 👌',
    noconfig: 'Indique ton pseudo GitHub ci-dessous.', norelease: 'Aucune version publiée pour l\'instant sur ton dépôt.',
    error: 'Erreur : ' + (u.error || 'inconnue')
  };
  if (u.state === 'downloading') {
    st.innerHTML = `Téléchargement de <b>Glaze ${Aero.esc(u.version)}</b>… ${Math.round((u.progress || 0) * 100)} %`;
    prog.hidden = false; prog.firstElementChild.style.width = Math.round((u.progress || 0) * 100) + '%';
  } else if (u.state === 'ready') {
    st.innerHTML = `<b>Glaze ${Aero.esc(u.version)}</b> est prête. Elle s'installera à la fermeture.`;
    $('updInstall').hidden = false;
  } else if (u.state === 'available') {
    st.innerHTML = `<b>Glaze ${Aero.esc(u.version)}</b> est disponible. ` + (installed ? '' : 'Version portable : télécharge l\'installateur pour les mises à jour automatiques.');
  } else st.textContent = msgs[u.state] || '';
}

document.querySelectorAll('.seg').forEach(seg => seg.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  let v = b.dataset.v;
  if (seg.dataset.key === 'sleepMinutes') v = Number(v);
  window.aerogel.set({ [seg.dataset.key]: v });
}));
document.querySelectorAll('.switch').forEach(x => x.addEventListener('click', () => {
  window.aerogel.set({ [x.dataset.key]: x.getAttribute('aria-checked') !== 'true' });
}));
document.querySelectorAll('input[type=range]').forEach(r => {
  r.addEventListener('input', () => { r.nextElementSibling.textContent = FMT[r.dataset.key](Number(r.value)); });
  r.addEventListener('change', () => window.aerogel.set({ [r.dataset.key]: Number(r.value) }));
});
$('wallPick').onclick = () => window.aerogel.pickWallpaper();
$('wallClear').onclick = () => window.aerogel.clearWallpaper();
$('makeDefault').onclick = () => window.aerogel.defaultBrowser();
$('updCheck').onclick = async () => { await window.aerogel.updateCheck(); draw(); };
$('updInstall').onclick = () => window.aerogel.updateInstall();
$('ghUser').addEventListener('input', () => {
  clearTimeout(ghTimer);
  ghTimer = setTimeout(() => window.aerogel.set({ githubUser: $('ghUser').value }), 600);
});
$('allowList').addEventListener('click', async (e) => { const b = e.target.closest('.arm'); if (b) { await window.aerogel.allowRemove(b.dataset.h); draw(); } });
$('allowForm').addEventListener('submit', async (e) => { e.preventDefault(); const v = $('allowIn').value.trim(); if (v) { await window.aerogel.allowAdd(v); $('allowIn').value = ''; draw(); } });
$('replayWelcome').onclick = () => window.aerogel.welcomeShow();
$('openSync').onclick = () => window.aerogel.navigate('glaze://sync/');
$('openVpn').onclick = () => window.aerogel.navigate('glaze://vpn/');
window.aerogel.onUpdate(draw);
draw();
