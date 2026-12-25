'use strict';
// Studio: /artifact baut kleine fertige Programme, /design zusätzlich mit echtem Gestaltungsauftrag.
// Der Code wird geprüft, bevor die Person ihn sieht: erst gelesen, dann im Probelauf wirklich bedient.
// Kleine Modelle füllen für Häufiges nur geprüfte Vorlagen aus (templates.js).
const vm = require('node:vm');
const prompt = require('./prompt');
const templates = require('./templates');

const BUILD = `Du baust fertige kleine Programme und Seiten als EINE HTML-Datei.
Regeln:
- Antworte mit einem kurzen Satz und danach genau einem \`\`\`html-Codeblock mit der vollständigen Datei von <!doctype html> bis </html>. Nie nur Ausschnitte, nie Platzhalter wie "Rest bleibt gleich".
- CSS und JavaScript stehen in der Datei. Keine externen Dateien, Schriften, Bilder oder Bibliotheken.
- Alles funktioniert wirklich: jeder Knopf, jede Eingabe, auch mit der Tastatur. Denk an leere und falsche Eingaben.
- Rechne nie mit eval auf Eingaben. Teilen durch null und lange Zahlen sauber behandeln.
- Passt auf schmale und breite Fenster. Sprache der Oberfläche: Deutsch. <title> gesetzt.
- Wenn die Person etwas ändern will, nimm die letzte Fassung und gib sie mit der Änderung vollständig neu aus.`;

const TASTE = `Gestaltungsauftrag. Die Seite soll aussehen wie von einer Gestalterin entworfen, nicht wie von einer KI:
- Eine starke Idee aus dem Thema selbst. Alles andere bleibt ruhig.
- Nimm genau die Farben und Schriften der Richtung unten. Ein Akzent, sparsam benutzt.
- Klare Größenstufen bei der Schrift, Abstände im 4er-Raster, linksbündig, wenn nichts dagegen spricht.
- Unterschiedliche Dinge sehen unterschiedlich aus. Nicht alles in gleiche runde Karten stecken.
- Sichtbarer Tastaturfokus, Textkontrast mindestens 4,5 zu 1, Bewegung nur als Antwort auf eine Handlung.
- Echte, konkrete Texte zum Thema. Kein Blindtext, keine Werbesprüche.
Verboten: lila oder blaue Verläufe, Verlaufstext, Milchglas, Emojis als Symbole, weiche graue Schatten unter allem, Pillen-Etiketten über Überschriften, GROSSGESCHRIEBENE Etiketten, drei gleiche Vorteils-Karten, Inter, Roboto oder Poppins.`;

