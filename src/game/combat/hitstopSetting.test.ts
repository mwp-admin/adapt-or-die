import { afterEach, describe, expect, it } from 'vitest';
import { HitstopComponent } from './HitstopComponent';

describe('hitstop setting', () => {
  afterEach(() => (HitstopComponent.enabled = true));

  it('freezes by default', () => {
    const h = new HitstopComponent();
    h.freeze(0.1);
    expect(h.remaining).toBe(0.1);
  });

  it('off: a hit freezes nothing, a freeze already running finishes', () => {
    const h = new HitstopComponent();
    h.freeze(0.1);
    HitstopComponent.enabled = false;
    h.freeze(0.5);
    expect(h.remaining).toBe(0.1);
    const fresh = new HitstopComponent();
    fresh.freeze(0.3);
    expect(fresh.remaining).toBe(0);
  });
});
