'use strict';
// Lädt eine Datei mit Fortsetzen und prüft danach die SHA-256-Prüfsumme.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const UA = { 'User-Agent': 'local-model-client' };

async function sha256(file, onProgress, signal) {
  const hash = crypto.createHash('sha256');
  let done = 0;
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 4 * 1024 * 1024, signal })) {
    hash.update(chunk);
    done += chunk.length;
    onProgress?.(done);
  }
  return hash.digest('hex');
}

/** onProgress(bytesOnDisk, phase) mit phase 'laden' | 'pruefen' */
async function fetchFile({ url, dest, size, sha, signal, onProgress }) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest) && (!size || fs.statSync(dest).size === size)) {
    onProgress?.(fs.statSync(dest).size, 'laden');
    return dest;
  }
  const part = `${dest}.part`;
  let failures = 0;
  for (;;) {
    let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    if (size && have > size) { fs.rmSync(part); have = 0; }
    if (size && have === size) break;
    try {
      const res = await fetch(url, { headers: { ...UA, ...(have ? { Range: `bytes=${have}-` } : {}) }, signal, redirect: 'follow' });
      const total = Number((res.headers.get('content-range') || '').split('/')[1]) || (res.status === 200 ? Number(res.headers.get('content-length')) : 0);
      if (size && total && total !== size) {
        await res.body?.cancel();
        fs.rmSync(part, { force: true });
        throw Object.assign(new Error('Der Anbieter hat die Datei inzwischen geändert. Brich den Download ab und starte ihn neu.'), { fatal: true, changed: true });
      }
      if (res.status === 416) { fs.rmSync(part, { force: true }); throw new Error('Der Server kann den Download nicht fortsetzen.'); }
      if (res.status === 401 || res.status === 403) throw Object.assign(new Error('Für dieses Modell verlangt der Anbieter eine Anmeldung.'), { fatal: true });
      if (res.status === 404) throw Object.assign(new Error('Die Datei gibt es beim Anbieter nicht mehr.'), { fatal: true });
      if (!res.ok) throw new Error(`Server antwortet mit ${res.status}.`);
      if (have && res.status !== 206) have = 0;
      const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
      const count = new Transform({
        transform(chunk, _enc, cb) {
          have += chunk.length;
          failures = 0;
          onProgress?.(have, 'laden');
          cb(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body), count, out, { signal });
      if (!size || have === size) break;
      throw new Error('Verbindung abgebrochen.');
    } catch (e) {
      if (signal?.aborted || e.fatal) throw e;
      if (e.code === 'ENOSPC') throw new Error('Kein Platz mehr auf dem Laufwerk.');
      if (++failures > 6) throw new Error(`Download abgebrochen: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1500 * failures));
    }
  }
  if (sha) {
    const got = await sha256(part, (n) => onProgress?.(n, 'pruefen'), signal);
    if (got !== sha.replace(/^sha256:/, '')) {
      fs.rmSync(part, { force: true });
      throw new Error('Die Datei kam beschädigt an und wurde gelöscht. Starte den Download neu.');
    }
  }
  fs.renameSync(part, dest);
  return dest;
}

async function getJson(url, signal) {
  const res = await fetch(url, { headers: UA, signal: signal || AbortSignal.timeout(20000) });
  if (!res.ok) throw Object.assign(new Error(`${new URL(url).host} antwortet mit ${res.status}.`), { status: res.status });
  return { data: await res.json(), link: res.headers.get('link') || '' };
}

module.exports = { fetchFile, getJson };
