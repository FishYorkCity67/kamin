'use strict';
// Ein Befehlsweg für alles: call(name, args) und ein Strom von Ereignissen.
// Das Fenster nutzt ihn über IPC. Eine spätere Handy-App kann denselben Weg nehmen.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const store = require('./store');
const hardware = require('./hardware');
const engine = require('./engine');
const hf = require('./hf');
const models = require('./models');
const catalog = require('./catalog');
const { rate, pickVariant } = require('./ampel');
const { Downloads } = require('./downloads');
const { Runner } = require('./runner');
const { research } = require('./websearch');
const speech = require('./speech');
const prompt = require('./prompt');
const { Api } = require('./api');
const studio = require('./studio');
const { Turbo, available: turboReady } = require('./turbo');
const { GoalRunner, parseGoal, create } = require('./goal');
const agent = require('./agent');

const ASSISTANTS = path.join(store.DIR.daten, 'assistenten.json');
const BUILTIN = [
  { id: 'code', name: 'Code-Helfer', color: 'pflaume', temperature: 0.3, prompt: 'Du bist ein erfahrener Programmierer. Schreib vollständigen, lauffähigen Code in Codeblöcken mit Sprachangabe. Websites und Spiele schreibst du als eine einzige HTML-Datei mit eingebettetem CSS und JavaScript, ohne externe Dateien. Erkläre danach kurz, wie der Code funktioniert.' },
  { id: 'text', name: 'Texter', color: 'moos', temperature: 0.8, prompt: 'Du schreibst klare, lebendige Texte auf Deutsch. Kurze Sätze, konkrete Wörter, keine Floskeln. Wenn Angaben fehlen, triff eine sinnvolle Annahme und nenne sie am Ende.' },
  { id: 'lernen', name: 'Lernhilfe', color: 'honig', temperature: 0.5, prompt: 'Du erklärst Dinge Schritt für Schritt und in einfachen Worten. Nimm ein Beispiel aus dem Alltag. Stell am Ende eine kurze Frage, mit der die Person prüfen kann, ob sie es verstanden hat.' },
  { id: 'ideen', name: 'Ideengeber', color: 'fjord', temperature: 1, prompt: 'Du sammelst Ideen. Liefere zuerst viele verschiedene Vorschläge in einer Liste und empfiehl danach die drei besten mit kurzer Begründung.' },
];

// Denkstufen: think = Anteil der Antwortlänge, der zum Nachdenken da ist; reply = Anteil des Gedächtnisses für die Antwort.
const EFFORT = {
  sofort: { think: 0, reply: 0.3, name: 'low' },
  kurz: { think: 0.15, reply: 0.3, name: 'low' },
  normal: { think: 0.4, reply: 0.35, name: 'medium' },
  gruendlich: { think: 0.65, reply: 0.45, name: 'high' },
  max: { think: 0.7, reply: 0.6, name: 'high', review: true },
};
const REVIEW = 'Prüfe deinen Entwurf streng: Stimmen Fakten, Rechnungen und Code? Fehlt etwas, ist etwas unklar? Schreib danach die verbesserte Antwort vollständig neu. Erwähne weder den Entwurf noch die Prüfung.';
function thinkParams(model, level, max) {
  if (!model.thinking) return {};
  const on = level.think > 0;
  return {
    chat_template_kwargs: { enable_thinking: on, ...(model.effortLevels ? { reasoning_effort: level.name } : {}) },
    thinking_budget_tokens: on ? Math.max(64, Math.floor(max * level.think)) : 0,
  };
}

const VERSION = require('../../package.json').version;

class Service extends EventEmitter {
  constructor() {
    super();
    store.ensureDirs();
    const emit = (type, data) => this.emit('event', { type, data });
    this.send = emit;
    const updated = store.getSettings().appVersion !== VERSION;
    if (updated) store.setSettings({ appVersion: VERSION });
    this.downloads = new Downloads((t, d) => { emit(t, d); if (t === 'download-done') emit('models-changed'); }, { resumeAll: updated });
    this.turbo = new Turbo(emit);
    this.runner = new Runner((t, d) => { if (t === 'runner' && d.status === 'laedt') this.turbo.boost(this.runner.child?.pid); emit(t, d); });
    this.api = new Api(this);
    this.goals = new GoalRunner(this);
    this.goals.recover();
    this.api.apply();
    this.busy = new Map(); // chatId -> AbortController
    this.tester = null; // setzt das Fenster: bedient fertige Artefakte zur Probe
    this.live = new Map(); // chatId -> laufende Antwort, damit man sie beim Zurückkehren ganz sieht
    this.lock = Promise.resolve();
    this.engineJob = null;
    this.speechJob = null;
    this.idle = null;
    this.usedAt = Date.now();
    this.guard = setInterval(() => this.watchRam(), 15000);
    this.guard.unref?.();
  }

