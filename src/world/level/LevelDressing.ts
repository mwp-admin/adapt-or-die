// The dressing props of a level (veins, membrane growths, bubbles, bone shards, polyps): Meshy GLBs, one InstancedMesh per
// mesh of each prop so a level costs a handful of draw calls. Looks only, no collision. Where they stand: dressing.ts.
import * as THREE from 'three';
import type { DressingTuning } from '../../core/content/schema';
import { loadTownModel } from '../../scenes/townGlb';
import type { DressingSpot } from './dressing';
import type { Environment } from '../../game/render/Environment';

export class LevelDressing {
  readonly group = new THREE.Group();
  private disposed = false;
  private instanced: THREE.InstancedMesh[] = [];
  private materials: THREE.Material[] = [];
  /** the colour each palette gives a prop */
  private tints: THREE.Color[];

  constructor(
    readonly spots: readonly DressingSpot[],
    private readonly tune: DressingTuning,
    private readonly env: Environment,
    private readonly base = import.meta.env.BASE_URL,
  ) {
    this.tints = tune.palettes.map((p) => new THREE.Color(p.prop));
    void this.load(spots);
  }

  /** Props standing so far (they arrive as their files load; a file that fails to load is skipped). */
  placed = 0;

  private async load(spots: readonly DressingSpot[]): Promise<void> {
    await Promise.all(this.tune.props.map((prop, i) => this.place(prop, spots.filter((s) => s.prop === i))));
  }

  private async place(prop: DressingTuning['props'][number], spots: DressingSpot[]): Promise<void> {
    if (spots.length === 0) return;
    const m = await loadTownModel(prop.model, 1, 1, this.base);
    if (!m) return;
    if (this.disposed) {
      // the level was dropped while the file loaded: free what it made and add nothing
      this.free(m.root);
      return;
    }
    this.placed += spots.length;
    m.root.updateMatrixWorld(true);
    const at = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = (i: number): THREE.Color => this.tints[i] ?? this.tints[0]!;
    m.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mat = o.material as THREE.MeshPhysicalMaterial;
      if (prop.glow > 0) {
        mat.emissive.set(0xffffff);
        mat.emissiveMap = mat.map;
        mat.emissiveIntensity = prop.glow;
      }
      const inst = new THREE.InstancedMesh(o.geometry, mat, spots.length);
      spots.forEach((s, k) => {
        turn.setFromAxisAngle(up, s.yaw);
        // sunk a hair so the prop never floats on the lumpy floor
        at.compose(new THREE.Vector3(s.x, -0.04 * s.size, s.z), turn, new THREE.Vector3(s.size, s.size, s.size)).multiply(o.matrixWorld);
        inst.setMatrixAt(k, at);
      });
      // the palette of each prop's chamber tints it (white leaves the model as drawn)
      spots.forEach((s, k) => inst.setColorAt(k, tint(s.palette)));
      inst.castShadow = true;
      inst.receiveShadow = true;
      this.env.markShadows(inst);
      this.env.shade(inst);
      this.instanced.push(inst);
      this.materials.push(mat);
      this.group.add(inst);
    });
  }

  private free(root: THREE.Object3D): void {
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const mat = o.material as THREE.MeshPhysicalMaterial;
      mat.map?.dispose();
      mat.dispose();
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const inst of this.instanced) {
      inst.geometry.dispose();
      inst.dispose();
    }
    for (const m of this.materials) {
      (m as THREE.MeshPhysicalMaterial).map?.dispose();
      m.dispose();
    }
    this.group.removeFromParent();
  }
}
