import { expect, it } from 'vitest';
import { nearestInteractable, type Zone, zoneDepth, zonesOverlap } from './interactables';

const circle = (x: number, z: number, r: number): Zone => ({ kind: 'circle', x, z, r });
const mk = (id: string, zone: Zone) => ({ id, label: id, x: zone.x, z: zone.z, zone, onInteract: () => {} });

it('picks the zone the point stands deepest in, else null', () => {
  const list = [mk('a', circle(0, 0, 3)), mk('b', circle(2, 0, 3))];
  expect(nearestInteractable(list, 1.8, 0)?.id).toBe('b');
  expect(nearestInteractable(list, 0.5, 0)?.id).toBe('a');
  expect(nearestInteractable(list, 20, 20)).toBeNull();
});

it('a rounded rectangle: inside along its sides and in the middle, out past the edge and past a rounded corner', () => {
  const r: Zone = { kind: 'rect', x: 0, z: 0, hx: 6, hz: 4, corner: 2 };
  expect(zoneDepth(r, 0, 0)).toBeCloseTo(4);
  expect(zoneDepth(r, 5.9, 0)).toBeGreaterThan(0);
  expect(zoneDepth(r, 0, -3.9)).toBeGreaterThan(0);
  expect(zoneDepth(r, 6.1, 0)).toBeLessThan(0);
  expect(zoneDepth(r, 5.9, 3.9)).toBeLessThan(0); // the corner is cut
  expect(zoneDepth(r, 5, 3)).toBeGreaterThan(0);
});

it('overlap: apart, touching and nested', () => {
  const a = circle(0, 0, 2);
  expect(zonesOverlap(a, circle(5, 0, 2))).toBe(false);
  expect(zonesOverlap(a, circle(3.5, 0, 2))).toBe(true);
  expect(zonesOverlap(a, circle(0, 0, 9))).toBe(true);
  expect(zonesOverlap(a, { kind: 'rect', x: 5, z: 0, hx: 2, hz: 2, corner: 0.5 }, 0.5)).toBe(false);
});
