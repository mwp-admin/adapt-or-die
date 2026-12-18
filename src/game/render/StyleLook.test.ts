import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readDataDir } from '../../core/content/readDataDir';
import { Scene, Style } from '../../core/content/schema';
import { applyLook, paletteHue, styleName, styledScene } from './StyleLook';

const data = readDataDir('data');
const style = Style.parse(data['tuning/style.json']);
const scene = Scene.parse(data['tuning/scene.json']);

describe('?style=', () => {
  it('names only styles the data knows', () => {
    expect(styleName('?style=b1', ['b1'])).toBe('b1');
    expect(styleName('?style=nope', ['b1'])).toBeNull();
    expect(styleName('?autostart', ['b1'])).toBeNull();
  });
});

describe('style scene overrides', () => {
  it('leaves the plain look alone and caches the styled one', () => {
    expect(styledScene(scene, null)).toBe(scene);
    const a = styledScene(scene, style.b1);
    expect(styledScene(scene, style.b1)).toBe(a);
    expect(a.fog.color).toBe(style.b1.scene.fog.color);
    expect(a.lights.back.intensity).toBe(style.b1.scene.back);
    expect(a.lights.key.position).toEqual(scene.lights.key.position);
    expect(a.floor.texture).toBeUndefined();
  });
});

describe('style pass uniforms', () => {
  it('turns the data into shader numbers', () => {
    const u = { thr: { value: new THREE.Vector3() }, lvl: { value: new THREE.Vector4() }, soften: { value: 0 }, pal: { value: Array.from({ length: 12 }, () => new THREE.Vector3()) }, palCount: { value: 0 }, pull: { value: 0 }, sat: { value: 0 }, inkPx: { value: 0 }, inkColor: { value: new THREE.Color() }, inkDepth: { value: 0 }, inkHue: { value: 0 }, inkStrength: { value: 0 }, htSize: { value: 0 }, htCos: { value: 0 }, htSin: { value: 0 }, htStrength: { value: 0 } };
    applyLook(u as never, style.b1);
    expect(u.thr.value.z).toBeGreaterThan(1e8); // two thresholds: the third band edge is out of reach
    expect(u.lvl.value.w).toBe(u.lvl.value.z); // three levels: the fourth repeats the last
    expect(u.palCount.value).toBe(style.b1.palette.colors.length);
    expect(u.inkPx.value).toBe(style.b1.outline.px);
  });
  it('matches palette colours by hue at full brightness', () => {
    const v = paletteHue('#18b6f0');
    expect(Math.max(v.x, v.y, v.z)).toBeCloseTo(1, 5);
  });
});
