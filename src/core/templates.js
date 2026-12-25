'use strict';
// Geprüfte Vorlagen für häufige Artefakte. Kleine Modelle füllen nur Angaben aus, der Code ist fertig und getestet.

const LOOKS = {
  Werkbank: { grund: '#dfe3dc', flaeche: '#f4f5f0', tinte: '#1a231e', matt: '#5a665f', linie: '#aeb6ab', akzent: '#c23d17', auf: '#ffffff', taste: '#e3e7df', titel: "Bahnschrift,'Franklin Gothic Medium',sans-serif", text: "'Segoe UI',sans-serif", ecke: '3px', rand: '2px solid #1a231e', schatten: 'none' },
  Tischgerät: { grund: '#b9b4a7', flaeche: '#e8e4d9', feld: '#cfd8c1', tinte: '#24221e', matt: '#5f5a4e', linie: '#bdb7a8', akzent: '#e0a800', auf: '#241d00', taste: '#d6d1c3', titel: "'Segoe UI Variable Display','Segoe UI',sans-serif", text: "'Segoe UI',sans-serif", ecke: '16px', rand: '1px solid #8f8a7d', schatten: '0 10px 0 -4px #9d9889' },
  Kassenzettel: { grund: '#5d7282', flaeche: '#fdfdfa', feld: '#ecece6', tinte: '#22262a', matt: '#5f676e', linie: '#b9bdb9', akzent: '#b3202c', auf: '#ffffff', taste: '#eeeeea', titel: "Consolas,'Courier New',monospace", text: "Consolas,'Courier New',monospace", ecke: '0px', rand: 'none', schatten: 'none' },
  Hallenbad: { grund: '#c8e3ea', flaeche: '#ffffff', feld: '#eaf5f8', tinte: '#0c2740', matt: '#4c6678', linie: '#9ccbd7', akzent: '#c73f20', auf: '#ffffff', taste: '#e4f2f5', titel: "'Franklin Gothic Medium','Arial Narrow',sans-serif", text: "Corbel,'Segoe UI',sans-serif", ecke: '0px', rand: 'none', schatten: 'none' },
  Programmheft: { grund: '#173d31', flaeche: '#1f4a3c', tinte: '#f3eed9', matt: '#a9c2b4', linie: '#3f6b5a', akzent: '#f0a03c', auf: '#2a1700', taste: '#2a5747', titel: 'Constantia,Georgia,serif', text: "Candara,'Segoe UI',sans-serif", ecke: '2px', rand: 'none', schatten: 'none' },
  Lichtpause: { grund: '#1f458f', flaeche: '#1a3c80', tinte: '#f2f6ff', matt: '#b4c9f3', linie: '#6f94d8', akzent: '#ffd84d', auf: '#1b2c52', taste: '#24509f', titel: 'Bahnschrift,sans-serif', text: 'Consolas,monospace', ecke: '0px', rand: '1px solid #8fb0ea', schatten: 'none' },
  Spielkarton: { grund: '#f4c430', flaeche: '#fff6d6', feld: '#ffffff', tinte: '#2a1a3e', matt: '#62526f', linie: '#2a1a3e', akzent: '#c9223c', auf: '#ffffff', taste: '#ffe89b', titel: "'Arial Black',Impact,sans-serif", text: "'Trebuchet MS',sans-serif", ecke: '10px', rand: '3px solid #2a1a3e', schatten: '6px 6px 0 #2a1a3e' },
  Nachtzug: { grund: '#14203a', flaeche: '#1d2c4d', tinte: '#efe3c4', matt: '#a9afc0', linie: '#3a4c74', akzent: '#56b8a6', auf: '#0d2320', taste: '#283a61', titel: "'Palatino Linotype',Palatino,serif", text: "Corbel,'Segoe UI',sans-serif", ecke: '6px', rand: 'none', schatten: 'none' },
  Herbarium: { grund: '#eef0e2', flaeche: '#fafbf2', tinte: '#2d2f1f', matt: '#666a4f', linie: '#c5c9ac', akzent: '#8a3358', auf: '#ffffff', taste: '#e4e7d2', titel: "'Sitka Heading',Cambria,serif", text: 'Cambria,Georgia,serif', ecke: '2px', rand: '1px solid #c5c9ac', schatten: 'none' },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const data = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
const str = (v, max, or = '') => (String(v ?? '').replace(/`/g, "'").replace(/\s+/g, ' ').trim().slice(0, max) || or);
const num = (v, or) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : or; };
const list = (v, max) => (Array.isArray(v) ? v : []).slice(0, max);

function page(look, title, css, body, js, hint) {
  const k = LOOKS[look] || LOOKS.Werkbank;
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{--grund:${k.grund};--flaeche:${k.flaeche};--tinte:${k.tinte};--matt:${k.matt};--linie:${k.linie};--akzent:${k.akzent};--auf:${k.auf};--taste:${k.taste};--feld:${k.feld || k.grund}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--grund);color:var(--tinte);font:16px/1.45 ${k.text}}
main{width:min(440px,100%);background:var(--flaeche);border:${k.rand};border-radius:${k.ecke};box-shadow:${k.schatten};padding:24px}
h1{font:600 26px/1.15 ${k.titel};margin:0 0 4px;letter-spacing:-.01em}
p{margin:0}
.leise{color:var(--matt);font-size:14px}
button,input,select{font:inherit;color:inherit}
button{cursor:pointer;min-height:44px;padding:0 16px;border:1px solid var(--linie);border-radius:${k.ecke};background:var(--taste);color:var(--tinte)}
button:active{transform:translateY(2px)}
button:disabled{opacity:.45;cursor:default}
button.haupt{background:var(--akzent);border-color:var(--akzent);color:var(--auf);font-weight:600}
input,select{width:100%;min-height:44px;padding:0 12px;border:1px solid var(--linie);border-radius:${k.ecke};background:var(--feld);color:var(--tinte)}
input::placeholder{color:var(--matt)}
:focus-visible{outline:3px solid var(--akzent);outline-offset:2px}
.zeile{display:flex;gap:8px;flex-wrap:wrap}
.gross{font:600 54px/1 ${k.titel};font-variant-numeric:tabular-nums;letter-spacing:-.02em}
${css}
</style>
</head>
<body>
<main>
<h1>${esc(title)}</h1>
${hint ? `<p class="leise">${esc(hint)}</p>` : ''}
${body}
</main>
<script>
const $ = (id) => document.getElementById(id);
const merken = { lies(k, sonst) { try { return JSON.parse(localStorage.getItem(k)) ?? sonst; } catch { return sonst; } }, schreib(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ohne Speicher geht es auch */ } } };
const schoen = (n) => Number(n.toPrecision(12)).toLocaleString('de-DE', { maximumFractionDigits: 8 });
${js}
</script>
</body>
</html>`;
}

// Rechnet Ausdrücke ohne eval: Punkt vor Strich, Klammern, Prozent, Potenz, Wurzel und benannte Werte.
const RECHNE = `
function rechne(text, werte = {}) {
  const s = text.replace(/\\s+/g, '').replace(/[×·]/g, '*').replace(/[÷:]/g, '/').replace(/[−–]/g, '-').replace(/,/g, '.');
  const teile = s.match(/\\d*\\.?\\d+|[a-zäöüß_][\\wäöüß]*|[-+*/^()%]/gi) || [];
  if (teile.join('') !== s) throw new Error('Das verstehe ich nicht.');
  let i = 0;
  const strich = () => { let a = punkt(); while (teile[i] === '+' || teile[i] === '-') a = teile[i++] === '+' ? a + punkt() : a - punkt(); return a; };
  const punkt = () => { let a = vorzeichen(); while (teile[i] === '*' || teile[i] === '/') { if (teile[i++] === '*') a *= vorzeichen(); else { const b = vorzeichen(); if (b === 0) throw new Error('Durch null geht nicht.'); a /= b; } } return a; };
  const vorzeichen = () => { if (teile[i] === '-') { i++; return -vorzeichen(); } if (teile[i] === '+') i++; return hoch(); };
  const hoch = () => { const a = wert(); if (teile[i] === '^') { i++; return a ** vorzeichen(); } return a; };
  const wert = () => {
    const t = teile[i++];
    if (t === undefined) throw new Error('Da fehlt noch etwas.');
    let a;
    if (t === '(') { a = strich(); if (teile[i] === ')') i++; else if (i < teile.length) throw new Error('Eine Klammer fehlt.'); }
    else if (/^[\\d.]/.test(t)) a = Number(t);
    else if (teile[i] === '(' && { wurzel: 1, sqrt: 1, runde: 1 }[t.toLowerCase()]) { i++; const b = strich(); if (teile[i] === ')') i++; a = t.toLowerCase() === 'runde' ? Math.round(b) : Math.sqrt(b); }
    else if (t in werte) a = werte[t];
    else throw new Error('Das verstehe ich nicht.');
    while (teile[i] === '%') { i++; a /= 100; }
    return a;
  };
  const ergebnis = strich();
  if (i < teile.length) throw new Error('Das verstehe ich nicht.');
  if (!Number.isFinite(ergebnis)) throw new Error('Das lässt sich nicht berechnen.');
  return ergebnis;
}`;
const TON = `
let audio;
function klingel(mal = 3) { try { audio ??= new AudioContext(); for (let i = 0; i < mal; i++) { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .45; o.frequency.value = 880; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.25, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .35); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .4); } } catch { /* kein Ton */ } }`;

const T = {
  rechner: {
    wort: /taschenrechner|calculator|(?:^|\s)rechner\b|mathe\S*\s*rechner/i, look: ['Tischgerät', 'Werkbank', 'Nachtzug'],
    text: 'Taschenrechner mit Tasten und Tastatur',
    felder: { titel: { type: 'string' }, verlauf: { type: 'boolean' }, klammern: { type: 'boolean' } },
    bau: (c, look) => {
      const keys = [...(c.klammern === false ? ['C', '⌫', '%', '÷'] : ['C', '(', ')', '÷']), '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', ',', ...(c.klammern === false ? ['^'] : ['⌫']), '='];
      const label = { C: 'Alles löschen', '⌫': 'Letztes Zeichen löschen', '÷': 'geteilt', '×': 'mal', '−': 'minus', '+': 'plus', '=': 'gleich', ',': 'Komma', '^': 'hoch' };
      return page(look, str(c.titel, 50, 'Taschenrechner'), `
.anzeige{margin:16px 0 14px;padding:12px 14px;background:var(--feld);border:1px solid var(--linie)}
#eingabe{border:0;background:none;padding:0;min-height:40px;font-size:28px;text-align:right}
#ergebnis{min-height:24px;text-align:right;color:var(--matt)}
.tasten{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.tasten button{min-height:56px;padding:0;font-size:21px}
#verlauf{list-style:none;margin:16px 0 0;padding:0;max-height:132px;overflow-y:auto}#verlauf button{width:100%;min-height:34px;padding:0 4px;border:0;border-top:1px solid var(--linie);background:none;text-align:right;font-size:15px}`,
      `<div class="anzeige"><input id="eingabe" type="text" autocomplete="off" spellcheck="false" aria-label="Rechnung" placeholder="0" autofocus><p id="ergebnis" aria-live="polite"></p></div>
<div class="tasten">${keys.map((k) => `<button type="button" data-t="${k}"${label[k] ? ` aria-label="${label[k]}"` : ''}${k === '=' ? ' class="haupt"' : ''}>${k}</button>`).join('')}</div>
${c.verlauf === false ? '' : '<ul id="verlauf" aria-label="Verlauf"></ul>'}`,
      `${RECHNE}
const feld = $('eingabe'), unten = $('ergebnis'), verlauf = $('verlauf');
let fertig = false;
function vorschau() { const t = feld.value; if (!/[-+×÷*\\/^%]/.test(t.slice(1))) { unten.textContent = ''; return; } try { unten.textContent = '= ' + schoen(rechne(t)); } catch { unten.textContent = ''; } }
function setze(z) {
  if (fertig) { if (/[\\d(,]/.test(z)) feld.value = ''; fertig = false; }
  const a = document.activeElement === feld ? feld.selectionStart : feld.value.length, b = document.activeElement === feld ? feld.selectionEnd : a;
  feld.value = feld.value.slice(0, a) + z + feld.value.slice(b);
  feld.setSelectionRange(a + z.length, a + z.length);
  vorschau();
}
function gleich() {
  if (!feld.value.trim()) return;
  try {
    const text = feld.value, e = schoen(rechne(text)).replace(/\\./g, '');
    if (verlauf) { const li = document.createElement('li'), k = document.createElement('button'); k.type = 'button'; k.textContent = text + ' = ' + e; k.onclick = () => { feld.value = e; fertig = true; vorschau(); feld.focus(); }; li.append(k); verlauf.prepend(li); }
    feld.value = e; unten.textContent = text + ' ='; fertig = true;
  } catch (f) { unten.textContent = f.message; }
}
function druecke(t) {
  if (t === '=') gleich();
  else if (t === 'C') { feld.value = ''; unten.textContent = ''; fertig = false; }
  else if (t === '⌫') { feld.value = feld.value.slice(0, -1); fertig = false; vorschau(); }
  else setze(t);
}
document.querySelector('.tasten').addEventListener('click', (e) => { const k = e.target.closest('button'); if (k) { druecke(k.dataset.t); feld.focus(); } });
feld.addEventListener('input', () => { fertig = false; feld.value = feld.value.replace(/\\*/g, '×').replace(/\\//g, '÷'); vorschau(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !(e.target.closest && e.target.closest('button'))) { e.preventDefault(); gleich(); }
  else if (e.key === 'Escape') druecke('C');
  else if (e.target !== feld && /^[\\d+\\-*\\/().,%^]$/.test(e.key) && !e.ctrlKey) { e.preventDefault(); setze(e.key.replace('*', '×').replace('/', '÷').replace('.', ',')); }
  else if (e.target === feld && fertig && /^\\d$/.test(e.key)) { feld.value = ''; fertig = false; }
});`, 'Tippe oder klicke. Enter rechnet aus.');
    },
  },
  timer: {
    wort: /timer|countdown|eieruhr|pomodoro|küchenuhr|wecker/i, look: ['Nachtzug', 'Tischgerät', 'Hallenbad'],
    text: 'Countdown mit festen Zeiten, Pause und Klingel',
    felder: { titel: { type: 'string' }, zeiten: { type: 'array', minItems: 2, maxItems: 5, items: { type: 'object', properties: { name: { type: 'string' }, minuten: { type: 'number' } }, required: ['name', 'minuten'] } } },
    bau: (c, look) => {
      const z = list(c.zeiten, 5).map((x) => ({ name: str(x.name, 24, 'Zeit'), min: Math.min(600, Math.max(0.1, num(x.minuten, 5))) }));
      const times = z.length ? z : [{ name: 'Kurz', min: 5 }, { name: 'Mittel', min: 10 }, { name: 'Lang', min: 25 }];
      return page(look, str(c.titel, 50, 'Timer'), `
.uhr{margin:20px 0 10px}.balken{height:10px;background:var(--grund);border:1px solid var(--linie);margin-bottom:18px}.balken i{display:block;height:100%;width:100%;background:var(--akzent)}
.wahl{margin:18px 0 0;padding-top:16px;border-top:1px solid var(--linie)}.wahl button[aria-pressed=true]{border-color:var(--akzent);box-shadow:inset 0 0 0 1px var(--akzent)}
.eigene{margin-top:10px;display:grid;grid-template-columns:1fr auto;gap:8px}.um #zeit{color:var(--akzent)}`,
      `<div class="uhr"><div class="gross" id="zeit" role="timer">00:00</div><p class="leise" id="stand" aria-live="polite">Bereit</p></div><div class="balken"><i id="rest"></i></div>
<div class="zeile"><button type="button" class="haupt" id="los">Start</button><button type="button" id="zurueck">Zurücksetzen</button></div>
<div class="wahl zeile">${times.map((x, i) => `<button type="button" data-i="${i}" aria-pressed="${!i}">${esc(x.name)}, ${String(x.min).replace('.', ',')} Min.</button>`).join('')}</div>
<form class="eigene" id="eigene"><input id="minuten" type="number" min="0.1" max="600" step="any" placeholder="Eigene Minuten" aria-label="Eigene Minuten"><button>Übernehmen</button></form>`,
      `${TON}
const zeiten = ${data(times)};
let ganz = zeiten[0].min * 60000, rest = ganz, ende = 0, takt = 0;
const malen = () => { const s = Math.max(0, Math.ceil(rest / 1000)), h = Math.floor(s / 3600); $('zeit').textContent = (h ? h + ':' : '') + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); $('rest').style.width = (rest / ganz * 100) + '%'; $('los').textContent = takt ? 'Pause' : rest < ganz && rest > 0 ? 'Weiter' : 'Start'; document.title = takt ? $('zeit').textContent : ${data(str(c.titel, 50, 'Timer'))}; };
const halt = () => { clearInterval(takt); takt = 0; };
function tick() { rest = ende - Date.now(); if (rest <= 0) { rest = 0; halt(); document.body.classList.add('um'); $('stand').textContent = 'Fertig!'; klingel(); } malen(); }
function stelle(min) { halt(); ganz = rest = min * 60000; document.body.classList.remove('um'); $('stand').textContent = 'Bereit'; malen(); }
$('los').onclick = () => { if (takt) { halt(); $('stand').textContent = 'Pause'; malen(); return; } if (rest <= 0) rest = ganz; document.body.classList.remove('um'); ende = Date.now() + rest; takt = setInterval(tick, 200); $('stand').textContent = 'Läuft'; malen(); };
$('zurueck').onclick = () => stelle(ganz / 60000);
const knoepfe = [...document.querySelectorAll('[data-i]')];
knoepfe.forEach((k) => { k.onclick = () => { knoepfe.forEach((x) => x.setAttribute('aria-pressed', String(x === k))); stelle(zeiten[k.dataset.i].min); }; });
$('eigene').onsubmit = (e) => { e.preventDefault(); const m = Number($('minuten').value); if (m > 0 && m <= 600) { knoepfe.forEach((x) => x.setAttribute('aria-pressed', 'false')); stelle(m); } else $('stand').textContent = 'Gib eine Zahl zwischen 0,1 und 600 ein.'; };
malen();`);
    },
  },
  stoppuhr: {
    wort: /stopp?uhr|stopwatch/i, look: ['Hallenbad', 'Werkbank', 'Lichtpause'], text: 'Stoppuhr mit Runden', felder: { titel: { type: 'string' } },
    bau: (c, look) => page(look, str(c.titel, 50, 'Stoppuhr'), `.uhr{margin:20px 0}#runden{margin:18px 0 0;padding:0;list-style:none;max-height:220px;overflow-y:auto;font-variant-numeric:tabular-nums}#runden li{display:flex;justify-content:space-between;padding:8px 0;border-top:1px solid var(--linie)}`,
      '<div class="uhr gross" id="zeit" role="timer">00:00,00</div><div class="zeile"><button type="button" class="haupt" id="los">Start</button><button type="button" id="runde" disabled>Runde</button><button type="button" id="null">Zurücksetzen</button></div><ol id="runden"></ol>',
      `let seit = 0, summe = 0, an = false, letzte = 0, nr = 0, bild = 0;
const jetzt = () => summe + (an ? performance.now() - seit : 0);
const text = (ms) => String(Math.floor(ms / 60000)).padStart(2, '0') + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') + ',' + String(Math.floor(ms / 10) % 100).padStart(2, '0');
const malen = () => { $('zeit').textContent = text(jetzt()); if (an) bild = requestAnimationFrame(malen); };
$('los').onclick = () => { if (an) { summe = jetzt(); an = false; cancelAnimationFrame(bild); } else { seit = performance.now(); an = true; } $('los').textContent = an ? 'Stopp' : 'Weiter'; $('runde').disabled = !an; malen(); };
$('runde').onclick = () => { const t = jetzt(), li = document.createElement('li'); li.innerHTML = '<span></span><span></span>'; li.children[0].textContent = 'Runde ' + ++nr; li.children[1].textContent = text(t - letzte); letzte = t; $('runden').prepend(li); };
$('null').onclick = () => { an = false; cancelAnimationFrame(bild); summe = letzte = nr = 0; $('runden').replaceChildren(); $('los').textContent = 'Start'; $('runde').disabled = true; $('zeit').textContent = text(0); };`),
  },
  liste: {
    wort: /to-?do|aufgaben|einkaufs|packliste|checkliste|merkliste|notizen|notizzettel/i, look: ['Kassenzettel', 'Herbarium', 'Werkbank'], text: 'Liste zum Abhaken, merkt sich alles',
    felder: { titel: { type: 'string' }, platzhalter: { type: 'string' }, eintraege: { type: 'array', maxItems: 8, items: { type: 'string' } } },
    bau: (c, look) => page(look, str(c.titel, 50, 'Aufgaben'), `form{display:grid;grid-template-columns:1fr auto;gap:8px;margin:18px 0 8px}ul{list-style:none;margin:0;padding:0}li{display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--linie)}li label{flex:1;display:flex;gap:12px;align-items:center;min-height:36px;cursor:pointer;overflow-wrap:anywhere}li input{width:20px;height:20px;min-height:0;flex:none;accent-color:var(--akzent)}li.weg span{text-decoration:line-through;color:var(--matt)}li button{border:0;background:none;min-height:36px;color:var(--matt)}.fuss{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:14px}`,
      `<form id="neu"><input id="text" type="text" maxlength="200" autocomplete="off" aria-label="Neuer Eintrag" placeholder="${esc(str(c.platzhalter, 60, 'Was fehlt noch?'))}" autofocus><button class="haupt">Hinzufügen</button></form><ul id="liste"></ul><div class="fuss"><p class="leise" id="stand" aria-live="polite"></p><button type="button" id="auf">Erledigte entfernen</button></div>`,
      `const ort = ${data(`liste-${str(c.titel, 50, 'Aufgaben')}`)};
let alle = merken.lies(ort, ${data(list(c.eintraege, 8).map((x) => str(x, 120)).filter(Boolean).map((t) => ({ t, ok: false })))});
function malen() {
  $('liste').replaceChildren(...alle.map((e, i) => { const li = document.createElement('li'), l = document.createElement('label'), h = document.createElement('input'), s = document.createElement('span'), x = document.createElement('button'); h.type = 'checkbox'; h.checked = e.ok; h.onchange = () => { e.ok = h.checked; sichern(); }; s.textContent = e.t; x.type = 'button'; x.textContent = 'Löschen'; x.setAttribute('aria-label', e.t + ' löschen'); x.onclick = () => { alle.splice(i, 1); sichern(); }; l.append(h, s); li.append(l, x); li.classList.toggle('weg', e.ok); return li; }));
  const offen = alle.filter((e) => !e.ok).length; $('stand').textContent = alle.length ? offen + ' offen, ' + (alle.length - offen) + ' erledigt' : 'Noch nichts auf der Liste.'; $('auf').disabled = offen === alle.length;
}
const sichern = () => { merken.schreib(ort, alle); malen(); };
$('neu').onsubmit = (e) => { e.preventDefault(); const t = $('text').value.trim(); if (!t) return; alle.push({ t, ok: false }); $('text').value = ''; sichern(); $('text').focus(); };
$('auf').onclick = () => { alle = alle.filter((e) => !e.ok); sichern(); };
malen();`),
  },
  umrechner: {
    wort: /umrechn|converter|konverter/i, look: ['Lichtpause', 'Werkbank', 'Hallenbad'], text: 'Umrechner zwischen Einheiten',
    felder: { titel: { type: 'string' }, einheiten: { type: 'array', minItems: 2, maxItems: 8, items: { type: 'object', properties: { name: { type: 'string' }, faktor: { type: 'number' } }, required: ['name', 'faktor'] } } },
    hilfe: 'faktor: wie viele Grundeinheiten 1 dieser Einheit ist, zum Beispiel Meter 1, Kilometer 1000, Zentimeter 0.01.',
    bau: (c, look) => {
      const e = list(c.einheiten, 8).map((x) => ({ n: str(x.name, 30), f: num(x.faktor, 0) })).filter((x) => x.n && x.f > 0);
      const units = e.length > 1 ? e : [{ n: 'Meter', f: 1 }, { n: 'Kilometer', f: 1000 }, { n: 'Zentimeter', f: 0.01 }, { n: 'Zoll', f: 0.0254 }, { n: 'Meilen', f: 1609.344 }];
      const opts = (s) => units.map((x, i) => `<option value="${i}"${i === s ? ' selected' : ''}>${esc(x.n)}</option>`).join('');
      return page(look, str(c.titel, 50, 'Umrechner'), `.paar{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:16px}.paar input{font-size:22px}#tausch{margin-top:12px}#satz{margin-top:16px;padding-top:14px;border-top:1px solid var(--linie)}`,
        `<div class="paar"><input id="a" type="text" inputmode="decimal" value="1" aria-label="Betrag" autofocus><select id="ea" aria-label="Von">${opts(0)}</select></div><div class="paar"><input id="b" type="text" inputmode="decimal" aria-label="Ergebnis"><select id="eb" aria-label="Nach">${opts(1)}</select></div><button type="button" id="tausch">Tauschen</button><p id="satz" aria-live="polite"></p>`,
        `const e = ${data(units)};
const zahl = (t) => Number(t.trim().replace(/\\.(?=\\d{3}(\\D|$))/g, '').replace(',', '.'));
function um(von, nach, evon, enach) { const n = zahl($(von).value); if ($(von).value.trim() === '' || !Number.isFinite(n)) { $(nach).value = ''; $('satz').textContent = 'Gib eine Zahl ein.'; return; } const r = n * e[$(evon).value].f / e[$(enach).value].f; $(nach).value = schoen(r); $('satz').textContent = schoen(zahl($('a').value)) + ' ' + e[$('ea').value].n + ' = ' + $('b').value + ' ' + e[$('eb').value].n; }
const vor = () => um('a', 'b', 'ea', 'eb');
$('a').oninput = $('ea').onchange = $('eb').onchange = vor; $('b').oninput = () => um('b', 'a', 'eb', 'ea');
$('tausch').onclick = () => { const x = $('ea').value; $('ea').value = $('eb').value; $('eb').value = x; vor(); };
vor();`);
    },
  },
  formel: {
    wort: /bmi|trinkgeld|prozentrechner|zins|spritkosten|stromkosten|rabatt|mehrwertsteuer|kostenrechner|\S+rechner/i, look: ['Werkbank', 'Kassenzettel', 'Hallenbad'], text: 'Rechner für eine feste Formel mit eigenen Feldern, zum Beispiel BMI oder Trinkgeld',
    felder: { titel: { type: 'string' }, felder: { type: 'array', minItems: 1, maxItems: 5, items: { type: 'object', properties: { variable: { type: 'string' }, name: { type: 'string' }, einheit: { type: 'string' }, beispiel: { type: 'number' } }, required: ['variable', 'name', 'einheit', 'beispiel'] } }, formel: { type: 'string' }, ergebnis: { type: 'string' }, einheit: { type: 'string' } },
    hilfe: 'variable: ein kurzes Wort mit Kleinbuchstaben. formel benutzt nur diese Variablen, Zahlen, + - * / ^ und Klammern, zum Beispiel gewicht/(groesse/100)^2.',
    gueltig: (c) => { const v = list(c.felder, 5).map((f) => String(f.variable)); if (!v.length || !v.every((x) => /^[a-zäöüß_]\w*$/i.test(x))) return false; try { const f = new (require('node:vm').Script)(`${RECHNE}; rechne(formel, werte)`); const w = Object.fromEntries(list(c.felder, 5).map((x) => [x.variable, num(x.beispiel, 1) || 1])); return Number.isFinite(f.runInNewContext({ formel: String(c.formel), werte: w }, { timeout: 300 })); } catch { return false; } },
    bau: (c, look) => {
      const f = list(c.felder, 5).map((x) => ({ v: String(x.variable), n: str(x.name, 40, x.variable), e: str(x.einheit, 12), b: num(x.beispiel, 1) }));
      return page(look, str(c.titel, 50, 'Rechner'), `label{display:block;margin-top:14px;font-weight:600}.mit{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;margin-top:5px;font-weight:400}.aus{margin-top:20px;padding-top:16px;border-top:2px solid var(--tinte)}#wert{font-size:44px}`,
        `${f.map((x, i) => `<label>${esc(x.n)}<span class="mit"><input id="f${i}" type="text" inputmode="decimal" value="${String(x.b).replace('.', ',')}"${i ? '' : ' autofocus'}><span class="leise">${esc(x.e)}</span></span></label>`).join('')}<div class="aus"><p class="leise">${esc(str(c.ergebnis, 40, 'Ergebnis'))}</p><div><span class="gross" id="wert"></span> ${esc(str(c.einheit, 14))}</div><p class="leise" id="fehler" aria-live="polite"></p></div>`,
        `${RECHNE}
const namen = ${data(f.map((x) => x.v))};
function los() { try { const w = {}; namen.forEach((n, i) => { const t = $('f' + i).value.trim().replace(',', '.'); if (t === '' || !Number.isFinite(Number(t))) throw new Error('Füll alle Felder mit Zahlen aus.'); w[n] = Number(t); }); $('wert').textContent = rechne(${data(String(c.formel))}, w).toLocaleString('de-DE', { maximumFractionDigits: 2 }); $('fehler').textContent = ''; } catch (e) { $('wert').textContent = '–'; $('fehler').textContent = e.message; } }
namen.forEach((_, i) => { $('f' + i).oninput = los; }); los();`);
    },
  },
  zufall: {
    wort: /würfel|glücksrad|zufall|münzwurf|auslosung|losen|entscheid/i, look: ['Spielkarton', 'Programmheft', 'Nachtzug'], text: 'Zieht zufällig aus einer Liste, zum Beispiel Würfel, Namen oder Ideen',
    felder: { titel: { type: 'string' }, knopf: { type: 'string' }, moeglichkeiten: { type: 'array', minItems: 2, maxItems: 20, items: { type: 'string' } } },
    bau: (c, look) => { const m = list(c.moeglichkeiten, 20).map((x) => str(x, 60)).filter(Boolean); const all = m.length > 1 ? m : ['1', '2', '3', '4', '5', '6'];
      return page(look, str(c.titel, 50, 'Würfel'), `#los{width:100%;min-height:56px;margin-top:8px}.feld{display:grid;place-items:center;min-height:150px;margin:18px 0 12px;background:var(--feld);border:1px solid var(--linie);text-align:center;padding:12px}#wahl{font-size:42px;line-height:1.1;overflow-wrap:anywhere}details{margin-top:16px}textarea{width:100%;min-height:120px;margin-top:8px;padding:10px;font:inherit;color:var(--tinte);background:var(--feld);border:1px solid var(--linie)}`,
        `<div class="feld"><div class="gross" id="wahl" aria-live="polite">?</div></div><button type="button" class="haupt" id="los">${esc(str(c.knopf, 24, 'Losen'))}</button><p class="leise" id="alt" style="margin-top:10px"></p><details><summary>Auswahl ändern</summary><textarea id="liste" aria-label="Eine Möglichkeit pro Zeile"></textarea></details>`,
        `$('liste').value = ${data(all.join('\n'))};
const bisher = []; let laeuft = false;
$('los').onclick = () => { const l = $('liste').value.split('\\n').map((x) => x.trim()).filter(Boolean); if (!l.length) { $('alt').textContent = 'Schreib zuerst etwas in die Auswahl.'; return; } if (laeuft) return; laeuft = true; const ziel = l[crypto.getRandomValues(new Uint32Array(1))[0] % l.length]; let n = 0; const dreh = () => { if (n++ < 12) { $('wahl').textContent = l[Math.floor(Math.random() * l.length)]; setTimeout(dreh, 35 + n * 9); } else { $('wahl').textContent = ziel; bisher.unshift(ziel); $('alt').textContent = 'Bisher: ' + bisher.slice(0, 8).join(', '); laeuft = false; } }; dreh(); };`); },
  },
  quiz: {
    wort: /quiz|fragespiel|vokabel|rätselfragen/i, look: ['Spielkarton', 'Hallenbad', 'Programmheft'], text: 'Quiz mit Fragen und Antworten',
    felder: { titel: { type: 'string' }, fragen: { type: 'array', minItems: 3, maxItems: 8, items: { type: 'object', properties: { frage: { type: 'string' }, richtig: { type: 'string' }, falsch: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'string' } } }, required: ['frage', 'richtig', 'falsch'] } } },
    gueltig: (c) => list(c.fragen, 8).length >= 3,
    bau: (c, look) => { const q = list(c.fragen, 8).map((x) => ({ f: str(x.frage, 200), r: str(x.richtig, 100), a: [...new Set(list(x.falsch, 3).map((y) => str(y, 100)).filter((y) => y && y !== str(x.richtig, 100)))] })).filter((x) => x.f && x.r && x.a.length);
      return page(look, str(c.titel, 50, 'Quiz'), `#frage{font-size:20px;margin:16px 0 14px;font-weight:600}#antworten{display:grid;gap:8px}#antworten button{text-align:left;min-height:50px;padding:8px 16px}.gut{border-color:var(--akzent)!important;box-shadow:inset 0 0 0 2px var(--akzent);opacity:1!important}.fuss{display:flex;justify-content:space-between;align-items:center;margin-top:16px;min-height:44px}`,
        '<p class="leise" id="nr" style="margin-top:8px"></p><p id="frage"></p><div id="antworten"></div><div class="fuss"><p id="stand" aria-live="polite"></p><button type="button" class="haupt" id="weiter" hidden>Weiter</button></div>',
        `const q = ${data(q)}; let i = 0, punkte = 0;
const misch = (l) => l.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
function zeig() { $('weiter').hidden = true; $('stand').textContent = ''; if (i >= q.length) { $('nr').textContent = ''; $('frage').textContent = punkte + ' von ' + q.length + ' richtig'; $('antworten').replaceChildren(); $('weiter').hidden = false; $('weiter').textContent = 'Noch einmal'; i = -1; return; } const x = q[i]; $('nr').textContent = 'Frage ' + (i + 1) + ' von ' + q.length; $('frage').textContent = x.f; $('weiter').textContent = 'Weiter'; $('antworten').replaceChildren(...misch([x.r, ...x.a]).map((t) => { const k = document.createElement('button'); k.type = 'button'; k.textContent = t; k.onclick = () => { const ok = t === x.r; if (ok) punkte++; $('stand').textContent = ok ? 'Richtig!' : 'Leider nicht.'; for (const b of $('antworten').children) { b.disabled = true; if (b.textContent === x.r) b.classList.add('gut'); } $('weiter').hidden = false; $('weiter').focus(); }; return k; })); }
$('weiter').onclick = () => { if (i < 0) punkte = 0; i++; zeig(); }; zeig();`); },
  },
  ausgaben: {
    wort: /ausgaben|haushaltsbuch|budget|kassenbuch|geld.?tracker/i, look: ['Kassenzettel', 'Herbarium', 'Werkbank'], text: 'Beträge eintragen und zusammenzählen', felder: { titel: { type: 'string' }, budget: { type: 'number' } },
    bau: (c, look) => page(look, str(c.titel, 50, 'Ausgaben'), `form{display:grid;grid-template-columns:1fr 110px;gap:8px;margin:18px 0 8px}form button{grid-column:1/-1}ul{list-style:none;margin:0;padding:0}li{display:grid;grid-template-columns:1fr auto auto;gap:10px;align-items:center;border-bottom:1px dashed var(--linie);min-height:44px;overflow-wrap:anywhere}li button{border:0;background:none;color:var(--matt)}.summe{display:flex;justify-content:space-between;align-items:baseline;margin-top:14px;font-size:22px;font-weight:700}`,
      '<form id="neu"><input id="was" type="text" maxlength="80" placeholder="Wofür?" aria-label="Wofür" autofocus><input id="betrag" type="text" inputmode="decimal" placeholder="0,00" aria-label="Betrag in Euro"><button class="haupt">Eintragen</button></form><ul id="liste"></ul><div class="summe"><span>Summe</span><span id="summe"></span></div><p class="leise" id="stand" aria-live="polite"></p>',
      `const ort = ${data(`ausgaben-${str(c.titel, 50, 'Ausgaben')}`)}, budget = ${Math.max(0, num(c.budget, 0))}; let alle = merken.lies(ort, []);
const euro = (n) => n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
function malen() { $('liste').replaceChildren(...alle.map((e, i) => { const li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('span'), x = document.createElement('button'); a.textContent = e.w; b.textContent = euro(e.b); x.type = 'button'; x.textContent = 'Löschen'; x.setAttribute('aria-label', e.w + ' löschen'); x.onclick = () => { alle.splice(i, 1); sichern(); }; li.append(a, b, x); return li; })); const s = alle.reduce((n, e) => n + e.b, 0); $('summe').textContent = euro(s); $('stand').textContent = budget ? (s > budget ? euro(s - budget) + ' über dem Budget' : 'Noch ' + euro(budget - s) + ' übrig') : ''; }
const sichern = () => { merken.schreib(ort, alle); malen(); };
$('neu').onsubmit = (e) => { e.preventDefault(); const b = Number($('betrag').value.trim().replace(/\\.(?=\\d{3})/g, '').replace(',', '.')); if (!$('was').value.trim() || !(b > 0)) { $('stand').textContent = 'Trag ein, wofür, und einen Betrag größer als null.'; return; } alle.push({ w: $('was').value.trim(), b }); $('was').value = $('betrag').value = ''; sichern(); $('was').focus(); };
malen();`),
  },
};

