'use strict';
// Liest den Kopf einer GGUF-Datei: Bauart, Größe, Experten und wie viel davon wohin gehört.
const fs = require('node:fs');

class Reader {
  constructor(readAt) { this.readAt = readAt; this.pos = 0; this.buf = Buffer.alloc(0); this.start = 0; }
  async need(n) {
    const off = this.pos - this.start;
    if (off >= 0 && off + n <= this.buf.length) return;
    this.start = this.pos;
    this.buf = await this.readAt(this.pos, Math.max(n, 4 * 1024 * 1024));
    if (this.buf.length < n) throw new Error('Datei endet zu früh.');
  }
  async take(n) { await this.need(n); const o = this.pos - this.start; this.pos += n; return this.buf.subarray(o, o + n); }
  async u32() { return (await this.take(4)).readUInt32LE(); }
  async u64() { return Number((await this.take(8)).readBigUInt64LE()); }
  async str() { const n = await this.u64(); if (n > 5e7) throw new Error('Kein gültiges GGUF.'); return (await this.take(n)).toString('utf8'); }
}

const FIXED = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
async function value(r, type) {
  if (type === 8) return r.str();
  if (type === 9) {
    const t = await r.u32();
    const n = await r.u64();
    if (FIXED[t]) { r.pos += FIXED[t] * n; return { length: n }; }
    for (let i = 0; i < n; i++) {
      if (t === 8) { const len = await r.u64(); r.pos += len; } else await value(r, t);
    }
    return { length: n };
  }
  const size = FIXED[type];
  if (!size) throw new Error('Unbekannter Datentyp im GGUF.');
  const b = await r.take(size);
  switch (type) {
    case 0: return b.readUInt8();
    case 1: return b.readInt8();
    case 2: return b.readUInt16LE();
    case 3: return b.readInt16LE();
    case 4: return b.readUInt32LE();
    case 5: return b.readInt32LE();
    case 6: return b.readFloatLE();
    case 7: return b.readUInt8() !== 0;
    case 10: return Number(b.readBigUInt64LE());
    case 11: return Number(b.readBigInt64LE());
    default: return b.readDoubleLE();
  }
}

async function parse(readAt, fileSize) {
  const r = new Reader(readAt);
  if ((await r.take(4)).toString('latin1') !== 'GGUF') throw new Error('Das ist keine GGUF-Datei.');
  await r.u32();
  const nTensors = await r.u64();
  const nKv = await r.u64();
  const meta = {};
  for (let i = 0; i < nKv; i++) {
    const key = await r.str();
    meta[key] = await value(r, await r.u32());
  }
  const tensors = [];
  for (let i = 0; i < nTensors; i++) {
    const name = await r.str();
    const dims = await r.u32();
    let elements = 1;
    for (let d = 0; d < dims; d++) elements *= await r.u64();
    await r.u32();
    tensors.push({ name, elements, offset: await r.u64() });
  }
  const order = [...tensors].sort((a, b) => a.offset - b.offset);
  const dataSize = fileSize - r.pos;
  order.forEach((t, i) => { t.bytes = (i + 1 < order.length ? order[i + 1].offset : dataSize) - t.offset; });
  const arch = meta['general.architecture'] || '';
  const sum = (list, k) => list.reduce((s, t) => s + t[k], 0);
  const exps = tensors.filter((t) => /_exps\b/.test(t.name));
  const experts = meta[`${arch}.expert_count`] || 0;
  const used = meta[`${arch}.expert_used_count`] || 0;
  const tables = tensors.filter((t) => t.name === 'per_layer_token_embd.weight');
  const total = sum(tensors, 'elements');
  const expTotal = sum(exps, 'elements');
  return {
    arch,
    name: meta['general.name'] || '',
    ctxMax: meta[`${arch}.context_length`] || 0,
    layers: meta[`${arch}.block_count`] || 0,
    experts,
    expertsUsed: used,
    expertBytes: sum(exps, 'bytes'),
    expertB: expTotal / 1e9,
    tableB: sum(tables, 'elements') / 1e9,
    tableBytes: sum(tables, 'bytes'),
    totalB: total / 1e9,
    activeB: (total - expTotal + (experts ? (expTotal * used) / experts : 0)) / 1e9,
    splits: meta['split.count'] || 1,
    thinking: /enable_thinking|<think>|reasoning/i.test(String(meta['tokenizer.chat_template'] || '')),
    effortLevels: /reasoning_effort/.test(String(meta['tokenizer.chat_template'] || '')),
    hasTemplate: !!meta['tokenizer.chat_template'],
  };
}

async function parseFile(file) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    return await parse(async (pos, n) => {
      const b = Buffer.alloc(Math.min(n, Math.max(0, size - pos)));
      const { bytesRead } = await fh.read(b, 0, b.length, pos);
      return b.subarray(0, bytesRead);
    }, size);
  } finally {
    await fh.close();
  }
}

module.exports = { parse, parseFile };
