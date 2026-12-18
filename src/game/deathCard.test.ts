import { describe, expect, it } from 'vitest';
import { CONTENT } from './testkit';
import { buildDeathCard, fill, formatTime } from './deathCard';

const cfg = CONTENT.tuning.deathcard;
const run = { time: 125.4, won: false, chambers: 3, totalChambers: 5, kills: 17, dna: 9 };
const ids = [...CONTENT.adaptations.values()];

describe('deathCard', () => {
  it('formats time and fills {vars}, leaving unknown names visible', () => {
    expect(formatTime(125.4)).toBe('2:05');
    expect(fill('a {x} b {y}', { x: 1 })).toBe('a 1 b {y}');
  });

  it('with no adaptations: the plain title, the stats, and the empty line', () => {
    const m = buildDeathCard(cfg, run, [], CONTENT.adaptations);
    expect(m.title).toBe('DIED');
    expect(m.rows).toEqual([]);
    expect(m.empty).toBe(cfg.noAdaptations);
    const stat = (id: string) => m.stats.find((x) => x.id === id)!;
    expect(stat('time').value).toBe('2:05');
    expect(stat('chambers')).toMatchObject({ label: 'Chambers cleared', value: '3/5' });
    expect(stat('kills').value).toBe('17');
    expect(stat('dna').value).toBe('9');
    expect(stat('adaptations').value).toBe('0');
    expect(m.stats.map((x) => x.value).join('|')).not.toMatch(/\{/);
  });

  it('names the weapon of the run, or a dash when nothing was swung', () => {
    const weapon = (w?: string | null) => buildDeathCard(cfg, { ...run, weapon: w }, [], CONTENT.adaptations).stats.find((x) => x.id === 'weapon')!.value;
    expect(weapon('Spear')).toBe('Spear');
    expect(weapon(null)).toBe('–');
    expect(weapon()).toBe('–');
  });

  it('with adaptations: the ADAPTED title and one row each, rank as pips, risky ones in the risky colour', () => {
    const safe = ids.find((a) => a.risk === 'safe' && !a.rarity && a.maxRank >= 2)!;
    const risky = ids.find((a) => a.risk === 'risky') ?? { ...safe, id: 'x_risky', name: 'Reckless', risk: 'risky' as const };
    const defs = new Map(CONTENT.adaptations).set(risky.id, risky);
    const m = buildDeathCard(cfg, run, [{ id: safe.id, rank: 2 }, { id: risky.id, rank: 1 }], defs);
    expect(m.title).toBe('ADAPTED');
    expect(m.rows).toHaveLength(2);
    expect(m.rows[0]!.text).toContain(safe.name);
    expect(m.rows[0]!.text).toContain(cfg.pipOn.repeat(2) + cfg.pipOff.repeat(Math.max(0, safe.maxRank - 2)));
    expect(m.rows[0]!.color).toBe(cfg.safeColor);
    expect(m.rows[1]!.risky).toBe(true);
    expect(m.rows[1]!.color).toBe(cfg.riskyColor);
    expect(m.rows[1]!.text).toContain(cfg.riskyTag);
  });

  it('a shop upgrade has no cap: its row shows its level, not a wall of pips', () => {
    const up = ids.find((a) => a.rarity)!;
    const m = buildDeathCard(cfg, run, [{ id: up.id, rank: 12 }], CONTENT.adaptations);
    expect(m.rows[0]!.text).toBe(`${up.name}  Lv 12`);
    expect(m.rows[0]!.text).not.toContain(cfg.pipOn);
  });

  it('the card says whether the run was won, for its entrance', () => {
    expect(buildDeathCard(cfg, run, [], CONTENT.adaptations).won).toBe(false);
    expect(buildDeathCard(cfg, { ...run, won: true }, [], CONTENT.adaptations).won).toBe(true);
  });

  it('a won run gets the win headline whatever it owns', () => {
    expect(buildDeathCard(cfg, { ...run, won: true }, [], CONTENT.adaptations).title).toBe(cfg.win.text);
    expect(buildDeathCard(cfg, { ...run, won: true }, [{ id: ids[0]!.id, rank: 1 }], CONTENT.adaptations).title).toBe(cfg.win.text);
  });

  it('survives an adaptation id the content no longer has (shows the id)', () => {
    const m = buildDeathCard(cfg, run, [{ id: 'gone', rank: 1 }], CONTENT.adaptations);
    expect(m.rows[0]!.text).toContain('gone');
  });

  it('picks the title with the highest threshold reached, whatever the order in the data', () => {
    const c = { ...cfg, titles: [{ ...cfg.titles[1]!, minAdaptations: 3, text: 'THREE' }, cfg.titles[0]!, { ...cfg.titles[1]!, minAdaptations: 1, text: 'ONE' }] };
    const own = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, rank: 1 }));
    expect(buildDeathCard(c, run, own(0), CONTENT.adaptations).title).toBe('DIED');
    expect(buildDeathCard(c, run, own(2), CONTENT.adaptations).title).toBe('ONE');
    expect(buildDeathCard(c, run, own(5), CONTENT.adaptations).title).toBe('THREE');
  });
});
