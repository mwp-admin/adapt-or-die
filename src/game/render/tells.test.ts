// One tell language: every germ and boss attack with a wind-up glows the attacking part and warns on the floor in the shared danger colours.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { tellNodes } from './Fx';
import { telegraphShape } from './Telegraph';

const tells = CONTENT.tuning.tells;
/** attacks whose danger is not a fixed area of the floor: they warn with the wind-up pose and the glow alone */
const NO_AREA = new Set(['colossus_smash', 'brute_hurl', 'lob_acid']);

describe('tell data', () => {
  const attacks = [...CONTENT.skills.values()].filter((s) => s.tags.includes('germ_attack'));

  it('every germ attack has a tell_glow and, where its area can be drawn, a telegraph, both in a danger tier', () => {
    expect(attacks.length).toBeGreaterThanOrEqual(11);
    for (const s of attacks) {
      const fx = s.states.flatMap((st) => st.effects ?? []).filter((e) => e.type === 'vfx');
      expect(fx.some((f) => f.vfx === 'telegraph'), `${s.id} telegraph`).toBe(!NO_AREA.has(s.id));
      for (const name of ['tell_glow', 'telegraph']) {
        const e = fx.find((f) => f.vfx === name);
        if (!e && name === 'telegraph' && NO_AREA.has(s.id)) continue;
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
      const tele = wind.effects!.find((e) => e.vfx === 'telegraph');
      if (tele) expect(glow.duration, s.id).toBe(tele.duration);
    }
  });

  // The floor warning is the attack's real hit area, or there is none: a shape that is not where the hit lands teaches the player to stand in the wrong place.
  // The player's slams: the ring is the shockwave's own radius, and a charged slam's ring grows with the charge it reads.
  it("the player's slam rings are the radius their shockwave hits", () => {
    for (const id of ['heavy_slam', 'heavy_slam_charged']) {
      const s = CONTENT.skills.get(id)!;
      const fx = s.states.flatMap((st) => st.effects ?? []);
      const ring = fx.find((e) => e.vfx === 'telegraph')!;
      const wave = fx.find((e) => e.type === 'shockwave')!;
      expect(ring.shape, `${id} shape`).toBe(wave.shape ?? 'circle');
      expect(ring.radius, `${id} radius`).toBe(wave.radius);
    }
    const ring = CONTENT.skills.get('heavy_slam_charged')!.states.flatMap((st) => st.effects ?? []).find((e) => e.vfx === 'telegraph')!;
    expect(ring.live, 'a charged ring follows the charge').toBe(true);
    expect(ring.until).toBe('impact');
  });

  it('every telegraph is the area its attack hurts', () => {
    const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
    for (const s of attacks) {
      for (const st of s.states) for (const t of (st.effects ?? []).filter((e) => e.vfx === 'telegraph')) {
        const later = s.states.slice(s.states.indexOf(st)).flatMap((x) => (x.effects ?? []).map((e) => ({ e, state: x })));
        const shape = telegraphShape({ shape: t.shape as string | undefined, radius: t.radius as number | undefined, arc: t.arc as number | undefined, width: t.width as number | undefined, length: t.length as number | undefined, inner: t.inner as number | undefined, outer: t.outer as number | undefined });
        if (shape.kind === 'arc' || shape.kind === 'circle') {
          const hit = later.find(({ e }) => (e.type === 'swing' || e.type === 'shockwave') && num(e.radius, 0) === num(t.radius, 0));
          expect(hit, `${s.id}: a swing or shockwave of radius ${t.radius}`).toBeDefined();
          const hitArc = shape.kind === 'circle' ? 360 : num(hit!.e.arc, 120);
          expect(shape.kind === 'circle' ? 360 : num(t.arc, 90), `${s.id} arc`).toBe(Math.min(360, hitArc));
        } else if (shape.kind === 'rect') {
          const shot = later.find(({ e }) => e.type === 'projectile');
          const ram = later.find(({ e }) => e.type === 'hitbox');
          if (shot) {
            const p = shot.e;
            expect(num(p.homing, 0), `${s.id}: a homing shot leaves its lane`).toBe(0);
            const reach = num(p.size, 0.3);
            const swing = p.path === 'sine' ? num(p.wobble, 0.6) : 0;
            expect(shape.width, `${s.id} width`).toBeCloseTo(2 * (reach + swing), 5);
            expect(shape.length, `${s.id} length`).toBeCloseTo(num(p.range, 12) + reach, 5);
            expect(Math.round(num(t.count, 1)), `${s.id} lanes`).toBe(Math.round(num(p.count, 1)));
            if (num(p.count, 1) > 1) expect(num(t.spread, 0), `${s.id} spread`).toBe(num(p.spread, 0));
          } else {
            expect(ram, `${s.id}: a lane needs a shot or a charge`).toBeDefined();
            const h = ram!.e;
            const run = (ram!.state.tags?.velocity as { forward?: number } | undefined)?.forward ?? 0;
            expect(shape.width, `${s.id} width`).toBeCloseTo(2 * num(h.radius, 1), 5);
            expect(shape.length, `${s.id} length`).toBeCloseTo(run * num(h.duration, 0.1) + num(h.offset, 0.6) + num(h.radius, 1), 5);
          }
        } else {
          throw new Error(`${s.id}: no attack hurts a ring`);
        }
      }
    }
  });

  it('what has no telegraph has no area to draw', () => {
    // the wave's front moves out (the boss's slam), a homing glob bends, a lob lands where its target stands when it is thrown (and draws its own landing circle)
    expect([...NO_AREA].sort()).toEqual(['brute_hurl', 'colossus_smash', 'lob_acid']);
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
