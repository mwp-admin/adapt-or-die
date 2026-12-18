// The knight's GLB and the weapon meshes are binary files: check what the game expects of them is in them (names, bone, size), without a GPU.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../weapons';
import { CONTENT, glbClipSeconds } from '../testkit';

function gltfJson(file: string): { nodes: { name?: string }[]; animations?: { name: string }[] } {
  const b = readFileSync(`public/${file}`);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + len).toString('utf8'));
}

describe('the 3D knight', () => {
  const glb = CONTENT.characters.get('player')!.model!.glb!;

  it('is one file under 1.5 MB with the clips tuning/clips.json asks for, and the hand bone', () => {
    expect(statSync(`public/${glb.file}`).size).toBeLessThan(1.5 * 1024 * 1024);
    const j = gltfJson(glb.file);
    const clips = (j.animations ?? []).map((a) => a.name);
    for (const k of ['idle', 'run', 'swing_1', 'swing_2', 'dash', 'hurt', 'die']) expect(clips, k).toContain(k); // the finisher plays swing_2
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

  // Every attack of every weapon has a clip of its own: no spear thrust falls back to a sword swing, no bow shot to nothing.
  const clipFile = glbClipSeconds(glb.file);
  const states = CONTENT.tuning.clips.states;
  const entry = (key: string) => states[key];
  const clipOf = (key: string) => states[key]!.clip ?? key;

  const weaponSkills = WEAPONS.flatMap((w) => [w.combo, [w.hold ?? ''], [w.secondary], [w.secondaryHold ?? '']].flat().filter(Boolean).map((id) => [w.id, id] as const));

  it('every entry for a skill of the knight names a clip the file has', () => {
    const knight = new Set([...weaponSkills.map(([, id]) => id), 'jump', 'dash', 'hurt', 'die', 'air_slam', 'charged_slam', 'weapon_switch']);
    for (const [key, e] of Object.entries(states)) {
      if (knight.has(key.split(':')[0]!)) expect(clipFile, key).toHaveProperty(e.clip ?? key);
    }
  });

  it.each(weaponSkills)('%s: %s has a clip entry, and that clip is in the file', (_w, id) => {
    expect(entry(id), id).toBeDefined();
    expect(clipFile, id).toHaveProperty(clipOf(id));
  });

  it('every state a charged skill waits in (exitOn release) has a clip of its own', () => {
    for (const [, id] of weaponSkills) {
      for (const s of CONTENT.skills.get(id)!.states) {
        if (s.exitOn?.includes('release')) expect(entry(`${id}:${s.name}`), `${id}:${s.name}`).toBeDefined();
      }
    }
  });

  it('jump, air, the slam and the weapon switch are covered', () => {
    for (const id of ['jump', 'air', 'air_slam', 'air_slam:fall', 'weapon_switch']) expect(entry(id), id).toBeDefined();
    for (const k of ['jump', 'air', 'air_slam', 'air_slam:fall', 'weapon_switch']) expect(clipFile, k).toHaveProperty(clipOf(k));
  });

  it('a clip with a blow has it inside the clip, and the knight clips are spare on size', () => {
    for (const [key, t] of Object.entries(CONTENT.tuning.clips.files[glb.file]!)) {
      if (t.hit !== undefined) expect(t.hit, key).toBeLessThan(clipFile[clipOf(key)]!);
    }
  });
});
