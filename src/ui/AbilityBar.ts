// The combat HUD under the cell: the ability bar (LMB / RMB / special / dash, each with an icon, a cooldown sweep, a ready flash
// and a charge fill) and the weapon slots 1/2/3. UI only: it reads cooldowns and button state, it never changes them.
// Numbers come from abilityModel.ts; the CSS (sizes at phone widths, the animations) is in theme.ts.
import { chargeFraction, comboStep, CooldownGauge, cooldownText, slotCooldown } from './abilityModel';
import { icon } from './icons';

function el(tag: string, css: string, parent: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent.appendChild(e);
  return e;
}

/** replays a CSS animation that is already on the element */
function replay(e: HTMLElement, cls: string): void {
  e.classList.remove(cls);
  void e.offsetWidth;
  e.classList.add(cls);
}

export type AbilitySlot = 'primary' | 'secondary' | 'special' | 'dash';
const SLOTS: readonly AbilitySlot[] = ['primary', 'secondary', 'special', 'dash'];
const KEYS: Record<AbilitySlot, string> = { primary: 'LMB', secondary: 'RMB', special: 'E', dash: 'SPACE' };
const COLORS: Record<AbilitySlot, string> = { primary: '#ffd34d', secondary: '#ff9a4d', special: '#b48cff', dash: '#6fe3ff' };
/** a button held without a hold time in its slot still shows a charge fill over this long */
const DEFAULT_HOLD = 0.25;
/** a combo pip stays lit this long after its swing ends, so a fast chain reads as 1-2-3 */
const PIP_LINGER = 0.45;

/** What the bar needs from the player: the slot's skills, cooldowns, button state and the running action. */
export interface AbilitySource {
  slot(name: AbilitySlot): { tap?: readonly string[]; hold?: string; holdTime?: number } | undefined;
  cooldownLeft(skillId: string): number;
  held(name: AbilitySlot): boolean;
  /** id of the action running now, or null */
  action(): string | null;
  /** 0..1 fill of the charge the running action is building (0 when none); with it the bar shows nothing until the charge has started */
  charge?(): number;
}

export interface AbilityLook {
  icon: string;
  name: string;
}

interface Tile {
  root: HTMLElement;
  glyph: HTMLElement;
  sweep: HTMLElement;
  time: HTMLElement;
  charge: HTMLElement;
  pips: HTMLElement[];
  key: HTMLElement;
  gauge: CooldownGauge;
  heldFor: number;
  look: string;
  pipStep: number;
  pipUntil: number;
}

