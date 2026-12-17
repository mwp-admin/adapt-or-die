// DOM bits for M3: DNA meter, "pick 1 of 3" overlay, Systems HUD (Tab). Thin on purpose:
// the logic is in DnaSystem / SystemsFeed, which have tests.
import type { AdaptationDef } from '../core';
import type { DeathCardModel } from '../game/deathCard';
import type { FeedLine } from './systemsFeed';

const FONT = 'font:12px/1.4 ui-monospace,monospace;';

function el(tag: string, css: string, parent: HTMLElement = document.body): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent.appendChild(e);
  return e;
}

export function createMeter() {
  const root = el('div', `position:fixed;left:50%;bottom:14px;transform:translateX(-50%);width:320px;${FONT}color:#cfe;pointer-events:none;text-align:center`);
  const label = el('div', 'margin-bottom:3px', root);
  const track = el('div', 'height:10px;background:#0008;border:1px solid #6fd;border-radius:6px;overflow:hidden', root);
  const bar = el('div', 'height:100%;width:0;background:#6fd', track);
  return {
    set(dna: number, threshold: number, picks: number, level: number): void {
      bar.style.width = `${Math.min(100, (dna / threshold) * 100)}%`;
      label.textContent = `DNA ${dna}/${threshold}  ·  adaptations ${level}${picks ? `  ·  ${picks} waiting` : ''}`;
    },
  };
}

export function createHpBar() {
  const root = el('div', `position:fixed;left:50%;top:14px;transform:translateX(-50%);width:320px;${FONT}color:#fdd;pointer-events:none;text-align:center`);
  const track = el('div', 'height:16px;background:#0008;border:1px solid #f66;border-radius:6px;overflow:hidden;position:relative', root);
  const bar = el('div', 'height:100%;width:100%;background:#e24;transition:width .08s', track);
  const label = el('div', 'position:absolute;inset:0;line-height:16px;font-weight:bold;text-shadow:0 0 3px #000', track);
  return {
    set(hp: number, max: number): void {
      bar.style.width = `${Math.max(0, Math.min(100, (hp / max) * 100))}%`;
      label.textContent = `${Math.ceil(Math.max(0, hp))} / ${max}`;
    },
  };
}

/** Big centre text that fades out: WAVE N on waveStart, CLEARED on cleared. */
export function createBanner(holdMs = 1000) {
  const root = el('div', 'position:fixed;left:0;right:0;top:28%;text-align:center;font:bold 64px ui-monospace,monospace;letter-spacing:6px;color:#fff;text-shadow:0 0 12px #000,0 0 28px #e24;pointer-events:none;opacity:0;transition:opacity .35s');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let up = false;
  const hide = (): void => {
    clearTimeout(timer);
    up = false;
    root.style.opacity = '0';
  };
  return {
    /** the banner is on screen (other overlays wait for it) */
    get visible(): boolean {
      return up;
    },
    show(text: string, color = '#fff'): void {
      clearTimeout(timer);
      root.textContent = text;
      root.style.color = color;
      root.style.opacity = '1';
      up = true;
      timer = setTimeout(hide, holdMs);
    },
    hide,
  };
}