const F = (variable, name, einheit, beispiel) => ({ variable, name, einheit, beispiel });
const FORMULAS = [
  [/\bbmi\b|body.?mass/i, { titel: 'BMI-Rechner', felder: [F('gewicht', 'Gewicht', 'kg', 70), F('groesse', 'Größe', 'cm', 175)], formel: 'gewicht/(groesse/100)^2', ergebnis: 'Dein BMI', einheit: '' }],
  [/trinkgeld/i, { titel: 'Trinkgeld-Rechner', felder: [F('rechnung', 'Rechnung', '€', 48.5), F('prozent', 'Trinkgeld', '%', 10), F('personen', 'Personen', '', 2)], formel: 'rechnung*(1+prozent/100)/personen', ergebnis: 'Jede Person zahlt', einheit: '€' }],
  [/sprit|benzin|tank/i, { titel: 'Spritkosten', felder: [F('strecke', 'Strecke', 'km', 250), F('verbrauch', 'Verbrauch', 'l/100 km', 6.5), F('preis', 'Preis je Liter', '€', 1.75)], formel: 'strecke/100*verbrauch*preis', ergebnis: 'Die Fahrt kostet', einheit: '€' }],
  [/strom/i, { titel: 'Stromkosten', felder: [F('watt', 'Leistung', 'W', 120), F('stunden', 'Stunden pro Tag', 'h', 4), F('preis', 'Preis je kWh', '€', 0.35)], formel: 'watt/1000*stunden*365*preis', ergebnis: 'Kosten im Jahr', einheit: '€' }],
  [/rabatt/i, { titel: 'Rabatt-Rechner', felder: [F('preis', 'Alter Preis', '€', 80), F('rabatt', 'Rabatt', '%', 20)], formel: 'preis*(1-rabatt/100)', ergebnis: 'Neuer Preis', einheit: '€' }],
  [/mehrwertsteuer|mwst/i, { titel: 'Mehrwertsteuer', felder: [F('netto', 'Netto', '€', 100), F('satz', 'Steuersatz', '%', 19)], formel: 'netto*(1+satz/100)', ergebnis: 'Brutto', einheit: '€' }],
  [/zins|sparplan/i, { titel: 'Zinseszins', felder: [F('start', 'Startbetrag', '€', 1000), F('zins', 'Zinsen pro Jahr', '%', 3), F('jahre', 'Jahre', '', 10)], formel: 'start*(1+zins/100)^jahre', ergebnis: 'Am Ende', einheit: '€' }],
  [/prozent/i, { titel: 'Prozentrechner', felder: [F('prozent', 'Prozent', '%', 15), F('wert', 'von', '', 80)], formel: 'prozent/100*wert', ergebnis: 'Ergebnis', einheit: '' }],
];
const preset = (key, text) => (key === 'formel' ? FORMULAS.find(([re]) => re.test(text))?.[1] : key === 'rechner' && text.length < 70 ? { titel: 'Taschenrechner', verlauf: true, klammern: true } : null) || null;

