// Procedural capillaries: branching vessels that creep in from the edges of a square texture.
// `veinSegments` is pure (seeded) so it is testable; `drawVeins` paints them onto a 2D canvas.
import { rng } from './tissue';

export interface VeinSegment {
  /** 0..1 across the texture */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** line width as a fraction of the texture */
  w: number;
}

export interface VeinParams {
  seed: number;
  /** vessels that start on the edges */
  trunks: number;
  /** how many times a vessel may fork */
  depth: number;
  /** trunk width, fraction of the texture */
  width: number;
  /** how far a trunk travels inward, fraction of the texture */
  reach: number;
}

export function veinSegments(p: VeinParams): VeinSegment[] {
  const rand = rng(p.seed);
  const out: VeinSegment[] = [];
  const grow = (x: number, y: number, angle: number, len: number, width: number, depth: number): void => {
    const step = 0.012 + width * 0.6;
    let px = x;
    let py = y;
    let a = angle;
    const n = Math.max(3, Math.round(len / step));
    for (let i = 0; i < n; i++) {
      a += (rand() - 0.5) * 0.7;
      const nx = px + Math.cos(a) * step;
      const ny = py + Math.sin(a) * step;
      const w = width * (1 - (i / n) * 0.55);
      out.push({ x0: px, y0: py, x1: nx, y1: ny, w });
      px = nx;
      py = ny;
      if (depth > 0 && i > 1 && i < n - 1 && rand() < 0.12) {
        const side = rand() < 0.5 ? -1 : 1;
        grow(px, py, a + side * (0.5 + rand() * 0.7), len * (0.35 + rand() * 0.3), width * 0.58, depth - 1);
      }
      if (px < -0.05 || px > 1.05 || py < -0.05 || py > 1.05) break;
    }
  };
  for (let i = 0; i < p.trunks; i++) {
    // start on a random edge, aim roughly at the centre
    const edge = Math.floor(rand() * 4);
    const t = rand();
    const x = edge === 0 ? t : edge === 1 ? 1 : edge === 2 ? t : 0;
    const y = edge === 0 ? 0 : edge === 1 ? t : edge === 2 ? 1 : t;
    const toCentre = Math.atan2(0.5 - y, 0.5 - x);
    grow(x, y, toCentre + (rand() - 0.5) * 1.1, p.reach * (0.6 + rand() * 0.6), p.width * (0.7 + rand() * 0.6), p.depth);
  }
  return out;
}

export interface VeinPaint {
  /** the vessel wall */
  color: string;
  /** a lighter core down the middle (blood showing through), '' for none */
  core: string;
  /** 'transparent' for an overlay; a colour fills the canvas first (an emissive map wants black) */
  background: string;
}

export function drawVeins(canvas: HTMLCanvasElement, segs: readonly VeinSegment[], paint: VeinPaint): void {
  const g = canvas.getContext('2d')!;
  const s = canvas.width;
  g.clearRect(0, 0, s, s);
  if (paint.background !== 'transparent') {
    g.fillStyle = paint.background;
    g.fillRect(0, 0, s, s);
  }
  g.lineCap = 'round';
  const pass = (color: string, scale: number): void => {
    g.strokeStyle = color;
    for (const v of segs) {
      g.lineWidth = Math.max(1, v.w * s * scale);
      g.beginPath();
      g.moveTo(v.x0 * s, v.y0 * s);
      g.lineTo(v.x1 * s, v.y1 * s);
      g.stroke();
    }
  };
  pass(paint.color, 1);
  if (paint.core) pass(paint.core, 0.4);
}
