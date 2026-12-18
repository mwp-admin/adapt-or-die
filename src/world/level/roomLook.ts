// What a chamber looks like, as pure data: its room type (the one its minimap icon shows) and its tissue palette (how deep along
// the main path it lies). LevelView, Environment and the dressing scatter read this; nothing here touches Three.js.
import type { DressingTuning, RoomType } from '../../core/content/schema';
import { chamberRect, type Chamber, type LevelDef } from './generate';
import type { Rect } from './walls';

/**
 * The room type of a chamber: `start` (home icon), `boss`, `chest` (holds a cyst), `antechamber` (the last fight before the
 * boss chamber, on the main path) or `combat` (every other fight).
 */
export function roomType(level: LevelDef, c: Chamber): RoomType {
  if (c.kind === 'start' || c.kind === 'shop') return 'start'; // the Gene Shaper is a calm room: it borrows the start chamber's light, props and music bed
  if (c.kind === 'boss') return 'boss';
  if (level.chests.some((k) => k.chamber === c.id)) return 'chest';
  if (c.onPath && c.id === antechamberId(level)) return 'antechamber';
  return 'combat';
}

/** The main-path chamber just before the boss's: the one with the greatest `section` below the boss. */
export function antechamberId(level: LevelDef): string | null {
  let best: Chamber | null = null;
  for (const c of level.chambers) if (c.onPath && c.kind === 'combat' && (!best || c.section > best.section)) best = c;
  return best?.id ?? null;
}

/** Index of the palette a place `section` (0..1) along the main path takes: the last whose `from` it has reached. */
export function paletteIndex(palettes: DressingTuning['palettes'], section: number): number {
  let at = 0;
  palettes.forEach((p, i) => {
    if (section >= p.from && p.from >= palettes[at]!.from) at = i;
  });
  return at;
}

/** Palette index of a chamber. */
export const chamberPalette = (level: LevelDef, tune: DressingTuning, c: Chamber): number => paletteIndex(tune.palettes, c.section);

const distTo = (r: Rect, x: number, z: number): number => Math.hypot(Math.max(r.x0 - x, x - r.x1, 0), Math.max(r.z0 - z, z - r.z1, 0));

/** Metres over which a chamber's palette fades out past its edge (so a corridor shades from one room's tissue to the next). */
export const PALETTE_REACH = 3;

/**
 * How much of each palette stands at (x, z): weights over `tune.palettes` that sum to 1. Inside a chamber that is its own palette
 * alone; in a corridor the two chambers it joins blend by how close each is.
 * `out` is filled and returned (the floor asks once per vertex, so it allocates nothing).
 */
export function paletteWeights(level: LevelDef, tune: DressingTuning, x: number, z: number, out: number[] = []): number[] {
  out.length = tune.palettes.length;
  out.fill(0);
  let sum = 0;
  for (const c of level.chambers) {
    const d = distTo(chamberRect(c), x, z) / PALETTE_REACH;
    const w = Math.exp(-d * d);
    out[chamberPalette(level, tune, c)]! += w;
    sum += w;
  }
  if (sum <= 0) out[0] = 1;
  else for (let i = 0; i < out.length; i++) out[i]! /= sum;
  return out;
}
