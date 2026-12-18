import * as THREE from 'three';
import type { PreviewTarget, ShotLine } from '../combat/arrowPreview';

/** The bow's aim line: a pale lane the arrow's width along each flight path, an end marker (brighter on a wall) and a ring round every germ it would hit. */
export const AIM_PREVIEW = { color: '#fff4b0', hitColor: '#ff9a3c', laneOpacity: 0.3, edgeOpacity: 0.7, markerOpacity: 0.9, lift: 0.055 };

export class AimPreview extends THREE.Group {
  private readonly lanes: THREE.Mesh[] = [];
  private readonly ends: THREE.Mesh[] = [];
  private readonly marks: THREE.Mesh[] = [];
  private readonly flat = new THREE.PlaneGeometry(1, 1);
  private readonly disc = new THREE.RingGeometry(0.62, 1, 32);
  private readonly cap = new THREE.CircleGeometry(1, 20);
  private readonly laneMat = this.mat(AIM_PREVIEW.color, AIM_PREVIEW.laneOpacity);
  private readonly endMat = this.mat(AIM_PREVIEW.color, AIM_PREVIEW.markerOpacity);
  private readonly hitMat = this.mat(AIM_PREVIEW.hitColor, AIM_PREVIEW.markerOpacity);

  constructor() {
    super();
    this.name = 'aimPreview';
    this.visible = false;
  }

  private mat(color: string, opacity: number): THREE.MeshBasicMaterial {
    // no depth write and no tone mapping: readable on a dark floor, and never in the way of the telegraphs it lies over
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  }

  private piece(pool: THREE.Mesh[], i: number, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    let m = pool[i];
    if (!m) {
      m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 6; // over the aim ring
      pool.push(m);
      this.add(m);
    }
    m.visible = true;
    return m;
  }

  /** Draws `lines` (one per arrow) and rings the `targets` they hit; `y` is the floor under the bow. */
  update(lines: readonly ShotLine[], targets: readonly PreviewTarget[], y: number): void {
    this.visible = lines.length > 0;
    for (const pool of [this.lanes, this.ends, this.marks]) for (const m of pool) m.visible = false;
    const hit = new Set<number>();
    lines.forEach((l, i) => {
      const dx = l.x1 - l.x0;
      const dz = l.z1 - l.z0;
      const lane = this.piece(this.lanes, i, this.flat, this.laneMat);
      lane.position.set((l.x0 + l.x1) / 2, y + AIM_PREVIEW.lift, (l.z0 + l.z1) / 2);
      lane.rotation.set(-Math.PI / 2, 0, -Math.atan2(dz, dx));
      lane.scale.set(Math.max(l.length, 1e-3), l.size * 2, 1);
      // a wall stops the arrow: a solid cap there; in the open the line ends in a ring
      const end = this.piece(this.ends, i, l.wall ? this.cap : this.disc, this.endMat);
      end.geometry = l.wall ? this.cap : this.disc;
      end.position.set(l.x1, y + AIM_PREVIEW.lift + 0.005, l.z1);
      end.scale.setScalar(Math.max(l.size * 1.4, 0.3));
      for (const t of l.hits) hit.add(t);
    });
    let n = 0;
    for (const t of hit) {
      const g = targets[t];
      if (!g) continue;
      const ring = this.piece(this.marks, n++, this.disc, this.hitMat);
      ring.position.set(g.x, y + AIM_PREVIEW.lift + 0.01, g.z);
      ring.scale.setScalar(g.r * 1.3 + 0.15);
    }
  }

  hide(): void {
    this.visible = false;
  }

  destroy(): void {
    this.flat.dispose();
    this.disc.dispose();
    this.cap.dispose();
    for (const m of [this.laneMat, this.endMat, this.hitMat]) m.dispose();
  }
}
