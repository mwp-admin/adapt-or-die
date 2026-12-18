// The panel behind E at a building: name, level, what each level unlocks, and the Rebuild / Upgrade button with its cost above it
// (have/need per resource, short ones red). E / pad A buys, Esc / pad B closes (E / A close too when there is nothing left to buy).
// Everything shown is read from the building's data (data/meta/buildings) and the resource registry, so new JSON shows up without touching this file.
import { type BuyResult, type Town, prettifyId } from '../meta';
import type { FeverTuning } from '../core/content/schema';
import { costText, feverOptions, upgradeView, weaponRows, type CostRow } from './buildingModel';
import { PadNav, padReader } from './menuModel';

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
  /** a weapon was picked at the building (click or its number key): it is equipped already */
  onEquip?: (weaponId: string) => void;
  /** the Heart's Fever numbers and texts (data/tuning/fever.json); without them the Heart panel has no Fever row */
  fever?: () => FeverTuning;
  /** the Fever for the next run was picked (click, arrows, D-pad, digit): it is saved already */
  onFever?: (level: number) => void;
}

/** The panel's content for one building. Pure DOM, no game state beyond `town`; `buy` runs when the button is used. */
export function buildingPanel(town: Town, buildingId: string, buy?: () => void, device: 'pad' | 'keyboard' = 'keyboard', equip?: (weaponId: string) => void, fever?: { tune: FeverTuning; set: (level: number) => void }): HTMLElement {
  const b = town.meta.buildings.get(buildingId);
  const root = div('min-width:340px;max-width:440px;padding:18px 22px;background:#1a0a12f2;border:2px solid var(--edge,#6fd);border-radius:10px;color:var(--text,#eee);font:600 14px/1.5 var(--hud-body,ui-monospace,monospace);box-shadow:0 8px 40px #000a');
  root.dataset.panel = buildingId;
  const pad = device === 'pad';
  let hint = `${pad ? 'B' : 'Esc'}: close`;
  let weaponKeys = '';
  let feverKeys = '';
  if (!b) {
    div('font-size:18px', 'Unknown building', root);
    div('color:#f88', `No building "${buildingId}" in data.`, root);
  } else {
    const level = town.buildingLevel(b.id);
    const max = b.levels.length - 1;
    const head = div('display:flex;justify-content:space-between;align-items:baseline;gap:16px', undefined, root);
    div('font-size:20px;font-weight:800;letter-spacing:.04em', b.name, head).dataset.role = 'name';
    div('color:var(--gold,#ffd23f)', level === 0 ? 'Ruined' : `Level ${level}/${max}`, head).dataset.role = 'level';
    // the header already says "Ruined" at level 0: the data text's own "Ruined." lead-in is not repeated under it
    const lead = level === 0 ? (b.levels[0]?.text ?? '').replace(/^Ruined\.?\s*/i, '') : '';
    const intro = level === 0 ? lead || 'Rebuild it to bring it back.' : b.levels[level]?.text ?? b.text;
    if (intro) div('margin:8px 0 10px;color:var(--dim,#bbb)', intro, root);
    if (b.text && b.text !== intro) div('margin:0 0 10px;color:var(--dim,#bbb)', b.text, root);
    const ladder = div('display:flex;flex-direction:column;gap:3px', undefined, root);
    for (let i = 1; i <= max; i++) {
      const lv = b.levels[i]!;
      const what = lv.unlocks.map(unlockText).join(', ') || lv.text || 'Stronger';
      const done = i <= level;
      div(`display:flex;gap:10px;color:${done ? '#7f7' : i === level + 1 ? '#eee' : '#777'}`, undefined, ladder).append(div('width:26px', done ? '✓' : `L${i}`), div('', what));
    }
    const weapons = weaponRows(town, b.id);
    if (weapons.length) {
      const list = div('margin-top:14px;display:flex;flex-direction:column;gap:5px', undefined, root);
      list.dataset.role = 'weapons';
      div('color:var(--dim,#bbb);font-size:12px;letter-spacing:.06em', 'WEAPON FOR THE NEXT RUN', list);
      for (const w of weapons) {
        const on = w.state === 'equipped';
        const row = div(`display:flex;align-items:center;gap:10px;padding:6px 10px;border-radius:8px;border:2px solid ${on ? 'var(--gold,#ffd23f)' : '#6a4a54'};background:${on ? '#3a2a0c' : '#241218'};color:${w.state === 'locked' ? '#777' : 'var(--text,#eee)'};cursor:${w.state === 'owned' ? 'pointer' : 'default'}`, undefined, list);
        row.dataset.weapon = w.id;
        row.dataset.state = w.state;
        div('width:18px;color:var(--dim,#999)', String(w.key), row);
        div('flex:1;font-weight:800', w.name, row);
        div(`color:${on ? 'var(--gold,#ffd23f)' : '#aaa'};font-size:12px`, on ? 'Equipped' : w.state === 'locked' ? `Locked${w.need ? ` (${w.need})` : ''}` : 'Equip', row);
        if (w.state === 'owned') row.addEventListener('click', () => equip?.(w.id));
      }
      weaponKeys = weapons.map((w) => w.key).join('/');
    }
    const options = fever ? feverOptions(town, b.id, fever.tune) : [];
    if (fever && options.length) {
      const row = div('margin-top:14px;display:flex;flex-direction:column;gap:5px', undefined, root);
      row.dataset.role = 'fever';
      div('color:var(--dim,#bbb);font-size:12px;letter-spacing:.06em', fever.tune.panelTitle, row);
      const chips = div('display:flex;gap:6px', undefined, row);
      for (const o of options) {
        const on = o.state === 'selected';
        const chip = div(`flex:1;text-align:center;padding:6px 8px;border-radius:8px;border:2px solid ${on ? 'var(--gold,#ffd23f)' : '#6a4a54'};background:${on ? '#3a2a0c' : '#241218'};color:${o.state === 'locked' ? '#777' : on ? 'var(--gold,#ffd23f)' : 'var(--text,#eee)'};font-weight:800;cursor:${o.state === 'locked' ? 'default' : 'pointer'}`, o.label, chips);
        chip.dataset.fever = String(o.level);
        chip.dataset.state = o.state;
        if (o.need) chip.title = o.need;
        if (o.state !== 'locked') chip.addEventListener('click', () => fever.set(o.level));
      }
      feverKeys = pad ? 'D-pad: Fever' : '←/→: Fever';
    }
    const up = upgradeView(town, b.id);
    const box = div('margin-top:14px;display:flex;flex-direction:column;align-items:stretch;gap:8px', undefined, root);
    if (up?.kind === 'upgrade') {
      const costs = div('display:flex;flex-wrap:wrap;justify-content:center;gap:6px', undefined, box);
      costs.dataset.role = 'cost';
      for (const r of up.rows) costChip(r, costs);
      if (up.needs) div('text-align:center;color:#f88;font-weight:800', `Needs ${up.needs}`, box).dataset.role = 'needs';
      const key = pad ? 'A' : 'E';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.role = 'upgrade';
      btn.dataset.canBuy = String(up.canBuy);
      btn.disabled = !!up.needs;
      btn.textContent = `${up.verb} (${key})`;
      btn.style.cssText = `padding:10px 16px;border-radius:9px;border:2px solid ${up.canBuy ? 'var(--gold,#ffd23f)' : '#6a4a54'};background:${up.canBuy ? '#3a2a0c' : '#241218'};color:${up.canBuy ? 'var(--gold,#ffd23f)' : '#a88'};font:800 16px var(--hud-body,ui-monospace,monospace);letter-spacing:.06em;cursor:${up.needs ? 'not-allowed' : 'pointer'}`;
      btn.addEventListener('click', () => buy?.());
      box.appendChild(btn);
      hint = `${key}: ${up.verb.toLowerCase()} · ${hint}`;
    } else if (up?.kind === 'maxed') {
      div('text-align:center;color:#7f7;font-weight:800;letter-spacing:.06em', 'Fully rebuilt', box).dataset.role = 'maxed';
      hint = `${pad ? 'A / B' : 'E / Esc'}: close`;
    }
  }
  div('margin-top:14px;color:var(--dim,#999);font-size:12px', [weaponKeys && `${weaponKeys}: weapon`, feverKeys, hint].filter(Boolean).join(' · '), root).dataset.role = 'hint';
  root.addEventListener('click', (e) => e.stopPropagation());
  return root;
}

