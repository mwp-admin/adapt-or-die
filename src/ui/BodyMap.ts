// The body map screen: the painted body, one marker per incursion in data, a card for the selected one, Go.
// Markers come from body_map.layout.json by incursion id; an incursion without one takes a spare slot,
// so a new incursion in JSON shows up on the map with no code change.
import layout from '../scenes/body_map.layout.json';
import type { IncursionDef, Town } from '../meta';
import { div } from './BuildingPanel';
import { glyph } from './glyphs';
import { padActive, type Device } from './inputDevice';
import { PadNav, readPads, stepIndex } from './menuModel';
import { incursionCard } from './IncursionCard';
import { installOnboardingCss } from './onboardingCss';

const FALLBACK_COLOR = '#cfd6e2';
const HINT_KB = 'Click a site, then Go (Enter)';
const HINT_PAD = 'D-pad: site · A: Go · B: back';

export interface Placed {
  inc: IncursionDef;
  x: number;
  y: number;
  color: string;
}

/** Match incursions to marker positions: by id first, then the spare slots in order. */
export function placeIncursions(incursions: Iterable<IncursionDef>, markers: readonly { incursion: string; x: number; y: number; color: string }[] = layout.markers, spare: readonly { x: number; y: number }[] = layout.spare): Placed[] {
  const byId = new Map(markers.map((m) => [m.incursion, m]));
  const out: Placed[] = [];
  let s = 0;
  for (const inc of incursions) {
    const m = byId.get(inc.id);
    if (m) out.push({ inc, x: m.x, y: m.y, color: m.color });
    else {
      const slot = spare[s++];
      out.push({ inc, x: slot?.x ?? 0.5, y: slot?.y ?? 0.5, color: FALLBACK_COLOR });
    }
  }
  return out;
}

