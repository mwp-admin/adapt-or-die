// The map's teleport rule, as pure data: when the knight may jump, and to which chambers.
import type { MinimapRoom } from './minimap';

/** What blocks a jump: a fight on (living germs, a locked chamber) or the boss fight. */
export interface TeleportContext {
  germsAlive: number;
  fighting: boolean;
  locked: boolean;
  bossFight: boolean;
}

export function canTeleport(c: TeleportContext): boolean {
  return c.germsAlive === 0 && !c.fighting && !c.locked && !c.bossFight;
}

/** The chambers one may jump to: visited, cleared (or the start / Gene Shaper, which hold no fight), never the boss arena or where one stands. */
export function teleportTargets(rooms: readonly MinimapRoom[]): MinimapRoom[] {
  return rooms.filter((r) => r.visited && !r.current && r.chamber.kind !== 'boss' && (r.cleared || r.chamber.kind === 'start' || r.chamber.kind === 'shop'));
}
