// The Colony Colossus GLB is a binary file: check what the data expects of it is in it, without a GPU.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';

function clipNames(file: string): string[] {
  const b = readFileSync(`public/${file}`);
  const len = b.readUInt32LE(12);
  return (JSON.parse(b.subarray(20, 20 + len).toString('utf8')).animations ?? []).map((a: { name: string }) => a.name);
}

describe('the 3D Colony Colossus', () => {
  const def = CONTENT.characters.get('colony_colossus')!;
  const glb = def.model!.glb!;

  it('is one file under 2 MB with every clip the data maps to', () => {
    expect(statSync(`public/${glb.file}`).size).toBeLessThan(2 * 1024 * 1024);
    const clips = clipNames(glb.file);
    for (const k of ['idle', 'move', 'entrance', 'smash', 'stomp', 'spray', 'ram', 'burst', 'stagger', 'die']) expect(clips, k).toContain(k);
    for (const [entry, name] of Object.entries(glb.clipNames!)) expect(clips, entry).toContain(name);
  });

  it('every skill it casts and its death have a clip entry, and timings are for this file', () => {
    const entries = CONTENT.tuning.clips.states;
    // an entry is the skill's own or one per state (`colossus_ram:charge`)
    for (const slot of Object.values(def.slots)) for (const id of slot?.tap ?? []) expect(Object.keys(entries).some((k) => k === id || k.startsWith(`${id}:`)), id).toBe(true);
    expect(entries[def.reactions.death!]).toBeDefined();
    expect(entries.entrance).toBeDefined();
    expect(Object.keys(CONTENT.tuning.clips.files)).toContain(glb.file);
  });

  it('keeps the old boss body loadable (`?oldboss`)', () => {
    const old = def.altModels.oldboss!;
    expect(old.glb).toBeUndefined();
    expect(existsSync(`public/${glb.file}`)).toBe(true);
  });
});
