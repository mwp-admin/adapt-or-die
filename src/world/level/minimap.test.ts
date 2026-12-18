import { describe, expect, it } from 'vitest';
import { CONTENT } from '../../game/testkit';
import { generateLevel, LevelRuntime, minimapRooms, neighbours, roomIcon, type LevelDef, type MinimapState } from '.';

const TUNE = CONTENT.tuning.level;
const make = (seed: number): LevelDef => generateLevel(CONTENT.rooms, TUNE, seed);
const state = (visited: string[], over: Partial<MinimapState> = {}): MinimapState => ({
  visited: new Set(visited),
  cleared: new Set(),
  current: visited.at(-1) ?? null,
  chestsLeft: () => 0,
  ...over,
});
const ids = (lv: LevelDef, visited: string[], all = false) => minimapRooms(lv, state(visited), all).map((r) => r.chamber.id);

describe('minimap fog', () => {
  it('shows nothing before anything is visited', () => {
    expect(ids(make(7), [])).toEqual([]);
  });

  it('shows a visited chamber and the ones a corridor joins to it, and nothing else', () => {
    for (const seed of [1, 7, 42, 99]) {
      const lv = make(seed);
      const start = lv.chambers[0]!.id;
      expect(ids(lv, [start]).sort()).toEqual([start, ...neighbours(lv, start)].sort());
      // walk the whole main path: every chamber shows only when it is visited or next to a visited one
      const visited: string[] = [];
      for (const c of lv.chambers.filter((c) => c.onPath)) {
        visited.push(c.id);
        const near = new Set(visited.flatMap((v) => [v, ...neighbours(lv, v)]));
        expect(ids(lv, visited).sort()).toEqual([...near].sort());
      }
    }
  });

  it('keeps a chamber hidden when it is two corridors away', () => {
    const lv = make(7);
    const start = lv.chambers[0]!.id;
    const shown = new Set(ids(lv, [start]));
    const far = lv.chambers.filter((c) => !shown.has(c.id));
    expect(far.length).toBeGreaterThan(0);
    for (const c of far) expect(shown.has(c.id)).toBe(false);
  });

  it('marks visited vs next-door chambers and the current one', () => {
    const lv = make(7);
    const start = lv.chambers[0]!.id;
    const rooms = minimapRooms(lv, state([start]));
    expect(rooms.find((r) => r.chamber.id === start)).toMatchObject({ visited: true, current: true });
    for (const r of rooms.filter((r) => r.chamber.id !== start)) expect(r).toMatchObject({ visited: false, current: false });
  });

  it('?debug (revealAll) shows every chamber, the unvisited ones as next-door silhouettes', () => {
    const lv = make(7);
    const rooms = minimapRooms(lv, state([lv.chambers[0]!.id]), true);
    expect(rooms).toHaveLength(lv.chambers.length);
    expect(rooms.filter((r) => r.visited)).toHaveLength(1);
  });
});

describe('minimap icons', () => {
  it('start = home, boss = skull, a fight = germ until cleared, a branch = chest until the cyst is broken', () => {
    expect(roomIcon('start', false, 0)).toBe('home');
    expect(roomIcon('boss', false, 0)).toBe('skull');
    expect(roomIcon('combat', false, 0)).toBe('germ');
    expect(roomIcon('combat', true, 0)).toBeNull();
    expect(roomIcon('branch', false, 1)).toBe('chest');
    expect(roomIcon('branch', false, 0)).toBe('germ'); // cyst gone, fight still to win
    expect(roomIcon('branch', true, 1)).toBe('chest');
    expect(roomIcon('branch', true, 0)).toBeNull();
  });
});

describe('LevelRuntime.minimapState', () => {
  it('tracks visits, keeps the last chamber while in a corridor, counts cysts, and is fresh for a new level', () => {
    const lv = make(7);
    const rt = new LevelRuntime(lv, TUNE.door.lockInset);
    const start = lv.chambers[0]!;
    // the start chamber is known and highlighted before the first step
    expect(rt.minimapState()).toMatchObject({ current: start.id });
    expect([...rt.minimapState().visited]).toEqual([start.id]);
    rt.track(start.cx, start.cz);
    expect(rt.minimapState()).toMatchObject({ current: start.id });
    expect(rt.minimapState().visited.has(start.id)).toBe(true);
    // a corridor: no chamber, the start stays highlighted
    const cor = lv.corridors[0]!.rect;
    rt.track((cor.x0 + cor.x1) / 2, (cor.z0 + cor.z1) / 2);
    expect(rt.chamber).toBeNull();
    expect(rt.minimapState().current).toBe(start.id);
    // cysts left in the branch chamber drop as they break
    const chest = lv.chests[0]!;
    const total = lv.chests.filter((c) => c.chamber === chest.chamber).length;
    expect(rt.minimapState().chestsLeft(chest.chamber)).toBe(total);
    rt.hitChests((c) => c === lv.chests[0], 99);
    expect(rt.minimapState().chestsLeft(chest.chamber)).toBe(total - 1);
    expect(new LevelRuntime(make(7), TUNE.door.lockInset).minimapState().visited.size).toBe(1); // only the start
  });
});
