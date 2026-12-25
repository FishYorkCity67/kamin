'use strict';
// Die Ampel: schätzt, wo ein Modell liegen würde (Grafikspeicher, RAM, SSD)
// und wie schnell es dann schreibt. Ein gemessener Wert schlägt jede Schätzung.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Was Windows und ein paar offene Programme erfahrungsgemäß brauchen.
const RAM_RESERVE = 6;
const VRAM_RESERVE = 0.8;
const COMPUTE_BUFFER = 0.6;

/**
 * spec: { weightsGB, tableGB, totalB, activeB }
 *   weightsGB  Gewichte, die zum Rechnen gebraucht werden
 *   tableGB    Nachschlagetabelle, bleibt immer auf der SSD
 *   totalB     Parameter in Milliarden, activeB davon pro Wort aktiv
 * hw: Ergebnis von hardware.detect(), disk: hardware.diskOf()
 */
function rate(spec, hw, disk, { ctx = 8192, measured = null, supported = true } = {}) {
  const W = spec.weightsGB;
  const total = spec.totalB || W * 1.8;
  const active = spec.activeB || total;
  const moe = active < total * 0.6;
  const share = moe ? active / total : 1;

  const kv = (ctx / 8192) * clamp((moe ? active * 3 : total) * 0.03, 0.12, 1.0);
  const overhead = COMPUTE_BUFFER + kv;
  const gpuBudget = hw.vramGB > 2 ? Math.max(0, hw.vramGB - VRAM_RESERVE - overhead) : 0;
  const ramBudget = Math.max(1, hw.ramGB - RAM_RESERVE - (gpuBudget ? 0 : overhead));

  const gpu = Math.min(W, gpuBudget);
  const ram = Math.min(W - gpu, ramBudget);
  const ssd = Math.max(0, W - gpu - ram);

  const bwGpu = 130;
  const bwRam = Math.max(12, hw.ramBandwidth * 0.5);
  const bwSsd = disk.kind === 'hdd' ? 0.08 : disk.external ? 0.6 : disk.kind === 'nvme' ? 2.2 : 0.45;

  let seconds;
  if (moe) {
    // Ständig benutzte Teile liegen auf der Grafikkarte, die Experten im RAM.
    // Nur wenige Experten werden oft gebraucht, darum trifft die SSD seltener.
    const read = W * share * 1.15;
    const onGpu = gpuBudget > 2 ? Math.max(gpu / W, 0.4) : gpu / W;
    const rest = ram + ssd > 0 ? 1 - onGpu : 0;
    const cold = ram + ssd > 0 ? (ssd / (ram + ssd)) * 0.35 : 0;
    seconds = (read * onGpu) / bwGpu + (read * rest * (1 - cold)) / bwRam + (read * rest * cold) / (bwSsd * 0.5)
      + (rest > 0.05 ? 0.014 : 0.004);
  } else {
    seconds = gpu / bwGpu + ram / bwRam + ssd / bwSsd + 0.001;
  }
  const estimate = 1 / seconds;
  const tps = measured ? measured.tps : estimate;
  const tight = ssd > 0 || ram > ramBudget * 0.8;

  let level;
  let reason;
  if (!supported) {
    level = 'rot';
    reason = 'Der installierte Motor kennt diese Bauart noch nicht. Aktualisiere den Motor in den Einstellungen.';
  } else if (tps < 3 || (!measured && ssd > (gpu + ram) * 0.6)) {
    level = 'rot';
    reason = ssd > 1
      ? `Zu groß: Etwa ${fmt(ssd)} GB passen weder in Grafikspeicher noch RAM und müssten für jedes Wort von der SSD kommen.`
      : 'Dein Laptop schafft damit nur wenige Wörter pro Minute.';
  } else if (measured && tps >= 10) {
    level = 'gruen';
    reason = 'Läuft flüssig.';
  } else if (tps < 10) {
    level = 'gelb';
    reason = ssd > 0
      ? `Läuft, aber gemächlich: Etwa ${fmt(ssd)} GB werden bei Bedarf von der SSD nachgeladen.`
      : 'Läuft, schreibt aber langsamer, als du liest.';
  } else if (tight) {
    level = 'gelb';
    reason = ssd > 0
      ? `Läuft im Sparmodus: Etwa ${fmt(ssd)} GB kommen bei Bedarf von der SSD.`
      : 'Läuft, braucht aber fast den ganzen Speicher. Schließe vorher Browser und Spiele.';
  } else {
    level = 'gruen';
    reason = ram < 0.3 && gpu > 0 ? 'Passt ganz auf deine Grafikkarte und läuft flüssig.' : 'Passt gut in deinen Speicher und läuft flüssig.';
  }

  return {
    level,
    reason,
    moe,
    tps: Math.round(tps * 10) / 10,
    measured: !!measured,
    place: { gpu, ram, ssd: ssd + (spec.tableGB || 0), streamed: ssd, table: spec.tableGB || 0 },
    needRamGB: ram,
  };
}

const fmt = (n) => n.toFixed(1).replace('.', ',');

// Aus Namen wie "Qwen4-35B-A3B" die Größen lesen.
function sizesFromName(name) {
  const m = /(\d+(?:\.\d+)?)B-A(\d+(?:\.\d+)?)B/i.exec(name);
  if (m) return { totalB: Number(m[1]), activeB: Number(m[2]) };
  if (/gpt-oss-20b/i.test(name)) return { totalB: 20.9, activeB: 3.6 };
  if (/gpt-oss-120b/i.test(name)) return { totalB: 117, activeB: 5.1 };
  const s = /(?:^|[-_ ])E?(\d+(?:\.\d+)?)B(?![a-z])/i.exec(name);
  return s ? { totalB: Number(s[1]), activeB: Number(s[1]) } : { totalB: 0, activeB: 0 };
}

const ORDER = { gruen: 0, gelb: 1, rot: 2 };

// Beste Fassung: die größte grüne, sonst die größte gelbe ohne SSD-Nachladen, sonst die kleinste.
function pickVariant(rated) {
  const bySize = [...rated].sort((a, b) => b.weightsGB - a.weightsGB);
  const usable = bySize.filter((v) => (v.bits || 4) >= 2);
  const pool = usable.length ? usable : bySize;
  return pool.find((v) => v.ampel.level === 'gruen' && (v.bits || 4) <= 6.6)
    || pool.find((v) => v.ampel.level === 'gelb' && v.ampel.place.streamed === 0 && v.ampel.tps >= 6)
    || pool[pool.length - 1];
}

module.exports = { rate, sizesFromName, pickVariant, ORDER };
