import * as THREE from 'three';
import type { SkillDef, WeaponFxTuning, WeaponSkillFx } from '../../core/content/schema';
import type { HeldWeapon } from './HeldWeapon';
import type { Particles } from './Particles';
import { arrowGeometry } from './ProjectileLook';
import { WeaponTrail } from './WeaponTrail';

/** What the player is doing this frame, for `WeaponFx.update`. */
export interface WeaponFrame {
  held: HeldWeapon | undefined;
  /** the facing on the ground (unit) */
  facing: { x: number; z: number };
  /** the body's spot on the ground: a trail with `reach` is sized from it */
  origin?: { x: number; z: number };
  /** the direction from the scene toward the camera: ribbons widen across it */
  toCamera: THREE.Vector3;
  skill: {
    /** the running action: a new cast of the same skill is a new token */
    token: object;
    id: string;
    def: SkillDef;
    state: string;
    /** how far through the state, 0..1 */
    progress: number;
    /** hold charge 0..1 (0 when the skill has none) */
    charge: number;
  } | null;
}

/** Is a trail recording in `state` at `progress`? Windows are [state, from, to] in shares of the state's duration. */
export function inWindow(windows: WeaponSkillFx['windows'], state: string, progress: number): boolean {
  return !!windows?.some(([s, from, to]) => s === state && progress >= from && progress <= to);
}

/** The hit radius of the first `swing` effect with a plain number in it (a trail with `reach` is as big as this), null if none. */
export function swingRadius(def: SkillDef): number | null {
  for (const st of def.states) for (const e of st.effects ?? []) if (e.type === 'swing' && typeof e.radius === 'number') return e.radius;
  return null;
}

/** the ribbon of a `reach` trail floats this high above the floor (m): the blade's height, kept where the camera can read it */
const REACH_LIFT: [number, number] = [0.3, 1.2];

/**
 * The point `dist` metres from `origin` on the ground, in the direction the blade points (origin -> tip), at the tip's height.
 * A blade is a fixed length, a swing's hit radius is not: this lays the ribbon's edges on the hit area, swept by the real clip's angle.
 * A tip right over the body (no direction) keeps the last one, `fallback`.
 */
export function pointAtReach(tip: THREE.Vector3, origin: { x: number; z: number }, dist: number, fallback: { x: number; z: number }, out: THREE.Vector3): THREE.Vector3 {
  let dx = tip.x - origin.x;
  let dz = tip.z - origin.z;
  let len = Math.hypot(dx, dz);
  if (len < 0.05) {
    dx = fallback.x;
    dz = fallback.z;
    len = Math.hypot(dx, dz) || 1;
  }
  return out.set(origin.x + (dx / len) * dist, THREE.MathUtils.clamp(tip.y, REACH_LIFT[0], REACH_LIFT[1]), origin.z + (dz / len) * dist);
}

