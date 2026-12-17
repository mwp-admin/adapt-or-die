import { describe, expect, it } from 'vitest';
import { makeBody } from './testkit';

// Kreso playtest: "lost control, only dashing works, keeps moving after a dash in the dash direction".
// That is steer stuck at 0 with no action running: an override that was never given back.
describe('no leaked overrides', () => {
  it('an action cut in while another is starting (on its cast) leaves nothing behind', () => {
    const t = makeBody();
    t.run(0.1);
    let once = true;
    t.ch.events.on('cast', (e) => {
      if (once && e.skill === 'dash') {
        once = false;
        t.cast('hurt');
      }
    });
    t.input.setMove(t.v2(1, 0));
    t.input.tap('dash');
    t.run(1);
    expect(t.ac.current).toBeNull();
    expect(t.ch.overrides.size).toBe(0);
    expect(t.mover.steer).toBe(1);
    expect(t.mover.face).toBe('aim');
    expect(t.ch.tags.has('invulnerable')).toBe(false);
    t.input.setMove(t.v2(0, 0));
    t.run(0.5);
    expect(t.hspeed()).toBeLessThan(0.01);
  });

  it('with no action running, any leftover override is put back (safety net)', () => {
    const t = makeBody();
    t.run(0.1);
    t.ch.scope().override(t.mover, { steer: 0, face: 'move' });
    t.run(0.05);
    expect(t.mover.steer).toBe(1);
    expect(t.mover.face).toBe('aim');
    expect(t.ch.overrides.size).toBe(0);
  });
});
