// The room kit for ?stylescene: floor tiles, wall ring, door, pillar, rib arch, tissue lumps, droplets, hit VFX.
// All procedural flat-colour geometry in the B1 palette; the ink outline is added by toon.outline().
import * as THREE from 'three';
import { type RingPoint, ROOM, ringAt, ringPoints, rng, veinPaths, wallHeight } from './layout';
import { flat, outline, PAL, toon } from './toon';

const RING_PROFILE_STEPS = 4;
const sRGB = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

/** The floor: a canvas of rounded tissue tiles on ink grout, on the room's rounded-rectangle footprint. */
export function buildFloor(): THREE.Mesh {
  const { hx, hz, radius } = ROOM;
  const shape = new THREE.Shape();
  const r = radius;
  shape.moveTo(-hx + r, -hz);
  shape.lineTo(hx - r, -hz);
  shape.absarc(hx - r, -hz + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(hx, hz - r);
  shape.absarc(hx - r, hz - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-hx + r, hz);
  shape.absarc(-hx + r, hz - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hx, -hz + r);
  shape.absarc(-hx + r, -hz + r, r, Math.PI, Math.PI * 1.5, false);
  const geo = new THREE.ShapeGeometry(shape, 12);
  geo.rotateX(-Math.PI / 2);
  // planar UVs: world metres -> 0..1 over the room's bounding box
  const p = geo.attributes.position!;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = (p.getX(i) + hx) / (2 * hx);
    uv[i * 2 + 1] = 1 - (p.getZ(i) + hz) / (2 * hz);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

  const ppu = 150; // canvas pixels per metre
  const cv = document.createElement('canvas');
  cv.width = Math.round(2 * hx * ppu);
  cv.height = Math.round(2 * hz * ppu);
  const g = cv.getContext('2d')!;
  g.fillStyle = sRGB(PAL.ink);
  g.fillRect(0, 0, cv.width, cv.height);
  const tile = 1.45 * ppu;
  const gap = 0.014 * ppu;
  const rand = rng(77);
  const light = new THREE.Color(0xd24f84);
  const dark = new THREE.Color(0xa83068);
  const tmp = new THREE.Color();
  for (let y = -tile; y < cv.height + tile; y += tile) {
    for (let x = -tile; x < cv.width + tile; x += tile) {
      tmp.copy(light).lerp(dark, rand() * 0.16 + ((x / tile + y / tile) % 2 === 0 ? 0 : 0.07));
      g.fillStyle = `#${tmp.getHexString()}`;
      g.beginPath();
      g.roundRect(x + gap, y + gap, tile - gap * 2, tile - gap * 2, tile * 0.12);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(geo, flat(0xffffff, { map: tex }));
  mesh.position.y = 0;
  return mesh;
}

/** One closed ring sweep (the wall) with a rounded rim; height varies by facing. Returns the mesh and the ring it was built on. */
export function buildWalls(): { mesh: THREE.Mesh; ring: RingPoint[] } {
  const ring = ringPoints();
  const t = ROOM.wall;
  const rr = 0.2; // rim rounding
  // profile in (outward d, up y), per wall height h: [d, y, nOut, nUp, group]
  const profile = (h: number): [number, number, number, number, number][] => {
    const pts: [number, number, number, number, number][] = [[0, 0, -1, 0, 0], [0, h - rr, -1, 0, 0]];
    for (let i = 1; i <= RING_PROFILE_STEPS; i++) {
      const a = (Math.PI / 2) * (i / RING_PROFILE_STEPS);
      pts.push([rr - rr * Math.cos(a), h - rr + rr * Math.sin(a), -Math.cos(a), Math.sin(a), 1]);
    }
    for (let i = 0; i <= RING_PROFILE_STEPS; i++) {
      const a = (Math.PI / 2) * (i / RING_PROFILE_STEPS);
      pts.push([t - rr + rr * Math.sin(a), h - rr + rr * Math.cos(a), Math.sin(a), Math.cos(a), 1]);
    }
    pts.push([t, 0, 1, 0, 2]);
    return pts;
  };
  const n = ring.length;
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[][] = [[], [], []];
  const rows = profile(1).length;
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    const prof = profile(wallHeight(p.nx, p.nz));
    for (const [d, y, no, nu] of prof) {
      pos.push(p.x + p.nx * d, y, p.z + p.nz * d);
      nor.push(p.nx * no, nu, p.nz * no);
    }
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const prof = profile(1);
    for (let k = 0; k < rows - 1; k++) {
      const a = i * rows + k;
      const b = j * rows + k;
      const c = j * rows + k + 1;
      const d = i * rows + k + 1;
      const grp = prof[k + 1]![4];
      idx[grp]!.push(a, b, c, a, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const all: number[] = [];
  let start = 0;
  idx.forEach((list, gi) => {
    geo.addGroup(start, list.length, gi);
    all.push(...list);
    start += list.length;
  });
  geo.setIndex(all);
  // wind so faces point to the room's inside (inner face) / up (rim): flip if the first check says inverted
  const mats = [toon(0xa02e62, { side: THREE.DoubleSide }), toon(0xd45a88, { side: THREE.DoubleSide }), toon(0xd45a88, { side: THREE.DoubleSide })];
  return { mesh: new THREE.Mesh(geo, mats), ring };
}

/** Purple vein branches on the far inner wall face, flat ribbons just off the surface. */
export function buildVeins(ring: RingPoint[]): THREE.Mesh {
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  const total = last.s + Math.hypot(last.x - first.x, last.z - first.z);
  const paths = veinPaths(5, total, (s) => {
    const q = ringAt(ring, s);
    return (q.nx + q.nz) * Math.SQRT1_2 < 0.05; // far walls only
  });
  const pos: number[] = [];
  const index: number[] = [];
  for (const path of paths) {
    const base = pos.length / 3;
    for (let i = 0; i < path.length; i++) {
      const [s, y, w] = path[i]!;
      const nxt = path[Math.min(i + 1, path.length - 1)]!;
      const prv = path[Math.max(i - 1, 0)]!;
      let ts = nxt[0] - prv[0];
      let ty = nxt[1] - prv[1];
      const l = Math.hypot(ts, ty) || 1;
      ts /= l;
      ty /= l;
      for (const sign of [-1, 1]) {
        const ss = s + -ty * w * sign;
        const yy = y + ts * w * sign;
        const q = ringAt(ring, ss);
        const h = wallHeight(q.nx, q.nz);
        pos.push(q.x - q.nx * 0.03, Math.min(Math.max(yy, 0.02), h - 0.05), q.z - q.nz * 0.03);
      }
      if (i > 0) {
        const a = base + (i - 1) * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  return new THREE.Mesh(geo, flat(PAL.vein, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
}

/** The plasma-yellow door on the -x wall: arch frame, black void. Faces +x (into the room). */
export function buildDoor(z: number): THREE.Group {
  const g = new THREE.Group();
  const arch = (w: number, h: number): THREE.Shape => {
    const s = new THREE.Shape();
    const r = w / 2;
    s.moveTo(-r, 0);
    s.lineTo(-r, h - r);
    s.absarc(0, h - r, r, Math.PI, 0, true);
    s.lineTo(r, 0);
    s.lineTo(-r, 0);
    return s;
  };
  const frame = arch(1.8, 2.5);
  const hole = arch(1.25, 2.2);
  frame.holes.push(new THREE.Path(hole.getPoints(16).reverse()));
  const fg = new THREE.ExtrudeGeometry(frame, { depth: 0.32, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 16 });
  const fm = new THREE.Mesh(fg, flat(PAL.yellow));
  g.add(fm);
  outline(fm, 0.05);
  const vg = new THREE.ShapeGeometry(arch(1.25, 2.2), 16);
  const vm = new THREE.Mesh(vg, flat(PAL.ink));
  vm.position.z = 0.18;
  g.add(vm);
  g.rotation.y = Math.PI / 2;
  g.position.set(-ROOM.hx + 0.02, 0, z); // rotation.y = +90deg turns +z (the extrusion) toward +x
  return g;
}

/** Just the black arch void of the door (for a frame GLB that is an open arch). Faces local +z. */
export function buildDoorVoid(w: number, h: number): THREE.Mesh {
  const s = new THREE.Shape();
  const r = w / 2;
  s.moveTo(-r, 0);
  s.lineTo(-r, h - r);
  s.absarc(0, h - r, r, Math.PI, 0, true);
  s.lineTo(r, 0);
  s.lineTo(-r, 0);
  return new THREE.Mesh(new THREE.ShapeGeometry(s, 16), flat(PAL.ink));
}

/** The knight's golden sword (the Meshy knight is a bare A-pose): blade along local +z, grip at the origin. Length in metres. */
export function buildSword(length = 1.5): THREE.Group {
  const g = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, length), toon(PAL.yellow));
  blade.position.z = 0.25 + length / 2;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 4), toon(PAL.yellow));
  tip.rotation.set(Math.PI / 2, Math.PI / 4, 0);
  tip.scale.set(1, 1, 0.36);
  tip.position.z = 0.25 + length + 0.12;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.1), toon(PAL.paper));
  guard.position.z = 0.22;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 8), toon(PAL.knightBlue));
  grip.rotation.x = Math.PI / 2;
  grip.position.z = 0.02;
  g.add(blade, tip, guard, grip);
  outline(g, 0.03);
  return g;
}

export function buildPillar(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.74, 2.7, 28, 1), toon(0xd8506f));
  body.position.y = 1.35;
  g.add(body);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.04, 28), flat(0xe46585));
  cap.position.y = 2.7;
  g.add(cap);
  outline(g, 0.045);
  return g;
}

