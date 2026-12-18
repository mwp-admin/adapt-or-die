import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { ClipsTuning, SkillDef } from '../../core/content/schema';
import { SkillAction } from '../../core';
import { CONTENT, DT, glbClipSeconds, makeBody, stateNames } from '../testkit';
import { buildBody, clearGlbs, registerGlb } from './Model';
import { Animator } from './Animator';
import { ClipPlayer, pinRootMotion, skillHitTime, skillTime, type ClipFrame } from './ClipPlayer';

const tuning = (): ClipsTuning => CONTENT.tuning.clips;
const swing = CONTENT.skills.get('swing_1')!;
const still: ClipFrame = { speed: 0, grounded: true, skill: null };
const casting = (id: string): ClipFrame => ({ ...still, skill: { id, def: CONTENT.skills.get(id)! } });

/** a node with a clip of `seconds` per name: each moves position.x from 0 to 1 */
function rig(names: string[], seconds = 1) {
  const root = new THREE.Group();
  const node = new THREE.Object3D();
  node.name = 'hip';
  root.add(node);
  const clips = names.map((n) => new THREE.AnimationClip(n, seconds, [new THREE.NumberKeyframeTrack('hip.position[x]', [0, seconds], [0, 1])]));
  return { root, node, clips };
}

describe('tuning/clips.json', () => {
  it('names a clip entry for every base-kit skill the knight plays, and each is a real skill', () => {
    for (const key of Object.keys(tuning().states)) {
      if (['idle', 'run', 'air', 'entrance', 'weapon_switch'].includes(key)) continue; // locomotion, the boss's cued entrance and the knight's overlay are not skills
      const [id, state] = key.split(':') as [string, string | undefined];
      expect(CONTENT.skills.has(id), key).toBe(true);
      if (state) expect(stateNames(id), key).toContain(state); // `skill:state` names a real state
    }
    for (const id of ['swing_1', 'swing_2', 'swing_3', 'dash', 'hurt', 'die']) expect(tuning().states[id], id).toBeDefined();
  });

  it('skillTime adds up the state durations, and is unknown when one is an expression', () => {
    expect(skillTime(swing)).toBeCloseTo(0.08 + 0.1 + 0.16 + 0.18, 5);
    const expr = { ...swing, states: [{ ...swing.states[0]!, duration: 'charge * 2' }] } as SkillDef;
    expect(skillTime(expr)).toBeNull();
  });
});

const KNIGHT = 'models/knight_3d.glb';
const timing = (key: string) => tuning().files[KNIGHT]![key]!;
const clipSeconds = glbClipSeconds(KNIGHT);

describe('skillHitTime', () => {
  it('is the start of the state that swings', () => {
    expect(skillHitTime(swing)).toBeCloseTo(0.08, 5);
    expect(skillHitTime(CONTENT.skills.get('swing_3')!)).toBeCloseTo(0.14, 5);
  });

  it('is null for a skill that does not swing, or whose earlier state is an expression', () => {
    expect(skillHitTime(CONTENT.skills.get('dash')!)).toBeNull();
    // a shot is the blow of a ranged attack: the spitter's clip lines up with the projectile
    expect(skillHitTime(CONTENT.skills.get('spit')!)).toBeCloseTo(0.9, 5);
    const expr = { ...swing, states: [{ ...swing.states[0]!, duration: 'charge * 2' }, swing.states[1]!] } as SkillDef;
    expect(skillHitTime(expr)).toBeNull();
  });
});

