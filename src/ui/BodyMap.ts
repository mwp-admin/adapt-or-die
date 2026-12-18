// The body map screen: the painted body with one marker per body part (incursion in data), and a card for the selected one.
// Picking a part zooms the picture into it and shows its run sites; a site card lists the site's resources and boss, and Go starts that run.
// Markers come from body_map.layout.json by incursion id; an incursion without one takes a spare slot,
// so a new incursion in JSON shows up on the map with no code change. Sites come from Town.sitesFor (saved, rerolled on return to town).
import layout from '../scenes/body_map.layout.json';
import type { IncursionDef, Town } from '../meta';
import { div } from './BuildingPanel';
import { glyph } from './glyphs';
import { resourceIcon } from './ResourceIcon';
import { padActive, type Device } from './inputDevice';
import { PadNav, readPads, stepIndex } from './menuModel';
import { incursionCard, siteCard } from './IncursionCard';
import { installOnboardingCss } from './onboardingCss';

const FALLBACK_COLOR = '#cfd6e2';
const HINT_KB = 'Click a body part to zoom in, then a site, then Go (Enter)';
const HINT_PAD = 'D-pad: pick · A: zoom / Go · B: back';
const HINT_ZOOM_KB = 'Click a site, then Go (Enter) · Esc: back to the body';
const HINT_ZOOM_PAD = 'D-pad: site · A: Go · B: back to the body';
const ZOOM_MS = 500;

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

/** Where the picture sits when zoomed into (x, y): scale `zoom`, centred on the point, held inside the image. Everything is a stage fraction 0..1. */
export function zoomFrame(x: number, y: number, zoom: number): { cx: number; cy: number; tx: number; ty: number } {
  const half = 0.5 / zoom;
  const cx = Math.min(1 - half, Math.max(half, x));
  const cy = Math.min(1 - half, Math.max(half, y));
  return { cx, cy, tx: 0.5 - cx * zoom, ty: 0.5 - cy * zoom };
}

