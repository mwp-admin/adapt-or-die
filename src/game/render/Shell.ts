import * as THREE from 'three';

const STEEL = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.25, metalness: 0.8, flatShading: true });
const RIDGE = new THREE.MeshStandardMaterial({ color: 0x5b636d, roughness: 0.4, metalness: 0.7 });

/**
 * A steel dome over the top and back of a germ (the face, +Z, stays open), with ridges, so "armored" reads at a glance.
 * Added for `model.shape: "shelled"`; the weakness itself is the character's `resist` data.
 */
export function buildShell(r: number): THREE.Group {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(r * 1.2, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), STEEL);
  g.add(dome);
  for (const [t, s] of [[0.35, 0.98], [0.65, 0.8]] as const) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.2 * Math.sin(Math.PI * 0.62 * t) * s, r * 0.06, 6, 20), RIDGE);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = r * 1.2 * Math.cos(Math.PI * 0.62 * t);
    g.add(ring);
  }
  // Tipped back so the open side is the face.
  g.rotation.x = -0.55;
  g.position.set(0, r * 1.02, -r * 0.1);
  return g;
}
