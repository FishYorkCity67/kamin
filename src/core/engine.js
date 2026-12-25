'use strict';
// Der Motor: llama.cpp von GitHub holen, passend zur Grafikkarte, und aktuell halten.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { DIR, readJson, writeJson } = require('./store');
const { fetchFile, getJson } = require('./fetchfile');

const ACTIVE = path.join(DIR.motor, 'aktiv.json');
const API = 'https://api.github.com/repos/ggml-org/llama.cpp/releases';

const unzip = (zip, dir) => new Promise((resolve, reject) => {
  fs.mkdirSync(dir, { recursive: true });
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  execFile(tar, ['-xf', zip, '-C', dir], { windowsHide: true, timeout: 300000 }, (err) =>
    (err ? reject(new Error('Entpacken hat nicht geklappt.')) : resolve()));
});

function findExe(dir, name, depth = 3) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile() && e.name.toLowerCase() === name) return path.join(dir, e.name);
  }
  if (depth) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const hit = findExe(path.join(dir, e.name), name, depth - 1);
      if (hit) return hit;
    }
  }
  return null;
}

function kindFor(hw) {
  if (hw.gpuDedicated && hw.driver >= 580) return 'cuda13';
  if (hw.gpuDedicated && hw.driver >= 551) return 'cuda12';
  return hw.gpu ? 'vulkan' : 'cpu';
}
const KIND_LABEL = { cuda13: 'NVIDIA', cuda12: 'NVIDIA', vulkan: 'Vulkan', cpu: 'nur Prozessor' };

function pickAssets(assets, kind) {
  const find = (re) => assets.find((a) => re.test(a.name));
  if (kind.startsWith('cuda')) {
    const major = kind.slice(4);
    const main = find(new RegExp(`^llama-b\\d+-bin-win-cuda-${major}\\.\\d+-x64\\.zip$`));
    const rt = main && find(new RegExp(`^cudart-.*win-cuda-${major}\\.\\d+-x64\\.zip$`));
    return main && rt ? [main, rt] : null;
  }
  const one = find(new RegExp(`^llama-b\\d+-bin-win-${kind}-x64\\.zip$`));
  return one ? [one] : null;
}

// Das neueste Release kann noch mitten im Hochladen sein, darum die letzten paar ansehen.
async function latest(kind) {
  const { data } = await getJson(`${API}?per_page=8`);
  for (const rel of data) {
    const files = pickAssets(rel.assets, kind);
    if (files) return { tag: rel.tag_name, date: rel.published_at, files, size: files.reduce((s, f) => s + f.size, 0) };
  }
  throw new Error('Bei GitHub liegt gerade kein passender Motor.');
}

function active() {
  const a = readJson(ACTIVE, null);
  return a && fs.existsSync(a.exe) ? a : null;
}

/** swap(fn): führt den Wechsel aus, wenn gerade niemand rechnet. */
async function install(hw, onProgress, signal, swap = (fn) => fn()) {
  const kind = kindFor(hw);
  const rel = await latest(kind);
  const dir = path.join(DIR.motor, `${rel.tag}-${kind}`);
  const current = active();
  if (current && current.tag === rel.tag && current.kind === kind) return current;
  let base = 0;
  for (const f of rel.files) {
    const zip = path.join(DIR.motor, f.name);
    await fetchFile({
      url: f.browser_download_url, dest: zip, size: f.size, sha: f.digest, signal,
      onProgress: (n, phase) => onProgress?.({ phase, done: base + n, total: rel.size }),
    });
    onProgress?.({ phase: 'entpacken', done: base + f.size, total: rel.size });
    await unzip(zip, dir);
    fs.rmSync(zip, { force: true });
    base += f.size;
  }
  const exe = findExe(dir, 'llama-server.exe');
  if (!exe) throw new Error('Im Motor-Paket fehlt das Programm llama-server.');
  // DLLs der Laufzeit müssen neben dem Programm liegen.
  const exeDir = path.dirname(exe);
  for (const f of fs.readdirSync(dir)) {
    if (/\.dll$/i.test(f) && dir !== exeDir) fs.renameSync(path.join(dir, f), path.join(exeDir, f));
  }
  const info = { tag: rel.tag, kind, label: KIND_LABEL[kind], exe, date: rel.date };
  await swap(() => { writeJson(ACTIVE, info); archCache = null; });
  // Alte Fassungen aufräumen.
  for (const e of fs.readdirSync(DIR.motor, { withFileTypes: true })) {
    const p = path.join(DIR.motor, e.name);
    if (e.isDirectory() && /^b\d+-/.test(e.name) && p !== dir) fs.rm(p, { recursive: true, force: true }, () => {});
  }
  return info;
}

// Welche Bauarten kennt der Motor? Die Namen stehen im Klartext in llama.dll.
let archCache = null;
function supports(arch) {
  if (!arch) return true;
  const a = active();
  if (!a) return true;
  if (!archCache) {
    const dll = path.join(path.dirname(a.exe), 'llama.dll');
    try { archCache = fs.readFileSync(dll); } catch { return true; }
  }
  return archCache.includes(Buffer.from(`\0${arch}\0`, 'latin1'));
}

module.exports = { active, install, latest, kindFor, supports, unzip, findExe };
