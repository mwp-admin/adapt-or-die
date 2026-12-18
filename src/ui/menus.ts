// The pause menu (Resume / Restart run / Back to town / Settings) and the Settings panel the title card opens too.
// One keyboard handler (capture phase) and one pad poll drive whichever panel is on top; the mouse and touch use the rows directly.
import type { SettingsStore } from '../meta/settings';
import { PadNav, keyNav, percent, padReader, stepIndex, stepValue, type Nav } from './menuModel';

type Row =
  | { kind: 'button'; label: string; run: () => void; /** a first press only arms it: "Restart run" -> this text, a second press runs it */ confirm?: string; /** shown in place of the label after it ran, until the cursor moves */ done?: string; hidden?: () => boolean; primary?: boolean }
  | { kind: 'slider'; label: string; get: () => number; set: (v: number) => void }
  | { kind: 'toggle'; label: string; get: () => boolean; set: (v: boolean) => void };

const CSS = `
.hud-menu{position:fixed;inset:0;display:none;align-items:center;justify-content:safe center;flex-direction:column;gap:14px;font:14px var(--hud-body);color:var(--text);text-align:center;animation:hud-fade .18s ease-out both;overflow-y:auto;padding:16px 0;box-sizing:border-box}
.hud-menu-card{width:min(420px,calc(100vw - 24px));display:flex;flex-direction:column;gap:8px;padding:18px 20px;background:var(--panel);border:1px solid var(--edge);border-radius:14px;box-shadow:0 12px 40px #000a;box-sizing:border-box}
.hud-menu-title{font:44px/1 var(--hud-display);letter-spacing:.16em;color:#fff;text-shadow:0 3px 0 #6a0f24,0 0 22px #ff2a4a66;margin-bottom:6px}
.hud-menu-row{display:flex;align-items:center;gap:12px;min-height:44px;padding:6px 14px;border:2px solid transparent;border-radius:10px;background:#ffffff0a;cursor:pointer;text-align:left;font:700 16px var(--hud-body);letter-spacing:.04em;user-select:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation;transition:background .1s,border-color .1s,transform .1s}
.hud-menu-row.on{border-color:var(--accent);background:#7ff0d41c;box-shadow:0 0 14px #7ff0d433;transform:translateX(3px)}
.hud-menu-row.btn{justify-content:center;text-align:center}
.hud-menu-row.primary{color:var(--accent)}
.hud-menu-row.armed{border-color:var(--danger);color:var(--danger);background:#ff3b5c1c}
.hud-menu-label{flex:0 0 auto;min-width:112px}
.hud-menu-val{flex:0 0 auto;min-width:48px;text-align:right;color:var(--accent);font-variant-numeric:tabular-nums}
.hud-menu-row input[type=range]{flex:1 1 auto;min-width:0;height:28px;accent-color:var(--accent);cursor:pointer;margin:0}
.hud-menu-hint{color:var(--dim);font-size:12px;line-height:1.7;white-space:pre-line;margin-top:2px}
@media (max-height:680px){
.hud-menu{gap:8px}
.hud-menu-title{font-size:32px;margin-bottom:0}
.hud-menu-card{gap:5px;padding:10px 14px}
.hud-menu-row{min-height:36px;padding:3px 12px;font-size:15px}
.hud-menu-hint{line-height:1.4}
}
@media (max-width:720px){
.hud-menu-title{font-size:34px}
.hud-menu-card{padding:14px 12px}
.hud-menu-row{min-height:48px;padding:6px 10px;font-size:15px;gap:8px}
.hud-menu-label{min-width:0;flex:0 0 76px;font-size:14px}
.hud-menu-val{min-width:40px}
.hud-menu-keys{display:none}
}
`;

function el(tag: string, cls: string, parent?: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.appendChild(e);
  return e;
}

/** One card of rows with a cursor. */
class Panel {
  readonly root: HTMLElement;
  readonly rows: Row[];
  readonly foot: HTMLElement;
  private readonly nodes: HTMLElement[] = [];
  private readonly refreshers: (() => void)[] = [];
  private index = 0;
  private armed = -1;
  /** the button that just ran and shows its `done` text */
  private flashed = -1;
  shown = false;

  constructor(title: string, rows: Row[], z: number, backdrop: string, private readonly sound: (kind: 'move' | 'ok') => void) {
    this.rows = rows;
    this.root = el('div', 'hud-menu');
    this.root.style.cssText = `z-index:${z};background:${backdrop}`;
    el('div', 'hud-menu-title', this.root).textContent = title;
    const card = el('div', 'hud-menu-card', this.root);
    rows.forEach((row, i) => this.build(card, row, i));
    this.foot = el('div', 'hud-menu-hint', this.root);
    document.body.appendChild(this.root);
  }

