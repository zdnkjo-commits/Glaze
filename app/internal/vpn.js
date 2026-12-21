'use strict';
const $ = (id) => document.getElementById(id);
let st = null, editing = null;
const api = window.aerogel.vpn;

// Windows n'affiche pas les drapeaux en emoji : on montre le code du pays
function render() {
  const on = !!st.on;
  const act = st.servers.find(s => s.id === st.active);
  $('dot').classList.toggle('on', st.state === 'on');
  $('state').textContent = st.state === 'on' ? 'VPN activé' : st.state === 'connecting' ? `Connexion… ${st.pct} %` : 'VPN désactivé';
  $('stateSub').textContent = st.err ? st.err
    : st.state === 'on' ? (st.mode === 'tor' ? `Tu navigues depuis : ${st.name}.` : `Connecté via « ${act ? act.name : ''} ».`)
    : st.state === 'connecting' ? 'Première connexion : ça peut prendre quelques secondes.'
    : 'Choisis un pays ci-dessous, ou active le VPN.';
  const can = st.torOk || st.servers.length;
  const sw = $('onoff'); sw.setAttribute('aria-checked', on ? 'true' : 'false'); sw.disabled = !can; sw.style.opacity = can ? '' : '.5';
  $('ccCard').hidden = !st.torOk;
  const box = $('ccs');
  if (!box.children.length) for (const [c, n] of st.countries) {
    const b = document.createElement('button'); b.className = 'cc'; b.dataset.c = c;
    b.innerHTML = `<span class="fl">${c === 'auto' ? '⚡' : c.toUpperCase()}</span><span>${Aero.esc(n)}</span>`;
    b.onclick = () => api.country(c);
    box.appendChild(b);
  }
  for (const b of box.children) b.classList.toggle('sel', on && st.mode === 'tor' && b.dataset.c === st.country);
  $('bar').hidden = st.state !== 'connecting'; $('barI').style.width = st.pct + '%';
  $('empty').hidden = st.servers.length > 0;
  const list = $('list'); list.textContent = '';
  for (const s of st.servers) {
    const r = document.createElement('div'); r.className = 'srv' + (st.mode === 'custom' && s.id === st.active ? ' act' : '');
    const pick = document.createElement('button'); pick.className = 'pick'; pick.title = 'Utiliser ce serveur'; pick.setAttribute('aria-label', 'Utiliser ' + s.name);
    pick.onclick = () => api.select(s.id);
    const nm = document.createElement('div'); nm.className = 'nm';
    nm.innerHTML = `<b>${Aero.esc(s.name)}</b><span>${s.scheme.toUpperCase()} · ${Aero.esc(s.host)}:${s.port}${s.user ? ' · ' + Aero.esc(s.user) : ''}</span>`;
    const ed = document.createElement('button'); ed.className = 'btn'; ed.textContent = 'Modifier'; ed.onclick = () => edit(s);
    const del = document.createElement('button'); del.className = 'btn danger'; del.textContent = 'Supprimer';
    del.onclick = async () => { if (await window.aerogel.confirm({ icon: 'trash', title: `Supprimer ${s.name} ?`, message: 'Ce serveur sera retiré de Glaze.', ok: 'Supprimer', danger: true })) api.del(s.id); };
    r.append(pick, nm, ed, del); list.appendChild(r);
  }
}
function edit(s) {
  editing = s.id; $('formTitle').textContent = 'Modifier le serveur'; $('fSave').textContent = 'Enregistrer'; $('fCancel').hidden = false;
  $('fName').value = s.name; $('fScheme').value = s.scheme; $('fHost').value = s.host; $('fPort').value = s.port; $('fUser').value = s.user; $('fPass').value = '';
  $('fPass').placeholder = s.hasPass ? 'Inchangé (laisse vide)' : '';
  $('fName').focus(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
function reset() {
  editing = null; $('formTitle').textContent = 'Ajouter un serveur'; $('fSave').textContent = 'Ajouter'; $('fCancel').hidden = true;
  for (const i of ['fName', 'fHost', 'fPort', 'fUser', 'fPass']) $(i).value = ''; $('fPass').placeholder = ''; $('fScheme').value = 'http';
}
function msg(t, cls) { const m = $('fMsg'); m.textContent = t || ''; m.className = 'msg ' + (cls || ''); }

$('fSave').onclick = async () => {
  const r = await api.save({ id: editing, name: $('fName').value, scheme: $('fScheme').value, host: $('fHost').value, port: $('fPort').value, user: $('fUser').value, pass: $('fPass').value });
  if (r && r.error) return msg(r.error, 'err');
  msg(editing ? 'Serveur enregistré.' : 'Serveur ajouté. Clique sur le rond à gauche de son nom pour l\'utiliser.', 'ok'); reset();
};
$('fCancel').onclick = () => { reset(); msg(''); };
$('onoff').onclick = () => api.toggle(!st.on);
$('fScheme').onchange = () => { if ($('fScheme').value === 'socks5') $('fUser').value = ''; };
$('ipBtn').onclick = async () => {
  $('ipBtn').disabled = true; $('ipOut').textContent = '…'; $('ipSub').textContent = 'Vérification en cours…';
  const r = await api.ip();
  $('ipBtn').disabled = false;
  if (!r || r.error) { $('ipOut').textContent = 'Échec'; $('ipSub').textContent = (r && r.error) || 'Erreur.'; return; }
  $('ipOut').textContent = r.ip || '?';
  $('ipSub').textContent = (r.loc ? `Pays détecté : ${r.loc}. ` : '') + (r.via ? 'Tu passes par ton serveur VPN.' : 'Le VPN est désactivé : c\'est ton adresse habituelle.');
};
async function load() { st = await api.get(); if (st) render(); }
Aero.load().then(load);
window.aerogel.onUpdate(() => Aero.load().then(load));
