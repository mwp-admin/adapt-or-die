import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { Animator } from './Animator';
import { JellyState } from './Jelly';
import { PoseSolver, resolveJelly, type AnimFrame } from './animPose';

const cfg = CONTENT.tuning.anim;
const REST: AnimFrame = { lx: 0, lz: 0, vy: 0, grounded: true, state: null, radius: 0.5 };

/** a 1 x 1 x 1 body of radius 0.5: its feet at the origin */
function body(): { frame: THREE.Group; cell: THREE.Mesh } {
  const frame = new THREE.Group();
  const cell = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial());
  frame.add(cell);
  return { frame, cell };
}

describe('jelly data', () => {
  it('every germ has its own soft body, and every entry resolves against the schema', () => {
    const germs = [...CONTENT.characters.values()].filter((c) => c.team === 'germ');
    expect(germs.length).toBeGreaterThanOrEqual(6);
    for (const g of germs) expect(resolveJelly(cfg, g.id), g.id).not.toBeNull();
    for (const id of Object.keys(cfg.jelly.germs)) expect(() => resolveJelly(cfg, id), id).not.toThrow();
  });
  it('a germ overrides single numbers of the default, the rest are inherited', () => {
    const brute = resolveJelly(cfg, 'brute')!;
    expect(brute.wobble.amount).not.toBe(cfg.jelly.default.wobble.amount);
    expect(brute.wobble.wave).toBe(cfg.jelly.default.wobble.wave);
  });
  it('the player has none', () => {
    expect(resolveJelly(cfg, 'player')).toBeNull();
  });
  it('a typo in an entry is an error, not a silent no-op', () => {
    const bad = { ...cfg, jelly: { ...cfg.jelly, germs: { x: { wobble: { amout: 1 } } } } };
    expect(() => resolveJelly(bad, 'x')).toThrow(/anim.jelly.germs.x/);
  });
});