/** The death card: headline, run stats and the adaptations next to a turntable of the final cell. Text and layout come from the model (data/tuning/deathcard.json). */
export function createDeathScreen(turntable?: { canvas: HTMLCanvasElement }) {
  const root = el('div', `position:fixed;inset:0;z-index:30;background:#200c;display:none;align-items:center;justify-content:center;flex-direction:column;gap:16px;cursor:pointer;${FONT}color:#eee;text-align:center`);
  const title = el('div', 'font:bold 56px ui-monospace,monospace;letter-spacing:8px;text-shadow:0 0 14px #000', root);
  const subtitle = el('div', 'font-size:16px;color:#bbb;margin-top:-8px', root);
  const body = el('div', 'display:flex;align-items:center;justify-content:center;gap:36px;flex-wrap:wrap', root);
  const side = el('div', 'display:flex;flex-direction:column;gap:14px;text-align:left;min-width:220px', body);
  const stats = el('div', 'white-space:pre;line-height:1.8;font-size:16px', side);
  const heading = el('div', 'font-weight:bold;font-size:14px;color:#6fd;letter-spacing:2px;text-transform:uppercase', side);
  const list = el('div', 'display:flex;flex-direction:column;gap:3px;font-size:15px', side);
  const button = el('div', 'margin-top:6px;padding:10px 22px;border:2px solid #6fd;border-radius:8px;color:#6fd;font-weight:bold', root);
  let onRestart: (() => void) | null = null;
  let readyAt = 0;
  let padWas = true;
  // the turntable canvas is only in the page while the card is open
  const close = (): void => {
    onRestart = null;
    root.style.display = 'none';
    turntable?.canvas.remove();
  };
  const go = (): void => {
    if (!onRestart || performance.now() < readyAt) return;
    const f = onRestart;
    close();
    f();
  };
  root.addEventListener('click', go);
  addEventListener('keydown', (e) => {
    if (!onRestart || !['KeyR', 'Enter', 'Space'].includes(e.code)) return;
    e.preventDefault();
    go();
  });
  return {
    get open(): boolean {
      return onRestart !== null;
    },
    show(m: DeathCardModel, restartText: string, inputDelay: number, restart: () => void): void {
      title.textContent = m.title;
      title.style.color = m.titleColor;
      subtitle.textContent = m.subtitle;
      stats.textContent = m.stats.join('\n');
      heading.textContent = m.heading;
      list.replaceChildren();
      if (!m.rows.length) el('div', 'color:#999', list).textContent = m.empty;
      for (const r of m.rows) {
        const row = el('div', `color:${r.color};${r.risky ? 'font-weight:bold;text-shadow:0 0 8px #f024' : ''}`, list);
        row.textContent = r.text;
      }
      button.textContent = restartText;
      onRestart = restart;
      readyAt = performance.now() + inputDelay * 1000;
      padWas = true; // a button held down when the card opens doesn't count
      if (turntable) body.prepend(turntable.canvas);
      root.style.display = 'flex';
    },
    /** Call every frame while open: gamepad A restarts, on a fresh press. */
    pollPad(): void {
      if (!onRestart || typeof navigator === 'undefined' || !navigator.getGamepads) return;
      let down = false;
      for (const p of navigator.getGamepads()) if (p?.connected && p.buttons[0]?.pressed) down = true;
      const press = down && !padWas;
      padWas = down;
      if (press) go();
    },
    hide: close,
  };
}

export const START_CONTROLS =
  'WASD move · Space dash · mouse aim\nLMB attack (hold to keep swinging)\nTab systems · Esc / P pause · R restart · M sound · gamepad OK';

/** The mute line both cards show; `set` keeps it in step with the M key. */
export const soundText = (muted: boolean): string => (muted ? 'M: sound OFF (muted)' : 'M: sound ON');
function soundLine(parent: HTMLElement): (muted: boolean) => void {
  const line = el('div', 'font-size:14px;font-weight:bold', parent);
  return (muted) => {
    line.textContent = soundText(muted);
    line.style.color = muted ? '#f96' : '#9c9';
  };
}

/** Full-screen title card. `start` fires once, on click, any key or (via `pollPad`) gamepad A. */
export function createStartOverlay(touch: boolean) {
  const root = el('div', `position:fixed;inset:0;z-index:50;background:#000c;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:18px;cursor:pointer;${FONT}color:#eee;text-align:center`);
  el('div', 'font:bold 64px ui-monospace,monospace;letter-spacing:6px;color:#fff;text-shadow:0 0 12px #000,0 0 28px #e24', root).textContent = 'ADAPT OR DIE';
  el('div', 'font-size:18px;color:#6fd', root).textContent = 'You are a white blood cell. Eat germs. Adapt.';
  el('div', 'white-space:pre;line-height:1.8;font-size:14px', root).textContent = START_CONTROLS;
  const setMuted = soundLine(root);
  if (touch) el('div', 'font-size:14px;color:#f96', root).textContent = 'Needs keyboard + mouse or a gamepad';
  el('div', 'margin-top:10px;padding:10px 22px;border:2px solid #6fd;border-radius:8px;color:#6fd;font-weight:bold', root).textContent = 'Click, press any key or gamepad A to start';
  let onStart: (() => void) | null = null;
  const go = (): void => {
    if (!onStart) return;
    const f = onStart;
    onStart = null;
    root.remove();
    f();
  };
  root.addEventListener('pointerdown', go);
  addEventListener('keydown', (e) => e.code !== 'KeyM' && go()); // M only toggles sound
  return {
    setMuted,
    get open(): boolean {
      return onStart !== null;
    },
    show(start: () => void): void {
      onStart = start;
    },
    /** Call every frame while open: gamepad A starts the run. */
    pollPad(): void {
      if (!onStart || typeof navigator === 'undefined' || !navigator.getGamepads) return;
      for (const p of navigator.getGamepads()) if (p?.connected && p.buttons[0]?.pressed) return go();
    },
    skip: go,
  };
}