/** One full-screen overlay that shows a panel at a time. */
export class PanelHost {
  private layer: HTMLElement;
  private current: string | null = null;
  private pads = new PadNav();
  private readPads = padReader();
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
      } else if (/^Digit[1-9]$/.test(e.code)) {
        const row = weaponRows(this.town, this.current).find((w) => w.key === Number(e.code.slice(5)));
        if (!row) return;
        e.preventDefault();
        e.stopImmediatePropagation(); // the digit picks a weapon here, not under the panel
        if (row.state === 'owned') this.equipWeapon(row.id);
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        if (!this.stepFever(e.code === 'ArrowRight' ? 1 : -1)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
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
    this.pads.prime(this.readPads()); // the A that opened the panel must not also buy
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

  /** Moves the Fever one step (the Heart panel only); false when this panel has no Fever row. */
  private stepFever(by: number): boolean {
    if (!this.current || !this.hooks.fever || !feverOptions(this.town, this.current, this.hooks.fever()).length) return false;
    this.setFever(this.town.fever + by);
    return true;
  }

  /** Sets the Fever for the next run (clamped to 0..Heart level by the town) and redraws. */
  setFever(level: number): void {
    const before = this.town.fever;
    const now = this.town.setFever(level);
    if (now !== before) this.hooks.onFever?.(now);
    this.render();
  }

  /** Puts a weapon you own in the loadout for the next run. */
  equipWeapon(id: string): void {
    if (!this.town.equip('weapon', id)) return;
    this.hooks.onEquip?.(id);
    this.render();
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
    if (this.current) this.layer.replaceChildren(buildingPanel(this.town, this.current, () => this.buy(), this.hooks.device?.() ?? 'keyboard', (id) => this.equipWeapon(id), this.hooks.fever && { tune: this.hooks.fever(), set: (n) => this.setFever(n) }));
  }

  private poll = (now: number): void => {
    if (!this.current) return;
    for (const ev of this.pads.poll(now, this.readPads())) {
      if (ev === 'confirm') this.confirm();
      else if (ev === 'back') this.close();
      else if (ev === 'left' || ev === 'right') this.stepFever(ev === 'right' ? 1 : -1);
      if (!this.current) return;
    }
    this.raf = requestAnimationFrame(this.poll);
  };
}

/** The one "E: ..." line at the bottom of the screen. `set(null)` hides it. */
export function createPrompt() {
  const root = div('position:fixed;left:50%;transform:translateX(-50%);padding:8px 18px;background:#000b;border:1px solid var(--edge,#6fd);border-radius:8px;color:var(--text,#eee);font:700 15px var(--hud-body,ui-monospace,monospace);letter-spacing:.04em;pointer-events:none;display:none;z-index:20');
  root.dataset.role = 'prompt';
  root.className = 'hud-prompt'; // its spot, clear of the skills row, is in theme.ts
  document.body.appendChild(root);
  return {
    set(text: string | null): void {
      root.style.display = text ? 'block' : 'none';
      root.classList.toggle('on', !!text);
      if (text && root.textContent !== text) root.textContent = text;
    },
  };
}
