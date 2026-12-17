import * as THREE from 'three';
import { ActionController, type Character } from '../../core';

export interface FxInfo {
  duration?: number;
  color?: string;
  /** telegraph: the danger zone's size, matching the attack's real hit area */
  radius?: number;
  arc?: number;
}

/** A timed visual with its own cleanup. `t` runs 0..1 over `life`. */
interface Timed {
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
  /** charge build-up currently drawn (0..1), so it only resets once */
  charge: number;
  /** inner group the hit squash scales (feet pivot), so it never fights swell/pop on `view` */
  squash: THREE.Object3D | null;
  /** half the body's height at bind, where hit sparks start */
  mid: number;
}

/** What the hit look needs from a `damaged` event. */
export interface HitInfo {
  amount: number;
  dir: { x: number; z: number };
  /** the player got hit: red number, no sparks */
  onPlayer: boolean;
  /** damage over time / self damage: just the number, small */
  quiet: boolean;
}

const BURST = new THREE.SphereGeometry(0.12, 8, 6);
const DISC = new THREE.CircleGeometry(0.4, 16);
const STREAK = new THREE.PlaneGeometry(1, 1);
const SPARK = new THREE.BoxGeometry(0.07, 0.07, 0.5);
const STAR = new THREE.SphereGeometry(0.5, 12, 8);
/** Hits at or above this read as big: gold number, bigger burst. */
const BIG_HIT = 25;

/**
 * The named `vfx` effects (flash_white, flash_red, swell, pop, streak, dust_puff, telegraph),
 * drawn on characters and the floor. Real-time, so it plays through hitstop.
 * Skills name the look and the duration; this only knows how each look is drawn.
 */
export class Fx {
  private bound = new Map<Character, Bound>();
  private timed: Timed[] = [];