/** A bead arch of bone standing on the floor: spans `span` metres along (dirX, dirZ) from `from`. */
export function buildRibArch(span: number, height: number, beads = 15): THREE.Group {
  const g = new THREE.Group();
  const mat = toon(PAL.bone);
  for (let i = 0; i < beads; i++) {
    const a = Math.PI * (i / (beads - 1));
    const r = 0.3 + 0.1 * Math.sin(a) + (i === 0 || i === beads - 1 ? 0.07 : 0);
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), mat);
    m.scale.set(1, 1.08, 1);
    m.position.set((-Math.cos(a) * span) / 2, Math.sin(a) * height + r * 0.6, 0);
    g.add(m);
  }
  outline(g, 0.04);
  return g;
}

/** A pink lump of tissue: a cluster of squashed spheres. */
export function buildLump(seed: number, size: number): THREE.Group {
  const g = new THREE.Group();
  const rand = rng(seed);
  const mat = toon(0xe88a7c);
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand();
    const d = i === 0 ? 0 : size * (0.35 + rand() * 0.3);
    const r = size * (i === 0 ? 0.62 : 0.3 + rand() * 0.18);
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat);
    m.position.set(Math.cos(a) * d, r * 0.8 + (i === 0 ? size * 0.25 : rand() * size * 0.3), Math.sin(a) * d);
    g.add(m);
  }
  outline(g, 0.04);
  return g;
}