// Handgemachte Richtungen mit Schriften, die jedes Windows hat. Drei davon stehen jeweils zur Wahl.
const DIRECTIONS = [
  { name: 'Werkbank', stimmung: 'Werkzeuge, Rechner, Messen, Technik', farben: 'Grund #dfe3dc, Fläche #f4f5f0, Tinte #1a231e, Akzent #d6481f, Linien #aeb6ab', schrift: "Titel und Zahlen: Bahnschrift, 'Franklin Gothic Medium', sans-serif; Text: 'Segoe UI', sans-serif", form: 'Ecken 2px, feste Linien statt Schatten, große Ziffern mit tabular-nums, dichte Anordnung wie auf einer Frontplatte' },
  { name: 'Tischgerät', stimmung: 'Taschenrechner, Uhren, Timer, Alltagshelfer', farben: 'Grund #b9b4a7, Gehäuse #e8e4d9, Tasten #2b2a28 mit Schrift #f5f2ea, Akzent #e0a800 mit Schrift #241d00, Anzeige #c9d2bb mit Schrift #20261a', schrift: "'Segoe UI Variable Display', 'Segoe UI', sans-serif; Anzeige: Consolas, monospace", form: 'wie ein echtes Gerät aus den Siebzigern: runde Tasten mit 1px Kante, die beim Drücken 2px einsinken, ein einziger farbiger Knopf' },
  { name: 'Kassenzettel', stimmung: 'Listen, Kosten, Haushalt, Notizen', farben: 'Grund #5d7282, Papier #fdfdfa, Tinte #22262a, Akzent #b3202c', schrift: 'Consolas, "Courier New", monospace', form: 'schmaler Papierstreifen mit gezackter Unterkante per clip-path, gestrichelte Trennlinien, Beträge rechtsbündig' },
  { name: 'Hallenbad', stimmung: 'Sport, Gesundheit, Reisen, Wetter', farben: 'Grund #c8e3ea, Fläche #ffffff, Tinte #0c2740, Akzent #ee5a3a, Kachellinie #9ccbd7', schrift: "Titel: 'Franklin Gothic Medium', 'Arial Narrow', sans-serif; Text: Corbel, 'Segoe UI', sans-serif", form: 'Kachelraster als Grundlage, große ruhige Flächen, Ecken 0, Titel sehr groß und eng' },
  { name: 'Programmheft', stimmung: 'Kultur, Geschichten, Essen, Veranstaltungen', farben: 'Grund #173d31, Tinte #f3eed9, Akzent #f0a03c, Nebenfarbe #7fa58f', schrift: "Titel: Constantia, Georgia, serif; Text: Candara, 'Segoe UI', sans-serif", form: 'asymmetrische Spalten, riesiger Titel, feine Linien in der Nebenfarbe, keine Karten' },
  { name: 'Lichtpause', stimmung: 'Planen, Lernen, Bauen, Daten', farben: 'Grund #1f458f, Linien #8fb0ea, Tinte #f2f6ff, Akzent #ffd84d', schrift: "Titel: Bahnschrift, sans-serif; Text: Consolas, monospace", form: 'technische Zeichnung: feines Raster, Maßlinien, nur Umrisse, Akzent nur für den aktiven Wert' },
  { name: 'Spielkarton', stimmung: 'Spiele, Kinder, Quiz, Spaß', farben: 'Grund #f4c430, Fläche #fff6d6, Tinte #2a1a3e, Akzent #d8324a, Zweitfarbe #1f8a70', schrift: "Titel: 'Arial Black', Impact, sans-serif; Text: 'Trebuchet MS', sans-serif", form: 'dicke 3px Umrisse in Tinte, harter Versatzschatten 5px ohne Unschärfe, leicht gedrehte Elemente' },
  { name: 'Nachtzug', stimmung: 'Musik, Konzentration, Uhren, Abend', farben: 'Grund #14203a, Fläche #1d2c4d, Tinte #efe3c4, Akzent #56b8a6, Warnfarbe #e8795a', schrift: "Titel: 'Palatino Linotype', Palatino, serif; Text: Corbel, 'Segoe UI', sans-serif", form: 'viel Dunkel, warmes Licht nur dort, wo etwas passiert, waagerechte Bänder wie Abteilfenster' },
  { name: 'Herbarium', stimmung: 'Natur, Pflege, Tagebuch, Sammeln', farben: 'Grund #eef0e2, Tinte #2d2f1f, Akzent #8a3358, Zweitfarbe #6f7f3a, Linien #c5c9ac', schrift: "Titel: 'Sitka Heading', Cambria, serif; Text: Cambria, Georgia, serif", form: 'wie ein Sammelblatt: beschriftete Fundstücke, handschriftartige Kursive für Notizen, viel Rand' },
];
const show = (d) => `${d.name}\nFarben: ${d.farben}\nSchriften: ${d.schrift}\nForm: ${d.form}`;

const BRIEF = (names) => ({
  type: 'object',
  properties: {
    richtung: { type: 'string', enum: names }, fuer_wen: { type: 'string' }, idee: { type: 'string' }, aufbau: { type: 'string' },
    besonderes: { type: 'string' }, weglassen: { type: 'string' },
  },
  required: ['richtung', 'fuer_wen', 'idee', 'aufbau', 'besonderes', 'weglassen'],
});

/** Letzte vollständige HTML-Datei aus einer Antwort. */
function extract(text) {
  const blocks = [...String(text).matchAll(/```[ \t]*([\w-]*)[^\n]*\n([\s\S]*?)(?:\n```|$)/g)].map((m) => m[2]).filter((c) => /<!doctype html|<html[\s>]|<body[\s>]|<svg[\s>]/i.test(c));
  return blocks.at(-1) || '';
}

