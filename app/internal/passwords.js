'use strict';
const $ = (id) => document.getElementById(id);
const I = {
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};
let data = { items: [], never: [], available: true };
function riskBadge(r) {
  if (!r) return '';
  const tag = (t, c) => `<span style="font-size:11px;font-weight:800;padding:3px 8px;border-radius:8px;white-space:nowrap;background:${c}22;color:${c}">${t}</span>`;
  if (r.pwned) return tag('Piraté', '#ff5a6e');
  if (r.reused) return tag('Réutilisé', '#ffb454');
  if (r.weak) return tag('Faible', '#ffb454');
  return '';
}
function drawAudit() {
  const a = data.audit; if (!a) return;
  const sub = $('auSub'), title = $('auTitle');
  if (!a.at) { title.textContent = 'Mots de passe piratés'; sub.textContent = 'Glaze vérifie si tes mots de passe font partie de fuites connues, sans jamais les envoyer.'; return; }
  const when = new Date(a.at).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  title.textContent = a.pwned ? `${a.pwned} mot${a.pwned > 1 ? 's' : ''} de passe piraté${a.pwned > 1 ? 's' : ''} : change-${a.pwned > 1 ? 'les' : 'le'} vite` : 'Aucun mot de passe piraté';
  title.style.color = a.pwned ? '#ff5a6e' : 'var(--good)';
  const extra = [a.reused ? `${a.reused} réutilisé${a.reused > 1 ? 's' : ''}` : '', a.weak ? `${a.weak} faible${a.weak > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  sub.textContent = `Vérifié le ${when}${extra ? ' · ' + extra : ''}${a.failed ? ' · certains sites de vérification n\'ont pas répondu' : ''}.`;
}
let editing = null;
function resetForm() { editing = null; $('addForm').reset(); $('aUrl').readOnly = false; $('aPw').required = true; $('aPw').placeholder = ''; $('addForm').hidden = true; }

function draw() {
  const q = $('f').value.trim().toLowerCase();
  const rows = data.items.filter(p => !q || (p.host + ' ' + p.username).toLowerCase().includes(q)).sort((a, b) => a.host.localeCompare(b.host));
  const box = $('list');
  if (!data.available) { box.innerHTML = '<div class="empty">Le chiffrement Windows n\'est pas disponible sur ce PC : impossible d\'enregistrer des mots de passe en sécurité.</div>'; return; }
  if (!rows.length) { box.innerHTML = `<div class="empty">${q ? 'Aucun résultat.' : 'Aucun mot de passe enregistré. Connecte-toi à un site : Glaze te proposera de l\'enregistrer.'}</div>`; }
  else {
    box.textContent = '';
    for (const p of rows) {
      const row = document.createElement('div');
      row.className = 'hrow';
      row.innerHTML = `<img src="${Aero.esc(Aero.icon(p.origin))}" alt="" width="20" height="20" style="border-radius:5px;flex:none">
        <div style="flex:1;min-width:0"><div style="font-weight:600">${Aero.esc(p.host)}</div><div class="status" style="font-size:12.5px">${Aero.esc(p.username || '(sans identifiant)')}</div></div>
        ${riskBadge(p.risk)}
        <span class="mono pw" style="min-width:110px;color:var(--muted)">••••••••</span><span class="acts" style="display:flex"></span>`;
      const acts = row.querySelector('.acts'), pwEl = row.querySelector('.pw');
      const btn = (icon, label, fn) => { const b = document.createElement('button'); b.className = 'icbtn'; b.innerHTML = I[icon]; b.title = label; b.setAttribute('aria-label', `${label} (${p.host})`); b.onclick = fn; acts.appendChild(b); return b; };
      const eye = btn('eye', 'Afficher', async () => {
        if (pwEl.dataset.shown) { pwEl.textContent = '••••••••'; delete pwEl.dataset.shown; eye.title = 'Afficher'; return; }
        pwEl.textContent = await window.aerogel.pw.reveal(p.id); pwEl.dataset.shown = '1'; eye.title = 'Masquer';
        setTimeout(() => { if (pwEl.dataset.shown) { pwEl.textContent = '••••••••'; delete pwEl.dataset.shown; } }, 20000);
      });
      const r = p.risk || {};
      if (r.pwned || r.reused || r.weak) {
        const tb = (text, title, fn, primary) => { const b = document.createElement('button'); b.className = 'btn' + (primary ? ' primary' : ''); b.style.cssText = 'height:30px;padding:0 11px;font-size:12px;margin-right:4px;white-space:nowrap'; b.textContent = text; b.title = title; b.onclick = fn; acts.prepend(b); return b; };
        if (r.pwned) {
          const det = document.createElement('div');
          det.className = 'status'; det.style.cssText = 'font-size:12.5px;line-height:1.5;padding:2px 12px 12px 44px;display:none';
          const lb = tb('D\'où vient la fuite ?', 'Voir les fuites connues pour ce compte', async () => {
            if (det.style.display === 'block') { det.style.display = 'none'; return; }
            det.style.display = 'block'; det.textContent = 'Recherche des fuites…';
            const res = await window.aerogel.pw.leaks(p.id);
            det.textContent = '';
            const line = (t, strong) => { const d = document.createElement('div'); d.textContent = t; if (strong) d.style.cssText = 'color:var(--text);font-weight:600'; det.appendChild(d); };
            line(`Ce mot de passe apparaît ${r.pwned.toLocaleString('fr-FR')} fois dans des fuites publiques (Have I Been Pwned). Cette base ne dit pas de quel site il vient.`);
            if (!res || res.error) line('Impossible de vérifier les fuites de l\'adresse e-mail pour le moment.');
            else if (res.noEmail) line('L\'identifiant n\'est pas une adresse e-mail : impossible de chercher les fuites du compte.');
            else if (!res.total) line(`Aucune fuite connue pour ${res.email}. Le mot de passe a sans doute fuité via un autre compte où tu l'utilises.`, true);
            else { line(`${res.email} apparaît dans ${res.total} fuite${res.total > 1 ? 's' : ''} connue${res.total > 1 ? 's' : ''} :`, true); line(res.breaches.join(', ') + (res.total > res.breaches.length ? '…' : '')); line('Source : XposedOrNot. Change le mot de passe sur ces sites, et partout où tu as réutilisé le même.'); }
          });
          lb.classList.remove('primary');
          setTimeout(() => row.after(det), 0);
        }
        tb('Changer', 'Ouvrir la page du site pour changer ce mot de passe (un mot de passe solide est copié pour toi)', async () => { await window.aerogel.pw.change(p.id); Aero.toast('Nouveau mot de passe copié : colle-le sur le site'); }, true);
      }
      btn('copy', 'Copier le mot de passe', async () => { await window.aerogel.pw.copy(p.id); Aero.toast('Mot de passe copié (effacé du presse-papiers dans 30 s)'); });
      btn('edit', 'Modifier', () => {
        editing = p.id;
        $('aUrl').value = p.host; $('aUrl').readOnly = true;
        $('aUser').value = p.username; $('aPw').value = ''; $('aPw').required = false; $('aPw').placeholder = 'Inchangé si vide';
        $('addForm').hidden = false; $('aUser').focus();
      });
      btn('x', 'Supprimer', async () => { if (await window.aerogel.confirm({ icon: 'trash', title: 'Supprimer ce mot de passe ?', message: `${p.username || '(sans identifiant)'} sur ${p.host}. Cette action est définitive.`, ok: 'Supprimer', danger: true })) { await window.aerogel.pw.remove(p.id); load(); } });
      box.appendChild(row);
    }
  }
  const nv = $('never');
  $('neverTitle').hidden = nv.hidden = !data.never.length;
  nv.innerHTML = data.never.map(o => `<div class="hrow"><span style="flex:1">${Aero.esc(Aero.host(o))}</span><button class="icbtn nrm" data-o="${Aero.esc(o)}" aria-label="Retirer ${Aero.esc(Aero.host(o))}">${I.x}</button></div>`).join('');
}
$('never').addEventListener('click', async (e) => { const b = e.target.closest('.nrm'); if (b) { await window.aerogel.pw.neverRemove(b.dataset.o); load(); } });
$('f').addEventListener('input', draw);
$('add').onclick = () => { resetForm(); $('addForm').hidden = false; $('aUrl').focus(); };
$('aCancel').onclick = resetForm;
$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (editing) { await window.aerogel.pw.update(editing, $('aUser').value.trim(), $('aPw').value); resetForm(); load(); Aero.toast('Modifié'); return; }
  const ok = await window.aerogel.pw.add($('aUrl').value.trim(), $('aUser').value.trim(), $('aPw').value);
  if (!ok) { Aero.toast('Adresse de site invalide'); return; }
  resetForm(); load(); Aero.toast('Enregistré');
});
$('imp').onclick = async () => {
  const r = await window.aerogel.pw.importCSV();
  if (!r) return;
  Aero.toast(r.error || `${r.imported} mots de passe importés`); load();
};
async function load() { await Aero.load(); data = await window.aerogel.pw.list(); draw(); drawAudit(); $('audit').hidden = !data.available || !data.items.length; }
$('auBtn').onclick = async () => {
  const b = $('auBtn'); b.disabled = true; b.textContent = 'Vérification…';
  try { await window.aerogel.pw.check(); } catch {}
  b.disabled = false; b.textContent = 'Vérifier maintenant'; load();
};
window.aerogel.onUpdate(load);
load();