  private build(card: HTMLElement, row: Row, i: number): void {
    const node = el('div', `hud-menu-row${row.kind === 'button' ? ' btn' : ''}${row.kind === 'button' && row.primary ? ' primary' : ''}`, card);
    node.dataset.row = row.label;
    node.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && this.focus(i, false));
    this.nodes.push(node);
    if (row.kind === 'button') {
      node.textContent = row.label;
      node.addEventListener('click', () => (this.focus(i, false), this.activate()));
      this.refreshers.push(() => {
        node.textContent = this.armed === i && row.confirm ? row.confirm : this.flashed === i && row.done ? row.done : row.label;
        node.classList.toggle('armed', this.armed === i);
      });
      return;
    }
    el('span', 'hud-menu-label', node).textContent = row.label;
    if (row.kind === 'toggle') {
      const val = el('span', 'hud-menu-val', node);
      val.style.marginLeft = 'auto';
      node.addEventListener('click', () => (this.focus(i, false), this.activate()));
      this.refreshers.push(() => ((val.textContent = row.get() ? 'ON' : 'OFF'), (val.style.color = row.get() ? 'var(--accent)' : 'var(--dim)')));
      return;
    }
    const input = el('input', '', node) as HTMLInputElement;
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '5';
    input.tabIndex = -1;
    input.setAttribute('aria-label', row.label);
    const val = el('span', 'hud-menu-val', node);
    input.addEventListener('pointerdown', () => this.focus(i, false));
    input.addEventListener('input', () => (row.set(Number(input.value) / 100), this.sound('move')));
    this.refreshers.push(() => ((input.value = String(Math.round(row.get() * 100))), (val.textContent = percent(row.get()))));
  }

  private hidden = (i: number): boolean => {
    const r = this.rows[i]!;
    return r.kind === 'button' && !!r.hidden?.();
  };

  show(): void {
    this.shown = true;
    this.armed = -1;
    this.flashed = -1;
    this.index = this.rows.findIndex((_, i) => !this.hidden(i));
    this.root.style.display = 'flex';
    this.refresh();
  }

  hide(): void {
    this.shown = false;
    this.root.style.display = 'none';
  }

  /** Re-reads every value (a slider moved from elsewhere, a row appeared). */
  refresh(): void {
    this.nodes.forEach((n, i) => (n.style.display = this.hidden(i) ? 'none' : ''));
    this.refreshers.forEach((f) => f());
    this.nodes.forEach((n, i) => n.classList.toggle('on', i === this.index));
  }

  private focus(i: number, tick = true): void {
    if (i === this.index) return;
    this.index = i;
    this.armed = -1;
    this.flashed = -1;
    this.refresh();
    if (tick) this.sound('move');
  }

  activate(): void {
    const row = this.rows[this.index]!;
    if (row.kind === 'slider') return;
    this.sound('ok');
    if (row.kind === 'toggle') return row.set(!row.get());
    if (row.confirm && this.armed !== this.index) {
      this.armed = this.index;
      return this.refresh();
    }
    this.armed = -1;
    row.run();
    if (row.done) (this.flashed = this.index, this.refresh());
  }

  handle(nav: Nav): void {
    const row = this.rows[this.index]!;
    if (nav === 'up' || nav === 'down') return this.focus(stepIndex(this.index, this.rows.length, nav === 'up' ? -1 : 1, this.hidden));
    if (nav === 'left' || nav === 'right') {
      const dir = nav === 'left' ? -1 : 1;
      if (row.kind === 'slider') {
        const v = stepValue(row.get(), dir);
        if (v !== row.get()) (row.set(v), this.sound('move'));
      } else if (row.kind === 'toggle') (row.set(dir > 0), this.sound('move'));
    }
    if (nav === 'confirm') this.activate();
  }
}

export interface MenuHooks {
  settings: SettingsStore;
  /** the menu sounds (a soft tick on a move, a click on a press) */
  sound: (kind: 'move' | 'ok') => void;
  /** a run is on and the town exists to go back to */
  hub: () => boolean;
  /** the town is up: its pause has no run to restart or leave */
  inTown?: () => boolean;
  /** pause may open now (not on the title card, on the body map, on a pick or a death card) */
  canPause: () => boolean;
  /** the pause opened or closed: the game freezes / resumes */
  onPause: (open: boolean) => void;
  restart: () => void;
  town: () => void;
  /** the title card is up: Y / O open Settings there */
  onTitle: () => boolean;
  /** "Show tips again": the first-run control prompts come back */
  resetTips: () => void;
}

