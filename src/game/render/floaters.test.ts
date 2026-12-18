import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FloaterSkin, floaterKind, setFloaters, type FloaterKind } from './floaters';
import { runSetup } from '../../meta/runSetup';
import { loadMeta } from '../../meta/loader';
import { Town } from '../../meta/town';
import { readDataDir } from '../../core/content/readDataDir';
import { loadContent } from '../../core/content/loader';

const look = loadContent(readDataDir('data')).content!.tuning.scene.atmosphere.floaters;
const town = () => new Town(loadMeta(readDataDir('data/meta')).meta!);

afterEach(() => setFloaters(null));

describe('floaters by region', () => {
  it('gut floats red cells, lungs air bubbles, brain electric clouds', () => {
    const t = town();
    expect(runSetup(t, 'gut').floaters).toBe('cells');
    expect(runSetup(t, 'lungs').floaters).toBe('bubbles');
    expect(runSetup(t, 'brain').floaters).toBe('clouds');
  });

  it('with no region (the town, the plain arena) the floaters are red cells', () => {
    expect(floaterKind()).toBe('cells');
    setFloaters('bubbles');
    expect(floaterKind()).toBe('bubbles');
    setFloaters(null);
    expect(floaterKind()).toBe('cells');
  });
});

describe('FloaterSkin', () => {
  const make = (kind: { v: FloaterKind }) => {
    const geometry = new THREE.CylinderGeometry();
    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.InstancedMesh(geometry, material, 4);
    for (let i = 0; i < 4; i++) mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(i + 1, i + 1, i + 1));
    return { mesh, geometry, material, skin: new FloaterSkin(mesh, () => kind.v) };
  };

  it('cells keep their own body; bubbles and clouds swap it and cells put it back', () => {
    const kind = { v: 'cells' as FloaterKind };
    const { mesh, geometry, material, skin } = make(kind);
    skin.update(0.016, look);
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.material).toBe(material);
    kind.v = 'bubbles';
    skin.update(0.016, look);
    expect(mesh.geometry).not.toBe(geometry);
    const bubble = mesh.material as THREE.MeshBasicMaterial;
    expect(bubble).not.toBe(material);
    expect(bubble.transparent).toBe(true);
    expect(bubble.depthWrite).toBe(false);
    kind.v = 'clouds';
    skin.update(0.016, look);
    expect(mesh.material).not.toBe(bubble);
    expect((mesh.material as THREE.MeshBasicMaterial).blending).toBe(THREE.AdditiveBlending);
    kind.v = 'cells';
    skin.update(0.016, look);
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.material).toBe(material);
  });

  it('never touches the instances: size, count and motion are the cells\' own', () => {
    const kind = { v: 'clouds' as FloaterKind };
    const { mesh, skin } = make(kind);
    const before = Array.from(mesh.instanceMatrix.array);
    skin.update(0.5, look);
    expect(Array.from(mesh.instanceMatrix.array)).toEqual(before);
    expect(mesh.count).toBe(4);
  });

  it('the soft looks read their numbers live from the tuning and run a clock', () => {
    const kind = { v: 'bubbles' as FloaterKind };
    const { mesh, skin } = make(kind);
    skin.update(0.25, look);
    skin.update(0.25, { ...look, bubbles: { ...look.bubbles, opacity: 0.5 } });
    const u = (mesh.material as THREE.Material).userData.floater as { uT: { value: number }; uA: { value: THREE.Vector4 } };
    expect(u.uT.value).toBeCloseTo(0.5);
    expect(u.uA.value.x).toBe(0.5);
  });
});
