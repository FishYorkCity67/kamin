'use strict';
// Spracherkennung auf dem eigenen Rechner mit whisper.cpp.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { DIR, newId } = require('./store');
const { fetchFile, getJson } = require('./fetchfile');
const { unzip, findExe } = require('./engine');

const MODEL = 'ggml-small-q5_1.bin';
const modelPath = path.join(DIR.sprache, MODEL);
const toolDir = path.join(DIR.sprache, 'programm');

const exe = () => (fs.existsSync(toolDir) ? findExe(toolDir, 'whisper-cli.exe') : null);
const ready = () => fs.existsSync(modelPath) && !!exe();

async function install(onProgress, signal) {
  const { data: rels } = await getJson('https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=8');
  const tool = rels.flatMap((r) => r.assets).find((a) => a.name === 'whisper-bin-x64.zip');
  if (!tool) throw new Error('Das Programm zur Spracherkennung ist bei GitHub gerade nicht zu finden.');
  const { data: files } = await getJson('https://huggingface.co/api/models/ggerganov/whisper.cpp/tree/main');
  const model = files.find((f) => f.path === MODEL);
  if (!model) throw new Error('Das Sprachmodell ist bei Hugging Face gerade nicht zu finden.');
  const total = tool.size + model.size;
  if (!exe()) {
    const zip = path.join(DIR.sprache, tool.name);
    await fetchFile({ url: tool.browser_download_url, dest: zip, size: tool.size, sha: tool.digest, signal, onProgress: (n) => onProgress?.({ done: n, total }) });
    await unzip(zip, toolDir);
    fs.rmSync(zip, { force: true });
  }
  await fetchFile({
    url: `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL}`, dest: modelPath, size: model.size, sha: model.lfs?.oid, signal,
    onProgress: (n) => onProgress?.({ done: tool.size + n, total }),
  });
  if (!ready()) throw new Error('Die Spracherkennung ließ sich nicht einrichten.');
}

/** wav: 16 kHz, mono, 16 Bit */
function transcribe(wav, threads) {
  if (!ready()) throw new Error('Die Spracherkennung ist noch nicht installiert.');
  const file = path.join(DIR.tmp, `${newId()}.wav`);
  fs.writeFileSync(file, Buffer.from(wav));
  const program = exe();
  return new Promise((resolve, reject) => {
    execFile(program, ['-m', modelPath, '-f', file, '-l', 'auto', '-nt', '-np', '-t', String(Math.max(2, Math.floor(threads / 2)))],
      { cwd: path.dirname(program), windowsHide: true, timeout: 180000, encoding: 'utf8', maxBuffer: 4e6 },
      (err, stdout) => {
        fs.rmSync(file, { force: true });
        if (err) reject(new Error('Die Aufnahme ließ sich nicht erkennen. Versuch es noch einmal.'));
        else resolve(stdout.replace(/\[(BLANK_AUDIO|Musik|Music)\]/gi, '').replace(/\s+/g, ' ').trim());
      });
  });
}

module.exports = { ready, install, transcribe };
