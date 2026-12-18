// The body map screen. Hover a body part: it lights up and a small popup tells what is there. Click it: the screen goes into that
// region's own picture, where the run sites sit (a side panel tells about the biome). Hover a site: popup; click it: the run starts.
// Esc / right-click / the back arrow / B return to the body. On a pad the D-pad moves the focus (same popup as hover), A enters, B backs out.
// No button sits between a click and what it does. Shapes (hover areas, site anchors, region pictures) come from body_map.shapes.json by
// incursion id; an incursion without one takes a spare spot, so a new incursion in JSON shows up with no code change.
// Sites come from Town.sitesFor (saved, rerolled on return to town).
import layout from '../scenes/body_map.layout.json';
import shapesFile from '../scenes/body_map.shapes.json';
import type { IncursionDef, SiteDef, Town } from '../meta';
import { div } from './BuildingPanel';
import { glyph } from './glyphs';
import { resourceIcon } from './ResourceIcon';
import { padActive, type Device } from './inputDevice';
import { PadNav, padReader, keyNav } from './menuModel';
import { biomePanel, partPopup, sitePopup } from './IncursionCard';
import { anchorOf, focusNext, popupBeside, shapeBounds, shapeCentroid, shapeContains, shapesOf, type Pt, type Rect, type Shape } from './bodyMapModel';
import { installOnboardingCss } from './onboardingCss';

const FALLBACK_COLOR = '#cfd6e2';
const HINT_KB = 'Hover a body part, click to go in';
const HINT_PAD = 'D-pad: choose · A: go in · B: back';
const HINT_ZOOM_KB = 'Hover a site, click to start the run · Esc or right-click: back to the body';
const HINT_ZOOM_PAD = 'D-pad: choose a site · A: start the run · B: back to the body';
const ZOOM_MS = 450;
/** the map picture's side: as big as the window allows (a phone shrinks it inside a region, where the card sits under it) */
const STAGE_SIDE = 'min(70vh,92vw)';
const STAGE_SIDE_PHONE_REGION = 'min(36vh,92vw)';
const SVG = 'http://www.w3.org/2000/svg';

export interface Part {
  inc: IncursionDef;
  color: string;
  shapes: Shape[];
  /** where the popup and the D-pad focus point */
  anchor: Pt;
}

export interface Region {
  image: string;
  /** a window of the image (fractions of it) while the region has no picture of its own */
  crop?: { x: number; y: number; w: number; h: number };
  sites: Pt[];
}

type PartsFile = Record<string, { color?: string; shape?: unknown; shapes?: unknown; label?: readonly number[] }>;
type RegionsFile = Record<string, { image: string; crop?: Region['crop']; sites?: readonly { x: number; y: number }[] }>;

/** Match incursions to hover shapes by id; the ones without a shape take the spare spots in order (a small ellipse each). */
export function placeParts(
  incursions: Iterable<IncursionDef>,
  parts: PartsFile = shapesFile.body.parts as PartsFile,
  spare: readonly { x: number; y: number }[] = layout.spare,
  radius: readonly number[] = layout.spareRadius,
): Part[] {
  const out: Part[] = [];
  let s = 0;
  for (const inc of incursions) {
    const p = parts[inc.id];
    const shapes = p ? shapesOf(p) : [];
    if (p && shapes.length) {
      const label = p.label && p.label.length === 2 ? ([p.label[0]!, p.label[1]!] as Pt) : undefined;
      out.push({ inc, color: p.color ?? FALLBACK_COLOR, shapes, anchor: anchorOf(shapes, label) });
    } else {
      const slot = spare[s++] ?? { x: 0.5, y: 0.5 };
      const e: Shape = { type: 'ellipse', cx: slot.x, cy: slot.y, rx: radius[0] ?? 0.06, ry: radius[1] ?? 0.06 };
      out.push({ inc, color: p?.color ?? FALLBACK_COLOR, shapes: [e], anchor: [slot.x, slot.y] });
    }
  }
  return out;
}

/** The picture and site anchors of a region; a region with none shows the body picture around the part and the default slots. */
export function regionOf(id: string, anchor: Pt, regions: RegionsFile = shapesFile.regions as RegionsFile): Region {
  const r = regions[id];
  const sites = r?.sites?.length ? r.sites.map((q): Pt => [q.x, q.y]) : layout.siteSlots.map((q): Pt => [q.x, q.y]);
  if (r) return { image: r.image, crop: r.crop, sites };
  const w = 0.4;
  return { image: layout.image, crop: { x: Math.min(1 - w, Math.max(0, anchor[0] - w / 2)), y: Math.min(1 - w, Math.max(0, anchor[1] - w / 2)), w, h: w }, sites };
}

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