/** Passt eine Vorlage zum Auftrag? Die Reihenfolge zählt: Besonderes vor Allgemeinem. */
const ORDER = ['stoppuhr', 'timer', 'umrechner', 'quiz', 'ausgaben', 'zufall', 'liste'];
function match(text) {
  const t = String(text);
  for (const k of ORDER) if (T[k].wort.test(t)) return k;
  if (/taschenrechner|calculator|mathe\S*[\s-]*rechner|(?:^|\s)(?:einfachen?\s+)?rechner(?:\s|$|\.)/i.test(t) && !/bmi|trinkgeld|zins|sprit|strom|rabatt|mehrwert/i.test(t)) return 'rechner';
  return T.formel.wort.test(t) ? 'formel' : null;
}
const schema = (k) => ({ type: 'object', properties: T[k].felder, required: Object.keys(T[k].felder) });
const valid = (k, c) => !!c && (!T[k].gueltig || T[k].gueltig(c));
const build = (k, config, look) => T[k].bau(config || {}, LOOKS[look] ? look : T[k].look[0]);

// Farbwünsche in der Sprache der Person
const COLORS = [[/nacht|dunkel|schwarz|dark/i, 'Nachtzug'], [/blaupause|knallblau|(?:^|\s)blau/i, 'Lichtpause'], [/hellblau|türkis/i, 'Hallenbad'], [/grün/i, 'Programmheft'], [/gelb|bunt|comic|fröhlich/i, 'Spielkarton'], [/lila|rosa|pink|violett/i, 'Herbarium'], [/rot(?:e|es|en)?(?:\s|$)/i, 'Kassenzettel'], [/grau|retro|beige/i, 'Tischgerät'], [/hell|weiß|schlicht/i, 'Werkbank']];
const lookFrom = (text) => COLORS.find(([re]) => re.test(text))?.[1] || null;

module.exports = { preset, lookFrom, match, schema, valid, build, TEMPLATES: T, LOOKS };
