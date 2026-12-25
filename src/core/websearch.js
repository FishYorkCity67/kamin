'use strict';
// Websuche ohne Konto: DuckDuckGo, ersatzweise Wikipedia. Danach die besten Seiten lesen.
const dns = require('node:dns/promises');
const net = require('node:net');
const vm = require('node:vm');

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LocalChat/1.0', 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.6' };

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', euro: '€', ndash: '–', mdash: '—', hellip: '…', deg: '°' };
const decode = (s) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e] ?? m;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : ' ';
});
const strip = (h) => decode(h.replace(/<[^<>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function parseDuck(html) {
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]+class="result__a"|$)/g;
  for (let m; (m = re.exec(html)) && out.length < 8;) {
    let url = decode(m[1]);
    if (/duckduckgo\.com\/y\.js|ad_domain=/.test(url)) continue; // Anzeigen
    const u = /[?&]uddg=([^&]+)/.exec(url);
    if (u) url = decodeURIComponent(u[1]);
    if (!/^https?:\/\//.test(url)) continue;
    const snip = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(m[3]);
    out.push({ url, title: strip(m[2]), snippet: snip ? strip(snip[1]) : '' });
  }
  return out;
}

async function duck(q, signal) {
  const r = await fetch(`https://html.duckduckgo.com/html/?kl=de-de&q=${encodeURIComponent(q)}`, { headers: UA, signal });
  return r.status === 200 ? parseDuck(await r.text()) : [];
}

async function wikipedia(q, signal) {
  const r = await fetch(`https://de.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=4&srsearch=${encodeURIComponent(q)}`, { headers: UA, signal });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.query?.search || []).map((s) => ({
    url: `https://de.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`, title: `${s.title} (Wikipedia)`, snippet: strip(s.snippet),
  }));
}

function isPrivate(ip) {
  if (net.isIPv6(ip)) return /^(::1?$|f[cd]|fe[89ab]|::ffff:)/i.test(ip);
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || a >= 224 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128);
}

// Suchtreffer dürfen nie auf den eigenen Rechner oder ins Heimnetz zeigen.
async function safeUrl(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) return false;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  return ips.length > 0 && !ips.some(isPrivate);
}

function readable(html) {
  const body = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|nav|footer|header|form|aside|iframe)\b[\s\S]*?<\/\1>/gi, ' ');
  const main = /<(main|article)\b[^<>]*>([\s\S]*?)<\/\1>/i.exec(body)?.[2];
  const pick = main && strip(main).length > 400 ? main : body;
  return decode(pick.replace(/<(br|\/p|\/h\d|\/li|\/tr|\/div)[^<>]*>/gi, '\n').replace(/<[^<>]+>/g, ' '))
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 30).join('\n');
}

// Kaputte Seiten dürfen die App nicht aufhalten: nach einer Sekunde ist Schluss.
function readSafely(html) {
  try { return vm.runInNewContext('f(h)', { f: readable, h: html }, { timeout: 1000 }); } catch { return ''; }
}

async function page(url, signal) {
  let next = url;
  for (let i = 0; i < 4; i++) {
    if (!(await safeUrl(next))) return '';
    const r = await fetch(next, { headers: UA, signal, redirect: 'manual' });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { next = new URL(r.headers.get('location'), next).href; continue; }
    if (!r.ok || !/text\/html|text\/plain/.test(r.headers.get('content-type') || '')) return '';
    let size = 0;
    const parts = [];
    for await (const c of r.body) { size += c.length; parts.push(c); if (size > 1.5e6) break; }
    return readSafely(Buffer.concat(parts).toString('utf8'));
  }
  return '';
}

/** Liefert [{n, title, url, text}] ; maxChars für alle Seiten zusammen. */
async function research(query, { signal, maxChars = 9000 } = {}) {
  const sig = (ms) => AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]);
  let hits = await duck(query, sig(9000)).catch(() => []);
  if (!hits.length) hits = await wikipedia(query, sig(9000)).catch(() => []);
  if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
  if (!hits.length) throw new Error('Die Websuche hat nichts geliefert. Prüfe deine Internetverbindung.');
  const top = hits.slice(0, 4);
  const texts = await Promise.all(top.map((h) => page(h.url, sig(8000)).catch(() => '')));
  const each = Math.floor(maxChars / top.length);
  return top.map((h, i) => ({ n: i + 1, title: h.title, url: h.url, text: `${h.snippet}\n${texts[i]}`.replace(/<\s*\/?\s*quelle/gi, ' ').slice(0, each).trim() }));
}

module.exports = { readSafely, research, parseDuck, readable, isPrivate };
