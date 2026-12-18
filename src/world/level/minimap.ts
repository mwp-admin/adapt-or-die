// The minimap's rule, as pure data: which chambers show, which one is the current one and what each still holds.
// A chamber shows when it was visited or a corridor joins it to a visited one (the fog); everything else is hidden.
import type { Chamber, ChamberKind, LevelDef } from './generate';

export type MinimapIcon = 'home' | 'germ' | 'chest' | 'skull' | 'shaper';

/** What the run knows: the runtime fills this in (see LevelRuntime.minimapState). */
export interface MinimapState {
  visited: ReadonlySet<string>;
  cleared: ReadonlySet<string>;
  /** the chamber to highlight: where the player is, or the last one they were in while in a corridor */
  current: string | null;
  /** cysts still standing in a chamber */
  chestsLeft(id: string): number;
}

export interface MinimapRoom {
  chamber: Chamber;
  visited: boolean;
  current: boolean;
  /** a fight chamber whose fight is over */
  cleared: boolean;
  /** what the chamber still holds; null once used up */
  icon: MinimapIcon | null;
}

/** The chambers a corridor joins to `id`. */
export function neighbours(level: LevelDef, id: string): string[] {
  return level.corridors.flatMap((c) => (c.from === id ? [c.to] : c.to === id ? [c.from] : []));
}

/** The icon a chamber shows: its content, until that is used up (a cleared fight, a broken cyst). */
export function roomIcon(kind: ChamberKind, cleared: boolean, chestsLeft: number): MinimapIcon | null {
  if (kind === 'start') return 'home';
  if (kind === 'boss') return 'skull';
  if (kind === 'shop') return 'shaper'; // the machine is never used up
  if (kind === 'combat') return !cleared ? 'germ' : chestsLeft > 0 ? 'chest' : null;
  return chestsLeft > 0 ? 'chest' : !cleared ? 'germ' : null;
}

/** The chambers to draw, in level order. `revealAll` (?debug) shows every chamber as if next to a visited one. */
export function minimapRooms(level: LevelDef, s: MinimapState, revealAll = false): MinimapRoom[] {
  const shown = new Set<string>(revealAll ? level.chambers.map((c) => c.id) : s.visited);
  if (!revealAll) for (const id of s.visited) for (const n of neighbours(level, id)) shown.add(n);
  return level.chambers
    .filter((c) => shown.has(c.id))
    .map((chamber) => {
      const cleared = s.cleared.has(chamber.id);
      return { chamber, visited: s.visited.has(chamber.id), current: chamber.id === s.current, cleared, icon: roomIcon(chamber.kind, cleared, s.chestsLeft(chamber.id)) };
    });
}
