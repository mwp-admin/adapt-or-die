// `arc`: an instant bolt to the nearest germ that jumps on to the nearest one it has not hit; every hit is a normal `hit` event.
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type EffectDef, type GameEvent, makeEffectContext, type SpawnEffect } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, makeBody, makeCombat } from '../testkit';
import { StatusComponent } from './status';

const DAMAGE = 5;

function arena(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  const events: { type: string; ev: GameEvent }[] = [];
  p.ch.events.on('*', (type, ev) => events.push({ type, ev: ev as GameEvent }));
  const of = (type: string) => events.filter((e) => e.type === type).map((e) => e.ev);
  /** Spawn an arc as a proc would (tagged `proc` + `test`). */
  const arc = (def: Partial<EffectDef> = {}, origin?: { pos: { x: number; y: number; z: number } }) => {
    const effect: EffectDef = { type: 'arc', variant: 'lightning', tags: ['zap'], damage: DAMAGE, ...def };
    const spawn: SpawnEffect = (d, c) => p.registry.effects.get(d.type)!.spawn(c, d);
    spawn(effect, makeEffectContext({ ch: p.ch, action: null, vars: {}, baseTags: ['proc', 'test'], depth: 1, origin }, effect, spawn));
  };
  const dealt = () => targets.map((t) => t.ch.get(HealthComponent).maxHp - t.ch.get(HealthComponent).hp);
  return { p, targets, fx, arc, dealt, of, events };
}

describe('arc: the nearest germ', () => {
  it('hits only the nearest germ within range, whatever order they stand in', () => {
    const a = arena([[0, 6], [0, 3], [0, 9]]);
    a.arc();
    expect(a.dealt()).toEqual([0, DAMAGE, 0]);
  });

  it('measures from the trigger point, not from the owner', () => {
    const a = arena([[0, 3], [10, 0]]);
    a.arc({}, { pos: { x: 12, y: 0, z: 0 } });
    expect(a.dealt()).toEqual([0, DAMAGE]);
  });

  it('a germ out of range is left alone; the effect\'s own range overrides the data default', () => {
    const a = arena([[0, 13]]);
    a.arc();
    expect(a.dealt()).toEqual([0]); // data range 12
    a.arc({ range: 14 });
    expect(a.dealt()).toEqual([DAMAGE]);
  });

  it('with nobody about nothing happens and nothing is emitted', () => {
    const a = arena([]);
    a.arc({ chain: 3, arcs: 2 });
    expect(a.of('hit')).toEqual([]);
    expect(a.fx.vfx).not.toContain('arc_bolt');
  });

  it('skips a germ that is passing through (dash i-frames): the bolt goes to the next one', () => {
    const a = arena([[0, 3], [0, 6]]);
    a.targets[0]!.ch.tags.add('invulnerable');
    a.arc();
    expect(a.dealt()).toEqual([0, DAMAGE]);
  });
});

describe('arc: chain', () => {
  const line: [number, number][] = [[0, 3], [0, 6], [0, 9], [0, 12], [0, 15]];

  it('chain jumps on to the nearest germ not yet hit: 0 = one germ, 2 = three', () => {
    const none = arena(line);
    none.arc({ chain: 0 });
    expect(none.dealt()).toEqual([DAMAGE, 0, 0, 0, 0]);
    const two = arena(line);
    two.arc({ chain: 2 });
    expect(two.dealt()).toEqual([DAMAGE, DAMAGE, DAMAGE, 0, 0]);
  });

  it('never hits a germ twice, and stops when nothing is left in jump range', () => {
    const few = arena([[0, 3], [0, 6]]);
    few.arc({ chain: 5 });
    expect(few.dealt()).toEqual([DAMAGE, DAMAGE]);
    const gap = arena([[0, 3], [0, 14]]); // 11 m between them: past the jump range
    gap.arc({ chain: 5 });
    expect(gap.dealt()).toEqual([DAMAGE, 0]);
  });

  it('a jump is a hop event naming the germ; the first hit is not', () => {
    const a = arena(line);
    a.arc({ chain: 2 });
    expect(a.of('hop').map((e) => e.target)).toEqual([a.targets[1]!.ch, a.targets[2]!.ch]);
  });

  it('keeps going through a germ it just killed', () => {
    const a = arena(line);
    a.targets[0]!.ch.get(HealthComponent).hp = 1;
    a.arc({ chain: 1 });
    expect(a.targets[0]!.ch.get(HealthComponent).alive).toBe(false);
    expect(a.dealt()[1]).toBe(DAMAGE);
    expect(a.of('kill')).toHaveLength(1);
  });
});

describe('arc: arcs (extra bolts leave the trigger point at once)', () => {
  it('each bolt goes to its own germ: the nearest, the second nearest ...', () => {
    const a = arena([[0, 3], [-3, 4], [0, 10], [5, 9]]);
    a.arc({ arcs: 2 });
    expect(a.dealt()).toEqual([DAMAGE, DAMAGE, 0, 0]);
    const three = arena([[0, 3], [-3, 4], [0, 10], [5, 9]]);
    three.arc({ arcs: 3 });
    expect(three.dealt().filter(Boolean)).toHaveLength(3);
    expect(three.dealt()[0]).toBe(DAMAGE);
  });

  it('with fewer germs than bolts every germ is hit once', () => {
    const a = arena([[0, 3]]);
    a.arc({ arcs: 4 });
    expect(a.dealt()).toEqual([DAMAGE]);
  });

  it('chain and arcs together: no bolt jumps onto the germ another bolt leaves for, no germ is hit twice', () => {
    const a = arena([[0, 3], [-3, 4], [6, 3]]);
    a.arc({ arcs: 2, chain: 1 });
    expect(a.dealt()).toEqual([DAMAGE, DAMAGE, DAMAGE]);
    expect(a.of('hit')).toHaveLength(3);
  });
});