describe('the new knight timings (tuning/clips.json files)', () => {
  it('every key is a clip of the file and the beats are in order inside it', () => {
    for (const [k, t] of Object.entries(tuning().files[KNIGHT]!)) {
      const d = clipSeconds[tuning().states[k]!.clip ?? k]!;
      expect(d, k).toBeDefined();
      const start = t.start ?? tuning().states[k]?.start ?? 0;
      expect(start, k).toBeLessThan(t.end ?? d);
      expect(t.end ?? d, k).toBeLessThanOrEqual(d);
      if (t.hit !== undefined) {
        expect(t.hit, k).toBeGreaterThan(start);
        expect(t.hit, k).toBeLessThan(t.end ?? d);
      }
    }
    for (const k of ['swing_1', 'swing_2', 'swing_3']) expect(timing(k).hit, k).toBeDefined();
  });

  it.each(['swing_1', 'swing_2', 'swing_3'])('%s: the blow of the clip lands when the skill swings, and the clip ends with the skill', (id) => {
    const def = CONTENT.skills.get(id)!;
    const clip = tuning().states[id]!.clip ?? id;
    const { root, clips } = rig(['idle', clip], clipSeconds[clip]!);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    const dt = 1 / 240;
    const hitAt = skillHitTime(def)!;
    let t = 0;
    p.update(0, casting(id));
    let atHit = -1;
    while (t < skillTime(def)! - dt) {
      p.update(dt, casting(id));
      t += dt;
      if (atHit < 0 && t >= hitAt) atHit = p.clipTime!;
    }
    expect(atHit).toBeCloseTo(timing(id).hit!, 1);
    expect(p.clipTime!).toBeCloseTo(timing(id).end!, 1);
  });

  it('a clip freezes at its trim point instead of running on', () => {
    const { root, clips } = rig(['idle', 'swing_2'], 3.03); // the finisher plays the second swing's clip
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    p.update(0, casting('swing_3'));
    for (let i = 0; i < 400; i++) p.update(0.01, casting('swing_3'));
    expect(p.clipTime!).toBeLessThan(timing('swing_3').end! + 0.1);
  });

  it('the finisher has no clip of its own: swing_3 plays the swing_2 clip, with the same cut and a blow at the same place', () => {
    expect(tuning().states.swing_3!.clip).toBe('swing_2');
    expect(tuning().states.swing_3!.start).toBe(tuning().states.swing_2!.start);
    expect(timing('swing_3')).toEqual(timing('swing_2'));
    const { root, clips } = rig(['idle', 'swing_2'], clipSeconds.swing_2!);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    p.update(0, casting('swing_3'));
    expect(p.has('swing_3')).toBe(true); // found, though the rig has no clip of that name
    expect(p.clipTime).toBeCloseTo(timing('swing_2').start!, 5);
  });

  it('another file keeps the clip entries of `states` (the old knight)', () => {
    const { root, clips } = rig(['idle', 'swing_1'], 1);
    const p = new ClipPlayer(root, clips, tuning, {}, 'models/knight.glb');
    p.update(0, casting('swing_1'));
    expect(p.clipTime).toBeCloseTo(tuning().states.swing_1!.start, 5);
  });
});

