// DNA drops on the floor: a glowing orb with two beads circling it (a nod to the helix),
// tinted by the germ it came from. Looks come from tuning/trails.json `orb`.
import * as THREE from 'three';
import type { InteractTuning, TrailsTuning } from '../../core/content/schema';

interface Orb {
  group: THREE.Group;
  beads: THREE.Mesh[];
  phase: number;
  /** the soft pool of light under it on the floor */
  pool: THREE.Mesh;
  poolMat: THREE.MeshBasicMaterial;
  /** when it first showed (scene seconds) */
  born: number;
  /** thrown out of a burst: from where, and after how many seconds it leaves */
  launch?: { from: { x: number; y: number; z: number }; delay: number; landed: boolean };
  /** where it last was, for the sparkle when it is picked up */
  at: { x: number; y: number; z: number };
  color: string;
}

/** The point `u` (0..1) of the way along a throw from `from` to `to`: a straight run with an arc of height `height` on top. */
export function launchPoint(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, u: number, height: number): { x: number; y: number; z: number } {
  const k = Math.min(1, Math.max(0, u));
  const e = 1 - (1 - k) ** 2; // fast out, slowing in
  return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e + 4 * height * k * (1 - k), z: from.z + (to.z - from.z) * e };
}

/** Where picking up an orb sparkles: nothing for an orb that was cleared away (a new run), only one the collector reached. */
export const PICKUP_REACH = 3;

export class DnaOrbs {
  private readonly views = new Map<object, Orb>();
  private readonly pending = new Map<object, NonNullable<Orb['launch']>>();
  private readonly poolGeo = new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2);
  private readonly core = new THREE.SphereGeometry(1, 12, 8);
  private readonly mats = new Map<string, { core: THREE.MeshBasicMaterial; halo: THREE.SpriteMaterial }>();
  private readonly haloTex = DnaOrbs.haloTexture();

  /** the sparkle where an orb was picked up, or landed from a throw: the caller plays the recipe */
  onFx: ((recipe: string, at: { x: number; y: number; z: number }, color: string) => void) | null = null;

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly tuning: () => TrailsTuning,
    private readonly look?: () => InteractTuning,
  ) {}

  /** Throw `drop` (one of the drops handed to `sync`) out of `from`, leaving after `delay` seconds: it arcs to where it lies (or is pulled to). Call right after dropping it. */
  launch(drop: object, from: { x: number; y: number; z: number }, delay = 0): void {
    this.pending.set(drop, { from: { ...from }, delay, landed: false });
  }

  get count(): number {
    return this.views.size;
  }

  /** Soft round glow, white; the sprite material tints it. */
  private static haloTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  private matsFor(color: string, brighten: number) {
    const key = `${color}|${brighten}`;
    let m = this.mats.get(key);
    if (!m) {
      const tint = new THREE.Color(color);
      m = {
        core: new THREE.MeshBasicMaterial({ color: tint.clone().lerp(new THREE.Color('#ffffff'), brighten) }),
        halo: new THREE.SpriteMaterial({ map: this.haloTex, color: tint, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }),
      };
      this.mats.set(key, m);
    }
    return m;
  }

  /** `drops` are the drops alive this frame; `t` is seconds; `collector` is where the one who picks them up stands (a pickup sparkles only near it). */
  sync(drops: Iterable<{ x: number; y: number; z: number; color?: string }>, t: number, collector?: { x: number; z: number }): void {
    const o = this.tuning().orb;
    const it = this.look?.();
    const live = new Set<object>();
    for (const d of drops) {
      live.add(d);
      let v = this.views.get(d);
      if (!v) {
        const color = d.color ?? o.color;
        const m = this.matsFor(color, o.brighten);
        const group = new THREE.Group();
        const core = new THREE.Mesh(this.core, m.core);
        core.scale.setScalar(o.radius);
        const halo = new THREE.Sprite(m.halo);
        halo.scale.setScalar(o.glow);
        halo.material.opacity = o.glowOpacity;
        group.add(core, halo);
        const beads: THREE.Mesh[] = [];
        if (o.bead.orbit > 0) {
          for (const s of [1, -1]) {
            const b = new THREE.Mesh(this.core, m.core);
            b.scale.setScalar(o.bead.size);
            b.userData.side = s;
            beads.push(b);
            group.add(b);
          }
        }
        const poolMat = new THREE.MeshBasicMaterial({ map: this.haloTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
        const pool = new THREE.Mesh(this.poolGeo, poolMat);
        this.scene.add(group, pool);
        const launch = this.pending.get(d);
        this.pending.delete(d);
        v = { group, beads, phase: d.x * 1.7 + d.z * 0.9, pool, poolMat, born: t, ...(launch ? { launch } : {}), at: { x: d.x, y: d.y, z: d.z }, color };
        this.views.set(d, v);
      }
      // a throw: hidden until it leaves, then an arc from the burst to where it lies (it follows the drop if it is being pulled)
      let [x, y, z] = [d.x, d.y, d.z];
      let shown = true;
      let grow = 1;
      if (v.launch && it) {
        const u = (t - v.born - v.launch.delay) / it.launch.time;
        shown = u >= 0;
        if (u < 1) {
          const p = launchPoint(v.launch.from, d, u, it.launch.height);
          [x, y, z] = [p.x, p.y, p.z];
        } else if (!v.launch.landed) {
          v.launch.landed = true;
          if (it.launch.landFx) this.onFx?.(it.launch.landFx, { x: d.x, y: 0.1, z: d.z }, v.color);
        }
        grow = it.orb.growTime > 0 ? Math.min(1, Math.max(0, u * it.launch.time) / it.orb.growTime) : 1;
      } else if (it && it.orb.growTime > 0) grow = Math.min(1, (t - v.born) / it.orb.growTime);
      const bob = Math.sin((t * o.bobHz + v.phase) * Math.PI * 2);
      v.group.visible = shown;
      v.group.scale.setScalar(0.2 + 0.8 * (1 - (1 - grow) ** 2));
      v.group.position.set(x, y + bob * o.bobAmp, z);
      v.at = { x, y: y + bob * o.bobAmp, z };
      v.pool.visible = shown;
      if (it) {
        // the pool of light on the floor breathes against the bob: brighter and tighter as the orb dips
        v.pool.position.set(x, 0.05, z);
        v.pool.scale.setScalar(it.orb.shadow.size * (1 - 0.12 * bob) * (0.4 + 0.6 * grow) * 2);
        v.poolMat.opacity = it.orb.shadow.opacity * (0.75 - 0.25 * bob) * grow;
      }
      const a = t * o.spin + v.phase;
      for (const b of v.beads) {
        const s = b.userData.side as number;
        b.position.set(Math.cos(a) * o.bead.orbit * s, s * o.bead.rise, Math.sin(a) * o.bead.orbit * s);
      }
    }
    for (const [key, v] of this.views) {
      if (live.has(key)) continue;
      this.scene.remove(v.group, v.pool);
      v.poolMat.dispose();
      this.views.delete(key);
      // picked up: a sparkle where it was, tinted by the germ it came from
      if (it && collector && Math.hypot(v.at.x - collector.x, v.at.z - collector.z) < PICKUP_REACH) this.onFx?.(it.orb.collectFx, v.at, v.color);
    }
    for (const key of this.pending.keys()) if (!live.has(key) && !this.views.has(key)) this.pending.delete(key);
  }
}
