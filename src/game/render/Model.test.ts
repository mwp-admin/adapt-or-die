// Models from data: every character builds, parts are named for the anim layer, germs differ by seed.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MODEL_PARTS } from '../../core/content/schema';
import { CONTENT } from '../testkit';
import { buildModel, PARTS } from './Model';

const build = (id: string, seed = 1) => {
  const def = CONTENT.characters.get(id)!;
  const into = new THREE.Group();
  const body = buildModel(def.model!, def.model!.radius, seed, into);
  return { def, into, body };
};
const names = (g: THREE.Object3D) => {
  const out: string[] = [];
  g.traverse((o) => o.name && out.push(o.name));
  return out;
};

describe('models', () => {
  it('has a builder for every part the schema allows', () => {
    expect(Object.keys(PARTS).sort()).toEqual([...MODEL_PARTS].sort());
  });

  it.each([...CONTENT.characters.keys()])('%s builds a body first, with finite vertices that stay near the collision radius', (id) => {
    const { def, into, body } = build(id);
    expect(into.children[0]).toBe(body);
    expect(body.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    const r = def.model!.radius;
    const pos = body.geometry.getAttribute('position');
    expect(pos.count).toBeGreaterThan(50);
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      expect(p.length(), id).toBeLessThan(r * 2.4);
    }
  });

  it('animatable parts are named nodes at the attach point with identity rotation, and the mesh hangs below them', () => {
    const chaser = build('chaser').into;
    const tail = chaser.getObjectByName('tail')!;
    expect(tail.quaternion.angleTo(new THREE.Quaternion())).toBe(0);
    expect(tail.children[0]).toBeDefined();
    expect(tail.position.z).toBeLessThan(0); // at the back
    expect(names(chaser).filter((n) => /^cilia_\d+$/.test(n))).toHaveLength(10);
    const spitter = names(build('spitter').into);
    expect(spitter).toContain('pore');
    expect(spitter.filter((n) => /^tentacle_\d+$/.test(n))).toHaveLength(5);
    expect(build('player').into.getObjectByName('nucleus')).toBeDefined();
    expect(names(build('bloater').into).filter((n) => /^bubble_\d+$/.test(n))).toHaveLength(9);
    for (const id of CONTENT.characters.keys()) {
      for (const n of build(id).into.children) if (n.name) expect(n.quaternion.angleTo(new THREE.Quaternion()), `${id}.${n.name}`).toBe(0);
    }
  });

  it('the player is a translucent membrane over a 3-lobed nucleus', () => {
    const { body, into } = build('player');
    const mat = body.material as THREE.MeshPhysicalMaterial;
    expect(mat).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(mat.transparent).toBe(true);
    expect(mat.opacity).toBeGreaterThan(0.6);
    expect(mat.opacity).toBeLessThan(0.95);
    expect(mat.sheen).toBeGreaterThan(0);
    expect(mat.clearcoat).toBeGreaterThan(0);
    const nucleus = (into.getObjectByName('nucleus')!.children[0]!.children[0] as THREE.Mesh).geometry;
    const one = new THREE.SphereGeometry(0.15, 16, 12).getAttribute('position').count;
    expect(nucleus.getAttribute('position').count).toBe(3 * one);
  });

  it('the same seed gives the same body, another seed another one (no two germs are perfect spheres)', () => {
    const pos = (seed: number) => Array.from(build('spitter', seed).body.geometry.getAttribute('position').array.slice(0, 90));
    expect(pos(3)).toEqual(pos(3));
    expect(pos(3)).not.toEqual(pos(4));
    const bumpy = build('spitter').body.geometry.getAttribute('position');
    const p = new THREE.Vector3();
    const radii = new Set<number>();
    for (let i = 0; i < bumpy.count; i++) radii.add(Math.round(p.fromBufferAttribute(bumpy, i).length() * 1000));
    expect(radii.size).toBeGreaterThan(20);
  });

  it('each germ has its own silhouette', () => {
    const size = (id: string) => {
      const box = build(id).body.geometry.boundingBox!;
      return box.getSize(new THREE.Vector3());
    };
    const chaser = size('chaser');
    expect(chaser.z).toBeGreaterThan(chaser.x * 1.7); // a capsule bacterium, longer than wide
    const brute = build('brute').body.geometry;
    const sphere = new THREE.SphereGeometry(0.6, 28, 20);
    expect(brute.getAttribute('position').count).not.toBe(sphere.getAttribute('position').count); // merged lobes, not a ball
    expect(build('shelled').into.children.some((c) => c instanceof THREE.Group && !c.name)).toBe(true); // the shell
  });
});