  constructor(private scene: THREE.Scene) {}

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
    this.bound.set(ch, { view, mats, color: body ? body.color.clone() : new THREE.Color('#ffffff'), charge: 0, squash, mid });
  }

  unbind(ch: Character): void {
    this.bound.delete(ch);
  }

  play(name: string, ch: Character, info: FxInfo): void {
    const b = this.bound.get(ch);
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
      case 'dust_puff':
        return this.dust(b, info.duration ?? 0.35);
      case 'telegraph':
        return this.telegraph(b, ch, info);
    }
  }

  /**
   * Every damage taken, whatever dealt it: white flash, a squash on the body, a spark burst
   * flying the way the hit travelled, and a floating number. Real time, so it plays through hitstop.
   */
  hit(ch: Character, info: HitInfo): void {
    const b = this.bound.get(ch);
    if (!b) return;
    const big = info.amount >= BIG_HIT;
    this.number(b, info);
    if (info.quiet) return;
    this.flash(b, '#ffffff', 0.18, false);
    this.squashBody(b, big ? 0.32 : 0.22, 0.16);
    if (!info.onPlayer) this.impact(b, info.dir, big);
  }

  /**
   * Charge build-up on the body: swells and glows with `level` (0..1), called every frame.
   * Level 0 puts the body back once; flashes and swell timers own the body otherwise.
   */
  setCharge(ch: Character, level: number): void {
    const b = this.bound.get(ch);
    if (!b) return;
    if (level <= 0) {
      if (b.charge > 0) {
        b.view.scale.setScalar(1);
        for (const m of b.mats) m.emissiveIntensity = 0;
      }
      b.charge = 0;
      return;
    }
    b.charge = level;
    b.view.scale.setScalar(1 + 0.3 * level);
    const c = new THREE.Color('#9ff');
    for (const m of b.mats) {
      m.emissive.copy(c);
      m.emissiveIntensity = 0.15 + 0.6 * level;
    }
  }

  /** A quick pop-out ring of light on the floor under the body: charge reached full. */
  chargeFullPop(ch: Character): void {
    const b = this.bound.get(ch);
    if (!b) return;
    const mat = new THREE.MeshBasicMaterial({ color: '#bff', transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const m = new THREE.Mesh(DISC, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.copy(b.view.position);
    m.position.y += 0.1;
    this.scene.add(m);
    this.add(
      0.3,
      (t) => {
        m.scale.setScalar(1.5 + 3 * t);
        mat.opacity = 0.9 * (1 - t);
        m.position.x = b.view.position.x;
        m.position.z = b.view.position.z;
      },
      () => {
        this.scene.remove(m);
        mat.dispose();
      },
    );
    this.flash(b, '#ffffff', 0.2, false);
  }

  update(dt: number): void {
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const f = this.timed[i]!;
      f.age += dt;
      f.tick(Math.min(1, f.age / f.life), dt);
      if (f.age >= f.life) {
        f.end();
        this.timed.splice(i, 1);
      }
    }
  }

  private add(life: number, tick: Timed['tick'], end: Timed['end']): void {
    this.timed.push({ age: 0, life: Math.max(0.01, life), tick, end });
  }

  /** Emissive tint on the body: fades out after a hit (`ramp` false), builds up for a telegraph (`ramp` true). */
  private flash(b: Bound, color: string, duration: number, ramp: boolean): void {
    const c = new THREE.Color(color);
    this.add(
      duration,
      (t) => {
        const k = ramp ? t : 1 - t;
        for (const m of b.mats) {
          m.emissive.copy(c);
          m.emissiveIntensity = k;
        }
      },
      () => {
        for (const m of b.mats) m.emissiveIntensity = 0;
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
    const n = 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 3 + Math.random() * 3;
      const mat = new THREE.MeshBasicMaterial({ color: c, transparent: true });
      const m = new THREE.Mesh(BURST, mat);
      m.position.copy(b.view.position);
      m.position.y += 0.5;
      this.scene.add(m);
      const vx = Math.cos(a) * speed;
      const vz = Math.sin(a) * speed;
      let vy = 2 + Math.random() * 3;
      this.add(
        duration * 2,
        (t, dt) => {
          vy -= 18 * dt;
          m.position.x += vx * dt;
          m.position.z += vz * dt;
          m.position.y = Math.max(0.05, m.position.y + vy * dt);
          m.scale.setScalar(1 - t);
          mat.opacity = 1 - t;
        },
        () => {
          this.scene.remove(m);
          mat.dispose();
        },
      );
    }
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

  /** A white star that pops and fades on the body, plus sparks thrown along the hit. */
  private impact(b: Bound, dir: { x: number; z: number }, big: boolean): void {
    const r = b.mid;
    const cx = b.view.position.x;
    const cy = b.view.position.y + r;
    const cz = b.view.position.z;
    const starMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending });
    const star = new THREE.Mesh(STAR, starMat);
    star.position.set(cx, cy, cz);
    this.scene.add(star);
    const size = (big ? 1.5 : 1.0) * Math.max(0.6, r * 1.6);
    this.add(
      0.12,
      (t) => {
        star.scale.setScalar(size * (0.5 + t));
        starMat.opacity = 1 - t;
      },
      () => {
        this.scene.remove(star);
        starMat.dispose();
      },
    );
    const base = Math.atan2(dir.x, dir.z);
    const n = big ? 10 : 6;
    for (let i = 0; i < n; i++) {
      const a = base + (Math.random() - 0.5) * 1.6;
      const speed = 7 + Math.random() * 6;
      const vx = Math.sin(a) * speed;
      const vz = Math.cos(a) * speed;
      let vy = 1 + Math.random() * 3;
      const mat = new THREE.MeshBasicMaterial({ color: i % 2 ? '#ffffff' : '#fff2a0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(SPARK, mat);
      m.position.set(cx, cy, cz);
      this.scene.add(m);
      const life = 0.18 + Math.random() * 0.1;
      this.add(
        life,
        (t, dt) => {
          vy -= 20 * dt;
          m.position.x += vx * dt * (1 - t);
          m.position.z += vz * dt * (1 - t);
          m.position.y += vy * dt;
          m.lookAt(m.position.x + vx, m.position.y + vy * 0.2, m.position.z + vz);
          m.scale.setScalar(1 - t);
          mat.opacity = 1 - t * t;
        },
        () => {
          this.scene.remove(m);
          mat.dispose();
        },
      );
    }
  }

  /** The damage as a number that pops up over the body, rises and fades. */
  private number(b: Bound, info: HitInfo): void {
    const big = info.amount >= BIG_HIT;
    const text = String(Math.round(info.amount));
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const g = canvas.getContext('2d')!;
    g.font = '900 52px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 8;
    g.strokeStyle = '#1a1020';
    g.strokeText(text, 64, 34);
    g.fillStyle = info.onPlayer ? '#ff4a4a' : big ? '#ffd34d' : '#ffffff';
    g.fillText(text, 64, 34);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 10;
    const scale = (info.quiet ? 0.6 : big ? 1.25 : 0.95) * 1.4;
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
   * A thin additive smear on the floor along the path actually travelled: pinned where the move
   * started, it stretches to the body for `duration`, then fades. Follows the real motion, not the facing.
   */
  private streak(b: Bound, duration: number, color?: string): void {
    const mat = new THREE.MeshBasicMaterial({ color: color ?? '#bfefff', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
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
    this.add(
      duration + fade,
      (t) => {
        const age = t * (duration + fade);
        if (age <= duration) {
          to.copy(b.view.position);
          const dx = to.x - from.x;
          const dz = to.z - from.z;
          len = Math.hypot(dx, dz);
          if (len > 0.05) {
            holder.visible = true;
            holder.position.set((from.x + to.x) / 2, from.y + 0.15, (from.z + to.z) / 2);
            holder.rotation.y = Math.atan2(dx, dz);
          }
        }
        const k = age <= duration ? 0 : (age - duration) / fade;
        m.scale.set(width * (1 - 0.7 * k), Math.max(0.01, len), 1);
        mat.opacity = 0.8 * (1 - k);
      },
      () => {
        this.scene.remove(holder);
        mat.dispose();
      },
    );
  }

  /**
   * Danger zone on the floor for a wind-up: a faint wedge (`radius`, `arc`) on the facing, filling from
   * the body outward over `duration`. Follows the body's turn. Vanishes if the action is cut (stagger, death).
   */
  private telegraph(b: Bound, ch: Character, info: FxInfo): void {
    const radius = info.radius ?? 2;
    const rad = THREE.MathUtils.degToRad(Math.min(info.arc ?? 90, 360));
    // Same wedge as the swing flash: centred on -Y so the flat rotation lands it on the facing (+Z).
    const geo = new THREE.CircleGeometry(1, 32, -Math.PI / 2 - rad / 2, rad);
    const color = new THREE.Color(info.color ?? '#ff3030');
    const zoneMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    const fillMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    const zone = new THREE.Mesh(geo, zoneMat);
    const fill = new THREE.Mesh(geo, fillMat);
    for (const m of [zone, fill]) m.rotation.x = -Math.PI / 2;
    zone.scale.setScalar(radius);
    fill.position.y = 0.01; // over the zone, no z-fight
    const holder = new THREE.Group();
    holder.add(zone, fill);
    this.scene.add(holder);
    const ac = ch.find(ActionController);
    const action = ac?.current ?? null;
    const follow = () => {
      holder.position.set(b.view.position.x, b.view.position.y + 0.06, b.view.position.z);
      holder.rotation.y = b.view.rotation.y;
    };
    follow();
    this.add(
      info.duration ?? 0.6,
      (t) => {
        if (ac && ac.current !== action) holder.visible = false;
        follow();
        fill.scale.setScalar(Math.max(0.001, radius * t));
        fillMat.opacity = 0.35 + 0.4 * t;
      },
      () => {
        this.scene.remove(holder);
        geo.dispose();
        zoneMat.dispose();
        fillMat.dispose();
      },
    );
  }

  /** A few flat discs puffing outward from the feet. */
  private dust(b: Bound, duration: number): void {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.8;
      const mat = new THREE.MeshBasicMaterial({ color: '#d8dbe2', transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(DISC, mat);
      m.rotation.x = -Math.PI / 2;
      const x0 = b.view.position.x;
      const z0 = b.view.position.z;
      m.position.set(x0, b.view.position.y + 0.08, z0);
      this.scene.add(m);
      const reach = 0.9 + Math.random() * 0.5;
      this.add(
        duration,
        (t) => {
          m.position.x = x0 + Math.cos(a) * reach * t;
          m.position.z = z0 + Math.sin(a) * reach * t;
          m.scale.setScalar(0.5 + t);
          mat.opacity = 0.6 * (1 - t);
        },
        () => {
          this.scene.remove(m);
          mat.dispose();
        },
      );
    }
  }
}
