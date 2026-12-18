// DOM bits for M3: DNA meter, "pick 1 of 3" overlay, Systems HUD (Tab). Thin on purpose:
// the logic is in DnaSystem / SystemsFeed, which have tests.
import type { AdaptationDef } from '../core';
import type { DeathCardModel } from '../game/deathCard';
import type { FeedLine } from './systemsFeed';
import { cardStyle } from './theme';

const FONT = 'font:12px/1.4 ui-monospace,monospace;';

function el(tag: string, css: string, parent: HTMLElement = document.body): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  parent.appendChild(e);
  return e;
}

export function createMeter() {
  const root = el('div', 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);width:380px;color:var(--text);pointer-events:none;font:600 13px var(--hud-body);letter-spacing:.04em');
  const top = el('div', 'display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px;text-shadow:0 1px 3px #000', root);
  const label = el('div', 'font-weight:800;color:var(--dna);letter-spacing:.1em;transform-origin:left center', top);
  const info = el('div', 'color:var(--dim);font-weight:600', top);
  const track = el('div', 'position:relative;height:14px;background:#12070e;border:1px solid var(--edge);border-radius:8px;overflow:hidden;box-shadow:inset 0 2px 4px #000a', root);
  const bar = el('div', 'height:100%;width:0;background:linear-gradient(90deg,var(--dna2),var(--dna));border-radius:8px;transition:width .25s ease-out;box-shadow:0 0 10px var(--dna)', track);
  el('div', 'position:absolute;left:0;right:0;top:0;height:45%;background:linear-gradient(#ffffff40,#ffffff00);border-radius:8px 8px 0 0', track);
  const ticks = el('div', 'position:absolute;inset:0', track);
  let tickCount = -1;
  return {
    /** hidden while the title card is up */
    show(v: boolean): void {
      root.style.display = v ? '' : 'none';
    },
    /** the bar swells and glows for a moment: DNA just landed */
    flash(l: { color: string; meterTime: number; meterScale: number }): void {
      track.animate(
        [
          { transform: `scale(${l.meterScale})`, boxShadow: `0 0 16px 4px ${l.color}`, filter: 'brightness(1.6)' },
          { transform: 'scale(1)', boxShadow: '0 0 0 0 transparent', filter: 'brightness(1)' },
        ],
        { duration: l.meterTime * 1000, easing: 'ease-out' },
      );
      // the counter pops too and flares to the pickup colour, so a gain reads even when the eye is on the cell
      label.animate(
        [
          { transform: 'scale(1.45)', color: l.color, textShadow: `0 0 10px ${l.color}, 0 1px 3px #000` },
          { transform: 'scale(1)', color: 'var(--dna)', textShadow: '0 1px 3px #000' },
        ],
        { duration: l.meterTime * 1000 * 1.4, easing: 'cubic-bezier(.2,1.4,.4,1)' },
      );
    },
    set(dna: number, threshold: number, picks: number, level: number): void {
      bar.style.width = `${Math.min(100, (dna / threshold) * 100)}%`;
      label.textContent = `DNA ${dna}/${threshold}`;
      info.textContent = `adaptations ${level - picks}${picks ? `  ·  ${picks} waiting` : ''}`;
      info.style.color = picks ? 'var(--gold)' : 'var(--dim)';
      // one divider between each DNA the next adaptation costs
      if (threshold !== tickCount) {
        tickCount = threshold;
        ticks.replaceChildren();
        for (let i = 1; i < threshold && i < 24; i++) el('div', `position:absolute;top:0;bottom:0;left:${(i / threshold) * 100}%;width:1px;background:#0009`, ticks);
      }
      const full = dna >= threshold || picks > 0;
      track.classList.toggle('hud-full', full);
    },
  };
}

/** A small corner label for the weapon in hand and the temporary 1/2/3 pick (until the Armory owns it). */
export function createWeaponLabel() {
  const root = el('div', 'position:fixed;left:14px;bottom:14px;pointer-events:none;font:700 13px var(--hud-body);color:var(--text);text-shadow:0 1px 3px #000,0 0 3px #000;letter-spacing:.04em');
  return {
    show(v: boolean): void {
      root.style.display = v ? '' : 'none';
    },
    set(names: readonly string[], current: number): void {
      root.textContent = names.map((n, i) => (i === current ? `[${i + 1}] ${n.toUpperCase()}` : `${i + 1} ${n}`)).join('   ');
    },
  };
}

