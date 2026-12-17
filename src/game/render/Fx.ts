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
}

const BURST = new THREE.SphereGeometry(0.12, 8, 6);
const DISC = new THREE.CircleGeometry(0.4, 16);
const STREAK = new THREE.PlaneGeometry(1, 1);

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
    this.bound.set(ch, { view, mats, color: body ? body.color.clone() : new THREE.Color('#ffffff'), charge: 0 });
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

  /** A thin additive smear left on the floor along the facing, fading fast. */
  private streak(b: Bound, duration: number, color?: string): void {
    const mat = new THREE.MeshBasicMaterial({ color: color ?? '#bfefff', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const m = new THREE.Mesh(STREAK, mat);
    const len = 3.2;
    m.rotation.set(-Math.PI / 2, 0, 0);
    m.scale.set(0.7, len, 1);
    const holder = new THREE.Group();
    holder.position.copy(b.view.position);
    holder.position.y += 0.15;
    holder.rotation.y = b.view.rotation.y;
    // Plane's long axis is local Y (after the flat rotation, world Z): centre it behind the character.
    m.position.z = -len / 2;
    holder.add(m);
    this.scene.add(holder);
    this.add(
      duration,
      (t) => {
        mat.opacity = 0.8 * (1 - t);
        m.scale.x = 0.7 * (1 - 0.7 * t);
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
