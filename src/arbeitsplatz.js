'use strict';
// Was der Computer-Modus vom Fenster braucht: Bildschirmfoto, eingebauter Browser, Nachfrage bei der Person.
const { BrowserWindow, WebContentsView, ipcMain, screen, desktopCapturer, session, dialog, shell } = require('electron');
const path = require('node:path');

const BAR = 52; // Höhe der Leiste über der Seite

/** Bildschirmfoto des Hauptbildschirms, höchstens width Punkte breit. */
async function screenshot(width = 1024) {
  const d = screen.getPrimaryDisplay();
  const phys = { w: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor) };
  const w = Math.min(width, phys.w);
  const h = Math.round((phys.h * w) / phys.w);
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: w, height: h } });
  const src = sources.find((s) => s.display_id === String(d.id)) || sources[0];
  if (!src || src.thumbnail.isEmpty()) throw new Error('Das Bildschirmfoto hat nicht geklappt.');
  const size = src.thumbnail.getSize();
  return { dataUrl: `data:image/jpeg;base64,${src.thumbnail.toJPEG(78).toString('base64')}`, w: size.width, h: size.height, phys };
}

/** Größe des Bildschirms in echten Pixeln und in Bild-Punkten (ohne Foto). */
function screenSize(width = 1024) {
  const d = screen.getPrimaryDisplay();
  const phys = { w: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor) };
  const w = Math.min(width, phys.w);
  return { w, h: Math.round((phys.h * w) / phys.w), phys };
}

// Läuft in der Seite: nummeriert alles Bedienbare und liefert Text und Liste.
const READ = `(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
  document.querySelectorAll('[data-kamin-nr]').forEach((e) => e.removeAttribute('data-kamin-nr'));
  const sel = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=option],[role=switch],[role=textbox],[role=searchbox],[role=combobox],[contenteditable=""],[contenteditable=true],[onclick]';
  const all = [...document.querySelectorAll(sel)].filter((e) => vis(e) && !e.closest('[aria-hidden=true]'));
  const inner = all.filter((e) => !all.some((o) => o !== e && o.contains(e) && (o.matches('a,button,[role=button]'))));
  const H = innerHeight;
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < H; };
  const list = [...inner.filter(seen), ...inner.filter((e) => !seen(e))].slice(0, 140);
  const clip = (t, n) => { t = String(t || '').replace(/\\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  const label = (e) => clip(e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.innerText || e.getAttribute('placeholder') || e.getAttribute('title') || e.getAttribute('alt') || (e.querySelector && e.querySelector('img[alt]') && e.querySelector('img[alt]').alt) || e.name || '', 70);
  const lines = list.map((e, i) => {
    const n = i + 1;
    e.setAttribute('data-kamin-nr', String(n));
    const tag = e.tagName.toLowerCase();
    const role = e.getAttribute('role') || '';
    const type = (e.getAttribute('type') || '').toLowerCase();
    let art = 'Element';
    if (tag === 'a' || role === 'link') art = 'Link';
    else if (tag === 'button' || role === 'button' || type === 'submit' || type === 'button') art = 'Knopf';
    else if (type === 'checkbox' || role === 'checkbox' || role === 'switch') art = 'Haken ' + ((e.checked || e.getAttribute('aria-checked') === 'true') ? '(an)' : '(aus)');
    else if (type === 'radio' || role === 'radio') art = 'Option ' + ((e.checked || e.getAttribute('aria-checked') === 'true') ? '(gewählt)' : '');
    else if (tag === 'select') art = 'Auswahl [' + [...e.options].slice(0, 8).map((o) => clip(o.text, 25)).join(' | ') + '] gewählt: ' + clip(e.selectedOptions[0] && e.selectedOptions[0].text, 30);
    else if (tag === 'textarea' || tag === 'input' || role === 'textbox' || role === 'searchbox' || role === 'combobox' || e.isContentEditable) art = type === 'password' ? 'Passwortfeld' : 'Feld' + (e.value ? ' (enthält: ' + clip(type === 'password' ? '***' : e.value, 40) + ')' : '');
    else if (role === 'tab') art = 'Reiter';
    else if (role === 'menuitem' || role === 'option') art = 'Eintrag';
    else if (tag === 'summary') art = 'Aufklapper';
    const where = seen(e) ? '' : ' (weiter unten)';
    return '[' + n + '] ' + art + ' „' + label(e) + '“' + where;
  });
  const text = (document.body ? document.body.innerText : '').replace(/\\n{3,}/g, '\\n\\n');
  const max = document.documentElement.scrollHeight - innerHeight;
  return { title: document.title, url: location.href, lines, text, y: Math.round(scrollY), max: Math.max(0, Math.round(max)) };
})()`;

