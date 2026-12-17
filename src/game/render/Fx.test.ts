import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Character } from '../../core';
import { Fx } from './Fx';

function body() {
  const view = new THREE.Group();
  view.add(new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshStandardMaterial()));
  const ch = {} as Character; // Fx only uses it as a key
  return { view, ch };
}

describe('Fx revive', () => {
  it('binding again after a pop puts the body back (restart showed an invisible cell)', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, ch } = body();
    fx.bind(ch, view);
    fx.play('pop', ch, { duration: 0.25 });
    fx.update(0.5);
    expect(view.scale.x).toBeLessThan(0.01);
    fx.bind(ch, view);
    expect(view.scale.x).toBe(1);
  });
  it('clears a leftover glow on revive', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, ch } = body();
    fx.bind(ch, view);
    fx.setCharge(ch, 1);
    fx.bind(ch, view);
    const m = (view.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(m.emissiveIntensity).toBe(0);
    expect(view.scale.x).toBe(1);
  });
});

describe('Fx gibs', () => {
  it('a kill throws chunks and goo, leaves stains, and cleans everything up', () => {
    const scene = new THREE.Scene();
    const fx = new Fx(scene);
    const { view, ch } = body();
    scene.add(view);
    fx.bind(ch, view);
    const before = scene.children.length;
    fx.play('gibs', ch, {});
    expect(scene.children.length).toBeGreaterThan(before + 10);
    for (let i = 0; i < 60; i++) fx.update(0.1); // 6 s: past chunks, drops and stain life
    expect(scene.children.length).toBe(before);
  });
});
