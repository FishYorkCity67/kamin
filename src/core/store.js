'use strict';
// Ordner, Einstellungen und kleine JSON-Dateien. Bewusst nicht in AppData,
// damit große Modelldateien leicht zu finden sind.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const ROOT = process.env.KAMIN_HOME || path.join(os.homedir(), 'Kamin');
const DIR = {
  root: ROOT,
  daten: path.join(ROOT, 'Daten'),
  chats: path.join(ROOT, 'Daten', 'chats'),
  motor: path.join(ROOT, 'Motor'),
  modelle: path.join(ROOT, 'Modelle'),
  sprache: path.join(ROOT, 'Sprache'),
  tmp: path.join(ROOT, 'Daten', 'tmp'),
};

function ensureDirs() {
  for (const d of Object.values(DIR)) fs.mkdirSync(d, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1));
  fs.renameSync(tmp, file);
}

const SETTINGS_FILE = path.join(DIR.daten, 'einstellungen.json');
const DEFAULTS = {
  theme: 'system',
  motion: 'system', // system | voll | ruhig | aus
  turbo: 'aus', // aus | bremsen | anhalten
  turboApps: [],
  modelDirs: [DIR.modelle],
  activeDir: DIR.modelle,
  lastModel: null,
  ctx: 8192,
  effort: 'normal',
  modelCtx: {},
  saver: 'auto', // auto | max (max: alles Mögliche aus dem RAM heraushalten)
  apiEnabled: false,
  apiPort: 11500,
  apiKey: '',
  voice: '',
  voiceRate: 1,
  unloadMinutes: 10,
  ramGuard: true, // Modell entladen, wenn der RAM ausgeht und niemand rechnet
  version: 2,
  appVersion: '',
};

let settings = null;
function getSettings() {
  if (!settings) {
    const saved = readJson(SETTINGS_FILE, {});
    // Früher blieb das Modell für immer im Speicher.
    if (Object.keys(saved).length && !saved.version) { if (!saved.unloadMinutes) saved.unloadMinutes = 10; saved.version = 2; }
    settings = { ...DEFAULTS, ...saved };
    if (!settings.apiKey) {
      settings.apiKey = `kamin-${crypto.randomBytes(18).toString('base64url')}`;
      writeJson(SETTINGS_FILE, settings);
    }
  }
  return settings;
}
function setSettings(patch) {
  const clean = {};
  for (const k of Object.keys(patch)) if (k in DEFAULTS) clean[k] = patch[k];
  settings = { ...getSettings(), ...clean };
  writeJson(SETTINGS_FILE, settings);
  return settings;
}

const newId = () => `${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
const isId = (s) => typeof s === 'string' && /^[a-z0-9-]{4,60}$/i.test(s);

module.exports = { DIR, ensureDirs, readJson, writeJson, getSettings, setSettings, newId, isId };
