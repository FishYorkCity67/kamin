'use strict';
// Liest aus, was der Rechner kann: RAM, Grafikkarte, Laufwerke.
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');

const GB = 1024 ** 3;

function run(cmd, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 4e6 }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

const PS = `
$ErrorActionPreference='SilentlyContinue'
$mem = @(Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity,ConfiguredClockSpeed)
$gpu = @(Get-CimInstance Win32_VideoController | Select-Object Name)
$disks = @(Get-Partition | Where-Object DriveLetter | ForEach-Object {
  $d = $_ | Get-Disk
  $p = Get-PhysicalDisk | Where-Object DeviceId -eq $d.Number
  [pscustomobject]@{ letter = [string]$_.DriveLetter; name = $d.FriendlyName; bus = [string]$d.BusType; media = [string]$p.MediaType }
})
@{ cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name; mem = $mem; gpu = $gpu; disks = $disks } | ConvertTo-Json -Depth 4 -Compress
`;

async function nvidia() {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe');
  if (!fs.existsSync(exe)) return null;
  const out = await run(exe, ['--query-gpu=name,memory.total,memory.free,driver_version', '--format=csv,noheader,nounits'], 8000);
  const line = out.trim().split('\n')[0];
  if (!line) return null;
  const [name, total, free, driver] = line.split(',').map((s) => s.trim());
  if (!Number(total)) return null;
  return { name, vramGB: Number(total) / 1024, vramFreeGB: Number(free) / 1024, driver: parseFloat(driver) };
}

let cached = null;
async function detect(force) {
  if (cached && !force) return cached;
  const [nv, psOut] = await Promise.all([
    nvidia(),
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], 25000),
  ]);
  let ps = {};
  try { ps = JSON.parse(psOut); } catch { /* ohne Zusatzangaben weiter */ }
  const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const mem = list(ps.mem);
  const mts = Math.min(...mem.map((m) => m.ConfiguredClockSpeed || 0).filter(Boolean), 9999);
  const speed = mts === 9999 ? 3200 : mts;
  const channels = mem.length === 1 ? 1 : 2;
  const disks = {};
  for (const d of list(ps.disks)) {
    disks[d.letter.toUpperCase()] = {
      name: d.name,
      external: /usb/i.test(d.bus),
      kind: /nvme/i.test(d.bus) ? 'nvme' : /ssd/i.test(d.media) ? 'ssd' : /hdd/i.test(d.media) ? 'hdd' : 'ssd',
    };
  }
  const otherGpu = list(ps.gpu).map((g) => g.Name).filter(Boolean);
  cached = {
    cpu: (ps.cpu || os.cpus()[0]?.model || 'Prozessor').replace(/\s+/g, ' ').trim(),
    threads: os.cpus().length,
    ramGB: os.totalmem() / GB,
    ramSpeed: speed,
    ramBandwidth: (speed * 8 * channels) / 1000, // GB/s theoretisch
    gpu: nv ? nv.name : otherGpu[0] || null,
    gpuDedicated: !!nv,
    vramGB: nv ? nv.vramGB : 0,
    driver: nv ? nv.driver : null,
    disks,
  };
  return cached;
}

async function live() {
  const nv = await nvidia();
  return {
    ramFreeGB: os.freemem() / GB,
    ramGB: os.totalmem() / GB,
    vramFreeGB: nv ? nv.vramFreeGB : 0,
    vramGB: nv ? nv.vramGB : 0,
  };
}

function diskOf(hw, dir) {
  const letter = path.parse(path.resolve(dir)).root[0]?.toUpperCase();
  return hw.disks[letter] || { kind: 'ssd', external: false, name: '' };
}

function freeSpace(dir) {
  try {
    const s = fs.statfsSync(dir);
    return s.bavail * s.bsize;
  } catch {
    return 0;
  }
}

module.exports = { detect, live, diskOf, freeSpace, GB };
