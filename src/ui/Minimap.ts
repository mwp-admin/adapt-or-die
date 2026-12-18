// Minimap: top-right, during a run only. A 2D drawing of the level's chambers (no corridors, walls or hazards), north up.
// The fog rule lives in world/level/minimap.ts; this only draws the rooms it returns. Styled from the HUD variables.
import type { LevelDef, MinimapIcon, MinimapRoom } from '../world/level';

const SIZE = 168; // css px
const PAD = 10;
const CUT = '#0d0814'; // the icons' seams and eye holes

function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** One icon, centred on (x, y), `r` px big. */
function drawIcon(g: CanvasRenderingContext2D, icon: MinimapIcon, x: number, y: number, r: number, color: string): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = Math.max(1, r * 0.22);
  g.lineJoin = 'round';
  g.beginPath();
  if (icon === 'home') {
    g.moveTo(-r, 0);
    g.lineTo(0, -r);
    g.lineTo(r, 0);
    g.lineTo(r * 0.7, 0);
    g.lineTo(r * 0.7, r * 0.9);
    g.lineTo(-r * 0.7, r * 0.9);
    g.lineTo(-r * 0.7, 0);
    g.closePath();
    g.fill();
  } else if (icon === 'germ') {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.moveTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5);
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.stroke();
    g.beginPath();
    g.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    g.fill();
  } else if (icon === 'chest') {
    g.rect(-r, -r * 0.6, r * 2, r * 1.3);
    g.fill();
    g.fillStyle = CUT;
    g.fillRect(-r, -r * 0.1, r * 2, Math.max(1, r * 0.2)); // the lid seam
  } else if (icon === 'shaper') {
    // a double helix: two crossing waves with rungs
    for (const sign of [1, -1]) {
      g.moveTo(-r * 0.55, -r);
      g.bezierCurveTo(sign * r * 1.1, -r * 0.5, -sign * r * 1.1, r * 0.5, -r * 0.55 * 1, r);
    }
    g.stroke();
    g.beginPath();
    for (const y of [-0.55, 0, 0.55]) {
      g.moveTo(-r * 0.6, r * y);
      g.lineTo(r * 0.6, r * y);
    }
    g.stroke();
  } else {
    g.arc(0, -r * 0.15, r * 0.85, 0, Math.PI * 2); // skull: dome, jaw, two eye holes
    g.fill();
    g.fillRect(-r * 0.45, r * 0.3, r * 0.9, r * 0.7);
    g.fillStyle = CUT;
    g.beginPath();
    g.arc(-r * 0.32, -r * 0.2, r * 0.22, 0, Math.PI * 2);
    g.arc(r * 0.32, -r * 0.2, r * 0.22, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

export class Minimap {
  private root = document.createElement('div');
  // drawn on an offscreen canvas and shown as an image, so the page keeps exactly one <canvas> (the game's; the e2e specs select it)
  private canvas = document.createElement('canvas');
  private img = document.createElement('img');
  private g = this.canvas.getContext('2d')!;
  private last = '';

  constructor(parent: HTMLElement = document.body) {
    this.root.id = 'minimap';
    this.root.className = 'hud-mini';
    this.root.style.cssText = `position:fixed;right:14px;top:14px;width:${SIZE}px;height:${SIZE}px;display:none;pointer-events:none;z-index:15;background:#0a0610b8;border:1px solid var(--edge);border-radius:8px;box-shadow:0 2px 10px #0008`;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = Math.round(SIZE * dpr);
    this.img.style.cssText = `width:${SIZE}px;height:${SIZE}px;display:block`;
    this.img.alt = 'minimap';
    this.g.scale(dpr, dpr);
    this.root.appendChild(this.img);
    parent.appendChild(this.root);
  }

  get visible(): boolean {
    return this.root.style.display !== 'none';
  }

  show(on: boolean): void {
    this.root.style.display = on ? 'block' : 'none';
    if (on) this.last = '';
  }

  /** Draw `rooms` (from minimapRooms) fitted into the panel. Cheap to call every frame: it only redraws on a change. */
  update(level: LevelDef, rooms: readonly MinimapRoom[]): void {
    if (!this.visible) return;
    const sig = `${level.seed}|${rooms.map((r) => `${r.chamber.id}${+r.visited}${+r.current}${+r.cleared}${r.icon ?? ''}`).join(',')}`;
    if (sig === this.last) return;
    this.last = sig;
    this.draw(level, rooms);
    this.img.src = this.canvas.toDataURL();
  }

  private draw(level: LevelDef, rooms: readonly MinimapRoom[]): void {
    const g = this.g;
    const accent = cssVar('--accent', '#6fd');
    const danger = cssVar('--danger', '#ff5566');
    const text = cssVar('--text', '#eee');
    const b = level.bounds;
    const k = Math.min((SIZE - PAD * 2) / (b.x1 - b.x0), (SIZE - PAD * 2) / (b.z1 - b.z0));
    const ox = (SIZE - (b.x1 - b.x0) * k) / 2 - b.x0 * k;
    const oy = (SIZE - (b.z1 - b.z0) * k) / 2 - b.z0 * k;
    g.clearRect(0, 0, SIZE, SIZE);
    for (const r of rooms) {
      const c = r.chamber;
      const x = ox + (c.cx - c.halfX) * k;
      const y = oy + (c.cz - c.halfZ) * k;
      const w = c.halfX * 2 * k;
      const h = c.halfZ * 2 * k;
      g.globalAlpha = 1;
      if (r.visited) {
        // visited: solid; a fight still to win is warm, a cleared or empty room cool
        g.fillStyle = r.cleared || c.kind === 'start' || c.kind === 'shop' ? '#3a4a64' : '#6a3a48';
        g.fillRect(x, y, w, h);
      } else {
        g.fillStyle = '#ffffff1c'; // next to a visited room: a dim silhouette
        g.fillRect(x, y, w, h);
        g.setLineDash([3, 3]);
        g.strokeStyle = '#ffffff50';
        g.lineWidth = 1;
        g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        g.setLineDash([]);
      }
      if (r.current) {
        g.strokeStyle = accent;
        g.lineWidth = 2.5;
        g.strokeRect(x + 1, y + 1, w - 2, h - 2);
      }
      if (r.icon) {
        const ir = Math.max(3.5, Math.min(8, Math.min(w, h) * 0.3));
        const color = r.icon === 'skull' || r.icon === 'germ' ? danger : r.icon === 'chest' ? '#ffd23f' : r.icon === 'shaper' ? cssVar('--dna', '#7ff0d4') : text;
        g.globalAlpha = r.visited ? 1 : 0.7;
        drawIcon(g, r.icon, x + w / 2, y + h / 2, ir, color);
        g.globalAlpha = 1;
      }
    }
  }
}
