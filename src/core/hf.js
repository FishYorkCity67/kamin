'use strict';
// Hugging Face: Modelle suchen und die Dateien eines Modells zu Fassungen bündeln.
const path = require('node:path');
const { DIR, readJson, writeJson } = require('./store');
const { getJson } = require('./fetchfile');
const { sizesFromName } = require('./ampel');
const { parse } = require('./gguf');

const GB = 1024 ** 3;
const CACHE = path.join(DIR.daten, 'hf-cache.json');
const DAY = 24 * 3600 * 1000;
let cache = null;

const isRepo = (r) => typeof r === 'string' && /^[\w.-]{1,96}\/[\w.-]{1,96}$/.test(r) && !r.includes('..');

function quantOf(file) {
  const base = path.posix.basename(file).replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, '');
  const m = [...base.matchAll(/((?:UD-)?(?:DW-)?(?:GSQ-RCO-)?(?:QAD-|QAT-)?(?:I?Q\d+(?:_[A-Z0-9]+)*|P?T?PQ\d_\d|PT?Q\d_\d|NVFP4|MXFP4(?:_MOE)?|BF16|F16|F32))(?=[-.]|$)/gi)].at(-1);
  return m ? m[1].toUpperCase() : base.slice(-24);
}

const EXTRA = /(^|[/._-])(eagle\d*|dflash\d*|dspark|engram|draft)[-_.]|(^|\/)(mtp|mmproj|imatrix|dflash|dspark|draft|ngram)[-_./]|mmproj|imatrix|lora|-mtp\.gguf$|mtp[-_]patch|patch-|\/mtp\/|embedding/i;

async function tree(repo, rev) {
  const all = [];
  let url = `https://huggingface.co/api/models/${repo}/tree/${rev}?recursive=true`;
  for (let i = 0; i < 6 && url; i++) {
    const { data, link } = await getJson(url);
    all.push(...data);
    url = /<([^>]+)>;\s*rel="next"/.exec(link)?.[1] || null;
  }
  return all.filter((f) => f.type === 'file' && /\.gguf$/i.test(f.path) && !/[\\:]/.test(f.path))
    .map((f) => ({ path: f.path, size: f.size, sha: f.lfs?.oid || null }));
}

function bundle(repo, files, info = {}) {
  const groups = new Map();
  for (const f of files.filter((x) => !EXTRA.test(`/${x.path}`))) {
    const m = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/i.exec(f.path);
    const key = m ? m[1] : f.path;
    if (!groups.has(key)) groups.set(key, { key, parts: m ? Number(m[3]) : 1, files: [] });
    groups.get(key).files.push(f);
  }
  // Ein Teil, den mehrere Fassungen gemeinsam haben, ist die Nachschlagetabelle (bleibt auf der SSD).
  const seen = new Map();
  for (const g of groups.values()) for (const f of g.files) if (f.sha) seen.set(f.sha, (seen.get(f.sha) || 0) + 1);
  const sizes = info.totalB ? info : sizesFromName(repo.split('/')[1]);
  const totalB = sizes.totalB || (info.params ? info.params / 1e9 : 0);
  const activeB = sizes.activeB || (info.head?.activeShare ? totalB * info.head.activeShare : 0);
  const hasTable = /^qwen4/.test(info.arch || '');
  const variants = [];
  for (const g of groups.values()) {
    g.files.sort((a, b) => a.path.localeCompare(b.path));
    const complete = g.files.length === g.parts;
    const size = g.files.reduce((s, f) => s + f.size, 0);
    const quant = quantOf(g.files[0].path);
    let table = 0;
    if (hasTable && g.parts > 1) {
      const rest = g.files.slice(1).filter((x) => x.size > GB);
      const shared = rest.filter((x) => seen.get(x.sha) > 1);
      table = (shared.length ? shared : rest.slice(-1)).reduce((s, x) => s + x.size, 0);
    } else if (hasTable && info.head?.tableB) {
      // Eine Datei mit eingebauter Tabelle: Größe aus Zahl der Einträge und üblicher Packung schätzen.
      const level = Number(/Q(\d)/.exec(quant)?.[1] || 4);
      const bits = level <= 4 ? 4.5 : level === 5 ? 6 : 8.5;
      table = Math.min(size * 0.75, (info.head.tableB * 1e9 * bits) / 8);
    }
    const weightsGB = (size - table) / GB;
    if (!complete || weightsGB < 0.05 || /^(BF16|F16|F32)$/.test(quant)) continue;
    variants.push({
      id: g.key, quant, files: g.files, sizeGB: size / GB, weightsGB, tableGB: table / GB,
      bits: totalB ? (weightsGB * 8.59) / totalB : 0,
    });
  }
  variants.sort((a, b) => a.weightsGB - b.weightsGB);
  const eyes = files.filter((f) => /mmproj/i.test(f.path) && !/F32/i.test(f.path)).sort((a, b) => a.size - b.size)[0] || null;
  return { repo, totalB, activeB, variants, mmproj: eyes };
}