class KaminBrowser {
  constructor(icon) { this.icon = icon; this.win = null; this.view = null; this.agent = false; }

  part() {
    if (this.ses) return this.ses;
    const s = session.fromPartition('persist:kamin-browser');
    // Seiten bekommen keine Kamera, kein Mikrofon, keinen Standort und keine Benachrichtigungen.
    s.setPermissionRequestHandler((_w, perm, cb) => cb(['fullscreen', 'clipboard-sanitized-write'].includes(perm)));
    s.setPermissionCheckHandler((_w, perm) => ['fullscreen', 'clipboard-sanitized-write'].includes(perm));
    s.setUserAgent(s.getUserAgent().replace(/\s(Electron|kamin|Kamin)\/\S+/g, ''));
    this.ses = s;
    return s;
  }

  ensure(show = true) {
    if (this.win && !this.win.isDestroyed()) {
      if (show) { if (this.win.isMinimized()) this.win.restore(); this.win.showInactive(); }
      return;
    }
    const win = new BrowserWindow({
      width: 1180, height: 860, minWidth: 520, minHeight: 360, title: 'Kamin Browser', icon: this.icon, show: false, autoHideMenuBar: true, backgroundColor: '#f6f3ee',
      webPreferences: { preload: path.join(__dirname, 'browser-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    win.setMenu(null);
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.loadURL('kamin://app/browser.html');
    const view = new WebContentsView({ webPreferences: { session: this.part(), sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.contentView.addChildView(view);
    const fit = () => { const [w, h] = win.getContentSize(); view.setBounds({ x: 0, y: BAR, width: w, height: Math.max(0, h - BAR) }); };
    fit();
    win.on('resize', fit);
    const wc = view.webContents;
    wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) wc.loadURL(url); return { action: 'deny' }; });
    wc.on('will-navigate', (e, url) => { if (!/^(https?:|about:blank)/i.test(url)) e.preventDefault(); });
    for (const ev of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated']) wc.on(ev, () => this.tell());
    wc.on('did-fail-load', (_e, code, desc, url, main) => { if (main && code !== -3) this.tell({ fehler: `${desc} (${url})` }); });
    win.on('closed', () => { this.win = null; this.view = null; });
    win.once('ready-to-show', () => { if (show) win.show(); });
    this.win = win;
    this.view = view;
    wc.loadURL('about:blank');
  }

  state(extra = {}) {
    const wc = this.view?.webContents;
    if (!wc) return { url: '', title: '' };
    return { url: wc.getURL() === 'about:blank' ? '' : wc.getURL(), title: wc.getTitle(), loading: wc.isLoading(), back: wc.navigationHistory.canGoBack(), forward: wc.navigationHistory.canGoForward(), agent: this.agent, ...extra };
  }

  tell(extra) {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('browser-state', this.state(extra));
      const t = this.view?.webContents.getTitle();
      this.win.setTitle(t && t !== 'about:blank' ? `${t} – Kamin Browser` : 'Kamin Browser');
    }
  }

  setAgent(on) { this.agent = !!on; this.tell(); }

  normalize(input) {
    const t = String(input || '').trim();
    if (!t) return '';
    if (/^https?:\/\//i.test(t)) return t;
    if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(t) || /^localhost(:\d+)?(\/\S*)?$/i.test(t)) return `${/^localhost/i.test(t) ? 'http' : 'https'}://${t}`;
    return `https://duckduckgo.com/?q=${encodeURIComponent(t)}`;
  }

  async settle(ms = 9000) {
    const wc = this.view.webContents;
    const until = Date.now() + ms;
    await new Promise((r) => setTimeout(r, 250));
    while (wc.isLoading() && Date.now() < until) await new Promise((r) => setTimeout(r, 150));
    await new Promise((r) => setTimeout(r, 350));
  }

  async open(input, show = true) {
    this.ensure(show);
    const url = this.normalize(input);
    if (!url) return this.state();
    try { await this.view.webContents.loadURL(url); } catch (e) { if (!/ERR_ABORTED/.test(e.message)) throw new Error(`Die Seite lädt nicht: ${e.message.replace(/^.*?(ERR_\w+).*$/s, '$1')}`); }
    await this.settle();
    return this.state();
  }

  need() { if (!this.view) throw new Error('Der Browser ist noch nicht offen. Öffne zuerst eine Seite mit browser_oeffnen.'); return this.view.webContents; }

  async read() {
    const wc = this.need();
    const r = await wc.executeJavaScript(READ, true);
    return r;
  }

  async point(nr) {
    const wc = this.need();
    const p = await wc.executeJavaScript(`(() => { const e = document.querySelector('[data-kamin-nr="${Number(nr)}"]'); if (!e) return null; e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), tag: e.tagName.toLowerCase(), type: (e.type || '').toLowerCase() }; })()`, true);
    if (!p) throw new Error(`Es gibt kein Element mit der Nummer ${nr}. Lies die Seite mit browser_lesen neu.`);
    return p;
  }

  async click(nr) {
    const wc = this.need();
    const p = await this.point(nr);
    await new Promise((r) => setTimeout(r, 120));
    wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
    wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await this.settle(8000);
    return this.state();
  }

  async type(nr, text, enter) {
    const wc = this.need();
    const p = await this.point(nr);
    if (p.tag === 'select') {
      const ok = await wc.executeJavaScript(`(() => { const e = document.querySelector('[data-kamin-nr="${Number(nr)}"]'); const t = ${JSON.stringify(String(text))}.toLowerCase(); const o = [...e.options].find((o) => o.text.trim().toLowerCase() === t) || [...e.options].find((o) => o.text.toLowerCase().includes(t) || o.value.toLowerCase() === t); if (!o) return false; e.value = o.value; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`, true);
      if (!ok) throw new Error(`In der Auswahl gibt es keinen Eintrag „${text}“.`);
    } else {
      wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await new Promise((r) => setTimeout(r, 120));
      // Alten Inhalt ersetzen statt anhängen.
      await wc.executeJavaScript(`(() => { const e = document.querySelector('[data-kamin-nr="${Number(nr)}"]'); if (!e) return; e.focus(); if (typeof e.select === 'function') e.select(); else document.execCommand('selectAll'); })()`, true);
      await wc.insertText(String(text));
    }
    if (enter) {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
      wc.sendInputEvent({ type: 'char', keyCode: '\r' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    }
    await this.settle(enter ? 8000 : 1500);
    return this.state();
  }

  async scroll(dir) {
    const wc = this.need();
    await wc.executeJavaScript(`scrollBy({ top: innerHeight * 0.8 * ${dir === 'hoch' ? -1 : 1}, behavior: 'instant' })`, true);
    await new Promise((r) => setTimeout(r, 300));
    return this.state();
  }

  async back() {
    const wc = this.need();
    if (!wc.navigationHistory.canGoBack()) throw new Error('Es gibt keine vorherige Seite.');
    wc.navigationHistory.goBack();
    await this.settle();
    return this.state();
  }

  async shot(width = 1024) {
    const wc = this.need();
    let img = await wc.capturePage();
    if (img.getSize().width > width) img = img.resize({ width });
    const size = img.getSize();
    return { dataUrl: `data:image/jpeg;base64,${img.toJPEG(78).toString('base64')}`, w: size.width, h: size.height };
  }

  /** Befehle aus der Leiste über der Seite. */
  bar(what, arg) {
    const wc = this.view?.webContents;
    if (!wc) return null;
    if (what === 'go') return this.open(arg);
    if (what === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    if (what === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    if (what === 'reload') wc.reload();
    if (what === 'stop') wc.stop();
    if (what === 'external' && /^https?:/i.test(wc.getURL())) shell.openExternal(wc.getURL());
    return this.state();
  }

  register() {
    ipcMain.handle('browser', async (e, what, arg) => {
      if (!this.win || e.sender !== this.win.webContents) return { error: 'Nicht erlaubt.' };
      try { return { value: what === 'state' ? this.state() : await this.bar(what, arg) }; } catch (err) { return { error: err.message }; }
    });
  }
}

/** Fragt die Person, bevor das Modell etwas Folgenreiches tut. Liefert 'ja', 'immer' oder 'nein'. */
async function confirm(win, { title, detail, signal }) {
  if (!win || win.isDestroyed()) return 'nein';
  if (win.isMinimized()) win.restore();
  win.flashFrame(true);
  try {
    const r = await dialog.showMessageBox(win, {
      type: 'question', title: 'Kamin will etwas auf deinem Laptop tun', message: title, detail: String(detail || '').slice(0, 1500),
      buttons: ['Erlauben', 'Für diesen Chat immer erlauben', 'Ablehnen'], defaultId: 0, cancelId: 2, noLink: true, signal,
    });
    return ['ja', 'immer', 'nein'][r.response] || 'nein';
  } finally {
    if (!win.isDestroyed()) win.flashFrame(false);
  }
}

module.exports = { screenshot, screenSize, KaminBrowser, confirm };
