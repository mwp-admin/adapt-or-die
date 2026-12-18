// Where each model stands in the ?lineup sheet: rows of boxes on the ground, centred, the row width chosen so the whole
// sheet fills a screen of the given shape. `u` runs along the screen's right, `v` toward the camera (rows further down the screen).

export interface Box {
  /** footprint in metres (the larger of x and z extents) */
  w: number;
  /** height in metres */
  h: number;
}

export interface Placed {
  u: number;
  v: number;
}

export interface Packed {
  pos: Placed[];
  /** the sheet's extent on the ground */
  width: number;
  depth: number;
  /** which row each box is in */
  row: number[];
}

/** depth a box takes in its row: a tall one leans over the row behind it in the tilted view, so it takes more */
const depthOf = (b: Box): number => Math.max(b.w, b.h * 0.45);

/** the most pitch-foreshortened height of a sheet on screen, over its width: how wide the picture is for its content */
function screenAspect(width: number, depth: number, tallest: number, pitchDeg: number): number {
  const p = (pitchDeg * Math.PI) / 180;
  return width / Math.max(0.01, depth * Math.sin(p) + tallest * Math.cos(p));
}

function flow(boxes: readonly Box[], rowWidth: number, gap: number): { rows: number[][]; widths: number[] } {
  const rows: number[][] = [[]];
  const widths = [0];
  boxes.forEach((b, i) => {
    let r = rows.length - 1;
    const add = (rows[r]!.length ? gap : 0) + b.w;
    if (rows[r]!.length && widths[r]! + add > rowWidth) {
      rows.push([]);
      widths.push(0);
      r++;
    }
    widths[r]! += (rows[r]!.length ? gap : 0) + b.w;
    rows[r]!.push(i);
  });
  return { rows, widths };
}

/**
 * Packs `boxes` (in order) into centred rows. The row width is whichever candidate gives a sheet closest to `aspect`
 * (screen width over height, a little under the window's, for the labels).
 */
export function packRows(boxes: readonly Box[], aspect: number, pitchDeg = 55, gap = 1): Packed {
  if (!boxes.length) return { pos: [], width: 0, depth: 0, row: [] };
  const maxW = Math.max(...boxes.map((b) => b.w));
  const total = boxes.reduce((s, b) => s + b.w + gap, -gap);
  let best: { width: number; score: number } | null = null;
  for (let k = 0; k <= 40; k++) {
    const width = maxW + ((total - maxW) * k) / 40;
    const { rows, widths } = flow(boxes, width, gap);
    const w = Math.max(...widths);
    const rowDepths = rows.map((r) => Math.max(...r.map((i) => depthOf(boxes[i]!))));
    const d = rowDepths.reduce((s, x) => s + x, 0) + gap * (rows.length - 1);
    const score = Math.abs(Math.log(screenAspect(w, d, Math.max(...boxes.map((b) => b.h)), pitchDeg) / aspect));
    if (!best || score < best.score - 1e-6) best = { width, score };
  }
  const { rows, widths } = flow(boxes, best!.width, gap);
  const sheetW = Math.max(...widths);
  const rowDepths = rows.map((r) => Math.max(...r.map((i) => depthOf(boxes[i]!))));
  const sheetD = rowDepths.reduce((s, x) => s + x, 0) + gap * (rows.length - 1);
  const pos: Placed[] = boxes.map(() => ({ u: 0, v: 0 }));
  const row: number[] = boxes.map(() => 0);
  let v = -sheetD / 2;
  rows.forEach((r, ri) => {
    const rowV = v + rowDepths[ri]! / 2;
    let u = -widths[ri]! / 2;
    for (const i of r) {
      pos[i] = { u: u + boxes[i]!.w / 2, v: rowV };
      row[i] = ri;
      u += boxes[i]!.w + gap;
    }
    v += rowDepths[ri]! + gap;
  });
  return { pos, width: sheetW, depth: sheetD, row };
}
