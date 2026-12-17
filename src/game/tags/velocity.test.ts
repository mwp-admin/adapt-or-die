import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { makeBody } from '../testkit';
import { velocityTag } from './velocity';

describe('velocity tag', () => {
  it('sets only the listed axes, once, without hold', () => {
    const t = makeBody(undefined, new Vector3(0, 5, 0));
    t.rb.velocity.set(3, -2, 0);
    const tag = velocityTag({ up: 9 });
    tag.start(t.ch);
    expect(t.rb.velocity.toArray()).toEqual([3, 9, 0]);
    t.rb.velocity.y = 1;
    tag.update(t.ch, 1 / 60);
    expect(t.rb.velocity.y).toBe(1);
  });

  it('re-applies every tick with hold; {up:0, forward:0, hold} hangs', () => {
    const t = makeBody(undefined, new Vector3(0, 5, 0));
    t.rb.velocity.set(4, -6, 4);
    const tag = velocityTag({ up: 0, forward: 0, hold: true });
    tag.start(t.ch);
    t.rb.velocity.set(1, -1, 1);
    tag.update(t.ch, 1 / 60);
    expect(t.rb.velocity.toArray()).toEqual([0, 0, 0]);
  });

  it('down is negative y', () => {
    const t = makeBody(undefined, new Vector3(0, 5, 0));
    velocityTag({ down: 30 }).start(t.ch);
    expect(t.rb.velocity.y).toBe(-30);
  });

  it('dir aim uses the aim axis; dir move falls back to facing', () => {
    const t = makeBody();
    t.input.setAim(t.v2(1, 0));
    t.run(0.2); // turn to face +X, then aim elsewhere
    t.input.setAim(t.v2(0, -1));
    t.run(1 / 60);
    const aim = velocityTag({ forward: 10, dir: 'aim' });
    aim.start(t.ch);
    expect(aim.dir.y).toBeCloseTo(-1);
    const move = velocityTag({ forward: 10, dir: 'move' });
    t.ch.overrides.push(t.mover, { face: 'lock' });
    t.mover.facingAngle = Math.PI / 2;
    move.start(t.ch);
    expect(move.dir.x).toBeCloseTo(1);
    expect(t.rb.velocity.x).toBeCloseTo(10);
  });
});
