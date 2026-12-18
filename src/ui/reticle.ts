// The big crosshair that stands in for the mouse cursor while you play (the OS cursor is hidden over the canvas by cursorRule).
// Size and look come from data/tuning/aim.json `reticle`. Menus show the OS cursor and hide this.
import type { AimTuning } from '../core/content/schema';

export type ReticleCfg = AimTuning['reticle'];

export const RETICLE_ID = 'aim-reticle';

/** The reticle as SVG markup: a thick white ring and a centre dot, each over a dark outline. Centre is (size/2, size/2). */
export function reticleSvg(cfg: ReticleCfg): string {
  const { size, stroke, outline, dotRadius, opacity } = cfg;
  const c = size / 2;
  const ringR = c - outline - stroke / 2; // the ring's outline reaches the edge of the box and does not clip
  const dark = 'rgba(10,12,20,0.85)';
  const ring = (w: number, color: string): string => `<circle cx="${c}" cy="${c}" r="${ringR}" stroke="${color}" stroke-width="${w}" fill="none"/>`;
  const dot = (r: number, color: string): string => `<circle cx="${c}" cy="${c}" r="${r}" fill="${color}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" opacity="${opacity}">` +
    ring(stroke + outline * 2, dark) +
    dot(dotRadius + outline, dark) +
    ring(stroke, '#fff') +
    dot(dotRadius, '#fff') +
    `</svg>`
  );
}

/** Where the element's top-left goes so the crosshair's centre sits on the pointer (hotspot at the centre). */
export const reticleOrigin = (x: number, y: number, size: number): { left: number; top: number } => ({ left: x - size / 2, top: y - size / 2 });

/** When the crosshair shows and where: no DOM, so it is unit-testable. */
export class ReticleState {
  private seen = false;
  private wanted = false;
  x = 0;
  y = 0;

  constructor(readonly size: number) {}

  move(x: number, y: number): void {
    this.seen = true;
    this.x = x;
    this.y = y;
  }

  /** the game owns the mouse (no UI needs it) */
  setWanted(wanted: boolean): void {
    this.wanted = wanted;
  }

  /** shown while the game owns the mouse and the pointer has been seen over the page */
  get visible(): boolean {
    return this.wanted && this.seen;
  }

  get transform(): string {
    const o = reticleOrigin(this.x, this.y, this.size);
    return `translate(${o.left}px,${o.top}px)`;
  }
}

/** The DOM end: a fixed, click-through element under the pointer. */
export class Reticle {
  readonly el: HTMLDivElement;
  readonly state: ReticleState;
  private off: () => void;

  constructor(cfg: ReticleCfg) {
    this.state = new ReticleState(cfg.size);
    const el = document.createElement('div');
    el.id = RETICLE_ID;
    el.style.cssText = `position:fixed;left:0;top:0;width:${cfg.size}px;height:${cfg.size}px;pointer-events:none;z-index:50;display:none;will-change:transform`;
    el.innerHTML = reticleSvg(cfg);
    document.body.appendChild(el);
    this.el = el;
    const move = (e: MouseEvent): void => {
      this.state.move(e.clientX, e.clientY);
      el.style.transform = this.state.transform;
    };
    window.addEventListener('mousemove', move);
    this.off = () => window.removeEventListener('mousemove', move);
  }

  /** Once a frame, with the same `needsMouse` that drives the OS cursor. */
  update(needsMouse: boolean): void {
    this.state.setWanted(!needsMouse);
    this.el.style.display = this.state.visible ? 'block' : 'none';
  }

  destroy(): void {
    this.off();
    this.el.remove();
  }
}
