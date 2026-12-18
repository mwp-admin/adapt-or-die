// The knight's GLB and the weapon meshes are binary files: check what the game expects of them is in them (names, bone, size), without a GPU.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../weapons';
import { CONTENT } from '../testkit';

function gltfJson(file: string): { nodes: { name?: string }[]; animations?: { name: string }[] } {
  const b = readFileSync(`public/${file}`);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + len).toString('utf8'));
}

describe('the 3D knight', () => {
  const glb = CONTENT.characters.get('player')!.model!.glb!;

  it('is one file under 1.5 MB with the 8 clips tuning/clips.json asks for, and the hand bone', () => {
    expect(statSync(`public/${glb.file}`).size).toBeLessThan(1.5 * 1024 * 1024);
    const j = gltfJson(glb.file);
    const clips = (j.animations ?? []).map((a) => a.name);
    for (const k of ['idle', 'run', 'swing_1', 'swing_2', 'swing_3', 'dash', 'hurt', 'die']) expect(clips, k).toContain(k);
    expect(j.nodes.map((n) => n.name)).toContain(glb.handBone);
  });

  it('keeps the old knight loadable (`?oldknight`) and the timings are for the new file only', () => {
    const old = CONTENT.characters.get('player')!.altModels.oldknight!.glb!;
    expect(old.file).not.toBe(glb.file);
    expect(existsSync(`public/${old.file}`)).toBe(true);
    expect(Object.keys(CONTENT.tuning.clips.files)).toContain(glb.file);
    expect(Object.keys(CONTENT.tuning.clips.files)).not.toContain(old.file);
  });

  it('every weapon names a weapon mesh that exists', () => {
    for (const w of WEAPONS) expect(existsSync(`public/${w.held!.file}`), w.id).toBe(true);
  });
});