/** Pause card: Esc / P / gamepad Start toggles it, a click resumes. `onChange` fires on every open/close. */
export function createPauseOverlay(onChange: (open: boolean) => void) {
  const root = el('div', `position:fixed;inset:0;z-index:40;background:#000b;display:none;align-items:center;justify-content:center;flex-direction:column;gap:18px;cursor:pointer;${FONT}color:#eee;text-align:center`);
  el('div', 'font:bold 48px ui-monospace,monospace;letter-spacing:6px;color:#fff', root).textContent = 'PAUSED';
  el('div', 'white-space:pre;line-height:1.8;font-size:14px', root).textContent = START_CONTROLS;
  const setMuted = soundLine(root);
  el('div', 'margin-top:10px;padding:10px 22px;border:2px solid #6fd;border-radius:8px;color:#6fd;font-weight:bold', root).textContent = 'Click, Esc, P or gamepad Start to resume';
  let open = false;
  let padWas = false;
  const set = (v: boolean): void => {
    if (v === open) return;
    open = v;
    root.style.display = v ? 'flex' : 'none';
    onChange(v);
  };
  root.addEventListener('pointerdown', () => set(false));
  return {
    setMuted,
    get open(): boolean {
      return open;
    },
    set,
    toggle: (): void => set(!open),
    /** Call every frame: gamepad Start (button 9) toggles, on press only. */
    pollPad(): void {
      if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
      let down = false;
      for (const p of navigator.getGamepads()) if (p?.connected && p.buttons[9]?.pressed) down = true;
      if (down && !padWas) set(!open);
      padWas = down;
    },
  };
}

export interface OfferChoice {
  def: AdaptationDef;
  /** rank the player has now (0 = new) */
  rank: number;
  /** "fed by: shelled ×3" when the DNA eaten favoured this option */
  fed?: string | null;
}

export function createOffer() {
  const root = el('div', `position:fixed;inset:0;background:#000a;display:none;align-items:center;justify-content:center;flex-direction:column;gap:18px;${FONT}color:#eee`);
  const title = el('div', 'font:bold 22px ui-monospace,monospace;color:#6fd', root);
  title.textContent = 'ADAPT';
  const row = el('div', 'display:flex;gap:18px', root);
  const hint = el('div', 'opacity:.7', root);
  hint.textContent = 'click a card, or press 1 / 2 / 3';
  let current: { choices: OfferChoice[]; pick: (i: number) => void } | null = null;

  addEventListener('keydown', (e) => {
    if (!current) return;
    const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
    if (i >= 0 && i < current.choices.length) {
      e.preventDefault();
      current.pick(i);
    }
  });

  return {
    get open(): boolean {
      return current !== null;
    },
    show(choices: OfferChoice[], onPick: (def: AdaptationDef) => void): void {
      row.replaceChildren();
      choices.forEach(({ def, rank, fed }, i) => {
        const risky = def.risk === 'risky';
        const card = el('div', `width:210px;padding:14px;background:#1b1e24;border:2px solid ${risky ? '#ff5a5a' : '#6fd'};border-radius:10px;cursor:pointer`, row);
        el('div', 'font:bold 15px ui-monospace,monospace;margin-bottom:6px', card).textContent = `${i + 1}. ${def.name}`;
        el('div', `margin-bottom:8px;color:${risky ? '#ff8a8a' : '#9fe'}`, card).textContent = `${def.kind}${risky ? ' · RISKY' : ''} · ${rank ? `rank ${rank} -> ${rank + 1}/${def.maxRank}` : `new (max ${def.maxRank})`}`;
        el('div', 'opacity:.85', card).textContent = def.desc;
        if (fed) el('div', 'margin-top:8px;font-size:12px;color:#ffd34d', card).textContent = fed;
        card.addEventListener('click', () => current?.pick(i));
      });
      current = {
        choices,
        pick: (i) => {
          current = null;
          root.style.display = 'none';
          onPick(choices[i]!.def);
        },
      };
      root.style.display = 'flex';
    },
  };
}

