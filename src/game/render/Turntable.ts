// The final cell on a slow turntable (death card): its own small renderer and scene, drawn only while the card is open.
// The body is a plain copy of the player's (sphere + nose), with the same CellLook parts on it.
import * as THREE from 'three';
import type { DeathCardTuning } from '../../core/content/schema';
import { CellLook, type ResolvedLook } from './CellLook';

export class Turntable {
  readonly canvas = document.createElement('canvas');
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private spinner = new THREE.Group();
  private look: CellLook;
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private angle = 0;

  constructor(
    private radius: number,
    bodyColor: string,
    private cfg: () => DeathCardTuning['turntable'],
  ) {
    const c = cfg();
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(2, 4, 3);
    this.scene.add(sun);

    const r = radius;
    const mat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.4 });
    const nose = new THREE.MeshStandardMaterial({ color: 0xff8a3d });
    const body = new THREE.SphereGeometry(r, 32, 20);
    const cone = new THREE.ConeGeometry(r * 0.28, r * 0.7, 12);
    this.mats.push(mat, nose);
    this.geos.push(body, cone);
    const inner = new THREE.Group();
    const cell = new THREE.Mesh(body, mat);
    cell.position.y = r;
    const tip = new THREE.Mesh(cone, nose);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, r, r + r * 0.25);
    inner.add(cell, tip);
    this.spinner.add(inner);
    this.scene.add(this.spinner);
    this.look = new CellLook(inner, r, mat);
    this.resize(c.size);
  }

  private resize(px: number): void {
    this.renderer.setSize(px, px);
    this.canvas.style.cssText = `width:${px}px;height:${px}px;background:${this.cfg().background}`;
  }

  /** Puts the cell on the stand with these parts, facing the camera. */
  set(looks: ResolvedLook[]): void {
    const c = this.cfg();
    this.resize(c.size);
    this.look.set(looks);
    this.angle = 0;
    this.camera.position.set(0, this.radius * (1 + c.height), this.radius * c.distance);
    this.camera.lookAt(0, this.radius, 0);
  }

  /** Advances the spin and draws one frame. */
  render(dt: number): void {
    this.angle += this.cfg().spin * dt;
    this.spinner.rotation.y = this.angle;
    this.look.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.look.dispose();
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
    this.renderer.dispose();
  }
}