// Bauarten, die meist aus Experten bestehen. Steht die aktive Größe nicht im Namen, hilft ein Blick in den Dateikopf.
const MOE = /moe|^qwen4|qwen3next|deepseek|gpt-oss|minimax|inkling|hunyuan|bailing|glm4|kimi|mixtral|ernie/i;
async function remoteHead(repo, rev, file) {
  const url = `https://huggingface.co/${repo}/resolve/${rev}/${file.path.split('/').map(encodeURIComponent).join('/')}`;
  const m = await parse(async (pos, n) => {
    const r = await fetch(url, { headers: { Range: `bytes=${pos}-${pos + n - 1}`, 'User-Agent': 'local-model-client' }, signal: AbortSignal.timeout(25000) });
    if (r.status !== 206) throw new Error('Kopf nicht lesbar');
    return Buffer.from(await r.arrayBuffer());
  }, file.size);
  const body = m.totalB - m.tableB;
  return { activeShare: m.experts && body > 0 ? (m.activeB - m.tableB) / body : 0, tableB: m.tableB };
}
async function headFor(repo, rev, files, info, known) {
  if (!MOE.test(info.arch)) return null;
  const named = known.totalB || /\d+B-A\d/i.test(repo) || /gpt-oss-(20|120)b/i.test(repo);
  const single = files.filter((x) => !EXTRA.test(`/${x.path}`) && !/-\d{5}-of-\d{5}\.gguf$/i.test(x.path)).sort((a, b) => a.size - b.size)[0];
  if (!single || (named && !/^qwen4/.test(info.arch))) return null;
  return remoteHead(repo, rev, single).catch(() => null);
}
const forget = (repo) => { cache = cache || readJson(CACHE, {}); delete cache[repo]; writeJson(CACHE, cache); };

async function repoInfo(repo, known = {}, force) {
  if (!isRepo(repo)) throw new Error('Ungültiger Modellname.');
  cache = cache || readJson(CACHE, {});
  const hit = cache[repo];
  if (!force && hit?.info.rev && Date.now() - hit.at < DAY) return bundle(repo, hit.files, { ...hit.info, ...known });
  try {
    const { data: d } = await getJson(`https://huggingface.co/api/models/${repo}`);
    const rev = /^[0-9a-f]{40}$/.test(d.sha) ? d.sha : 'main';
    const files = await tree(repo, rev);
    const info = {
      params: d.gguf?.total || 0, arch: d.gguf?.architecture || '', license: d.cardData?.license || '',
      downloads: d.downloads || 0, likes: d.likes || 0, gated: !!d.gated, rev,
    };
    info.head = await headFor(repo, rev, files, info, known || {});
    cache[repo] = { at: Date.now(), files, info };
    writeJson(CACHE, cache);
    return { ...bundle(repo, files, { ...info, ...known }), info };
  } catch (e) {
    if (hit) return { ...bundle(repo, hit.files, { ...hit.info, ...known }), info: hit.info, stale: true };
    throw e.name === 'TypeError' || e.name === 'TimeoutError' ? new Error('Hugging Face ist gerade nicht erreichbar. Prüfe deine Internetverbindung.') : e;
  }
}
const cachedInfo = (repo) => (cache || readJson(CACHE, {}))[repo]?.info || {};

async function search(query) {
  const q = encodeURIComponent(String(query).slice(0, 120));
  const { data } = await getJson(`https://huggingface.co/api/models?filter=gguf&sort=downloads&direction=-1&limit=24&search=${q}`)
    .catch(() => { throw new Error('Hugging Face ist gerade nicht erreichbar. Prüfe deine Internetverbindung.'); });
  return data.filter((m) => !/image|video|tts|embedding|whisper/i.test(`${m.pipeline_tag || ''} ${m.id}`) || /image-text/.test(m.pipeline_tag || ''))
    .map((m) => ({ repo: m.id, downloads: m.downloads, likes: m.likes, ...sizesFromName(m.id.split('/')[1]) }));
}

module.exports = { forget, repoInfo, cachedInfo, search, bundle, quantOf, isRepo };
