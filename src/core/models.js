'use strict';
// Installierte Modelle: Ordner durchsuchen, Kopf der Datei lesen, Ampel berechnen.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DIR, readJson, writeJson, getSettings } = require('./store');
const { parseFile } = require('./gguf');
const { rate } = require('./ampel');
const hardware = require('./hardware');
const engine = require('./engine');
const { quantOf } = require('./hf');

const GB = 1024 ** 3;
const HEADS = path.join(DIR.daten, 'modellkoepfe-3.json');
const SPEED = path.join(DIR.daten, 'tempo.json');
let heads = null;
let speeds = null;

const idOf = (file) => crypto.createHash('sha1').update(path.resolve(file).toLowerCase()).digest('hex').slice(0, 14);

function getSpeed(file) {
  speeds = speeds || readJson(SPEED, {});
  return speeds[path.basename(file)] || null;
}
function setSpeed(file, entry) {
  speeds = speeds || readJson(SPEED, {});
  speeds[path.basename(file)] = { ...speeds[path.basename(file)], ...entry, at: Date.now() };
  writeJson(SPEED, speeds);
}

async function head(file, stat) {
  heads = heads || readJson(HEADS, {});
  const key = `${file}|${stat.size}|${Math.round(stat.mtimeMs)}`;
  if (!heads[key]) {
    heads[key] = await parseFile(file);
    writeJson(HEADS, heads);
  }
  return heads[key];
}

function walk(dir, depth = 3) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return depth ? walk(p, depth - 1) : [];
    return e.isFile() && /\.gguf$/i.test(e.name) ? [p] : [];
  });
}

// Bild-Zusatz ohne Eintrag: nur nehmen, wenn er eindeutig zu diesem Modell gehört.
function eyesFor(file, files) {
  const here = files.filter((f) => path.dirname(f) === path.dirname(file));
  const extras = here.filter((f) => /mmproj/i.test(path.basename(f)));
  const mains = here.filter((f) => !/mmproj/i.test(path.basename(f)) && !/-0000[2-9]-of-|-000[1-9]\d-of-/.test(f));
  if (extras.length && mains.length === 1) return extras[0];
  const base = path.basename(file).toLowerCase();
  const stem = (f) => path.basename(f, '.gguf').toLowerCase().replace(/[-_.]?mmproj[-_.]?/, '').replace(/[-_.](bf16|f16|f32|q\d[a-z0-9_]*)$/, '');
  return extras.filter((f) => stem(f).length > 3 && base.startsWith(stem(f))).sort((a, b) => stem(b).length - stem(a).length)[0] || null;
}

async function list() {
  const hw = await hardware.detect();
  const s = getSettings();
  const out = [];
  for (const dir of new Set(s.modelDirs)) {
    const files = walk(dir);
    for (const file of files) {
      const base = path.basename(file);
      if (/mmproj|imatrix|^mtp|lora/i.test(base)) continue;
      const split = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/i.exec(base);
      if (split && split[2] !== '00001') continue;
      const folder = path.dirname(file);
      const manifest = readJson(path.join(folder, 'kamin.json'), {});
      const m = manifest[base] || {};
      let parts = [file];
      if (split) {
        parts = files.filter((f) => path.dirname(f) === folder && path.basename(f).startsWith(`${split[1]}-`) && /-of-\d{5}\.gguf$/i.test(f));
        if (parts.length !== Number(split[3])) continue;
      }
      try {
        const stat = fs.statSync(file);
        const h = await head(file, stat);
        if (!h.arch || /clip|mmproj/i.test(h.arch)) continue;
        const size = parts.reduce((n, p) => n + fs.statSync(p).size, 0) / GB;
        // Bei geteilten Modellen steht im ersten Teil oft fast nichts, darum alle Teile zusammenzählen.
        const all = await Promise.all(parts.map((p) => head(p, fs.statSync(p))));
        const add = (k) => all.reduce((n, x) => n + (x[k] || 0), 0);
        const table = /^qwen4/.test(h.arch);
        const tableGB = table ? add('tableBytes') / GB || m.tableGB || 0 : 0;
        const bodyB = add('totalB') - (table ? add('tableB') : 0);
        const activeB = h.experts ? bodyB - add('expertB') * (1 - h.expertsUsed / h.experts) : bodyB;
        const eyes = m.mmproj ? path.join(folder, m.mmproj) : eyesFor(file, files);
        const spec = {
          weightsGB: size - tableGB, tableGB,
          totalB: bodyB, activeB,
        };
        const id = idOf(file);
        const ctx = s.modelCtx[id] || s.ctx;
        out.push({
          id, file, folder, parts, dir,
          title: m.title || h.name || base.replace(/\.gguf$/i, ''),
          repo: m.repo || '', quant: m.quant || quantOf(base),
          sizeGB: size, ...spec, arch: h.arch, layers: h.layers, ctxMax: h.ctxMax, ctx,
          thinking: h.thinking, effortLevels: h.effortLevels, mmproj: eyes && fs.existsSync(eyes) ? eyes : null,
          speed: getSpeed(file),
          ampel: rate(spec, hw, hardware.diskOf(hw, dir), { ctx, measured: getSpeed(file), supported: engine.supports(h.arch) }),
        });
      } catch { /* unlesbare Datei überspringen */ }
    }
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'de'));
}

async function find(id) {
  const m = (await list()).find((x) => x.id === id);
  if (!m) throw new Error('Dieses Modell ist nicht mehr da. Vielleicht ist das Laufwerk abgezogen.');
  return m;
}

async function remove(id) {
  const m = await find(id);
  const folderManifest = path.join(m.folder, 'kamin.json');
  for (const p of m.parts) fs.rmSync(p, { force: true });
  const left = walk(m.folder, 0).filter((f) => !/mmproj/i.test(path.basename(f)));
  if (!left.length && m.repo) {
    if (m.mmproj && path.dirname(m.mmproj) === m.folder) fs.rmSync(m.mmproj, { force: true });
    fs.rmSync(folderManifest, { force: true });
    try { fs.rmdirSync(m.folder); } catch { /* Ordner enthält noch eigene Dateien */ }
  }
}

module.exports = { list, find, remove, getSpeed, setSpeed, idOf };
