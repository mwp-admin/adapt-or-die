import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../weapons';
import { TUNING } from '../../core/content/schema';
import { CONTENT, stateNames } from '../testkit';
import weaponfxJson from '../../../data/tuning/weaponfx.json';
import particlesJson from '../../../data/tuning/particles.json';
import smearJson from '../../../data/tuning/smear.json';
import sfxJson from '../../../data/tuning/sfx.json';
import { clearGlbs, registerGlb } from './Model';
import { HeldWeapon } from './HeldWeapon';
import { inWindow, pointAtReach, Spring, swingRadius, WeaponFx, type WeaponFrame } from './WeaponFx';
import { WeaponTrail } from './WeaponTrail';

const tuning = TUNING.weaponfx.parse(weaponfxJson);

function rig() {
  const root = new THREE.Group();
  const armature = new THREE.Group();
  armature.scale.setScalar(0.01);
  const hand = new THREE.Object3D();
  hand.name = 'RightHand';
  armature.add(hand);
  root.add(armature);
  return root;
}

/** a 1 m stick with its grip at the origin, like the weapon GLBs */
function held(): HeldWeapon {
  clearGlbs();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial()));
  registerGlb('models/weapon_x.glb', g);
  const root = rig();
  const w = new HeldWeapon(root, 'RightHand');
  w.set({ file: 'models/weapon_x.glb', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 });
  root.updateMatrixWorld(true);
  return w;
}

const view = new THREE.Vector3(0, 1, 1).normalize();

describe('data/tuning/weaponfx.json', () => {
  const skills = CONTENT.skills as unknown as Map<string, { states: { name: string; effects?: { type: string; look?: string }[] }[] }>;
  const recipes = new Set([...Object.keys(particlesJson.recipes), ...Object.keys(tuning.recipes)]);
  const samples = new Set(Object.keys(sfxJson.samples).concat(Object.keys(sfxJson.presets)));

  it('names real skills, real states, real trails and real recipes', () => {
    for (const [id, fx] of Object.entries(tuning.skills)) {
      const def = skills.get(id);
      expect(def, `skill ${id}`).toBeDefined();
      const states = new Set(stateNames(id)); // the skill's own, and the ones a weapon mastery adds
      const named = [
        ...(fx.windows ?? []).map((w) => w[0]),
        ...Object.keys(fx.along ?? {}),
        ...Object.keys(fx.push ?? {}),
        ...Object.keys(fx.glow ?? {}),
        ...(fx.hide ?? []),
        ...(fx.nock ? [fx.nock.state] : []),
        ...Object.keys(fx.emit ?? {}),
        ...Object.keys(fx.sfx ?? {}),
      ];
      for (const s of named) expect(states.has(s), `${id}: state ${s}`).toBe(true);
      if (fx.trail) expect(tuning.trails[fx.trail], `${id}: trail ${fx.trail}`).toBeDefined();
      for (const r of Object.values(fx.emit ?? {})) expect(recipes.has(r), `${id}: recipe ${r}`).toBe(true);
      for (const n of Object.values(fx.sfx ?? {})) expect(samples.has(n), `${id}: sfx ${n}`).toBe(true);
    }
  });

  it('gives every weapon attack a feel entry', () => {
    for (const w of WEAPONS) for (const id of [...w.combo, w.hold, w.secondary, w.secondaryHold]) if (id) expect(tuning.skills[id], `${w.id}: ${id}`).toBeDefined();
  });

  it('every projectile `look` and every impact recipe exists', () => {
    for (const [id, def] of skills) for (const s of def.states) for (const e of s.effects ?? []) if (e.look) expect(tuning.looks[e.look], `${id}: look ${e.look}`).toBeDefined();
    expect(recipes.has(tuning.impact.recipe)).toBe(true);
    expect(recipes.has(tuning.impact.minRecipe ?? tuning.impact.recipe)).toBe(true);
    expect(recipes.has(tuning.flourish.ring ?? tuning.impact.recipe)).toBe(true);
    expect(samples.has(tuning.flourish.sfx ?? 'hit')).toBe(true);
  });

  it('thrust swings have a smear look, so a spear stab is not a flat red wedge', () => {
    for (const n of ['thrust', 'thrust_heavy', 'thrust_finisher']) expect(Object.keys(smearJson.styles)).toContain(n);
  });
});

describe('inWindow', () => {
  const windows: [string, number, number][] = [['windup', 0.4, 1], ['strike', 0, 1]];
  it('is live in the named state between its shares, and only there', () => {
    expect(inWindow(windows, 'windup', 0.2)).toBe(false);
    expect(inWindow(windows, 'windup', 0.7)).toBe(true);
    expect(inWindow(windows, 'strike', 0)).toBe(true);
    expect(inWindow(windows, 'recover', 0.5)).toBe(false);
    expect(inWindow(undefined, 'strike', 0.5)).toBe(false);
  });
});