export function createAbilityBar() {
  const root = el('div', 'position:fixed;left:50%;bottom:60px;transform:translateX(-50%);display:flex;align-items:flex-end;gap:10px;pointer-events:none;z-index:12', document.body);
  root.className = 'hud-ab';
  const tiles = new Map<AbilitySlot, Tile>();
  for (const s of SLOTS) {
    const t = el('div', `--c:${COLORS[s]};`, root);
    t.className = 'hud-ab-tile';
    t.dataset.slot = s;
    const pipRow = el('div', 'position:absolute;left:0;right:0;top:-9px;display:flex;justify-content:center;gap:4px', t);
    const pips = [0, 1, 2].map(() => {
      const p = el('div', '', pipRow);
      p.className = 'hud-ab-pip';
      return p;
    });
    const glyph = el('div', 'position:absolute;inset:20%;', t);
    const sweep = el('div', 'position:absolute;inset:0;border-radius:inherit;opacity:0', t);
    const time = el('div', 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:800 15px var(--hud-body);color:#fff;text-shadow:0 1px 3px #000,0 0 4px #000', t);
    const charge = el('div', 'position:absolute;left:5px;right:5px;bottom:4px;height:4px;border-radius:2px;background:#0008;overflow:hidden;opacity:0', t);
    el('div', 'height:100%;width:100%;background:var(--c);transform-origin:left;transform:scaleX(0);box-shadow:0 0 6px var(--c)', charge);
    const key = el('div', '', t);
    key.className = 'hud-ab-key';
    key.textContent = KEYS[s];
    tiles.set(s, { root: t, glyph, sweep, time, charge, pips, key, gauge: new CooldownGauge(), heldFor: 0, look: '', pipStep: -1, pipUntil: 0 });
  }
  let weapon: Record<'primary' | 'secondary', AbilityLook> | undefined;
  let clock = 0;

  const paint = (s: AbilitySlot, t: Tile, name: string, ico: string): void => {
    const sig = `${ico}|${name}`;
    if (sig === t.look) return;
    t.look = sig;
    t.glyph.innerHTML = icon(ico);
    t.root.title = `${name} (${KEYS[s]})`;
  };

  return {
    /** hidden between runs (title card, town) */
    show(v: boolean): void {
      root.style.display = v ? 'flex' : 'none'; // '' would drop the inline flex: the tiles then stacked in a column after the title card
    },
    /** A new weapon is in the hands: its icons, and a clean slate for the cooldown readings. */
    setWeapon(w: Record<'primary' | 'secondary', AbilityLook> | undefined): void {
      weapon = w;
      for (const t of tiles.values()) t.gauge.reset();
    },
    /** once per frame, `dt` in real seconds */
    update(src: AbilitySource, dt: number): void {
      clock += dt;
      const current = src.action();
      for (const s of SLOTS) {
        const t = tiles.get(s)!;
        const def = src.slot(s);
        const taps = def?.tap ?? [];
        const hide = !def || (taps.length === 0 && !def.hold);
        t.root.style.display = hide ? 'none' : '';
        if (hide) continue;
        const ids = [...taps, ...(def.hold ? [def.hold] : [])];
        const look = (s === 'primary' || s === 'secondary' ? weapon?.[s] : undefined) ?? { icon: s === 'special' ? 'special' : s, name: s };
        paint(s, t, look.name, look.icon);

        // cooldown: a dark clock-hand sweep, the seconds, and a flash when it is ready again
        const left = slotCooldown(ids, src.cooldownLeft);
        const cd = t.gauge.update(left);
        t.sweep.style.opacity = cd.frac > 0 ? '1' : '0';
        if (cd.frac > 0) t.sweep.style.background = `conic-gradient(transparent ${((1 - cd.frac) * 360).toFixed(1)}deg,#12060cd0 0)`;
        t.time.textContent = cooldownText(left);
        t.root.classList.toggle('hud-ab-cool', cd.frac > 0);
        if (cd.justReady) replay(t.root, 'hud-ab-ready');

        // charge: only for a slot with a hold, while its button is down
        const held = src.held(s);
        t.heldFor = held ? t.heldFor + dt : 0;
        const ch = src.charge
          ? def.hold && current === def.hold && held ? Math.min(1, src.charge()) : 0
          : chargeFraction(t.heldFor, def.holdTime ?? DEFAULT_HOLD, !!def.hold);
        t.charge.style.opacity = ch > 0 ? '1' : '0';
        (t.charge.firstElementChild as HTMLElement).style.transform = `scaleX(${ch.toFixed(3)})`;
        t.root.classList.toggle('hud-ab-charged', ch >= 1);

        // lit while its own action is running (or the button is held)
        const step = comboStep(taps, current);
        const running = step >= 0 || (!!def.hold && current === def.hold);
        t.root.classList.toggle('hud-ab-on', running || (held && cd.frac === 0));

        // combo pips (only for a slot with a combo): the step now, lingering a moment
        if (step >= 0) {
          t.pipStep = step;
          t.pipUntil = clock + PIP_LINGER;
        }
        const lit = clock < t.pipUntil ? t.pipStep : -1;
        t.pips.forEach((p, i) => {
          p.style.display = i < taps.length && taps.length > 1 ? '' : 'none';
          p.classList.toggle('hud-ab-pip-on', i === lit);
        });
      }
    },
  };
}

export interface WeaponSlotLook {
  name: string;
  icon: string;
}

/** The 1/2/3 weapon pick, bottom-left above the cell's health bar: the one in hand is lit and named. */
export function createWeaponSlots() {
  const root = el('div', 'position:fixed;left:14px;bottom:56px;display:flex;gap:8px;align-items:flex-end;pointer-events:none;z-index:12', document.body);
  root.className = 'hud-ws';
  let tiles: HTMLElement[] = [];
  let shown = -1;
  return {
    show(v: boolean): void {
      root.style.display = v ? 'flex' : 'none';
    },
    set(weapons: readonly WeaponSlotLook[], current: number): void {
      if (tiles.length !== weapons.length) {
        root.replaceChildren();
        tiles = weapons.map((w, i) => {
          const t = el('div', '', root);
          t.className = 'hud-ws-tile';
          el('div', 'position:absolute;inset:18% 18% 26% 18%', t).innerHTML = icon(w.icon);
          const n = el('div', '', t);
          n.className = 'hud-ws-num';
          n.textContent = String(i + 1);
          const label = el('div', '', t);
          label.className = 'hud-ws-name';
          label.textContent = w.name;
          return t;
        });
      }
      tiles.forEach((t, i) => t.classList.toggle('hud-ws-on', i === current));
      if (current !== shown && shown >= 0) replay(tiles[current]!, 'hud-ws-pop');
      shown = current;
    },
  };
}
