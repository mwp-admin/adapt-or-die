// The town's GLB buildings (Meshy, meshopt + webp): loaded, fitted to a footprint, given the wet clay look.
// A file that fails to load is logged and skipped: that spot keeps its block-out box.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export interface TownModel {
  /** origin on the ground, centred on x/z; scale it uniformly to grow it */
  root: THREE.Group;
  /** the scale that fits the footprint at level "full" */
  fit: number;
  /** the model's height at fit scale 1 (for label placement) */
  height: number;
  materials: THREE.MeshPhysicalMaterial[];
}

let loader: GLTFLoader | null = null;

/** Loads `file` and fits it: width `w` (x) and depth `d` (z) at most, standing on y = 0. `yaw` turns it about y first. */
export async function loadTownModel(file: string, w: number, d: number, base = import.meta.env.BASE_URL): Promise<TownModel | null> {
  loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  try {
    const gltf = await loader.loadAsync(base + file);
    const inner = gltf.scene;
    const box = new THREE.Box3().setFromObject(inner);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    inner.position.set(-c.x, -box.min.y, -c.z);
    const fit = Math.min(w / size.x, d / size.z);
    const root = new THREE.Group();
    root.add(inner);
    root.scale.setScalar(fit);
    const materials: THREE.MeshPhysicalMaterial[] = [];
    inner.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const from = o.material as THREE.MeshStandardMaterial;
      // wet clay: glossy, a little sheen, no metal; the texture carries the colour
      const m = new THREE.MeshPhysicalMaterial({ map: from.map, color: 0xffffff, roughness: 0.55, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.4, emissive: 0x000000 });
      if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
      o.material = m;
      materials.push(m);
    });
    return { root, fit, height: size.y, materials };
  } catch (e) {
    console.warn(`town model ${file} did not load, keeping the block-out:`, e);
    return null;
  }
}