export class BodyMap {
  readonly root: HTMLElement;
  private selected: string | null = null;
  private zoomed: string | null = null;
  private selectedSiteId: string | null = null;
  private cardHost = div('flex:none');
  private markerEls = new Map<string, HTMLElement>();
  private siteEls = new Map<string, HTMLElement>();
  private placed: Placed[];
  private pads = new PadNav();
  private raf = 0;
  private dead = false;
  private hint: HTMLElement;
  /** whichever was used last: the Back button and the hint show its glyphs */
  private device: Device = 'kb';
  private useKb = () => this.setDevice('kb');
  private world: HTMLElement;
  private stage: HTMLElement;
  private caption: HTMLElement;
  private backBtn: HTMLButtonElement;
  private keyHandler = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.back();
    } else if ((e.code === 'Enter' || e.code === 'KeyG') && !(document.activeElement as HTMLElement | null)?.closest('button')) this.confirm();
  };

  constructor(private town: Town, private onGo: (incursionId: string, siteId: string) => void, private onBack: () => void) {
    installOnboardingCss(); // the pad glyph styles
    this.placed = placeIncursions([...town.meta.incursions.values()].sort((a, b) => a.threat - b.threat || a.id.localeCompare(b.id)));
    const stage = div(`position:relative;height:min(70vh,58vw);aspect-ratio:1;border-radius:8px;flex:none;overflow:hidden;background:${layout.background}`);
    this.stage = stage;
    // the picture zooms: scale + shift of one layer, markers are placed on top at the matching spot
    this.world = div(`position:absolute;inset:0;transform-origin:0 0;transition:transform ${ZOOM_MS}ms ease-in-out`);
    const img = document.createElement('img');
    img.src = `${import.meta.env.BASE_URL}${layout.image}`;
    img.alt = 'Body map';
    img.draggable = false;
    img.style.cssText = 'width:100%;height:100%;display:block;user-select:none';
    this.world.append(img);
    stage.append(this.world, div('position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 90px #0009;border-radius:8px'));
    this.caption = div('position:absolute;left:0;right:0;top:10px;text-align:center;font:800 18px var(--hud-body,ui-monospace,monospace);letter-spacing:.08em;text-shadow:0 2px 8px #000;pointer-events:none;opacity:0;transition:opacity .3s');
    stage.append(this.caption);

    for (const p of this.placed) {
      const m = document.createElement('button');
      m.type = 'button';
      m.dataset.incursion = p.inc.id;
      m.title = p.inc.name;
      m.style.cssText = `position:absolute;left:${p.x * 100}%;top:${p.y * 100}%;transform:translate(-50%,-50%);width:36px;height:36px;padding:0;border:3px solid ${p.color};border-radius:50%;background:#000a;cursor:pointer;color:${p.color};transition:left ${ZOOM_MS}ms ease-in-out,top ${ZOOM_MS}ms ease-in-out,opacity .3s`;
      m.append(
        div(`position:absolute;inset:7px;border-radius:50%;background:${p.color}`),
        div('position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:4px;font:700 12px var(--hud-body,ui-monospace,monospace);white-space:nowrap;text-shadow:0 1px 3px #000,0 0 6px #000;pointer-events:none', p.inc.name),
      );
      m.addEventListener('click', () => (this.zoomed ? undefined : this.select(p.inc.id)));
      m.addEventListener('dblclick', () => this.zoomIn(p.inc.id));
      m.addEventListener('mouseenter', () => (this.zoomed ? undefined : this.select(p.inc.id)));
      stage.append(m);
      this.markerEls.set(p.inc.id, m);
    }

    const back = document.createElement('button');
    back.type = 'button';
    back.dataset.action = 'back';
    back.style.cssText = 'padding:8px 16px;border-radius:8px;border:2px solid #888;background:#222;color:#eee;font:700 14px var(--hud-body,ui-monospace,monospace);cursor:pointer';
    back.addEventListener('click', () => this.back());
    this.backBtn = back;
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
    this.layoutStage();
    this.select((this.placed.find((p) => town.incursionOpen(p.inc.id)) ?? this.placed[0])?.inc.id ?? null);
  }

  /** The body part selected on the overview (or zoomed into). */
  get selectedId(): string | null {
    return this.selected;
  }
  /** The body part the map is zoomed into, null on the overview. */
  get zoomedId(): string | null {
    return this.zoomed;
  }
  get selectedSite(): string | null {
    return this.selectedSiteId;
  }

  private spec(id: string): Placed | undefined {
    return this.placed.find((p) => p.inc.id === id);
  }

  /** Overview: pick a body part (its card shows, with Zoom in). */
  select(id: string | null): void {
    if (this.zoomed) return;
    this.selected = id;
    for (const p of this.placed) {
      const m = this.markerEls.get(p.inc.id)!;
      const on = p.inc.id === this.selected;
      m.style.transform = `translate(-50%,-50%) scale(${on ? 1.2 : 1})`;
      m.style.boxShadow = on ? '0 0 0 4px #fff4, 0 0 18px currentColor' : 'none';
      m.style.filter = this.town.incursionOpen(p.inc.id) ? '' : 'grayscale(1)';
    }
    const sel = this.placed.find((p) => p.inc.id === id);
    this.cardHost.replaceChildren(sel ? incursionCard(this.town, sel.inc.id, sel.color, () => this.zoomIn(sel.inc.id)) : div('padding:16px', 'Pick a body part.'));
  }

  /** Zoom the picture into a body part and show its sites. Locked parts do not open. */
  zoomIn(id: string): void {
    const p = this.spec(id);
    if (!p || this.zoomed || !this.town.incursionOpen(id)) return;
    this.selected = id;
    this.zoomed = id;
    this.buildSites(p);
    this.layoutStage();
    this.selectSite(this.siteEls.keys().next().value ?? null);
  }

  /** Back to the whole body (sites go, the other parts come back). */
  zoomOut(): void {
    if (!this.zoomed) return;
    const id = this.zoomed;
    this.zoomed = null;
    this.selectedSiteId = null;
    for (const el of this.siteEls.values()) el.remove();
    this.siteEls.clear();
    this.layoutStage();
    this.select(id);
  }

  private buildSites(p: Placed): void {
    const slots = layout.siteSlots;
    for (const site of this.town.sitesFor(p.inc.id)) {
      const at = slots[site.slot] ?? { x: 0.5, y: 0.5 };
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.site = site.id;
      b.title = site.name;
      b.style.cssText = `position:absolute;left:${at.x * 100}%;top:${at.y * 100}%;transform:translate(-50%,-50%) scale(0.4);opacity:0;width:44px;height:44px;padding:0;border:3px solid ${p.color};border-radius:50%;background:#000b;cursor:pointer;color:${p.color};transition:transform .35s ease-out ${ZOOM_MS * 0.6}ms,opacity .35s ease-out ${ZOOM_MS * 0.6}ms`;
      // the site's resources as little icons on the node, so a glance at the map shows what is where
      const gems = div('position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:2px;pointer-events:none');
      for (const r of site.resources) {
        const def = this.town.meta.resources.get(r);
        if (def) gems.append(resourceIcon(def, 15));
      }
      b.append(gems, div('position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:4px;font:700 12px var(--hud-body,ui-monospace,monospace);white-space:nowrap;text-shadow:0 1px 3px #000,0 0 6px #000;pointer-events:none', site.name));
      b.addEventListener('click', () => this.selectSite(site.id));
      b.addEventListener('mouseenter', () => this.selectSite(site.id));
      b.addEventListener('dblclick', () => this.go());
      this.stage.append(b);
      this.siteEls.set(site.id, b);
      requestAnimationFrame(() => requestAnimationFrame(() => this.siteEls.has(site.id) && this.styleSite(site.id)));
    }
  }

  private styleSite(id: string): void {
    const el = this.siteEls.get(id);
    if (!el) return;
    const on = id === this.selectedSiteId;
    el.style.opacity = '1';
    el.style.transform = `translate(-50%,-50%) scale(${on ? 1.2 : 1})`;
    el.style.boxShadow = on ? '0 0 0 4px #fff4, 0 0 18px currentColor' : 'none';
  }

  selectSite(id: string | null): void {
    if (!this.zoomed) return;
    this.selectedSiteId = id;
    for (const sid of this.siteEls.keys()) this.styleSite(sid);
    const p = this.spec(this.zoomed)!;
    const site = id ? this.town.sitesFor(this.zoomed).find((s) => s.id === id) : undefined;
    this.cardHost.replaceChildren(site ? siteCard(this.town, site, p.color, () => this.go()) : div('padding:16px', 'Pick a site.'));
  }

  /** Put the picture, the part markers and the captions where the current zoom wants them. */
  private layoutStage(): void {
    const z = layout.zoom;
    const at = this.zoomed ? this.spec(this.zoomed) : undefined;
    const f = at ? zoomFrame(at.x, at.y, z) : { cx: 0.5, cy: 0.5, tx: 0, ty: 0 };
    this.world.style.transform = at ? `translate(${f.tx * 100}%,${f.ty * 100}%) scale(${z})` : 'none';
    for (const p of this.placed) {
      const m = this.markerEls.get(p.inc.id)!;
      // every part marker fades out while zoomed: the caption names the part and the sites take over
      m.style.left = `${(at ? 0.5 + (p.x - f.cx) * z : p.x) * 100}%`;
      m.style.top = `${(at ? 0.5 + (p.y - f.cy) * z : p.y) * 100}%`;
      m.style.opacity = at ? '0' : '1';
      m.style.pointerEvents = at ? 'none' : 'auto';
    }
    this.caption.textContent = at?.inc.name ?? '';
    this.caption.style.opacity = at ? '1' : '0';
    this.paintDevice();
  }

  /** Esc / B: out of the zoom first, then out of the map. */
  private back(): void {
    if (this.zoomed) this.zoomOut();
    else this.onBack();
  }

  /** Enter / A: zoom into the selected part, or start the selected site's run. */
  private confirm(): void {
    if (this.zoomed) this.go();
    else if (this.selected) this.zoomIn(this.selected);
  }

  /** Gamepad: the D-pad / stick walks the parts (or the sites), A zooms / goes, B goes back. */
  private padFrame = (now: number): void => {
    const pads = readPads();
    if (pads.some(padActive)) this.setDevice('pad');
    for (const ev of this.pads.poll(now, pads)) {
      if (ev === 'confirm') this.confirm();
      else if (ev === 'back') {
        this.back();
        if (this.dead) return;
      } else if (ev === 'left' || ev === 'right' || ev === 'up' || ev === 'down') {
        const dir = ev === 'left' || ev === 'up' ? -1 : 1;
        if (this.zoomed) {
          const ids = [...this.siteEls.keys()];
          const next = ids[stepIndex(ids.indexOf(this.selectedSiteId ?? ''), ids.length, dir)];
          if (next) this.selectSite(next);
        } else {
          const at = this.placed.findIndex((p) => p.inc.id === this.selected);
          const next = this.placed[stepIndex(at, this.placed.length, dir)];
          if (next) this.select(next.inc.id);
        }
      }
    }
    if (!this.dead) this.raf = requestAnimationFrame(this.padFrame);
  };

  private setDevice(d: Device): void {
    if (d === this.device) return;
    this.device = d;
    this.paintDevice();
  }

  /** Back button and hint: Esc on the keyboard, the B button on a pad; "to town" on the overview, "to the body" when zoomed. */
  private paintDevice(): void {
    const pad = this.device === 'pad';
    const zoomed = this.zoomed !== null;
    const label = zoomed ? 'Back to the body' : 'Back to town';
    this.backBtn.replaceChildren(document.createTextNode(pad ? `${label} ` : `${label} (Esc)`));
    if (pad) this.backBtn.appendChild(glyph('pad', 'B'));
    this.hint.textContent = pad ? (zoomed ? HINT_ZOOM_PAD : HINT_PAD) : zoomed ? HINT_ZOOM_KB : HINT_KB;
  }

  private go(): void {
    if (this.zoomed && this.selectedSiteId) this.onGo(this.zoomed, this.selectedSiteId);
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
