// A biome leans the arena's look toward one colour: fog, lights, floor and walls (data/meta/incursions/*.json `tint`).
// Environment reads its numbers through `tinted(cfg)`; with no tint set that is the very same object, so nothing changes.
import * as THREE from 'three';
import type { SceneTuning } from '../../core/content/schema';

export interface Tint {
  color: string;
  mix: number;
}

let current: Tint | null = null;
let memo: { src: SceneTuning; key: string; out: SceneTuning } | null = null;

/** The tint for the run that is starting (null = the plain arena). The floor re-bakes on the next Environment update. */
export function setBiomeTint(t: Tint | null): void {
  current = t;
}

export function biomeTint(): Tint | null {
  return current;
}

const lean = (from: string, to: THREE.Color, mix: number): string => '#' + new THREE.Color(from).lerp(to, mix).getHexString();

/** `cfg` with its colours moved toward the current tint. Cached per (cfg object, tint), so calling it every frame allocates nothing. */
export function tinted(cfg: SceneTuning): SceneTuning {
  if (!current) return cfg;
  const key = `${current.color}:${current.mix}`;
  if (memo && memo.src === cfg && memo.key === key) return memo.out;
  const to = new THREE.Color(current.color);
  const m = current.mix;
  const out: SceneTuning = {
    ...cfg,
    fog: { ...cfg.fog, color: lean(cfg.fog.color, to, m) },
    lights: {
      ...cfg.lights,
      hemi: { ...cfg.lights.hemi, sky: lean(cfg.lights.hemi.sky, to, m), ground: lean(cfg.lights.hemi.ground, to, m) },
      key: { ...cfg.lights.key, color: lean(cfg.lights.key.color, to, m * 0.6) },
    },
    floor: {
      ...cfg.floor,
      cellColor: lean(cfg.floor.cellColor, to, m),
      edgeColor: lean(cfg.floor.edgeColor, to, m),
      texture: cfg.floor.texture && { ...cfg.floor.texture, tint: lean(cfg.floor.texture.tint, to, m) },
    },
    wall: { ...cfg.wall, color: lean(cfg.wall.color, to, m), emissive: lean(cfg.wall.emissive, to, m * 0.6) },
  };
  memo = { src: cfg, key, out };
  return out;
}
