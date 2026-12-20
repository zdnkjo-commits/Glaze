'use strict';
const $ = (id) => document.getElementById(id);
let chosen = null;
async function init() {
  await Aero.load();
  const list = await window.aerogel.importer.detect();
  const box = $('sources');
  if (!list || !list.length) { box.textContent = 'Aucun navigateur compatible trouvé (Chrome, Edge, Brave, Opera, Opera GX).'; return; }
  box.innerHTML = '<div class="status" style="margin-bottom:8px">Choisis le navigateur et le profil :</div><div class="seg" id="srcSeg" style="flex-wrap:wrap"></div>';
  const seg = $('srcSeg');
  list.forEach((s, i) => {
    const b = document.createElement('button');
    b.textContent = `${s.browser} · ${s.profile}`;
    b.onclick = () => { chosen = s.key; seg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); $('run').disabled = false; };
    seg.appendChild(b);
    if (i === 0) b.click();
  });
}
$('run').onclick = async () => {
  if (!chosen) return;
  $('run').disabled = true; $('result').textContent = 'Import en cours…';
  const r = await window.aerogel.importer.run(chosen, { bookmarks: $('cBm').checked, history: $('cHi').checked });
  $('run').disabled = false;
  if (!r) return;
  if (r.error) { $('result').textContent = r.error; return; }
  $('result').innerHTML = `<span class="badge-ok">✓ ${r.bookmarks} favoris et ${r.history} pages d'historique importés.</span>` +
    (r.errors.length ? '<br>' + r.errors.map(Aero.esc).join('<br>') : '') + (r.bookmarks ? '<br>Retrouve-les dans <a href="goynav://bookmarks/">Favoris</a> (épingle ceux que tu veux sur l\'accueil).' : '');
};
$('pwImp').onclick = async () => {
  const r = await window.aerogel.pw.importCSV();
  if (!r) return;
  $('pwResult').innerHTML = r.error ? Aero.esc(r.error) : `<span class="badge-ok">✓ ${r.imported} mots de passe importés.</span> Pense à supprimer le fichier CSV.`;
};
init();
