// What the town's pads and gate do when nobody asks: a ripple that keeps rising off every pad, a column of light and motes while you
// stand on one, and the swirling membrane in the gate's arch. Looks only (data/tuning/interact.json `pad`, `gate`).
import * as THREE from 'three';
import type { InteractTuning } from '../core/content/schema';

/** One ripple: how far across the pad (0..1) a ring has spread `t` seconds into a period, and how bright it still is. */
export function rippleFrame(t: number, period: number): { spread: number; alpha: number } {
  const u = (((t / period) % 1) + 1) % 1;
  const spread = 1 - (1 - u) ** 2;
  return { spread, alpha: Math.sin(Math.PI * Math.min(1, u * 1.15)) * (1 - u) };
}

/** Whole particles to emit this frame at `perSecond`: the remainder is carried, so a low rate still comes out right. */
export class Rate {
  private carry = 0;
  step(dt: number, perSecond: number): number {
    this.carry += dt * perSecond;
    const n = Math.floor(this.carry);
    this.carry -= n;
    return n;
  }
}

/** The stood-on amount (0..1) eased toward its target, frame-rate independent. */
export function easeOn(now: number, target: boolean, dt: number, rate = 10): number {
  return now + ((target ? 1 : 0) - now) * (1 - Math.exp(-rate * dt));
}

/** A soft vertical gradient (bright at the foot, gone at the top) for a column of light. */
export function columnTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 64, 0, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

export interface PadView {
  group: THREE.Group;
  disc: THREE.MeshBasicMaterial;
  rim: THREE.MeshBasicMaterial;
  ripple: THREE.Mesh;
  rippleMat: THREE.MeshBasicMaterial;
  column: THREE.Mesh;
  columnMat: THREE.MeshBasicMaterial;
  radius: number;
  /** where it stands on the floor */
  x: number;
  z: number;
  color: string;
  phase: number;
  /** 0..1, eased */
  on: number;
  motes: Rate;
}

/** The extras of a pad (centred at `at`, radius `at.r`): the rising ripple and the column of light. The caller adds `group` (flat on the floor) and the column. */
export function buildPadExtras(at: { x: number; z: number; r: number }, color: string, columnTex: THREE.Texture, tune: InteractTuning['pad'], base: Pick<PadView, 'disc' | 'rim' | 'group' | 'phase'>): PadView {
  const r = at.r;
  const rippleGeo = new THREE.RingGeometry(r * 0.94, r, 48);
  const rippleMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const ripple = new THREE.Mesh(rippleGeo, rippleMat);
  ripple.position.z = 0.01; // the group lies flat, so its z is up
  base.group.add(ripple);
  const colGeo = new THREE.CylinderGeometry(r * 0.78, r * 0.78, tune.column.height, 28, 1, true);
  const columnMat = new THREE.MeshBasicMaterial({ color, map: columnTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const column = new THREE.Mesh(colGeo, columnMat);
  column.rotation.x = Math.PI / 2; // up in the pad group's flat frame
  column.position.z = tune.column.height / 2;
  column.visible = false;
  base.group.add(column);
  return { ...base, ripple, rippleMat, column, columnMat, radius: r, x: at.x, z: at.z, color, on: 0, motes: new Rate() };
}

/** One frame of a pad: idle ripple always, the stood-on state (brighter disc and rim, faster ripple, the column) eased in and out. */
export function stepPad(p: PadView, clock: number, dt: number, standing: boolean, tune: InteractTuning['pad'], idle: number): void {
  p.on = easeOn(p.on, standing, dt);
  const on = p.on;
  const w = Math.sin(clock * (standing ? 7 : 2) + p.phase) * 0.5 + 0.5;
  p.disc.opacity = idle + 0.08 * w + on * (0.3 + 0.2 * w);
  p.rim.opacity = 0.55 + 0.25 * w + on * 0.45;
  p.group.scale.setScalar(1 + on * 0.04 * w);
  // the ripple: a ring leaves the middle and spreads to the rim; twice as often while stood on
  const f = rippleFrame(clock + p.phase, tune.ripple.period / (1 + on));
  p.ripple.scale.setScalar(0.15 + 0.85 * f.spread);
  p.rippleMat.opacity = tune.ripple.opacity * f.alpha * (1 + on * 0.6);
  p.column.visible = on > 0.02;
  p.columnMat.opacity = tune.column.opacity * on * (0.85 + 0.15 * w);
}

const PORTAL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// The arch is a rounded door: straight sides up to 55% of its height, a half-round top. Bands spiral in to the middle and turn.
const PORTAL_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uSpeed;
uniform vec3 uInner;
uniform vec3 uOuter;
uniform vec3 uRim;
varying vec2 vUv;
void main() {
  float x = vUv.x * 2.0 - 1.0;
  float y = vUv.y;
  float yc = 0.55;
  float d = y < yc ? abs(x) : length(vec2(x, (y - yc) / (1.0 - yc)));
  float mask = (1.0 - smoothstep(0.78, 1.0, d)) * smoothstep(0.0, 0.1, y);
  vec2 q = vec2(x, (y - 0.5) * 1.5);
  float r = length(q);
  float a = atan(q.y, q.x);
  float t = uTime * uSpeed;
  float s1 = 0.5 + 0.5 * sin(a * 3.0 + r * 8.0 - t * 3.0);
  float s2 = 0.5 + 0.5 * sin(a * 5.0 - r * 12.0 + t * 2.2);
  float v = pow(mix(s1, s2, 0.45), 1.5) * 1.35;
  float core = smoothstep(1.0, 0.0, r);
  vec3 col = mix(uOuter, uInner, core * (0.35 + 0.65 * v));
  float rim = smoothstep(0.5, 0.95, d) * mask;
  col += uRim * rim * 0.9;
  float alpha = mask * (0.3 + 0.7 * v) * (0.55 + 0.45 * core) * uOpacity;
  gl_FragColor = vec4(col * alpha, alpha);
}`;

export interface Portal {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  /** `near` eases to 1 while the player stands on the gate pad: the membrane quickens and brightens */
  step(clock: number, dt: number, near: boolean): void;
  dispose(): void;
}

/** The swirling membrane that fills the gate's arch. Origin on the floor at the centre of the opening. */
export function buildPortal(tune: InteractTuning['gate']): Portal {
  const geo = new THREE.PlaneGeometry(tune.width, tune.height);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: tune.opacity },
      uSpeed: { value: tune.speed },
      uInner: { value: new THREE.Color(tune.inner) },
      uOuter: { value: new THREE.Color(tune.outer) },
      uRim: { value: new THREE.Color(tune.rim) },
    },
    vertexShader: PORTAL_VERT,
    fragmentShader: PORTAL_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    toneMapped: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = tune.y;
  mesh.renderOrder = 3;
  let near = 0;
  return {
    mesh,
    mat,
    step(clock, dt, isNear) {
      near = easeOn(near, isNear, dt, 6);
      mat.uniforms.uTime!.value = clock;
      mat.uniforms.uSpeed!.value = tune.speed * (1 + near * 1.2);
      mat.uniforms.uOpacity!.value = tune.opacity * (1 + near * 0.35);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * The size multiplier of a building's new look `s` (0..1) of the way through its pop: it starts at `from`, springs past 1 by about
 * `overshoot` x the gap it started with, and settles on exactly 1.
 */
export function popScale(s: number, from: number, overshoot: number): number {
  const t = Math.min(1, Math.max(0, s));
  const c1 = overshoot;
  const c3 = c1 + 1;
  const ease = 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  return from + (1 - from) * ease;
}