describe('Spring', () => {
  it('settles on its target, overshooting first when it is lightly damped, and survives a slow frame', () => {
    const s = new Spring();
    let peak = 0;
    for (let i = 0; i < 120; i++) peak = Math.max(peak, s.step(1, 14, 0.4, 1 / 60));
    expect(peak).toBeGreaterThan(1);
    expect(s.x).toBeCloseTo(1, 2);
    const slow = new Spring();
    slow.step(1, 14, 0.55, 0.5);
    expect(Number.isFinite(slow.x)).toBe(true);
    expect(Math.abs(slow.x - 1)).toBeLessThan(0.5);
  });
});

describe('HeldWeapon pose', () => {
  it('moves along its axis, spins and pops, and goes back where set put it', () => {
    const w = held();
    const tip = () => w.point(1, new THREE.Vector3())!;
    const before = tip().clone();
    expect(before.length()).toBeGreaterThan(0);
    w.pose(0.5, { x: 0, z: 0 }, 0, 0);
    expect(tip().distanceTo(before)).toBeCloseTo(0.5, 2);
    w.pose(0, { x: 0.3, z: 0 }, 0, 0);
    expect(tip().x - before.x).toBeCloseTo(0.3, 2);
    w.pose(0, { x: 0, z: 0 }, 0, 0.5);
    expect(w.current!.scale.x).toBeGreaterThan(w.current!.scale.y * 0.999);
    w.pose(0, { x: 0, z: 0 }, 0, 0);
    expect(tip().distanceTo(before)).toBeLessThan(1e-4);
    clearGlbs();
  });

  it('reads the weapon length from its mesh, and hides and glows', () => {
    const w = held();
    expect(w.length).toBeCloseTo(1, 3);
    w.show(false);
    expect(w.current!.visible).toBe(false);
    w.glow(new THREE.Color('#ff0000'), 1);
    const mat = (w.current!.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(mat.emissiveIntensity).toBeGreaterThan(0);
    clearGlbs();
  });
});

describe('WeaponTrail', () => {
  it('draws a ribbon once it has two points, thins to nothing after its life, and keeps one hand through a reversal', () => {
    const scene = new THREE.Scene();
    const trail = new WeaponTrail(scene);
    trail.setLook(tuning.trails.thrust!);
    const p = new THREE.Vector3();
    trail.update(1 / 60, { inner: p.set(0, 1, 0).clone(), outer: p.clone() }, view);
    expect(trail.drawn).toBe(0);
    for (const x of [0.5, 1, 1.5, 1.0, 0.5, 1.5]) trail.update(1 / 60, { inner: p.set(x, 1, 0).clone(), outer: p.clone() }, view);
    expect(trail.drawn).toBeGreaterThan(8);
    const pos = trail.mesh.geometry.attributes.position!;
    for (let i = 0; i < trail.drawn * 2; i++) expect(Number.isFinite(pos.getX(i))).toBe(true);
    for (let i = 0; i < 30; i++) trail.update(1 / 60, null, view);
    expect(trail.points).toBe(0);
    expect(trail.drawn).toBe(0);
  });
});

describe('pointAtReach', () => {
  it('lays a point `dist` from the body in the direction the tip points, at the tip height (kept between 0.3 and 1.2)', () => {
    const out = new THREE.Vector3();
    pointAtReach(new THREE.Vector3(1, 2, 0), { x: 0, z: 0 }, 3, { x: 0, z: 1 }, out);
    expect(out.x).toBeCloseTo(3, 6);
    expect(out.z).toBeCloseTo(0, 6);
    expect(out.y).toBe(1.2);
    pointAtReach(new THREE.Vector3(1, 0, 1), { x: 0, z: 0 }, Math.SQRT2, { x: 0, z: 1 }, out);
    expect(out.x).toBeCloseTo(1, 6);
    expect(out.z).toBeCloseTo(1, 6);
    expect(out.y).toBe(0.3);
  });
  it('a tip over the body takes the fallback direction', () => {
    const out = new THREE.Vector3();
    pointAtReach(new THREE.Vector3(0.01, 1, 0), { x: 0, z: 0 }, 2, { x: 0, z: 1 }, out);
    expect(out.z).toBeCloseTo(2, 6);
    expect(out.x).toBeCloseTo(0, 6);
  });
});

describe('WeaponFx', () => {
  function setup() {
    const scene = new THREE.Scene();
    const bursts: string[] = [];
    const sounds: string[] = [];
    const particles = { emit: (r: string) => void bursts.push(r) } as never;
    const fx = new WeaponFx(scene, () => tuning, particles, (n) => void sounds.push(n));
    return { scene, fx, bursts, sounds };
  }
  const frame = (w: HeldWeapon, id: string, state: string, progress: number, token: object, charge = 0): WeaponFrame => ({
    held: w,
    facing: { x: 0, z: 1 },
    toCamera: view,
    skill: { token, id, def: {} as never, state, progress, charge },
  });

  it('bursts and plays on the first frame of a state, once', () => {
    const w = held();
    const { fx, bursts } = setup();
    const t = {};
    fx.update(1 / 60, frame(w, 'bow_shot', 'draw', 0.1, t));
    fx.update(1 / 60, frame(w, 'bow_shot', 'draw', 0.2, t));
    expect(bursts).toEqual([]);
    fx.update(1 / 60, frame(w, 'bow_shot', 'loose', 0, t));
    fx.update(1 / 60, frame(w, 'bow_shot', 'loose', 0.5, t));
    expect(bursts).toEqual(['bow_loose']);
    fx.update(1 / 60, frame(w, 'bow_shot', 'draw', 0, {}));
    clearGlbs();
  });

  it('lays arrows on the string while drawing, as many as the volley looses, and takes them off after', () => {
    const w = held();
    const { fx } = setup();
    const t = {};
    fx.update(1 / 60, frame(w, 'volley', 'draw', 0.5, t));
    expect(fx.nocked).toBe(5);
    fx.update(1 / 60, frame(w, 'volley', 'loose', 0, t));
    expect(fx.nocked).toBe(0);
    fx.update(1 / 60, frame(w, 'bow_shot', 'draw', 0.5, {}));
    expect(fx.nocked).toBe(1);
    clearGlbs();
  });

  it('a spear draws back in its windup and jabs in its strike, and the thrown harpoon leaves the hand', () => {
    const w = held();
    const { fx } = setup();
    const t = {};
    const tip = () => w.point(1, new THREE.Vector3())!.y;
    const rest = tip();
    for (let i = 0; i < 8; i++) fx.update(1 / 60, frame(w, 'spear_thrust_1', 'windup', 0.8, t));
    const back = tip();
    for (let i = 0; i < 6; i++) fx.update(1 / 60, frame(w, 'spear_thrust_1', 'strike', 0.5, t));
    const jab = tip();
    expect(back).not.toBeCloseTo(rest, 2);
    expect(jab - back).toBeGreaterThan(0.3);
    const h = {};
    fx.update(1 / 60, frame(w, 'harpoon', 'throw', 0, h));
    expect(w.current!.visible).toBe(false);
    fx.update(1 / 60, { held: w, facing: { x: 0, z: 1 }, toCamera: view, skill: null });
    expect(w.current!.visible).toBe(true);
    clearGlbs();
  });

  it('records a blade trail only in its window', () => {
    const w = held();
    const { fx } = setup();
    const t = {};
    fx.update(1 / 60, frame(w, 'swing_1', 'windup', 0.1, t));
    fx.update(1 / 60, frame(w, 'swing_1', 'windup', 0.2, t));
    expect(fx.trailMesh.points).toBe(0);
    fx.update(1 / 60, frame(w, 'swing_1', 'strike', 0.1, t));
    fx.update(1 / 60, frame(w, 'swing_1', 'strike', 0.5, t));
    expect(fx.trailMesh.points).toBe(2);
    clearGlbs();
  });

  it('a swing trail is as big as the hit: its edges sit on the swing radius, along the blade', () => {
    const w = held();
    const { fx } = setup();
    const t = {};
    for (const id of ['swing_1', 'swing_3']) {
      const def = CONTENT.skills.get(id)!;
      const reach = tuning.skills[id]!.reach!;
      const f = (progress: number): WeaponFrame => ({ ...frame(w, id, 'strike', progress, t), origin: { x: 0, z: 0 }, skill: { token: t, id, def, state: 'strike', progress, charge: 0 } });
      fx.update(1 / 60, f(0.1));
      fx.update(1 / 60, f(0.5));
      const pos = fx.trailMesh.mesh.geometry.attributes.position!;
      const r = swingRadius(def)!;
      // the last vertex pair is the freshest recorded edge (full width): inner then outer
      const head = (fx.trailMesh.drawn - 1) * 2;
      expect(Math.hypot(pos.getX(head), pos.getZ(head)), id).toBeCloseTo(r * reach.inner, 4);
      expect(Math.hypot(pos.getX(head + 1), pos.getZ(head + 1)), id).toBeCloseTo(r * reach.outer, 4);
    }
    clearGlbs();
  });

  it('the switch flourish spins and pops the weapon, rings, sounds, and ends back at rest', () => {
    const w = held();
    const { fx, bursts, sounds } = setup();
    const rest = w.current!.scale.x;
    fx.flourish(w, { x: 0, y: 0, z: 0 });
    expect(bursts).toEqual([tuning.flourish.ring]);
    expect(sounds).toEqual([tuning.flourish.sfx]);
    fx.update(tuning.flourish.time / 2, { held: w, facing: { x: 0, z: 1 }, toCamera: view, skill: null });
    expect(w.current!.scale.x).toBeGreaterThan(rest);
    fx.update(tuning.flourish.time, { held: w, facing: { x: 0, z: 1 }, toCamera: view, skill: null });
    fx.update(1 / 60, { held: w, facing: { x: 0, z: 1 }, toCamera: view, skill: null });
    const s = w.current!.scale.x;
    fx.update(1 / 60, { held: w, facing: { x: 0, z: 1 }, toCamera: view, skill: null });
    expect(w.current!.scale.x).toBeCloseTo(s, 6);
    clearGlbs();
  });
});
