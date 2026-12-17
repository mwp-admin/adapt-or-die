import { describe, expect, it } from 'vitest';
import { ActionController, Character, Registry, SkillAction, loadContent } from '../core';
import { readDataDir } from '../core/content/readDataDir';
import { inspect } from './inspect';

const content = loadContent(readDataDir('data')).content!;

describe('inspect', () => {
  it('shows an idle character', () => {
    const ch = new Character('player');
    ch.add(new ActionController());
    ch.tags.add('grounded');
    expect(inspect(ch)).toEqual({
      action: null, priority: null, state: null, stateTime: 0, interruptible: false, tags: ['grounded'], overrides: 0,
    });
  });

  it('shows the running skill, its state, state time and the state tags', () => {
    const ch = new Character('player');
    const ac = ch.add(new ActionController());
    ac.tryStart(new SkillAction(content.skills.get('dash')!, ch, { registry: new Registry(), spawn: () => {} }));
    ch.update(0.05);
    const s = inspect(ch);
    expect(s).toMatchObject({ action: 'dash', priority: 1, state: 'dash', interruptible: false });
    expect(s.stateTime).toBeCloseTo(0.05);
    expect(s.tags).toEqual(expect.arrayContaining(['dash', 'invulnerable', 'passThrough']));
  });

  it('works on a character without an ActionController', () => {
    expect(inspect(new Character('dummy')).action).toBeNull();
  });
});