export function createHpBar() {
  const root = el('div', 'position:fixed;left:50%;top:14px;transform:translateX(-50%);width:360px;display:flex;align-items:center;gap:8px;pointer-events:none;font:700 13px var(--hud-body);color:var(--text)');
  const heart = el('div', 'font-size:22px;line-height:1;color:var(--hp);text-shadow:0 0 8px var(--hp2),0 1px 2px #000', root);
  heart.textContent = '♥';
  const track = el('div', 'position:relative;flex:1;height:20px;background:#12070e;border:1px solid var(--edge);border-radius:10px;overflow:hidden;box-shadow:inset 0 2px 4px #000a,0 2px 8px #0008', root);
  const trail = el('div', 'position:absolute;left:0;top:0;height:100%;width:100%;background:linear-gradient(90deg,var(--trail) calc(100% - 7px),var(--danger));opacity:.9;transition:width .4s ease-out .3s', track);
  const bar = el('div', 'position:absolute;left:0;top:0;height:100%;width:100%;background:linear-gradient(90deg,var(--hp2),var(--hp));border-radius:10px;transition:width .08s;box-shadow:0 0 8px var(--hp)', track);
  el('div', 'position:absolute;left:0;right:0;top:0;height:45%;background:linear-gradient(#ffffff45,#ffffff00)', track);
  const label = el('div', 'position:absolute;inset:0;line-height:20px;text-align:center;font-weight:800;letter-spacing:.06em;text-shadow:0 1px 3px #000,0 0 3px #000', track);
  let last = -1;
  return {
    /** hidden while the title card is up */
    show(v: boolean): void {
      root.style.display = v ? '' : 'none';
    },
    set(hp: number, max: number): void {
      const pct = Math.max(0, Math.min(100, (hp / max) * 100));
      bar.style.width = `${pct}%`;
      trail.style.width = `${pct}%`;
      label.textContent = `${Math.ceil(Math.max(0, hp))} / ${max}`;
      if (last >= 0 && hp < last) {
        // a hit: the bar shakes and the pale trail takes its time catching up
        root.classList.remove('hud-hit');
        void root.offsetWidth;
        root.classList.add('hud-hit');
      }
      heart.classList.toggle('hud-pulse', pct <= 30 && pct > 0);
      last = hp;
    },
  };
}

export interface BannerOptions {
  /** a smaller line under the text (DOORS OPEN) */
  sub?: string;
  /** a soft wash of the banner's colour over the screen */
  flash?: boolean;
}

/** Big centre text that slams in, holds, and lifts away: CHAMBER N on waveStart, CLEARED on cleared. */
export function createBanner(holdMs = 1000) {
  const root = el('div', 'position:fixed;left:0;right:0;top:28%;text-align:center;font:64px var(--hud-display);letter-spacing:.14em;color:#fff;text-shadow:0 3px 0 #0006,0 0 14px #000,0 0 30px #e24;pointer-events:none;opacity:0');
  const text = el('div', '', root);
  const line = el('div', 'height:3px;width:min(46vw,420px);margin:6px auto 0;border-radius:2px;opacity:0', root);
  const sub = el('div', 'font:700 15px var(--hud-body);letter-spacing:.4em;margin-top:12px;text-shadow:0 2px 0 #0008,0 0 10px #000;opacity:0', root);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let up = false;
  /** restarts a CSS animation that is already on the element */
  const replay = (e: HTMLElement, cls: string): void => {
    e.classList.remove(cls);
    void e.offsetWidth;
    e.classList.add(cls);
  };
  const hide = (): void => {
    clearTimeout(timer);
    if (!up) return;
    up = false;
    root.classList.remove('hud-banner-in');
    root.classList.add('hud-banner-out');
  };
  return {
    /** the banner is on screen (other overlays wait for it) */
    get visible(): boolean {
      return up;
    },
    show(msg: string, color = '#fff', o: BannerOptions = {}): void {
      clearTimeout(timer);
      text.textContent = msg;
      root.style.color = color;
      line.style.background = `linear-gradient(90deg,transparent,${color},transparent)`;
      line.style.boxShadow = `0 0 12px ${color}`;
      sub.textContent = o.sub ?? '';
      sub.style.display = o.sub ? 'block' : 'none';
      root.classList.remove('hud-banner-out');
      replay(root, 'hud-banner-in');
      replay(line, 'hud-banner-line');
      if (o.sub) replay(sub, 'hud-banner-sub');
      if (o.flash) {
        const wash = el('div', `background:radial-gradient(ellipse at 50% 32%,${color}55 0%,${color}18 45%,transparent 75%)`);
        wash.className = 'hud-wash';
        setTimeout(() => wash.remove(), 1000);
      }
      up = true;
      timer = setTimeout(hide, holdMs);
    },
    hide,
  };
}