describe('ClipPlayer', () => {
  it('idle when still, run when moving, air when off the ground; skills win over locomotion', () => {
    const { root, clips } = rig(['idle', 'run', 'air', 'swing_1']);
    const p = new ClipPlayer(root, clips, tuning);
    p.update(0.016, still);
    expect(p.playing).toBe('idle');
    p.update(0.016, { ...still, speed: 0.8 });
    expect(p.playing).toBe('run');
    p.update(0.016, { speed: 0.8, grounded: false, skill: null });
    expect(p.playing).toBe('air');
    p.update(0.016, casting('swing_1'));
    expect(p.playing).toBe('swing_1');
    p.update(0.016, still);
    expect(p.playing).toBe('idle');
  });

  it('a state with no clip falls back to locomotion; a body with none of the clips plays nothing', () => {
    const { root, clips } = rig(['idle']);
    const p = new ClipPlayer(root, clips, tuning);
    p.update(0.016, casting('dash'));
    expect(p.playing).toBe('idle');
    p.update(0.016, { speed: 1, grounded: true, skill: null });
    expect(p.playing).toBe('idle');
    const none = new ClipPlayer(rig([]).root, [], tuning);
    none.update(0.016, still);
    expect(none.playing).toBeNull();
  });

  it('fits an attack clip to the skill time, and plays it once', () => {
    const { root, node, clips } = rig(['idle', 'swing_1'], 1);
    const p = new ClipPlayer(root, clips, tuning);
    p.update(0, still);
    p.update(0, casting('swing_1'));
    const t = skillTime(swing)!;
    const action = p.mixer.clipAction(clips[1]!);
    const start = tuning().states.swing_1!.start;
    expect(action.timeScale).toBeCloseTo((1 - start) / t, 5);
    // it starts at the clip's own strike, not at its wind-up
    expect(action.time).toBeCloseTo(start, 5);
    // after the skill's time the clip has just ended: its last frame, not looped back to 0
    for (let i = 0; i < 100; i++) p.update(t / 100, casting('swing_1'));
    p.update(0.05, casting('swing_1'));
    expect(action.loop).toBe(THREE.LoopOnce);
    expect(node.position.x).toBeGreaterThan(0.9);
  });

  it('a one-shot is not restarted while its skill goes on, and restarts on a new cast', () => {
    const { root, clips } = rig(['idle', 'swing_1'], 0.5);
    const p = new ClipPlayer(root, clips, tuning);
    const action = p.mixer.clipAction(clips[1]!);
    p.update(0.016, casting('swing_1'));
    p.update(0.2, casting('swing_1'));
    const t = action.time;
    expect(t).toBeGreaterThan(0.1);
    p.update(0.016, casting('swing_1'));
    expect(action.time).toBeGreaterThan(t);
    p.update(0.016, still);
    p.update(0.016, casting('swing_1'));
    expect(action.time).toBeLessThan(tuning().states.swing_1!.start + 0.1);
  });

  it('die holds its last frame', () => {
    const { root, node, clips } = rig(['idle', 'die'], 0.3);
    const p = new ClipPlayer(root, clips, tuning);
    for (let i = 0; i < 60; i++) p.update(0.02, casting('die'));
    expect(p.playing).toBe('die');
    expect(node.position.x).toBeCloseTo(1, 3);
  });

  it('run speeds up with speed, within the tuning range', () => {
    const { root, clips } = rig(['idle', 'run']);
    const p = new ClipPlayer(root, clips, tuning);
    const run = p.mixer.clipAction(clips[1]!);
    p.update(0.016, { ...still, speed: 0.4 });
    expect(run.timeScale).toBeCloseTo(tuning().runSpeed[0], 5);
    p.update(0.016, { ...still, speed: 3 });
    expect(run.timeScale).toBeCloseTo(tuning().runSpeed[1], 5);
  });

  it('clipNames maps a tuning name to the name inside the file', () => {
    const { root, clips } = rig(['Armature|Idle']);
    const p = new ClipPlayer(root, clips, tuning, { idle: 'Armature|Idle' });
    p.update(0.016, still);
    expect(p.playing).toBe('idle');
  });

  it('a GLB with clips hands them to the body (and its own copy of the node tree); without, nothing', () => {
    clearGlbs();
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    const { clips } = rig(['idle']);
    registerGlb('models/clipped.glb', scene, clips);
    registerGlb('models/plain.glb', scene);
    const m = CONTENT.characters.get('spitter')!.model!;
    const glb = (file: string) => ({ ...m, glb: { file, scale: 1, yaw: 0, offset: [0, 0, 0] as [number, number, number], clipNames: { idle: 'x' } } });
    const a = buildBody(glb('models/clipped.glb'), 0.5, 1, new THREE.Group());
    const b = buildBody(glb('models/clipped.glb'), 0.5, 2, new THREE.Group());
    expect(a.userData.clips).toBe(clips);
    expect(a.userData.clipNames).toEqual({ idle: 'x' });
    expect(a.userData.clipRoot).not.toBe(b.userData.clipRoot);
    expect(buildBody(glb('models/plain.glb'), 0.5, 3, new THREE.Group()).userData.clips).toBeUndefined();
    clearGlbs();
  });
});

describe('the procedural layer on a GLB body', () => {
  it('breathes, leans and swells on the tell like any other body (Animator moves the root the GLB hangs from)', () => {
    clearGlbs();
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    registerGlb('models/box.glb', scene);
    const m = CONTENT.characters.get('chaser')!.model!;
    const view = new THREE.Group();
    const squash = new THREE.Group();
    const anim = new Animator(view, squash, () => CONTENT.tuning.anim, undefined, 0.5, 4, 0.3);
    const body = buildBody({ ...m, glb: { file: 'models/box.glb', scale: 1, yaw: 0, offset: [0, 0, 0] } }, 0.5, 1, squash);
    expect(body.parent).toBe(squash);
    const frame = { facing: 0, vx: 0, vy: 0, vz: 0, grounded: true, state: null as { name: string; progress: number } | null };
    for (let i = 0; i < 40; i++) anim.update(1 / 60, frame);
    const rest = anim.root.scale.clone();
    for (let i = 0; i < 40; i++) anim.update(1 / 60, { ...frame, vz: 4 });
    expect(anim.root.rotation.x).not.toBe(0);
    for (let i = 0; i < 40; i++) anim.update(1 / 60, { ...frame, state: { name: 'windup', progress: 1 } });
    expect(anim.root.scale.distanceTo(rest)).toBeGreaterThan(0.05);
    clearGlbs();
  });
});

