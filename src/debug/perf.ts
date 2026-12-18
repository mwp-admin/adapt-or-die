// Frame cost probe: draw calls, triangles and frame times per frame, plus what is in the scene (skinned meshes, bones, shadow casters).
// Read through `window.__perf` (Playwright and the console); nothing here changes what is drawn.
import * as THREE from 'three';

export interface SceneCounts {
  meshes: number;
  skinned: number;
  bones: number;
  shadowCasters: number;
  materials: number;
  geometries: number;
}

/** What the visible part of `scene` holds. */
export function sceneCounts(scene: THREE.Object3D): SceneCounts {
  const mats = new Set<THREE.Material>();
  const geos = new Set<THREE.BufferGeometry>();
  const skeletons = new Set<THREE.Skeleton>();
  const c = { meshes: 0, skinned: 0, bones: 0, shadowCasters: 0 };
  scene.traverseVisible((o) => {
    if (!(o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) return;
    const m = o as THREE.Mesh;
    c.meshes++;
    if (m.castShadow) c.shadowCasters++;
    geos.add(m.geometry);
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    const sk = (m as THREE.SkinnedMesh).skeleton;
    if ((m as THREE.SkinnedMesh).isSkinnedMesh && sk) {
      c.skinned++;
      if (!skeletons.has(sk)) {
        skeletons.add(sk);
        c.bones += sk.bones.length;
      }
    }
  });
  return { ...c, materials: mats.size, geometries: geos.size };
}

export interface FrameStats {
  frames: number;
  fps: number;
  frameMs: number;
  /** the slowest 1% of frames, in ms */
  worstMs: number;
  renderMs: number;
  calls: number;
  triangles: number;
}

export class PerfProbe {
  private dts: number[] = [];
  private renders: number[] = [];
  private calls = 0;
  private tris = 0;
  private last = 0;
  /** ms from navigation start to the first rendered frame */
  firstFrameMs = 0;
  /** ms spent fetching and parsing the character GLBs */
  glbLoadMs = 0;
  /** characters still to warm in the town (-1 before the warm-up starts) */
  warmPending: () => number = () => -1;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Object3D) {
    renderer.info.autoReset = false; // the composer renders several passes a frame: count them all
  }

  /** Wraps the frame's render call: `probe.render(() => env.render())`. */
  render(draw: () => void): void {
    const t0 = performance.now();
    draw();
    const t1 = performance.now();
    const info = this.renderer.info;
    this.calls = info.render.calls;
    this.tris = info.render.triangles;
    info.reset();
    if (this.last) this.dts.push(t0 - this.last);
    this.last = t0;
    this.renders.push(t1 - t0);
    if (this.dts.length > 600) {
      this.dts.shift();
      this.renders.shift();
    }
    if (!this.firstFrameMs) this.firstFrameMs = performance.now();
  }

  /** Forgets the frame history (call before the stretch you want to measure). */
  reset(): void {
    this.dts.length = 0;
    this.renders.length = 0;
  }

  stats(): FrameStats {
    const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
    const sorted = [...this.dts].sort((a, b) => a - b);
    return {
      frames: this.dts.length,
      fps: 1000 / (mean(this.dts) || 1),
      frameMs: mean(this.dts),
      worstMs: sorted[Math.floor(sorted.length * 0.99)] ?? 0,
      renderMs: mean(this.renders),
      calls: this.calls,
      triangles: this.tris,
    };
  }

  counts(): SceneCounts {
    return sceneCounts(this.scene);
  }

  /** What the GPU holds: a program count that grows when a germ appears is a shader compile on that frame. */
  gpu(): { programs: number; geometries: number; textures: number; keys: string[] } {
    const i = this.renderer.info;
    return { keys: (i.programs ?? []).map((p) => `${p.name}|${p.cacheKey}`), programs: i.programs?.length ?? 0, geometries: i.memory.geometries, textures: i.memory.textures };
  }
}