/** The death card: headline, run stats and the adaptations next to a turntable of the final cell. Text and layout come from the model (data/tuning/deathcard.json). */
export function createDeathScreen(turntable?: { canvas: HTMLCanvasElement }) {
  const root = el('div', `position:fixed;inset:0;z-index:30;background:#200c;display:none;align-items:center;justify-content:center;flex-direction:column;gap:16px;cursor:pointer;${FONT}color:#eee;text-align:center`);
  root.className = 'hud-end';
  const title = el('div', 'font:bold 56px ui-monospace,monospace;letter-spacing:8px;text-shadow:0 0 14px #000', root);
  const subtitle = el('div', 'font-size:16px;color:#bbb;margin-top:-8px', root);
  const body = el('div', 'display:flex;align-items:center;justify-content:center;gap:36px;flex-wrap:wrap', root);
  const side = el('div', 'display:flex;flex-direction:column;gap:14px;text-align:left;min-width:220px', body);
  const stats = el('div', 'white-space:pre;line-height:1.8;font-size:16px', side);
  stats.className = 'hud-end-line';
  const heading = el('div', 'font-weight:bold;font-size:14px;color:#6fd;letter-spacing:2px;text-transform:uppercase', side);
  const list = el('div', 'display:flex;flex-direction:column;gap:3px;font-size:15px', side);
  const button = el('div', 'margin-top:6px;padding:10px 22px;border:2px solid #6fd;border-radius:8px;color:#6fd;font-weight:bold', root);
  button.className = 'hud-end-btn';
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
      title.className = m.won ? 'hud-win-title' : 'hud-end-title';
      subtitle.textContent = m.subtitle;
      subtitle.className = 'hud-end-sub';
      // each piece comes in on its own beat (theme.ts hud-end-*); the card restarting from display:none replays them
      stats.textContent = m.stats.join('\n');
      heading.textContent = m.heading;
      heading.className = 'hud-end-line';
      heading.style.setProperty('--i', '1');
      list.replaceChildren();
      if (!m.rows.length) {
        const none = el('div', 'color:#999;--i:0', list);
        none.className = 'hud-end-row';
        none.textContent = m.empty;
      }
      m.rows.forEach((r, i) => {
        const row = el('div', `--i:${i};color:${r.color};${r.risky ? 'font-weight:bold;text-shadow:0 0 8px #f024' : ''}`, list);
        row.className = 'hud-end-row';
        row.textContent = r.text;
      });
      button.textContent = restartText;
      button.style.setProperty('--ready', `${Math.max(0.5, inputDelay)}s`);
      root.style.background = m.won ? 'radial-gradient(ellipse at 50% 38%,#0c3a2acc 0%,#04140ed9 100%)' : '#200c';
      root.querySelectorAll('.hud-win-ring').forEach((r) => r.remove());
      if (m.won) {
        for (const d of [0.15, 0.4]) {
          const ring = el('div', `--c:${m.titleColor};animation-delay:${d}s`, root);
          ring.className = 'hud-win-ring';
        }
      }
      onRestart = restart;
      readyAt = performance.now() + inputDelay * 1000;
      padWas = true; // a button held down when the card opens doesn't count
      if (turntable) {
        turntable.canvas.classList.add('hud-end-cell');
        body.prepend(turntable.canvas);
      }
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

/** the title card's controls: keys, then what they do (the pause card keeps the plain START_CONTROLS text) */
const START_KEYS: [string[], string][] = [
  [['W', 'A', 'S', 'D'], 'move'],
  [['Space'], 'dash'],
  [['Mouse'], 'aim'],
  [['LMB'], 'attack (hold to keep swinging)'],
  [['Tab'], 'systems'],
  [['Esc'], 'pause'],
  [['R'], 'restart'],
];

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
export function createStartOverlay(touch: boolean, turntable?: { canvas: HTMLCanvasElement }) {
  const root = el('div', `position:fixed;inset:0;z-index:50;background:radial-gradient(ellipse at 50% 45%,#3a0f1f99 0%,#14040bee 70%,#070208f5 100%);display:flex;align-items:center;justify-content:center;flex-direction:column;gap:20px;cursor:pointer;font:14px var(--hud-body);color:var(--text);text-align:center`);
  const title = el('div', 'font:104px/1 var(--hud-display);letter-spacing:.1em;color:#fff;filter:drop-shadow(0 4px 0 #6a0f24) drop-shadow(0 0 26px #ff2a4a99);margin-top:-30px', root);
  title.className = 'hud-float';
  title.textContent = 'ADAPT OR DIE';
  el('div', 'font:600 20px var(--hud-body);letter-spacing:.05em;color:var(--accent);text-shadow:0 0 14px #0008', root).textContent = 'You are a white blood cell. Eat germs. Adapt.';
  // the turning player cell sits left of the controls panel, never behind it
  const mid = el('div', 'display:flex;align-items:center;gap:24px;margin-top:10px', root);
  if (turntable) mid.append(turntable.canvas);
  const grid = el('div', 'display:grid;grid-template-columns:auto auto;gap:8px 16px;align-items:center;text-align:left;padding:16px 24px;background:#1a0a12f2;border:1px solid var(--edge);border-radius:12px', mid);
  for (const [keys, what] of START_KEYS) {
    const k = el('div', 'display:flex;gap:4px;justify-content:flex-end', grid);
    for (const key of keys) el('span', '', k).className = 'hud-key';
    [...k.children].forEach((c, i) => (c.textContent = keys[i]!));
    el('div', 'color:var(--dim)', grid).textContent = what;
  }
  const setMuted = soundLine(root);
  if (touch) el('div', 'font-size:14px;color:#f96', root).textContent = 'Needs keyboard + mouse or a gamepad';
  const go0 = el('div', 'margin-top:6px;padding:12px 28px;border:2px solid var(--accent);border-radius:10px;color:var(--accent);font:800 15px var(--hud-body);letter-spacing:.08em;background:#7ff0d414;box-shadow:0 0 16px #7ff0d433', root);
  go0.className = 'hud-pulse';
  go0.textContent = 'Click, press any key or gamepad A to start';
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

export interface OfferHooks {
  /** the pointer moved onto a card (a sound hook) */
  hover?: (index: number) => void;
}

export function createOffer(hooks: OfferHooks = {}) {
  const root = el('div', 'position:fixed;inset:0;background:radial-gradient(ellipse at 50% 50%,#2a0c1acc 0%,#0a0308ee 100%);display:none;align-items:center;justify-content:center;flex-direction:column;gap:22px;font:13px var(--hud-body);color:var(--text)');
  root.className = 'hud-offer';
  const title = el('div', 'font:48px var(--hud-display);letter-spacing:.2em;color:var(--accent);text-shadow:0 0 22px #7ff0d466,0 3px 0 #0008', root);
  title.textContent = 'ADAPT';
  title.className = 'hud-offer-title';
  const row = el('div', 'display:flex;gap:22px;align-items:stretch', root);
  const hint = el('div', 'color:var(--dim);letter-spacing:.06em', root);
  hint.className = 'hud-offer-hint';
  hint.textContent = 'click a card, or press 1 / 2 / 3';
  let current: { choices: OfferChoice[]; pick: (i: number) => void } | null = null;

  /** The pick beat: a copy of the open screen stays for a moment over the resumed game. The picked card flashes and flies up, the others drop away, the backdrop fades. */
  function flashOut(picked: number): void {
    const ghost = root.cloneNode(true) as HTMLElement;
    ghost.classList.add('hud-ghost');
    // the copy is only to look at: its text moves into CSS (theme.ts), so it is never found as page text
    ghost.querySelectorAll<HTMLElement>('*').forEach((n) => {
      if (n.childElementCount || !n.textContent) return;
      n.dataset.text = n.textContent;
      n.textContent = '';
    });
    [...ghost.children[1]!.children].forEach((c, i) => {
      if (i !== picked) return void c.classList.add('hud-spurned');
      c.classList.add('hud-picked');
      const f = document.createElement('div');
      f.className = 'hud-flash';
      c.appendChild(f);
    });
    document.body.appendChild(ghost);
    setTimeout(() => ghost.remove(), 600);
  }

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
        const st = cardStyle(def);
        const c = st.color;
        const card = el(
          'div',
          `--i:${i};position:relative;width:236px;padding:16px 16px 14px;background:linear-gradient(170deg,#2c1424,#170a13);border:2px solid ${c};border-radius:14px;cursor:pointer;display:flex;flex-direction:column;gap:9px;box-shadow:0 8px 28px #000a,0 0 18px ${c}44,inset 0 0 30px ${c}14`,
          row,
        );
        card.className = 'hud-card';
        card.style.setProperty('--tilt', `${((i - (choices.length - 1) / 2) * 3).toFixed(1)}deg`);
        card.style.setProperty('--c', c);
        card.addEventListener('mouseenter', () => {
          card.style.boxShadow = `0 12px 34px #000c,0 0 30px ${c}88,inset 0 0 36px ${c}28`;
          hooks.hover?.(i);
        });
        card.addEventListener('mouseleave', () => (card.style.boxShadow = `0 8px 28px #000a,0 0 18px ${c}44,inset 0 0 30px ${c}14`));
        const head = el('div', 'display:flex;align-items:center;gap:10px', card);
        const badge = el('div', `width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:24px;color:${c};background:radial-gradient(circle at 35% 30%,${c}44,#0006);border:2px solid ${c};text-shadow:0 0 10px ${c}`, head);
        badge.textContent = st.icon;
        const meta = el('div', 'display:flex;flex-direction:column;gap:3px;flex:1', head);
        el('div', `font:800 11px var(--hud-body);letter-spacing:.14em;color:${c}`, meta).textContent = st.label === def.kind.toUpperCase() ? st.label : `${st.label} · ${def.kind.toUpperCase()}`;
        const keyChip = el('span', '', head);
        keyChip.className = 'hud-key';
        keyChip.textContent = String(i + 1);
        el('div', 'font:800 19px/1.15 var(--hud-body);letter-spacing:.01em;text-shadow:0 2px 4px #000a', card).textContent = def.name;
        el('div', 'color:#e6d3da;line-height:1.45;font-size:13.5px;flex:1', card).textContent = def.desc;
        // risky badge and fed-by sit above the pips, so the pips are the last row on every card
        card.addEventListener('click', () => current?.pick(i));
      });
      current = {
        choices,
        pick: (i) => {
          current = null;
          flashOut(i);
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
        root.style.background = `radial-gradient(ellipse at center, transparent 25%, ${color} 100%)`;
      }
    },
  };
}

