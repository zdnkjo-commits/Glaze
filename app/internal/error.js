'use strict';
const q = new URLSearchParams(location.search);
const url = q.get('url') || '';
const code = q.get('code') || '';
const desc = q.get('desc') || '';
const host = Aero.host(url);
const $ = (id) => document.getElementById(id);
const tips = {
  offline: ['Vérifie que ton Wi-Fi ou ton câble est branché', 'Redémarre ta box si ça dure'],
  dns: ['Vérifie l\'orthographe de l\'adresse', 'Vérifie ta connexion internet'],
  refused: ['Le site est peut-être en panne : réessaie dans quelques minutes'],
  timeout: ['Le site met trop de temps à répondre : réessaie', 'Désactive le limiteur réseau s\'il est allumé'],
  cert: ['La connexion n\'est pas sécurisée : ne rentre aucun mot de passe ici']
};
const C = Number(code);
let kind = 'refused', what = `${host} ne répond pas.`;
if (code === 'crash') { kind = 'crash'; what = `La page ${host} a planté plusieurs fois.`; $('title').textContent = 'Oups, la page a planté'; }
else if (C === -106 || C === -21) { kind = 'offline'; what = 'Tu n\'es pas connecté à internet.'; $('title').textContent = 'Pas de connexion internet'; }
else if (C === -105 || C === -137) { kind = 'dns'; what = `L'adresse de ${host} est introuvable.`; }
else if (C === -7 || C === -118) { kind = 'timeout'; what = `${host} a mis trop de temps à répondre.`; }
else if (C <= -200 && C > -300) { kind = 'cert'; what = `Le certificat de sécurité de ${host} n'est pas valide.`; $('title').textContent = 'Connexion non sécurisée'; }
$('what').textContent = what;
$('tips').innerHTML = (tips[kind] || ['Réessaie dans un instant']).map(t => `<li>${Aero.esc(t)}</li>`).join('');
$('code').textContent = code === 'crash' ? '' : `${desc || 'ERREUR'} (${code}) · ${url}`;
$('retry').onclick = () => { if (url) location.replace(url); };
$('back').onclick = () => history.back();
Aero.load();
if (kind === 'offline') window.addEventListener('online', () => location.replace(url));
