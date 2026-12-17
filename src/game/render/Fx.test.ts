import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('Fx hit flash on a translucent membrane', () => {
  const membrane = () => {
    const view = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: '#7fe8ff', transparent: true, opacity: 0.8 });
    view.add(new THREE.Mesh(new THREE.SphereGeometry(1), mat));
    return { view, mat, ch: {} as Character };
  };
  const hit = { amount: 10, dir: { x: 1, z: 0 }, quiet: false };
  // the floating damage number draws on a canvas, which the node test env doesn't have
  beforeEach(() => {
    const g2d = new Proxy({}, { get: () => () => {}, set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => g2d }) });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('the player flashes hot and goes opaque, then the opacity comes back', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, mat, ch } = membrane();
    fx.bind(ch, view);
    fx.hit(ch, { ...hit, onPlayer: true });
    fx.update(0.01);
    expect(mat.emissive.r).toBeGreaterThan(mat.emissive.b); // warm, not white-on-white
    expect(mat.emissiveIntensity).toBeGreaterThan(1);
    expect(mat.opacity).toBeGreaterThan(0.95);
    fx.update(0.5);
    expect(mat.emissiveIntensity).toBe(0);
    expect(mat.opacity).toBeCloseTo(0.8);
  });
  it('overlapping hits do not leave the membrane more opaque', () => {
    const fx = new Fx(new THREE.Scene());
    const { view, mat, ch } = membrane();
    fx.bind(ch, view);
    fx.hit(ch, { ...hit, onPlayer: true });
    fx.update(0.1);
    fx.hit(ch, { ...hit, onPlayer: true });
    fx.update(1);
    expect(mat.opacity).toBeCloseTo(0.8);
  });
});
