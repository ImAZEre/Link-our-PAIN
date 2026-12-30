#!/usr/bin/env node
'use strict';

// Rebuilds src/overlay/sounds/*.ogg from the CC0 clips listed in sounds.json.
// Requires ffmpeg. The generated files are committed, so players never need this.

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const RATE = 44100;
const outDir = path.join(__dirname, '..', 'src', 'overlay', 'sounds');
const manifest = require('./sounds.json');

function decode(file) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function rms(a) {
  let s = 0;
  for (const v of a) s += v * v;
  return Math.sqrt(s / Math.max(1, a.length));
}

function process_(input, { maxSeconds, kind }) {
  let peak = 0;
  for (const v of input) peak = Math.max(peak, Math.abs(v));
  const len = Math.min(input.length, Math.round(maxSeconds * RATE));
  let start = 0;
  if (kind === 'loop') {
    // Pick the loudest window so quiet lead-ins are skipped.
    let best = -1;
    for (let i = 0; i + len <= input.length; i += RATE / 2) {
      const r = rms(input.subarray(i, i + len));
      if (r > best * 1.15) { best = r; start = i; }
    }
  } else {
    while (start < input.length && Math.abs(input[start]) < peak * 0.08) start += 1;
    start = Math.max(0, start - Math.round(RATE * 0.005));
  }
  let a = Float32Array.from(input.subarray(start, start + len));
  if (kind === 'loop') {
    const x = Math.min(Math.round(RATE * 0.4), a.length >> 3);
    const body = a.length - x;
    for (let i = 0; i < x; i += 1) a[i] = a[i] * (i / x) + a[body + i] * (1 - i / x);
    a = a.slice(0, body);
  } else {
    const fade = Math.min(Math.round(RATE * 0.25), a.length >> 2);
    for (let i = 0; i < fade; i += 1) a[a.length - 1 - i] *= i / fade;
  }
  let p = 0;
  for (const v of a) p = Math.max(p, Math.abs(v));
  const target = kind === 'loop' ? 0.12 : 0.2;
  // Allow some overdrive on spiky clips and tame the peaks with a soft clipper.
  const gain = Math.min(target / (rms(a) || 1), 3.5 / (p || 1));
  for (let i = 0; i < a.length; i += 1) {
    const v = a[i] * gain;
    const m = Math.abs(v);
    a[i] = m <= 0.6 ? v : Math.sign(v) * (0.6 + 0.35 * Math.tanh((m - 0.6) / 0.35));
  }
  return a;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const cache = path.join(os.tmpdir(), 'pain-sounds');
  fs.mkdirSync(cache, { recursive: true });
  for (const clip of manifest) {
    const file = path.join(cache, path.basename(clip.url));
    if (!fs.existsSync(file)) {
      const res = await fetch(clip.url);
      if (!res.ok) throw new Error(`${clip.name}: HTTP ${res.status}`);
      fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    }
    const pcm = process_(decode(file), clip);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-c:a', 'libvorbis', '-q:a', '3', path.join(outDir, `${clip.name}.ogg`)], { input: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength) });
    console.log(`${clip.name}: ${(pcm.length / RATE).toFixed(2)}s rms=${rms(pcm).toFixed(3)}`);
  }
  const lines = manifest.map((c) => `| ${c.name}.ogg | ${c.title.replace(/\|/g, '/')} | ${c.author} | ${c.source} |`);
  fs.writeFileSync(path.join(outDir, 'CREDITS.md'), `# Crédits audio

Extraits Freesound sous licence CC0 1.0 (domaine public), découpés et normalisés.

| Fichier | Titre | Auteur | Source |
| --- | --- | --- | --- |
${lines.join('\n')}

Les fichiers \`voice-*.ogg\` et \`count-*.ogg\` ont été générés avec Piper TTS (voix \`fr_FR-siwis-medium\`, corpus SIWIS sous CC BY 4.0).
`);
}

main().catch((err) => { console.error(err); process.exit(1); });
