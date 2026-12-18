import { describe, expect, it } from 'vitest';
import { CONTENT } from '../game/testkit';
import { InputDevice, padActive } from './inputDevice';
import type { PromptCondition } from '../core/content/schema';
import { DONE_LINGER, Prompts, TIPS_KEY, loadSeen, type PromptContext } from './promptModel';

const tuning = CONTENT.tuning.prompts;
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const ctx = (o: Omit<Partial<PromptContext>, 'flags'> & { flags?: Partial<Record<PromptCondition, boolean>> } = {}): PromptContext => ({
  scene: 'run',
  blocked: false,
  ...o,
  flags: { always: true, fighting: false, hasSpecial: false, nearPad: false, ...o.flags },
});
const run = (p: Prompts, secs: number, c: PromptContext): void => {
  for (let t = 0; t < secs; t += 0.1) p.update(0.1, c);
};

describe('prompts data', () => {
  it('every prompt names glyphs for at least one device, and requires only prompts that exist', () => {
    for (const [id, d] of Object.entries(tuning.list)) {
      expect(d.kb.length + d.pad.length, id).toBeGreaterThan(0);
      for (const r of d.requires) expect(tuning.list[r], `${id} requires ${r}`).toBeDefined();
    }
  });
});

describe('Prompts', () => {
  it('shows the move prompt after its delay, and not before', () => {
    const p = new Prompts(() => tuning);
    run(p, 0.5, ctx());
    expect(p.current).toBeNull();
    run(p, 0.6, ctx());
    expect(p.current?.id).toBe('move');
  });

  it('doing the thing ticks the prompt, then it goes and is remembered', () => {
    const st = memory();
    const p = new Prompts(() => tuning, st);
    run(p, 1, ctx());
    p.did('move');
    expect(p.current?.done).toBe(true);
    run(p, DONE_LINGER + 0.2, ctx());
    expect(p.current?.id).not.toBe('move');
    expect(p.hasSeen('move')).toBe(true);
    expect(JSON.parse(st.getItem(TIPS_KEY)!)).toContain('move');
    expect(new Prompts(() => tuning, st).hasSeen('move')).toBe(true); // a reload remembers
  });

  it('doing it before it shows skips it for good', () => {
    const p = new Prompts(() => tuning);
    p.update(0, ctx());
    p.did('move');
    run(p, 3, ctx());
    expect(p.current).toBeNull();
    expect(p.hasSeen('move')).toBe(true);
  });

  it('one at a time, in order: attack waits for a fight, dash for attack', () => {
    const p = new Prompts(() => tuning);
    p.did('move');
    const fight = ctx({ flags: { fighting: true } });
    run(p, 1, fight);
    expect(p.current?.id).toBe('attack');
    run(p, 5, fight);
    expect(p.current?.id).toBe('attack'); // dash waits behind it
    p.did('primary');
    run(p, DONE_LINGER + 0.2, fight);
    expect(p.current).toBeNull();
    run(p, 4.1, fight);
    expect(p.current?.id).toBe('dash');
  });

  it('an ignored prompt leaves after its life and does not come back', () => {
    const p = new Prompts(() => tuning);
    p.did('move');
    const fight = ctx({ flags: { fighting: true } });
    run(p, 1, fight);
    expect(p.current?.id).toBe('attack');
    run(p, tuning.list.attack!.life + 0.5, fight);
    expect(p.current?.id).not.toBe('attack');
    expect(p.hasSeen('attack')).toBe(true);
  });

  it('a covered game hides nothing it should not: the clock stops while blocked', () => {
    const p = new Prompts(() => tuning);
    run(p, 0.5, ctx({ blocked: true }));
    run(p, 0.5, ctx());
    expect(p.current).toBeNull(); // 0.5 s of blocked time did not count toward the 0.8 s
    run(p, 0.5, ctx());
    expect(p.current?.id).toBe('move');
  });

  it('only shows what the scene allows, and an action in another scene does not skip it', () => {
    const p = new Prompts(() => tuning);
    p.did('move');
    p.update(0, ctx({ scene: 'run' }));
    p.did('interact'); // E in a run is the adaptation, not the pad
    p.update(0, ctx({ scene: 'town' }));
    run(p, 1, ctx({ scene: 'town', flags: { nearPad: true } }));
    expect(p.current?.id).toBe('interact');
  });

  it('the adaptation prompt needs an adaptation', () => {
    const p = new Prompts(() => tuning);
    p.update(0, ctx());
    for (const id of ['move', 'attack', 'dash', 'secondary']) p.did(tuning.list[id]!.done);
    for (const id of ['attack', 'dash', 'secondary']) expect(p.hasSeen(id)).toBe(true);
    run(p, 7, ctx({ flags: { fighting: true } }));
    expect(p.current).toBeNull(); // special is skipped while there is none (and no weapon tip: the weapon is picked in the Armory)
    run(p, DONE_LINGER + 2.2, ctx({ flags: { fighting: true, hasSpecial: true } }));
    expect(p.current?.id).toBe('special');
    expect(tuning.list.weapon).toBeUndefined();
  });

  it('a prompt with no glyphs for the device waits for another device', () => {
    let dev: 'kb' | 'pad' = 'pad';
    const keysOnly = { ...tuning, list: { ...tuning.list, special: { ...tuning.list.special!, pad: [] } } };
    const p = new Prompts(() => keysOnly, null, () => dev);
    p.update(0, ctx());
    for (const id of ['move', 'attack', 'dash', 'secondary']) p.did(tuning.list[id]!.done);
    const fight = ctx({ flags: { fighting: true, hasSpecial: true } });
    run(p, 10, fight);
    expect(p.current).toBeNull(); // a keyboard-only tip has no pad glyph
    dev = 'kb';
    run(p, 7, fight);
    expect(p.current?.id).toBe('special');
  });

  it('reset brings every prompt back and clears the saved ones', () => {
    const st = memory();
    const p = new Prompts(() => tuning, st);
    p.did('move');
    p.update(0, ctx());
    expect(p.hasSeen('move')).toBe(true);
    p.reset();
    expect(p.hasSeen('move')).toBe(false);
    expect(st.getItem(TIPS_KEY)).toBeNull();
    run(p, 1, ctx());
    expect(p.current?.id).toBe('move');
  });

  it('a hand-edited or broken save is ignored', () => {
    const st = memory();
    st.setItem(TIPS_KEY, '{"not":"a list"}');
    expect(loadSeen(st).size).toBe(0);
    st.setItem(TIPS_KEY, '["move", 5, null]');
    expect([...loadSeen(st)]).toEqual(['move']);
    st.setItem(TIPS_KEY, 'garbage');
    expect(loadSeen(st).size).toBe(0);
    expect(loadSeen(null).size).toBe(0);
  });
});

describe('InputDevice', () => {
  it('follows the last input and tells listeners only on a change', () => {
    const d = new InputDevice(false);
    const seen: string[] = [];
    d.onChange((x) => seen.push(x));
    d.poll([{ buttons: [false, false], axes: [0.1, 0] }]);
    expect(d.value).toBe('kb');
    d.poll([{ buttons: [true], axes: [] }]);
    d.poll([{ buttons: [true], axes: [] }]);
    expect(d.value).toBe('pad');
    d.set('kb');
    expect(seen).toEqual(['pad', 'kb']);
  });

  it('stick drift is not input', () => {
    expect(padActive({ buttons: [], axes: [0.2, -0.3] })).toBe(false);
    expect(padActive({ buttons: [], axes: [0, 0.9] })).toBe(true);
  });
});
