import type { Box, Circle } from './collide';
import type { Interactable, Zone } from './interactables';
import layout from './town.layout.json';

export type TownLayout = typeof layout;
export type BuildingSpec = TownLayout['buildings'][number];

/** An E spot (a ground zone round a building: stand anywhere in it), before the scene attaches behaviour. `id` is 'gate' or a building id (the Tree included). */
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

/** A building's E zone: its footprint grown by the margin on every side, corners rounded. */
export function buildingZone(b: BuildingSpec, l: TownLayout = layout): Zone {
  const m = (b as { zoneMargin?: number }).zoneMargin ?? l.zones.margin;
  return { kind: 'rect', x: b.x, z: b.z, hx: b.w / 2 + m, hz: b.d / 2 + m, corner: l.zones.corner };
}

/** The Tree's E zone: a circle round the trunk. */
export function treeZone(l: TownLayout = layout): Zone {
  return { kind: 'circle', x: l.tree.x, z: l.tree.z, r: l.tree.radius + l.zones.margin };
}

/** The gate's E zone: both posts and the walk-through between them, plus `zoneMargin` on every side (the player comes from the town or from the north edge). */
export function gateZone(l: TownLayout = layout): Zone {
  const g = l.gate;
  return { kind: 'rect', x: g.x, z: g.z, hx: g.w / 2 + g.zoneMargin, hz: g.d / 2 + g.zoneMargin, corner: l.zones.corner };
}

/**
 * What the player can bump into or press E on, derived from the layout.
 * Every building blocks its whole footprint at every level (only the look grows), the Tree blocks its trunk, the gate is walk-through.
 */
export function buildTownModel(l: TownLayout = layout): TownModel {
  const boxes: Box[] = l.buildings.map((b) => ({ x: b.x, z: b.z, hx: b.w / 2, hz: b.d / 2 }));
  const circles: Circle[] = [{ x: l.tree.x, z: l.tree.z, r: l.tree.radius }];
  const spots: Spot[] = [
    { id: l.tree.id, label: l.tree.name, x: l.tree.pad.x, z: l.tree.pad.z, zone: treeZone(l) },
    { id: l.gate.id, label: l.gate.name, x: l.gate.pad.x, z: l.gate.pad.z, zone: gateZone(l) },
    ...l.buildings.map((b) => ({ id: b.id, label: b.name, x: b.pad.x, z: b.pad.z, zone: buildingZone(b, l) })),
  ];
  return { boxes, circles, spots };
}
