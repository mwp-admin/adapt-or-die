import { describe, expect, it } from 'vitest';
import { Character } from '../core';
import { EventFeed } from './eventFeed';

describe('EventFeed', () => {
  it('records every event newest first, capped, with characters shown as defId#uid', () => {
    let now = 10;
    const feed = new EventFeed(2, () => now);
    const ch = new Character('player');
    const germ = new Character('chaser');
    feed.attach(ch);
    now = 10.5;
    ch.events.emit('landed', { fallHeight: 1.23456 });
    ch.events.emit('hitTarget', { target: germ });
    ch.events.emit('hitWall', {});
    expect(feed.entries).toEqual([
      { t: 0.5, type: 'hitWall', payload: '' },
      { t: 0.5, type: 'hitTarget', payload: `{"target":"chaser#${germ.uid}"}` },
    ]);
    expect(feed.entries.map((e) => e.type)).not.toContain('landed');
  });

  it('detaches from the old character on attach', () => {
    const feed = new EventFeed();
    const a = new Character('a');
    const b = new Character('b');
    feed.attach(a);
    feed.attach(b);
    a.events.emit('hitWall', {});
    expect(feed.entries).toHaveLength(0);
    b.events.emit('hitWall', {});
    feed.attach(null);
    b.events.emit('hitWall', {});
    expect(feed.entries).toHaveLength(1);
  });
});
