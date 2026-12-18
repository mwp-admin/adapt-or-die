import * as THREE from 'three';
import type { WeaponTrailLook } from '../../core/content/schema';

/** Most points one trail keeps. A swing lasts ~0.3 s, so ~20 frames. */
const MAX_POINTS = 24;
/** Catmull-Rom steps between two recorded points: a blade crosses ~0.3 m a frame, which reads as a polyline without them. */
const SUBDIV = 3;
const MAX_VERTS = ((MAX_POINTS - 1) * SUBDIV + 1) * 2;

interface Sample {
  a: THREE.Vector3;
  b: THREE.Vector3;
  age: number;
}

/**
 * What a swing leaves in the air: a ribbon through the last `life` seconds of two points on the weapon (an `edge` trail: the
 * blade sweeping) or of its tip (a `tip` trail: a thrust streak, widened toward the camera). The points come from the real
 * weapon on the real clip, so it follows whatever arc the animation draws. Additive, brightest and hottest at the head.
 */
export class WeaponTrail {
  readonly mesh: THREE.Mesh;
  private readonly pts: Sample[] = [];
  private readonly pos = new Float32Array(MAX_VERTS * 3);
  private readonly col = new Float32Array(MAX_VERTS * 3);
  private readonly base = new THREE.Color();
  private readonly hot = new THREE.Color();
  private look: WeaponTrailLook | null = null;
  /** drawn points (tests) */
  drawn = 0;

  constructor(scene: THREE.Object3D) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < MAX_VERTS / 2 - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  /** number of recorded points */
  get points(): number {
    return this.pts.length;
  }

  /** a new look (another weapon): the old tail is dropped, it would change shape mid-ribbon */
  setLook(look: WeaponTrailLook | null): void {
    if (look === this.look) return;
    this.look = look;
    this.pts.length = 0;
    if (look) {
      this.base.set(look.color);
      this.hot.set(look.hot);
    }
    this.rebuild(new THREE.Vector3());
  }

  /** Ages the tail and, while `edge` is given (the weapon is in its window), records one more point; the tip alone when `inner` is null. */
  update(dt: number, edge: { inner: THREE.Vector3; outer: THREE.Vector3 } | null, view: THREE.Vector3): void {
    const look = this.look;
    if (!look) return;
    for (const p of this.pts) p.age += dt;
    while (this.pts.length && this.pts[0]!.age >= look.life) this.pts.shift();
    if (edge) {
      this.pts.push({ a: edge.inner.clone(), b: edge.outer.clone(), age: 0 });
      if (this.pts.length > MAX_POINTS) this.pts.shift();
    }
    this.rebuild(view);
  }

  /** drop everything now (a hit-stopped restart, a weapon swap) */
  clear(): void {
    this.pts.length = 0;
    this.mesh.geometry.setDrawRange(0, 0);
    this.drawn = 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  private rebuild(view: THREE.Vector3): void {
    const look = this.look;
    const n = this.pts.length;
    const g = this.mesh.geometry;
    if (!look || n < 2) {
      g.setDrawRange(0, 0);
      this.drawn = 0;
      return;
    }
    // widths first: an edge ribbon is its two points; a tip streak (or a ribbon thinner than `width`) widens to the side of its motion
    const side = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const mid: THREE.Vector3[] = [];
    const half: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const p = this.pts[i]!;
      const prev = this.pts[Math.max(0, i - 1)]!;
      const next = this.pts[Math.min(n - 1, i + 1)]!;
      mid.push(p.a.clone().add(p.b).multiplyScalar(0.5));
      const span = p.b.clone().sub(p.a);
      if (look.mode === 'edge' && span.length() >= look.width) half.push(span.multiplyScalar(0.5));
      else {
        dir.copy(next.b).sub(prev.b);
        side.crossVectors(dir, view);
        if (side.lengthSq() < 1e-8) side.set(0, 1, 0);
        side.normalize();
        // keep one hand along the whole ribbon: a thrust that draws back then jabs reverses `dir`, which would twist it
        const before = half[i - 1];
        if (before && before.dot(side) < 0) side.negate();
        half.push(side.clone().multiplyScalar(look.width / 2));
      }
    }
    let v = 0;
    const total = (n - 1) * SUBDIV;
    const m = new THREE.Vector3();
    const h = new THREE.Vector3();
    for (let s = 0; s <= total; s++) {
      const seg = Math.min(n - 2, Math.floor(s / SUBDIV));
      const t = s === total ? 1 : (s % SUBDIV) / SUBDIV;
      const i0 = Math.max(0, seg - 1);
      const i3 = Math.min(n - 1, seg + 2);
      cr(mid[i0]!, mid[seg]!, mid[seg + 1]!, mid[i3]!, t, m);
      cr(half[i0]!, half[seg]!, half[seg + 1]!, half[i3]!, t, h);
      const age = THREE.MathUtils.lerp(this.pts[seg]!.age, this.pts[seg + 1]!.age, t);
      const f = Math.max(0, 1 - age / look.life);
      const k = f * f * look.opacity;
      // the head is hot, the tail settles to the weapon's colour
      const mix = Math.max(0, 1 - age / (look.life * 0.5));
      const r = THREE.MathUtils.lerp(this.base.r, this.hot.r, mix) * k;
      const gC = THREE.MathUtils.lerp(this.base.g, this.hot.g, mix) * k;
      const b = THREE.MathUtils.lerp(this.base.b, this.hot.b, mix) * k;
      // the ribbon thins toward its old end
      const w = 0.35 + 0.65 * f;
      this.pos.set([m.x - h.x * w, m.y - h.y * w, m.z - h.z * w, m.x + h.x * w, m.y + h.y * w, m.z + h.z * w], v * 6);
      this.col.set([r, gC, b, r, gC, b], v * 6);
      v++;
    }
    this.drawn = v;
    g.setDrawRange(0, (v - 1) * 6);
    g.attributes.position!.needsUpdate = true;
    g.attributes.color!.needsUpdate = true;
  }
}

/** uniform Catmull-Rom between p1 and p2 */
function cr(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, t: number, out: THREE.Vector3): void {
  const t2 = t * t;
  const t3 = t2 * t;
  out.set(
    0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    0.5 * (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  );
}
