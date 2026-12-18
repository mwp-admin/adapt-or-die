// Ore pickups on the floor: a small crystal shard tinted by its resource, bobbing and turning, thrown out of a break in an arc.
import * as THREE from 'three';
import type { OreTuning } from '../../core/content/schema';
import type { OreDrop } from '../ore/OrePouch';
import { launchPoint } from './DnaOrbs';

interface DropView {
  mesh: THREE.Mesh;
  halo: THREE.Sprite;
  phase: number;
  at: { x: number; y: number; z: number };
  color: string;
  resource: string;
}

export class OreDrops {
  private readonly views = new Map<OreDrop, DropView>();
  private readonly geo = new THREE.OctahedronGeometry(1, 0).scale(0.6, 1, 0.6);
  private readonly mats = new Map<string, { mesh: THREE.MeshStandardMaterial; halo: THREE.SpriteMaterial }>();
  private readonly haloTex: THREE.Texture;

  /** a pickup went into the pouch: the caller plays the sparkle and the sound */
  onCollect: ((resource: string, at: { x: number; y: number; z: number }, color: string) => void) | null = null;

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly tune: () => OreTuning,
    private readonly colorOf: (resource: string) => string,
  ) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.3)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.haloTex = new THREE.CanvasTexture(c);
  }

  private matsFor(resource: string) {
    let m = this.mats.get(resource);
    if (!m) {
      const color = new THREE.Color(this.colorOf(resource));
      m = {
        mesh: new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.1, roughness: 0.2, flatShading: true }),
        halo: new THREE.SpriteMaterial({ map: this.haloTex, color, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0.7 }),
      };
      this.mats.set(resource, m);
    }
    return m;
  }

  get count(): number {
    return this.views.size;
  }

  /** `drops` are the pickups alive this frame; `t` is seconds; `collector` is who picks them up (a pickup that vanishes next to it sparkles). */
  sync(drops: readonly OreDrop[], t: number, collector?: { x: number; z: number }): void {
    const p = this.tune().pickup;
    const live = new Set<OreDrop>(drops);
    for (const d of drops) {
      let v = this.views.get(d);
      if (!v) {
        const m = this.matsFor(d.resource);
        const mesh = new THREE.Mesh(this.geo, m.mesh);
        mesh.scale.setScalar(p.size);
        mesh.castShadow = true;
        const halo = new THREE.Sprite(m.halo);
        halo.scale.setScalar(p.size * 4);
        this.scene.add(mesh, halo);
        v = { mesh, halo, phase: d.x * 1.7 + d.z * 0.9, at: { x: d.x, y: d.y, z: d.z }, color: this.colorOf(d.resource), resource: d.resource };
        this.views.set(d, v);
      }
      // in the air the arc leads from the node to where it lies (the magnet moves `d` itself, so a pulled pickup is followed)
      const u = d.age / p.launch.time;
      const bob = Math.sin((t * p.bobHz + v.phase) * Math.PI * 2) * p.bobAmp;
      const at = u < 1 ? launchPoint(d.from, d, u, p.launch.height) : { x: d.x, y: d.y + bob, z: d.z };
      v.at = at;
      v.mesh.position.set(at.x, at.y, at.z);
      v.mesh.rotation.y = (t * p.spin + v.phase) * Math.PI * 2;
      v.mesh.rotation.z = 0.35;
      v.halo.position.set(at.x, at.y, at.z);
    }
    for (const [d, v] of this.views) {
      if (live.has(d)) continue;
      this.scene.remove(v.mesh, v.halo);
      this.views.delete(d);
      if (collector && Math.hypot(v.at.x - collector.x, v.at.z - collector.z) < 3) this.onCollect?.(v.resource, v.at, v.color);
    }
  }

  /** A new run: every pickup goes without a sparkle. */
  clear(): void {
    for (const v of this.views.values()) this.scene.remove(v.mesh, v.halo);
    this.views.clear();
  }

  dispose(): void {
    this.clear();
    this.geo.dispose();
    for (const m of this.mats.values()) (m.mesh.dispose(), m.halo.dispose());
    this.haloTex.dispose();
  }
}
