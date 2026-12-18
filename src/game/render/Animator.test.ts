import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { Animator } from './Animator';

const src = { facing: 0.4, vx: 1.2, vy: 0, vz: -0.6, grounded: true, state: null };

function make(seed: number): { anim: Animator; view: THREE.Group } {
  const view = new THREE.Group();
  const body = new THREE.Group();
  return { anim: new Animator(view, body, () => CONTENT.tuning.anim, undefined, 0.5, 4, seed, 'chaser'), view };
}

describe('Animator.reset', () => {
  it('a body that was hit and walked about animates like a new one with the same seed', () => {
    const fresh = make(0.4);
    const used = make(0.9);
    used.anim.hit({ x: 1, z: 0 }, 0.2, 1.6);
    for (let i = 0; i < 30; i++) used.anim.update(1 / 60, { ...src, vx: 3, state: null });
    used.anim.reset(0.4);
    for (let i = 0; i < 20; i++) {
      fresh.anim.update(1 / 60, src);
      used.anim.update(1 / 60, src);
    }
    const a = fresh.anim.root;
    const b = used.anim.root;
    expect(b.scale.toArray()).toEqual(a.scale.toArray());
    expect(b.rotation.toArray()).toEqual(a.rotation.toArray());
    expect(b.position.toArray()).toEqual(a.position.toArray());
  });
});