/** a damped spring toward `target`, semi-implicit and sub-stepped so a slow frame cannot blow it up */
export class Spring {
  x = 0;
  v = 0;
  step(target: number, freq: number, damp: number, dt: number): number {
    const w = freq * Math.PI * 2;
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (w * w * (target - this.x) - 2 * damp * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  reset(): void {
    this.x = this.v = 0;
  }
}

/**
 * The feel of the weapon in the hand (data/tuning/weaponfx.json). Looks only: it reads what the skill is doing and never
 * changes it. A trail follows the real blade through the real clip; the weapon is thrown about by a spring (a spear draws
 * back and jabs, a bow recoils); a wind-up glows; the arrows a bow is about to loose are laid on the string; a state's
 * first frame can burst particles and play a sound; switching weapons spins the new one in.
 */
export class WeaponFx {
  private readonly trail: WeaponTrail;
  private readonly along = new Spring();
  private readonly push = new Spring();
  private readonly nock: THREE.Mesh[] = [];
  private readonly nockMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  private readonly nockGeo: THREE.BufferGeometry;
  private nockLength = 0;
  private last: { token: object; state: string } | null = null;
  private glowing = false;
  private hidden = false;
  /** seconds into the switch flourish, null when it is not playing */
  private flourishAt: number | null = null;
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly hotColor = new THREE.Color();

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly tuning: () => WeaponFxTuning,
    private readonly particles: Particles,
    private readonly sfx: (name: string) => void,
  ) {
    this.trail = new WeaponTrail(scene);
    this.nockGeo = arrowGeometry();
  }

  /** the weapon was just switched: the beat (spin in, pop, ring, sound) */
  flourish(held: HeldWeapon | undefined, at: { x: number; y: number; z: number }): void {
    const f = this.tuning().flourish;
    this.flourishAt = 0;
    this.trail.clear();
    this.along.reset();
    this.push.reset();
    if (f.ring) this.particles.emit(f.ring, at, { color: f.color });
    if (f.sfx) this.sfx(f.sfx);
    if (held) held.show(true);
  }

  /** a spawn of the trail's mesh (tests) */
  get trailMesh(): WeaponTrail {
    return this.trail;
  }

  /** arrows currently laid on the string (tests) */
  get nocked(): number {
    return this.nock.filter((m) => m.visible).length;
  }

  update(dt: number, f: WeaponFrame): void {
    const cfg = this.tuning();
    const held = f.held;
    const s = f.skill;
    const fx = s ? cfg.skills[s.id] : undefined;
    const state = s?.state ?? '';
    const progress = s?.progress ?? 0;
    const level = s ? Math.max(progress, s.charge) : 0;

    // first frame of a state: its burst and its sound
    if (s && (this.last?.token !== s.token || this.last.state !== s.state)) {
      this.last = { token: s.token, state: s.state };
      const hand = held?.point(fx?.emitAt ?? 0, this.tmpA) ?? undefined;
      const recipe = fx?.emit?.[s.state];
      if (recipe && hand) this.particles.emit(recipe, hand, { dir: f.facing });
      const name = fx?.sfx?.[s.state];
      if (name) this.sfx(name);
    } else if (!s) this.last = null;

    // the trail: live in its windows, fading by itself after
    const look = fx?.trail ? cfg.trails[fx.trail] : undefined;
    if (look && held) this.trail.setLook(look);
    let edge: { inner: THREE.Vector3; outer: THREE.Vector3 } | null = null;
    if (look && held && fx && inWindow(fx.windows, state, progress)) {
      let inner = held.point(look.mode === 'tip' ? 1 : look.inner);
      let outer = held.point(look.mode === 'tip' ? 1 : look.outer);
      const radius = fx.reach && look.mode === 'edge' && f.origin && s ? swingRadius(s.def) : null;
      const tip = radius ? held.point(1, this.tmpB) : null;
      if (radius && tip && inner && outer && f.origin) {
        pointAtReach(tip, f.origin, radius * fx.reach!.inner, f.facing, inner);
        pointAtReach(tip, f.origin, radius * fx.reach!.outer, f.facing, outer);
      }
      if (inner && outer) edge = { inner, outer };
    }
    this.trail.update(dt, edge, f.toCamera);

    // the weapon thrown about: spring toward the state's pose, plus the switch flourish on top
    const along = this.along.step(fx?.along?.[state] ?? 0, cfg.spring.freq, cfg.spring.damp, dt);
    const push = this.push.step(fx?.push?.[state] ?? 0, cfg.spring.freq, cfg.spring.damp, dt);
    let spin = 0;
    let pop = 0;
    if (this.flourishAt !== null) {
      this.flourishAt += dt;
      const t = Math.min(1, this.flourishAt / cfg.flourish.time);
      const ease = 1 - (1 - t) * (1 - t);
      spin = cfg.flourish.spin * ease;
      pop = cfg.flourish.pop * Math.sin(Math.PI * t);
      if (t >= 1) this.flourishAt = null;
    }
    if (held) {
      held.pose(along, { x: f.facing.x * push, z: f.facing.z * push }, spin, pop);
      // a thrown weapon is out of the hand until its state is over
      const hide = !!fx?.hide?.includes(state);
      if (hide !== this.hidden) held.show(!hide);
      this.hidden = hide;
      const g = fx?.glow?.[state];
      if (g) {
        held.glow(new THREE.Color(fx?.glowColor ?? '#ffffff'), THREE.MathUtils.lerp(g[0], g[1], Math.min(1, level)));
        this.glowing = true;
      } else if (this.glowing) {
        held.glow(new THREE.Color('#000000'), 0);
        this.glowing = false;
      }
    }

    // arrows on the string
    const nock = fx?.nock;
    if (nock && held && state === nock.state) this.layNock(nock, level, held, f.facing);
    else this.hideNock();
  }

  private layNock(nock: NonNullable<WeaponSkillFx['nock']>, level: number, held: HeldWeapon, facing: { x: number; z: number }): void {
    if (this.nockLength !== nock.length) {
      this.nockLength = nock.length;
      for (const m of this.nock) m.scale.set(1.6, 1.6, nock.length);
    }
    while (this.nock.length < nock.count) {
      const m = new THREE.Mesh(this.nockGeo, this.nockMat);
      m.frustumCulled = false;
      m.scale.set(1.6, 1.6, nock.length);
      m.renderOrder = 6;
      this.scene.add(m);
      this.nock.push(m);
    }
    const hand = held.point(0, this.tmpA);
    if (!hand) return this.hideNock();
    const base = Math.atan2(facing.x, facing.z);
    const spread = THREE.MathUtils.degToRad(nock.spread) * Math.min(1, level);
    // the string comes back as the draw builds; the head stays about the hand
    const back = nock.pull * Math.min(1, level);
    this.nockMat.color.set(nock.color).lerp(this.hotColor.set(nock.hot), Math.min(1, level) * Math.min(1, level));
    this.nockMat.opacity = 0.35 + 0.65 * Math.min(1, level);
    for (let i = 0; i < this.nock.length; i++) {
      const m = this.nock[i]!;
      if (i >= nock.count) {
        m.visible = false;
        continue;
      }
      const a = base + (i - (nock.count - 1) / 2) * spread;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      m.visible = true;
      m.rotation.y = a;
      m.position.set(hand.x + dx * (nock.length * 0.3 - back), hand.y, hand.z + dz * (nock.length * 0.3 - back));
    }
  }

  private hideNock(): void {
    for (const m of this.nock) m.visible = false;
  }

  dispose(): void {
    this.trail.dispose();
    for (const m of this.nock) m.removeFromParent();
    this.nockMat.dispose();
  }
}
