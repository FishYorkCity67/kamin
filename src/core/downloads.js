'use strict';
// Warteschlange für Modell-Downloads. Übersteht Pausen und Neustarts.
const fs = require('node:fs');
const path = require('node:path');
const { DIR, readJson, writeJson, newId, getSettings } = require('./store');
const { fetchFile } = require('./fetchfile');
const { freeSpace } = require('./hardware');
const { forget } = require('./hf');

const FILE = path.join(DIR.daten, 'downloads.json');
const GB = 1024 ** 3;

class Downloads {
  /** resumeAll: nach einem Update auch das fortsetzen, was angehalten war */
  constructor(emit, { resumeAll = false } = {}) {
    this.emit = emit;
    this.jobs = readJson(FILE, []).filter((j) => j.status !== 'fertig');
    for (const j of this.jobs) {
      // Maßgeblich ist, was wirklich auf der Platte liegt, nicht der zuletzt gemerkte Stand.
      j.done = j.files.reduce((s, x) => s + (fs.existsSync(x.dest) ? x.size : fs.existsSync(`${x.dest}.part`) ? Math.min(x.size, fs.statSync(`${x.dest}.part`).size) : 0), 0);
      j.speed = 0;
      if (['laden', 'pruefen', 'wartet'].includes(j.status) || (resumeAll && j.status === 'pause')) j.status = 'wartet';
    }
    this.running = null;
    this.closing = false;
    setTimeout(() => { if (!this.closing) { this.changed(); this.next(); } }, 1500).unref?.();
  }

  save() { writeJson(FILE, this.jobs); }
  view() { return this.jobs.map(({ files, ...j }) => ({ ...j, fileCount: files.length })); }
  changed(save = true) { if (save) this.save(); this.emit('downloads', this.view()); }

  add({ repo, rev, title, variant, mmproj, totalB, activeB }) {
    const dir = path.join(getSettings().activeDir, repo.replace('/', '__'));
    const files = [...variant.files, ...(mmproj ? [mmproj] : [])].map((f) => {
      const dest = path.join(dir, path.basename(f.path));
      return { ...f, dest, fresh: !fs.existsSync(dest) };
    });
    const main = path.basename(files[0].dest);
    const dup = this.jobs.find((j) => j.main === main && j.repo === repo && j.status !== 'fertig');
    if (dup) { this.resume(dup.id); return dup.id; }
    const total = files.reduce((s, f) => s + f.size, 0);
    const have = files.reduce((s, f) => s + (fs.existsSync(f.dest) ? f.size : fs.existsSync(`${f.dest}.part`) ? fs.statSync(`${f.dest}.part`).size : 0), 0);
    fs.mkdirSync(dir, { recursive: true });
    const free = freeSpace(dir);
    const drive = (p) => path.parse(path.resolve(p)).root.toLowerCase();
    const pending = this.jobs.filter((j) => j.status !== 'fertig' && drive(j.dir) === drive(dir)).reduce((s, j) => s + Math.max(0, j.total - j.done), 0);
    if (total - have + pending + 2 * GB > free) {
      throw new Error(`Dafür fehlt Platz: ${((total - have) / GB).toFixed(1).replace('.', ',')} GB nötig, ${(free / GB).toFixed(1).replace('.', ',')} GB frei.${pending ? ` Für wartende Downloads sind ${(pending / GB).toFixed(1).replace('.', ',')} GB vorgemerkt.` : ''} Wähle in den Einstellungen ein anderes Laufwerk.`);
    }
    const job = {
      id: newId(), repo, rev: rev || 'main', title, quant: variant.quant, dir, main, files, total, done: have, speed: 0, status: 'wartet', error: '',
      manifest: { title, repo, quant: variant.quant, tableGB: variant.tableGB, totalB, activeB, mmproj: mmproj ? path.basename(mmproj.path) : null },
    };
    this.jobs.push(job);
    this.changed();
    this.next();
    return job.id;
  }

  async next() {
    if (this.running || this.closing) return;
    const job = this.jobs.find((j) => j.status === 'wartet');
    if (!job) return;
    const ctrl = new AbortController();
    this.running = { id: job.id, ctrl };
    job.status = 'laden';
    job.error = '';
    let tick = Date.now();
    let tickBytes = job.done;
    try {
      let base = 0;
      for (const f of job.files) {
        await fetchFile({
          url: `https://huggingface.co/${job.repo}/resolve/${job.rev || 'main'}/${f.path.split('/').map(encodeURIComponent).join('/')}`,
          dest: f.dest, size: f.size, sha: f.sha, signal: ctrl.signal,
          onProgress: (n, phase) => {
            const now = Date.now();
            job.status = phase;
            job.done = phase === 'laden' ? base + n : base + f.size;
            job.check = phase === 'pruefen' ? n / f.size : 0;
            if (now - tick > 700) {
              const v = (Math.max(0, job.done - tickBytes) / (now - tick)) * 1000;
              job.speed = job.speed ? job.speed * 0.7 + v * 0.3 : v;
              tick = now;
              tickBytes = job.done;
              this.changed(false);
            }
          },
        });
        base += f.size;
      }
      const mf = path.join(job.dir, 'kamin.json');
      writeJson(mf, { ...readJson(mf, {}), [job.main]: job.manifest });
      job.status = 'fertig';
      this.jobs = this.jobs.filter((j) => j !== job);
      this.emit('download-done', { title: job.title });
    } catch (e) {
      if (ctrl.signal.aborted) {
        job.status = this.closing ? 'wartet' : 'pause'; // beim Beenden nur unterbrochen, nicht angehalten
      } else {
        if (e.changed) forget(job.repo);
        job.status = 'fehler';
        job.error = e.message;
      }
    }
    job.speed = 0;
    this.running = null;
    if (this.gone === job.id) this.cleanup(job);
    this.changed();
    this.next();
  }

  pause(id) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return;
    if (this.running?.id === id) this.running.ctrl.abort();
    else { job.status = 'pause'; this.changed(); }
  }

  resume(id) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || ['laden', 'pruefen'].includes(job.status)) return;
    job.status = 'wartet';
    this.changed();
    this.next();
  }

  cancel(id) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return;
    if (this.running?.id === id) { this.gone = id; this.running.ctrl.abort(); }
    else { this.cleanup(job); this.changed(); }
  }

  cleanup(job) {
    this.jobs = this.jobs.filter((j) => j !== job);
    const manifest = readJson(path.join(job.dir, 'kamin.json'), {});
    const used = new Set(Object.entries(manifest).flatMap(([main, m]) => [main, m.mmproj]));
    for (const f of job.files) {
      const shared = this.jobs.some((j) => j.files.some((x) => x.dest === f.dest));
      if (shared) continue;
      fs.rmSync(`${f.dest}.part`, { force: true });
      // Fertige Teile gehören nur diesem Download, wenn es sie vorher nicht gab.
      if (f.fresh && !used.has(path.basename(f.dest))) fs.rmSync(f.dest, { force: true });
    }
    try { fs.rmdirSync(job.dir); } catch { /* Ordner ist nicht leer */ }
  }

  stop() { this.closing = true; for (const j of this.jobs) if (['laden', 'pruefen'].includes(j.status)) j.status = 'wartet'; this.running?.ctrl.abort(); this.save(); }
}

module.exports = { Downloads };
