'use strict';
const t = document.getElementById('t'), st = document.getElementById('st');
let timer = null;
const words = () => { const n = (t.value.trim().match(/\S+/g) || []).length; return `${n} mot${n > 1 ? 's' : ''}`; };
async function init() {
  await Aero.load();
  const d = await window.aerogel.notesGet();
  t.value = (d && d.text) || '';
  st.textContent = `${words()} · enregistré`;
  t.focus(); t.setSelectionRange(t.value.length, t.value.length);
}
t.addEventListener('input', () => {
  st.textContent = `${words()} · …`;
  clearTimeout(timer);
  timer = setTimeout(async () => { await window.aerogel.notesSet(t.value); st.textContent = `${words()} · enregistré`; }, 500);
});
document.getElementById('copy').onclick = () => { navigator.clipboard.writeText(t.value).then(() => Aero.toast('Copié')).catch(() => {}); };
addEventListener('beforeunload', () => { window.aerogel.notesSet(t.value); });
window.aerogel.onUpdate(() => Aero.load());
init();
