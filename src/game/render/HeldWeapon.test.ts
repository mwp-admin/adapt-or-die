import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../weapons';
import { clearGlbs, registerGlb } from './Model';
import { HeldWeapon } from './HeldWeapon';

/** a rig in centimetres like the knight's: root > armature (scale 0.01) > hand */
function rig() {
  const root = new THREE.Group();
  const armature = new THREE.Group();
  armature.scale.setScalar(0.01);
  const hand = new THREE.Object3D();
  hand.name = 'RightHand';
  armature.add(hand);
  root.add(armature);
  return { root, hand };
}

function weaponMesh(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.1), new THREE.MeshStandardMaterial()));
  return g;
}

describe('HeldWeapon', () => {
  it('parents a weapon to the hand bone, in metres whatever the rig scale, and swaps it', () => {
    clearGlbs();
    registerGlb('models/weapon_a.glb', weaponMesh());
    registerGlb('models/weapon_b.glb', weaponMesh());
    const { root, hand } = rig();
    const held = new HeldWeapon(root, 'RightHand');
    held.set({ file: 'models/weapon_a.glb', pos: [0, 0.1, 0], rot: [0, 0, 0], scale: 1 });
    root.updateMatrixWorld(true);
    expect(held.current!.parent).toBe(hand);
    const box = new THREE.Box3().setFromObject(held.current!);
    expect(box.getSize(new THREE.Vector3()).y).toBeCloseTo(1, 3);
    const a = held.current;
    held.set({ file: 'models/weapon_b.glb', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 });
    expect(a!.parent).toBeNull();
    expect(hand.children).toHaveLength(1);
    held.set(undefined);
    expect(hand.children).toHaveLength(0);
    clearGlbs();
  });

  it('shows nothing on a body without that bone, or for a file that has not loaded', () => {
    clearGlbs();
    registerGlb('models/weapon_a.glb', weaponMesh());
    const { root } = rig();
    const none = new HeldWeapon(root, 'hand.r');
    none.set({ file: 'models/weapon_a.glb', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 });
    expect(none.current).toBeNull();
    const held = new HeldWeapon(root, 'RightHand');
    held.set({ file: 'models/missing.glb', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 });
    expect(held.current).toBeNull();
    clearGlbs();
  });

  it('two bodies get their own materials from one loaded weapon', () => {
    clearGlbs();
    registerGlb('models/weapon_a.glb', weaponMesh());
    const one = new HeldWeapon(rig().root, 'RightHand');
    const two = new HeldWeapon(rig().root, 'RightHand');
    const def = { file: 'models/weapon_a.glb', pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number], scale: 1 };
    one.set(def);
    two.set(def);
    const mat = (w: HeldWeapon) => (w.current!.children[0] as THREE.Mesh).material;
    expect(mat(one)).not.toBe(mat(two));
    clearGlbs();
  });

  it('every weapon has a mesh to hold', () => {
    for (const w of WEAPONS) expect(w.held, w.id).toBeDefined();
  });
});
