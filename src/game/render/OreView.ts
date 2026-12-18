// Ore nodes in a run: a cluster of crystal spikes tinted by the resource it holds (or the resource's own model, when it has one).
// It pulses, squashes and flashes on a hit, and shrinks away when it breaks (the burst and the pickups are the caller's).
import * as THREE from 'three';
import type { OreTuning } from '../../core/content/schema';
import type { OreNodeDef } from '../../world/level/oreNodes';
import { glbScene } from './Model';

interface NodeView {
  group: THREE.Group;
  body: THREE.Group;
  mats: THREE.MeshStandardMaterial[];
  glow: THREE.Sprite;
  glowMat: THREE.SpriteMaterial;
  color: THREE.Color;
  squash: number;
  flash: number;
  /** seconds since it broke (null while it stands) */
  broke: number | null;
  phase: number;
}

const BREAK_TIME = 0.14;

const hashf = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export class OreView {
  readonly group = new THREE.Group();
  private readonly views: NodeView[] = [];
  private readonly disposables: { dispose(): void }[] = [];
  private readonly glowTex = OreView.glowTexture();

  constructor(
    nodes: readonly OreNodeDef[],
    private readonly tune: () => OreTuning,
    /** a resource's tint and optional model file */
    private readonly resource: (id: string) => { color: string; model?: string | undefined } | undefined,
  ) {
    for (const n of nodes) this.add(n);
    this.disposables.push(this.glowTex);
  }

  private static glowTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  private add(n: OreNodeDef): void {
    const look = this.tune().look;
    const def = this.resource(n.resource);
    const color = new THREE.Color(def?.color ?? '#cccccc');
    const group = new THREE.Group();
    group.position.set(n.x, 0, n.z);
    const body = new THREE.Group();
    group.add(body);
    const mats: THREE.MeshStandardMaterial[] = [];
    const model = def?.model ? glbScene(def.model) : undefined;
    if (model) {
      // the resource's own model: fitted to the node's footprint and stood on the floor
      const m = model.clone(true);
      const box = new THREE.Box3().setFromObject(m);
      const size = box.getSize(new THREE.Vector3());
      const fit = (n.size * 1.4) / Math.max(size.x, size.y, size.z, 1e-3);
      m.scale.multiplyScalar(fit);
      m.position.y -= box.min.y * fit;
      body.add(m);
    } else {
      const crystal = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: look.glow, roughness: 0.22, metalness: 0.1, flatShading: true });
      const rock = new THREE.MeshStandardMaterial({ color: look.base, roughness: 0.9, flatShading: true });
      mats.push(crystal);
      const rockGeo = new THREE.DodecahedronGeometry(n.size * 0.42, 0);
      const base = new THREE.Mesh(rockGeo, rock);
      base.scale.set(1.1, 0.45, 1.1);
      base.position.y = n.size * 0.1;
      base.castShadow = true;
      body.add(base);
      const [lo, hi] = look.spikes;
      const count = lo + Math.floor(hashf(n.x, n.z) * (hi - lo + 1));
      const geo = new THREE.OctahedronGeometry(1, 0);
      this.disposables.push(rockGeo, geo, crystal, rock);
      for (let i = 0; i < count; i++) {
        const k = i === 0 ? 1 : 0.45 + 0.4 * hashf(n.x + i, n.z - i); // one tall central spike, the rest shorter and leaning out
        const a = i * 2.4 + hashf(n.z, i) * 0.8;
        const lean = i === 0 ? 0 : 0.25 + 0.3 * hashf(i, n.x);
        const spike = new THREE.Mesh(geo, crystal);
        const h = n.size * 1.1 * k;
        spike.scale.set(n.size * 0.17 * (0.8 + 0.4 * k), h, n.size * 0.17 * (0.8 + 0.4 * k));
        const r = i === 0 ? 0 : n.size * 0.22;
        spike.position.set(Math.cos(a) * r, h * 0.85, Math.sin(a) * r);
        spike.rotation.set(Math.sin(a) * lean, hashf(i, i) * 6, -Math.cos(a) * lean);
        spike.castShadow = true;
        body.add(spike);
      }
    }
    const glowMat = new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    const glow = new THREE.Sprite(glowMat);
    glow.position.y = n.size * 0.6;
    glow.scale.setScalar(n.size * 2.6);
    group.add(glow);
    this.disposables.push(glowMat);
    this.group.add(group);
    this.views.push({ group, body, mats, glow, glowMat, color, squash: 0, flash: 0, broke: null, phase: hashf(n.z, n.x) * 6.28 });
  }

  /** A swing landed on node `index`: it squashes and flares. */
  hit(index: number): void {
    const v = this.views[index];
    if (v && v.broke === null) v.squash = v.flash = 1;
  }

  /** The node's last hit: it flares and shrinks away. */
  breakNode(index: number): void {
    const v = this.views[index];
    if (v && v.broke === null) {
      v.broke = 0;
      v.flash = 1;
    }
  }

  update(time: number, dt: number): void {
    const look = this.tune().look;
    for (const v of this.views) {
      if (!v.group.visible) continue;
      v.squash = Math.max(0, v.squash - dt * 5);
      v.flash = Math.max(0, v.flash - dt * 6);
      let k = 1;
      if (v.broke !== null) {
        v.broke += dt;
        k = Math.max(0, 1 - v.broke / BREAK_TIME);
        if (k <= 0) {
          v.group.visible = false;
          continue;
        }
      }
      const beat = 0.5 + 0.5 * Math.sin(time * look.pulseHz * Math.PI * 2 + v.phase);
      const sq = v.squash;
      v.body.scale.set(k * (1 + 0.2 * sq), k * (1 - 0.25 * sq), k * (1 + 0.2 * sq));
      v.body.position.x = Math.sin(time * 70) * 0.04 * v.flash;
      for (const m of v.mats) {
        m.emissive.copy(v.color).lerp(new THREE.Color(look.flash), v.flash);
        m.emissiveIntensity = look.glow * (0.8 + 0.4 * beat) + v.flash * 1.6;
      }
      v.glowMat.opacity = k * (0.28 + 0.18 * beat + 0.5 * v.flash);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.views.length = 0;
  }
}
