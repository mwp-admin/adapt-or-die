import * as THREE from 'three';
import type { IslandSpec, Pt } from './townIsland';

const DOME_R = 150;

/** Small seeded generator: the same island every time. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One soft puff: a few overlapping discs, white on clear, so a sprite of it reads as a cloud bank. */
function puffTexture(): THREE.CanvasTexture {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d')!;
  const blob = (x: number, y: number, r: number, a: number) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
  };
  blob(64, 68, 50, 0.55);
  blob(40, 72, 30, 0.5);
  blob(88, 70, 32, 0.5);
  blob(62, 52, 28, 0.45);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Drifter {
  obj: THREE.Object3D;
  angle: number;
  radius: number;
  y: number;
  speed: number;
  phase: number;
  spin: number;
}

/**
 * What makes the town float: the glowing edge line, the rocky underside hanging below the ground, the sky and void round it,
 * clouds drifting past and chunks of rock bobbing in the distance. It only draws; where the ground ends is `townIsland.ts`.
 */
export class IslandView {
  readonly root = new THREE.Group();
  private dome: THREE.Mesh;
  private drifters: Drifter[] = [];
  private t = 0;
  private disposables: { dispose(): void }[] = [];

  constructor(poly: readonly Pt[], private spec: IslandSpec, lowfx: boolean, seed = 5) {
    const rand = rng(seed);
    this.dome = this.buildDome();
    this.root.add(this.dome, this.buildLip(poly), this.buildRock(poly, rand));
    this.buildClouds(rand, lowfx);
    if (!lowfx) this.buildChunks(rand);
  }

  /** Fog the town uses (the far side of the island melts into the sky, not into the arena's dark red). */
  get fog(): IslandSpec['sky']['fog'] {
    return this.spec.sky.fog;
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.disposables.push(d);
    return d;
  }

  /** The sky: haze toward the horizon, deepening to the void straight down. The iso view looks down, so mostly it sees the lower half. */
  private buildDome(): THREE.Mesh {
    const s = this.spec.sky;
    const geo = this.own(new THREE.SphereGeometry(DOME_R, 40, 28));
    const pos = geo.attributes.position!;
    const colors = new Float32Array(pos.count * 3);
    const haze = new THREE.Color(s.haze);
    const mid = new THREE.Color(s.mid);
    const deep = new THREE.Color(s.void);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / DOME_R;
      const t = Math.max(0, Math.min(1, (y + 0.95) / 0.6));
      if (t < 0.5) c.copy(deep).lerp(mid, t * 2);
      else c.copy(mid).lerp(haze, (t - 0.5) * 2);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = this.own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = -10;
    m.frustumCulled = false;
    return m;
  }

