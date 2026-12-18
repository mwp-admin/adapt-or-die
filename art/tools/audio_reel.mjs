// Audio reel: some of the game's sounds one after the other, 0.3 s apart, in one mp3 (art/contact/<name>.mp3) with a list of
// what starts when (<name>.txt). The review gate for sound batches: listen to the whole batch in one go.
//   npm run art:reel -- --group sfx                   (every file in public/sfx; also: music, ambient)
//   npm run art:reel -- --sound swing,hit,kill        (sounds by their id in data/tuning/sfx.json: every file each plays)
//   npm run art:reel -- --match '^(bloater|chaser)'   (files in public/sfx whose name matches)
//   npm run art:reel -- --batch germs                 (the audio rows of art/manifest.json with that batch, when it has any)
//   npm run art:reel -- --files sfx/hit_1.mp3,music/music_run.mp3
// Options: --gap 0.3  --name <file name>  --out art/contact. Needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const AUDIO = /\.(mp3|ogg|wav)$/;
const list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const inDir = (dir) => readdirSync(resolve(root, 'public', dir)).filter((f) => AUDIO.test(f)).sort().map((f) => `${dir}/${f}`);
/** a loop ships as .mp3 and .ogg: the reel plays the mp3 */
const dedupe = (files) => files.filter((f) => !f.endsWith('.ogg') || !files.includes(f.replace(/\.ogg$/, '.mp3')));

let files = [];
let name = opt('name');
if (opt('group')) {
  const g = opt('group');
  if (!['sfx', 'music', 'ambient'].includes(g)) throw new Error('--group is sfx, music or ambient');
  files = dedupe(inDir(g));
  name ??= g;
} else if (opt('sound')) {
  const sfx = JSON.parse(readFileSync(resolve(root, 'data/tuning/sfx.json'), 'utf8'));
  const ids = list(opt('sound'));
  for (const id of ids) {
    const s = sfx.samples[id];
    if (!s) throw new Error(`no sound "${id}" in data/tuning/sfx.json samples`);
    files.push(...s.files.map((f) => `${sfx.sampleBase ?? 'sfx/'}${f}`.replace(/^(sfx\/)+/, 'sfx/')));
  }
  name ??= ids.join('_').slice(0, 60);
} else if (opt('match')) {
  const re = new RegExp(opt('match'));
  files = inDir('sfx').filter((f) => re.test(f.slice(4)));
  name ??= `match_${opt('match').replace(/[^\w]+/g, '-')}`;
} else if (opt('batch')) {
  const manifest = resolve(root, 'art/manifest.json');
  if (!existsSync(manifest)) throw new Error('no art/manifest.json yet: use --group, --sound, --match or --files');
  const m = JSON.parse(readFileSync(manifest, 'utf8'));
  for (const a of Array.isArray(m) ? m : m.assets ?? []) {
    const f = [a.file, a.path, a.output].find((x) => typeof x === 'string' && AUDIO.test(x));
    if (f && String(a.batch) === opt('batch')) files.push(f.replace(/^public\//, ''));
  }
  name ??= `reel_${opt('batch')}`;
} else if (opt('files')) {
  files = list(opt('files'));
  name ??= 'reel';
} else {
  throw new Error('say what to play: --group, --sound, --match, --batch or --files (see the top of this file)');
}
files = [...new Set(files)];
if (!files.length) throw new Error('no sounds selected');
for (const f of files) if (!existsSync(resolve(root, 'public', f))) throw new Error(`public/${f} does not exist`);

const gap = Number(opt('gap', 0.3));
const outDir = resolve(root, opt('out', 'art/contact'));
mkdirSync(outDir, { recursive: true });
const out = resolve(outDir, `${name}.mp3`);

const duration = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', resolve(root, 'public', f)]).toString());
let at = 0;
const index = files.map((f) => {
  const d = duration(f);
  const line = `${new Date(at * 1000).toISOString().slice(14, 22)}  ${f}  (${d.toFixed(2)} s)`;
  at += d + gap;
  return line;
});

// every file to one format, a gap of silence after each, joined in order
const inputs = files.flatMap((f) => ['-i', resolve(root, 'public', f)]);
const chain = files.map((_, i) => `[${i}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=pad_dur=${gap}[a${i}]`);
const filter = `${chain.join(';')};${files.map((_, i) => `[a${i}]`).join('')}concat=n=${files.length}:v=0:a=1[out]`;
execFileSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-map', '[out]', '-c:a', 'libmp3lame', '-q:a', '3', out], { maxBuffer: 1 << 26 });
writeFileSync(resolve(outDir, `${name}.txt`), `${index.join('\n')}\n`);
console.log(`${relative(root, out)}: ${files.length} sounds, ${at.toFixed(1)} s\n${index.join('\n')}`);
