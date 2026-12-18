// The ruined look of a town building (level 0) and the rubble left round it while it is rebuilt: broken wall stubs, tumbled blocks,
// a fallen roof slab in the building's accent colour, a scorch mark. Built from the layout's numbers with a seeded rng, so a building
// always ruins the same way. The Tree gets a broken trunk, a fallen log and root-chunks instead of walls.
import * as THREE from 'three';

export interface RuinSpec {
  /** footprint (m), centred on the group's origin */
  w: number;
  d: number;
  /** the building's full height (m): the stubs reach a fraction of it */
  h: number;
  color: string;
  accent: string;
  /** a tree: `w` is the trunk's diameter */
  tree?: boolean;
}

export interface Ruin {
  group: THREE.Group;
  /** the height of the tallest broken piece (m), where a name plate sits over the ruin */
  height: number;
  /** show the ruin for `level`: level 0 everything, then pieces clear away as it is rebuilt (none left at the top level) */
  setLevel(level: number): void;
  dispose(): void;
}

/** the top level: no rubble left */
const TOP = 3;

export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** mulberry32 */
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

/**
 * Which levels a piece of rubble shows on: `hideAt` is the first level it is gone on.
 * Walls and anything inside the footprint go as soon as the building stands again (1); the loose rubble outside clears over levels 1..3.
 */
export function visibleAt(hideAt: number, level: number): boolean {
  return level < Math.min(hideAt, TOP);
}

export function buildRuin(spec: RuinSpec, seed: number): Ruin {
  const r = rng(seed);
  const between = (a: number, b: number): number => a + (b - a) * r();
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const pieces: { obj: THREE.Object3D; hideAt: number }[] = [];
  const base = new THREE.Color(spec.color).lerp(new THREE.Color('#2a2220'), 0.55);
  const mat = (tint: number, emissive = 0): THREE.MeshStandardMaterial => {
    const c = base.clone().multiplyScalar(0.7 + 0.5 * tint);
    const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, flatShading: true, emissive: emissive ? spec.accent : 0x000000, emissiveIntensity: emissive });
    mats.push(m);
    return m;
  };
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, hideAt: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    geos.push(geo);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    pieces.push({ obj: mesh, hideAt });
    return mesh;
  };
  let height = 0;
  const hx = spec.w / 2;
  const hz = spec.d / 2;

  // scorch mark on the ground
  const scorchGeo = new THREE.CircleGeometry(Math.max(hx, hz) * 1.05, 24);
  const scorchMat = new THREE.MeshBasicMaterial({ color: 0x120c0a, transparent: true, opacity: 0.4, depthWrite: false });
  geos.push(scorchGeo);
  mats.push(scorchMat);
  const scorch = new THREE.Mesh(scorchGeo, scorchMat);
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.y = 0.03;
  scorch.scale.set(1, spec.d / spec.w, 1);
  group.add(scorch);
  pieces.push({ obj: scorch, hideAt: 2 });

  if (spec.tree) {
    // a snapped trunk, the log that fell, root-chunks round the base
    const tr = spec.w / 2;
    const stumpH = spec.h * 0.28;
    height = stumpH;
    add(new THREE.CylinderGeometry(tr * 0.6, tr, stumpH, 9), mat(0.6), 1, 0, stumpH / 2, 0, 0, 0, between(-0.05, 0.05));
    add(new THREE.ConeGeometry(tr * 0.55, stumpH * 0.35, 6), mat(0.9), 1, 0, stumpH + stumpH * 0.12, 0, 0, 0, 0.12); // the jagged break
    const log = add(new THREE.CylinderGeometry(tr * 0.42, tr * 0.5, spec.h * 0.6, 8), mat(0.5), 1, tr * 1.9, tr * 0.45, tr * 0.6, 0, 0, Math.PI / 2 - 0.08);
    log.rotation.y = 0.5;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + between(-0.3, 0.3);
      const dist = tr * between(1.2, 2.4);
      const s = between(0.3, 0.75);
      add(new THREE.DodecahedronGeometry(s, 0), mat(r()), 1 + (i % 3), Math.cos(a) * dist, s * 0.5, Math.sin(a) * dist, r() * 3, r() * 3, r() * 3);
    }
    return finish();
  }

  // broken wall stubs along the footprint's edge: each side gets a few uneven pieces with gaps between them
  const reach = spec.h * 0.34;
  const sides = [
    { len: spec.w, axis: 'x' as const, off: hz, sign: 1 },
    { len: spec.w, axis: 'x' as const, off: hz, sign: -1 },
    { len: spec.d, axis: 'z' as const, off: hx, sign: 1 },
    { len: spec.d, axis: 'z' as const, off: hx, sign: -1 },
  ];
  for (const s of sides) {
    let at = -s.len / 2 + between(0, 0.8);
    while (at < s.len / 2 - 0.7) {
      const seg = Math.min(between(1.0, 2.6), s.len / 2 - at);
      const hh = reach * between(0.25, 1);
      const th = 0.55;
      const along = at + seg / 2;
      const geo = new THREE.BoxGeometry(s.axis === 'x' ? seg : th, hh, s.axis === 'x' ? th : seg);
      const x = s.axis === 'x' ? along : s.off * s.sign;
      const z = s.axis === 'x' ? s.off * s.sign : along;
      const wall = add(geo, mat(r()), 1, x, hh / 2, z, between(-0.06, 0.06), 0, between(-0.06, 0.06));
      height = Math.max(height, hh);
      // a lump of the broken top: makes the edge read as snapped, not cut
      add(new THREE.DodecahedronGeometry(Math.min(seg, 1) * 0.32, 0), wall.material as THREE.Material, 1, x + between(-0.2, 0.2), hh + 0.05, z + between(-0.2, 0.2), r() * 3, r() * 3, r() * 3);
      at += seg + between(0.6, 1.8);
    }
  }
  // the fallen roof: a slab in the accent colour, leaning on the rubble
  const roofH = 0.3;
  add(new THREE.BoxGeometry(spec.w * 0.38, roofH, spec.d * 0.3), mat(0.9, 0.25), 1, between(-0.15, 0.15) * spec.w, 0.55, between(-0.1, 0.1) * spec.d, between(0.15, 0.3), between(-0.5, 0.5), between(0.15, 0.3));
  height = Math.max(height, 1.1);
  // tumbled blocks: inside the footprint (gone once it stands) and round it (clear away level by level)
  const inside = 7;
  for (let i = 0; i < inside; i++) {
    const s = between(0.3, 0.8);
    add(new THREE.BoxGeometry(s, s * between(0.5, 1), s * between(0.7, 1.3)), mat(r()), 1, between(-hx * 0.8, hx * 0.8), s * 0.4, between(-hz * 0.8, hz * 0.8), r() * 3, r() * 3, r() * 3);
  }
  for (let i = 0; i < 12; i++) {
    const a = r() * Math.PI * 2;
    const k = between(1.02, 1.3);
    const s = between(0.22, 0.6);
    add(new THREE.DodecahedronGeometry(s, 0), mat(r()), 1 + (i % 3), Math.cos(a) * hx * k, s * 0.45, Math.sin(a) * hz * k, r() * 3, r() * 3, r() * 3);
  }
  return finish();

  function finish(): Ruin {
    let lvl = -1;
    return {
      group,
      height,
      setLevel(level: number) {
        if (level === lvl) return;
        lvl = level;
        for (const p of pieces) p.obj.visible = visibleAt(p.hideAt, level);
        group.visible = level < TOP;
      },
      dispose() {
        for (const g of geos) g.dispose();
        for (const m of mats) m.dispose();
      },
    };
  }
}
