import * as THREE from 'three';

// Metal with no environment map renders near-black from the top-down camera, so this is a light, low-metalness steel.
// Materials are per germ: Fx tints a bound body's materials on a hit, which must not flash every shell.
const steel = () => new THREE.MeshStandardMaterial({ color: 0xd6dee8, roughness: 0.3, metalness: 0.2, flatShading: true });
const ridge = () => new THREE.MeshStandardMaterial({ color: 0x8793a3, roughness: 0.4, metalness: 0.3 });

/** dome radius relative to the body: big enough to read as a cap from camera distance ~19 */
const R = 1.4;

/**
 * A steel dome over the top and back of a germ (the face, +Z, stays open), with ridges, so "armored" reads at a glance.
 * Added for `model.shape: "shelled"`; the weakness itself is the character's `resist` data.
 */
export function buildShell(r: number): THREE.Group {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(r * R, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), steel());
  g.add(dome);
  for (const [t, s] of [[0.35, 0.98], [0.65, 0.8]] as const) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * R * Math.sin(Math.PI * 0.62 * t) * s, r * 0.09, 6, 20), ridge());
    ring.rotation.x = Math.PI / 2;
    ring.position.y = r * R * Math.cos(Math.PI * 0.62 * t);
    g.add(ring);
  }
  // Tipped back so the open side is the face.
  g.rotation.x = -0.55;
  g.position.set(0, r * 1.02, -r * 0.1);
  return g;
}
