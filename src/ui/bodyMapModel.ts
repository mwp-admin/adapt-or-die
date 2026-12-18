// The body map's shapes and focus rules without the DOM: hover shapes (ellipse / polygon, stage fractions 0..1), their anchors,
// and which item a D-pad press moves the focus to. Shapes and site anchors are data (src/scenes/body_map.shapes.json).

export type Pt = readonly [number, number];
export interface Ellipse {
  type: 'ellipse';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** degrees, clockwise */
  rot?: number;
}
export interface Polygon {
  type: 'polygon';
  points: readonly Pt[];
}
export type Shape = Ellipse | Polygon;

/** Does the point sit inside the shape? */
export function shapeContains(s: Shape, x: number, y: number): boolean {
  if (s.type === 'ellipse') {
    const a = ((s.rot ?? 0) * Math.PI) / 180;
    const dx = x - s.cx;
    const dy = y - s.cy;
    const u = dx * Math.cos(a) + dy * Math.sin(a);
    const v = -dx * Math.sin(a) + dy * Math.cos(a);
    return (u * u) / (s.rx * s.rx) + (v * v) / (s.ry * s.ry) <= 1;
  }
  let inside = false;
  const p = s.points;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i]!;
    const [xj, yj] = p[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The middle of a shape (polygon: area centroid; falls back to the point average for a degenerate one). */
export function shapeCentroid(s: Shape): Pt {
  if (s.type === 'ellipse') return [s.cx, s.cy];
  const p = s.points;
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i]!;
    const [xj, yj] = p[j]!;
    const f = xj * yi - xi * yj;
    a += f;
    cx += (xj + xi) * f;
    cy += (yj + yi) * f;
  }
  if (Math.abs(a) < 1e-9) return [p.reduce((s2, q) => s2 + q[0], 0) / p.length, p.reduce((s2, q) => s2 + q[1], 0) / p.length];
  return [cx / (3 * a), cy / (3 * a)];
}

/** SVG `d` / element attributes are built by the view; this gives the bounding box for popups and transitions. */
export function shapeBounds(s: Shape): { x0: number; y0: number; x1: number; y1: number } {
  if (s.type === 'ellipse') {
    const a = ((s.rot ?? 0) * Math.PI) / 180;
    const hx = Math.hypot(s.rx * Math.cos(a), s.ry * Math.sin(a));
    const hy = Math.hypot(s.rx * Math.sin(a), s.ry * Math.cos(a));
    return { x0: s.cx - hx, y0: s.cy - hy, x1: s.cx + hx, y1: s.cy + hy };
  }
  const xs = s.points.map((q) => q[0]);
  const ys = s.points.map((q) => q[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Where a part's popup and D-pad focus point: its `label` when data gives one, else the middle of its shapes (the first shape's centroid is not enough for two lungs). */
export function anchorOf(shapes: readonly Shape[], label?: Pt): Pt {
  if (label) return label;
  if (!shapes.length) return [0.5, 0.5];
  const cs = shapes.map(shapeCentroid);
  return [cs.reduce((s, c) => s + c[0], 0) / cs.length, cs.reduce((s, c) => s + c[1], 0) / cs.length];
}

export type Dir = 'up' | 'down' | 'left' | 'right';
export interface Focusable {
  id: string;
  x: number;
  y: number;
}

/**
 * The D-pad: from the focused item go to the nearest one in that direction (distance along it, plus twice the sideways
 * offset, so a straight line wins over a closer diagonal). Nothing in that direction: the focus stays. `from` null (nothing
 * focused yet) takes the first item.
 */
export function focusNext(items: readonly Focusable[], from: string | null, dir: Dir): string | null {
  const cur = items.find((i) => i.id === from);
  if (!cur) return items[0]?.id ?? null;
  const [ax, ay] = dir === 'left' ? [-1, 0] : dir === 'right' ? [1, 0] : dir === 'up' ? [0, -1] : [0, 1];
  let best: string | null = null;
  let bestScore = Infinity;
  for (const it of items) {
    if (it.id === cur.id) continue;
    const dx = it.x - cur.x;
    const dy = it.y - cur.y;
    const along = dx * ax + dy * ay;
    if (along <= 1e-6) continue;
    const side = Math.abs(dx * ay - dy * ax);
    if (side > along * 2.5) continue; // more sideways than forward: that is another direction's item
    const score = along + side * 2;
    if (score < bestScore) {
      bestScore = score;
      best = it.id;
    }
  }
  return best ?? cur.id;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Top-left of a popup of size (w, h) in a stage of size (sw, sh), placed beside `avoid` (the lit part or site, so the popup never covers it):
 * to its right if that fits, else left, below, above; when nothing fits it is pushed back inside the stage.
 */
export function popupBeside(avoid: Rect, w: number, h: number, sw: number, sh: number, gap = 12): { left: number; top: number } {
  const edge = 6;
  const midY = (avoid.y0 + avoid.y1) / 2 - h * 0.35;
  const midX = (avoid.x0 + avoid.x1) / 2 - w / 2;
  const tries = [
    { left: avoid.x1 + gap, top: midY },
    { left: avoid.x0 - gap - w, top: midY },
    { left: midX, top: avoid.y1 + gap },
    { left: midX, top: avoid.y0 - gap - h },
  ];
  const fits = (t: { left: number; top: number }) => t.left >= edge && t.left + w <= sw - edge && t.top >= edge && t.top + h <= sh - edge;
  const sideways = (t: { left: number; top: number }) => t.left >= edge && t.left + w <= sw - edge;
  const pick = tries.find(fits) ?? tries.find(sideways) ?? tries[0]!;
  return { left: Math.min(sw - w - edge, Math.max(edge, pick.left)), top: Math.min(sh - h - edge, Math.max(edge, pick.top)) };
}

/** Parse a shapes file entry: a part has `shape` or `shapes`; bad entries are dropped. */
export function shapesOf(part: { shape?: unknown; shapes?: unknown }): Shape[] {
  const list = Array.isArray(part.shapes) ? part.shapes : part.shape ? [part.shape] : [];
  return list.filter(isShape);
}

function isShape(v: unknown): v is Shape {
  const s = v as Record<string, unknown> | null;
  if (!s) return false;
  const num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  if (s.type === 'ellipse') return num(s.cx) && num(s.cy) && num(s.rx) && num(s.ry) && s.rx > 0 && s.ry > 0;
  if (s.type === 'polygon') return Array.isArray(s.points) && s.points.length >= 3 && s.points.every((p) => Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1]));
  return false;
}
