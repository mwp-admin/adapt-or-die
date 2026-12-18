import * as THREE from 'three';

/**
 * The aim ring's look: a thin white ground circle round the knight's feet with a chevron on its rim pointing where the skills go.
 * arrowLength / arrowWidth are the BASE chevron; data/tuning/aim.json `arrowScale` scales both.
 */
export const AIM_RING = { radius: 1.2, width: 0.07, opacity: 0.85, arrowLength: 0.7, arrowWidth: 0.6, lift: 0.045 };

/** The arrow's angle on the floor (radians, atan2(z, x)) for an aim vector; the chevron and the skills read the same vector. */
export const aimAngle = (aim: { x: number; y: number }): number => Math.atan2(aim.y, aim.x);

/** Where the arrow's tip sits, relative to the ring's centre, for an aim vector. */
export function arrowTip(aim: { x: number; y: number }, scale = 1, radius = AIM_RING.radius): { x: number; z: number } {
  const a = aimAngle(aim);
  const length = AIM_RING.arrowLength * scale;
  return { x: Math.cos(a) * (radius + length * 0.5), z: Math.sin(a) * (radius + length * 0.5) };
}

/** The ring (in XY, laid on the floor by the group) and the chevron on its rim, pointing along +X before the group turns it. */
function build(scale: number): { ring: THREE.BufferGeometry; arrow: THREE.BufferGeometry } {
  const { radius, width } = AIM_RING;
  const arrowLength = AIM_RING.arrowLength * scale;
  const arrowWidth = AIM_RING.arrowWidth * scale;
  const ring = new THREE.RingGeometry(radius - width / 2, radius + width / 2, 64);
  // a chevron: tip outward, notch toward the ring, so it reads as a direction and not a blob; it starts just outside the rim, however big
  const r = radius + width / 2 + 0.04;
  const tip = r + arrowLength;
  const notch = r + arrowLength * 0.35;
  const h = arrowWidth / 2;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([r, h, 0, tip, 0, 0, notch, 0, 0, r, -h, 0, notch, 0, 0, tip, 0, 0], 3));
  return { ring, arrow: g };
}

/**
 * White ground circle with a direction arrow, hung under the combat root (so it shows in a run and in the town sandbox).
 * `update` places it each frame from the same aim vector the skills use.
 */
export class AimRing extends THREE.Group {
  private readonly arrow: THREE.Mesh;
  private readonly mats: THREE.MeshBasicMaterial[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];

  constructor(arrowScale = 1) {
    super();
    this.name = 'aimRing';
    this.visible = false;
    const { ring, arrow } = build(arrowScale);
    this.geos.push(ring, arrow);
    const mat = () => {
      // no tone mapping and no depth write: it must stay white on a dark floor and never fight the telegraphs under it
      const m = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: AIM_RING.opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      this.mats.push(m);
      return m;
    };
    const flat = new THREE.Mesh(ring, mat());
    flat.rotation.x = -Math.PI / 2;
    flat.renderOrder = 5;
    this.arrow = new THREE.Mesh(arrow, mat());
    this.arrow.rotation.x = -Math.PI / 2;
    this.arrow.renderOrder = 5;
    this.add(flat, this.arrow);
  }

  /** `aim` is the player's aim axis (x, z on the floor); `show` is false while dead or under a menu. */
  update(x: number, y: number, z: number, aim: { x: number; y: number }, show: boolean): void {
    this.visible = show;
    if (!show) return;
    this.position.set(x, y + AIM_RING.lift, z);
    // laid flat (rotation.x = -90 deg) the mesh's local +Y is world -Z, so a floor angle turns it by its negative about local Z
    this.arrow.rotation.set(-Math.PI / 2, 0, -aimAngle(aim));
  }

  /** the angle the arrow points at on the floor (atan2(z, x)); for tests and the debug read-out */
  get pointing(): number {
    const d = new THREE.Vector3(1, 0, 0).applyQuaternion(this.arrow.quaternion);
    return Math.atan2(d.z, d.x);
  }

  destroy(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
