// The title card: logo, tagline, Start / Settings, and the controls for the device in use, over a slow drift of cells.
// `start` fires once, on a click anywhere, any key, or (via `pollPad`) gamepad A. Settings opens with O, pad Y or its button.
import type { PromptsTuning } from '../core/content/schema';
import { padSampler } from '../game/input/padSampler';
import { glyphRow } from './glyphs';
import type { InputDevice } from './inputDevice';
import { installOnboardingCss } from './onboardingCss';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.appendChild(e);
  return e;
};

/** a fixed spread of drifting cells (sizes, lanes and speeds), so the card looks the same on every load */
const CELLS: [number, number, number, number, number][] = [
  // size px, left %, duration s, delay s (negative = already underway), sideways px
  [90, 6, 34, -6, 50],
  [46, 18, 26, -18, -30],
  [140, 30, 44, -30, 70],
  [60, 44, 30, -9, -40],
  [110, 57, 38, -22, 60],
  [38, 68, 24, -3, -25],
  [84, 79, 32, -14, 45],
  [52, 90, 28, -26, -35],
  [120, 12, 46, -38, -55],
  [34, 52, 22, -12, 30],
];

export interface TitleHooks {
  /** open the Settings panel */
  openSettings(): void;
  /** a panel is up over the card: it must not start the game */
  blocked(): boolean;
}

export function createStartOverlay(touch: boolean, device: InputDevice, controls: () => PromptsTuning['controls'], turntable: { canvas: HTMLCanvasElement } | undefined, hooks: TitleHooks) {
  installOnboardingCss();
  const readPads = padSampler.reader();
  const root = el('div', 'hud-title-card', document.body);
  const bg = el('div', 'hud-title-bg', root);
  for (const [size, left, dur, delay, dx] of CELLS) {
    const c = el('i', '', bg);
    c.style.cssText = `width:${size}px;height:${size}px;left:${left}%;bottom:-${size}px;--d:${dur}s;--delay:${delay}s;--dx:${dx}px`;
  }
  const main = el('div', 'hud-title-main', root);
  const left = el('div', 'hud-title-left', main);
  const logo = el('div', 'hud-logo', left);
  logo.setAttribute('aria-label', 'Adapt or Die');
  // the words stay in the page as one title for screen readers and tests; the lines are just the treatment
  el('div', 'hud-logo-adapt', logo).textContent = 'ADAPT';
  el('div', 'hud-logo-or', logo).textContent = 'OR';
  el('div', 'hud-logo-die', logo).textContent = 'DIE';
  el('div', 'hud-tagline', left).textContent = 'You are a white blood cell. Eat germs. Adapt.';
  const right = el('div', 'hud-title-right', main);
  if (turntable) right.appendChild(turntable.canvas);
  const panel = el('div', 'hud-controls', right);

  const buttons = el('div', 'hud-title-btns', left);
  const goBtn = el('div', 'hud-title-btn go', buttons);
  goBtn.dataset.row = 'title-start';
  const setBtn = el('div', 'hud-title-btn', buttons);
  setBtn.dataset.row = 'title-settings';
  setBtn.addEventListener('pointerdown', (e) => e.stopPropagation()); // the card starts on any press; this one opens Settings instead
  setBtn.addEventListener('click', () => hooks.openSettings());
  const sound = el('div', 'hud-title-sound', buttons);
  if (touch) el('div', 'hud-title-note', buttons).textContent = 'Needs keyboard + mouse or a gamepad';

  /** keyboard or pad glyphs, whichever was used last */
  const draw = (): void => {
    const d = device.value;
    panel.replaceChildren();
    for (const c of controls()) {
      const names = d === 'pad' ? c.pad : c.kb;
      if (!names.length) continue;
      el('div', 'k', panel).appendChild(glyphRow(d, names));
      el('div', 'w', panel).textContent = c.text;
    }
    const label = (btn: HTMLElement, text: string, keys: string[]): void => {
      btn.replaceChildren(document.createTextNode(text), glyphRow(d, keys));
    };
    label(goBtn, 'Start', d === 'pad' ? ['A'] : ['ENTER']);
    label(setBtn, 'Settings', d === 'pad' ? ['Y'] : ['O']);
  };
  draw();
  device.onChange(draw);

  let onStart: (() => void) | null = null;
  const go = (): void => {
    if (!onStart || hooks.blocked()) return;
    const f = onStart;
    onStart = null;
    root.remove();
    f();
  };
  root.addEventListener('pointerdown', go);
  addEventListener('keydown', (e) => e.code !== 'KeyM' && e.code !== 'KeyO' && go()); // M only toggles sound, O opens Settings

  return {
    setMuted(muted: boolean): void {
      sound.textContent = muted ? 'M: sound OFF (muted)' : 'M: sound ON';
      sound.style.color = muted ? '#f96' : '#9c9';
    },
    get open(): boolean {
      return onStart !== null;
    },
    show(start: () => void): void {
      onStart = start;
    },
    /** Call every frame while open: gamepad A starts the run. */
    pollPad(): void {
      const pads = readPads(); // read every frame, shown or not, so a tap before the card opens is not kept
      if (!onStart) return;
      for (const p of pads) if (p.buttons[0]) return go();
    },
    skip: go,
  };
}
