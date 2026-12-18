import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import layout from './town.layout.json';
import { buildRuin, hashSeed, visibleAt } from './townRuins';

type BuildingSpec = (typeof layout.buildings)[number];
const spec = (b: BuildingSpec) => ({ w: b.w, d: b.d, h: b.h, color: b.color, accent: b.accent });
const shown = (g: THREE.Group): number => g.children.filter((c) => c.visible).length;

describe('visibleAt', () => {
  it('shows everything at level 0 and nothing at the top level', () => {
    for (const hideAt of [1, 2, 3]) {
      expect(visibleAt(hideAt, 0)).toBe(true);
      expect(visibleAt(hideAt, 3)).toBe(false);
    }
  });
  it('clears piece by piece: a piece that goes at 2 is still there at 1', () => {
    expect(visibleAt(2, 1)).toBe(true);
    expect(visibleAt(2, 2)).toBe(false);
    expect(visibleAt(1, 1)).toBe(false);
  });
});

describe('buildRuin', () => {
  it('ruins every building the same way every time, and each differently', () => {
    const [a, b] = layout.buildings as [BuildingSpec, BuildingSpec];
    const count = (x: BuildingSpec) => buildRuin(spec(x), hashSeed(x.id)).group.children.length;
    expect(count(a)).toBe(count(a));
    expect(buildRuin(spec(a), hashSeed(a.id)).group.children[2]!.position.x).not.toBe(buildRuin(spec(b), hashSeed(b.id)).group.children[2]!.position.x);
  });

  it('thins out as the building is rebuilt, and is gone at level 3', () => {
    for (const b of layout.buildings) {
      const ruin = buildRuin(spec(b), hashSeed(b.id));
      const n = [0, 1, 2, 3].map((l) => (ruin.setLevel(l), shown(ruin.group)));
      expect(n[0], b.id).toBeGreaterThan(n[1]!);
      expect(n[1], b.id).toBeGreaterThan(n[2]!);
      expect(n[2], b.id).toBeGreaterThan(n[3]!);
      expect(n[3]).toBe(0);
      expect(ruin.group.visible).toBe(false);
      expect(ruin.height).toBeGreaterThan(0);
      ruin.dispose();
    }
  });

  it('the tree is a stump and a fallen log, also gone at level 3', () => {
    const t = layout.tree;
    const ruin = buildRuin({ w: t.radius * 2, d: t.radius * 2, h: t.height, color: t.color, accent: t.accent, tree: true }, hashSeed(t.id));
    ruin.setLevel(0);
    expect(shown(ruin.group)).toBeGreaterThan(5);
    expect(ruin.height).toBeLessThan(t.height);
    ruin.setLevel(3);
    expect(ruin.group.visible).toBe(false);
  });
});
