import { describe, expect, it } from 'vitest';
import { ContentStore } from '../core';
import { dataFiles } from '../core/content/dataFiles';
import { cardStyle } from './theme';

const hud = ContentStore.load(dataFiles).store!.content.tuning.hud;
const defs = [...ContentStore.load(dataFiles).store!.content.adaptations.values()];

describe('card style', () => {
  it('risky adaptations get the risky look, whatever their tags', () => {
    const s = cardStyle({ kind: 'mod', tags: ['projectile'], risk: 'risky' }, hud);
    expect(s).toMatchObject({ risky: true, icon: hud.risky.icon, color: hud.risky.color });
  });
  it('the first listed tag wins, so the order in hud.json decides', () => {
    const [first, second] = hud.tags;
    const s = cardStyle({ kind: 'mod', tags: [second!.tag, first!.tag], risk: 'safe' }, hud);
    expect(s.label).toBe(first!.label);
  });
  it('no known tag: falls back to the kind', () => {
    expect(cardStyle({ kind: 'rewrite', tags: ['nothing'], risk: 'safe' }, hud).label).toBe(hud.kinds.rewrite!.label);
  });
  it('every adaptation in data gets an icon, and every kind has a fallback', () => {
    for (const d of defs) expect(cardStyle(d, hud).icon.length).toBeGreaterThan(0);
    for (const k of ['proc', 'mod', 'rewrite']) expect(hud.kinds[k]).toBeDefined();
  });
  it('different tags look different (an icon per tag, not one icon for all)', () => {
    expect(new Set(hud.tags.map((t) => t.icon)).size).toBe(hud.tags.length);
  });
});
