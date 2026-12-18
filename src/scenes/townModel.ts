import type { Box, Circle } from './collide';
import type { Interactable } from './interactables';
import layout from './town.layout.json';

export type TownLayout = typeof layout;
export type BuildingSpec = TownLayout['buildings'][number];

/** An E spot (a ground pad: stand inside its radius), before the scene attaches behaviour. `id` is 'gate' or a building id (the Tree included). */
export type Spot = Omit<Interactable, 'onInteract'>;

export interface TownModel {
  boxes: Box[];
  circles: Circle[];
  spots: Spot[];
}

export const MAX_LEVEL = 3;

export function clampLevel(n: number): number {
  return Math.max(0, Math.min(MAX_LEVEL, Math.floor(Number.isFinite(n) ? n : 0)));
}

/**
 * What the player can bump into or press E on, derived from the layout.
 * Every building blocks its whole footprint at every level (only the look grows), the Tree blocks its trunk, the gate is walk-through.
 */
export function buildTownModel(l: TownLayout = layout): TownModel {
  const boxes: Box[] = l.buildings.map((b) => ({ x: b.x, z: b.z, hx: b.w / 2, hz: b.d / 2 }));
  const circles: Circle[] = [{ x: l.tree.x, z: l.tree.z, r: l.tree.radius }];
  const spots: Spot[] = [
    { id: l.tree.id, label: l.tree.name, x: l.tree.pad.x, z: l.tree.pad.z, radius: l.tree.pad.r },
    { id: l.gate.id, label: l.gate.name, x: l.gate.pad.x, z: l.gate.pad.z, radius: l.gate.pad.r },
    ...l.buildings.map((b) => ({ id: b.id, label: b.name, x: b.pad.x, z: b.pad.z, radius: b.pad.r })),
  ];
  return { boxes, circles, spots };
}