  /** A thin bright line just inside the edge, so the end of the ground reads on any floor colour. */
  private buildLip(poly: readonly Pt[]): THREE.Mesh {
    const { width, color, opacity } = this.spec.lip;
    const n = poly.length;
    const pos = new Float32Array(n * 2 * 3);
    for (let i = 0; i < n; i++) {
      const a = poly[(i + n - 1) % n]!;
      const b = poly[(i + 1) % n]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / len; // inward (the outline runs clockwise on screen)
      const nz = (b.x - a.x) / len;
      const p = poly[i]!;
      pos.set([p.x, 0.03, p.z, p.x + nx * width, 0.03, p.z + nz * width], i * 6);
    }
    const index: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      index.push(i * 2, j * 2, i * 2 + 1, j * 2, j * 2 + 1, i * 2 + 1);
    }
    const geo = this.own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(index);
    const mat = this.own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    return new THREE.Mesh(geo, mat);
  }

  /** The rock under the ground: the outline repeated down, each ring pulled in toward a point, lumpy, in flat shaded bands darkening with depth. */
  private buildRock(poly: readonly Pt[], rand: () => number): THREE.Mesh {
    const { noise, top, bottom, emissive, emissiveIntensity } = this.spec.rock;
    const rings = this.spec.rock.rings as [number, number][]; // [depth m, scale of the outline]
    const n = poly.length;
    const last = rings.length - 1;
    const hash = Array.from({ length: n * rings.length }, () => rand());
    const at = (i: number, k: number): THREE.Vector3 => {
      const [depth, scale] = rings[k]!;
      const p = poly[i % n]!;
      const lump = k === 0 || k === last ? 0 : noise * (0.5 * Math.sin(i * 0.37 + k * 1.9) + 0.3 * Math.sin(i * 0.91 + k * 3.1) + 0.5 * (hash[(i % n) * rings.length + k]! - 0.5));
      const len = Math.hypot(p.x, p.z) || 1;
      return new THREE.Vector3(p.x * scale + (p.x / len) * lump, -depth - (k === 0 || k === last ? 0 : lump * 0.5), p.z * scale + (p.z / len) * lump);
    };
    const cTop = new THREE.Color(top);
    const cBot = new THREE.Color(bottom);
    const c = new THREE.Color();
    const verts: number[] = [];
    const cols: number[] = [];
    const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, depth: number, shade: number) => {
      c.copy(cTop).lerp(cBot, Math.pow(depth, 0.8)).multiplyScalar(shade);
      for (const v of [a, b, d]) {
        verts.push(v.x, v.y, v.z);
        cols.push(c.r, c.g, c.b);
      }
    };
    const total = rings[last]![0]!;
    for (let k = 0; k < last; k++) {
      for (let i = 0; i < n; i++) {
        const a = at(i, k);
        const b = at(i + 1, k);
        const d = at(i, k + 1);
        const e = at(i + 1, k + 1);
        const depth = (rings[k]![0]! + rings[k + 1]![0]!) / 2 / total;
        tri(a, b, d, depth, 0.8 + 0.4 * hash[(i % n) * rings.length + k]!);
        tri(b, e, d, depth, 0.8 + 0.4 * hash[((i + 1) % n) * rings.length + k]!);
      }
    }
    const geo = this.own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.computeVertexNormals(); // not indexed: one normal per face, flat
    const mat = this.own(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0, emissive, emissiveIntensity, side: THREE.DoubleSide }));
    return new THREE.Mesh(geo, mat);
  }

  private buildClouds(rand: () => number, lowfx: boolean): void {
    const c = this.spec.clouds;
    const tex = this.own(puffTexture());
    const count = lowfx ? Math.ceil(c.count / 2) : c.count;
    for (let i = 0; i < count; i++) {
      const mat = this.own(new THREE.SpriteMaterial({ map: tex, color: c.color, transparent: true, opacity: c.opacity * (0.6 + 0.4 * rand()), depthWrite: false, fog: false }));
      const s = new THREE.Sprite(mat);
      const size = c.size[0]! + (c.size[1]! - c.size[0]!) * rand();
      s.scale.set(size, size * 0.5, 1);
      const radius = c.ring[0]! + (c.ring[1]! - c.ring[0]!) * rand();
      this.add(s, rand() * Math.PI * 2, radius, c.y[0]! + (c.y[1]! - c.y[0]!) * rand(), (c.drift / radius) * (0.5 + rand()), rand() * 6.28, 0);
    }
  }

  private buildChunks(rand: () => number): void {
    const c = this.spec.chunks;
    const geo = this.own(new THREE.IcosahedronGeometry(1, 0));
    const mat = this.own(new THREE.MeshStandardMaterial({ color: c.color, flatShading: true, roughness: 0.95, emissive: this.spec.rock.emissive, emissiveIntensity: this.spec.rock.emissiveIntensity }));
    for (let i = 0; i < c.count; i++) {
      const m = new THREE.Mesh(geo, mat);
      const size = c.size[0]! + (c.size[1]! - c.size[0]!) * rand();
      m.scale.set(size, size * (0.6 + 0.5 * rand()), size * (0.8 + 0.4 * rand()));
      const radius = c.ring[0]! + (c.ring[1]! - c.ring[0]!) * rand();
      this.add(m, rand() * Math.PI * 2, radius, c.y[0]! + (c.y[1]! - c.y[0]!) * rand(), 0.01 + 0.02 * rand(), rand() * 6.28, 0.2 + 0.3 * rand());
    }
  }

  private add(obj: THREE.Object3D, angle: number, radius: number, y: number, speed: number, phase: number, spin: number): void {
    this.drifters.push({ obj, angle, radius, y, speed, phase, spin });
    this.root.add(obj);
    this.place(this.drifters[this.drifters.length - 1]!);
  }

  private place(d: Drifter): void {
    d.obj.position.set(Math.cos(d.angle) * d.radius, d.y + Math.sin(this.t * 0.5 + d.phase) * this.spec.chunks.bob, Math.sin(d.angle) * d.radius);
  }

  /** Clouds and chunks drift round the island; the sky dome stays on the camera. */
  update(dt: number, camera: THREE.Vector3): void {
    this.t += dt;
    this.dome.position.copy(camera);
    for (const d of this.drifters) {
      d.angle += d.speed * dt;
      d.obj.rotation.y += d.spin * dt;
      this.place(d);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}