describe('arc: every hit is a trigger event', () => {
  it('one hit event per germ struck, with the effect tags (so a rule can match "arc"), the germ and where it stands', () => {
    const a = arena([[0, 3], [0, 6], [0, 9]]);
    a.arc({ chain: 2 });
    const hits = a.of('hit');
    expect(hits).toHaveLength(3);
    expect(hits.map((h) => h.target)).toEqual(a.targets.map((t) => t.ch));
    for (const h of hits) expect(h.tags).toEqual(expect.arrayContaining(['arc', 'zap', 'proc', 'test']));
    expect(hits[1]!.pos).toMatchObject({ z: 6 });
    expect(hits.every((h) => h.depth === 1)).toBe(true);
  });

  it('onHit children spawn once per germ struck, on that germ', () => {
    const a = arena([[0, 3], [0, 6]]);
    a.arc({ chain: 1, onHit: [{ type: 'status', status: 'marked', duration: 2 }] });
    for (const t of a.targets) expect(t.ch.tags.has('marked')).toBe(true);
  });

  it('draws one bolt per segment', () => {
    const a = arena([[0, 3], [0, 6], [0, 9]]);
    a.arc({ chain: 2 });
    expect(a.fx.vfx.filter((v) => v === 'arc_bolt')).toHaveLength(3);
  });

  it('every bolt lands an impact burst on its germ, and plays its variant\'s own sound', () => {
    const a = arena([[0, 3], [0, 6]]);
    a.arc({ chain: 1, variant: 'frost' });
    expect(a.fx.vfx.filter((v) => v === 'arc_hit')).toHaveLength(2);
    expect(a.fx.sfx.map((x) => x.name)).toContain('arc_frost');
  });
});

describe('arc: variants (data/tuning/arc.json)', () => {
  const ids = ['lightning', 'fire', 'frost', 'toxic'];
  it('the four variants exist', () => {
    expect(Object.keys(CONTENT.tuning.arc.variants).sort()).toEqual([...ids].sort());
    expect(CONTENT.tuning.arc.fallback in CONTENT.tuning.arc.variants).toBe(true);
  });

  it('every variant leaves its debuff (data/tuning/statuses.json) on the germ hit', () => {
    const marks: Record<string, string> = { lightning: 'electrocuted', fire: 'ablaze', frost: 'frozen', toxic: 'poisoned' };
    for (const v of ids) {
      const a = arena([[0, 3]]);
      a.arc({ variant: v });
      expect(a.targets[0]!.ch.find(StatusComponent)?.names(), v).toEqual([marks[v]]);
    }
  });

  it('the debuff follows every jump, and a variant the data does not know falls back to lightning', () => {
    const a = arena([[0, 3], [0, 6]]);
    a.arc({ variant: 'fire', chain: 1 });
    expect(a.targets.map((t) => t.ch.find(StatusComponent)?.has('ablaze'))).toEqual([true, true]);
    const b = arena([[0, 3]]);
    b.arc({ variant: 'nonsense' });
    expect(b.dealt()).toEqual([DAMAGE]);
    expect(b.targets[0]!.ch.find(StatusComponent)?.names()).toEqual(['electrocuted']);
  });

  it('every variant names a debuff that statuses.json lists', () => {
    for (const [v, def] of Object.entries(CONTENT.tuning.arc.variants)) expect(def.status && def.status in CONTENT.tuning.statuses.statuses, v).toBe(true);
  });

  it('the variant colours the bolt unless the effect names one', () => {
    const colours = (def: Partial<EffectDef>) => {
      const seen: (string | undefined)[] = [];
      const a = arena([[0, 3]]);
      const orig = a.fx.combat.feel.vfx.bind(a.fx.combat.feel);
      (a.fx.combat.feel as { vfx: unknown }).vfx = (name: string, at: unknown, info: { color?: string }) => (name === 'arc_bolt' && seen.push(info.color), (orig as (...x: unknown[]) => void)(name, at, info));
      a.arc(def);
      return seen;
    };
    expect(colours({ variant: 'fire', color: undefined })).toEqual([CONTENT.tuning.arc.variants.fire!.color]);
    expect(colours({ variant: 'fire', color: '#123456' })).toEqual(['#123456']);
  });
});

describe('arc replaces the zap shot in the generator', () => {
  it('the zap payload is an arc that chains and takes level-ups on chain, damage and arcs', () => {
    const zap = CONTENT.tuning.gen.payloads.find((p) => p.id === 'zap')!;
    expect(zap.spawn.type).toBe('arc');
    expect(zap.scale).toEqual(expect.arrayContaining(['damage', 'chain', 'arcs']));
    expect(typeof zap.spawn.arcs).toBe('number');
  });
});