/** A red flash at the screen edge when the player is hit: fades over `time` seconds from `peak` opacity. Separate from the low-HP vignette, which it never touches. */
export function createHurtFlash() {
  const root = el('div', 'position:fixed;inset:0;pointer-events:none;opacity:0;z-index:4');
  root.dataset.role = 'hurt-flash';
  let shown = '';
  return {
    pulse(color: string, peak: number, time: number): void {
      if (color !== shown) {
        shown = color;
        root.style.background = `radial-gradient(ellipse at center, transparent 25%, ${color} 100%)`;
      }
      root.getAnimations().forEach((a) => a.cancel());
      root.animate([{ opacity: peak }, { opacity: 0 }], { duration: time * 1000, easing: 'ease-out' });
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

/** A dark layer for scene changes: `cover` fades to dark and calls `done` when it is dark, `reveal` fades back out. */
export function createVeil() {
  const root = el('div', 'position:fixed;inset:0;z-index:40;pointer-events:none;opacity:0;background:radial-gradient(ellipse at 50% 50%,#1a0610 0%,#050106 100%)');
  root.className = 'hud-veil';
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    cover(done: () => void, ms = 260): void {
      clearTimeout(timer);
      root.style.setProperty('--ms', `${ms}ms`);
      root.style.pointerEvents = 'auto'; // clicks during the fade don't reach the scene
      root.style.opacity = '1';
      timer = setTimeout(done, ms);
    },
    reveal(ms = 420): void {
      clearTimeout(timer);
      root.style.setProperty('--ms', `${ms}ms`);
      root.style.pointerEvents = 'none';
      root.style.opacity = '0';
    },
  };
}
