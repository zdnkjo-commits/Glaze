'use strict';
const $ = (id) => document.getElementById(id);
const api = window.aerogel.sync;
let st = null, folder = '', shown = false;
const ago = (t) => { if (!t) return 'jamais'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l\'instant' : m < 60 ? `il y a ${m} min` : new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); };

function render() {
  $('setup').hidden = st.on; $('active').hidden = !st.on;
  if (!st.on) {
    if (!folder) folder = st.folder || (st.folders[0] && st.folders[0].path) || '';
    const box = $('folds'); box.textContent = '';
    for (const f of st.folders) {
      const b = document.createElement('button'); b.className = 'btn' + (f.path === folder ? ' sel' : ''); b.textContent = f.name;
      b.title = f.path; b.onclick = () => { folder = f.path; render(); }; box.appendChild(b);
    }
    const other = document.createElement('button'); other.className = 'btn' + (folder && !st.folders.some(f => f.path === folder) ? ' sel' : ''); other.textContent = 'Autre dossier…';
    other.onclick = async () => { const p = await api.pick(); if (p) { folder = p; render(); } }; box.appendChild(other);
    $('foldPath').textContent = folder ? 'Dossier : ' + folder : 'Aucun dossier synchronisé trouvé : choisis-en un avec « Autre dossier… ».';
    if (!$('dev').value) $('dev').value = st.device;
    if (!st.canEncrypt) { $('msg').textContent = 'Le chiffrement Windows n\'est pas disponible sur ce PC.'; $('msg').className = 'msg err'; $('go').disabled = true; }
  } else {
    $('last').textContent = `${st.device} · dernière synchro ${ago(st.last)}`;
    const m = $('msg2'); m.textContent = st.error || ''; m.className = 'msg' + (st.error ? ' err' : '');
    const f = st.folders.find(x => x.path === st.folder); $('fname').textContent = f ? f.name : st.folder;
  }
  const others = st.others || [];
  $('others').hidden = !st.on || !others.length;
  const devs = $('devs'); devs.textContent = '';
  for (const d of others) {
    const box = document.createElement('div'); box.className = 'dev';
    box.innerHTML = `<b>${Aero.esc(d.name)}</b> <span class="status" style="font-size:12px">· ${ago(d.at)} · ${d.tabs.length} onglet${d.tabs.length > 1 ? 's' : ''}</span>`;
    for (const t of d.tabs.slice(0, 15)) {
      const a = document.createElement('a'); a.href = '#'; a.textContent = t.title || t.url; a.title = t.url;
      a.onclick = (e) => { e.preventDefault(); api.openTab(t.url); }; box.appendChild(a);
    }
    devs.appendChild(box);
  }
}
$('go').onclick = async () => {
  const b = $('go'); b.disabled = true; b.textContent = 'Activation…';
  const r = await api.enable({ folder, code: $('code').value, device: $('dev').value });
  b.disabled = false; b.textContent = 'Activer la synchronisation';
  if (!r || r.error) { $('msg').textContent = (r && r.error) || 'Erreur.'; $('msg').className = 'msg err'; return; }
  shown = true; await load(); Aero.toast('Synchronisation activée');
};
$('now').onclick = async () => { const b = $('now'); b.disabled = true; b.textContent = 'Synchronisation…'; st = await api.now(); b.disabled = false; b.textContent = 'Synchroniser maintenant'; render(); if (!st.error) Aero.toast('Synchronisé'); };
$('reveal').onclick = async () => { shown = !shown; await showCode(); };
$('copy').onclick = async () => { const c = await api.code(); try { await navigator.clipboard.writeText(c); Aero.toast('Code copié'); } catch {} };
$('off').onclick = async () => {
  if (!await window.aerogel.confirm({ title: 'Désactiver la synchronisation sur ce PC ?', message: 'Tes données restent sur ce PC. Les autres PC continuent de se synchroniser entre eux.', ok: 'Désactiver', danger: true })) return;
  await api.disable(); shown = false; load();
};
async function showCode() { $('showCode').textContent = shown ? await api.code() : '•••• •••• ••••'; $('reveal').textContent = shown ? 'Masquer le code' : 'Afficher le code'; }
async function load() { await Aero.load(); st = await api.status(); render(); if (st.on) showCode(); }
window.aerogel.onUpdate(load);
load();
