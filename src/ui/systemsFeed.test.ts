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
    for (let i = 0; i < 5; i++) ch.events.emit('procRoll', { adaptation: 'a', on: 'cast', chance: 0.5, ok: false, depth: 0 });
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
    expect(feed.lines.map((l) => l.text)).toEqual(['LUNGE rank 2', 'LUNGE removed']);
  });
});
