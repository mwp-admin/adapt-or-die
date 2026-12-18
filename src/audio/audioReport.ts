// The audio report: one block of plain text a player copies (F9) right after the sound cut out and pastes into a chat.
// It says whether the context's clock stalled (the browser side) or kept running (then the output device went to sleep).
import type { AudioDiag, AudioEvent } from './SfxEngine';

/** What the backend knows about the context and the keep-alive it feeds the output. */
export interface BackendInfo {
  state: string;
  sampleRate: number;
  baseLatency: number;
  outputLatency: number;
  /** ctx.currentTime, seconds */
  currentTime: number;
  keepAlive: KeepAliveInfo;
}

export interface KeepAliveInfo {
  on: boolean;
  humHz: number;
  /** level of the hum and of the noise under it, dBFS */
  humDb: number;
  noiseDb: number;
}

/** The keep-alive the URL asks for: `?ka=<dBFS>` is the hum's level, `?ka=off` drops it, `?kafreq=<Hz>` is its pitch. */
export interface KeepAliveSetup {
  on: boolean;
  /** linear level of the hum (the noise under it is two thirds of that) */
  hum: number;
  hz: number;
}

export const KEEP_ALIVE_DEFAULT: KeepAliveSetup = { on: true, hum: 0.0003, hz: 30 };

export const dbOf = (linear: number): number => (linear > 0 ? 20 * Math.log10(linear) : -Infinity);
export const linearOf = (db: number): number => 10 ** (db / 20);

/** Reads the keep-alive experiment flags; anything unreadable keeps the default (a typo never silences the game). */
export function parseKeepAlive(search: string): KeepAliveSetup {
  const q = new URLSearchParams(search);
  const setup = { ...KEEP_ALIVE_DEFAULT };
  const ka = q.get('ka');
  if (ka !== null) {
    if (ka.toLowerCase() === 'off') setup.on = false;
    else if (ka.trim() !== '' && Number.isFinite(Number(ka))) setup.hum = linearOf(Math.min(0, Number(ka)));
  }
  const hz = Number(q.get('kafreq'));
  if (q.get('kafreq') !== null && q.get('kafreq')!.trim() !== '' && Number.isFinite(hz) && hz >= 5 && hz <= 2000) setup.hz = hz;
  return setup;
}

export interface ReportInput {
  diag: AudioDiag;
  /** the whole ring log, oldest first; `at` is the engine's wall clock (seconds) */
  events: readonly AudioEvent[];
  info: BackendInfo | null;
  /** the engine's wall clock now, seconds, the same scale as `events[].at` */
  wall: number;
  /** the loudest sample of the last blocks of output, 0..1, when the backend has a meter */
  peak: number | null;
  env: { userAgent: string; url: string; visibility: string; focused: boolean; now: Date };
}

const num = (v: number, digits = 1): string => (Number.isFinite(v) ? v.toFixed(digits) : String(v));
const clock = (d: Date): string => d.toISOString().slice(11, 23);

/** Ends with a verdict line so the reader doesn't have to work out which of the two kinds of cut it was. */
export function audioVerdict(diag: AudioDiag, info: BackendInfo | null): string {
  if (!info && diag.state === 'locked') return 'no audio context yet (no click or key since the page loaded)';
  if (diag.state !== 'running') return `context is ${diag.state}: the browser stopped it`;
  if (diag.stalled > 0.3) return `context says running but its clock has stood still ${num(diag.stalled)}s: the browser/OS output stalled`;
  if (diag.clock.drift < -0.5) return `audio clock is ${num(-diag.clock.drift)}s behind the wall clock: the output stalled for a while and caught up`;
  return 'context running and its clock keeps time: the game is still sending sound, so if you heard nothing the headphones/OS output went to sleep';
}

export function formatAudioReport(r: ReportInput): string {
  const { diag: d, info, env } = r;
  const ago = (at: number): number => Math.max(0, r.wall - at);
  const lines: string[] = [];
  lines.push(`AUDIO REPORT ${env.now.toISOString()}`);
  lines.push(`verdict: ${audioVerdict(d, info)}`);
  lines.push(`ctx.state: ${info?.state ?? d.state}  sampleRate: ${info ? info.sampleRate : '-'}  baseLatency: ${info ? num(info.baseLatency * 1000) : '-'} ms  outputLatency: ${info ? num(info.outputLatency * 1000) : '-'} ms`);
  lines.push(`clock: audio ${num(d.clock.audio)}s  wall ${num(d.clock.wall)}s  drift ${num(d.clock.drift, 2)}s  ctx.currentTime ${info ? num(info.currentTime, 2) : '-'}s  stalled now ${num(d.stalled)}s`);
  if (info) {
    const k = info.keepAlive;
    lines.push(`keep-alive: ${k.on ? `on, hum ${num(k.humHz, 0)} Hz at ${num(k.humDb)} dBFS, noise at ${num(k.noiseDb)} dBFS` : 'OFF (?ka=off)'}`);
  }
  lines.push(`output peak (last ~46 ms, without keep-alive): ${r.peak === null ? '-' : num(r.peak, 4)}`);
  lines.push(`counters: rebuilt ${d.rebuilds}  resumed ${d.resumes}  device events ${d.deviceEvents}  sounds cut ${d.refused.stolen} (heard ${d.refused.heard})  refused: muted ${d.refused.muted} locked ${d.refused.locked} cooldown ${d.refused.cooldown}`);
  lines.push(`voices: sfx ${d.voices.sfx} music ${d.voices.music} ambient ${d.voices.ambient}  limiter now -${num(d.limiter.now)} dB worst -${num(d.limiter.max)} dB  files ${d.samples.ready} ok ${d.samples.failed} failed`);
  lines.push(`last sfx: ${d.last ? `${d.last.name} ${num(d.last.ago)}s ago` : '-'}`);
  lines.push(`page: ${env.visibility}${env.focused ? ', focused' : ', not focused'}  url: ${env.url}`);
  const last = r.events.slice(-20);
  lines.push(`events (last ${last.length} of ${r.events.length}, newest last):`);
  if (last.length === 0) lines.push('  (none: nothing went silent)');
  for (const e of last) {
    const t = new Date(env.now.getTime() - ago(e.at) * 1000);
    lines.push(`  ${clock(t)} (${num(ago(e.at))}s ago) ${e.kind}${e.n > 1 ? ` x${e.n}` : ''}: ${e.why}`);
  }
  lines.push(`userAgent: ${env.userAgent}`);
  return lines.join('\n');
}
