'use strict';
// Startet llama-server mit dem gewählten Modell und spricht mit ihm.
const { spawn, execFileSync } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const { DIR, getSettings, readJson, writeJson } = require('./store');
const engine = require('./engine');
const hardware = require('./hardware');

const LOST = 'Der Motor hat die Verbindung verloren. Sende die Nachricht noch einmal.';
const PID_FILE = path.join(DIR.daten, 'motor-pid.json');

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// Stufen: Klappt eine nicht, wird die nächste sparsamere probiert.
function plans(model, hw, saver, freeGB = 8, vramFreeGB = hw.vramGB) {
  const moe = model.activeB < model.totalB * 0.6;
  const gpu = hw.vramGB > 2;
  const base = ['--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0', '-np', '1', '--cache-ram', saver === 'max' || freeGB < 5 ? '0' : '256'];
  const out = [];
  // Passt alles auf die Grafikkarte, muss die Datei nicht zusätzlich im RAM liegen. Spart bei 4B rund 1,7 GB.
  const place = model.ampel?.place;
  if (gpu && place && place.ram < 0.05 && place.streamed < 0.05 && model.weightsGB + 1 < vramFreeGB) out.push({ name: 'ganz auf der Grafikkarte', args: [...base, '--fit', 'on', '--fit-target', '400', '--load-mode', 'dio'] });
  if (moe && gpu) out.push({ name: 'Experten-Speicher auf der Grafikkarte', args: [...base, '--moe-cache-fit', ...(saver === 'max' ? ['--load-mode', 'mmap'] : [])] });
  out.push({ name: 'automatische Verteilung', args: [...base, '--fit', 'on', '--fit-target', '640', '--load-mode', 'mmap'] });
  out.push({ name: 'kurzer Text, kleine Schritte', ctx: 4096, args: ['-np', '1', '--cache-ram', '0', '--fit', 'on', '--fit-target', '1200', '-ub', '256', '--load-mode', 'mmap', ...(moe ? ['--cpu-moe'] : [])] });
  out.push({ name: 'nur Prozessor', ctx: 4096, args: ['-np', '1', '--cache-ram', '0', '-ngl', '0', '--load-mode', 'mmap', '--no-mmproj-offload'] });
  return out;
}

class Runner {
  constructor(emit) {
    this.emit = emit;
    this.child = null;
    this.gen = 0;
    this.state = { status: 'aus', modelId: null };
    this.killLeftover();
  }

  set(patch) { this.state = { ...this.state, ...patch }; this.emit('runner', this.state); }

