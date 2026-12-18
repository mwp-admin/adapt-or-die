// The knight's soles sit on the floor: its body is the GLB fitted and centred on the body sphere (Model.ts instantiate), so player.json
// glb.offset has to lift it by half its height. Sampled over every clip of the file, on the skinned bones, without a GPU.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';
import { PLAYER } from '../testkit';

async function loadKnight(): Promise<{ scene: THREE.Group; clips: THREE.AnimationClip[] }> {
  const b = readFileSync(`public/${PLAYER.model!.glb!.file}`);
  // no GPU or image decoder here: drop the textures from the JSON chunk (padded back to its length), the pose does not need them
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString('utf8')) as Record<string, unknown>;
  delete json.textures;
  delete json.images;
  delete json.samplers;
  json.materials = [{}];
  const text = Buffer.from(JSON.stringify(json).padEnd(len, ' '), 'utf8');
  const fixed = Buffer.from(b);
  text.copy(fixed, 20);
  const buf = fixed.buffer.slice(fixed.byteOffset, fixed.byteOffset + fixed.byteLength) as ArrayBuffer;
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, '');
  return { scene: gltf.scene, clips: gltf.animations };
}

/** lowest world y of the skinned mesh after posing, in game units, with the body at the floor (y = 0) */
function lowest(scene: THREE.Group, size: THREE.Vector3, center: THREE.Vector3): number {
  const glb = PLAYER.model!.glb!;
  const r = PLAYER.model!.radius;
  const k = ((2 * r) / Math.max(size.x, size.y, size.z)) * glb.scale;
  const root = new THREE.Group();
  root.position.y = r; // the body sits on its sphere
  const fit = new THREE.Group();
  fit.scale.setScalar(k);
  fit.position.set(...glb.offset).multiplyScalar(r);
  scene.position.sub(center);
  fit.add(scene);
  root.add(fit);
  root.updateMatrixWorld(true);
  let min = Infinity;
  scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    o.skeleton.update();
    o.computeBoundingBox();
    min = Math.min(min, o.boundingBox.clone().applyMatrix4(o.matrixWorld).min.y);
  });
  return min;
}

/** a dive roll and a fall lie on the floor on purpose: their lowest point is the head or a hand, not a sole */
const LIES_DOWN = ['dash', 'die'];

describe('the knight stands on the floor', () => {
  it('idle and run: the soles are within 4 cm of y = 0 (10 cm in the run), and no other clip sinks more than 30 cm', async () => {
    const { scene, clips } = await loadKnight();
    const box = new THREE.Box3().setFromObject(scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const mixer = new THREE.AnimationMixer(scene);
    const rest = lowest(scene, size, center);
    expect(Math.abs(rest), 'bind pose').toBeLessThan(0.04);
    center.set(0, 0, 0); // the scene is centred now
    for (const c of clips) {
      mixer.stopAllAction();
      mixer.clipAction(c).play();
      let low = Infinity;
      for (let t = 0; t <= c.duration; t += c.duration / 12) {
        mixer.setTime(t);
        scene.updateMatrixWorld(true);
        low = Math.min(low, lowest(scene, size, center));
      }
      if (c.name === 'idle') expect(low, 'idle').toBeGreaterThan(-0.04);
      else if (c.name === 'run') expect(low, 'run').toBeGreaterThan(-0.1);
      else if (!LIES_DOWN.includes(c.name)) expect(low, c.name).toBeGreaterThan(-0.3);
    }
  });
});
