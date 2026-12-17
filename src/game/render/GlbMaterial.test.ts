// The wet-jelly look from data: every germ and the knight carry one, it chains with other shader hooks and respects the flash scale.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { applyGlbLook, driveCore, lookGlsl, type GlbLookUniforms } from './GlbMaterial';

const LOOK = { wet: 0.8, sheen: 0.4, rim: { power: 2, strength: 1.5 }, translucency: { strength: 0.4, power: 1.5 }, core: { strength: 0.5, sharpness: 2, hz: 0.55, depth: 0.45 } };

describe('glb material look', () => {
  it.each(['chaser', 'spitter', 'brute', 'bloater', 'shelled', 'lobber', 'player'])('%s has a material look in its data', (id) => {
    const m = CONTENT.characters.get(id)!.model!.glb!.material;
    expect(m, id).toBeDefined();
    expect(m!.wet).toBeGreaterThan(0);
  });

  it('writes only the parts the data names', () => {
    const glsl = lookGlsl({ wet: 0, sheen: 0, rim: { power: 2, strength: 1 } }, '#ff0000');
    expect(glsl).toContain('pow(edge');
    expect(glsl).not.toContain('glbTime');
    expect(glsl).not.toContain('48.0');
    expect(lookGlsl(LOOK, '#00ff00')).toContain('glbTime');
  });

  it('falls back to the character colour for unset colours', () => {
    expect(lookGlsl({ wet: 0, sheen: 0, rim: { power: 2, strength: 1 } }, '#ff0000')).toContain('vec3(1.000, 0.000, 0.000)');
    expect(lookGlsl({ wet: 0, sheen: 0, rim: { color: '#0000ff', power: 2, strength: 1 } }, '#ff0000')).toContain('vec3(0.000, 0.000, 1.000)');
  });

  it('upgrades gloss and sheen on a physical material and keeps the previous shader hook', () => {
    const mat = new THREE.MeshPhysicalMaterial();
    let prevRan = 0;
    mat.onBeforeCompile = () => void prevRan++;
    applyGlbLook(mat, LOOK, '#5be37a');
    expect(mat.clearcoat).toBeCloseTo(0.8);
    expect(mat.sheen).toBeCloseTo(0.4);
    const shader = { uniforms: {} as Record<string, unknown>, fragmentShader: 'uniform float rimScale;\n#include <emissivemap_fragment>\n' } as never as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(shader, null as never);
    expect(prevRan).toBe(1);
    expect(shader.fragmentShader.match(/uniform float rimScale;/g)).toHaveLength(1);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += glow * rimScale');
    expect(Object.keys(shader.uniforms)).toEqual(expect.arrayContaining(['glbTime', 'glbPulse', 'glbDriven', 'rimScale']));
    expect(mat.customProgramCacheKey()).toContain('glb');
  });

  it('shares the flash scale with the rim, and the breathe can drive the core', () => {
    const mat = new THREE.MeshPhysicalMaterial();
    const rimScale = { value: 1 };
    mat.userData.rimScale = rimScale;
    applyGlbLook(mat, LOOK, '#5be37a');
    const u = mat.userData.glbLook as GlbLookUniforms;
    expect(u.scale).toBe(rimScale);
    const root = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    driveCore(root, 0.9);
    expect(u.driven.value).toBe(1);
    expect(u.pulse.value).toBeCloseTo(0.9);
    driveCore(root, null);
    expect(u.driven.value).toBe(0);
  });
});
