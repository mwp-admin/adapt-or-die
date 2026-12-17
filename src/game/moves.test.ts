import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { box, PhysicsWorld } from './physics/World';
import { CONTENT, DT, makeBody, type TestBody } from './testkit';

const dash = CONTENT.skills.get('dash')!;
const dashState = dash.states[0]!;
const DASH_SPEED = (dashState.tags!.velocity as { forward: number }).forward;

function ledge() {
  // Platform top at y = 2, right edge at x = 2; start standing on it.
  const world = new PhysicsWorld();
  world.groundY = -10;
  world.add(box(0, 1, 0, 4, 2, 4));
  return makeBody(world, new Vector3(1.4, 2, 0));
}

/** Walk off the ledge and tap jump `delay` seconds after leaving it. */
function jumpAfterLeaving(t: TestBody, delay: number) {
  t.run(0.1);
  t.input.setMove(t.v2(1, 0));
  let left = -1;
  t.run(0.5, () => {
    if (left < 0 && !t.rb.grounded) left = 0;
    else if (left >= 0) left += DT;
    if (left >= delay && left < delay + DT) t.input.tap('jump');
  });
}

function apex(hold: boolean): number {
  const t = makeBody();
  t.run(0.1);
  if (hold) t.input.press('jump');
  else t.input.tap('jump');
  let top = 0;
  t.run(1.5, () => (top = Math.max(top, t.rb.position.y)));
  return top;
}

describe('jump (data/skills/jump.json)', () => {
  it('jumps, then cannot jump again in the air (requires grounded)', () => {
    const t = makeBody();
    t.run(0.1);
    t.input.press('jump');
    t.run(0.3);
    expect(t.rb.position.y).toBeGreaterThan(1);
    t.input.release('jump');
    t.run(DT);
    t.input.tap('jump');
    t.run(DT);
    expect(t.count('jump')).toBe(1);
  });

  it('a tap jumps clearly lower than a held jump (rise state exits on release)', () => {
    const low = apex(false);
    const high = apex(true);
    expect(low).toBeGreaterThan(1.5);
    expect(low).toBeLessThan(high * 0.75);
  });

  it('restores gravityScale when the rise state ends', () => {
    const t = makeBody();
    t.run(0.1);
    t.input.press('jump');
    t.run(0.15);
    expect(t.rb.gravityScale).toBeLessThan(1);
    t.input.release('jump');
    t.run(2 * DT);
    expect(t.rb.gravityScale).toBe(1);
    expect(t.ac.current).toBeNull();
    expect(t.ch.overrides.size).toBe(0);
  });

  it('allows a jump within coyote time after walking off a ledge', () => {
    const t = ledge();
    jumpAfterLeaving(t, 0.05);
    expect(t.count('jump')).toBe(1);
  });

  it('refuses a jump after coyote time has passed', () => {
    const t = ledge();
    jumpAfterLeaving(t, t.rb.stats.coyoteTime + CONTENT.config.inputBuffer + 0.05);
    expect(t.count('jump')).toBe(0);
  });

  it('buffers a press made just before landing', () => {
    const t = makeBody(undefined, new Vector3(0, 3, 0));
    let pressed = false;
    t.run(1, () => {
      if (!pressed && t.rb.position.y < 0.5 && t.rb.velocity.y < 0) {
        t.input.tap('jump');
        pressed = true;
      }
    });
    expect(t.events.indexOf('jump')).toBeGreaterThan(t.events.indexOf('landed'));
  });
});

describe('dash (data/skills/dash.json)', () => {
  it('bursts in the move direction with i-frames, then restores everything', () => {
    const t = makeBody();
    t.run(0.1);
    t.input.setMove(t.v2(0, 1));
    t.input.tap('dash');
    t.run(DT);
    expect(t.ch.tags.has('invulnerable')).toBe(true);
    expect(t.ch.tags.has('passThrough')).toBe(true);
    expect(t.mover.steer).toBe(0);
    expect(t.rb.gravityScale).toBe(0);
    expect(t.hspeed()).toBeCloseTo(DASH_SPEED);
    t.run(0.4);
    expect(t.ch.tags.has('invulnerable')).toBe(false);
    expect(t.ch.tags.has('passThrough')).toBe(false);
    expect(t.mover.steer).toBe(1);
    expect(t.rb.gravityScale).toBe(1);
    expect(t.mover.face).toBe('aim');
    expect(t.rb.position.z).toBeGreaterThan(DASH_SPEED * (dashState.duration as number) * 0.9);
  });

  it('does not slide: speed drops to moveSpeed at dash end, so a dash is ~4-6u', () => {
    const t = makeBody();
    t.run(0.1);
    const z0 = t.rb.position.z;
    t.input.tap('dash');
    t.run(dashState.duration as number + 2 * DT);
    expect(t.hspeed()).toBeLessThanOrEqual(t.rb.stats.moveSpeed + 1e-6);
    t.run(1);
    expect(Math.hypot(t.rb.position.x, t.rb.position.z - z0)).toBeLessThan(6);
  });

  it('falls back to facing when not moving', () => {
    const t = makeBody();
    t.input.setAim(t.v2(1, 0));
    t.run(0.2);
    t.input.tap('dash');
    t.run(0.1);
    expect(t.rb.position.x).toBeGreaterThan(1);
    expect(Math.abs(t.rb.position.z)).toBeLessThan(0.01);
  });

  it('holds height in the air (up 0, gravity 0)', () => {
    const t = makeBody(undefined, new Vector3(0, 5, 0));
    t.input.setMove(t.v2(1, 0));
    t.input.tap('dash');
    t.run(DT);
    const y = t.rb.position.y;
    t.run((dashState.duration as number) - 2 * DT);
    expect(t.rb.position.y).toBeCloseTo(y, 5);
  });

  it('ends early on hitWall', () => {
    const world = new PhysicsWorld();
    world.add(box(2, 1, 0, 1, 2, 10));
    const t = makeBody(world);
    t.input.setMove(t.v2(1, 0));
    t.input.tap('dash');
    t.run(0.08);
    expect(t.count('hitWall')).toBe(1);
    expect(t.ch.tags.has('invulnerable')).toBe(false);
  });

  it('has a cooldown, and can interrupt a jump (higher priority)', () => {
    const t = makeBody();
    t.run(0.1);
    t.input.press('jump');
    t.run(0.1);
    t.input.tap('dash');
    t.run(DT);
    expect(t.ac.current?.id).toBe('dash');
    t.input.release('jump');
    t.run(0.3);
    t.input.tap('dash');
    t.run(DT);
    expect(t.count('dash')).toBe(1); // 0.6 s cooldown not over
    t.run((dash.cooldown as number));
    t.input.tap('dash');
    t.run(DT);
    expect(t.count('dash')).toBe(2);
  });
});