/** Findet Fehler, ohne den Code auszuführen. */
function check(html) {
  if (!html) return ['Es fehlt der html-Codeblock mit der vollständigen Datei.'];
  const out = [];
  if (!/<\/html>\s*$/i.test(html)) out.push('Die Datei hört vor </html> auf. Schreib sie kürzer, aber vollständig.');
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc=|type=["']?(module|importmap|application|text\/(?!javascript))/i.test(m[1])) continue;
    try { new vm.Script(m[2], { filename: 'seite.js' }); } catch (e) { out.push(`JavaScript-Fehler: ${e.message}${/seite\.js:(\d+)/.exec(e.stack)?.[1] ? ` (Zeile ${/seite\.js:(\d+)/.exec(e.stack)[1]} im Skript)` : ''}`); }
  }
  const ids = new Set([...html.matchAll(/\bid=["']?([\w-]+)/g)].map((m) => m[1]));
  for (const m of html.matchAll(/getElementById\(\s*["']([\w-]+)["']\s*\)/g)) if (!ids.has(m[1]) && !html.includes(`id = '${m[1]}'`) && !html.includes(`.id="${m[1]}"`)) out.push(`Das Skript sucht ein Element mit der id „${m[1]}“, das es nicht gibt.`);
  if (/<(script|link|img)\b[^>]*(src|href)=["']https?:/i.test(html)) out.push('Die Datei lädt etwas aus dem Internet. Baue es selbst ein.');
  return [...new Set(out)].slice(0, 6);
}

/** Typische Merkmale von KI-Seiten. */
function cliches(html) {
  const css = html.toLowerCase();
  const out = [];
  const hit = (cond, text) => { if (cond) out.push(text); };
  const gradients = css.match(/(linear|radial|conic)-gradient\([^;]*/g) || [];
  hit(gradients.some((g) => /#(667eea|764ba2|6366f1|8b5cf6|a855f7|7c3aed|4f46e5|ec4899|3b82f6|06b6d4)|purple|violet|indigo/.test(g)), 'Lila oder blauer Verlauf: ersetze ihn durch eine Vollfarbe der Richtung.');
  hit(/background-clip:\s*text/.test(css), 'Verlaufstext: nimm eine Vollfarbe.');
  hit(/backdrop-filter/.test(css), 'Milchglas: nimm eine deckende Fläche.');
  hit(/font-family:[^;]*(inter|roboto|poppins|montserrat)\b/.test(css), 'Standardschrift: nimm die Schriften der Richtung.');
  hit(/\p{Extended_Pictographic}/u.test(html.replace(/[©®™✓✔✕✖×÷←→↑↓⌫]/gu, '')), 'Emojis als Symbole: ersetze sie durch Text oder einfache SVG-Formen.');
  hit((css.match(/box-shadow:[^;]*rgba?\(0,\s*0,\s*0/g) || []).length >= 2, 'Überall der gleiche weiche Schatten: entferne ihn oder nimm Linien.');
  const radii = (css.match(/border-radius:\s*([\d.]+(?:px|rem|em))/g) || []).map((r) => r.replace(/.*:\s*/, ''));
  hit(radii.length >= 4 && new Set(radii).size === 1, 'Alle Ecken haben denselben Radius: unterscheide nach Aufgabe.');
  hit(/text-transform:\s*uppercase/.test(css), 'Großgeschriebene Etiketten: schreib sie normal.');
  const lum = (hex) => { const n = parseInt(hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex, 16); return [16, 8, 0].reduce((s, b, i) => { const c = ((n >> b) & 255) / 255; return s + [0.2126, 0.7152, 0.0722][i] * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); }, 0); };
  const vars = Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*#([\da-f]{6}|[\da-f]{3})\b/g)].map((m) => [m[1], m[2]]));
  const hex = (v) => /#([\da-f]{6}|[\da-f]{3})\b/.exec(v || '')?.[1] || vars[/var\((--[\w-]+)/.exec(v || '')?.[1]];
  const prop = (rule, name) => new RegExp(`(?:^|[;{\\s])${name}:\\s*([^;}]+)`).exec(rule)?.[1];
  const style = css.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] || '';
  const rules = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
  const page = hex(rules.map(([s, r]) => (/(^|,\s*)(body|html)\b/.test(s) ? prop(r, 'background(?:-color)?') : '')).find(Boolean));
  for (const [sel, rule] of rules) {
    const ink = hex(prop(rule, 'color'));
    const ground = hex(prop(rule, 'background(?:-color)?')) || (/^(h[1-3]|p|header|footer)\b/.test(sel) ? page : null);
    if (!ink || !ground) continue;
    const [a, b] = [lum(ink), lum(ground)].sort((x, y) => y - x);
    if ((a + 0.05) / (b + 0.05) < 3) { out.push(`Kaum lesbar: ${sel.slice(0, 40)} hat Schrift #${ink} auf #${ground}. Nimm einen viel stärkeren Kontrast.`); break; }
  }
  hit(/lorem ipsum/.test(css), 'Blindtext: schreib echte Texte.');
  hit(!/:focus-visible|:focus\b/.test(css), 'Kein sichtbarer Tastaturfokus: ergänze :focus-visible.');
  return out.slice(0, 6);
}

const SMALL = 6; // Milliarden Parameter. Darunter klappt freies Programmieren zu selten.

/** Das Modell füllt die Angaben einer Vorlage aus. Liefert { html, title, same } oder null. */
async function fromTemplate({ json, chat, key, request, look }) {
  const t = templates.TEMPLATES[key];
  const before = chat.template?.key === key ? chat.template : null;
  const ask = (extra = '') => json([{ role: 'user', content: `${before ? `Bisherige Angaben:\n${JSON.stringify(before.config)}\n\nÄnderungswunsch: ` : 'Auftrag: '}${prompt.clip(request, 1500).text}\n\nFülle die Angaben für „${t.text}“ aus. ${before ? 'Übernimm alles, was nicht geändert werden soll.' : 'Denk dir passende Werte aus, wenn nichts genannt ist.'} Alles auf Deutsch. ${t.hilfe || ''}${extra}` }], templates.schema(key), 900);
  // „nenn ihn …“ setzt Kamin selbst um, kleine Modelle übersehen das gern.
  const name = /\b(?:nenn\w*|titel|überschrift)\s+(?:(?:ihn|es|sie|das|den|die|soll|ist|in|zu|lautet)\s+)*["„“']?([^"„“'.,!?\n]{2,40})/i.exec(request)?.[1]?.trim();
  const onlyLook = before && (name || templates.lookFrom(request)) && request.length < 70;
  let config = onlyLook ? { ...before.config } : (!before && templates.preset(key, request)) || await ask();
  if (!templates.valid(key, config)) config = await ask(' Achte genau auf die Regeln für die Felder.');
  if (!templates.valid(key, config)) { if (!before) return null; config = before.config; }
  if (before && name) config = { ...config, titel: name };
  const next = templates.lookFrom(request) || before?.look || look || t.look[0];
  const same = !!before && before.look === next && JSON.stringify(before.config) === JSON.stringify(config);
  chat.template = { key, config, look: next };
  return { html: templates.build(key, config, next), title: config.titel || 'Artefakt', same };
}

/** Führt den ganzen Ablauf aus. Liefert { stats, finish }. */
async function run({ service, chat, model, ctx, level, sources, answer, say, take, restart, signal, choose = Math.random }) {
  const design = chat.mode === 'design';
  const json = (messages, schema, max) => service.goals.json(model, messages, schema, max, signal);
  const user = chat.messages.at(-1);

  if (design && !chat.design) {
    say({ phase: 'entwirft' });
    const pool = [...DIRECTIONS];
    const pick = Array.from({ length: 3 }, () => pool.splice(Math.floor(choose() * pool.length), 1)[0]);
    const brief = await json([{ role: 'user', content: `Auftrag: ${prompt.clip(user.content, 3000).text}\n\nDu leitest die Gestaltung. Schreib einen knappen Entwurf, je Feld höchstens zwei Sätze. "idee" ist ein einziger Einfall, der aus dem Thema kommt und in Erinnerung bleibt. Wähle die passendste Richtung:\n${pick.map((d) => `${d.name}: ${d.stimmung}. ${d.form}`).join('\n')}` }], BRIEF(pick.map((d) => d.name)), 700);
    const dir = pick.find((d) => d.name === brief?.richtung) || pick[0];
    chat.design = { name: dir.name, brief: brief ? `Für wen: ${brief.fuer_wen}\nIdee: ${brief.idee}\nAufbau: ${brief.aufbau}\nBesonderes: ${brief.besonderes}\nWeglassen: ${brief.weglassen}` : '' };
    take({ content: '', reasoning: `Gestaltungsrichtung: ${dir.name}\n${chat.design.brief}\n\n` });
  }
  const dir = design && DIRECTIONS.find((d) => d.name === chat.design.name);
  const system = design ? `${BUILD}\n\n${TASTE}\n\nRichtung: ${show(dir)}\n\nEntwurf:\n${chat.design.brief}` : `${BUILD}\n- Gestalte schlicht und eigenständig: eine Akzentfarbe, klare Schriftgrößen, keine Verläufe, keine Emojis.`;

  const first = chat.messages.find((m) => m.role === 'user')?.content || '';
  const small = !!model.totalB && model.totalB < SMALL;
  const key = chat.template?.key || templates.match(user.content) || templates.match(first);
  const calc = key === 'rechner';
  const previous = extract([...chat.messages].reverse().find((m) => m.role === 'assistant' && extract(m.content))?.content || '');
  // Erst lesen, dann wirklich bedienen. Ohne Fenster (Tests) entfällt der Probelauf.
  const test = async (html) => {
    const found = check(html);
    if (found.length || !service.tester) return found;
    say({ phase: 'probiert' });
    return service.tester(html, { rechner: calc, still: design && !key });
  };
  const deliver = (made, text) => { restart({ phase: 'probiert' }); take({ content: `${text}\n\n\`\`\`html\n${made.html}\n\`\`\``, reasoning: '' }); answer.mode = chat.mode; };

  if (key && (small || chat.template)) {
    say({ phase: 'baut' });
    const made = await fromTemplate({ json, chat, key, request: user.content, look: chat.design?.name });
    if (made) {
      const errors = await test(made.html);
      if (!errors.length) {
        deliver(made, made.same ? 'Ich habe alles noch einmal ausprobiert: Tippen und Klicken funktionieren.' : `${made.title} ist fertig und ausprobiert.`);
        if (made.same && previous) answer.notes.push('An den Angaben hat sich nichts geändert. Was die Vorlage nicht vorsieht, kann ein Modell ab 9B frei dazubauen.');
        return { stats: null, finish: 'stop' };
      }
    }
    delete chat.template;
  }

  const build = async (messages) => {
    const built = await prompt.fit({ chat: { ...chat, messages }, system, ctx, vision: !!model.mmproj, sources, replyShare: 0.6 }, (t) => service.runner.count(t, signal));
    for (const n of built.notes) if (!answer.notes.includes(n)) answer.notes.push(n);
    return service.runner.chat({ messages: built.messages, max_tokens: built.maxTokens, temperature: design ? 0.6 : 0.4, cache_prompt: true, ...service.thinkFor(model, level.id, Math.floor(built.maxTokens * 0.6)) }, { signal, onDelta: take });
  };

  // Bei einer Beschwerde hilft dem Modell, was in der letzten Fassung wirklich kaputt ist.
  let messages = chat.messages;
  if (previous) {
    const broken = await test(previous);
    if (broken.length) messages = [...chat.messages.slice(0, -1), { ...user, content: `${user.content}\n\nBeim Ausprobieren der letzten Fassung fiel auf:\n- ${broken.join('\n- ')}` }];
  }
  const judge = async () => {
    const html = extract(answer.content);
    const errors = await test(html);
    if (previous && html === previous) errors.push('Du hast nichts geändert. Setz den Wunsch der Person wirklich um.');
    return { text: answer.content, errors, looks: design ? cliches(html) : [] };
  };

  say({ phase: 'baut' });
  let out = await build(messages);
  let best = await judge();
  const rounds = level.id === 'sofort' ? 1 : level.id === 'max' ? 3 : 2;
  for (let i = 0; i < rounds && (best.errors.length || best.looks.length); i++) {
    const todo = [...best.errors, ...best.looks];
    take({ content: '', reasoning: `\n\n${best.errors.length ? 'Beim Ausprobieren gefunden' : 'Feinschliff'}:\n- ${todo.join('\n- ')}\n` });
    restart({ phase: best.errors.length ? 'repariert' : 'poliert' });
    const again = await build([...messages, { id: 'a', role: 'assistant', content: best.text }, { id: 'b', role: 'user', content: `Verbessere genau diese Punkte und gib die ganze Datei neu aus:\n- ${todo.join('\n- ')}` }]);
    const next = await judge();
    // Nur übernehmen, wenn es wirklich besser wurde.
    if (next.errors.length * 10 + next.looks.length < best.errors.length * 10 + best.looks.length) { best = next; out = again; } else { restart({ phase: 'poliert' }); take({ content: best.text, reasoning: '' }); break; }
  }
  // Bleibt es kaputt und gibt es eine geprüfte Vorlage, bekommt die Person lieber die.
  if (best.errors.length && key) {
    const made = await fromTemplate({ json, chat, key, request: first === user.content ? first : `${first}\n${user.content}`, look: chat.design?.name });
    if (made && !(await test(made.html)).length) {
      deliver(made, `${made.title} ist fertig und ausprobiert.`);
      answer.notes.push('Der selbst geschriebene Code hatte Fehler. Darum hat Kamin eine geprüfte Vorlage genommen.');
      return out;
    }
  }
  if (best.errors.length) answer.notes.push(`Beim Ausprobieren fiel auf: ${best.errors[0]}`);
  if (small) answer.notes.push(`${model.title} ist zum freien Bauen sehr klein. Deutlich besser wird es mit einem Modell ab 9B.`);
  answer.mode = chat.mode;
  return out;
}

module.exports = { fromTemplate, run, extract, check, cliches, DIRECTIONS };