  // Geht der RAM aus und niemand rechnet, gibt Kamin seinen Teil von selbst frei.
  async watchRam() {
    if (!store.getSettings().ramGuard || this.working || this.busy.size || this.runner.state.status !== 'bereit' || Date.now() - this.usedAt < 45000) return;
    const free = os.freemem() / 1024 ** 3;
    if (free > 0.9) return;
    const title = this.runner.state.title;
    await this.exclusive(null, () => this.runner.stop());
    this.send('ram', { title, free });
  }

  // Immer nur eine Berechnung gleichzeitig, der Rest wartet.
  async exclusive(signal, fn) {
    const before = this.lock;
    let release;
    this.lock = new Promise((r) => { release = r; });
    try {
      await waitFor(before, signal);
    } catch (e) {
      before.then(release); // Platz in der Schlange ordentlich weitergeben
      throw e;
    }
    clearTimeout(this.idle);
    this.turbo.begin();
    this.working = true;
    try {
      if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
      return await fn();
    } finally {
      this.turbo.end();
      this.working = false;
      this.usedAt = Date.now();
      release();
      const min = store.getSettings().unloadMinutes;
      if (min > 0) this.idle = setTimeout(() => { if (!this.busy.size) this.runner.stop(); }, min * 60000);
    }
  }

  async loadForApi(name, signal) {
    const list = await models.list();
    const wanted = list.find((m) => publicName(m) === name || m.id === name)
      || list.find((m) => m.id === this.runner.state.modelId && this.runner.child)
      || list.find((m) => m.id === store.getSettings().lastModel) || list[0];
    if (!wanted) throw new Error('Es ist kein Modell installiert.');
    await this.runner.ensure(wanted, { signal });
  }

  async call(name, args) {
    const fn = this.handlers[name];
    if (!fn) throw new Error(`Unbekannter Befehl: ${name}`);
    return fn.call(this, args || {});
  }

  chatFile(id) {
    if (!store.isId(id)) throw new Error('Ungültiger Chat.');
    return path.join(store.DIR.chats, `${id}.json`);
  }
  readChat(id) {
    const c = store.readJson(this.chatFile(id), null);
    if (!c) throw new Error('Diesen Chat gibt es nicht mehr.');
    return c;
  }
  saveChat(chat) { store.writeJson(this.chatFile(chat.id), chat); }
  allChats() { return fs.readdirSync(store.DIR.chats).filter((f) => f.endsWith('.json')).map((f) => store.readJson(path.join(store.DIR.chats, f), null)).filter(Boolean); }
  thinkFor(model, effort, max) { return thinkParams(model, EFFORT[effort] || EFFORT.normal, max); }
  assistants() { return store.readJson(ASSISTANTS, BUILTIN); }

  systemPrompt(chat) {
    const a = this.assistants().find((x) => x.id === chat.assistantId);
    const today = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return `${a ? a.prompt : 'Du bist ein hilfreicher Assistent. Antworte klar und auf den Punkt.'}\n\nAntworte in der Sprache der Person, meistens Deutsch. Heute ist ${today}.`;
  }

  chatGoal(id) { return store.isId(id) ? store.readJson(this.chatFile(id), null)?.goal?.status : null; }

