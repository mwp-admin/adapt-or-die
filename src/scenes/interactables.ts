/** The ground an interactable answers on: a circle, or a rounded rectangle (`hx`/`hz` half extents, `corner` the corner radius). */
export type Zone = { kind: 'circle'; x: number; z: number; r: number } | { kind: 'rect'; x: number; z: number; hx: number; hz: number; corner: number };

export interface Interactable {
  id: string;
  /** Prompt text, shown as "E: <label>". */
  label: string;
  /** A spot inside the zone to stand on (tests, teleports). */
  x: number;
  z: number;
  zone: Zone;
  onInteract: () => void;
}

/** How far inside the zone the point is, in metres to its edge: 0 on the edge, negative outside. */
export function zoneDepth(zone: Zone, x: number, z: number): number {
  if (zone.kind === 'circle') return zone.r - Math.hypot(x - zone.x, z - zone.z);
  const corner = Math.min(zone.corner, zone.hx, zone.hz);
  const qx = Math.abs(x - zone.x) - (zone.hx - corner);
  const qz = Math.abs(z - zone.z) - (zone.hz - corner);
  return corner - (Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0));
}

/** Whether two zones share any ground (or come within `clear` m of it): their middles and outlines are tested against each other. For the layout tests. */
export function zonesOverlap(a: Zone, b: Zone, clear = 0): boolean {
  const pts = [{ x: a.x, z: a.z }, ...zoneOutline(a, 96)];
  if (pts.some((p) => zoneDepth(b, p.x, p.z) > -clear)) return true;
  return [{ x: b.x, z: b.z }, ...zoneOutline(b, 96)].some((p) => zoneDepth(a, p.x, p.z) > -clear);
}

/** `n` points round the zone's edge (a closed loop, counter-clockwise seen from above with x right and z down the screen). */
export function zoneOutline(zone: Zone, n: number): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  if (zone.kind === 'circle') {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      out.push({ x: zone.x + Math.cos(a) * zone.r, z: zone.z + Math.sin(a) * zone.r });
    }
    return out;
  }
  const c = Math.min(zone.corner, zone.hx, zone.hz);
  const sx = zone.hx - c;
  const sz = zone.hz - c;
  // four quarter arcs, each ending where the next begins, so the straight sides are the chords between them
  const per = Math.max(2, Math.round(n / 4));
  for (let q = 0; q < 4; q++) {
    const cx = zone.x + (q === 0 || q === 3 ? sx : -sx);
    const cz = zone.z + (q === 0 || q === 1 ? sz : -sz);
    for (let i = 0; i <= per; i++) {
      const a = (q * Math.PI) / 2 + ((Math.PI / 2) * i) / per;
      out.push({ x: cx + Math.cos(a) * c, z: cz + Math.sin(a) * c });
    }
  }
  return out;
}

/** The zone the point stands deepest in (the one it is nearest the middle of), or null. */
export function nearestInteractable<T extends Interactable>(list: readonly T[], x: number, z: number): T | null {
  let best: T | null = null;
  let bestD = 0;
  for (const it of list) {
    const d = zoneDepth(it.zone, x, z);
    if (d >= 0 && (best === null || d > bestD)) {
      best = it;
      bestD = d;
    }
  }
  return best;
}
