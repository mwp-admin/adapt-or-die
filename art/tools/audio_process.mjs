#!/usr/bin/env node
// Raw generated sound(s) -> game SFX: mono, silence trimmed (relative to peak), one RMS target, limited, faded, mp3 under the size budget.
// usage: node art/tools/audio_process.mjs <in.(mp3|wav|ogg)>... --out public/sfx [--loop] [--max-seconds 0.25] [--ogg]
//   --loop  keeps the whole clip (no trim, no fade) for looping beds like heartbeat
// Targets come from art/budgets.json "sfx". Exits 1 if a file cannot get under maxBytes even at 32 kbps.
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync, renameSync, mkdtempSync, rmSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadBudgets } from './budget.mjs';

const run = (...a) => spawnSync(a[0], a.slice(1), { encoding: 'utf8' });
const ff = (...a) => {
  const r = run('ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', ...a);
  if (r.status !== 0) throw new Error(`ffmpeg ${a.join(' ')}: ${r.stderr}`);
};
const stat = (path, flt) => run('ffmpeg', '-hide_banner', '-i', path, '-af', flt, '-f', 'null', '-').stderr;
const peak = (path) => +/max_volume: (-?[\d.]+) dB/.exec(stat(path, 'volumedetect'))?.[1];
function rms(path) {
  const t = stat(path, 'astats=metadata=0');
  const overall = t.slice(t.lastIndexOf('Overall'));
  const m = /RMS level dB: (-?[\d.]+)/.exec(overall);
  return m ? +m[1] : -30;
}
const dur = (path) => +run('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path).stdout;

export function processSfx(src, outDir, { loop = false, maxSeconds, ogg = false, budgets = loadBudgets() } = {}) {
  const b = budgets.sfx;
  const name = basename(src, extname(src));
  const work = mkdtempSync(join(tmpdir(), 'sfx-'));
  const t1 = join(work, 'a.wav'), t2 = join(work, 'b.wav'), t3 = join(work, 'c.wav');
  try {
    const p = peak(src);
    if (!Number.isFinite(p) || p < -80) throw new Error(`${src}: silent`);
    if (loop) {
      ff('-i', src, '-ac', '1', '-af', `volume=${-1 - p}dB`, t1);
    } else {
      const sr = `silenceremove=start_periods=1:start_threshold=${(p + b.trimDb).toFixed(1)}dB:start_silence=0.005`;
      ff('-i', src, '-ac', '1', '-af', `volume=${-1 - p}dB,${sr},areverse,${sr},areverse`, t1);
    }
    let d = dur(t1);
    const cap = maxSeconds ?? (loop ? Infinity : b.maxSeconds);
    if (d > cap) {
      ff('-i', t1, '-t', String(cap), t2);
      ff('-i', t2, '-c', 'copy', t1);
      d = dur(t1);
    }
    const gain = b.targetRmsDb - rms(t1);
    const fo = Math.min(0.05, d * 0.3);
    const fade = loop ? '' : `,afade=t=out:st=${(d - fo).toFixed(3)}:d=${fo.toFixed(3)}`;
    ff('-i', t1, '-af', `volume=${gain.toFixed(1)}dB,alimiter=limit=${b.peakLimit}:attack=1:release=20:level=0${fade}`, t3);
    mkdirSync(outDir, { recursive: true });
    const out = join(outDir, `${name}.mp3`);
    let bytes = Infinity, k = b.bitrateK;
    for (const rate of [k, 48, 40, 32]) {
      if (rate > k) continue;
      ff('-i', t3, '-c:a', 'libmp3lame', '-b:a', `${rate}k`, '-ac', '1', `${out}.tmp.mp3`);
      bytes = statSync(`${out}.tmp.mp3`).size;
      k = rate;
      if (bytes <= b.maxBytes) break;
    }
    if (bytes > b.maxBytes) {
      rmSync(`${out}.tmp.mp3`);
      throw new Error(`${name}: ${bytes} bytes at 32k is still over the ${b.maxBytes} budget (${d.toFixed(2)} s): shorten it`);
    }
    renameSync(`${out}.tmp.mp3`, out);
    if (ogg) ff('-i', t3, '-c:a', 'libopus', '-b:a', '48k', '-application', 'audio', join(outDir, `${name}.ogg`));
    return { name, seconds: dur(t3), gainDb: gain, bytes, kbps: k, out };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && process.argv[1].endsWith('audio_process.mjs')) {
  const args = process.argv.slice(2);
  const files = [];
  const o = {};
  let outDir;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out') outDir = args[++i];
    else if (args[i] === '--loop') o.loop = true;
    else if (args[i] === '--ogg') o.ogg = true;
    else if (args[i] === '--max-seconds') o.maxSeconds = +args[++i];
    else files.push(args[i]);
  }
  if (!files.length || !outDir) {
    console.error('usage: audio_process.mjs <in>... --out public/sfx [--loop] [--max-seconds s] [--ogg]');
    process.exit(2);
  }
  let failed = 0;
  for (const f of files) {
    try {
      const r = processSfx(f, outDir, o);
      console.log(`${r.name.padEnd(24)} ${r.seconds.toFixed(2)}s gain ${r.gainDb >= 0 ? '+' : ''}${r.gainDb.toFixed(1)}dB ${r.kbps}k ${r.bytes} bytes`);
    } catch (e) {
      failed++;
      console.error(`FAILED ${e.message}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
