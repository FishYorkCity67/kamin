'use strict';
// OpenAI-kompatible Schnittstelle für andere Programme auf diesem Laptop.
// Nur unter 127.0.0.1 erreichbar und nur mit Schlüssel.
const http = require('node:http');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { getSettings } = require('./store');

const same = (a, b) => {
  const h = (s) => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
};

class Api {
  constructor(service) { this.service = service; this.server = null; this.error = ''; }

  async apply() {
    await this.stop();
    const s = getSettings();
    if (!s.apiEnabled) return;
    const server = http.createServer((req, res) => this.handle(req, res).catch((e) => {
      if (!res.headersSent) this.json(res, 500, { error: { message: e.message } }); else res.destroy();
    }));
    await new Promise((resolve) => {
      server.once('error', (e) => { this.error = e.code === 'EADDRINUSE' ? `Port ${s.apiPort} ist schon belegt.` : e.message; resolve(); });
      server.listen(s.apiPort, '127.0.0.1', () => { this.server = server; this.error = ''; resolve(); });
    });
  }

  async stop() {
    const s = this.server;
    this.server = null;
    if (s) { s.closeAllConnections(); await new Promise((r) => s.close(r)); }
  }

  status() { const s = getSettings(); return { on: !!this.server, error: s.apiEnabled ? this.error : '', url: `http://127.0.0.1:${s.apiPort}/v1`, key: s.apiKey }; }

  json(res, code, body) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); }

  async handle(req, res) {
    const s = getSettings();
    const host = (req.headers.host || '').split(':')[0];
    // Webseiten im Browser dürfen nicht zugreifen, auch nicht über umgebogene Namen.
    if (!['127.0.0.1', 'localhost'].includes(host) || req.headers.origin) return this.json(res, 403, { error: { message: 'Nur Programme auf diesem Laptop dürfen zugreifen.' } });
    const key = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.headers['x-api-key'] || '';
    if (!same(key, s.apiKey)) return this.json(res, 401, { error: { message: 'Falscher oder fehlender Schlüssel.' } });
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/v1/models') {
      const list = await this.service.call('models.list');
      return this.json(res, 200, { object: 'list', data: list.map((m) => ({ id: m.name, object: 'model', owned_by: 'kamin' })) });
    }
    if (req.method !== 'POST' || !['/v1/chat/completions', '/v1/completions', '/v1/messages', '/v1/responses'].includes(url.pathname)) {
      return this.json(res, 404, { error: { message: 'Diese Adresse gibt es nicht.' } });
    }
    const parts = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 40e6) return this.json(res, 413, { error: { message: 'Anfrage zu groß.' } }); parts.push(c); }
    let body;
    try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return this.json(res, 400, { error: { message: 'Kein gültiges JSON.' } }); }
    const ctrl = new AbortController();
    res.on('close', () => ctrl.abort());
    await this.service.exclusive(ctrl.signal, async () => {
      await this.service.loadForApi(body.model, ctrl.signal);
      const up = await this.service.runner.request(url.pathname, { method: 'POST', body: JSON.stringify(body), signal: ctrl.signal });
      res.writeHead(up.status, { 'Content-Type': up.type });
      await pipeline(up.body, res).catch(() => {});
    });
  }
}

module.exports = { Api };
