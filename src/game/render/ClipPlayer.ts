// Plays the skeletal clips a GLB carries (AnimationMixer), chosen from data (data/tuning/clips.json): locomotion
// (idle / run / air) when no skill runs, else the clip named for the skill (swing_1, dash, hurt, die...).
// Crossfades between them; an attack's clip is fitted to the skill's time. A body whose GLB has no clips never gets
// one of these, and a state without a clip keeps the locomotion clip: the procedural pose (Animator) always runs on top.
import * as THREE from 'three';
import type { ClipEntryDef, ClipsTuning, SkillDef } from '../../core/content/schema';

/** What the body is doing this frame. */
export interface ClipFrame {
  /** speed over the body's move speed, 0 = still */
  speed: number;
  grounded: boolean;
  /** the skill playing now, if any */
  skill: { id: string; def: SkillDef; /** the running action: each cast is a new one, even of the same skill chained into itself */ token?: object } | null;
  /** the name of the state the skill is in (a charge's `draw`, a slam's `fall`), for entries keyed `skill:state` */
  state?: string | null;
}

/** The time a skill takes if its states have fixed durations (an expression duration makes it unknown), else null. */
export function skillTime(def: SkillDef): number | null {
  let t = 0;
  for (const s of def.states) {
    if (typeof s.duration !== 'number') return null;
    t += s.duration;
  }
  return t > 0 ? t : null;
}

/** When the skill's blow lands: the start of the first state that has a `swing`, `projectile`, `lob`, `rockfall`, `shockwave` or `ring` (a wave) effect. Null if it has none or an earlier state's duration is an expression. */
export function skillHitTime(def: SkillDef): number | null {
  let t = 0;
  for (const s of def.states) {
    if (s.effects?.some((e) => e.type === 'swing' || e.type === 'projectile' || e.type === 'lob' || e.type === 'rockfall' || e.type === 'shockwave' || e.type === 'ring')) return t;
    if (typeof s.duration !== 'number') return null;
    t += s.duration;
  }
  return null;
}

/** The skill from its state `from` on (a charged attack's release is a clip of its own, played after the hold). Whole skill when `from` is unset or unknown. */
function fromState(def: SkillDef, from: string | undefined): SkillDef {
  const i = from ? def.states.findIndex((s) => s.name === from) : -1;
  return i > 0 ? { ...def, states: def.states.slice(i) } : def;
}

/** What a played clip still has to do: change speed when its blow has landed, freeze where it is trimmed. */
interface Playing {
  key: string;
  action: THREE.AnimationAction;
  /** clip time of the blow, and the speed the rest of the clip plays at once it has passed (until then `action.timeScale` is the speed of the run-up) */
  hit?: { at: number; after: number };
  end?: number;
  /** the clip's length in its own seconds, for a cued clip that is over when it has played through */
  length: number;
}

const OVERLAY_WEIGHT = 200;

/**
 * Pins the root bone's floor position (x, z) to the clip's first frame, keeping its height: a clip that travels (the colossus's
 * ram carries the hips ~6 m forward per loop) would slide the body ahead of its actor and snap it back every cycle. The
 * root is a position track whose node's parent is not a bone. Done once per clip (the clip object is shared by every body made from the GLB).
 */
const pinned = new WeakSet<THREE.AnimationClip>();
export function pinRootMotion(clip: THREE.AnimationClip, root: THREE.Object3D): void {
  if (pinned.has(clip)) return;
  pinned.add(clip);
  for (const track of clip.tracks) {
    const [name, prop] = [track.name.slice(0, track.name.lastIndexOf('.')), track.name.slice(track.name.lastIndexOf('.') + 1)];
    if (prop !== 'position') continue;
    const node = root.getObjectByName(name);
    if (!node || (node.parent as THREE.Bone | null)?.isBone) continue;
    const v = track.values;
    const [x0, z0] = [v[0]!, v[2]!];
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0;
      v[i + 2] = z0;
    }
  }
}