  async searchQuery(chat, text, signal) {
    const first = chat.messages.filter((m) => m.role === 'user').length <= 1;
    if (first && text.length < 110) return text;
    const recent = chat.messages.slice(-5).map((m) => `${m.role === 'user' ? 'Person' : 'Assistent'}: ${(m.content || '').slice(0, 400)}`).join('\n');
    let out = '';
    await this.runner.chat({
      messages: [{ role: 'user', content: `${recent}\n\nSchreib eine kurze Suchanfrage (höchstens 8 Wörter) für die letzte Nachricht der Person. Nur die Suchanfrage, sonst nichts.` }],
      max_tokens: 40, temperature: 0, chat_template_kwargs: { enable_thinking: false },
    }, { signal, onDelta: (d) => { out += d.content; } });
    const q = out.trim().split('\n')[0].replace(/^["„']|["“']$/g, '').slice(0, 120);
    return q.length > 3 ? q : text.slice(0, 110);
  }

  async generate(chat) {
    const ctrl = new AbortController();
    this.busy.set(chat.id, ctrl);
    const user = chat.messages.at(-1);
    const answer = { id: store.newId(), role: 'assistant', content: '', reasoning: '', at: Date.now() };
    const tell = (extra) => { if (extra.phase) live.phase = extra.phase; this.send('chat', { chatId: chat.id, messageId: answer.id, ...extra }); };
    const live = { answer, phase: 'wartet', flush: () => flush() };
    this.live.set(chat.id, live);
    tell({ start: true, phase: 'wartet' });
    let pending = { content: '', reasoning: '' };
    const flush = () => {
      if (!pending.content && !pending.reasoning) return;
      tell({ delta: pending });
      pending = { content: '', reasoning: '' };
    };
    const timer = setInterval(flush, 45);
    let took = Date.now();
    const take = (d) => {
      if (d.content && !answer.content && answer.reasoning) answer.thinkMs = Date.now() - took;
      answer.content += d.content;
      answer.reasoning += d.reasoning;
      pending.content += d.content;
      pending.reasoning += d.reasoning;
    };
    try {
      if (chat.mode === 'computer') {
        // Computer-Modus: viele kleine Schritte, der Motor ist nur während des Nachdenkens belegt.
        let model = await models.find(chat.modelId);
        answer.model = `${model.title} ${model.quant}`;
        if ((model.totalB || 99) <= 12 && model.ctx < 16384) model = { ...model, ctx: Math.min(model.ctxMax || 16384, 16384) };
        store.setSettings({ lastModel: model.id });
        this.send('computer', { chatId: chat.id, running: true });
        try {
          const out = await agent.run({ service: this, chat, model, answer, take, tell, signal: ctrl.signal });
          answer.stats = out.stats;
          answer.effort = chat.effort;
        } finally {
          this.send('computer', { chatId: chat.id, running: false });
          try { this.desktopUi?.browser.setAgent(false); } catch { /* Fenster schon zu */ }
        }
      } else await this.exclusive(ctrl.signal, async () => {
        const model = await models.find(chat.modelId);
        answer.model = `${model.title} ${model.quant}`;
        tell({ phase: 'laedt' });
        await this.runner.ensure(model, { signal: ctrl.signal });
        store.setSettings({ lastModel: model.id });
        const ctx = this.runner.state.ctx;
        took = Date.now();
        let sources = null;
        if (chat.web) {
          tell({ phase: 'sucht' });
          try {
            const q = await this.searchQuery(chat, user.content, ctrl.signal);
            tell({ phase: 'sucht', query: q });
            sources = await research(q, { signal: ctrl.signal, maxChars: Math.min(14000, ctx * 1.4) });
            answer.sources = sources.map(({ n, title, url }) => ({ n, title, url }));
            tell({ sources: answer.sources });
          } catch (e) {
            if (ctrl.signal.aborted) throw e;
            answer.notes = [e.message];
          }
        }
        const level = EFFORT[chat.effort] || EFFORT.normal;
        if (chat.mode) {
          answer.notes = answer.notes || [];
          const out = await studio.run({
            service: this, chat, model, ctx, sources, answer, take, signal: ctrl.signal, level: { id: chat.effort }, say: tell,
            restart: (x) => { flush(); answer.content = ''; tell({ reset: true, ...x }); },
          });
          if (out.stats) answer.stats = out.stats;
          answer.effort = chat.effort;
          if (out.stats?.tokens > 50) models.setSpeed(model.file, { tps: out.stats.tps, ctx, from: 'chat' });
          return;
        }
        const built = await prompt.fit({ chat, system: this.systemPrompt(chat), ctx, vision: !!model.mmproj, sources, replyShare: level.reply }, (t) => this.runner.count(t, ctrl.signal));
        answer.notes = [...(answer.notes || []), ...built.notes];
        tell({ phase: 'denkt', notes: answer.notes });
        const a = this.assistants().find((x) => x.id === chat.assistantId);
        const ask = (messages, max, onDelta) => this.runner.chat({
          messages, max_tokens: max, temperature: a?.temperature ?? 0.7, cache_prompt: true, ...thinkParams(model, level, max),
        }, { signal: ctrl.signal, onDelta });

        let messages = built.messages;
        let room = built.maxTokens;
        let extra = 0;
        if (level.review) {
          // Max: erst ein Entwurf, der bei den Gedanken landet, dann prüfen und neu schreiben.
          let draft = '';
          const first = await ask(messages, Math.floor(room * 0.5), (d) => {
            const head = d.content && !draft ? `${answer.reasoning ? '\n\n' : ''}Entwurf:\n` : '';
            draft += d.content;
            take({ content: '', reasoning: d.reasoning + head + d.content });
          });
          extra = first.stats?.tokens || 0;
          if (draft.trim()) {
            tell({ phase: 'prueft' });
            take({ content: '', reasoning: '\n\nPrüfung:\n' });
            messages = [...messages, { role: 'assistant', content: draft }, { role: 'user', content: REVIEW }];
            room = Math.max(256, room - (await this.runner.count(draft, ctrl.signal)) - 120);
          }
        }
        const out = await ask(messages, room, take);
        answer.stats = out.stats && { ...out.stats, tokens: out.stats.tokens + extra };
        answer.effort = chat.effort;
        if (out.finish === 'length') answer.notes.push('Die Antwort war zu lang und hört hier auf. Schreib „weiter“, um fortzufahren.');
        if (out.stats?.tokens > 50) models.setSpeed(model.file, { tps: out.stats.tps, ctx, from: 'chat' });
      });
    } catch (e) {
      if (ctrl.signal.aborted) answer.stopped = true;
      else answer.error = e.message === 'aborted' ? 'Der Motor hat die Verbindung verloren. Sende die Nachricht noch einmal.' : e.message;
    } finally {
      clearInterval(timer);
      flush();
      this.busy.delete(chat.id);
      this.live.delete(chat.id);
      // Der Chat kann inzwischen umbenannt oder gelöscht worden sein.
      const now = store.readJson(this.chatFile(chat.id), null);
      if (now) {
        now.messages.push(answer);
        if (chat.design) now.design = chat.design;
        if (chat.allow) now.allow = chat.allow;
        if (chat.mode) { if (chat.template) now.template = chat.template; else delete now.template; }
        now.updated = Date.now();
        this.saveChat(now);
      }
      tell({ done: true, message: answer });
      this.send('chats-changed');
    }
  }

  async shutdown() {
    clearInterval(this.guard);
    agent.stop();
    this.downloads.stop();
    for (const c of this.busy.values()) c.abort();
    await this.api.stop();
    this.runner.gen++;
    await this.runner.stop(true);
    await this.turbo.close();
  }
}

const titleOf = (text) => { const t = text.replace(/\s+/g, ' ').trim(); return t.length > 46 ? `${t.slice(0, 46).replace(/\s\S*$/, '')} …` : t; };

function waitFor(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const stop = () => reject(new DOMException('Abgebrochen', 'AbortError'));
    if (signal.aborted) { stop(); return; }
    signal.addEventListener('abort', stop, { once: true });
    promise.then(() => { signal.removeEventListener('abort', stop); resolve(); });
  });
}

