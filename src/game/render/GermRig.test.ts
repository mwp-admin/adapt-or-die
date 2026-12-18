import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { skillHitTime, skillTime } from './ClipPlayer';
import { rigBody, rigBoneNames } from './GermRig';

const RIGGED = ['chaser', 'spitter', 'lobber', 'brute', 'bloater', 'shelled'];

/** a stand-in for a Tripo germ: one lumpy blob with a lobe each side, longest side along file +X (`yaw: -90` turns it to +Z) */
function fakeGlb() {
  const scene = new THREE.Group();
  const blob = new THREE.SphereGeometry(0.5, 24, 16);
  blob.scale(1, 0.9, 0.8);
  const lobes = new THREE.SphereGeometry(0.2, 12, 8);
  lobes.translate(0, 0, 0.45);
  const lobes2 = lobes.clone().translate(0, 0, -0.9);
  const merged = new THREE.BufferGeometry();
  const pos: number[] = [];
  for (const g of [blob, lobes, lobes2]) pos.push(...(g.toNonIndexed().getAttribute('position').array as Float32Array));
  merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  merged.computeVertexNormals();
  scene.add(new THREE.Mesh(merged, new THREE.MeshStandardMaterial()));
  const box = new THREE.Box3().setFromObject(scene);
  return { scene, size: box.getSize(new THREE.Vector3()), center: box.getCenter(new THREE.Vector3()) };
}

function build(id: string) {
  const def = CONTENT.characters.get(id)!.model!;
  const src = fakeGlb();
  const inner = new THREE.Group();
  const clone = src.scene.clone();
  inner.add(...clone.children);
  const clips = rigBody(inner, src, def.glb!, def.color);
  return { def, inner, clips, glb: def.glb! };
}

describe.each(RIGGED)('%s rig', (id) => {
  const { inner, clips, glb } = build(id);

  it('skins the mesh to the spine with weights that sum to 1 and indices inside the skeleton', () => {
    const skins: THREE.SkinnedMesh[] = [];
    inner.traverse((o) => o instanceof THREE.SkinnedMesh && skins.push(o));
    expect(skins.length).toBeGreaterThan(0);
    for (const m of skins) {
      const idx = m.geometry.getAttribute('skinIndex');
      const w = m.geometry.getAttribute('skinWeight');
      for (let i = 0; i < w.count; i++) {
        expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 4);
        for (const k of [0, 1, 2, 3]) if (w.getComponent(i, k) > 0) expect(idx.getComponent(i, k)).toBeLessThan(m.skeleton.bones.length);
      }
      const p = m.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true);
    }
  });

  it('names its bones rig_*, each once (Animator wiggles bare tail_N / tentacle_N nodes, and that would fight the clips)', () => {
    const names = rigBoneNames(inner);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThan(5);
    inner.traverse((o) => expect(/^(tail|cilia|tentacle|bubble)_\d+$/.test(o.name)).toBe(false));
  });

  it('every track drives a bone that exists', () => {
    const names = new Set(rigBoneNames(inner));
    for (const c of clips) for (const t of c.tracks) expect(names.has(t.name.split('.')[0]!), `${c.name}: ${t.name}`).toBe(true);
  });

  it('has the clips ClipPlayer asks for: idle, move (as `run`), one for each reaction and one for each attack the character casts', () => {
    const have = new Set(clips.map((c) => c.name));
    expect(glb.clipNames).toEqual({ run: 'move' });
    const def = CONTENT.characters.get(id)!;
    for (const k of ['idle', 'move', ...Object.values(def.reactions).filter(Boolean)]) expect(have.has(CONTENT.tuning.clips.states[k]?.clip ?? k), k).toBe(true); // a skill may play another's clip (`die_heavy` plays `die`)
    for (const slot of Object.values(def.slots)) for (const skill of slot?.tap ?? []) expect(have.has(skill), skill).toBe(true);
    for (const c of clips) expect(CONTENT.tuning.clips.states[c.name] ?? CONTENT.tuning.clips.states.run).toBeDefined();
  });

  it("lasts as long as the skill it plays for, and its blow lands on the skill's (the keys are authored at skill time)", () => {
    for (const c of clips) {
      const skill = CONTENT.skills.get(c.name);
      if (!skill) continue; // idle, move
      expect(c.duration, c.name).toBeCloseTo(skillTime(skill)!, 2);
      const hit = skillHitTime(skill);
      if (hit !== null) expect(CONTENT.tuning.clips.files[glb.file]?.[c.name]?.hit, c.name).toBeCloseTo(hit, 2);
    }
  });

  it('plays: every clip evaluates to finite bone transforms at its start, middle and end', () => {
    const mixer = new THREE.AnimationMixer(inner);
    for (const c of clips) {
      const action = mixer.clipAction(c);
      action.play();
      for (const t of [0, c.duration / 2, c.duration]) {
        mixer.setTime(t);
        inner.updateMatrixWorld(true);
        inner.traverse((o) => o.matrixWorld.elements.forEach((e) => expect(Number.isFinite(e), `${c.name}@${t} ${o.name}`).toBe(true)));
      }
      action.stop();
    }
  });
});