export class ClipPlayer {
  readonly mixer: THREE.AnimationMixer;
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private current: Playing | null = null;
  /** a skill's key is held until the skill is seen to end, so a one-shot isn't restarted by the loop around it */
  private lastCast: object | string | null = null;
  /** a one-shot asked for from outside (a boss's entrance): it plays through ahead of locomotion, and a skill that starts cuts it off */
  private cued: string | null = null;
  /** an upper-body clip over the locomotion (the weapon switch): the legs keep running under it */
  private overlay: { action: THREE.AnimationAction; length: number } | null = null;

  constructor(
    root: THREE.Object3D,
    clips: readonly THREE.AnimationClip[],
    private readonly tuning: () => ClipsTuning,
    private readonly names: Record<string, string> = {},
    /** the GLB's `file`: tuning/clips.json `files` has this file's clip timings */
    private readonly file?: string,
  ) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) this.clips.set(c.name, c);
  }

  /** Plays this entry once, as if it were a skill with no data. A body without a clip for it ignores the cue. */
  cue(entry: string): void {
    if (this.tuning().states[entry]?.overlay) return this.playOverlay(entry);
    this.cued = this.has(entry) ? entry : null;
  }

  /** A clip of arm and spine tracks only, laid over whatever plays: it takes the bones it has and leaves the rest to the clip underneath. */
  private playOverlay(entry: string): void {
    if (!this.has(entry)) return;
    const cfg = this.tuning();
    const clip = this.clips.get(this.clipName(entry, cfg.states[entry]!))!;
    this.overlay?.action.fadeOut(0.05);
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.enabled = true;
    // weights add up per bone: far above the locomotion's 1, the overlay owns the bones it has
    action.weight = OVERLAY_WEIGHT;
    action.fadeIn(0.04).play();
    this.overlay = { action, length: clip.duration };
  }

  /** the entry key playing now (tests, debug) */
  get playing(): string | null {
    return this.current?.key ?? null;
  }

  /** the overlay clip running over the locomotion, its time in its own seconds (tests, debug) */
  get overlayTime(): number | null {
    return this.overlay?.action.time ?? null;
  }

  /** where the playing clip is, in its own seconds (tests, debug) */
  get clipTime(): number | null {
    return this.current?.action.time ?? null;
  }

  has(entry: string, e: ClipEntryDef = this.tuning().states[entry] ?? { loop: false, hold: false, fit: false, overlay: false, start: 0, speed: 1 }): boolean {
    return this.clips.has(this.clipName(entry, e));
  }

  private clipName(key: string, e: ClipEntryDef): string {
    const n = e.clip ?? key;
    return this.names[n] ?? n;
  }

  /** The entry key that is wanted, among those the GLB has a clip for. */
  private pick(f: ClipFrame): string | null {
    const cfg = this.tuning();
    const s = f.skill;
    if (s && f.state && cfg.states[`${s.id}:${f.state}`] && this.has(`${s.id}:${f.state}`)) return `${s.id}:${f.state}`;
    if (s && cfg.states[s.id] && this.has(s.id)) return s.id;
    if (this.cued && !s) return this.cued;
    if (!f.grounded && this.has('air')) return 'air';
    if (f.speed > cfg.runAbove && this.has('run')) return 'run';
    return this.has('idle') ? 'idle' : null;
  }

  update(dt: number, f: ClipFrame): void {
    const cfg = this.tuning();
    // a held clip (die) stays on its last frame after its skill ends, until reset()
    const held = this.current && cfg.states[this.current.key]?.hold && !f.skill;
    const key = held ? this.current!.key : this.pick(f);
    // one-shot clips are not restarted while their skill goes on; a new action (even of the same skill, chained through an interruptible state) restarts it
    const skillId = f.skill?.id ?? null;
    const cast = f.skill ? f.skill.token ?? f.skill.id : null;
    const recast = cast !== null && cast !== this.lastCast;
    this.lastCast = cast;
    if (skillId) {
      this.cued = null;
      this.stopOverlay();
    }
    if (key && (key !== this.current?.key || (recast && (key === skillId || key.startsWith(`${skillId}:`))))) this.play(key, f, cfg);
    if (this.current && this.current.key === 'run') {
      const [lo, hi] = cfg.runSpeed;
      this.current.action.timeScale = Math.min(hi, Math.max(lo, f.speed)) * (cfg.states.run?.speed ?? 1);
    }
    this.mixer.update(dt);
    this.advance(this.current);
    if (this.cued && this.current?.key === this.cued && this.current.action.time >= this.current.length - 1e-3) this.cued = null;
    if (this.overlay && this.overlay.action.time >= this.overlay.length - 1e-3) this.stopOverlay();
  }

  private stopOverlay(): void {
    if (!this.overlay) return;
    this.overlay.action.fadeOut(0.06);
    this.overlay = null;
  }

  /** The beats inside a clip: past its blow the rest plays at the post-hit speed; at its trim point it freezes (the next clip fades in over it). */
  private advance(c: Playing | null): void {
    if (!c) return;
    if (c.hit && c.action.time >= c.hit.at) {
      c.action.timeScale = c.hit.after;
      c.hit = undefined;
    }
    if (c.end !== undefined && c.action.time >= c.end) {
      c.action.timeScale = 0;
      c.action.time = c.end; // a slow frame must not carry it past the trim
      c.end = undefined;
    }
  }

  private play(key: string, f: ClipFrame, cfg: ClipsTuning): void {
    const e = { ...cfg.states[key]!, ...((this.file && cfg.files[this.file]?.[key]) || {}) };
    const hitAt = this.file ? cfg.files[this.file]?.[key]?.hit : undefined;
    const clip = this.clips.get(this.clipName(key, cfg.states[key]!))!;
    if (this.file && cfg.files[this.file]?.[key]?.inPlace) pinRootMotion(clip, this.mixer.getRoot() as THREE.Object3D);
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.enabled = true;
    action.setLoop(e.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    // a one-shot that ends before its state does stays on its last frame (else the body snaps back to its bind pose)
    action.clampWhenFinished = true;
    const end = e.end !== undefined && e.end < clip.duration ? e.end : undefined;
    const to = end ?? clip.duration;
    const playing: Playing = { key, action, end, length: clip.duration };
    let scale = e.speed;
    // a plain entry fits the skill (from its `from` state on); one keyed `skill:state` fits that state alone
    const [skillKey, stateKey] = key.split(':');
    const mine = e.fit && f.skill && f.skill.id === skillKey ? (stateKey ? { ...f.skill.def, states: f.skill.def.states.filter((s) => s.name === stateKey) } : fromState(f.skill.def, e.from)) : null;
    const total = mine ? skillTime(mine) : null;
    const strike = total && mine && !stateKey ? skillHitTime(mine) : null;
    if (total && strike && hitAt !== undefined && hitAt > e.start && hitAt < to && strike > 0 && strike < total) {
      // the blow connects when the skill's swing fires: the run-up is squeezed into the wind-up, the follow-through into the rest
      scale *= (hitAt - e.start) / strike;
      playing.hit = { at: hitAt, after: e.speed * (to - hitAt) / (total - strike) };
    } else if (total && to > e.start) scale *= (to - e.start) / total;
    action.timeScale = scale;
    action.time = Math.min(e.start, clip.duration);
    const fade = e.fade ?? cfg.fade;
    if (this.current) {
      this.current.action.fadeOut(fade);
      action.fadeIn(fade);
    }
    action.play();
    this.current = playing;
  }

  /** back to locomotion (a dead body came back) */
  reset(): void {
    this.current?.action.stop();
    this.current = null;
    this.lastCast = null;
    this.cued = null;
    this.stopOverlay();
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
