import { describe, expect, it } from 'vitest';
import { Character } from '../core';
import { TagForcer } from './tagForcer';

describe('TagForcer', () => {
  it('forces a tag without stealing a reference another source holds', () => {
    const ch = new Character('player');
    const f = new TagForcer();
    f.attach(ch);
    const fromSkill = ch.tags.add('invulnerable');
    expect(f.toggle('invulnerable')).toBe(true);
    fromSkill();
    expect(ch.tags.has('invulnerable')).toBe(true);
    expect(f.toggle('invulnerable')).toBe(false);
    expect(ch.tags.has('invulnerable')).toBe(false);
  });

  it('releases everything when switching characters', () => {
    const a = new Character('a');
    const b = new Character('b');
    const f = new TagForcer();
    f.attach(a);
    f.toggle('passThrough');
    f.attach(b);
    expect(a.tags.has('passThrough')).toBe(false);
    expect(f.list()).toEqual([]);
  });

  it('does nothing without a character', () => {
    const f = new TagForcer();
    expect(f.toggle('invulnerable')).toBe(false);
    expect(f.isForced('invulnerable')).toBe(false);
  });
});