describe('a cued clip (the boss entrance)', () => {
  it('plays once ahead of locomotion, ends when it has played through, and a skill cuts it off', () => {
    const { root, clips } = rig(['idle', 'entrance', 'swing_1'], 0.5);
    const p = new ClipPlayer(root, clips, tuning);
    p.update(0.01, still);
    expect(p.playing).toBe('idle');
    p.cue('entrance');
    p.update(0.01, { ...still, speed: 1 });
    expect(p.playing).toBe('entrance');
    for (let i = 0; i < 20; i++) p.update(0.05, still);
    expect(p.playing).toBe('idle');
    p.cue('entrance');
    p.update(0.01, still);
    p.update(0.01, casting('swing_1'));
    expect(p.playing).toBe('swing_1');
    p.update(0.01, still);
    expect(p.playing).toBe('idle');
  });

  it('is ignored by a body without that clip', () => {
    const { root, clips } = rig(['idle']);
    const p = new ClipPlayer(root, clips, tuning);
    p.cue('entrance');
    p.update(0.01, still);
    expect(p.playing).toBe('idle');
  });
});

describe('root motion (inPlace)', () => {
  /** Armature > Hips (the root bone) > Spine; the clip carries the hips 5 m along z while raising them, and swings the spine */
  function skeleton() {
    const root = new THREE.Group();
    const armature = new THREE.Object3D();
    armature.name = 'Armature';
    const hips = new THREE.Bone();
    hips.name = 'Hips';
    const spine = new THREE.Bone();
    spine.name = 'Spine';
    root.add(armature);
    armature.add(hips);
    hips.add(spine);
    const clip = new THREE.AnimationClip('ram', 1, [
      new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [1, 100, 2, 3, 120, 500]),
      new THREE.VectorKeyframeTrack('Spine.position', [0, 1], [0, 0, 0, 0, 10, 40]),
    ]);
    return { root, hips, spine, clip };
  }

  it('pins the root bone to its first floor position, keeps its height and leaves other bones alone', () => {
    const { root, clip } = skeleton();
    pinRootMotion(clip, root);
    expect(Array.from(clip.tracks[0]!.values)).toEqual([1, 100, 2, 1, 120, 2]);
    expect(Array.from(clip.tracks[1]!.values)).toEqual([0, 0, 0, 0, 10, 40]);
  });

  it('a clip entry marked inPlace stays under its body while it plays', () => {
    const { root, hips, clip } = skeleton();
    const cfg: ClipsTuning = { ...tuning(), states: { ram: { loop: true, hold: false, fit: false, start: 0, speed: 1, overlay: false } }, files: { 'm.glb': { ram: { inPlace: true } } } };
    const p = new ClipPlayer(root, [clip], () => cfg, {}, 'm.glb');
    p.update(0, { speed: 0, grounded: true, skill: { id: 'ram', def: CONTENT.skills.get('swing_1')! } });
    for (let i = 0; i < 40; i++) p.update(1 / 60, { speed: 0, grounded: true, skill: { id: 'ram', def: CONTENT.skills.get('swing_1')! } });
    expect(hips.position.z).toBeCloseTo(2, 5);
    expect(hips.position.x).toBeCloseTo(1, 5);
    expect(hips.position.y).toBeGreaterThan(100); // the bob stays
  });

  it('the colossus charge, its brace and its roar are in place; its other clips are left as the file has them', () => {
    const f = tuning().files['models/colossus.glb']!;
    for (const k of ['colossus_ram:aim', 'colossus_ram:locked', 'colossus_ram:charge', 'colossus_burst']) expect(f[k]?.inPlace, k).toBe(true);
    expect(f.colossus_smash?.inPlace).toBeUndefined();
  });
});

describe('skillHitTime for the boss', () => {
  it('a shockwave (the roar) or a wave (the slam) is the blow: the clip lands with it', () => {
    expect(skillHitTime(CONTENT.skills.get('colossus_smash')!)).toBeCloseTo(1.3, 5);
    expect(skillHitTime(CONTENT.skills.get('colossus_burst')!)).toBeCloseTo(1.4, 5);
  });
});

