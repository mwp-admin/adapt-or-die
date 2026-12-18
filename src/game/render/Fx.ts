import * as THREE from 'three';
import { ActionController, type Character } from '../../core';
import type { Particles } from './Particles';
import { TelegraphMark, telegraphShape, type ShapeSpec } from './Telegraph';
import { DEFAULT_HIT_FEEL, squashAmount } from '../combat/hitWeight';
import type { AdaptTuning, AfterimageTuning, HitFeelTuning, KillPopTuning, ReadabilityTuning, TelegraphTuning, TellsTuning } from '../../core/content/schema';

/** `shape`, `radius`, `arc`, `width`, `length`, `inner`, `outer`: a telegraph's danger zone, the attack's real hit area (see ShapeSpec). */
export interface FxInfo extends ShapeSpec {
  duration?: number;
  color?: string;
  /** tell_glow: the body part that glows (see `tellNodes`); none = the whole body */
  part?: string;
  /** tell_glow, telegraph: a colour of the danger code in tuning/tells.json */
  tier?: string;
  /** tell_glow: the orb's size, x the tuned size */
  size?: number;
  /** telegraph: a fan of `count` copies of the shape, `spread` degrees apart and centred on the facing, as a `projectile` effect's shots fly (`yaw` turns one copy: set by the fan itself) */
  count?: number;
  spread?: number;
  yaw?: number;
  /** telegraph (circle): the radius now, read every frame (a charge that grows the hit area grows the ring); `radius` is its size at the start */
  radiusOf?: () => number;
  /** telegraph with `radiusOf`: the fill 0..1 (the charge) in place of the clock */
  progressOf?: () => number;
  /** telegraph with `radiusOf`: true once the strike lands, which ends the mark with its white flash */
  ended?: () => boolean;
}

/** A timed visual with its own cleanup. `t` runs 0..1 over `life`. */
interface Timed {
  /** the body whose entry point started it: the body is not reusable until this is done (`busy`) */
  owner: THREE.Object3D | null;
  age: number;
  life: number;
  tick(t: number, dt: number): void;
  end(): void;
}

interface Bound {
  view: THREE.Group;
  /** the body's own materials, tinted by flashes */
  mats: THREE.MeshStandardMaterial[];
  color: THREE.Color;
  /** the materials' own opacity at bind, which a flash raises and restores (overlapping flashes must not drift it) */
  opacity: number[];
  /** the materials' own base colour at bind, which a flash's body tint lerps from and restores */
  baseColor: THREE.Color[];
  /** each material's own `transparent` at bind, which dimming turns on and puts back */
  transparent: boolean[];
  /** flashes playing on the body: while one is, the body stays solid and dimming waits */
  flashing: number;
  /** the fraction of its own opacity the body is dimmed to (1 = not dimmed) */
  dim: number;
  /** the body's opacity is currently ours (dim applied), so it must be put back once */
  dimmed: boolean;
  /** charge build-up currently drawn (0..1), so it only resets once */
  charge: number;
  /** inner group the hit squash scales (feet pivot), so it never fights swell/pop on `view` */
  squash: THREE.Object3D | null;
  /** half the body's height at bind, where hit sparks start */
  mid: number;
  /** the way the last hit travelled, so a kill splatters away from the killer */
  lastDir: { x: number; z: number } | null;
}

/** What the hit look needs from a `damaged` event. */
export interface HitInfo {
  amount: number;
  dir: { x: number; z: number };
  /** the player got hit: red number, no sparks */
  onPlayer: boolean;
  /** damage over time / self damage: just the number, small */
  quiet: boolean;
  /** the resist multiplier the hit met: below 1 shows a grey "resist", above 1 reads as a big hit (default 1) */
  mul?: number;
  /** the hit's weight (src/game/combat/hitWeight.ts); scales the body squash. Absent = 1 */
  weight?: number;
}

/**
 * The nodes a `part` names on a body. `a,b` is both; `a|b` is the first that exists on this body (so one skill serves a
 * germ with a jaw and one without). A rig's `jaw` is `rig_jaw_0` + `rig_jaw_1`, `head` is its last spine bone; any
 * other word is a bone's own name (`LeftHand`).
 */
export function tellNodes(root: THREE.Object3D, part: string): THREE.Object3D[] {
  let head: THREE.Object3D | null = null;
  let headIndex = -1;
  const all: THREE.Object3D[] = [];
  root.traverse((o) => {
    all.push(o);
    const m = /^rig_spine_(\d+)$/.exec(o.name);
    if (m && Number(m[1]) > headIndex) {
      headIndex = Number(m[1]);
      head = o;
    }
  });
  const one = (word: string): THREE.Object3D[] => {
    const found = all.filter((o) => o.name === word || o.name === `rig_${word}` || o.name.startsWith(`rig_${word}_`));
    return found.length ? found : word === 'head' && head ? [head] : [];
  };
  for (const choice of part.split('|')) {
    const nodes = choice.split(',').flatMap((w) => one(w.trim()));
    if (nodes.length) return nodes;
  }
  return [];
}

let glowTexture: THREE.CanvasTexture | null = null;
/** A soft round glow, white at the core: the orb's sprite, tinted by its material colour. */
function glowTex(): THREE.CanvasTexture {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return (glowTexture = new THREE.CanvasTexture(c));
}

