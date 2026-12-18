// The big level map (M): the minimap's rooms drawn large, game paused. Click a valid room to jump there.
// Rules live in world/level/teleport.ts; this only draws and reports the click.
import type { LevelDef, MinimapRoom } from '../world/level';

const W = 720;
const H = 520;
const PAD = 40;
const CLOSE_HINT = 'M / Esc closes';
const BLOCKED_NOTE = `Can't teleport in combat\n${CLOSE_HINT}`;

export class MapOverlay {
  private root = document.createElement('div');
  private img = document.createElement('img');
  private note = document.createElement('div');
  private canvas = document.createElement('canvas');
  private g = this.canvas.getContext('2d')!;
  private level: LevelDef | null = null;
  private rooms: readonly MinimapRoom[] = [];
  private targets = new Set<string>();
  private hover: string | null = null;
  private blocked = false;
  /** set by the owner: a room was clicked */
  onPick: (id: string) => void = () => {};
  onClose: () => void = () => {};

  constructor(parent: HTMLElement = document.body) {
    this.root.id = 'map-overlay';
    this.root.style.cssText = 'position:fixed;inset:0;display:none;z-index:60;background:#05030acc;align-items:center;justify-content:center;flex-direction:column;gap:10px;font:14px var(--font,sans-serif);color:var(--text,#eee)';
    this.canvas.width = W;
    this.canvas.height = H;
    this.img.style.cssText = `width:min(${W}px,92vw);aspect-ratio:${W}/${H};background:#0a0610;border:1px solid var(--edge,#555);border-radius:10px;cursor:default`;
    this.img.alt = 'level map';
    this.img.draggable = false;
    this.note.style.cssText = 'min-height:20px;font-weight:600;white-space:pre-line;text-align:center';
    this.root.append(this.img, this.note);
    parent.appendChild(this.root);
    this.img.addEventListener('mousemove', (e) => {
      const id = this.at(e);
      if (id !== this.hover) {
        this.hover = id;
        this.redraw();
      }
    });
    this.img.addEventListener('click', (e) => {
      const id = this.at(e);
      if (id && this.targets.has(id)) this.onPick(id);
      else if (id && this.blocked) this.note.textContent = BLOCKED_NOTE;
    });
    this.root.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.onClose();
    });
  }

  get open(): boolean {
    return this.root.style.display !== 'none';
  }

  show(level: LevelDef, rooms: readonly MinimapRoom[], targets: readonly MinimapRoom[], blocked: boolean): void {
    this.level = level;
    this.rooms = rooms;
    this.blocked = blocked;
    this.targets = new Set(blocked ? [] : targets.map((t) => t.chamber.id));
    this.hover = null;
    this.note.textContent = blocked ? BLOCKED_NOTE : `Click a cleared room to teleport · ${CLOSE_HINT}`;
    this.root.style.display = 'flex';
    this.redraw();
  }

  hide(): void {
    this.root.style.display = 'none';
  }

  private geom(): { k: number; ox: number; oy: number } {
    const b = this.level!.bounds;
    const k = Math.min((W - PAD * 2) / (b.x1 - b.x0), (H - PAD * 2) / (b.z1 - b.z0));
    return { k, ox: (W - (b.x1 - b.x0) * k) / 2 - b.x0 * k, oy: (H - (b.z1 - b.z0) * k) / 2 - b.z0 * k };
  }

  private at(e: MouseEvent): string | null {
    if (!this.level) return null;
    const r = this.img.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    const { k, ox, oy } = this.geom();
    for (const room of this.rooms) {
      const c = room.chamber;
      if (Math.abs(px - (ox + c.cx * k)) <= c.halfX * k && Math.abs(py - (oy + c.cz * k)) <= c.halfZ * k) return c.id;
    }
    return null;
  }

  private redraw(): void {
    if (!this.level) return;
    const g = this.g;
    const { k, ox, oy } = this.geom();
    g.clearRect(0, 0, W, H);
    for (const r of this.rooms) {
      const c = r.chamber;
      const x = ox + (c.cx - c.halfX) * k;
      const y = oy + (c.cz - c.halfZ) * k;
      const w = c.halfX * 2 * k;
      const h = c.halfZ * 2 * k;
      const ok = this.targets.has(c.id);
      g.fillStyle = !r.visited ? '#ffffff1c' : r.cleared || c.kind === 'start' || c.kind === 'shop' ? '#3a4a64' : '#6a3a48';
      g.fillRect(x, y, w, h);
      g.lineWidth = r.current ? 3 : ok ? 2 : 1;
      g.strokeStyle = r.current ? '#6fd' : ok ? (this.hover === c.id ? '#fff' : '#9cf') : '#ffffff40';
      g.strokeRect(x + 1, y + 1, w - 2, h - 2);
      if (ok && this.hover === c.id) {
        g.fillStyle = '#ffffff30';
        g.fillRect(x, y, w, h);
      }
      const label = r.current ? 'YOU' : c.kind === 'start' ? 'START' : c.kind === 'shop' ? 'GENE SHAPER' : c.kind === 'boss' ? 'BOSS' : r.cleared ? 'CLEARED' : r.visited ? 'FIGHT' : '?';
      g.fillStyle = '#eee';
      g.font = '12px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, x + w / 2, y + h / 2);
    }
    this.img.src = this.canvas.toDataURL();
    this.img.style.cursor = this.hover && this.targets.has(this.hover) ? 'pointer' : 'default';
  }
}
