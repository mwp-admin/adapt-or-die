import { describe, expect, it } from 'vitest';
import { Character } from '../core';
import { SystemsFeed } from './systemsFeed';

function setup() {
  const ch = new Character('player');
  let t = 0;
  const feed = new SystemsFeed((id) => id.toUpperCase(), 3, () => t);
  feed.attach(ch);
  return { ch, feed, at: (s: number) => (t = s) };
}

describe('SystemsFeed', () => {
  it('turns a hit -> proc roll -> proc chain into readable lines', () => {
    const { ch, feed, at } = setup();
    at(1);
    ch.events.emit('hit', { tags: [], target: new Character('chaser') });
    ch.events.emit('procRoll', { adaptation: 'spore_shot', on: 'hit', chance: 0.3, ok: true, depth: 0 });
    ch.events.emit('proc', { tags: ['proc', 'spore_shot', 'projectile', 'spore'], adaptation: 'spore_shot', depth: 1 });
    expect(feed.lines.map((l) => [l.kind, l.text, l.depth, l.t])).toEqual([
      ['event', 'hit chaser', 0, 1],
      ['roll-ok', 'SPORE_SHOT 30% ok (on hit)', 0, 1],
      ['proc', '-> projectile spore', 1, 1],
    ]);
  });

  it('shows misses, keeps only the newest lines, and stops after detach', () => {
    const { ch, feed } = setup();
    for (let i = 0; i < 5; i++) ch.events.emit('procRoll', { adaptation: 'a', on: 'cast', chance: 0.5, ok: false, depth: i });
    expect(feed.lines).toHaveLength(3);
    expect(feed.lines[0]!.kind).toBe('roll-miss');
    feed.detach();
    ch.events.emit('procRoll', { adaptation: 'a', on: 'cast', chance: 1, ok: true, depth: 0 });
    expect(feed.lines.every((l) => l.kind === 'roll-miss')).toBe(true);
  });

  it('reports picks and removals', () => {
    const { ch, feed } = setup();
    ch.events.emit('adaptationChanged', { id: 'lunge', rank: 2 });
    ch.events.emit('adaptationChanged', { id: 'lunge', rank: 0 });
    expect(feed.lines.map((l) => l.text)).toEqual(['LUNGE level 2', 'LUNGE removed']);
  });

  it('hides cast by default and shows it when asked', () => {
    const { ch, feed } = setup();
    ch.events.emit('cast', { skill: 'swing_n', tags: ['melee'] });
    expect(feed.lines).toHaveLength(0);
    feed.showCast = true;
    ch.events.emit('cast', { skill: 'swing_n', tags: ['melee'] });
    expect(feed.lines.map((l) => l.text)).toEqual(['cast swing_n [melee]']);
  });

  it('collapses consecutive identical lines into a count, but not across a different line', () => {
    const { ch, feed } = setup();
    const chaser = new Character('chaser');
    for (let i = 0; i < 3; i++) ch.events.emit('hit', { tags: [], target: chaser });
    ch.events.emit('kill', { tags: [], target: chaser });
    ch.events.emit('hit', { tags: [], target: chaser });
    expect(feed.lines.map((l) => [l.text, l.count])).toEqual([['hit chaser', 3], ['kill chaser', 1], ['hit chaser', 1]]);
  });

  it('shows eat and spawn', () => {
    const { ch, feed } = setup();
    ch.events.emit('eat', { tags: ['dna'], amount: 1 });
    ch.events.emit('spawn', { target: new Character('spitter') });
    expect(feed.lines.map((l) => l.text)).toEqual(['eat 1 DNA', 'spawn spitter']);
  });
});