const DISC = new THREE.CircleGeometry(0.4, 16);
const STREAK = new THREE.PlaneGeometry(1, 1);
const GHOST = new THREE.SphereGeometry(1, 20, 14);
const CHUNK = new THREE.IcosahedronGeometry(1, 0);
const STAIN = new THREE.CircleGeometry(1, 20);
/** How long goo stains stay on the floor before fading (s). */
const STAIN_LIFE = 4;
/** Oldest stains go first past this many, so a big wave can't flood the floor. */
const MAX_STAINS = 160;
/** Hits at or above this read as big: gold number, bigger burst. */
const BIG_HIT = 25;
/** the player's hit flash when no data is given (data/tuning/readability.json `hitFlash` is the real one) */
const HIT_FLASH = { color: '#ff4a10', peak: 0.8, duration: 0.15, rimMul: 0.25, bodyTint: 0.85, core: undefined as string | undefined, coreTime: 0.35 };
/** a germ's hit flash when no data is given (`germHitFlash` in the same file is the real one) */
const GERM_HIT_FLASH = { whiteMix: 0.35, peak: 0.5, duration: 0.12 };

/**
 * The named `vfx` effects (flash_white, flash_red, swell, pop, streak, dust_puff, telegraph),
 * drawn on characters and the floor. Real-time, so it plays through hitstop.
 * Skills name the look and the duration; this only knows how each look is drawn.
 */
export class Fx {
  private bound = new Map<Character, Bound>();
  private owning: THREE.Object3D | null = null;
  private timed: Timed[] = [];
  /** characters with a telegraph still winding up (not cut) */
  private telegraphs = new Set<{ ch: Character; live: boolean }>();
  private stains: { m: THREE.Mesh; mat: THREE.Material; gone: boolean }[] = [];

  /** the shared kill light: one PointLight for the life of the scene, so the shader's light count never changes mid-fight */
  private glow: { light: THREE.PointLight; age: number; time: number; peak: number } | null = null;

  private killPop?: () => KillPopTuning;
  private telegraphLook?: () => TelegraphTuning;
  private tells?: () => TellsTuning;
  private afterimage?: () => AfterimageTuning;
  private hitFlash?: () => ReadabilityTuning['hitFlash'];
  private germHitFlash?: () => ReadabilityTuning['germHitFlash'];
  private hitFeel?: () => HitFeelTuning;
  /** the player's Settings switch for floating damage numbers (default on) */
  private showNumbers?: () => boolean;
  /** the sprite bursts (data/tuning/particles.json); without it the effects that are only sprites draw nothing */
  private particles?: Pick<Particles, 'emit'>;

  /**
   * `killPop`, `telegraph` and `afterimage` are the data for those vfx (without them the vfx draw nothing); `light` false skips
   * the kill point light (?lowfx).
   */
  constructor(
    private scene: THREE.Object3D,
    opts: { killPop?: () => KillPopTuning; telegraph?: () => TelegraphTuning; tells?: () => TellsTuning; afterimage?: () => AfterimageTuning; hitFlash?: () => ReadabilityTuning['hitFlash']; germHitFlash?: () => ReadabilityTuning['germHitFlash']; hitFeel?: () => HitFeelTuning; numbers?: () => boolean; light?: boolean; particles?: Pick<Particles, 'emit'> } = {},
  ) {
    this.killPop = opts.killPop;
    this.telegraphLook = opts.telegraph;
    this.tells = opts.tells;
    this.afterimage = opts.afterimage;
    this.hitFlash = opts.hitFlash;
    this.germHitFlash = opts.germHitFlash;
    this.hitFeel = opts.hitFeel;
    this.showNumbers = opts.numbers;
    this.particles = opts.particles;
    if (opts.killPop && opts.light) {
      const l = new THREE.PointLight('#ffffff', 0, opts.killPop().light.distance, 2);
      scene.add(l);
      this.glow = { light: l, age: 1, time: 1, peak: 0 };
    }
  }

  /** The kill point light (null with ?lowfx). A lit material's program is keyed by the scene's light count: a warm-up that draws without it compiles the wrong programs. */
  get killLight(): THREE.Light | null {
    return this.glow?.light ?? null;
  }