export interface SystemsView {
  action: string;
  tags: string[];
  owned: { name: string; rank: number; maxRank: number; kind: string }[];
  feed: readonly FeedLine[];
}

const FEED_COLOR: Record<FeedLine['kind'], string> = { event: '#ccc', 'roll-ok': '#7f7', 'roll-miss': '#777', proc: '#ffd23f', pick: '#6fd' };

export function createSystemsHud() {
  const root = el('div', `position:fixed;right:8px;top:8px;width:340px;padding:8px 10px;background:#000a;border:1px solid #555;border-radius:6px;${FONT}color:#ddd;pointer-events:none;display:none;white-space:pre-wrap`);
  let visible = false;
  const toggle = (on = !visible) => {
    visible = on;
    root.style.display = on ? 'block' : 'none';
  };
  addEventListener('keydown', (e) => {
    if (e.code !== 'Tab') return;
    e.preventDefault();
    if (!e.repeat) toggle();
  });
  return {
    toggle,
    get visible(): boolean {
      return visible;
    },
    render(v: SystemsView): void {
      if (!visible) return;
      root.replaceChildren();
      const line = (text: string, color = '#ddd', indent = 0) => {
        const d = el('div', `color:${color};padding-left:${indent * 12}px`, root);
        d.textContent = text;
      };
      line('SYSTEMS (Tab)', '#6fd');
      line(`action  ${v.action || '-'}`);
      line(`tags    ${v.tags.join(' ') || '-'}`);
      line('');
      line('ADAPTATIONS', '#6fd');
      if (!v.owned.length) line('none yet: kill germs, eat DNA', '#777');
      for (const o of v.owned) line(`${o.name}  ${'●'.repeat(o.rank)}${'○'.repeat(o.maxRank - o.rank)}  ${o.kind}`);
      line('');
      line('EVENTS', '#6fd');
      for (const l of [...v.feed].reverse()) line(l.count > 1 ? `${l.text} ×${l.count}` : l.text, FEED_COLOR[l.kind], l.depth);
    },
  };
}

/** Red screen-edge vignette for low HP. `set(alpha, color)` every frame. */
export function createVignette() {
  const root = el('div', 'position:fixed;inset:0;pointer-events:none;opacity:0;z-index:4');
  root.dataset.role = 'lowhp-vignette';
  let shown = '';
  return {
    set(alpha: number, color: string): void {
      root.style.opacity = alpha.toFixed(3);
      if (color !== shown) {
        shown = color;
        root.style.background = `radial-gradient(ellipse at center, transparent 30%, ${color} 115%)`;
      }
    },
  };
}

/** One arrow per off-screen germ, pooled. `begin()`, then `mark()` for each, then `end()`. */
export function createEdgeArrows() {
  const pool: HTMLElement[] = [];
  let used = 0;
  const make = (): HTMLElement => {
    const a = el('div', 'position:fixed;left:0;top:0;pointer-events:none;z-index:4;display:none;will-change:transform');
    a.dataset.role = 'edge-arrow';
    pool.push(a);
    return a;
  };
  return {
    begin(): void {
      used = 0;
    },
    mark(x: number, y: number, angle: number, size: number, color: string, opacity: number, scale = 1): void {
      const a = pool[used] ?? make();
      used++;
      a.style.display = 'block';
      a.style.opacity = String(opacity);
      a.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${angle.toFixed(3)}rad) scale(${scale.toFixed(2)})`;
      // a triangle pointing +x (the angle 0 direction), centred on its anchor
      a.style.width = '0';
      a.style.height = '0';
      a.style.marginLeft = `${-size / 2}px`;
      a.style.marginTop = `${-size / 2}px`;
      a.style.borderTop = `${size / 2}px solid transparent`;
      a.style.borderBottom = `${size / 2}px solid transparent`;
      a.style.borderLeft = `${size}px solid ${color}`;
      a.style.filter = 'drop-shadow(0 0 3px #000)';
    },
    end(): void {
      for (let i = used; i < pool.length; i++) pool[i]!.style.display = 'none';
    },
  };
}
