import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { CharacterDef } from '../../core/content/schema';
import { CharacterWarmup } from './Warmup';

const def = (id: string, tags: string[] = [], model = true) => ({ id, tags, model: model ? {} : undefined }) as unknown as CharacterDef;

function host() {
  const scene = new THREE.Group();
  const log: string[] = [];
  const seen: THREE.Object3D[] = [];
  return {
    log,
    seen,
    scene,
    build: (d: CharacterDef) => {
      const g = new THREE.Group();
      g.name = d.id;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
      seen.push(g);
      return g;
    },
    render: () => log.push(scene.children.map((c) => c.name).join()),
  };
}

describe('CharacterWarmup', () => {
  it('draws one character per step, the boss last, and skips characters without a model', () => {
    const h = host();
    const w = new CharacterWarmup(h, [def('colossus', ['boss']), def('chaser'), def('ghost', [], false), def('brute')]);
    expect(w.pending).toBe(3);
    while (!w.done) w.step();
    expect(h.log).toEqual(['chaser', 'brute', 'colossus']);
  });

  it('takes each body back out of the scene but leaves its materials alive', () => {
    const h = host();
    const w = new CharacterWarmup(h, [def('chaser')]);
    let disposed = 0;
    w.step();
    const mesh = h.seen[0]!.children[0] as THREE.Mesh;
    (mesh.material as THREE.Material).addEventListener('dispose', () => disposed++);
    expect(h.scene.children).toHaveLength(0);
    expect(disposed).toBe(0);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.castShadow).toBe(true);
  });

  it('is a no-op once the queue is empty', () => {
    const h = host();
    const w = new CharacterWarmup(h, []);
    w.step();
    expect(h.log).toEqual([]);
    expect(w.done).toBe(true);
  });
});