  /**
   * Compile the kill vfx shaders once up front (dummy meshes in the scene for one `compile`), so the first death of a run
   * doesn't stall the frame on a GPU shader build (a 300 ms hitch on Metal).
   */
  warm(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const mats = [
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true }),
      new THREE.MeshStandardMaterial({ roughness: 0.35, flatShading: true }),
    ];
    const meshes = mats.map((m) => {
      const mesh = new THREE.Mesh(DISC, m);
      mesh.position.y = -100;
      this.scene.add(mesh);
      return mesh;
    });
    renderer.compile(this.scene, camera);
    for (const m of meshes) this.scene.remove(m);
    for (const m of mats) m.dispose();
  }

  bind(ch: Character, view: THREE.Group): void {
    const mats: THREE.MeshStandardMaterial[] = [];
    view.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) mats.push(o.material);
    });
    // Binding is also how a revived body comes back: undo what `pop` and the flashes left on it.
    view.scale.setScalar(1);
    for (const m of mats) m.emissiveIntensity = 0;
    const body = mats[0];
    const squash = (view.userData.squash as THREE.Object3D | undefined) ?? null;
    squash?.scale.setScalar(1);
    const mid = new THREE.Box3().setFromObject(view).getSize(new THREE.Vector3()).y / 2 || 0.5;
    this.bound.set(ch, { view, mats, opacity: mats.map((m) => m.opacity), baseColor: mats.map((m) => m.color.clone()), transparent: mats.map((m) => m.transparent), flashing: 0, dim: 1, dimmed: false, color: view.userData.color ? new THREE.Color(view.userData.color as string) : body ? body.color.clone() : new THREE.Color('#ffffff'), charge: 0, squash, mid, lastDir: null });
  }

  /** Is `ch` in the middle of a telegraphed wind-up? Drives the off-screen alert. */
  isTelegraphing(ch: Character): boolean {
    for (const t of this.telegraphs) if (t.ch === ch && t.live) return true;
    return false;
  }

  unbind(ch: Character): void {
    this.bound.delete(ch);
  }

  play(name: string, ch: Character, info: FxInfo): void {
    const b = this.own(ch);
    if (!b) return;
    switch (name) {
      case 'flash_white':
        return this.flash(b, '#ffffff', info.duration ?? 0.12, false);
      case 'flash_red':
        return this.flash(b, '#ff2a2a', info.duration ?? 0.4, true);
      case 'swell':
        return this.swell(b, info.duration ?? 0.4);
      case 'pop':
        return this.pop(b, info.duration ?? 0.25, info.color);
      case 'streak':
        return this.streak(b, info.duration ?? 0.18, info.color);
      case 'afterimage':
        return this.ghosts(b, info.duration ?? 0.18, info.color);
      case 'dust_puff':
        return this.dust(b);
      case 'telegraph':
        return this.telegraph(b, ch, info);
      case 'tell_glow':
        return this.tellGlow(b, ch, info);
      case 'emerge':
        return this.emerge(b, info.duration);
      case 'gibs':
        return this.gibs(b, info.color);
      case 'kill_pop':
        return this.killFlash(b);
    }
  }

  /**
   * Every damage taken, whatever dealt it: white flash, a squash on the body, a spark burst
   * flying the way the hit travelled, and a floating number. Real time, so it plays through hitstop.
   */
  hit(ch: Character, info: HitInfo): void {
    const b = this.own(ch);
    if (!b) return;
    const big = info.amount >= BIG_HIT || (info.mul ?? 1) > 1;
    if (info.dir.x || info.dir.z) b.lastDir = { x: info.dir.x, z: info.dir.z };
    if (this.showNumbers?.() ?? true) this.number(b, info);
    if (info.quiet) return;
    // white on a pale membrane is invisible, so the player flashes warm and the translucent body goes opaque for the flash
    const hf = this.hitFlash?.() ?? HIT_FLASH;
    if (info.onPlayer) this.flash(b, hf.color, hf.duration, false, hf.peak, hf.rimMul, hf.bodyTint, hf.core, hf.coreTime);
    else {
      // a germ flashes its own colour with a white core, short: pure white hid which germ it was
      const gf = this.germHitFlash?.() ?? GERM_HIT_FLASH;
      this.flash(b, '#' + b.color.clone().lerp(new THREE.Color('#ffffff'), gf.whiteMix).getHexString(), gf.duration, false, gf.peak);
    }
    const hf2 = this.hitFeel?.() ?? DEFAULT_HIT_FEEL;
    this.squashBody(b, big ? Math.max(0.32, squashAmount(hf2, info.weight ?? 1)) : squashAmount(hf2, info.weight ?? 1), hf2.squash.time);
    if (info.onPlayer) this.particles?.emit('hurt', { x: b.view.position.x, y: b.view.position.y + b.mid, z: b.view.position.z }, { dir: info.dir });
    else this.impact(b, info.dir, big);
  }

  /**
   * Charge build-up on the body: a slight swell with `level` (0..1), called every frame. No glow on the body:
   * the charge ring, the weapon wash and the full pop carry it. Level 0 puts the body back once;
   * flashes and swell timers own the body otherwise.
   */
  setCharge(ch: Character, level: number): void {
    const b = this.own(ch);
    if (!b) return;
    if (level <= 0) {
      if (b.charge > 0) {
        b.view.scale.setScalar(1);
      }
      b.charge = 0;
      return;
    }
    b.charge = level;
    b.view.scale.setScalar(1 + 0.08 * level);
  }

  /** A quick pop-out ring of light on the floor under the body: charge reached full. */
  chargeFullPop(ch: Character): void {
    const b = this.own(ch);
    if (!b) return;
    const p = b.view.position;
    this.particles?.emit('charge_full', { x: p.x, y: p.y, z: p.z });
    this.flash(b, '#ffffff', 0.2, false);
  }

  /** The adapt moment: rings of `color` spreading over the floor from the body, and a flash on it. */
  adaptBurst(ch: Character, color: string, ring: AdaptTuning['ring']): void {
    const b = this.own(ch);
    if (!b) return;
    const p = b.view.position;
    this.particles?.emit('adapt', { x: p.x, y: p.y, z: p.z }, { color });
    // `ring` is how many shockwaves, how far apart in time and how wide (data/tuning/adapt.json)
    for (let i = 0; i < ring.count; i++) this.particles?.emit('shockwave', { x: p.x, y: p.y, z: p.z }, { color, scale: ring.to, delay: i * ring.stagger });
    if (ring.flash > 0) this.flash(b, color, ring.flash, false);
  }

  update(dt: number): void {
    this.owning = null;
    const g = this.glow;
    if (g && g.age < g.time) {
      g.age += dt;
      g.light.intensity = g.peak * Math.max(0, 1 - g.age / g.time);
    }
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const f = this.timed[i]!;
      f.age += dt;
      f.tick(Math.min(1, f.age / f.life), dt);
      if (f.age >= f.life) {
        f.end();
        this.timed.splice(i, 1);
      }
    }
    for (const b of this.bound.values()) this.applyDim(b);
  }

  /**
   * Dim the body to `k` of its own opacity (1 puts it back), e.g. for the i-frame blink: never hidden, and solid
   * while a flash plays, so the flash reads. Applied at the end of `update`, after the flashes have set the body.
   */
  dim(ch: Character, k: number): void {
    const b = this.own(ch);
    if (b) b.dim = Math.min(1, Math.max(0, k));
  }

  private applyDim(b: Bound): void {
    if (b.flashing > 0 || (b.dim >= 1 && !b.dimmed)) return;
    b.dimmed = b.dim < 1;
    b.mats.forEach((m, i) => {
      if (b.dim < 1) m.transparent = true;
      else m.transparent = b.transparent[i]!;
      m.opacity = b.opacity[i]! * b.dim;
    });
  }

  /** The bound body of `ch`; effects added until the next call belong to it. */
  private own(ch: Character): Bound | undefined {
    const b = this.bound.get(ch);
    this.owning = b?.view ?? null;
    return b;
  }

  /** Is an effect that writes to `view` (its scale, its materials) still running? A pooled body waits for this before it goes back. */
  busy(view: THREE.Object3D): boolean {
    return this.timed.some((t) => t.owner === view);
  }

  private add(life: number, tick: Timed['tick'], end: Timed['end']): Timed {
    const t: Timed = { owner: this.owning, age: 0, life: Math.max(0.01, life), tick, end };
    this.timed.push(t);
    return t;
  }

  /** Emissive tint on the body: fades out after a hit (`ramp` false), builds up for a telegraph (`ramp` true). `bodyTint` also lerps the base colour toward `color` (0 = off). `core` makes the glow start in that colour and settle into `color` over the first `coreTime` of the flash (white snap, then red). */
  private flash(b: Bound, color: string, duration: number, ramp: boolean, peak = 1, rimMul = 1, bodyTint = 0, core?: string, coreTime = 0.35): void {
    const c = new THREE.Color(color);
    const hot = core ? new THREE.Color(core) : null;
    const glow = new THREE.Color();
    const base = b.opacity;
    b.flashing++;
    const rims = rimMul < 1 ? b.mats.map((m) => m.userData.rimScale as { value: number } | undefined).filter((r): r is { value: number } => !!r) : [];
    for (const r of rims) r.value = rimMul;
    this.add(
      duration,
      (t) => {
        const k = ramp ? t : 1 - t;
        b.mats.forEach((m, i) => {
          m.emissive.copy(hot ? glow.copy(c).lerp(hot, Math.max(0, 1 - t / coreTime)) : c);
          m.emissiveIntensity = k * peak;
          if (bodyTint > 0) m.color.copy(b.baseColor[i]!).lerp(c, bodyTint * k);
          if (m.transparent) m.opacity = base[i]! + (1 - base[i]!) * Math.min(1, k * peak);
        });
      },
      () => {
        b.flashing--;
        for (const r of rims) r.value = b.flashing > 0 ? r.value : 1;
        b.mats.forEach((m, i) => {
          m.emissiveIntensity = 0;
          m.opacity = base[i]!;
          if (bodyTint > 0) m.color.copy(b.baseColor[i]!);
        });
      },
    );
  }

  private swell(b: Bound, duration: number): void {
    this.add(
      duration,
      (t) => b.view.scale.setScalar(1 + 0.45 * t * t),
      () => b.view.scale.setScalar(1),
    );
  }

  /** Body shrinks away while a burst of its own colour flies out. */
  private pop(b: Bound, duration: number, color?: string): void {
    const c = color ? new THREE.Color(color) : b.color;
    this.add(
      duration,
      (t) => b.view.scale.setScalar(Math.max(0.001, 1 - t * t)),
      () => b.view.scale.setScalar(0.001),
    );
    const p = b.view.position;
    this.particles?.emit('pop', { x: p.x, y: p.y, z: p.z }, { color: '#' + c.getHexString(), scale: Math.max(0.8, b.mid / 0.55) });
  }

  /** Flattens and widens the body, then springs back with a little overshoot. */
  private squashBody(b: Bound, amount: number, duration: number): void {
    const q = b.squash;
    if (!q) return;
    this.add(
      duration,
      (t) => {
        const k = amount * Math.cos(t * Math.PI * 1.5) * (1 - t);
        q.scale.set(1 + k, 1 - k, 1 + k);
      },
      () => q.scale.setScalar(1),
    );
  }

  /** Flash, burst, sparks and droplets thrown along the hit (recipe `hit` / `hit_big`). */
  private impact(b: Bound, dir: { x: number; z: number }, big: boolean): void {
    const p = b.view.position;
    this.particles?.emit(big ? 'hit_big' : 'hit', { x: p.x, y: p.y + b.mid, z: p.z }, { dir, color: '#' + b.color.getHexString(), scale: Math.max(0.7, b.mid / 0.55) });
  }

  /** A tip floated over a germ that follows it for `life` seconds (data/tuning/hints.json), popping in and fading out. */
  hint(ch: Character, text: string, color: string, life: number, size = 1, height = 3.2): void {
    const b = this.own(ch);
    if (!b) return;
    const font = '900 52px system-ui, sans-serif';
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d')!;
    g.font = font;
    // sized to the text so a long tip is never clipped
    const cw = Math.ceil(g.measureText(text).width) + 40;
    canvas.width = cw;
    canvas.height = 96;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 10;
    g.lineJoin = 'round';
    g.strokeStyle = '#1a1020';
    g.strokeText(text, cw / 2, 50);
    g.fillStyle = color;
    g.fillText(text, cw / 2, 50);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 11;
    this.scene.add(sprite);
    const w = (cw / 100) * size;
    this.add(
      life,
      (t) => {
        const pop = t < 0.1 ? 0.6 + (t / 0.1) * 0.5 : t < 0.2 ? 1.1 - ((t - 0.1) / 0.1) * 0.1 : 1;
        sprite.scale.set(w * pop, w * pop * (96 / cw), 1);
        sprite.position.set(b.view.position.x, b.view.position.y + height + 0.15 * Math.sin(t * life * 4), b.view.position.z);
        mat.opacity = t < 0.8 ? 1 : 1 - (t - 0.8) / 0.2;
      },
      () => {
        this.scene.remove(sprite);
        tex.dispose();
        mat.dispose();
      },
    );
  }

  /** The damage as a number that pops up over the body, rises and fades. */
  private number(b: Bound, info: HitInfo): void {
    const resisted = (info.mul ?? 1) < 1;
    const big = !resisted && (info.amount >= BIG_HIT || (info.mul ?? 1) > 1);
    const text = resisted ? 'resist' : String(Math.round(info.amount));
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const g = canvas.getContext('2d')!;
    g.font = resisted ? '900 40px system-ui, sans-serif' : '900 52px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 8;
    g.strokeStyle = '#1a1020';
    g.strokeText(text, 64, 34);
    g.fillStyle = resisted ? '#9aa0a6' : info.onPlayer ? '#ff4a4a' : big ? '#ffd34d' : '#ffffff';
    g.fillText(text, 64, 34);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 10;
    const scale = (info.quiet ? 0.6 : big ? 1.25 : resisted ? 0.8 : 0.95) * 1.4;
    const x = b.view.position.x + (Math.random() - 0.5) * 0.6;
    const z = b.view.position.z + (Math.random() - 0.5) * 0.3;
    const y0 = b.view.position.y + 2;
    sprite.position.set(x, y0, z);
    this.scene.add(sprite);
    this.add(
      0.7,
      (t) => {
        // pops big, settles, then drifts up and fades
        const pop = t < 0.15 ? 1.4 - (t / 0.15) * 0.4 : 1;
        sprite.scale.set(scale * pop, scale * pop * 0.5, 1);
        sprite.position.y = y0 + 1.1 * (1 - (1 - t) * (1 - t));
        mat.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      },
      () => {
        this.scene.remove(sprite);
        tex.dispose();
        mat.dispose();
      },
    );
  }

  /**
   * Fading ghost copies of the body left along a move of `duration` seconds (a dash): one every
   * `spacing` metres actually travelled, at most `max`. Spaced by distance (interpolated along the path),
   * so a long frame doesn't pile them up. Look in data/tuning/afterimage.json.
   */
  private ghosts(b: Bound, duration: number, color?: string): void {
    const t = this.afterimage?.();
    if (!t) return;
    const tint = new THREE.Color(color ?? t.color);
    const last = b.view.position.clone();
    const at = new THREE.Vector3();
    let dropped = 0;
    let carry = 0; // metres since the last ghost
    this.add(
      duration,
      () => {
        const dx = b.view.position.x - last.x;
        const dz = b.view.position.z - last.z;
        const len = Math.hypot(dx, dz);
        let d = t.spacing - carry; // distance along this step to the next ghost
        while (dropped < t.max && d <= len) {
          const f = len > 0 ? d / len : 0;
          at.set(last.x + dx * f, b.view.position.y, last.z + dz * f);
          this.dropGhost(b, at, tint, t);
          dropped++;
          d += t.spacing;
        }
        carry = len - (d - t.spacing);
        last.copy(b.view.position);
      },
      () => {},
    );
  }

  private dropGhost(b: Bound, at: THREE.Vector3, tint: THREE.Color, t: AfterimageTuning): void {
    const m = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: t.opacity, depthWrite: false, blending: THREE.AdditiveBlending });
    const ghost = new THREE.Mesh(GHOST, m);
    ghost.position.set(at.x, at.y + b.mid, at.z);
    const s0 = b.mid * t.scale;
    ghost.scale.setScalar(s0);
    this.scene.add(ghost);
    this.add(
      t.life,
      (k) => {
        m.opacity = t.opacity * (1 - k);
        ghost.scale.setScalar(s0 * (1 - t.shrink * k));
      },
      () => {
        this.scene.remove(ghost);
        m.dispose();
      },
    );
  }

  /**
   * A thin additive smear on the floor along the path actually travelled: pinned where the move
   * started, it stretches to the body for `duration`, then fades. Follows the real motion, not the facing.
   */
  private streak(b: Bound, duration: number, color?: string): void {
    const look = this.afterimage?.().streak;
    const peak = look?.opacity ?? 0.8;
    const mat = new THREE.MeshBasicMaterial({ color: color ?? look?.color ?? '#bfefff', transparent: true, opacity: peak, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const m = new THREE.Mesh(STREAK, mat);
    m.rotation.x = -Math.PI / 2; // flat: the plane's long axis (local Y) lies along the holder's Z
    const holder = new THREE.Group();
    holder.add(m);
    holder.visible = false; // until the body has moved
    this.scene.add(holder);
    const from = b.view.position.clone();
    const to = new THREE.Vector3();
    const width = 0.7;
    const fade = 0.2;
    let len = 0;
    let lastTrail = from.clone();
    this.particles?.emit('dash', { x: from.x, y: from.y, z: from.z });
    this.add(
      duration + fade,
      (t) => {
        const age = t * (duration + fade);
        if (age <= duration) {
          to.copy(b.view.position);
          const dx = to.x - from.x;
          const dz = to.z - from.z;
          len = Math.hypot(dx, dz);
          // wisps shed behind the body every ~0.35 m it travels, flying back the way it came
          const sx = to.x - lastTrail.x;
          const sz = to.z - lastTrail.z;
          if (Math.hypot(sx, sz) > 0.35) {
            this.particles?.emit('dash_trail', { x: to.x, y: to.y, z: to.z }, { dir: { x: -sx, z: -sz } });
            lastTrail = to.clone();
          }
          if (len > 0.05) {
            holder.visible = true;
            holder.position.set((from.x + to.x) / 2, from.y + 0.15, (from.z + to.z) / 2);
            holder.rotation.y = Math.atan2(dx, dz);
          }
        }
        const k = age <= duration ? 0 : (age - duration) / fade;
        m.scale.set(width * (1 - 0.7 * k), Math.max(0.01, len), 1);
        mat.opacity = peak * (1 - k);
      },
      () => {
        this.scene.remove(holder);
        mat.dispose();
      },
    );
  }

  /** A colour of the shared danger code (tuning/tells.json `colors`), or undefined without data or for an unknown tier. */
  private tierColor(tier: string | undefined): string | undefined {
    return tier ? this.tells?.().colors[tier] : undefined;
  }

  /**
   * The wind-up glow, one look for every germ and the boss: a soft orb on the attacking part (`part`, else the middle of the
   * body) that swells and pulses faster toward the strike, a faint wash of the same colour on the body, and a white pop the
   * moment the strike lands. Gone at once if the action is cut. Look in data/tuning/tells.json.
   */
  private tellGlow(b: Bound, ch: Character, info: FxInfo): void {
    const t = this.tells?.();
    if (!t) return;
    const duration = info.duration ?? 0.6;
    const colour = new THREE.Color(this.tierColor(info.tier ?? 'light') ?? '#ffb020');
    const nodes = info.part ? tellNodes(b.view, info.part) : [];
    const holders: THREE.Object3D[] = nodes.length ? nodes : [b.view];
    const ac = ch.find(ActionController);
    const action = ac?.current ?? null;
    const base = Math.max(0.3, b.mid * 2) * (info.size ?? 1);
    const orbs = holders.map((h) => {
      const mat = new THREE.SpriteMaterial({ map: glowTex(), color: colour, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 9;
      if (h === b.view) sprite.position.y = b.mid;
      h.add(sprite);
      return { h, sprite, mat };
    });
    const sizeNow = (k: number, h: THREE.Object3D, sprite: THREE.Sprite) => {
      const w = h.getWorldScale(new THREE.Vector3());
      sprite.scale.setScalar((base * k) / Math.max(1e-4, (w.x + w.y + w.z) / 3));
    };
    if (t.glow.body > 0) this.flash(b, '#' + colour.getHexString(), duration, true, t.glow.body);
    let phase = 0;
    let cut = false;
    const drop = () => {
      for (const o of orbs) {
        o.h.remove(o.sprite);
        o.mat.dispose();
      }
    };
    this.add(
      duration,
      (k, dt) => {
        if (cut) return;
        if (ac && ac.current !== action) {
          cut = true;
          return drop();
        }
        phase += 2 * Math.PI * (t.glow.hzStart + (t.glow.hzEnd - t.glow.hzStart) * k) * dt;
        const size = t.glow.from + (t.glow.to - t.glow.from) * k;
        for (const o of orbs) {
          sizeNow(size * (1 + 0.08 * Math.sin(phase)), o.h, o.sprite);
          o.mat.opacity = (0.3 + 0.7 * k) * (0.85 + 0.15 * Math.sin(phase));
        }
      },
      () => {
        if (cut) return;
        // the strike lands: the orb pops white and fades
        for (const o of orbs) {
          o.mat.color.set('#ffffff');
          o.mat.blending = THREE.AdditiveBlending;
          o.mat.needsUpdate = true;
        }
        this.add(
          t.glow.land.time,
          (k) => {
            for (const o of orbs) {
              sizeNow(t.glow.to * (1 + (t.glow.land.scale - 1) * k), o.h, o.sprite);
              o.mat.opacity = 1 - k;
            }
          },
          drop,
        );
      },
    );
  }

  /**
   * A germ coming up out of its spawn ring: it starts flat and wide on the floor and unfurls with a stretch past full
   * height that settles, a ring of light spreading from the spot. Visual only: the germ is live from the first frame.
   */
  private emerge(b: Bound, duration?: number): void {
    const t = this.tells?.();
    if (!t) return;
    const time = duration ?? t.spawn.time;
    const p = b.view.position;
    const colour = this.tierColor(t.spawn.ring.tier) ?? '#ffb020';
    this.particles?.emit('shockwave', { x: p.x, y: p.y, z: p.z }, { color: colour, scale: t.spawn.ring.scale * Math.max(0.8, b.mid / 0.55) });
    this.particles?.emit('dust', { x: p.x, y: p.y, z: p.z });
    const { y: y0, xz: xz0 } = t.spawn.from;
    this.add(
      time,
      (k) => {
        // ease out to the overshoot at 70%, settle to 1
        const rise = k < 0.7 ? 1 - Math.pow(1 - k / 0.7, 3) : 1;
        const y = y0 + (t.spawn.overshoot - y0) * rise - (t.spawn.overshoot - 1) * (k < 0.7 ? 0 : (k - 0.7) / 0.3);
        const xz = xz0 + (1 - xz0) * rise;
        b.view.scale.set(xz, y, xz);
      },
      () => b.view.scale.setScalar(1),
    );
  }

  /**
   * Danger zone on the floor for a wind-up, in the attack's own shape (arc, circle, ring or rect; see TelegraphMark and
   * data/tuning/telegraph.json). Follows the body's turn, flashes white when the strike lands, vanishes if the action is cut.
   */
  private telegraph(b: Bound, ch: Character, info: FxInfo): void {
    const count = Math.max(1, Math.round(info.count ?? 1));
    if (count > 1) {
      // one lane per shot, where each shot flies
      for (let i = 0; i < count; i++) this.telegraph(b, ch, { ...info, count: 1, yaw: (i - (count - 1) / 2) * (info.spread ?? 0) });
      return;
    }
    const duration = info.duration ?? 0.6;
    const yaw = THREE.MathUtils.degToRad(info.yaw ?? 0);
    const look = this.telegraphLook?.();
    const ac = ch.find(ActionController);
    const action = ac?.current ?? null;
    const mark = { ch, live: true };
    this.telegraphs.add(mark);
    if (!look) {
      this.add(duration, () => {
        if (ac && ac.current !== action) mark.live = false;
      }, () => this.telegraphs.delete(mark));
      return;
    }
    const tele = new TelegraphMark(telegraphShape(info), look, this.tierColor(info.tier) ?? info.color ?? '#ffb020');
    const holder = tele.holder;
    this.scene.add(holder);
    // a live mark stays on the floor where the body took off: the slam's hit area is on the ground
    const floor = b.view.position.y + 0.06;
    const follow = () => {
      holder.position.set(b.view.position.x, info.radiusOf ? floor : b.view.position.y + 0.06, b.view.position.z);
      holder.rotation.y = b.view.rotation.y + yaw;
      if (info.radiusOf) holder.scale.setScalar(Math.max(0.01, info.radiusOf() / (info.radius ?? 1)));
    };
    follow();
    const timed = this.add(
      duration,
      (t, dt) => {
        if (ac && ac.current !== action) {
          holder.visible = false;
          mark.live = false;
        }
        follow();
        tele.update(info.progressOf ? Math.min(1, info.progressOf()) : t, dt);
        if (info.ended?.()) timed.age = timed.life;
      },
      () => {
        this.telegraphs.delete(mark);
        if (!mark.live) return tele.dispose();
        // the wind-up ran out: the strike is landing, flash the whole zone
        tele.strike();
        this.add(
          look.land.time,
          (k) => {
            follow();
            tele.flash(k);
          },
          () => tele.dispose(),
        );
      },
    );
  }

  /**
   * A white ring spreading over the floor, a hot disc at the centre and a brief point light at the death
   * spot, all sized by the body (data/tuning/killpop.json). Sits on top of the gibs.
   */
  private killFlash(b: Bound): void {
    const t = this.killPop?.();
    if (!t) return;
    const p = b.view.position;
    const size = Math.max(0.4, b.mid);
    // the white ring spreading over the floor (sprite flash and burst come with the `kill` recipe)
    this.particles?.emit('shockwave', { x: p.x, y: p.y, z: p.z }, { scale: t.ring.radiusPerSize * size, color: t.ring.color });
    const g = this.glow;
    if (g) {
      g.light.color.set(t.light.color);
      g.light.distance = t.light.distance * Math.max(1, size);
      g.light.position.set(p.x, p.y + t.light.height, p.z);
      g.peak = t.light.intensity * Math.max(1, size);
      g.time = t.light.time;
      g.age = 0;
      g.light.intensity = g.peak;
    }
  }

  /**
   * The kill: chunks of the body (its own materials' colours) burst out along the killing blow,
   * bounce and roll, then shrink away; goo droplets in the body colour arc out and leave stains
   * where they land, around a big splat under the body. Stains fade after a few seconds.
   */
  private gibs(b: Bound, color?: string): void {
    const goo = color ? new THREE.Color(color) : b.color.clone();
    const r = Math.max(0.4, b.mid);
    const p = b.view.position;
    const floor = p.y;
    const dir = b.lastDir ?? { x: 0, z: 0 };
    const base = Math.atan2(dir.x, dir.z);
    const aimed = !!b.lastDir;
    // Where to throw: mostly along the hit (±70°) when there was one, all round otherwise.
    const throwAngle = () => (aimed && Math.random() < 0.75 ? base + (Math.random() - 0.5) * 2.4 : Math.random() * Math.PI * 2);

    // The floor splat is the `kill` recipe's (particles.json); no second stain here.
    // Chunks of the body: low-poly bits, the body colour plus any other part colours (the nucleus). A GLB body names its colour in `view.userData.color` (its materials are textured, so white).
    const colors = b.view.userData.color ? [b.color] : [b.color, ...b.mats.slice(1).map((m) => m.color)];
    const nChunks = 6 + Math.floor(r * 3);
    for (let i = 0; i < nChunks; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: i === 0 && colors.length > 1 ? colors[1]! : colors[0]!, roughness: 0.35, flatShading: true });
      const m = new THREE.Mesh(CHUNK, mat);
      const size = r * (0.18 + Math.random() * 0.22);
      m.scale.set(size * (0.8 + Math.random() * 0.5), size * (0.6 + Math.random() * 0.4), size * (0.8 + Math.random() * 0.5));
      const s0 = m.scale.clone();
      m.position.set(p.x, floor + r, p.z);
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.scene.add(m);
      const a = throwAngle();
      const speed = 4 + Math.random() * 6;
      let vx = Math.sin(a) * speed;
      let vz = Math.cos(a) * speed;
      let vy = 4 + Math.random() * 5;
      const spin = new THREE.Vector3((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
      const life = 1.6 + Math.random() * 0.8;
      this.add(
        life,
        (t, dt) => {
          vy -= 24 * dt;
          m.position.x += vx * dt;
          m.position.z += vz * dt;
          m.position.y += vy * dt;
          const rest = floor + size * 0.6;
          if (m.position.y < rest) {
            m.position.y = rest;
            if (vy < -2) {
              // bounce
              vy = -vy * 0.35;
            } else vy = 0;
            vx *= 0.6;
            vz *= 0.6;
            spin.multiplyScalar(0.6);
          }
          m.rotation.x += spin.x * dt;
          m.rotation.y += spin.y * dt;
          m.rotation.z += spin.z * dt;
          const k = t < 0.75 ? 1 : Math.max(0.001, 1 - (t - 0.75) / 0.25);
          m.scale.copy(s0).multiplyScalar(k);
        },
        () => {
          this.scene.remove(m);
          mat.dispose();
        },
      );
    }

    // Splat, goo drops, puffs and stars in the body colour (recipe `kill`), thrown along the killing blow.
    this.particles?.emit('kill', { x: p.x, y: floor, z: p.z }, { dir: aimed ? dir : undefined, color: '#' + goo.getHexString(), scale: Math.max(0.8, r / 0.55) });
  }

  /** A flat goo stain on the floor that splats in over `delay`, stays, then fades. */
  private stain(x: number, z: number, floor: number, radius: number, color: THREE.Color, delay: number): void {
    while (this.stains.length >= MAX_STAINS) {
      const old = this.stains.shift()!;
      old.gone = true;
      this.scene.remove(old.m);
      old.mat.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const m = new THREE.Mesh(STAIN, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.random() * Math.PI * 2;
    const squish = 0.7 + Math.random() * 0.5;
    m.position.set(x, floor + 0.02 + this.stains.length * 0.0002, z);
    m.scale.setScalar(0.001);
    m.renderOrder = 1;
    this.scene.add(m);
    const entry = { m, mat, gone: false };
    this.stains.push(entry);
    const life = delay + STAIN_LIFE;
    this.add(
      life,
      (t) => {
        if (entry.gone) return;
        const age = t * life;
        const grow = Math.min(1, Math.max(0, (age - delay) / 0.08));
        const pop = grow < 1 ? grow * 1.15 : 1;
        m.scale.set(radius * pop, radius * pop * squish, 1);
        mat.opacity = age < life - 1 ? 0.9 : 0.9 * (life - age);
      },
      () => {
        if (entry.gone) return;
        entry.gone = true;
        this.stains.splice(this.stains.indexOf(entry), 1);
        this.scene.remove(m);
        mat.dispose();
      },
    );
  }

  /** Dust puffing outward from the feet (recipe `dust`). */
  private dust(b: Bound): void {
    const p = b.view.position;
    this.particles?.emit('dust', { x: p.x, y: p.y, z: p.z });
  }

  /** The DNA pickup: orb flash, ring, stars and bubbles on the cell (recipe `pickup`). */
  pickup(at: { x: number; y: number; z: number }): void {
    this.particles?.emit('pickup', at);
  }
}
