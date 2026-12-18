import { describe, expect, it } from 'vitest';
import { canTeleport, teleportTargets, type MinimapRoom } from '.';

const calm = { germsAlive: 0, fighting: false, locked: false, bossFight: false };
const room = (id: string, kind: string, over: Partial<MinimapRoom> = {}): MinimapRoom =>
  ({ chamber: { id, kind } as MinimapRoom['chamber'], visited: true, current: false, cleared: false, icon: null, ...over });

describe('canTeleport', () => {
  it('is true when nothing fights', () => expect(canTeleport(calm)).toBe(true));
  it.each([{ germsAlive: 2 }, { fighting: true }, { locked: true }, { bossFight: true }])('is false in combat (%o)', (over) => {
    expect(canTeleport({ ...calm, ...over })).toBe(false);
  });
});

describe('teleportTargets', () => {
  it('lists cleared rooms, the start and the Gene Shaper; never the boss, the current room or an unvisited one', () => {
    const rooms = [
      room('a', 'start'),
      room('b', 'combat', { cleared: true }),
      room('c', 'combat'), // visited, fight not won
      room('d', 'shop'),
      room('e', 'boss', { cleared: true }),
      room('f', 'combat', { cleared: true, current: true }),
      room('g', 'combat', { cleared: true, visited: false }),
    ];
    expect(teleportTargets(rooms).map((r) => r.chamber.id)).toEqual(['a', 'b', 'd']);
  });
});
