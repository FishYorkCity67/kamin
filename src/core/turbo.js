'use strict';
// Turbo: gibt der KI Vorrang vor anderen Programmen. Die Arbeit macht turbo/kamin-turbo.exe.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { getSettings } = require('./store');

const EXE = [
  process.resourcesPath && path.join(process.resourcesPath, 'turbo', 'kamin-turbo.exe'),
  path.join(__dirname, '..', '..', 'turbo', 'kamin-turbo.exe'),
].find((p) => p && fs.existsSync(p));

const LINGER = 8000; // kurz weiterlaufen lassen, damit es zwischen zwei Antworten nicht flackert

class Turbo {
  constructor(emit) { this.emit = emit; this.child = null; this.jobs = 0; this.on = false; this.waiting = []; this.state = { on: false, slowed: 0, paused: [] }; }

  ensure() {
    if (this.child || !EXE) return !!this.child;
    const only = process.env.KAMIN_TURBO_NUR;
    const c = spawn(EXE, only ? ['--nur', only] : [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.child = c;
    let rest = '';
    c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d) => {
      const lines = (rest + d).split(/\r?\n/);
      rest = lines.pop();
      for (const l of lines) this.read(l.split('\t'));
    });
    c.stdin.on('error', () => {});
    const gone = () => { if (this.child === c) { const stuck = this.closing ? [] : this.state.paused; this.child = null; this.on = false; this.set({ on: false, slowed: 0, paused: [] }); this.waiting.splice(0).forEach((w) => w([])); if (stuck.length && this.ensure()) this.say('retten', stuck.join(',')); } };
    c.on('error', gone);
    c.on('exit', gone);
    return true;
  }

  read([kind, ...a]) {
    if (kind === 'stand') this.set({ on: this.on, slowed: this.on ? Number(a[0]) : 0, paused: this.on && a[1] ? a[1].split(',') : [] });
    if (kind === 'liste') {
      const rows = a.filter(Boolean).map((r) => { const [name, label, ram, win] = r.split('|'); return { name, label, ramMB: Number(ram), window: win === '1' }; });
      this.waiting.splice(0).forEach((w) => w(rows));
    }
  }

  set(state) {
    if (JSON.stringify(state) === JSON.stringify(this.state)) return;
    this.state = state;
    this.emit('turbo', state);
  }

  say(...parts) { this.child?.stdin.write(`${parts.join('\t')}\n`); }

  /** Programme, die sich anhalten lassen, größte zuerst. */
  list() {
    if (!this.ensure()) return Promise.resolve([]);
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve([]), 8000);
      this.waiting.push((rows) => { clearTimeout(t); resolve(rows.sort((x, y) => y.window - x.window || y.ramMB - x.ramMB)); });
      this.say('liste');
    });
  }

  begin() {
    this.jobs++;
    clearTimeout(this.timer);
    this.apply();
  }

  end(enginePid) {
    this.jobs = Math.max(0, this.jobs - 1);
    this.enginePid = enginePid;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (!this.jobs) this.release(); }, LINGER);
  }

  apply() {
    const { turbo, turboApps } = getSettings();
    if (!this.jobs || !['bremsen', 'anhalten'].includes(turbo)) { if (this.on) this.release(); return; }
    if (!this.ensure()) return;
    this.on = true;
    const names = turboApps.map((n) => n.replace(/[\t\r\n,]/g, ''));
    this.say('start', turbo, [process.pid, process.ppid].join(','), names.join(','));
  }

  /** Der Motor selbst bekommt Vorrang. */
  boost(pid) {
    if (getSettings().turbo === 'aus' || !pid) return;
    try { os.setPriority(pid, os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* geht auch ohne */ }
  }

  release() { this.on = false; this.say('stop'); }

  close() {
    clearTimeout(this.timer);
    const c = this.child;
    this.closing = true;
    if (!c) return Promise.resolve();
    return new Promise((r) => { const t = setTimeout(r, 2500); c.once('exit', () => { clearTimeout(t); r(); }); c.stdin.end(); });
  }
}

module.exports = { Turbo, available: !!EXE };
