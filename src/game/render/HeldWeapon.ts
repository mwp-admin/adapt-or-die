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
