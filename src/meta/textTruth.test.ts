import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { CONTENT } from '../game/testkit';

/** Every string under `x`, with where it was found. */
function strings(x: unknown, path: string, out: [string, string][]): [string, string][] {
  if (typeof x === 'string') out.push([path, x]);
  else if (Array.isArray(x)) x.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) strings(v, `${path}.${k}`, out);
  return out;
}

/** What the player reads in the town panels, the body map, the recap and the upgrade list. Text that says what the game is now is checked in the specs of its own screen. */
describe('player-facing text matches the game after v5', () => {
  const texts = (): [string, string][] => {
    const out: [string, string][] = [];
    const meta = readDataDir('data/meta') as Record<string, unknown>;
    for (const [file, json] of Object.entries(meta)) if (/^(buildings|perks|incursions)\//.test(file)) strings(json, file, out);
    for (const a of CONTENT.adaptations.values()) out.push([`adaptation ${a.id}`, `${a.name} ${a.desc ?? ''}`]);
    const d = CONTENT.tuning.deathcard;
    out.push(['deathcard', `${d.noAdaptations} ${d.titles.map((t) => t.subtitle).join(' ')} ${d.win.subtitle}`]);
    return out;
  };

  it('reads the texts it should', () => {
    expect(texts().length).toBeGreaterThan(40);
  });

  it('no armor, and no ranks (an upgrade has levels)', () => {
    for (const [what, text] of texts()) expect(text, what).not.toMatch(/\barmou?r\b|chitin|spiked membrane|\brank\b/i);
  });

  it('the first-boss wording is gone: the one boss with a fight leads every incursion', () => {
    for (const [what, text] of texts()) expect(text, what).not.toMatch(/first .* is led by/i);
  });

  it('the empty recap points at the Gene Shaper, where DNA is spent', () => {
    expect(CONTENT.tuning.deathcard.noAdaptations).toMatch(/Gene Shaper/);
  });
});
