'use strict';
// Probelauf: öffnet ein Artefakt unsichtbar und ohne Internet, tippt in Felder, drückt Knöpfe und meldet, was nicht geht.
const { BrowserWindow, session } = require('electron');

// Läuft in der Seite, bevor deren eigener Code startet.
const WATCH = `<script>(()=>{const f=window.__kamin={fehler:[],wann:'Beim Öffnen',aenderung:0,meldung:[]};
const merk=(t)=>{t=String(t).replace(/^Uncaught /,'');if(t&&f.fehler.length<8&&!f.fehler.some(x=>x.t===t))f.fehler.push({t,wann:f.wann})};
addEventListener('error',e=>merk(e.message||'Fehler'));addEventListener('unhandledrejection',e=>merk(e.reason&&e.reason.message||e.reason));
window.alert=(t)=>{f.aenderung++;f.meldung.push(String(t))};window.confirm=()=>true;window.prompt=()=>'1';window.open=()=>null;
new MutationObserver(m=>{f.aenderung+=m.length}).observe(document,{subtree:true,childList:true,attributes:true,characterData:true});})()</script>`;

const EXERCISE = (rechner, still) => `(async()=>{
const f=window.__kamin,out=[],warte=(ms)=>new Promise(r=>setTimeout(r,ms));
const da=(e)=>{const r=e.getBoundingClientRect();return r.width>2&&r.height>2&&e.checkVisibility({visibilityProperty:true,contentVisibilityAuto:false})&&!e.closest('details:not([open]) > :not(summary)')};
const name=(e)=>(e.textContent.trim()||e.getAttribute('aria-label')||e.value||e.id||'ohne Namen').slice(0,30);
const werte=()=>[...document.querySelectorAll('input,textarea,select')].map(e=>e.type==='checkbox'?e.checked:e.value).join('|');
const tipp=(e,t)=>{e.focus();try{e.select&&e.select()}catch{}document.execCommand('insertText',false,t)};
const taste=(e,k)=>{for(const typ of ['keydown','keyup'])e.dispatchEvent(new KeyboardEvent(typ,{key:k,bubbles:true,cancelable:true}))};
await warte(250);
const felder=()=>[...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=button]):not([type=submit]):not([type=hidden]),textarea')].filter(da);
const knoepfe=()=>[...document.querySelectorAll('button,input[type=button],input[type=submit],[role=button],[onclick]')].filter(e=>da(e)&&!e.disabled);
const anzeige=felder().filter(e=>e.readOnly||e.disabled);
if(${!still}&&!felder().length&&!knoepfe().length&&!document.querySelector('canvas,select,input,a[href],details,[contenteditable]'))out.push('Die Seite hat weder Knöpfe noch Eingabefelder. Man kann nichts damit tun.');
for(const e of felder().slice(0,8)){if(e.readOnly||e.disabled)continue;const alt=e.value;f.wann='Beim Tippen in ein Feld';const t=/number|tel/.test(e.type)||/decimal|numeric/.test(e.inputMode)?'12':e.type==='date'?null:e.type==='time'?null:'7+8';if(!t)continue;tipp(e,t);await warte(15);if(e.value===alt&&alt!==t)out.push('In das Feld „'+(e.placeholder||e.getAttribute('aria-label')||e.id||'ohne Namen')+'“ lässt sich nichts eintippen.')}
const ziffern=knoepfe().filter(e=>/^\\d$/.test(e.textContent.trim())).length;
if(anzeige.length&&ziffern<10&&!felder().some(e=>!e.readOnly&&!e.disabled))out.push('Das einzige Eingabefeld ist gesperrt (readonly), und es gibt keine Zahlentasten. So kann man nichts eingeben. Entferne readonly.');
let tot=[],n=0;
for(const k of knoepfe().slice(0,40)){if(!k.isConnected||k.disabled)continue;const vor=f.aenderung,w=werte();f.wann='Beim Klick auf „'+name(k)+'“';k.click();await warte(25);n++;if(f.aenderung===vor&&werte()===w)tot.push(name(k))}
if(n&&tot.length>n/2)out.push('Diese Knöpfe tun nichts: '+tot.slice(0,6).join(', ')+'.');
${rechner ? `
f.wann='Beim Rechnen von 7 + 8';
const find=(...t)=>knoepfe().find(e=>t.includes(e.textContent.trim().toLowerCase())||t.includes((e.getAttribute('aria-label')||'').toLowerCase()));
const text=()=>document.body.innerText+' '+[...document.querySelectorAll('input,output,textarea')].map(e=>e.value).join(' ')+' '+f.meldung.join(' ');
const hat15=()=>/(^|[^\\d.,])15([^\\d.,]|[.,]0*([^\\d]|$)|$)/.test(text());
const leer=()=>{f.meldung.length=0;(find('c','ac','ce','clear','löschen','alles löschen')||{click(){}}).click()};
leer();await warte(30);let ok=false;
const [a,p,b,g]=[find('7'),find('+','plus'),find('8'),find('=','gleich','berechnen','ergebnis','rechnen')];
if(a&&p&&b&&g){for(const k of [a,p,b,g]){k.click();await warte(40)}ok=hat15()}
if(!ok){const e=felder().find(x=>!x.readOnly&&!x.disabled);if(e){leer();tipp(e,'7+8');await warte(30);if(g)g.click();else taste(e,'Enter');await warte(60);ok=hat15();if(!ok){const z=felder().filter(x=>!x.readOnly&&!x.disabled);if(z.length>1&&!a){tipp(z[0],'7');tipp(z[1],'8');const s=document.querySelector('select');if(s){const o=[...s.options].find(o=>/\\+|plus|add/i.test(o.textContent+o.value));if(o){s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}))}}if(g)g.click();else if(p)p.click();await warte(60);ok=hat15()}}}}
if(!ok)out.push('Der Rechner rechnet falsch: Bei 7 + 8 kommt nicht 15 heraus'+(f.meldung.length?' (Meldung: '+f.meldung.at(-1).slice(0,80)+')':'')+'.');
` : ''}
for(const x of f.fehler)out.unshift(x.wann+' kommt der Fehler: '+x.t+'.');
return [...new Set(out)].slice(0,6)})()`;

let part = null;
/** Liefert eine Liste verständlicher Fehler, leer heißt: alles hat funktioniert. */
async function probelauf(html, { rechner = false, still = false } = {}) {
  if (!part) {
    part = session.fromPartition('probelauf');
    part.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    part.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(kamin-probe|data|blob|devtools):/.test(d.url) }));
  }
  const page = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + WATCH) : WATCH + html;
  if (part.protocol.isProtocolHandled('kamin-probe')) part.protocol.unhandle('kamin-probe');
  part.protocol.handle('kamin-probe', () => new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'unsafe-inline' 'unsafe-eval' data: blob:; form-action 'none'" } }));
  const win = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { session: part, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.setAudioMuted(true);
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  const limit = (ms) => new Promise((_, no) => setTimeout(() => no(new Error('zeit')), ms));
  try {
    await Promise.race([win.loadURL('kamin-probe://seite/'), limit(6000)]);
    return await Promise.race([win.webContents.executeJavaScript(EXERCISE(rechner, still), true), limit(9000)]);
  } catch (e) {
    return [e.message === 'zeit' ? 'Die Seite hängt sich auf, vermutlich in einer Endlosschleife.' : `Die Seite startet nicht: ${e.message}`];
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

module.exports = { probelauf };
