// Leiste des eingebauten Browsers: Adresse, Zurück, Vor, Neu laden.
const $ = (id) => document.getElementById(id);
const b = window.kaminBrowser;
let editing = false;

function show(s) {
  if (!s) return;
  $('zurueck').disabled = !s.back;
  $('vor').disabled = !s.forward;
  $('laden').hidden = !s.loading;
  $('ki').hidden = !s.agent;
  if (!editing) $('adresse').value = s.url || '';
  $('adresse').title = s.fehler || '';
}

$('adresse').addEventListener('focus', () => { editing = true; $('adresse').select(); });
$('adresse').addEventListener('blur', () => { editing = false; });
$('leiste').addEventListener('submit', async (e) => {
  e.preventDefault();
  editing = false;
  $('adresse').blur();
  try { show(await b.call('go', $('adresse').value)); } catch (err) { $('adresse').title = err.message; }
});
for (const [id, what] of [['zurueck', 'back'], ['vor', 'forward'], ['neu', 'reload'], ['extern', 'external']]) {
  $(id).addEventListener('click', async () => show(await b.call(what)));
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'F5') { e.preventDefault(); b.call('reload'); }
  if (e.altKey && e.key === 'ArrowLeft') b.call('back');
  if (e.altKey && e.key === 'ArrowRight') b.call('forward');
  if ((e.ctrlKey && e.key.toLowerCase() === 'l') || e.key === 'F6') { e.preventDefault(); $('adresse').focus(); }
});
b.onState(show);
b.call('state').then(show);