  // Ein nach einem Absturz übrig gebliebener Motor belegt sonst den ganzen Speicher.
  killLeftover() {
    const old = readJson(PID_FILE, null);
    if (!old?.pid) return;
    try {
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${Number(old.pid)} -ErrorAction SilentlyContinue).Path`], { windowsHide: true, timeout: 8000 }).toString().trim();
      if (out && path.resolve(out).toLowerCase().startsWith(DIR.motor.toLowerCase())) process.kill(old.pid);
    } catch { /* läuft nicht mehr */ }
    fs.rmSync(PID_FILE, { force: true });
  }

  async ensure(model, { signal } = {}) {
    const s = getSettings();
    const key = JSON.stringify([model.id, model.ctx, s.saver]);
    if (this.child && this.key === key && this.state.status === 'bereit') return;
    await this.stop();
    const gen = this.gen;
    const check = () => { if (signal?.aborted || gen !== this.gen) throw new DOMException('Abgebrochen', 'AbortError'); };
    const motor = engine.active();
    if (!motor) throw new Error('Der Motor fehlt noch. Installiere ihn unter Modelle.');
    const hw = await hardware.detect();
    const live = await hardware.live();
    const tight = model.ampel.needRamGB > live.ramFreeGB;
    let lastError = '';
    for (const plan of plans(model, hw, s.saver, live.ramFreeGB, live.vramFreeGB)) {
      check();
      const ctx = Math.min(plan.ctx || model.ctx, model.ctx, model.ctxMax || 1e9);
      this.set({ status: 'laedt', modelId: model.id, title: model.title, plan: plan.name, ctx, tight, progress: 0, place: null, error: '' });
      try {
        await this.start(motor, model, plan, ctx, signal, check);
        this.key = key;
        this.set({ status: 'bereit', progress: 1 });
        return;
      } catch (e) {
        if (gen !== this.gen) throw new Error('Das Laden wurde abgebrochen.');
        await this.stop(true);
        if (signal?.aborted) { this.set({ status: 'aus', modelId: null }); throw e; }
        lastError = e.message;
        if (e.final) break;
      }
    }
    this.set({ status: 'fehler', error: lastError });
    throw new Error(lastError || 'Das Modell ließ sich nicht starten.');
  }

  async start(motor, model, plan, ctx, signal, check) {
    this.port = await freePort();
    check();
    this.secret = crypto.randomBytes(24).toString('hex');
    const args = ['-m', model.file, '--host', '127.0.0.1', '--port', String(this.port), '-c', String(ctx), '--no-ui', '--jinja', '-lv', '4', ...plan.args];
    if (model.mmproj) args.push('--mmproj', model.mmproj);
    const child = spawn(motor.exe, args, {
      cwd: path.dirname(motor.exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, LLAMA_API_KEY: this.secret },
    });
    this.child = child;
    writeJson(PID_FILE, { pid: child.pid });
    this.set({});
    const log = [];
    const place = { gpu: 0, ram: 0 };
    let exited = null;
    const onText = (buf) => {
      for (const line of String(buf).split(/\r?\n/)) {
        if (!line.trim()) continue;
        log.push(line);
        if (log.length > 600) log.shift();
        const b = /((?:CUDA|Vulkan|ROCm|CPU)\S*)\s+(?:model|KV|compute|RS|MoE|output)[^=]*(?:buffer|cache) size\s*=\s*([\d.]+)\s*MiB/i.exec(line);
        if (b) {
          if (/^CPU|_Host/i.test(b[1])) place.ram += Number(b[2]) / 1024; else place.gpu += Number(b[2]) / 1024;
        }
      }
    };
    child.stdout.on('data', onText);
    child.stderr.on('data', onText);
    child.on('error', (e) => { exited = e.message; });
    child.on('exit', (code) => {
      exited = `Code ${code}`;
      if (this.child === child) {
        this.child = null;
        fs.rmSync(PID_FILE, { force: true });
        if (this.state.status === 'bereit') this.set({ status: 'fehler', error: 'Der Motor ist abgestürzt. Wahrscheinlich war der Speicher voll. Schließe andere Programme und sende die Nachricht noch einmal.' });
      }
    });
    this.log = log;
    const limit = Date.now() + 15 * 60000;
    while (Date.now() < limit) {
      if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
      if (exited) throw this.explain(log, exited);
      try {
        const r = await fetch(`http://127.0.0.1:${this.port}/health`, { signal: AbortSignal.timeout(2000) });
        if (r.ok) { this.set({ place }); return; }
      } catch { /* startet noch */ }
      await new Promise((r) => setTimeout(r, 350));
    }
    throw new Error('Das Laden dauert zu lange. Schließe andere Programme oder nimm eine kleinere Fassung.');
  }

  explain(log, code) {
    const text = log.join('\n');
    if (/unknown model architecture/i.test(text)) return Object.assign(new Error('Der Motor kennt dieses Modell noch nicht. Aktualisiere den Motor in den Einstellungen.'), { final: true });
    if (/corrupt|invalid magic|failed to read/i.test(text)) return Object.assign(new Error('Die Modelldatei ist beschädigt. Lösche sie und lade sie neu.'), { final: true });
    if (/out of memory|failed to allocate|ErrorOutOfDeviceMemory|bad allocation|unable to allocate/i.test(text)) return new Error('Der Speicher reicht gerade nicht. Schließe andere Programme oder nimm eine kleinere Fassung.');
    return new Error(`Das Modell ließ sich nicht starten (${code}).`);
  }

  async stop(quiet) {
    if (!quiet) this.gen++; // ein laufendes Laden merkt daran, dass es aufhören soll
    const child = this.child;
    this.child = null;
    this.key = null;
    if (child && child.exitCode === null) {
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 5000);
        child.once('exit', () => { clearTimeout(t); resolve(); });
        child.kill();
      });
    }
    fs.rmSync(PID_FILE, { force: true });
    if (!quiet) this.set({ status: 'aus', modelId: null, place: null, error: '' });
  }

  killNow() { this.gen++; try { this.child?.kill(); } catch { /* schon beendet */ } fs.rmSync(PID_FILE, { force: true }); }

  // Eigener Aufruf statt fetch: fetch gibt nach 5 Minuten ohne Antwort auf, große Modelle brauchen länger.
  request(pathname, { method = 'GET', body, signal } = {}) {
    if (!this.child) return Promise.reject(new Error('Es ist kein Modell geladen.'));
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: this.port, path: pathname, method, signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.secret}` } }, (res) => {
        resolve({
          ok: res.statusCode < 300, status: res.statusCode, type: res.headers['content-type'] || 'application/json', body: res,
          text: async () => { const parts = []; for await (const c of res) parts.push(c); return Buffer.concat(parts).toString('utf8'); },
        });
      });
      req.on('error', (e) => reject(['ECONNRESET', 'ECONNREFUSED'].includes(e.code) ? Object.assign(new Error(LOST), { code: e.code }) : e));
      req.end(body);
    });
  }

  /** Zählt die Token eines Textes mit dem geladenen Modell. */
  async count(text, signal) {
    const r = await this.request('/tokenize', { method: 'POST', body: JSON.stringify({ content: text }), signal });
    return r.ok ? JSON.parse(await r.text()).tokens.length : Math.ceil(text.length / 3);
  }

  /** Antwort Stück für Stück. onDelta({content, reasoning}) ; liefert { stats, finish } */
  async chat(body, { signal, onDelta }) {
    const res = await this.request('/v1/chat/completions', {
      method: 'POST', signal, body: JSON.stringify({ ...body, stream: true, stream_options: { include_usage: true }, timings_per_token: false }),
    });
    if (!res.ok) {
      const t = await res.text();
      let msg = t;
      try { msg = JSON.parse(t).error?.message || t; } catch { /* Klartext */ }
      if (/context|exceed/i.test(msg)) msg = 'Der Chat ist länger als das Gedächtnis des Modells. Stelle in den Einstellungen mehr Textlänge ein oder fang einen neuen Chat an.';
      throw new Error(msg.slice(0, 300));
    }
    let stats = null;
    let finish = '';
    let rest = '';
    const dec = new TextDecoder();
    for await (const chunk of res.body) {
      rest += dec.decode(chunk, { stream: true });
      const lines = rest.split('\n');
      rest = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        const j = JSON.parse(data);
        if (j.error) throw new Error(j.error.message || 'Der Motor hat einen Fehler gemeldet.');
        const c = j.choices?.[0];
        if (c?.delta && (c.delta.content || c.delta.reasoning_content)) onDelta({ content: c.delta.content || '', reasoning: c.delta.reasoning_content || '' });
        if (c?.finish_reason) finish = c.finish_reason;
        if (j.timings) stats = { tps: j.timings.predicted_per_second, tokens: j.timings.predicted_n, promptTokens: j.timings.prompt_n, promptTps: j.timings.prompt_per_second };
      }
    }
    if (!finish && !stats) throw new Error(LOST);
    return { stats, finish };
  }
}

module.exports = { Runner, plans };
