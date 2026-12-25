'use strict';
const { app, BrowserWindow, ipcMain, protocol, dialog, shell, session, nativeTheme, Menu, Notification, powerSaveBlocker, globalShortcut } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./core/store');

store.ensureDirs();
app.setPath('userData', path.join(store.DIR.daten, 'fenster'));
app.setAppUserModelId('party.kamin.desktop');

// Ein zweiter Start darf nichts anfassen, sonst beendet er den Motor des ersten.
const first = app.requestSingleInstanceLock();
if (!first) app.quit();

protocol.registerSchemesAsPrivileged([
  { scheme: 'kamin', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'kamin-vorschau', privileges: { standard: true, secure: true } },
  { scheme: 'kamin-probe', privileges: { standard: true, secure: true } },
]);

const { Service } = require('./core/service');
const { probelauf } = require('./probelauf');
const arbeitsplatz = require('./arbeitsplatz');
const UI = path.join(__dirname, '..', 'ui', 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; frame-src kamin-vorschau:; base-uri 'none'; form-action 'none'";

const previews = new Map();
let win = null;
let service = null;
const browser = new arbeitsplatz.KaminBrowser(path.join(__dirname, '..', 'build', 'icon.ico'));

function serveUi(req) {
  const url = new URL(req.url);
  const file = path.normalize(path.join(UI, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  if (url.host !== 'app' || !file.startsWith(UI + path.sep)) return new Response('', { status: 404 });
  try {
    return new Response(fs.readFileSync(file), { headers: { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Security-Policy': CSP } });
  } catch {
    return new Response('', { status: 404 });
  }
}

// Vom Modell geschriebene Seiten laufen abgeschottet, ohne Internet, außer die Person erlaubt es.
function servePreview(req) {
  const p = previews.get(new URL(req.url).host);
  if (!p) return new Response('', { status: 404 });
  const src = p.net ? "'unsafe-inline' 'unsafe-eval' https: data: blob:" : "'unsafe-inline' 'unsafe-eval' data: blob:";
  // Meldet Laufzeitfehler der Seite an die Vorschau.
  const probe = "<script>(()=>{const s=t=>parent.postMessage({kamin:'fehler',text:String(t)},'*');addEventListener('error',e=>{if(e.message)s(e.message+(e.lineno?' (Zeile '+e.lineno+')':''))});addEventListener('unhandledrejection',e=>s(e.reason?.message||e.reason));addEventListener('focus',()=>{if(document.activeElement===document.body)document.querySelector('[autofocus],input:not([readonly]):not([type=checkbox]),textarea')?.focus()})})()</script>";
  const html = /<head[^>]*>/i.test(p.html) ? p.html.replace(/<head[^>]*>/i, (m) => m + probe) : /<!doctype[^>]*>/i.test(p.html) ? p.html.replace(/<!doctype[^>]*>/i, (m) => m + probe) : probe + p.html;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': `default-src ${src}; form-action 'none'; base-uri 'none'` } });
}

const isOwnFolder = (p) => [store.DIR.root, ...store.getSettings().modelDirs].some((d) => path.resolve(p) === path.resolve(d));

// Befehle, die nur das Fenster braucht (Dialoge, Dateien, Links).
const shellCalls = {
  async 'ui.pickFolder'() {
    const r = await dialog.showOpenDialog(win, { title: 'Ordner für Modelle wählen', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return null;
    // Den Programmordner leert jedes Update. Modelle dürfen dort nicht liegen.
    const home = path.dirname(process.execPath).toLowerCase();
    if (app.isPackaged && `${path.resolve(r.filePaths[0]).toLowerCase()}${path.sep}`.startsWith(home + path.sep)) throw new Error('Das ist der Programmordner von Kamin. Er wird bei jedem Update geleert. Wähle einen anderen Ordner.');
    await service.call('models.addDir', { dir: r.filePaths[0] });
    return r.filePaths[0];
  },
  'ui.openFolder'({ dir }) { if (isOwnFolder(dir)) return shell.openPath(dir); },
  'ui.openLink'({ url }) { if (/^https?:\/\//i.test(url)) return shell.openExternal(url); },
  async 'ui.saveText'({ name, text, ext }) {
    const e = /^[a-z0-9]{1,5}$/.test(ext || '') ? ext : 'md';
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), `${name}.${e}`) });
    if (r.canceled) return false;
    fs.writeFileSync(r.filePath, text);
    return true;
  },
  // Schreibt die Seite in den eigenen Ordner und öffnet sie im Standardbrowser.
  'ui.openHtml'({ name, html }) {
    const dir = path.join(store.DIR.root, 'Artefakte');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${String(name).replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'Artefakt'}.html`);
    fs.writeFileSync(file, String(html));
    return shell.openPath(file);
  },
  'ui.preview'({ html, net }) {
    // Gleicher Code, gleiche Adresse: So bleiben Spielstände beim Neustart der Vorschau erhalten.
    const id = crypto.createHash('sha256').update(String(html)).digest('hex').slice(0, 24);
    previews.set(id, { html: String(html), net: !!net });
    if (previews.size > 12) previews.delete(previews.keys().next().value);
    return `kamin-vorschau://${id}/`;
  },
  // Eingebauter Browser, den auch das Modell im Computer-Modus sehen und bedienen kann.
  async 'browser.open'({ url }) {
    await browser.open(String(url || ''), true);
    browser.win?.focus();
  },
  'ui.theme'({ theme }) {
    nativeTheme.themeSource = ['light', 'dark'].includes(theme) ? theme : 'system';
    paintBar();
  },
};

function paintBar() {
  const dark = nativeTheme.shouldUseDarkColors;
  win?.setTitleBarOverlay({ color: '#00000000', symbolColor: dark ? '#d9ccbf' : '#4a3b32', height: 44 });
  win?.setBackgroundColor(dark ? '#1e1815' : '#f6f3ee');
}

function createWindow() {
  nativeTheme.themeSource = ['light', 'dark'].includes(store.getSettings().theme) ? store.getSettings().theme : 'system';
  win = new BrowserWindow({
    width: 1280, height: 840, minWidth: 720, minHeight: 520, show: false, title: 'Kamin',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#4a3b32', height: 44 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  paintBar();
  win.once('ready-to-show', () => { if (!process.env.KAMIN_HIDDEN) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('kamin://app/')) e.preventDefault(); });
  win.webContents.on('context-menu', (_e, p) => {
    const items = [];
    for (const w of p.dictionarySuggestions.slice(0, 4)) items.push({ label: w, click: () => win.webContents.replaceMisspelling(w) });
    if (items.length) items.push({ type: 'separator' });
    if (p.isEditable) items.push({ role: 'cut', label: 'Ausschneiden' }, { role: 'copy', label: 'Kopieren' }, { role: 'paste', label: 'Einfügen' }, { role: 'selectAll', label: 'Alles auswählen' });
    else if (p.selectionText.trim()) items.push({ role: 'copy', label: 'Kopieren' });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  win.loadURL('kamin://app/');
  // Ohne Hauptfenster soll das Browserfenster Kamin nicht weiterlaufen lassen.
  win.on('closed', () => app.quit());
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

app.whenReady().then(() => {
  if (!first) return;
  Menu.setApplicationMenu(process.env.KAMIN_DEV ? Menu.getApplicationMenu() : null);
  protocol.handle('kamin', serveUi);
  protocol.handle('kamin-vorschau', servePreview);
  const own = (wc) => wc === win?.webContents;
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => {
    const top = own(wc) && (d.requestingUrl || '').startsWith('kamin://app/');
    cb(top && ((perm === 'media' && (d.mediaTypes || []).every((t) => t === 'audio')) || perm === 'clipboard-sanitized-write'));
  });
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => own(wc) && origin.startsWith('kamin://app') && ['media', 'clipboard-sanitized-write'].includes(perm));

  service = new Service();
  service.tester = probelauf;
  browser.register();
  service.desktopUi = {
    screenshot: arbeitsplatz.screenshot,
    screenSize: arbeitsplatz.screenSize,
    browser,
    confirm: (o) => arbeitsplatz.confirm(win, o),
  };
  const toWindow = (ev) => { if (win && !win.isDestroyed()) win.webContents.send('event', ev); };
  // Solange das Modell am Laptop arbeitet, hält Strg+Alt+K es sofort an, auch wenn Kamin nicht vorne ist.
  const steering = new Set();
  service.on('event', (ev) => {
    if (ev.type !== 'computer') return;
    steering[ev.data.running ? 'add' : 'delete'](ev.data.chatId);
    if (steering.size && !globalShortcut.isRegistered('Control+Alt+K')) {
      globalShortcut.register('Control+Alt+K', () => { for (const id of steering) service.call('chats.stop', { id }).catch(() => {}); });
    }
    if (!steering.size && globalShortcut.isRegistered('Control+Alt+K')) globalShortcut.unregister('Control+Alt+K');
  });
  const working = new Set(); // Chats mit laufendem Ziel oder Download
  let awake = null;
  service.on('event', (ev) => {
    toWindow(ev);
    if (ev.type === 'goal') working[ev.data.goal?.status === 'laeuft' ? 'add' : 'delete'](ev.data.chatId);
    if (ev.type === 'downloads') working[ev.data.some((d) => ['laden', 'pruefen'].includes(d.status)) ? 'add' : 'delete']('download');
    // Der Laptop soll dabei nicht einschlafen. Der Bildschirm darf ausgehen.
    if (working.size && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
    if (!working.size && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
    if (ev.type === 'goal-end' && ['fertig', 'zeit', 'fehler'].includes(ev.data.status) && win && !win.isFocused() && Notification.isSupported()) {
      const n = new Notification({ title: { fertig: 'Ziel erreicht', zeit: 'Die Zeit ist um', fehler: 'Das Ziel wurde unterbrochen' }[ev.data.status], body: ev.data.title });
      n.on('click', () => { win.show(); win.focus(); toWindow({ type: 'open-chat', data: { chatId: ev.data.chatId } }); });
      n.show();
    }
  });
  ipcMain.handle('call', async (e, name, args) => {
    if (e.senderFrame !== win?.webContents.mainFrame || !e.senderFrame.url.startsWith('kamin://app/')) return { error: 'Nicht erlaubt.' };
    try {
      const value = shellCalls[name] ? await shellCalls[name](args || {}) : await service.call(name, args);
      return { value };
    } catch (err) {
      return { error: err.message || 'Das hat nicht geklappt.' };
    }
  });
  nativeTheme.on('updated', paintBar);
  createWindow();
});

let closing = false;
app.on('before-quit', (e) => {
  if (closing || !service) return;
  e.preventDefault();
  closing = true;
  Promise.race([service.shutdown(), new Promise((r) => setTimeout(r, 6000))]).finally(() => { service.runner.killNow(); app.quit(); });
});
app.on('window-all-closed', () => app.quit());
