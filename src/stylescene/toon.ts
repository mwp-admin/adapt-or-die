// B1 "clean cel" shading for the style bench: flat two-tone toon + a thin ink outline (inverted hull).
// Palette hexes are art/STYLE.md. Colours come out as the hex (no tone mapping, no env light).
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const PAL = {
  ink: 0x141018,
  paper: 0xf4f2ec,
  bone: 0xefe2c8,
  knightBlue: 0x2e8fd0,
  red: 0xe0303c,
  pink: 0xe0508a,
  deep: 0xb03070,
  magenta: 0xe0208c,
  yellow: 0xffee3a,
  cyan: 0x20b8e0,
  green: 0x8fd43a,
  vein: 0x5a2a8a,
  space: 0x1a0f22,
} as const;

let rampTex: THREE.DataTexture | null = null;
/** 5-step nearest ramp: the terminator sits at N.L = 0.2, so the lit side is flat and the shade side is flat. */
export function ramp(): THREE.DataTexture {
  if (!rampTex) {
    rampTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255, 255]), 5, 1, THREE.RedFormat);
    rampTex.minFilter = rampTex.magFilter = THREE.NearestFilter;
    rampTex.generateMipmaps = false;
    rampTex.needsUpdate = true;
  }
  return rampTex;
}

/** Light rig for `toon()`: shade side = 0.68 of the colour, lit side = 1.0. */
export function addToonLights(scene: THREE.Scene, sun = new THREE.Vector3(-3, 7, 5)): void {
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.68));
  const d = new THREE.DirectionalLight(0xffffff, Math.PI * 0.32);
  d.position.copy(sun);
  scene.add(d);
}

export function toon(color: number | THREE.Color, o: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp(), ...o });
}

export function flat(color: number | THREE.Color, o: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, ...o });
}

/** The same shape with smooth normals everywhere, so a hull grown along them stays closed over hard edges. */
export function hullGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = g.clone();
  for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'skinIndex' && k !== 'skinWeight') c.deleteAttribute(k);
  const m = mergeVertices(c, 1e-4);
  m.computeVertexNormals();
  return m;
}

/** Ink hull material: back faces pushed `width` (object units) along the normal. */
export function inkMaterial(width: number, color: number = PAL.ink): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normalize(normal) * ${width.toFixed(5)};`);
  };
  m.customProgramCacheKey = () => `ink${width}`;
  return m;
}

/**
 * Adds an ink outline to every mesh under `root` (a hull sibling per mesh). `world` is the line width in metres;
 * it is divided by the mesh's world scale so a scaled GLB gets the same line as a unit prop.
 */
export function outline(root: THREE.Object3D, world = 0.035, color: number = PAL.ink): void {
  root.updateWorldMatrix(true, true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !o.userData.ink) meshes.push(o as THREE.Mesh);
  });
  const wb = new THREE.Box3();
  const size = new THREE.Vector3();
  for (const m of meshes) {
    // object units per metre: the biggest side of the mesh as drawn (skinned meshes included) over its geometry's
    m.geometry.computeBoundingBox();
    const geoSide = Math.max(...m.geometry.boundingBox!.getSize(size).toArray());
    const worldSide = Math.max(...wb.setFromObject(m).getSize(size).toArray());
    const k = world * (geoSide / Math.max(1e-6, worldSide));
    const skinned = (m as THREE.SkinnedMesh).isSkinnedMesh;
    const geo = skinned ? m.geometry : hullGeometry(m.geometry);
    let hull: THREE.Mesh;
    if (skinned) {
      const sm = m as THREE.SkinnedMesh;
      hull = new THREE.SkinnedMesh(geo, inkMaterial(k, color));
      (hull as THREE.SkinnedMesh).bind(sm.skeleton, sm.bindMatrix);
    } else {
      hull = new THREE.Mesh(geo, inkMaterial(k, color));
    }
    hull.userData.ink = true;
    hull.frustumCulled = false;
    hull.position.copy(m.position);
    hull.quaternion.copy(m.quaternion);
    hull.scale.copy(m.scale);
    m.parent?.add(hull);
  }
}

/** Every material on `root` becomes a toon material with the same colour / map (a GLB's flat base colour keeps its texture). */
export function toToon(root: THREE.Object3D, tint?: number): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || o.userData.ink) return;
    const swap = (old: THREE.Material): THREE.Material => {
      const s = old as THREE.MeshStandardMaterial;
      return toon(tint ?? s.color ?? 0xffffff, { map: tint === undefined ? (s.map ?? null) : null, side: s.side });
    };
    m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    m.castShadow = m.receiveShadow = false;
  });
}
