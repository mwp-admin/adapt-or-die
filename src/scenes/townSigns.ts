import * as THREE from 'three';

/** data: town.layout.json `signs` (px are CSS pixels, margins are NDC fractions of the half-screen). */
export interface SignTuning {
  /** the sign's width as a share of the viewport width, clamped to minPx..maxPx */
  widthFrac: number;
  minPx: number;
  maxPx: number;
  /** keep-out from the screen edges (NDC); the bottom one clears the control hint and the E prompt */
  margin: { x: number; top: number; bottom: number };
  /** how far past the screen edge (NDC) a building's centre may be before its sign has faded out */
  fadeOut: number;
  /** 1/s: how fast a plate fades in or out */
  fadeSpeed: number;
}

export interface SignFit {
  /** the sign's centre on screen (NDC) */
  x: number;
  y: number;
  /** 0 (building well off screen) .. 1 */
  alpha: number;
}

/**
 * Where a building's sign sits on screen: over the building, pushed back inside the viewport when its
 * anchor would fall past an edge, and faded out once the building itself is off screen.
 * `anchor` and `base` are the sign's home and the building's ground centre, both in NDC.
 */
export function fitSign(anchor: { x: number; y: number }, base: { x: number; y: number }, halfW: number, halfH: number, t: SignTuning): SignFit {
  const lim = (half: number, m: number): number => Math.max(0, 1 - half - m);
  const lx = lim(halfW, t.margin.x);
  const x = clamp(anchor.x, -lx, lx);
  const y = clamp(anchor.y, -1 + halfH + t.margin.bottom, 1 - halfH - t.margin.top);
  const off = Math.max(Math.abs(base.x) - 1, base.y - 1, -1 - base.y, 0);
  return { x, y, alpha: 1 - clamp(off / t.fadeOut, 0, 1) };
}

/** The sign's pixel width for a viewport. */
export function signWidthPx(vw: number, t: SignTuning): number {
  return clamp(vw * t.widthFrac, t.minPx, t.maxPx);
}

/**
 * Which signs may show when their plates would overlap on screen. `items` come in priority order (nearest to the player first);
 * a sign is dropped when it overlaps a higher-priority one that is showing. Returns a 0/1 per item.
 */
export function declutter(items: { x: number; y: number; alpha: number }[], halfW: number, halfH: number): number[] {
  const kept: { x: number; y: number }[] = [];
  return items.map((it) => {
    if (it.alpha <= 0.01) return 0;
    if (kept.some((k) => Math.abs(k.x - it.x) < halfW * 2 && Math.abs(k.y - it.y) < halfH * 2)) return 0;
    kept.push(it);
    return 1;
  });
}

/** All the plates of a scene: fits each to the screen, drops the ones that would overlap, fades them in and out. */
export class SignBoard {
  private signs: Sign[] = [];

  add(sign: Sign): void {
    this.signs.push(sign);
  }

  /** Call after the camera moved; `focus` is the player (nearest sign wins an overlap). */
  update(camera: THREE.PerspectiveCamera, vw: number, vh: number, t: SignTuning, focus: THREE.Vector3, dt: number): void {
    const px = signWidthPx(vw, t);
    const order = [...this.signs].sort((p, q) => p.base.distanceToSquared(focus) - q.base.distanceToSquared(focus));
    const w = order.map((s) => s.want(camera, vw, vh, t));
    const ok = declutter(w.map((v) => v.fit), px / vw, (px * ASPECT) / vh);
    const k = 1 - Math.exp(-t.fadeSpeed * dt);
    order.forEach((s, i) => {
      const v = w[i]!;
      s.shown += (v.fit.alpha * ok[i]! - s.shown) * k;
      s.show(camera, vh, v.fit.x, v.fit.y, v.z, px, s.shown);
    });
  }

  dispose(): void {
    for (const s of this.signs) s.dispose();
  }
}

const W = 512;
const H = 112;
const ASPECT = H / W;

/** A building's name on a plate with its accent colour. A sprite, drawn over the scene, fitted to the screen each frame by `fit`. */
export class Sign {
  readonly sprite: THREE.Sprite;
  /** where the sign belongs: above the building, in world space */
  readonly anchor = new THREE.Vector3();
  /** the building's ground centre */
  readonly base = new THREE.Vector3();
  private mat: THREE.SpriteMaterial;
  private tex: THREE.CanvasTexture;
  /** opacity on screen: eases toward what the board wants */
  shown = 0;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  constructor(text: string, accent: string) {
    this.tex = plate(text, accent);
    this.mat = new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, fog: false });
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.renderOrder = 20;
  }

  place(x: number, z: number, y: number): void {
    this.base.set(x, 0, z);
    this.anchor.set(x, y, z);
  }

  setHeight(y: number): void {
    this.anchor.y = y;
  }

    /** Where the sign wants to be on screen and how visible (before the board sorts out overlaps). Call after the camera moved. */
  want(camera: THREE.PerspectiveCamera, vw: number, vh: number, t: SignTuning): { fit: SignFit; z: number; halfW: number; halfH: number } {
    const px = signWidthPx(vw, t);
    const halfW = px / vw;
    const halfH = (px * ASPECT) / vh;
    const a = this.a.copy(this.anchor).project(camera);
    const b = this.b.copy(this.base).project(camera);
    return { fit: fitSign(a, b, halfW, halfH, t), z: a.z, halfW, halfH };
  }

  /** Puts the sprite at a screen spot (NDC) with a constant pixel size, `shown` = its opacity. */
  show(camera: THREE.PerspectiveCamera, vh: number, x: number, y: number, z: number, px: number, shown: number): void {
    this.mat.opacity = shown;
    this.sprite.visible = shown > 0.01;
    if (!this.sprite.visible) return;
    this.sprite.position.set(x, y, z).unproject(camera);
    const depth = -this.a.copy(this.sprite.position).applyMatrix4(camera.matrixWorldInverse).z;
    const perPx = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * depth) / vh;
    this.sprite.scale.set(px * perPx, px * ASPECT * perPx, 1);
  }

  dispose(): void {
    this.tex.dispose();
    this.mat.dispose();
  }
}

function plate(text: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const r = 22;
  const pad = 6;
  g.beginPath();
  g.roundRect(pad, pad, W - pad * 2, H - pad * 2, r);
  g.fillStyle = 'rgba(14, 8, 16, 0.82)';
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = accent;
  g.stroke();
  let size = 48;
  g.font = `700 ${size}px ui-monospace, monospace`;
  while (g.measureText(text).width > W - 64 && size > 24) g.font = `700 ${(size -= 2)}px ui-monospace, monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(text, W / 2, H / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