describe('clips per state of a skill, and the overlay', () => {
  const at = (id: string, state: string): ClipFrame => ({ ...casting(id), state });

  it('a charged attack plays its hold clip while it charges and its release clip from `loose` on', () => {
    const { root, clips } = rig(['idle', 'bow_draw', 'bow_release']);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    p.update(0.016, at('bow_charged_arrow', 'draw'));
    expect(p.playing).toBe('bow_charged_arrow:draw');
    p.update(0.016, at('bow_charged_arrow', 'loose'));
    expect(p.playing).toBe('bow_charged_arrow');
    p.update(0.016, at('bow_charged_arrow', 'recover')); // no entry of its own: the release clip goes on, it is not restarted
    expect(p.playing).toBe('bow_charged_arrow');
    expect(p.clipTime!).toBeGreaterThan(0.02);
    p.update(0.016, still);
    expect(p.playing).toBe('idle');
  });

  it('a second shot restarts the hold clip', () => {
    const { root, clips } = rig(['idle', 'bow_draw', 'bow_release']);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    for (const f of [at('bow_charged_arrow', 'draw'), at('bow_charged_arrow', 'loose'), still]) p.update(0.016, f);
    for (let i = 0; i < 10; i++) p.update(0.016, at('bow_charged_arrow', 'draw'));
    expect(p.playing).toBe('bow_charged_arrow:draw');
    expect(p.clipTime!).toBeGreaterThan(0.1);
  });

  it('the release clip is fitted to the states from `loose` on, not to the whole skill', () => {
    const def = CONTENT.skills.get('bow_charged_arrow')!;
    const rest = def.states.slice(1).reduce((t, s) => t + (s.duration as number), 0);
    const { root, clips } = rig(['idle', 'bow_draw', 'bow_release'], 1);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    p.update(0, at('bow_charged_arrow', 'loose'));
    for (let i = 0; i < 60; i++) p.update(rest / 60 - 1e-9, at('bow_charged_arrow', 'recover'));
    expect(p.clipTime!).toBeCloseTo(1, 1); // the whole clip played in the time the release takes
  });

  it('every state with its own entry is played as that entry, whatever order the states come in', () => {
    const { root, clips } = rig(['idle', 'slam_crouch', 'jump_start', 'slam_raise', 'slam_dive', 'slam_impact']);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    const seen: string[] = [];
    for (const state of ['windup', 'launch', 'hang', 'fall', 'impact', 'recover']) {
      p.update(0.016, at('heavy_slam', state));
      seen.push(p.playing!);
    }
    expect(seen).toEqual(['heavy_slam:windup', 'heavy_slam:launch', 'heavy_slam:hang', 'heavy_slam:fall', 'heavy_slam', 'heavy_slam']);
  });

  it('the weapon switch is an overlay: locomotion keeps playing, a skill cuts it off', () => {
    const { root, clips } = rig(['idle', 'run', 'weapon_switch', 'swing_1']);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    p.update(0.016, { ...still, speed: 0.9 });
    p.cue('weapon_switch');
    p.update(0.05, { ...still, speed: 0.9 });
    expect(p.playing).toBe('run');
    expect(p.overlayTime).toBeGreaterThan(0.04);
    p.update(0.016, casting('swing_1'));
    expect(p.overlayTime).toBeNull();
  });

  it('an overlay the file has no clip for is ignored', () => {
    const { root, clips } = rig(['idle']);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    p.cue('weapon_switch');
    p.update(0.016, still);
    expect(p.overlayTime).toBeNull();
    expect(p.playing).toBe('idle');
  });
});

describe('ClipPlayer restarts', () => {
  it('a skill chained into itself through an interruptible state restarts its clip', () => {
    const { root, clips } = rig(['idle', 'bow_shot'], 1);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    const body = makeBody();
    const frame = (): ClipFrame => {
      const a = body.ac.current as SkillAction | null;
      return { ...still, skill: a ? { id: a.id, def: a.def, token: a } : null, state: a?.state?.name ?? null };
    };
    // the clip's time falls back to its start on every restart: count the falls
    let starts = 0;
    let last = Infinity;
    const step = () => {
      body.run(DT);
      p.update(DT, frame());
      const t = p.clipTime ?? 0;
      if (t < last - 1e-6) starts++;
      last = t;
    };
    const shoot = () => body.ac.tryStart(new SkillAction(CONTENT.skills.get('bow_shot')!, body.ch, { registry: body.registry }));
    expect(shoot()).toBe(true);
    for (let i = 0; i < 1 / DT && (body.ac.current as SkillAction).state?.name !== 'follow'; i++) step();
    expect((body.ac.current as SkillAction).state?.name).toBe('follow');
    const first = body.ac.current;
    expect(shoot()).toBe(true); // the follow-through is interruptible: the next shot cuts in while the first is still current
    expect(body.ac.current).not.toBe(first);
    step();
    step();
    expect(starts).toBe(2); // the first shot out of idle, and the second cutting in
    expect(p.playing).toBe('bow_shot');
  });

  it('without a token, a skill id that changes is still a new cast', () => {
    const { root, clips } = rig(['idle', 'swing_1', 'swing_2'], 1);
    const p = new ClipPlayer(root, clips, tuning, {}, KNIGHT);
    p.update(0.1, casting('swing_1'));
    p.update(0.1, casting('swing_1'));
    expect(p.clipTime!).toBeGreaterThan(0.1);
    p.update(0.01, casting('swing_2'));
    expect(p.playing).toBe('swing_2');
  });
});
