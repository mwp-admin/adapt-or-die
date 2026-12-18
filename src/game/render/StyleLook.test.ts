import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readDataDir } from '../../core/content/readDataDir';
import { Scene, Style } from '../../core/content/schema';
import { applyLook, initStyle, paletteHue, skipInk, styleName, styledScene } from './StyleLook';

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
    const u = { thr: { value: new THREE.Vector3() }, lvl: { value: new THREE.Vector4() }, soften: { value: 0 }, keep: { value: 0 }, black: { value: 0 }, shade: { value: new THREE.Color() }, pal: { value: Array.from({ length: 12 }, () => new THREE.Vector3()) }, palCount: { value: 0 }, pull: { value: 0 }, sat: { value: 0 }, inkPx: { value: 0 }, inkColor: { value: new THREE.Color() }, inkDepth: { value: 0 }, inkHue: { value: 0 }, inkStrength: { value: 0 }, htSize: { value: 0 }, htCos: { value: 0 }, htSin: { value: 0 }, htStrength: { value: 0 } };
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

describe('per-model ink opt-out', () => {
  const model = (): { root: THREE.Group; mat: THREE.MeshStandardMaterial } => {
    const mat = new THREE.MeshStandardMaterial();
    const root = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
    return { root, mat };
  };
  it('does nothing without ?style=', () => {
    initStyle(() => style, '');
    const { root, mat } = model();
    expect(skipInk(root, 'knight_meshy')).toBe(false);
    expect(mat.customProgramCacheKey()).not.toBe('inkskip');
  });
  it('marks the materials of a listed model, and only that', () => {
    initStyle(() => style, '?style=b1');
    expect(style.b1.outline.skip).toContain('knight_meshy');
    const other = model();
    expect(skipInk(other.root, 'germ_unlisted')).toBe(false);
    const { root, mat } = model();
    expect(skipInk(root, 'knight_meshy')).toBe(true);
    const shader = { fragmentShader: '#include <opaque_fragment>' } as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.fragmentShader).toContain('gl_FragColor.a = 0.5');
    expect(skipInk(root, 'knight_meshy')).toBe(true); // a second call does not stack the patch
    const again = { fragmentShader: '#include <opaque_fragment>' } as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(again, {} as THREE.WebGLRenderer);
    expect(again.fragmentShader.match(/gl_FragColor\.a/g)).toHaveLength(1);
  });
});