export function createMenus(h: MenuHooks) {
  if (!document.getElementById('hud-menu-css')) {
    const style = document.createElement('style');
    style.id = 'hud-menu-css';
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const s = h.settings;
  const pct = (k: 'master' | 'sfx' | 'music' | 'shake', label: string): Row => ({ kind: 'slider', label, get: () => s.value[k], set: (v) => s.set(k, v) });
  const flag = (k: 'hitstop' | 'numbers', label: string): Row => ({ kind: 'toggle', label, get: () => s.value[k], set: (v) => s.set(k, v) });
  const stack: Panel[] = [];
  const top = (): Panel | undefined => stack[stack.length - 1];

  const settings = new Panel('SETTINGS', [pct('master', 'Master'), pct('sfx', 'Effects'), pct('music', 'Music'), pct('shake', 'Screen shake'), flag('hitstop', 'Hitstop'), flag('numbers', 'Damage numbers'), { kind: 'button', label: 'Show tips again', done: 'Tips will show again', run: () => h.resetTips() }, { kind: 'button', label: 'Back', run: () => back() }], 60, '#0a0308f2', h.sound);
  settings.foot.innerHTML = '<span class="hud-menu-keys">W / S choose · A / D change · Enter select · Esc back</span>';
  let pauseOpen = false;
  const setPause = (v: boolean): void => {
    if (v === pauseOpen) return;
    pauseOpen = v;
    if (v) {
      stack.length = 0;
      stack.push(pausePanel);
      pausePanel.show();
      showMuted();
      pads.prime(readPads());
    } else {
      for (const p of stack.splice(0)) p.hide();
      showMuted();
    }
    h.onPause(v);
  };
  const openSettings = (): void => {
    if (top() === settings) return;
    top()?.hide();
    stack.push(settings);
    settings.show();
    pads.prime(readPads());
  };
  /** closes the top panel; the pause card returns, or the game resumes if nothing is under it */
  const back = (): void => {
    const p = stack.pop();
    p?.hide();
    if (pauseOpen) {
      if (top()) top()!.show();
      else (pauseOpen = false, showMuted(), h.onPause(false));
    }
  };

  const pausePanel = new Panel(
    'PAUSED',
    [
      { kind: 'button', label: 'Resume', run: () => setPause(false), primary: true },
      { kind: 'button', label: 'Restart run', confirm: 'Restart run? Press again', run: () => (setPause(false), h.restart()), hidden: () => h.inTown?.() === true },
      { kind: 'button', label: 'Back to town', confirm: 'Leave the run? Press again', run: () => (setPause(false), h.town()), hidden: () => !h.hub() || h.inTown?.() === true },
      { kind: 'button', label: 'Settings', run: openSettings },
    ],
    40,
    '#000b',
    h.sound,
  );
  const soundLine = el('div', 'hud-menu-hint', pausePanel.root);
  soundLine.style.cssText = 'font-weight:700;font-size:14px';
  el('div', 'hud-menu-hint hud-menu-keys', pausePanel.root).textContent = 'W / S choose · Enter select · Esc / P resume · gamepad: D-pad, A, B, Start';
  // the line is written when the card opens (and while it is open), so a closed card holds no text for the title card's own line to be confused with
  let muted = false;
  const showMuted = (): void => {
    soundLine.textContent = pauseOpen ? (muted ? 'M: sound OFF (muted)' : 'M: sound ON') : '';
    soundLine.style.color = muted ? '#f96' : '#9c9';
  };
  const setMuted = (m: boolean): void => ((muted = m), showMuted());
  s.onChange(() => settings.shown && settings.refresh());

  // One handler for every key: while a panel is up it owns the keyboard (the game never sees it). M still mutes.
  addEventListener(
    'keydown',
    (e) => {
      const p = top();
      if (!p || e.ctrlKey || e.metaKey || e.altKey || e.code === 'KeyM') return;
      e.stopPropagation();
      e.preventDefault();
      if (e.repeat && keyNav(e.code) === 'confirm') return;
      const nav = keyNav(e.code);
      if (nav === 'back') return back();
      if (nav) p.handle(nav);
    },
    true,
  );
  // Title card: O opens Settings. (Registered in the capture phase too, so the card's "any key starts" never sees it.)
  addEventListener(
    'keydown',
    (e) => {
      if (top() || e.code !== 'KeyO' || e.ctrlKey || e.metaKey || e.altKey || !h.onTitle()) return;
      e.stopPropagation();
      e.preventDefault();
      openSettings();
    },
    true,
  );

  const pads = new PadNav();
  const readPads = padReader();
  /** Call every frame. Start pauses / resumes, Y opens Settings on the title, D-pad / stick / A / B drive the open panel. */
  function pollPad(now: number): void {
    const events = pads.poll(now, readPads());
    for (const ev of events) {
      const p = top();
      if (ev === 'start') {
        if (pauseOpen) setPause(false);
        else if (!p && h.canPause()) setPause(true);
      } else if (ev === 'y') {
        if (!p && h.onTitle()) openSettings();
      } else if (p) {
        if (ev === 'back') back();
        else p.handle(ev);
      }
    }
  }

  return {
    /** the pause card: same surface the old overlay had */
    pause: {
      get open(): boolean {
        return pauseOpen;
      },
      set: setPause,
      toggle: (): void => setPause(!pauseOpen),
      setMuted,
    },
    settings: { open: openSettings },
    /** any panel is up (the title card waits while it is) */
    get open(): boolean {
      return top() !== undefined;
    },
    pollPad,
    /** the pause card needs a refresh of which rows show (hub on/off) */
    refresh: (): void => pausePanel.refresh(),
  };
}

export type Menus = ReturnType<typeof createMenus>;
