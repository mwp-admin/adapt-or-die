// How a flying projectile is drawn when its effect names a `look` (data/tuning/weaponfx.json `looks`): an arrow or the weapon's own mesh,
// pointing along its flight, instead of the default glowing ball.
import * as THREE from 'three';
import type { WeaponFxTuning } from '../../core/content/schema';
import { glbScene } from './Model';

type Look = WeaponFxTuning['looks'][string];

let arrow: THREE.BufferGeometry | null = null;

/** A slim shaft and a head, 1 m long, tip toward +Z (shared: never dispose it per arrow). */
export function arrowGeometry(): THREE.BufferGeometry {
  if (arrow) return arrow;
  const shaft = new THREE.CylinderGeometry(0.035, 0.035, 0.8, 6, 1).rotateX(Math.PI / 2).translate(0, 0, -0.1);
  const head = new THREE.ConeGeometry(0.11, 0.22, 6, 1).rotateX(Math.PI / 2).translate(0, 0, 0.4);
  const parts = [shaft, head];
  const pos: number[] = [];
  const index: number[] = [];
  for (const g of parts) {
    const base = pos.length / 3;
    pos.push(...(g.getAttribute('position').array as Float32Array));
    for (const i of g.getIndex()!.array) index.push(i + base);
  }
  arrow = new THREE.BufferGeometry();
  arrow.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  arrow.setIndex(index);
  arrow.userData.shared = true;
  return arrow;
}

/** The mesh for a projectile of this look, `color` the shot's colour. A look with a `model` that has not loaded draws as an arrow. */
export function buildProjectile(look: Look, color: string): THREE.Object3D {
  const src = look.model ? glbScene(look.model) : undefined;
  if (src) {
    const model = src.clone(true);
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.userData.shared = true;
      o.material = Array.isArray(o.material) ? o.material.map((m: THREE.Material) => m.clone()) : o.material.clone();
      o.frustumCulled = false;
    });
    // the model lies along +Y with its grip at the origin: centre it on the shot's position
    const holder = new THREE.Group();
    model.scale.setScalar(look.scale);
    model.position.y = -look.length * 0.5;
    holder.add(model);
    holder.rotation.order = 'YXZ';
    return holder;
  }
  const m = new THREE.Mesh(arrowGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1 + look.glow) }));
  m.scale.set(look.width / 0.22, look.width / 0.22, look.length);
  m.frustumCulled = false;
  return m;
}

/** Points the shot along its flight direction. */
export function aimProjectile(obj: THREE.Object3D, look: Look, dir: { x: number; z: number }): void {
  const yaw = Math.atan2(dir.x, dir.z);
  if (look.model && obj.children.length) obj.rotation.set(Math.PI / 2, yaw, 0); // +Y toward +Z, then yaw
  else obj.rotation.set(0, yaw, 0);
}

/** Frees what this one shot owns: its materials, and geometry unless it is shared. */
export function disposeProjectile(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (!o.geometry.userData.shared) o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
  });
}
