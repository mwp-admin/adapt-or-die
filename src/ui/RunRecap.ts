// The run recap on the death and victory cards: headline, the run's numbers, what you became, then Back to town / Retry.
// Text and rows come from the model (data/tuning/deathcard.json via game/deathCard.ts). Keys: R retry, T town, arrows / A D move,
// Enter / Space pick. Pad: D-pad move, A pick, B town. The card ignores input for `inputDelay` so mashing during the death skips nothing.
import type { DeathCardModel } from '../game/deathCard';
import { glyphRow } from './glyphs';
import type { InputDevice } from './inputDevice';
import { PadNav, padReader } from './menuModel';
import { installOnboardingCss } from './onboardingCss';

const el = (tag: string, cls: string, parent?: HTMLElement): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.appendChild(e);
  return e;
};

export interface RecapOptions {
  retryLabel: string;
  townLabel: string;
  hintKb: string;
  hintPad: string;
  inputDelay: number;
  retry: () => void;
  /** only for a run that started from the town */
  town?: () => void;
}

export function createDeathScreen(device: InputDevice, turntable?: { canvas: HTMLCanvasElement }) {
  installOnboardingCss();
  const root = el('div', 'hud-recap hud-end', document.body);
  const title = el('div', 'hud-recap-title', root);
  const subtitle = el('div', 'hud-recap-sub hud-end-sub', root);
  const body = el('div', 'hud-recap-body', root);
  const side = el('div', 'hud-recap-side', body);
  const stats = el('div', 'hud-recap-stats', side);
  const heading = el('div', 'hud-recap-head hud-end-line', side);
  const list = el('div', 'hud-recap-list', side);
  const oreHeading = el('div', 'hud-recap-head hud-end-line', side);
  oreHeading.dataset.role = 'recap-ore-heading';
  const oreList = el('div', 'hud-recap-list', side);
  oreList.dataset.role = 'recap-ore';
  const btns = el('div', 'hud-recap-btns hud-end-line', root);
  const hint = el('div', 'hud-recap-hint hud-end-line', root);

  let opts: RecapOptions | null = null;
  let actions: { name: 'town' | 'retry'; node: HTMLElement; keys: [string, string]; run: () => void }[] = [];
  let focus = 0;
  let readyAt = 0;
  const pads = new PadNav();
  const readPads = padReader();

  const paint = (): void => {
    actions.forEach((a, i) => {
      a.node.classList.toggle('on', i === focus);
      // the key hint rides on the button, for the device in use
      a.node.querySelector('.hud-glyphs')?.remove();
      a.node.appendChild(glyphRow(device.value, [device.value === 'pad' ? a.keys[1] : a.keys[0]]));
    });
    if (opts) hint.textContent = device.value === 'pad' ? opts.hintPad : opts.hintKb;
  };
  device.onChange(() => paint());
  const close = (): void => {
    opts = null;
    actions = [];
    root.style.display = 'none';
    // only while it is on this card: the title card borrows the same canvas, and boot hides this card once
    if (turntable?.canvas.parentElement === body) turntable.canvas.remove();
  };
  const fire = (name: 'town' | 'retry'): void => {
    const a = actions.find((x) => x.name === name);
    if (!a || performance.now() < readyAt) return;
    close();
    a.run();
  };

  addEventListener('keydown', (e) => {
    if (!opts || e.ctrlKey || e.metaKey || e.altKey) return;
    const move = (d: number): void => ((focus = (focus + d + actions.length) % actions.length), paint());
    switch (e.code) {
      case 'KeyR':
        fire('retry');
        break;
      case 'KeyT':
        fire('town');
        break;
      case 'ArrowLeft':
      case 'KeyA':
        move(-1);
        break;
      case 'ArrowRight':
      case 'KeyD':
        move(1);
        break;
      case 'Enter':
      case 'NumpadEnter':
      case 'Space':
        if (!e.repeat) fire(actions[focus]!.name);
        break;
      default:
        return;
    }
    e.preventDefault();
  });

  return {
    get open(): boolean {
      return opts !== null;
    },
    show(m: DeathCardModel, o: RecapOptions): void {
      opts = o;
      title.textContent = m.title;
      title.style.color = m.titleColor;
      title.className = `hud-recap-title ${m.won ? 'hud-win-title' : 'hud-end-title'}`;
      subtitle.textContent = m.subtitle;
      // each piece comes in on its own beat (theme.ts hud-end-*); the card restarting from display:none replays them
      stats.replaceChildren();
      m.stats.forEach((s, i) => {
        const row = el('div', 'hud-recap-stat hud-end-line', stats);
        row.dataset.stat = s.id;
        row.style.setProperty('--i', String(i * 0.5));
        el('span', 'l', row).textContent = s.label;
        row.appendChild(document.createTextNode(' '));
        el('span', 'v', row).textContent = s.value;
      });
      heading.textContent = m.heading;
      heading.style.setProperty('--i', String(m.stats.length * 0.5));
      list.replaceChildren();
      if (!m.rows.length) {
        const none = el('div', 'hud-end-row', list);
        none.style.cssText = 'color:var(--dim);--i:0';
        none.textContent = m.empty;
      }
      m.rows.forEach((r, i) => {
        const row = el('div', 'hud-end-row', list);
        row.style.cssText = `--i:${i};color:${r.color};${r.risky ? 'font-weight:800;text-shadow:0 0 8px #f024' : ''}`;
        row.textContent = r.text;
      });
      // the ore: what the town keeps of the run's haul, and (after a death) what was left behind
      oreHeading.textContent = m.oreHeading;
      oreHeading.style.setProperty('--i', String(m.stats.length * 0.5 + 1));
      oreList.replaceChildren();
      if (!m.ore.length) {
        const none = el('div', 'hud-end-row', oreList);
        none.style.cssText = 'color:var(--dim);--i:0';
        none.textContent = m.noOre;
      }
      m.ore.forEach((o, i) => {
        const row = el('div', 'hud-end-row', oreList);
        row.dataset.resource = o.id;
        row.style.cssText = `--i:${i + m.rows.length};color:${o.color}`;
        row.textContent = o.text;
      });
      btns.replaceChildren();
      actions = [];
      const add = (name: 'town' | 'retry', label: string, keys: [string, string], run: () => void): void => {
        const node = el('div', 'hud-recap-btn', btns);
        node.dataset.row = `recap-${name}`;
        node.append(document.createTextNode(label));
        node.addEventListener('click', () => ((focus = actions.findIndex((a) => a.name === name)), fire(name)));
        node.addEventListener('pointerenter', (ev) => {
          if ((ev as PointerEvent).pointerType !== 'mouse') return;
          focus = actions.findIndex((a) => a.name === name);
          paint();
        });
        actions.push({ name, node, keys, run });
      };
      if (o.town) add('town', o.townLabel, ['T', 'B'], o.town);
      add('retry', o.retryLabel, ['R', 'A'], o.retry);
      // a death offers Retry first (the usual want); a win offers the town (the run is done)
      focus = actions.findIndex((a) => a.name === (m.won && o.town ? 'town' : 'retry'));
      paint();
      root.style.background = m.won ? 'radial-gradient(ellipse at 50% 38%,#0c3a2af0 0%,#04140ef2 100%)' : 'radial-gradient(ellipse at 50% 40%,#2e0a12f0 0%,#120306f5 100%)';
      root.querySelectorAll('.hud-win-ring').forEach((r) => r.remove());
      if (m.won) {
        for (const d of [0.15, 0.4]) {
          const ring = el('div', 'hud-win-ring', root);
          ring.style.cssText = `--c:${m.titleColor};animation-delay:${d}s`;
        }
      }
      readyAt = performance.now() + o.inputDelay * 1000;
      btns.style.setProperty('--i', String(m.stats.length * 0.5 + 2));
      pads.prime(readPads()); // a button held down when the card opens doesn't count
      if (turntable) {
        turntable.canvas.classList.add('hud-end-cell');
        body.prepend(turntable.canvas);
      }
      root.style.display = 'flex';
    },
    /** Call every frame while open: the D-pad moves, A picks, B goes back to the town. */
    pollPad(now: number): void {
      if (!opts) return;
      for (const ev of pads.poll(now, readPads())) {
        if (ev === 'left' || ev === 'right') {
          focus = (focus + (ev === 'left' ? -1 : 1) + actions.length) % actions.length;
          paint();
        } else if (ev === 'confirm') fire(actions[focus]!.name);
        else if (ev === 'back') fire('town');
      }
    },
    hide: close,
  };
}

export type DeathScreen = ReturnType<typeof createDeathScreen>;