const publicName = (m) => path.basename(m.file).replace(/(-00001-of-\d{5})?\.gguf$/i, '');

async function rateRepo(repo, known) {
  const hw = await hardware.detect();
  const s = store.getSettings();
  const disk = hardware.diskOf(hw, s.activeDir);
  const info = await hf.repoInfo(repo, known);
  const meta = hf.cachedInfo(repo);
  const arch = known?.arch || meta.arch;
  const variants = info.variants
    .filter((v) => !/^PQ2_0/.test(v.quant))
    .map((v) => ({
      ...v,
      ampel: rate({ weightsGB: v.weightsGB, tableGB: v.tableGB, totalB: info.totalB, activeB: info.activeB }, hw, disk, {
        ctx: s.ctx, measured: models.getSpeed(v.files[0].path), supported: engine.supports(arch),
      }),
    }));
  const preferred = known?.prefer && variants.find((v) => v.files[0].path.endsWith(known.prefer));
  const best = preferred || (variants.length ? pickVariant(variants) : null);
  return { repo, rev: meta.rev, totalB: info.totalB, activeB: info.activeB, mmproj: info.mmproj, variants, best: best?.id || null, license: meta.license, downloads: meta.downloads, gated: meta.gated };
}

Service.prototype.handlers = {
  async 'app.state'() {
    const hw = await hardware.detect();
    const list = await models.list();
    return {
      hw, settings: store.getSettings(), engine: engine.active(), engineKind: engine.kindFor(hw), engineBusy: !!this.engineJob,
      runner: this.runner.state, downloads: this.downloads.view(), speechReady: speech.ready(), api: this.api.status(),
      turbo: this.turbo.state, turboReady,
      models: list.map(slim), assistants: this.assistants(), busy: [...this.busy.keys()],
      dirs: store.getSettings().modelDirs.map((d) => ({ dir: d, free: hardware.freeSpace(d), ...hardware.diskOf(hw, d) })),
    };
  },
  'app.live': () => hardware.live(),
  'turbo.list'() { return this.turbo.list(); },

  async 'settings.set'(patch) {
    const before = store.getSettings();
    if (patch.apiPort !== undefined) {
      const p = Number(patch.apiPort);
      if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error('Der Port muss zwischen 1024 und 65535 liegen.');
      patch.apiPort = p;
    }
    if (patch.turboApps && !(Array.isArray(patch.turboApps) && patch.turboApps.every((x) => typeof x === 'string' && x.length < 120))) throw new Error('Ungültige Programmliste.');
    const s = store.setSettings(patch);
    if (patch.turbo || patch.turboApps) this.turbo.apply();
    if (s.apiEnabled !== before.apiEnabled || s.apiPort !== before.apiPort) await this.api.apply();
    return { settings: s, api: this.api.status() };
  },
  'models.addDir'({ dir }) {
    fs.accessSync(dir, fs.constants.W_OK);
    const s = store.getSettings();
    return store.setSettings({ modelDirs: [...new Set([...s.modelDirs, dir])], activeDir: dir });
  },
  async 'models.list'() { return (await models.list()).map(slim); },
  async 'models.remove'({ id }) {
    if (this.runner.state.modelId === id) await this.runner.stop();
    await models.remove(id);
    this.send('models-changed');
  },
  async 'models.setCtx'({ id, ctx }) {
    const n = Math.min(131072, Math.max(2048, Number(ctx) || 8192));
    store.setSettings({ modelCtx: { ...store.getSettings().modelCtx, [id]: n } });
    this.send('models-changed');
  },
  'models.load'({ id }) {
    return this.exclusive(null, async () => { await this.runner.ensure(await models.find(id)); store.setSettings({ lastModel: id }); });
  },
  'models.unload'() { return this.exclusive(null, () => this.runner.stop()); },
  'models.bench'({ id }) {
    return this.exclusive(null, async () => {
      const model = await models.find(id);
      await this.runner.ensure(model);
      this.send('bench', { id, running: true });
      try {
        const { stats } = await this.runner.chat({
          messages: [{ role: 'user', content: 'Erzähl ausführlich, wie ein Kachelofen funktioniert und warum er so lange warm bleibt.' }],
          max_tokens: 160, temperature: 0, cache_prompt: false, chat_template_kwargs: { enable_thinking: false },
        }, { onDelta() {} });
        if (!stats) throw new Error('Der Motor hat keine Messwerte geliefert.');
        models.setSpeed(model.file, { tps: stats.tps, promptTps: stats.promptTps, ctx: this.runner.state.ctx, from: 'test', place: this.runner.state.place });
        return stats;
      } finally {
        this.send('bench', { id, running: false });
        this.send('models-changed');
      }
    });
  },

  async 'catalog.list'() {
    const jobs = catalog.map(async (c) => {
      try { return { ...c, ...(await rateRepo(c.repo, c)) }; } catch (e) { return { ...c, variants: [], error: e.message }; }
    });
    return Promise.all(jobs);
  },
  async 'hf.search'({ query }) { return hf.search(query); },
  async 'hf.repo'({ repo }) { return rateRepo(repo); },

  async 'downloads.add'({ repo, variantId, title, vision }) {
    const known = catalog.find((c) => c.repo === repo);
    const info = await rateRepo(repo, known);
    const variant = info.variants.find((v) => v.id === variantId);
    if (!variant) throw new Error('Diese Fassung gibt es nicht mehr.');
    return this.downloads.add({ repo, rev: info.rev, title: known?.title || title || repo.split('/')[1], variant, mmproj: vision === false ? null : info.mmproj, totalB: info.totalB, activeB: info.activeB });
  },
  'downloads.pause'({ id }) { this.downloads.pause(id); },
  'downloads.resume'({ id }) { this.downloads.resume(id); },
  'downloads.cancel'({ id }) { this.downloads.cancel(id); },

  async 'engine.check'() {
    const rel = await engine.latest(engine.kindFor(await hardware.detect()));
    return { tag: rel.tag, date: rel.date, size: rel.size, current: engine.active()?.tag || null };
  },
  async 'engine.install'() {
    if (this.engineJob) return this.engineJob;
    this.engineJob = (async () => {
      const info = await engine.install(await hardware.detect(), (p) => this.send('engine', p), undefined,
        (swap) => this.exclusive(null, async () => { await this.runner.stop(); swap(); }));
      this.send('engine', { done: 1, total: 1, phase: 'fertig' });
      this.send('models-changed');
      return info;
    })();
    try { return await this.engineJob; } finally { this.engineJob = null; }
  },

  async 'speech.install'() {
    if (!this.speechJob) this.speechJob = speech.install((p) => this.send('speech', p)).finally(() => { this.speechJob = null; });
    await this.speechJob;
    return true;
  },
  async 'speech.transcribe'({ wav }) { return speech.transcribe(wav, (await hardware.detect()).threads); },

  'chats.list'() {
    const out = [];
    for (const f of fs.readdirSync(store.DIR.chats)) {
      if (!f.endsWith('.json')) continue;
      const c = store.readJson(path.join(store.DIR.chats, f), null);
      if (c) out.push({ id: c.id, title: c.title, updated: c.updated, pinned: !!c.pinned, assistantId: c.assistantId || null, goal: c.goal?.status || null });
    }
    return out.sort((a, b) => b.updated - a.updated);
  },
  'chats.get'({ id }) {
    const live = this.live.get(id);
    live?.flush();
    return { ...this.readChat(id), busy: this.busy.has(id), live: live ? { ...live.answer, phase: live.phase } : null };
  },
  'chats.update'({ id, title, pinned }) {
    const c = this.readChat(id);
    if (typeof title === 'string' && title.trim()) c.title = title.trim().slice(0, 80);
    if (typeof pinned === 'boolean') c.pinned = pinned;
    this.saveChat(c);
    this.send('chats-changed');
  },
  'chats.remove'({ id }) {
    this.busy.get(id)?.abort();
    fs.rmSync(this.chatFile(id), { force: true });
    this.send('chats-changed');
  },
  'chats.search'({ query }) {
    const q = String(query).toLowerCase();
    const hits = [];
    for (const f of fs.readdirSync(store.DIR.chats)) {
      const c = store.readJson(path.join(store.DIR.chats, f), null);
      if (c && (c.title.toLowerCase().includes(q) || c.messages.some((m) => (m.content || '').toLowerCase().includes(q)))) hits.push(c.id);
    }
    return hits;
  },
  'chats.export'({ id }) {
    const c = this.readChat(id);
    return { name: c.title.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Chat', text: `# ${c.title}\n\n${c.messages.map((m) => `**${m.role === 'user' ? 'Du' : m.model || 'Modell'}**\n\n${m.content}`).join('\n\n---\n\n')}\n` };
  },
  /** Neue Nachricht, oder ab fromMessageId neu ansetzen (bearbeiten / neu schreiben). */
  async 'chats.send'({ chatId, text, attachments, modelId, assistantId, web, effort, mode, fromMessageId }) {
    if (chatId && this.busy.has(chatId)) {
      // Während ein Ziel läuft, ist jede Nachricht ein Hinweis für die nächsten Schritte.
      if (this.readChat(chatId).goal?.status !== 'laeuft' || fromMessageId || !String(text || '').trim()) throw new Error('In diesem Chat läuft gerade noch eine Antwort.');
      return this.goals.patch(chatId, (c) => {
        c.goal.hints.push(String(text).trim().slice(0, 1500));
        c.messages.push({ id: store.newId(), role: 'user', content: String(text).trim(), hint: true, at: Date.now() });
      });
    }
    await models.find(modelId);
    const now = Date.now();
    const chat = chatId ? this.readChat(chatId) : { id: store.newId(), title: '', created: now, messages: [] };
    Object.assign(chat, { modelId, web: !!web, effort: EFFORT[effort] ? effort : 'normal', assistantId: assistantId || null, updated: now });
    if (mode !== undefined) {
      const next = ['artifact', 'design', 'computer'].includes(mode) ? mode : null;
      if (next !== chat.mode) { delete chat.design; delete chat.template; }
      chat.mode = next;
    }
    if (fromMessageId) {
      const i = chat.messages.findIndex((m) => m.id === fromMessageId);
      if (i >= 0) {
        const old = chat.messages[i];
        chat.messages = chat.messages.slice(0, i);
        if (chat.summary && !chat.messages.some((m) => m.id === chat.summary.upTo)) delete chat.summary;
        if (old.role === 'user') chat.messages.push({ ...old, content: text ?? old.content, at: now });
      }
      if (chat.messages.at(-1)?.role !== 'user') throw new Error('Hier lässt sich keine neue Antwort schreiben.');
    } else {
      const files = (Array.isArray(attachments) ? attachments : []).slice(0, 10)
        .filter((a) => (a.kind === 'text' && typeof a.text === 'string') || (a.kind === 'image' && /^data:image\/(png|jpeg|webp);base64,/.test(a.dataUrl || '')))
        .map((a) => ({ kind: a.kind, name: String(a.name || 'Datei').slice(0, 120), ...(a.kind === 'text' ? { text: a.text.slice(0, 400000) } : { dataUrl: a.dataUrl }) }));
      if (!String(text || '').trim() && !files.length) throw new Error('Schreib zuerst eine Nachricht.');
      chat.messages.push({ id: store.newId(), role: 'user', content: String(text || ''), attachments: files, at: now });
    }
    if (!chat.title) {
      const t = (String(text || '').trim() || chat.messages[0].attachments?.[0]?.name || 'Neuer Chat').replace(/\s+/g, ' ');
      chat.title = titleOf(t);
    }
    this.saveChat(chat);
    this.send('chats-changed');
    this.generate(chat);
    return chat;
  },
  'chats.stop'({ id }) {
    if (this.busy.has(id) && this.chatGoal(id) === 'laeuft') this.goals.halt(id, 'pause');
    else this.busy.get(id)?.abort();
  },

  /** Fasst den Chat zusammen, damit das Modell wieder Platz im Gedächtnis hat. Der Verlauf bleibt sichtbar. */
  async 'chats.compact'({ id, modelId }) {
    if (this.busy.has(id)) throw new Error('In diesem Chat läuft gerade noch etwas.');
    const chat = this.readChat(id);
    const from = chat.summary ? chat.messages.findIndex((m) => m.id === chat.summary.upTo) + 1 : 0;
    const part = chat.messages.slice(from);
    while (part.length && !(part.at(-1).role === 'assistant' && part.at(-1).content)) part.pop();
    if (part.length < 4) throw new Error('Seit der letzten Zusammenfassung ist noch zu wenig dazugekommen.');
    const ctrl = new AbortController();
    this.busy.set(id, ctrl);
    let summary = null;
    try {
      return await this.exclusive(ctrl.signal, async () => {
        const model = await models.find(modelId || chat.modelId);
        await this.runner.ensure(model, { signal: ctrl.signal });
        const max = Math.floor(this.runner.state.ctx * 1.9);
        // Lange Chats Stück für Stück, immer mit der bisherigen Zusammenfassung davor.
        const chunks = [[]];
        let size = 0;
        for (const m of part) {
          const files = (m.attachments || []).filter((a) => a.kind === 'text').map((a) => `[Datei ${a.name}: ${prompt.clip(a.text, 3000).text}]\n`).join('');
          const line = prompt.clip(`${m.role === 'user' ? 'Person' : 'Assistent'}: ${files}${m.content}`, max).text;
          if (size + line.length > max && chunks.at(-1).length) { chunks.push([]); size = 0; }
          chunks.at(-1).push({ line, id: m.id });
          size += line.length;
        }
        for (const c of chunks) {
          const before = summary || chat.summary;
          let text = '';
          await this.runner.chat({
            messages: [{ role: 'user', content: `${before ? `Bisherige Zusammenfassung:\n${before.text}\n\n` : ''}Chat:\n${c.map((x) => x.line).join('\n\n')}\n\nSchreib eine Zusammenfassung von allem in höchstens 250 Wörtern. Behalte Ziele, Entscheidungen, Namen, Zahlen und offene Fragen.` }],
            max_tokens: 700, temperature: 0.2, ...thinkParams(model, EFFORT.sofort, 700),
          }, { signal: ctrl.signal, onDelta: (d) => { text += d.content; } });
          if (!text.trim()) throw new Error('Das Modell hat keine Zusammenfassung geschrieben.');
          summary = { text: text.trim(), upTo: c.at(-1).id, at: Date.now() };
          const now = this.readChat(id);
          now.summary = summary;
          this.saveChat(now);
        }
        return summary;
      });
    } finally {
      this.busy.delete(id);
      this.send('chat', { chatId: id, goalEnd: true, summary });
    }
  },

  /** Ausdauer-Modus: ein Ziel über viele Schritte verfolgen. minutes 0 = ohne Zeitgrenze */
  async 'goal.start'({ chatId, text, minutes, modelId, assistantId, web, effort }) {
    if (chatId && this.busy.has(chatId)) throw new Error('In diesem Chat läuft gerade noch etwas. Stoppe es zuerst.');
    const parsed = parseGoal(String(text || ''));
    if (!parsed.text) throw new Error('Schreib dazu, was erreicht werden soll, zum Beispiel: /goal Schreib mir einen Trainingsplan für 8 Wochen.');
    await models.find(modelId);
    const now = Date.now();
    const chat = chatId ? this.readChat(chatId) : { id: store.newId(), title: '', created: now, messages: [] };
    const limit = Math.min(1440, Math.max(0, Math.round(parsed.minutes ?? (Number.isFinite(minutes) ? minutes : 60))));
    Object.assign(chat, { modelId, web: !!web, effort: EFFORT[effort] ? effort : 'normal', assistantId: assistantId || null, updated: now, goal: create(parsed.text, limit, chat) });
    chat.messages.push({ id: store.newId(), role: 'user', content: parsed.text, goal: true, at: now });
    if (!chat.title) chat.title = titleOf(parsed.text);
    this.saveChat(chat);
    this.goals.run(chat.id).catch((e) => console.error(e));
    return chat;
  },
  async 'goal.resume'({ chatId, modelId, effort, web, assistantId }) {
    if (this.busy.has(chatId)) throw new Error('In diesem Chat läuft gerade noch eine Antwort.');
    const chat = this.readChat(chatId);
    if (!chat.goal) throw new Error('In diesem Chat gibt es kein Ziel.');
    await models.find(modelId || chat.modelId);
    this.goals.patch(chatId, (c) => {
      if (modelId) Object.assign(c, { modelId, web: !!web, effort: EFFORT[effort] ? effort : c.effort, assistantId: assistantId || null });
      // War die Zeit um, gibt es noch einmal dieselbe Zeit dazu.
      if (c.goal.minutes && c.goal.usedMs >= c.goal.minutes * 60000) c.goal.minutes = Math.ceil(c.goal.usedMs / 60000) + (c.goal.slice || c.goal.minutes);
      if (c.goal.status === 'fertig') c.goal.checks = 0;
    });
    this.goals.run(chatId).catch((e) => console.error(e));
  },
  'goal.pause'({ chatId }) { this.goals.halt(chatId, 'pause'); },
  'goal.stop'({ chatId }) { this.goals.halt(chatId, 'gestoppt'); },

  async 'compare.run'({ text, modelIds }) {
    const id = store.newId();
    const ctrl = new AbortController();
    this.busy.set(id, ctrl);
    const say = (slot, x) => this.send('compare', { id, slot, ...x });
    (async () => {
      try {
        for (const [slot, modelId] of modelIds.slice(0, 2).entries()) {
          if (ctrl.signal.aborted) break;
          say(slot, { phase: 'laedt' });
          try {
            await this.exclusive(ctrl.signal, async () => {
              const model = await models.find(modelId);
              await this.runner.ensure(model, { signal: ctrl.signal });
              say(slot, { phase: 'schreibt' });
              const out = await this.runner.chat({
                messages: [{ role: 'system', content: this.systemPrompt({}) }, { role: 'user', content: text }],
                max_tokens: 1500, temperature: 0.7, chat_template_kwargs: { enable_thinking: false },
              }, { signal: ctrl.signal, onDelta: (d) => say(slot, { delta: d }) });
              if (out.stats?.tokens > 50) models.setSpeed(model.file, { tps: out.stats.tps, ctx: this.runner.state.ctx, from: 'chat' });
              say(slot, { phase: 'fertig', stats: out.stats });
            });
          } catch (e) {
            say(slot, ctrl.signal.aborted ? { phase: 'gestoppt' } : { phase: 'fehler', error: e.message });
          }
        }
      } finally {
        this.busy.delete(id);
        this.send('compare', { id, finished: true });
      }
    })();
    return id;
  },

  'assistants.save'({ id, name, prompt: text, temperature, color }) {
    if (!String(name || '').trim() || !String(text || '').trim()) throw new Error('Name und Anweisung dürfen nicht leer sein.');
    const list = this.assistants();
    const item = { id: store.isId(id) ? id : store.newId(), name: String(name).trim().slice(0, 40), prompt: String(text).slice(0, 8000), temperature: Math.min(1.5, Math.max(0, Number(temperature) || 0)), color: color || 'pflaume' };
    const i = list.findIndex((a) => a.id === item.id);
    const next = i >= 0 ? list.with(i, item) : [...list, item];
    store.writeJson(ASSISTANTS, next);
    this.send('assistants', next);
    return item;
  },
  'assistants.remove'({ id }) {
    const next = this.assistants().filter((a) => a.id !== id);
    store.writeJson(ASSISTANTS, next);
    this.send('assistants', next);
  },
};

const slim = ({ parts, folder, ...m }) => ({ ...m, name: publicName(m), mmproj: !!m.mmproj });

module.exports = { Service };
