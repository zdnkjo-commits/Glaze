// Envoie l'annonce d'une nouvelle version de Glaze dans le salon Discord.
// Utilise le secret DISCORD_WEBHOOK (jamais écrit dans le dépôt).
const fs = require('fs');
const hook = process.env.DISCORD_WEBHOOK;
const version = process.argv[2];
const test = process.argv[3] === 'test';
if (!hook) { console.log('Pas de secret DISCORD_WEBHOOK : annonce ignorée.'); process.exit(0); }
const repo = 'https://github.com/zdnkjo-commits/Glaze';
// Adresse liée au numéro de version : Discord garde les images en cache par adresse,
// une nouvelle adresse à chaque version l'oblige à afficher le logo à jour.
const sha = process.env.GITHUB_SHA || 'main';
const logo = `https://raw.githubusercontent.com/zdnkjo-commits/Glaze/${sha}/app/assets/icon.png`;
// DISCORD.md = résumé court avec emojis pour la commu ; sinon on reprend les notes complètes
let notes = '';
try { notes = fs.readFileSync('DISCORD.md', 'utf8').trim(); } catch {}
if (!notes) { try { notes = fs.readFileSync('NOTES.md', 'utf8').replace(/^##[^\n]*\n+/, '').trim(); } catch {} }
notes = notes.replace(/^\*\*(.+?)\*\*$/gm, '**$1**');
if (notes.length > 3500) notes = notes.slice(0, 3500).replace(/\n[^\n]*$/, '') + '\n…';
const dl = `${repo}/releases/download/v${version}/Glaze-Setup-${version}.exe`;
const embed = test ? {
  title: 'Test : le salon est bien relié à Glaze ✅',
  description: 'Chaque nouvelle version de Glaze sera annoncée ici, avec son lien de téléchargement.',
  color: 0x6f9bff, thumbnail: { url: logo }
} : {
  title: `✨ Glaze ${version} est dispo !`,
  url: `${repo}/releases/tag/v${version}`,
  description: `${notes}\n\n**[⬇️ Télécharger](${dl})** · [📋 Détails](${repo}/releases/tag/v${version})\n*Déjà installé ? Glaze se met à jour tout seul.*`,
  color: 0x6f9bff, thumbnail: { url: logo }, timestamp: new Date().toISOString(),
  footer: { text: 'Glaze • mise à jour', icon_url: logo }
};
fetch(hook + '?wait=true', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'Glaze', avatar_url: logo, embeds: [embed], allowed_mentions: { parse: [] } })
}).then(async r => { console.log('Discord :', r.status); if (!r.ok) { console.log(await r.text()); process.exit(1); } });
