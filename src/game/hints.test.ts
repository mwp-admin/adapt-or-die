import { describe, expect, it } from 'vitest';
import { Hints } from './hints';

const tuning = { id: 'hints' as const, list: { shell: { on: 'resisted' as const, text: 'SHELL', life: 2, color: '#fff', size: 0.6, height: 2.6 } } };
const resisted = { onPlayer: false, byPlayer: true, mul: 0.2 };

describe('Hints', () => {
  it('shows the resisted hint on the first resisted player hit, once per run', () => {
    const h = new Hints(() => tuning);
    expect(h.onDamaged(resisted)).toMatchObject({ id: 'shell', text: 'SHELL', life: 2 });
    expect(h.onDamaged(resisted)).toBeNull();
    h.reset();
    expect(h.onDamaged(resisted)).toMatchObject({ id: 'shell' });
  });

  it('ignores normal and boosted hits, hits on the player and hits the player did not deal', () => {
    const h = new Hints(() => tuning);
    expect(h.onDamaged({ ...resisted, mul: 1 })).toBeNull();
    expect(h.onDamaged({ ...resisted, mul: 1.5 })).toBeNull();
    expect(h.onDamaged({ ...resisted, mul: undefined })).toBeNull();
    expect(h.onDamaged({ ...resisted, onPlayer: true })).toBeNull();
    expect(h.onDamaged({ ...resisted, byPlayer: false })).toBeNull();
    expect(h.onDamaged(resisted)).not.toBeNull();
  });

  it('reads the data live (hot reload)', () => {
    let t = { ...tuning, list: {} } as typeof tuning;
    const h = new Hints(() => t);
    expect(h.onDamaged(resisted)).toBeNull();
    t = tuning;
    expect(h.onDamaged(resisted)).not.toBeNull();
  });
});