export class BodyMap {
  readonly root: HTMLElement;
  private selected: string | null = null;
  private cardHost = div('flex:none');
  private markerEls = new Map<string, HTMLElement>();
  private placed: Placed[];
  private pads = new PadNav();
  private raf = 0;
  private dead = false;
  private hint: HTMLElement;
  private back: HTMLElement;
  /** whichever was used last: the Back button and the hint show its glyphs */
  private device: Device = 'kb';
  private useKb = () => this.setDevice('kb');
  private keyHandler = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.onBack();
    } else if ((e.code === 'Enter' || e.code === 'KeyG') && !(document.activeElement as HTMLElement | null)?.closest('button')) this.go();
  };

  constructor(private town: Town, private onGo: (incursionId: string) => void, private onBack: () => void) {
    installOnboardingCss(); // the pad glyph styles
    this.placed = placeIncursions([...town.meta.incursions.values()].sort((a, b) => a.threat - b.threat || a.id.localeCompare(b.id)));
    const stage = div(`position:relative;height:min(70vh,58vw);aspect-ratio:1;border-radius:8px;flex:none;background:${layout.background}`);
    const img = document.createElement('img');
    img.src = `${import.meta.env.BASE_URL}${layout.image}`;
    img.alt = 'Body map';
    img.draggable = false;
    img.style.cssText = 'width:100%;height:100%;display:block;border-radius:8px;user-select:none';
    stage.append(img);

    for (const p of this.placed) {
      const m = document.createElement('button');
      m.type = 'button';
      m.dataset.incursion = p.inc.id;
      m.title = p.inc.name;
      m.style.cssText = `position:absolute;left:${p.x * 100}%;top:${p.y * 100}%;transform:translate(-50%,-50%);width:36px;height:36px;padding:0;border:3px solid ${p.color};border-radius:50%;background:#000a;cursor:pointer;color:${p.color}`;
      m.append(
        div(`position:absolute;inset:7px;border-radius:50%;background:${p.color}`),
        div('position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:4px;font:700 12px var(--hud-body,ui-monospace,monospace);white-space:nowrap;text-shadow:0 1px 3px #000,0 0 6px #000;pointer-events:none', p.inc.name),
      );
      m.addEventListener('click', () => this.select(p.inc.id));
      m.addEventListener('mouseenter', () => this.select(p.inc.id));
      stage.append(m);
      this.markerEls.set(p.inc.id, m);
    }

    const back = document.createElement('button');
    back.type = 'button';
    back.dataset.action = 'back';
    this.back = back;
    back.style.cssText = 'padding:8px 16px;border-radius:8px;border:2px solid #888;background:#222;color:#eee;font:700 14px var(--hud-body,ui-monospace,monospace);cursor:pointer';
    back.addEventListener('click', () => this.onBack());
    const title = div('font:800 22px var(--hud-body,ui-monospace,monospace);letter-spacing:.08em', 'Body map');
    const hint = div('color:var(--dim,#999);font:600 13px var(--hud-body,ui-monospace,monospace)', HINT_KB);
    this.hint = hint;
    this.paintDevice();
    this.root = div(
      'position:fixed;inset:0;z-index:24;background:#0e1014;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;color:var(--text,#eee)',
    );
    this.root.id = 'map';
    const main = div('display:flex;gap:18px;align-items:center;justify-content:center;flex-wrap:wrap;padding:0 16px');
    main.append(stage, this.cardHost);
    const foot = div('display:flex;gap:14px;align-items:center');
    foot.append(back, hint);
    this.root.append(title, main, foot);
    addEventListener('keydown', this.keyHandler, { capture: true });
    addEventListener('keydown', this.useKb, true);
    addEventListener('mousemove', this.useKb, true);
    this.pads.prime(readPads()); // the A that opened the map must not also pick Go
    this.raf = requestAnimationFrame(this.padFrame);
    this.select((this.placed.find((p) => town.incursionOpen(p.inc.id)) ?? this.placed[0])?.inc.id ?? null);
  }

  get selectedId(): string | null {
    return this.selected;
  }

  select(id: string | null): void {
    this.selected = id;
    for (const p of this.placed) {
      const m = this.markerEls.get(p.inc.id)!;
      const on = p.inc.id === this.selected;
      m.style.transform = `translate(-50%,-50%) scale(${on ? 1.2 : 1})`;
      m.style.boxShadow = on ? '0 0 0 4px #fff4, 0 0 18px currentColor' : 'none';
      m.style.filter = this.town.incursionOpen(p.inc.id) ? '' : 'grayscale(1)';
    }
    const sel = this.placed.find((p) => p.inc.id === id);
    this.cardHost.replaceChildren(sel ? incursionCard(this.town, sel.inc.id, sel.color, () => this.go()) : div('padding:16px', 'Pick an infection site.'));
  }

  /** Gamepad: the D-pad / stick walks the sites, A is Go, B goes back to the town. */
  private padFrame = (now: number): void => {
    const pads = readPads();
    if (pads.some(padActive)) this.setDevice('pad');
    for (const ev of this.pads.poll(now, pads)) {
      if (ev === 'confirm') this.go();
      else if (ev === 'back') return void this.onBack();
      else if (ev === 'left' || ev === 'right' || ev === 'up' || ev === 'down') {
        const at = this.placed.findIndex((p) => p.inc.id === this.selected);
        const next = this.placed[stepIndex(at, this.placed.length, ev === 'left' || ev === 'up' ? -1 : 1)];
        if (next) this.select(next.inc.id);
      }
    }
    if (!this.dead) this.raf = requestAnimationFrame(this.padFrame);
  };

  private setDevice(d: Device): void {
    if (d === this.device) return;
    this.device = d;
    this.paintDevice();
  }

  /** Back button: "Back to town" with Esc on the keyboard, the B button on a pad. */
  private paintDevice(): void {
    const pad = this.device === 'pad';
    this.back.replaceChildren(document.createTextNode(pad ? 'Back to town ' : 'Back to town (Esc)'));
    if (pad) this.back.appendChild(glyph('pad', 'B'));
    this.hint.textContent = pad ? HINT_PAD : HINT_KB;
  }

  private go(): void {
    if (this.selected && this.town.incursionOpen(this.selected)) this.onGo(this.selected);
  }

  destroy(): void {
    removeEventListener('keydown', this.keyHandler, { capture: true });
    removeEventListener('keydown', this.useKb, true);
    removeEventListener('mousemove', this.useKb, true);
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.root.remove();
  }
}