describe('the deform', () => {
  it('goes into the vertex shader of every material, after the rim hook', () => {
    const { frame, cell } = body();
    const mat = cell.material as THREE.MeshStandardMaterial;
    let rim = 0;
    mat.onBeforeCompile = () => void rim++;
    new JellyState(0.3).bind(cell, frame, 0.5);
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <begin_vertex>\n', fragmentShader: '' };
    mat.onBeforeCompile(shader as never, null as never);
    expect(rim).toBe(1);
    expect(shader.vertexShader).toContain('jToBody');
    expect(shader.vertexShader.indexOf('transformed +=')).toBeGreaterThan(shader.vertexShader.indexOf('#include <begin_vertex>'));
    for (const u of ['jToBody', 'jFromBody', 'jBox', 'jBreath', 'jWob', 'jDrag', 'jMove', 'jTell', 'jHit', 'jSway']) expect(shader.uniforms[u], u).toBeDefined();
    expect(mat.customProgramCacheKey()).toContain('jelly');
  });
  it('measures the body in its own frame: height and reach', () => {
    const { frame, cell } = body();
    frame.position.set(5, 0, 5);
    frame.rotation.y = 1;
    new JellyState(0).bind(cell, frame, 0.5);
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <begin_vertex>', fragmentShader: '' };
    (cell.material as THREE.Material).onBeforeCompile(shader as never, null as never);
    const box = shader.uniforms.jBox!.value as THREE.Vector4;
    expect(box.x).toBeCloseTo(0, 5); // feet
    expect(box.y).toBeCloseTo(1, 5); // height
    expect(box.z).toBeCloseTo(0.5, 5); // reach
    expect(box.w).toBeCloseTo(0.5, 5); // radius
  });
  it('a body standing still still moves: the breath and the wobble change from frame to frame', () => {
    const j = new JellyState(0.2);
    const pose = new PoseSolver(0.2).step(0, cfg, REST);
    const c = resolveJelly(cfg, 'chaser')!;
    const breath: number[] = [];
    const wob: number[] = [];
    for (let i = 0; i < 240; i++) {
      j.step(1 / 60, c, { lx: 0, lz: 0 }, pose);
      breath.push(j.uniforms.jBreath.value);
      wob.push(j.uniforms.jWob.value.y);
    }
    expect(Math.max(...breath) - Math.min(...breath)).toBeGreaterThan(c.breath.amount * 1.5);
    expect(new Set(wob.map((x) => x.toFixed(2))).size).toBeGreaterThan(100);
    expect(j.uniforms.jTell.value.x).toBe(0);
  });
  it('a crowd does not breathe in step', () => {
    const c = resolveJelly(cfg, 'chaser')!;
    const pose = new PoseSolver(0).step(0, cfg, REST);
    const a = new JellyState(0.1);
    const b = new JellyState(0.6);
    a.step(0.5, c, { lx: 0, lz: 0 }, pose);
    b.step(0.5, c, { lx: 0, lz: 0 }, pose);
    expect(a.uniforms.jBreath.value).not.toBeCloseTo(b.uniforms.jBreath.value, 3);
  });
  it('starting throws the top back, stopping swings it forward', () => {
    const c = resolveJelly(cfg, 'chaser')!;
    const j = new JellyState(0);
    const pose = new PoseSolver(0).step(0, cfg, REST);
    j.step(1 / 60, c, { lx: 0, lz: 1 }, pose);
    expect(j.uniforms.jDrag.value.y).toBeGreaterThan(0); // dq -= drag: the top goes back
    for (let i = 0; i < 180; i++) j.step(1 / 60, c, { lx: 0, lz: 1 }, pose);
    let min = 9;
    for (let i = 0; i < 60; i++) {
      j.step(1 / 60, c, { lx: 0, lz: 0 }, pose);
      min = Math.min(min, j.uniforms.jDrag.value.y);
    }
    expect(min).toBeLessThan(0);
    expect(j.uniforms.jMove.value.z).toBeLessThan(c.move.stretch + 1e-6);
  });
  it('a wind-up swells and then shivers, on the same progress the floor wedge uses', () => {
    const c = resolveJelly(cfg, 'brute')!;
    const s = new PoseSolver(0);
    const j = new JellyState(0);
    const at = (progress: number) => {
      let p = s.step(0, cfg, { ...REST, state: { name: 'windup', progress } });
      for (let i = 0; i < 30; i++) p = s.step(1 / 60, cfg, { ...REST, state: { name: 'windup', progress } });
      j.step(1 / 60, c, { lx: 0, lz: 0 }, p);
      return { swell: j.uniforms.jTell.value.x, shiver: j.uniforms.jTell.value.y };
    };
    const early = at(0.15);
    const late = at(0.9);
    expect(late.swell).toBeGreaterThan(early.swell);
    expect(late.swell).toBeGreaterThan(c.tell.swell * 0.8);
    expect(early.shiver).toBe(0);
    expect(late.shiver).toBeGreaterThan(0);
  });
  it('a hit shoves along the blow and rings out', () => {
    const c = resolveJelly(cfg, 'bloater')!;
    const s = new PoseSolver(0);
    const j = new JellyState(0);
    s.hit(cfg, 1, 0, 1);
    let p = s.step(1 / 60, cfg, REST);
    j.step(1 / 60, c, { lx: 0, lz: 0 }, p);
    expect(j.uniforms.jHit.value.x).toBeGreaterThan(0);
    expect(Math.abs(j.uniforms.jHit.value.y)).toBeLessThan(Math.abs(j.uniforms.jHit.value.x));
    for (let i = 0; i < 300; i++) {
      p = s.step(1 / 60, cfg, REST);
      j.step(1 / 60, c, { lx: 0, lz: 0 }, p);
    }
    expect(Math.hypot(j.uniforms.jHit.value.x, j.uniforms.jHit.value.y)).toBeLessThan(0.01);
  });
});

describe('Animator', () => {
  it('gives a germ a soft body and the player none', () => {
    for (const [id, want] of [['chaser', true], ['player', false]] as const) {
      const view = new THREE.Group();
      const inner = new THREE.Group();
      const a = new Animator(view, inner, () => cfg, undefined, 0.5, 4, 0.2, id);
      const cell = new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshStandardMaterial());
      cell.position.y = 0.5;
      inner.add(cell);
      a.bindJelly(cell);
      expect(a.softBody !== null).toBe(want);
      a.update(1 / 60, { facing: 0, vx: 0, vy: 0, vz: 0, grounded: true, state: null });
      if (want) expect(a.softBody!.last).not.toBeNull();
    }
  });
});
