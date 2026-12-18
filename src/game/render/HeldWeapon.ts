// The weapon in the knight's hand: a small GLB (weapon `held`) parented to the body's hand bone, swapped when the weapon changes.
// It rides the bone, so every clip carries it; a body whose file has no such bone (the old knight has its sword in the mesh) shows none.
import * as THREE from 'three';
import type { HeldDef } from '../../meta/schema';
import { glbScene } from './Model';

export class HeldWeapon {
  private readonly bone: THREE.Object3D | null;
  /** 1 / the bone's scale inside the clip root: the rig is in centimetres, a weapon is in metres */
  private readonly unit: number;
  private mesh: THREE.Object3D | null = null;
  /** the mesh as `set` placed it: a pose is an offset from this */
  private base = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: 1 };
  /** the mesh's own length in metres, grip (origin) to tip: where a trail's tip is */
  private tipY = 1;
  private readonly tmp = new THREE.Vector3();

  constructor(root: THREE.Object3D, bone: string | undefined) {
    this.bone = (bone && root.getObjectByName(bone)) || null;
    let s = 1;
    for (let o = this.bone; o && o !== root; o = o.parent) s *= o.scale.x;
    this.unit = 1 / s;
  }

  /** the weapon now held (undefined: empty hands, or its file has not loaded) */
  set(held: HeldDef | undefined): void {
    if (this.mesh) {
      this.mesh.removeFromParent();
      for (const m of this.materials(this.mesh)) m.dispose();
      this.mesh = null;
    }
    const src = held && glbScene(held.file);
    if (!this.bone || !held || !src) return;
    const mesh = src.clone(true);
    mesh.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.userData.shared = true;
      o.material = Array.isArray(o.material) ? o.material.map((m: THREE.Material) => m.clone()) : o.material.clone();
      o.frustumCulled = false;
    });
    mesh.position.set(...held.pos).multiplyScalar(this.unit);
    mesh.rotation.order = 'YXZ'; // pitch the grip about the hand's x, then turn it about y
    mesh.rotation.set(...(held.rot.map((d) => THREE.MathUtils.degToRad(d)) as [number, number, number]));
    mesh.scale.setScalar(this.unit * held.scale);
    this.bone.add(mesh);
    this.mesh = mesh;
    this.base.pos.copy(mesh.position);
    this.base.quat.copy(mesh.quaternion);
    this.base.scale = mesh.scale.x;
    this.tipY = Math.max(0.1, new THREE.Box3().setFromObject(src).max.y * held.scale);
  }

  /** where the tip is, in metres from the grip (the mesh's longest reach along its own axis) */
  get length(): number {
    return this.tipY;
  }

  /** a point `frac` of the way from the grip to the tip (1 = tip), in world space; null with empty hands */
  point(frac: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const m = this.mesh;
    if (!m) return null;
    m.updateWorldMatrix(true, false);
    // the mesh is `unit * scale` big in its parent's frame; its own axis is in metres, so ask for the point in mesh units
    return out.set(0, (this.tipY / (this.base.scale / this.unit)) * frac, 0).applyMatrix4(m.matrixWorld);
  }

  /** the weapon's own axis (grip to tip) in world space */
  axis(out = new THREE.Vector3()): THREE.Vector3 | null {
    const m = this.mesh;
    if (!m) return null;
    m.updateWorldMatrix(true, false);
    return out.set(0, 1, 0).transformDirection(m.matrixWorld);
  }

  /**
   * Throws the weapon about: `along` metres along its own axis, `shift` a world-space offset in metres (the aim), `spin` degrees
   * about its axis, `pop` a share bigger. All zero puts it back where `set` placed it.
   */
  pose(along: number, shift: { x: number; z: number }, spin: number, pop: number): void {
    const m = this.mesh;
    const parent = this.bone;
    if (!m || !parent) return;
    const axis = this.axis(this.tmp);
    parent.updateWorldMatrix(true, false);
    const here = m.getWorldPosition(new THREE.Vector3());
    const d = new THREE.Vector3(axis!.x * along + shift.x, axis!.y * along, axis!.z * along + shift.z);
    const from = parent.worldToLocal(here.clone());
    const to = parent.worldToLocal(here.add(d));
    // the base placement plus the offset the pose asks for, as the bone sees it
    m.position.copy(this.base.pos).add(to.sub(from));
    m.quaternion.copy(this.base.quat).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(spin)));
    m.scale.setScalar(this.base.scale * (1 + pop));
  }

  /** shown or hidden (a thrown harpoon leaves the hand) */
  show(on: boolean): void {
    if (this.mesh) this.mesh.visible = on;
  }

  /** an emissive wash 0..1 in `color` over the whole weapon: a wind-up charging */
  glow(color: THREE.Color, k: number): void {
    if (!this.mesh) return;
    for (const m of this.materials(this.mesh)) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std.emissive) continue;
      std.emissive.copy(color);
      std.emissiveIntensity = k * 1.6;
    }
  }

  /** what is in the hand now (tests) */
  get current(): THREE.Object3D | null {
    return this.mesh;
  }

  private materials(root: THREE.Object3D): THREE.Material[] {
    const out: THREE.Material[] = [];
    root.traverse((o) => o instanceof THREE.Mesh && out.push(...(Array.isArray(o.material) ? o.material : [o.material])));
    return out;
  }
}