describe('the chaser rig', () => {
  it('opens its mandibles for the wind-up and has them shut at the bite', () => {
    const { inner, clips } = build('chaser');
    const clip = clips.find((c) => c.name === 'bite_lunge')!;
    const mixer = new THREE.AnimationMixer(inner);
    mixer.clipAction(clip).play();
    const jaw = inner.getObjectByName('rig_jaw_0')!;
    const spread = (t: number) => {
      mixer.setTime(t);
      return new THREE.Euler().setFromQuaternion(jaw.quaternion, 'YXZ').y;
    };
    // jaw 0 is the right-hand one: wider apart is a larger yaw
    expect(spread(0.75)).toBeGreaterThan(spread(0) + 0.5);
    expect(spread(1.0)).toBeLessThan(spread(0.75) - 0.5);
  });
});

describe('the lobber rig', () => {
  it('rocks its mortar back for the wind-up and kicks it forward at the throw, with the mortar vertices on the piece bone', () => {
    const { inner, clips } = build('lobber');
    const mixer = new THREE.AnimationMixer(inner);
    mixer.clipAction(clips.find((c) => c.name === 'lob_acid')!).play();
    const piece = inner.getObjectByName('rig_piece')!;
    const pitch = (t: number) => {
      mixer.setTime(t);
      return new THREE.Euler().setFromQuaternion(piece.quaternion, 'YXZ').x;
    };
    expect(pitch(0.78)).toBeLessThan(-0.15); // nose-up, back
    expect(pitch(0.85)).toBeGreaterThan(0.15); // the kick, on the skill's throw (clips.json hit 0.8)
    let onPiece = 0;
    let total = 0;
    inner.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh) || o.name === 'rig_flesh') return;
      const idx = o.geometry.getAttribute('skinIndex');
      const w = o.geometry.getAttribute('skinWeight');
      const bone = o.skeleton.bones.indexOf(piece as THREE.Bone);
      for (let i = 0; i < w.count; i++) {
        total++;
        for (const k of [0, 1, 2, 3]) if (idx.getComponent(i, k) === bone && w.getComponent(i, k) > 0.5) onPiece++;
      }
    });
    expect(onPiece).toBeGreaterThan(0);
    expect(onPiece).toBeLessThan(total); // the body is not on it
  });
});

describe('the brute rig', () => {
  it('raises both arms together for the smash and flares them to opposite sides', () => {
    const { inner, clips } = build('brute');
    const mixer = new THREE.AnimationMixer(inner);
    mixer.clipAction(clips.find((c) => c.name === 'brute_smash')!).play();
    mixer.setTime(0.95);
    const [a, b] = ['rig_lobe_0', 'rig_lobe_1'].map((n) => new THREE.Euler().setFromQuaternion(inner.getObjectByName(n)!.quaternion, 'YXZ'));
    expect(a!.x).toBeGreaterThan(0.5);
    expect(b!.x).toBeCloseTo(a!.x, 3);
    expect(a!.z).toBeCloseTo(-b!.z, 3);
    expect(Math.abs(a!.z)).toBeGreaterThan(0.3);
  });
});

describe('the bloater rig', () => {
  it('swells for the pop, then bursts and collapses on the skill\'s shockwave', () => {
    const { inner, clips } = build('bloater');
    const root = inner.getObjectByName('rig_root')!;
    const mixer = new THREE.AnimationMixer(inner);
    mixer.clipAction(clips.find((c) => c.name === 'bloater_pop')!).play();
    const size = (t: number) => {
      mixer.setTime(t);
      return root.scale.x;
    };
    expect(size(0.45)).toBeGreaterThan(1.1);
    expect(size(0.54)).toBeGreaterThan(size(0.45)); // the burst peak, just after the shockwave at 0.5
    expect(size(0.79)).toBeLessThan(0.2);
  });
});

describe('the shelled rig', () => {
  it('lifts its shell for the wind-up and slams it down on the bite, with the shell vertices on the piece bone', () => {
    const { inner, clips } = build('shelled');
    const mixer = new THREE.AnimationMixer(inner);
    mixer.clipAction(clips.find((c) => c.name === 'bite_lunge')!).play();
    const piece = inner.getObjectByName('rig_piece')!;
    const pitch = (t: number) => {
      mixer.setTime(t);
      return new THREE.Euler().setFromQuaternion(piece.quaternion, 'YXZ').x;
    };
    expect(pitch(0.78)).toBeLessThan(-0.25); // raised
    expect(pitch(0.84)).toBeGreaterThan(0.05); // down, on the bite (clips.json hit 0.8)
    let onPiece = 0;
    inner.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh) || o.name === 'rig_flesh') return;
      const idx = o.geometry.getAttribute('skinIndex');
      const w = o.geometry.getAttribute('skinWeight');
      const bone = o.skeleton.bones.indexOf(piece as THREE.Bone);
      for (let i = 0; i < w.count; i++) for (const k of [0, 1, 2, 3]) if (idx.getComponent(i, k) === bone && w.getComponent(i, k) > 0.5) onPiece++;
    });
    expect(onPiece).toBeGreaterThan(0);
  });
});
