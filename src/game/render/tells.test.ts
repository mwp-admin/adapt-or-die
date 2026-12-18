// One tell language: every germ and boss attack with a wind-up glows the attacking part and warns on the floor in the shared danger colours.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { tellNodes } from './Fx';

const tells = CONTENT.tuning.tells;

describe('tell data', () => {
  const attacks = [...CONTENT.skills.values()].filter((s) => s.tags.includes('germ_attack'));

  it('every germ attack has a tell_glow and a telegraph, both in a danger tier', () => {
    expect(attacks.length).toBeGreaterThanOrEqual(11);
    for (const s of attacks) {
      const fx = s.states.flatMap((st) => st.effects ?? []).filter((e) => e.type === 'vfx');
      for (const name of ['tell_glow', 'telegraph']) {
        const e = fx.find((f) => f.vfx === name);
        expect(e, `${s.id} ${name}`).toBeDefined();
        expect(tells.colors[e!.tier as string], `${s.id} ${name} tier`).toBeDefined();
        expect(e!.color, `${s.id} ${name} takes its colour from the tier`).toBeUndefined();
      }
    }
  });

  it('the glow lasts as long as the telegraph and the wind-up state', () => {
    for (const s of attacks) {
      const wind = s.states.find((st) => (st.effects ?? []).some((e) => e.vfx === 'tell_glow'))!;
      const glow = wind.effects!.find((e) => e.vfx === 'tell_glow')!;
      const tele = wind.effects!.find((e) => e.vfx === 'telegraph')!;
      expect(glow.duration, s.id).toBe(tele.duration);
    }
  });

  it('every germ dies through a skill with a clip entry', () => {
    for (const def of CONTENT.characters.values()) {
      if (def.team !== 'germ' || !def.reactions.death) continue;
      expect(CONTENT.skills.get(def.reactions.death), def.id).toBeDefined();
      expect(CONTENT.tuning.clips.states[def.reactions.death], def.id).toBeDefined();
    }
  });
});

describe('tellNodes', () => {
  const rig = new THREE.Group();
  for (const n of ['rig_spine_0', 'rig_spine_1', 'rig_spine_2', 'rig_jaw_0', 'rig_jaw_1', 'LeftHand']) {
    const o = new THREE.Group();
    o.name = n;
    rig.add(o);
  }
  it('finds a rig part by its short name, both mandibles', () => {
    expect(tellNodes(rig, 'jaw').map((o) => o.name)).toEqual(['rig_jaw_0', 'rig_jaw_1']);
  });
  it('head is the last spine bone; a bone name is itself', () => {
    expect(tellNodes(rig, 'head').map((o) => o.name)).toEqual(['rig_spine_2']);
    expect(tellNodes(rig, 'LeftHand')).toHaveLength(1);
  });
  it('a|b takes the first that exists, a,b takes both', () => {
    expect(tellNodes(rig, 'piece|head').map((o) => o.name)).toEqual(['rig_spine_2']);
    expect(tellNodes(rig, 'jaw,LeftHand')).toHaveLength(3);
    expect(tellNodes(rig, 'piece')).toEqual([]);
  });
});