export class BodyMap {
  readonly root: HTMLElement;
  private parts: Part[];
  private zoomed: string | null = null;
  /** the lit part (overview) / lit site (region): by hover or by the D-pad. null = nothing lit. */
  private activeId: string | null = null;
  private via: 'hover' | 'focus' = 'hover';
  private partEls = new Map<string, SVGGElement>();
  private siteEls = new Map<string, HTMLElement>();
  private siteAt = new Map<string, Pt>();
  private pads = new PadNav();
  private readPads = padReader();
  private raf = 0;
  private dead = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  /** no input acts before this (ms, performance.now): the click that opened a region must not also hit a site */
  private lockUntil = 0;
  private lastPointer = 'mouse';
  private hint: HTMLElement;
  /** whichever was used last: the Back button and the hint show its glyphs */
  private device: Device = 'kb';
  private useKb = () => this.setDevice('kb');
  private stage: HTMLElement;
  private bodyLayer: HTMLElement;
  private regionLayer: HTMLElement;
  private regionPic: HTMLElement;
  private popup: HTMLElement;
  // the biome panel opens by growing its width, so the picture slides over instead of jumping
  private col!: HTMLElement;
  private main!: HTMLElement;
  private panelHost = div(`flex:none;width:0;margin-left:0;overflow:hidden;transition:width ${ZOOM_MS}ms ease-in-out,margin-left ${ZOOM_MS}ms ease-in-out`);
  private backArrow: HTMLButtonElement;
  private backBtn: HTMLButtonElement;
  private keyHandler = (e: KeyboardEvent) => {
    if (e.repeat) return;
    const nav = keyNav(e.code);
    if (!nav || e.code === 'KeyP') return;
    if (nav === 'back') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.back();
    } else if (nav === 'confirm') {
      if (!(document.activeElement as HTMLElement | null)?.closest('button')) this.confirm();
    } else {
      e.preventDefault();
      this.move(nav);
    }
  };

  constructor(
    private town: Town,
    private onGo: (incursionId: string, siteId: string) => void,
    private onBack: () => void,
    /** the bloodstream between legs of a chained run: its own title and line, and the way out says "go home" */
    private opts: { title?: string; sub?: string; homeLabel?: string } = {},
  ) {
    installOnboardingCss(); // the pad glyph styles
    this.parts = placeParts([...town.meta.incursions.values()].sort((a, b) => a.threat - b.threat || a.id.localeCompare(b.id)));
    const stage = div(`position:relative;height:${STAGE_SIDE};aspect-ratio:1;transition:height ${ZOOM_MS}ms ease-in-out;border-radius:8px;flex:none;overflow:hidden;background:${layout.background}`);
    this.stage = stage;

    // body layer: the whole body with one hover shape per part
    this.bodyLayer = div(`position:absolute;inset:0;transition:transform ${ZOOM_MS}ms ease-in-out,opacity ${ZOOM_MS}ms ease-in-out`);
    const img = document.createElement('img');
    img.src = `${import.meta.env.BASE_URL}${layout.image}`;
    img.alt = 'Body map';
    img.draggable = false;
    img.style.cssText = 'width:100%;height:100%;display:block;user-select:none';
    const svg = svgEl('svg', { viewBox: '0 0 1 1', preserveAspectRatio: 'none' });
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    for (const p of this.parts) svg.append(this.partShape(p));
    this.bodyLayer.append(img, svg);

    // region layer: the region's own picture, its sites on top
    this.regionLayer = div(`position:absolute;inset:0;opacity:0;pointer-events:none;transform:scale(.7);transition:transform ${ZOOM_MS}ms ease-out,opacity ${ZOOM_MS}ms ease-out`);
    this.regionPic = div('position:absolute;inset:0;overflow:hidden');
    this.regionLayer.append(this.regionPic);

    this.popup = div('position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity .12s;z-index:3');
    const arrow = document.createElement('button');
    arrow.type = 'button';
    arrow.dataset.action = 'back-body';
    arrow.title = 'Back to the body (Esc)';
    arrow.textContent = '←';
    arrow.style.cssText = 'position:absolute;left:10px;top:10px;width:40px;height:40px;border-radius:50%;border:2px solid #fff8;background:#000a;color:#fff;font:800 22px/1 var(--hud-body,ui-monospace,monospace);cursor:pointer;opacity:0;pointer-events:none;transition:opacity .3s;z-index:4';
    arrow.addEventListener('click', () => this.back());
    this.backArrow = arrow;
    stage.append(this.bodyLayer, this.regionLayer, div('position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 90px #0009;border-radius:8px'), arrow, this.popup);

    const back = document.createElement('button');
    back.type = 'button';
    back.dataset.action = 'back';
    back.style.cssText = 'padding:8px 16px;border-radius:8px;border:2px solid #888;background:#222;color:#eee;font:700 14px var(--hud-body,ui-monospace,monospace);cursor:pointer';
    back.addEventListener('click', () => this.back());
    this.backBtn = back;
    const title = div('font:800 22px var(--hud-body,ui-monospace,monospace);letter-spacing:.08em', opts.title ?? 'Body map');
    title.dataset.role = 'map-title';
    const hint = div('color:var(--dim,#999);font:600 13px var(--hud-body,ui-monospace,monospace)', HINT_KB);
    this.hint = hint;
    this.paintDevice();
    // a phone shows the biome panel under the picture: the screen scrolls, and centres when everything fits
    this.root = div('position:fixed;inset:0;z-index:24;background:#0e1014;display:flex;flex-direction:column;align-items:center;overflow-y:auto;color:var(--text,#eee)');
    const col = div('margin:auto 0;display:flex;flex-direction:column;align-items:center;gap:12px;padding:12px 0');
    this.root.id = 'map';
    const main = div('display:flex;gap:0;align-items:center;justify-content:center;flex-wrap:wrap;padding:0 16px');
    main.append(stage, this.panelHost);
    this.col = col;
    this.main = main;
    const foot = div('display:flex;gap:14px;align-items:center');
    foot.append(back, hint);
    col.append(title);
    if (opts.sub) col.append(div('max-width:min(92vw,720px);text-align:center;color:var(--dim,#999);font:600 13px var(--hud-body,ui-monospace,monospace)', opts.sub));
    col.append(main, foot);
    this.root.append(col);
    // right-click anywhere on the screen goes back out of a region (the overview keeps the browser's menu away too)
    this.root.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.zoomed) this.back();
    });
    addEventListener('keydown', this.keyHandler, { capture: true });
    addEventListener('keydown', this.useKb, true);
    addEventListener('mousemove', this.useKb, true);
    this.pads.prime(this.readPads()); // the A that opened the map must not also enter a part
    this.raf = requestAnimationFrame(this.padFrame);
    this.light(null);
  }

  /** The body part lit on the overview (by hover or the D-pad), null when none; inside a region, the region's part. */
  get activePart(): string | null {
    return this.zoomed ?? this.activeId;
  }
  /** The body part the map is inside, null on the overview. */
  get zoomedId(): string | null {
    return this.zoomed;
  }
  /** The site lit inside a region (hover or D-pad), null when none. */
  get activeSite(): string | null {
    return this.zoomed ? this.activeId : null;
  }

  /** The box of a part's shapes (stage fractions): its popup goes beside it, never over it. */
  private boundsOf(p: Part): Rect {
    const bs = p.shapes.map(shapeBounds);
    return { x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)), x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)) };
  }

  private spec(id: string): Part | undefined {
    return this.parts.find((p) => p.inc.id === id);
  }

  // ---- the body ---------------------------------------------------------------------------------------------------
  /** One part's hover shapes, as a group of SVG elements in stage fractions. */
  private partShape(p: Part): SVGGElement {
    // `data-hx/hy`: a point that is inside a shape (the anchor of two lungs sits between them), where a test can hover and click
    const hit = p.shapes.map(shapeCentroid).find((c, i) => shapeContains(p.shapes[i]!, c[0], c[1])) ?? p.anchor;
    const g = svgEl('g', { 'data-incursion': p.inc.id, 'data-hx': String(hit[0]), 'data-hy': String(hit[1]) });
    g.style.cssText = `color:${p.color};cursor:pointer;transition:filter .15s`;
    for (const s of p.shapes) {
      const common = { fill: 'currentColor', 'fill-opacity': '0', stroke: 'currentColor', 'stroke-opacity': '0.3', 'stroke-width': '2', 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round', 'pointer-events': 'all' };
      const el =
        s.type === 'ellipse'
          ? svgEl('ellipse', { ...common, cx: String(s.cx), cy: String(s.cy), rx: String(s.rx), ry: String(s.ry), transform: s.rot ? `rotate(${s.rot} ${s.cx} ${s.cy})` : '' })
          : svgEl('polygon', { ...common, points: s.points.map((q) => q.join(',')).join(' ') });
      el.style.cssText = 'transition:fill-opacity .15s,stroke-opacity .15s';
      g.append(el);
    }
    g.addEventListener('pointerenter', (e) => {
      this.lastPointer = e.pointerType;
      if (!this.zoomed) this.light(p.inc.id);
    });
    g.addEventListener('pointerleave', () => !this.zoomed && this.activeId === p.inc.id && this.via === 'hover' && this.light(null));
    g.addEventListener('pointerdown', (e) => (this.lastPointer = e.pointerType));
    g.addEventListener('click', () => this.enter(p.inc.id));
    this.partEls.set(p.inc.id, g);
    return g;
  }

  /** Light one part (or, in a region, one site) and show its popup; null clears. */
  private light(id: string | null, via: 'hover' | 'focus' = 'hover'): void {
    this.activeId = id;
    this.via = via;
    if (!this.zoomed) {
      for (const p of this.parts) {
        const on = p.inc.id === id;
        const open = this.town.incursionOpen(p.inc.id);
        const g = this.partEls.get(p.inc.id)!;
        g.style.filter = on ? 'drop-shadow(0 0 10px currentColor)' : open ? '' : 'grayscale(1)';
        g.style.cursor = open ? 'pointer' : 'not-allowed';
        for (const el of Array.from(g.children) as SVGElement[]) {
          el.setAttribute('fill-opacity', on ? '0.28' : '0');
          el.setAttribute('stroke-opacity', on ? '1' : open ? '0.3' : '0.15');
        }
      }
      const p = id ? this.spec(id) : undefined;
      this.showPopup(p ? partPopup(this.town, p.inc.id, p.color) : null, p ? this.boundsOf(p) : undefined);
    } else {
      for (const sid of this.siteEls.keys()) this.styleSite(sid);
      const site = id ? this.town.sitesFor(this.zoomed).find((s) => s.id === id) : undefined;
      const color = this.spec(this.zoomed)?.color ?? FALLBACK_COLOR;
      const at = id ? this.siteAt.get(id) : undefined;
      const r = this.stage.getBoundingClientRect();
      const [rx, ry] = [34 / r.width, 34 / r.height]; // a node's reach: its radius plus the label's line
      this.showPopup(site && at ? sitePopup(this.town, site, color) : null, at ? { x0: at[0] - rx, y0: at[1] - ry, x1: at[0] + rx, y1: at[1] + ry } : undefined);
    }
  }

  private showPopup(el: HTMLElement | null, avoid?: Rect): void {
    if (!el) {
      this.popup.style.opacity = '0';
      return;
    }
    this.popup.replaceChildren(el);
    this.popup.style.opacity = '1';
    const r = this.stage.getBoundingClientRect();
    const w = this.popup.offsetWidth || 250;
    const h = this.popup.offsetHeight || 120;
    const box = avoid ?? { x0: 0.5, y0: 0.5, x1: 0.5, y1: 0.5 };
    const { left, top } = popupBeside({ x0: box.x0 * r.width, y0: box.y0 * r.height, x1: box.x1 * r.width, y1: box.y1 * r.height }, w, h, r.width, r.height);
    this.popup.style.transform = `translate(${left}px,${top}px)`;
  }

  /** On a phone the map takes what the card leaves, so the whole screen fits without a scroll whatever font the card gets. */
  private phoneStageHeight(card: HTMLElement): string {
    const probe = div('position:absolute;visibility:hidden;width:344px;left:0;top:0');
    probe.append(card);
    this.root.append(probe); // measured at its final width (the panel itself is still sliding open)
    const cardH = card.offsetHeight;
    probe.remove();
    this.paintDevice(); // the zoomed back button and hint are the final ones (the hint can wrap)
    const chrome = this.col.offsetHeight - this.main.offsetHeight; // title, foot, gaps, padding
    const room = Math.floor(this.root.clientHeight - chrome - cardH);
    return `min(${STAGE_SIDE_PHONE_REGION},${Math.max(room, 120)}px)`;
  }

  /** Go into a body part's own picture. A locked part does not open. */
  enter(id: string): void {
    const p = this.spec(id);
    if (!p || this.zoomed || !this.town.incursionOpen(id)) return;
    this.zoomed = id;
    this.lockUntil = performance.now() + ZOOM_MS;
    const region = regionOf(id, p.anchor);
    this.buildRegion(p, region);
    const phone = matchMedia('(max-width: 600px)').matches; // the card sits under the map: shrink the map and the card so both fit
    const card = biomePanel(this.town, id, p.color, phone);
    this.stage.style.height = phone ? this.phoneStageHeight(card) : STAGE_SIDE;
    this.panelHost.replaceChildren(card);
    this.panelHost.style.width = '344px';
    this.panelHost.style.marginLeft = '18px';
    this.bodyLayer.style.transformOrigin = `${p.anchor[0] * 100}% ${p.anchor[1] * 100}%`;
    this.bodyLayer.style.transform = 'scale(2.4)';
    this.bodyLayer.style.opacity = '0';
    this.bodyLayer.style.pointerEvents = 'none';
    this.regionLayer.style.opacity = '1';
    this.regionLayer.style.transform = 'scale(1)';
    this.backArrow.style.opacity = '1';
    this.backArrow.style.pointerEvents = 'auto';
    this.paintDevice();
    // on a pad / keyboard the first site is lit right away, so A has an obvious meaning
    this.light(this.device === 'pad' ? this.siteEls.keys().next().value ?? null : null, 'focus');
    this.timers.push(setTimeout(() => this.siteEls.forEach((el) => (el.style.pointerEvents = 'auto')), ZOOM_MS));
  }

  /** Back to the whole body. */
  exit(): void {
    if (!this.zoomed) return;
    const id = this.zoomed;
    this.zoomed = null;
    for (const el of this.siteEls.values()) el.remove();
    this.siteEls.clear();
    this.siteAt.clear();
    this.stage.style.height = STAGE_SIDE;
    this.panelHost.style.width = '0';
    this.panelHost.style.marginLeft = '0';
    this.timers.push(setTimeout(() => !this.zoomed && this.panelHost.replaceChildren(), ZOOM_MS)); // once it has slid shut
    this.bodyLayer.style.transform = 'none';
    this.bodyLayer.style.opacity = '1';
    this.bodyLayer.style.pointerEvents = 'auto';
    this.regionLayer.style.opacity = '0';
    this.regionLayer.style.transform = 'scale(.7)';
    this.backArrow.style.opacity = '0';
    this.backArrow.style.pointerEvents = 'none';
    this.lockUntil = performance.now() + ZOOM_MS;
    this.paintDevice();
    this.light(this.device === 'pad' ? id : null, 'focus');
  }

  // ---- a region ---------------------------------------------------------------------------------------------------
  private buildRegion(p: Part, region: Region): void {
    this.regionPic.replaceChildren();
    const img = document.createElement('img');
    img.src = `${import.meta.env.BASE_URL}${region.image}`;
    img.alt = `${p.inc.name}`;
    img.draggable = false;
    const c = region.crop;
    img.style.cssText = c
      ? `position:absolute;width:${100 / c.w}%;height:${100 / c.h}%;left:${(-c.x / c.w) * 100}%;top:${(-c.y / c.h) * 100}%;user-select:none`
      : 'position:absolute;inset:0;width:100%;height:100%;user-select:none';
    this.regionPic.append(img);
    const sites = this.town.sitesFor(p.inc.id);
    sites.forEach((site) => {
      const at = region.sites[site.slot] ?? ([0.5, 0.5] as Pt);
      this.siteAt.set(site.id, at);
      this.siteEls.set(site.id, this.siteNode(p, site, at));
    });
  }

  private siteNode(p: Part, site: SiteDef, at: Pt): HTMLElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.site = site.id;
    b.dataset.ax = String(at[0]);
    b.dataset.ay = String(at[1]);
    b.setAttribute('aria-label', site.name);
    b.style.cssText = `position:absolute;left:${at[0] * 100}%;top:${at[1] * 100}%;transform:translate(-50%,-50%);width:52px;height:52px;padding:0;border:3px solid ${p.color};border-radius:50%;background:#000b;cursor:pointer;color:${p.color};pointer-events:none;transition:transform .15s,box-shadow .15s`;
    // the site's resources as little icons on the node, so a glance at the map shows what is where
    const gems = div('position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:2px;pointer-events:none');
    for (const r of site.resources) {
      const def = this.town.meta.resources.get(r);
      if (def) gems.append(resourceIcon(def, 15));
    }
    b.append(gems, div('position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:4px;font:700 12px var(--hud-body,ui-monospace,monospace);white-space:nowrap;text-shadow:0 1px 3px #000,0 0 6px #000;pointer-events:none', site.name));
    b.addEventListener('pointerenter', (e) => {
      this.lastPointer = e.pointerType;
      if (this.zoomed) this.light(site.id);
    });
    b.addEventListener('pointerleave', () => this.activeId === site.id && this.via === 'hover' && this.light(null));
    b.addEventListener('pointerdown', (e) => (this.lastPointer = e.pointerType));
    b.addEventListener('click', () => {
      // a finger has no hover: the first tap shows the popup, a second tap on the same site starts the run
      if (this.lastPointer === 'touch' && this.activeId !== site.id) this.light(site.id, 'focus');
      else this.go(site.id);
    });
    this.regionPic.parentElement!.append(b);
    return b;
  }

  private styleSite(id: string): void {
    const el = this.siteEls.get(id);
    if (!el) return;
    const on = id === this.activeId;
    el.style.transform = `translate(-50%,-50%) scale(${on ? 1.2 : 1})`;
    el.style.boxShadow = on ? '0 0 0 4px #fff4, 0 0 18px currentColor' : 'none';
  }

  // ---- input ------------------------------------------------------------------------------------------------------
  /** Esc / right-click / B / the arrow: out of the region first, then out of the map. */
  private back(): void {
    if (this.zoomed) this.exit();
    else this.onBack();
  }

  /** Enter / A: go into the lit part, or start the lit site's run. */
  private confirm(): void {
    if (performance.now() < this.lockUntil || !this.activeId) return;
    if (this.zoomed) this.go(this.activeId);
    else this.enter(this.activeId);
  }

  /** D-pad / arrows: move the lit item toward a direction. The first press lights the first item. */
  private move(dir: 'up' | 'down' | 'left' | 'right'): void {
    if (this.zoomed) {
      const items = [...this.siteAt].map(([id, [x, y]]) => ({ id, x, y }));
      const next = focusNext(items, this.activeId, dir);
      if (next) this.light(next, 'focus');
    } else {
      const items = this.parts.map((p) => ({ id: p.inc.id, x: p.anchor[0], y: p.anchor[1] }));
      const first = this.parts.find((p) => this.town.incursionOpen(p.inc.id)) ?? this.parts[0];
      const next = this.activeId ? focusNext(items, this.activeId, dir) : first?.inc.id;
      if (next) this.light(next, 'focus');
    }
  }

  /** Gamepad: the D-pad / stick moves the focus, A goes in / starts the run, B goes back. */
  private padFrame = (now: number): void => {
    const pads = this.readPads();
    if (pads.some(padActive)) this.setDevice('pad');
    for (const ev of this.pads.poll(now, pads)) {
      if (ev === 'confirm') this.confirm();
      else if (ev === 'back') {
        this.back();
        if (this.dead) return;
      } else if (ev === 'left' || ev === 'right' || ev === 'up' || ev === 'down') this.move(ev);
    }
    if (!this.dead) this.raf = requestAnimationFrame(this.padFrame);
  };

  private setDevice(d: Device): void {
    if (d === this.device) return;
    this.device = d;
    this.paintDevice();
    // a pad has no pointer: light something so the first A press has a meaning
    if (d === 'pad' && !this.activeId) this.move('down');
  }

  /** Back button and hint: Esc on the keyboard, the B button on a pad; "to town" on the overview, "to the body" inside a region. */
  private paintDevice(): void {
    const pad = this.device === 'pad';
    const zoomed = this.zoomed !== null;
    const label = zoomed ? 'Back to the body' : (this.opts.homeLabel ?? 'Back to town');
    this.backBtn.replaceChildren(document.createTextNode(pad ? `${label} ` : `${label} (Esc)`));
    if (pad) this.backBtn.appendChild(glyph('pad', 'B'));
    this.hint.textContent = pad ? (zoomed ? HINT_ZOOM_PAD : HINT_PAD) : zoomed ? HINT_ZOOM_KB : HINT_KB;
  }

  private go(siteId: string): void {
    if (this.zoomed && this.siteEls.has(siteId)) this.onGo(this.zoomed, siteId);
  }

  destroy(): void {
    removeEventListener('keydown', this.keyHandler, { capture: true });
    removeEventListener('keydown', this.useKb, true);
    removeEventListener('mousemove', this.useKb, true);
    this.dead = true;
    for (const t of this.timers) clearTimeout(t);
    cancelAnimationFrame(this.raf);
    this.root.remove();
  }
}