/** A flat cyan droplet on the floor / wall (teardrop = squashed sphere with a point). */
export function buildDroplet(r = 0.12): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), flat(PAL.cyan));
  m.scale.set(0.8, 0.55, 1.15);
  return m;
}

/** An ink ellipse shadow on the floor. */
export function buildShadow(rx: number, rz: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CircleGeometry(1, 28), flat(PAL.ink, { transparent: true, opacity: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  m.rotation.x = -Math.PI / 2;
  m.scale.set(rx, rz, 1);
  m.position.y = 0.012;
  return m;
}

function starShape(points: number, outer: number, inner: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
}

/** The hit burst: a white comic star on a yellow one, facing the camera; the slash is a yellow crescent. */
export function buildHitVfx(): { burst: THREE.Group; slash: THREE.Mesh; star: THREE.Mesh } {
  const burst = new THREE.Group();
  const back = new THREE.Mesh(new THREE.ShapeGeometry(starShape(9, 0.78, 0.2)), flat(PAL.yellow, { depthTest: false, transparent: true }));
  const mid = new THREE.Mesh(new THREE.ShapeGeometry(starShape(9, 0.6, 0.15)), flat(PAL.paper, { depthTest: false, transparent: true }));
  mid.position.z = 0.001;
  mid.rotation.z = 0.2;
  burst.add(back, mid);
  burst.renderOrder = 10;
  const slash = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.22, 40, 1, Math.PI * 0.15, Math.PI * 1.1), flat(PAL.yellow, { side: THREE.DoubleSide, depthTest: false, transparent: true }));
  slash.renderOrder = 9;
  const star = new THREE.Mesh(new THREE.ShapeGeometry(starShape(5, 0.2, 0.08)), flat(PAL.yellow, { depthTest: false, transparent: true }));
  star.renderOrder = 9;
  return { burst, slash, star };
}
