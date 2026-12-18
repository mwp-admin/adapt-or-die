// The panel behind E at a building: name, level, what each level unlocks, and the Rebuild / Upgrade button with its cost above it
// (have/need per resource, short ones red). E / pad A buys, Esc / pad B closes (E / A close too when there is nothing left to buy).
// Everything shown is read from the building's data (data/meta/buildings) and the resource registry, so new JSON shows up without touching this file.
import { type BuyResult, type Town, prettifyId } from '../meta';
import { costText, upgradeView, type CostRow } from './buildingModel';
import { PadNav, readPads } from './menuModel';

export function div(css: string, text?: string, parent?: HTMLElement): HTMLElement {
  const e = document.createElement('div');
  e.style.cssText = css;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

/** "weapon:spear" -> "Spear (weapon)" */
function unlockText(u: string): string {
  const [kind, id] = u.split(':') as [string, string];
  return `${prettifyId(id)} (${kind})`;
}

const SHORT = '#ff5a5a';

/** One resource of the cost: its icon, its name and have/need (red when short). */
function costChip(r: CostRow, parent: HTMLElement): void {
  const chip = div(`display:flex;align-items:center;gap:6px;padding:3px 9px 3px 5px;border:1px solid ${r.short ? SHORT : r.color}66;border-radius:8px;background:#ffffff0d;color:${r.short ? SHORT : 'var(--text,#eee)'}`, undefined, parent);
  chip.dataset.resource = r.id;
  chip.dataset.short = String(r.short);
  chip.title = r.name;
  if (r.icon) {
    const img = document.createElement('img');
    img.src = `${import.meta.env.BASE_URL}${r.icon}`;
    img.alt = r.name;
    img.style.cssText = 'width:24px;height:24px;object-fit:contain;filter:drop-shadow(0 1px 2px #000a)';
    chip.appendChild(img);
  }
  div('font-size:12px;color:var(--dim,#bbb)', r.name, chip);
  div('font-weight:800;font-variant-numeric:tabular-nums', costText(r), chip).dataset.role = 'have-need';
}

export interface PanelHooks {
  /** the Rebuild / Upgrade button was used (click, E or pad A): `result` says what happened */
  onBuy?: (id: string, result: BuyResult) => void;
  /** 'pad' swaps the key hints to A / B */
  device?: () => 'pad' | 'keyboard';
}

/** The panel's content for one building. Pure DOM, no game state beyond `town`; `buy` runs when the button is used. */
export function buildingPanel(town: Town, buildingId: string, buy?: () => void, device: 'pad' | 'keyboard' = 'keyboard'): HTMLElement {
  const b = town.meta.buildings.get(buildingId);
  const root = div('min-width:340px;max-width:440px;padding:18px 22px;background:#1a0a12f2;border:2px solid var(--edge,#6fd);border-radius:10px;color:var(--text,#eee);font:600 14px/1.5 var(--hud-body,ui-monospace,monospace);box-shadow:0 8px 40px #000a');
  root.dataset.panel = buildingId;
  const pad = device === 'pad';
  let hint = `${pad ? 'B' : 'Esc'}: close`;
  if (!b) {
    div('font-size:18px', 'Unknown building', root);
    div('color:#f88', `No building "${buildingId}" in data.`, root);
  } else {
    const level = town.buildingLevel(b.id);
    const max = b.levels.length - 1;
    const head = div('display:flex;justify-content:space-between;align-items:baseline;gap:16px', undefined, root);
    div('font-size:20px;font-weight:800;letter-spacing:.04em', b.name, head).dataset.role = 'name';
    div('color:var(--gold,#ffd23f)', level === 0 ? 'Ruined' : `Level ${level}/${max}`, head).dataset.role = 'level';
    const intro = b.levels[level]?.text ?? (level === 0 ? 'Ruined. Rebuild it to bring it back.' : b.text);
    if (intro) div('margin:8px 0 10px;color:var(--dim,#bbb)', intro, root);
    if (b.text && b.text !== intro) div('margin:0 0 10px;color:var(--dim,#bbb)', b.text, root);
    const ladder = div('display:flex;flex-direction:column;gap:3px', undefined, root);
    for (let i = 1; i <= max; i++) {
      const lv = b.levels[i]!;
      const what = lv.unlocks.map(unlockText).join(', ') || lv.text || 'Stronger';
      const done = i <= level;
      div(`display:flex;gap:10px;color:${done ? '#7f7' : i === level + 1 ? '#eee' : '#777'}`, undefined, ladder).append(div('width:26px', done ? '✓' : `L${i}`), div('', what));
    }
    const up = upgradeView(town, b.id);
    const box = div('margin-top:14px;display:flex;flex-direction:column;align-items:stretch;gap:8px', undefined, root);
    if (up?.kind === 'upgrade') {
      const costs = div('display:flex;flex-wrap:wrap;justify-content:center;gap:6px', undefined, box);
      costs.dataset.role = 'cost';
      for (const r of up.rows) costChip(r, costs);
      const key = pad ? 'A' : 'E';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.role = 'upgrade';
      btn.dataset.canBuy = String(up.canBuy);
      btn.textContent = `${up.verb} (${key})`;
      btn.style.cssText = `padding:10px 16px;border-radius:9px;border:2px solid ${up.canBuy ? 'var(--gold,#ffd23f)' : '#6a4a54'};background:${up.canBuy ? '#3a2a0c' : '#241218'};color:${up.canBuy ? 'var(--gold,#ffd23f)' : '#a88'};font:800 16px var(--hud-body,ui-monospace,monospace);letter-spacing:.06em;cursor:pointer`;
      btn.addEventListener('click', () => buy?.());
      box.appendChild(btn);
      hint = `${key}: ${up.verb.toLowerCase()} · ${hint}`;
    } else if (up?.kind === 'maxed') {
      div('text-align:center;color:#7f7;font-weight:800;letter-spacing:.06em', 'Fully rebuilt', box).dataset.role = 'maxed';
      hint = `${pad ? 'A / B' : 'E / Esc'}: close`;
    }
  }
  div('margin-top:14px;color:var(--dim,#999);font-size:12px', hint, root).dataset.role = 'hint';
  root.addEventListener('click', (e) => e.stopPropagation());
  return root;
}

/** One full-screen overlay that shows a panel at a time. */
export class PanelHost {
  private layer: HTMLElement;
  private current: string | null = null;
  private pads = new PadNav();
  private raf = 0;

  constructor(private town: Town, private hooks: PanelHooks = {}) {
    this.layer = div('position:fixed;inset:0;z-index:25;background:#0008;display:none;align-items:center;justify-content:center');
    document.body.appendChild(this.layer);
    this.layer.addEventListener('click', () => this.close());
    addEventListener('keydown', (e) => {
      if (!this.current || e.repeat) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close();
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.confirm();
      }
    }, { capture: true });
    // a purchase from elsewhere (the debug panel) shows at once
    town.onChange(() => this.current && this.render());
  }

  get open(): boolean {
    return this.current !== null;
  }

  get building(): string | null {
    return this.current;
  }

  show(buildingId: string): void {
    this.current = buildingId;
    this.render();
    this.layer.style.display = 'flex';
    this.pads.prime(readPads()); // the A that opened the panel must not also buy
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.poll);
  }

  close(): void {
    this.current = null;
    cancelAnimationFrame(this.raf);
    this.layer.style.display = 'none';
    this.layer.replaceChildren();
  }

  /** E / pad A: buy the next level, or close when there is nothing to buy. */
  private confirm(): void {
    if (this.current && upgradeView(this.town, this.current)?.kind === 'upgrade') this.buy();
    else this.close();
  }

  /** Tries the purchase; the result goes to `onBuy` (sound, effects) and the panel redraws (new level, new cost, new red). */
  buy(): BuyResult | null {
    const id = this.current;
    if (!id) return null;
    const result = this.town.upgradeBuilding(id);
    this.hooks.onBuy?.(id, result);
    this.render();
    const el = this.layer.firstElementChild;
    if (result.ok) el?.animate([{ boxShadow: '0 0 0 #ffd23f00' }, { boxShadow: '0 0 46px #ffd23fcc' }, { boxShadow: '0 8px 40px #000a' }], { duration: 600, easing: 'ease-out' });
    else el?.querySelector('[data-role=upgrade]')?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(0)' }], { duration: 260 });
    return result;
  }

  private render(): void {
    if (this.current) this.layer.replaceChildren(buildingPanel(this.town, this.current, () => this.buy(), this.hooks.device?.() ?? 'keyboard'));
  }

  private poll = (now: number): void => {
    if (!this.current) return;
    for (const ev of this.pads.poll(now, readPads())) {
      if (ev === 'confirm') this.confirm();
      else if (ev === 'back') this.close();
      if (!this.current) return;
    }
    this.raf = requestAnimationFrame(this.poll);
  };
}

/** The one "E: ..." line at the bottom of the screen. `set(null)` hides it. */
export function createPrompt() {
  const root = div('position:fixed;left:50%;bottom:48px;transform:translateX(-50%);padding:8px 18px;background:#000b;border:1px solid var(--edge,#6fd);border-radius:8px;color:var(--text,#eee);font:700 15px var(--hud-body,ui-monospace,monospace);letter-spacing:.04em;pointer-events:none;display:none;z-index:20');
  root.dataset.role = 'prompt';
  document.body.appendChild(root);
  return {
    set(text: string | null): void {
      root.style.display = text ? 'block' : 'none';
      if (text && root.textContent !== text) root.textContent = text;
    },
  };
}
