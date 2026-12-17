// Procedural tissue and flesh geometry, pure data in / data out (no WebGL), so it can be unit tested.
import { BoxGeometry, type BufferGeometry } from 'three';

/** Small seeded PRNG (mulberry32), so a seed always gives the same tissue. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TissueField {
  size: number;
  /** 0..1 per pixel: a stable random number per cell (colour variation) */
  cell: Float32Array;
  /** 0..1 per pixel: 0 on the seam between cells, 1 at the middle of a cell */
  depth: Float32Array;
}

/**
 * Voronoi cells on a torus (the tile repeats with no seam). `cells` jittered seeds per side;
 * each pixel finds its nearest and second-nearest seed, and the gap between the two says how
 * close it is to a cell border.
 */
export function tissueField(size: number, cells: number, seed: number): TissueField {
  const rand = rng(seed);
  const sx = new Float32Array(cells * cells);
  const sy = new Float32Array(cells * cells);
  const sr = new Float32Array(cells * cells);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const k = j * cells + i;
      sx[k] = (i + 0.15 + rand() * 0.7) / cells;
      sy[k] = (j + 0.15 + rand() * 0.7) / cells;
      sr[k] = rand();
    }
  }
  const cell = new Float32Array(size * size);
  const depth = new Float32Array(size * size);
  const gap = 0.5 / cells; // the gap at which a cell counts as "inside": about a third of a cell's width
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    const cj = Math.floor(v * cells);
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const ci = Math.floor(u * cells);
      let d1 = Infinity;
      let d2 = Infinity;
      let nearest = 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const i = (ci + di + cells) % cells;
          const j = (cj + dj + cells) % cells;
          const k = j * cells + i;
          // unwrap the seed to the copy nearest this pixel
          const px = sx[k]! + Math.floor((ci + di) / cells);
          const py = sy[k]! + Math.floor((cj + dj) / cells);
          const d = Math.hypot(px - u, py - v);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            nearest = k;
          } else if (d < d2) d2 = d;
        }
      }
      const o = y * size + x;
      cell[o] = sr[nearest]!;
      depth[o] = Math.min(1, (d2 - d1) / gap);
    }
  }
  return { size, cell, depth };
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Height of the tissue at a pixel: cells are domes, the seam is a groove of width `seam` (0..1). */
export function tissueHeight(f: TissueField, seam: number): Float32Array {
  const h = new Float32Array(f.depth.length);
  for (let i = 0; i < h.length; i++) h[i] = smooth(seam * 0.5, seam * 0.5 + 0.55, f.depth[i]!);
  return h;
}

/** Tangent-space normals (RGBA bytes, green up) from a height map that wraps around. */
export function normalsFromHeight(h: Float32Array, size: number, strength: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * size + x) * 4;
      out[o] = (-dx / len) * 127.5 + 127.5;
      out[o + 1] = (dy / len) * 127.5 + 127.5;
      out[o + 2] = (1 / len) * 127.5 + 127.5;
      out[o + 3] = 255;
    }
  }
  return out;
}

const hash3 = (x: number, y: number, z: number, seed: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Smooth value noise in 0..1. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = smooth(0, 1, x - xi);
  const fy = smooth(0, 1, y - yi);
  const fz = smooth(0, 1, z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz, seed);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), fx), l(c(0, 1, 0), c(1, 1, 0), fx), fy),
    l(l(c(0, 0, 1), c(1, 0, 1), fx), l(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz,
  );
}

/**
 * A box with a lumpy surface. Vertices move along the direction from the centre (scaled by the
 * half extents, so it is the same on both faces that share an edge: no cracks), by up to
 * `lumpiness` metres, mostly outward.
 */
export function lumpyBox(size: readonly [number, number, number], lumpiness: number, frequency: number, seed: number, perMetre = 3): BufferGeometry {
  const [w, h, d] = size;
  const geo = new BoxGeometry(w, h, d, Math.max(1, Math.ceil(w * perMetre)), Math.max(1, Math.ceil(h * perMetre)), Math.max(1, Math.ceil(d * perMetre)));
  const p = geo.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    let dx = x / (w / 2);
    let dy = y / (h / 2);
    let dz = z / (d / 2);
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;
    const n = noise3(x * frequency, y * frequency, z * frequency, seed) * 0.7 + noise3(x * frequency * 2.3, y * frequency * 2.3, z * frequency * 2.3, seed + 1) * 0.3;
    const a = (n - 0.6) * 2 * lumpiness;
    p.setXYZ(i, x + dx * a, y + dy * a, z + dz * a);
  }
  geo.computeVertexNormals();
  return geo;
}

/** The profile of a red blood cell (a biconcave disc): points (radius, height) for a lathe, rim to rim. */
export function redCellProfile(steps = 10): [number, number][] {
  const half = (r: number) => 0.5 * Math.sqrt(Math.max(0, 1 - r * r)) * (0.2072 + 2.0026 * r * r - 1.1228 * r ** 4);
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const r = i / steps;
    pts.push([r, half(r)]);
  }
  const below: [number, number][] = pts.slice(0, -1).reverse().map(([r, y]) => [r, -y]);
  return [...pts, ...below];
}
