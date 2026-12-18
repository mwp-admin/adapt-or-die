// The inventory: a grid of the resources found so far (icon + count), open any time in the town and in a run.
// I / Tab / pad Select toggle it; arrows, WASD or the d-pad move; hover or focus shows the tooltip card; Esc / B close.
// Everything shown is read from data/meta/resources through `inventorySlots`, so a new resource file shows up on its own.
import type { CostDef, Town } from '../meta';
import { gridStep, inventorySlots, slotLines, type InventorySlot } from './inventoryModel';
import { PadNav, keyNav, padReader } from './menuModel';

const CSS = `
.hud-inv{position:fixed;inset:0;z-index:26;display:none;align-items:center;justify-content:safe center;flex-direction:column;background:#000b;font:14px var(--hud-body);color:var(--text);overflow-y:auto;padding:16px 0;box-sizing:border-box;animation:hud-fade .18s ease-out both}
.hud-inv-card{width:min(440px,calc(100vw - 24px));display:flex;flex-direction:column;gap:12px;padding:16px 18px;background:var(--panel);border:1px solid var(--edge);border-radius:14px;box-shadow:0 12px 40px #000a;box-sizing:border-box}
.hud-inv-title{font:34px/1 var(--hud-display);letter-spacing:.14em;color:#fff;text-shadow:0 3px 0 #6a0f24,0 0 22px #ff2a4a66}
.hud-inv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(76px,1fr));gap:8px}
.hud-inv-slot{position:relative;aspect-ratio:1;display:flex;align-items:center;justify-content:center;border:2px solid var(--edge);border-radius:12px;background:linear-gradient(#2c1626,#170a14);cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;transition:border-color .1s,box-shadow .1s,transform .1s}
.hud-inv-slot.on{border-color:var(--accent);box-shadow:0 0 14px #7ff0d444;transform:translateY(-2px)}
.hud-inv-slot img{width:72%;height:72%;object-fit:contain;pointer-events:none;filter:drop-shadow(0 2px 4px #000a)}
.hud-inv-n{position:absolute;right:6px;bottom:3px;font:800 15px var(--hud-body);color:#fff;text-shadow:0 1px 3px #000,0 0 4px #000;font-variant-numeric:tabular-nums}
.hud-inv-run{position:absolute;left:6px;top:3px;font:800 12px var(--hud-body);color:var(--accent);text-shadow:0 1px 3px #000}
.hud-inv-tip{min-height:92px;padding:10px 12px;border:1px solid var(--edge);border-radius:10px;background:#ffffff0a;line-height:1.5}
.hud-inv-tip-name{font:800 17px var(--hud-body);letter-spacing:.04em;color:var(--c,#fff)}
.hud-inv-dim{color:var(--dim)}
.hud-inv-empty{padding:18px 6px;text-align:center;color:var(--dim)}
.hud-inv-hint{color:var(--dim);font-size:12px;text-align:center}
`;

function el(tag: string, cls: string, parent?: HTMLElement, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

export interface InventoryHooks {
  /** false while something else owns the screen (title, a menu, a card, the map, a finished run) */
  canOpen: () => boolean;
  /** what the run has picked up and not banked yet; {} in town */
  runLoot: () => CostDef;
  /** open/close ticks for sound */
  sound?: (kind: 'open' | 'close' | 'move') => void;
}

export function createInventory(town: Town, hooks: InventoryHooks) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = el('div', 'hud-inv');
  root.dataset.panel = 'inventory';
  document.body.appendChild(root);
  const card = el('div', 'hud-inv-card', root);
  el('div', 'hud-inv-title', card, 'INVENTORY');
  const grid = el('div', 'hud-inv-grid', card);
  const tip = el('div', 'hud-inv-tip', card);
  const hint = el('div', 'hud-inv-hint', card);
  hint.textContent = 'I / Tab / Esc: close · arrows or hover to inspect · pad: Select / B';
  let isOpen = false;
  let slots: InventorySlot[] = [];
  let index = 0;
  const pads = new PadNav();
  const readPads = padReader();
  let selectWas = false;

  const cols = (): number => {
    const tiles = [...grid.children] as HTMLElement[];
    const top = tiles[0]?.offsetTop;
    return Math.max(1, tiles.filter((t) => t.offsetTop === top).length);
  };

  function showTip(): void {
    tip.replaceChildren();
    const s = slots[index];
    if (!s) {
      el('div', 'hud-inv-dim', tip, 'Nothing selected.');
      return;
    }
    const l = slotLines(s);
    tip.style.setProperty('--c', s.color);
    el('div', 'hud-inv-tip-name', tip, l.title);
    el('div', 'hud-inv-dim', tip, l.where);
    el('div', '', tip, l.counts).dataset.role = 'counts';
  }

  function mark(): void {
    [...grid.children].forEach((c, i) => c.classList.toggle('on', i === index));
    showTip();
  }

  function build(): void {
    slots = inventorySlots(town, hooks.runLoot());
    index = Math.min(index, Math.max(0, slots.length - 1));
    grid.replaceChildren();
    if (!slots.length) {
      el('div', 'hud-inv-empty', grid, 'Nothing found yet. Break ore in a run to fill this.').style.gridColumn = '1 / -1';
    }
    slots.forEach((s, i) => {
      const tile = el('div', 'hud-inv-slot', grid);
      tile.dataset.resource = s.id;
      tile.setAttribute('role', 'button');
      tile.setAttribute('aria-label', `${s.name}: ${s.count}`);
      const img = document.createElement('img');
      img.src = `${import.meta.env.BASE_URL}${s.icon}`;
      img.alt = '';
      tile.appendChild(img);
      el('div', 'hud-inv-n', tile, String(s.count));
      if (s.run > 0) el('div', 'hud-inv-run', tile, `+${s.run}`);
      tile.addEventListener('pointerenter', () => {
        index = i;
        mark();
      });
      tile.addEventListener('click', () => {
        index = i;
        mark();
      });
    });
    mark();
  }

  function open(): void {
    if (isOpen || !hooks.canOpen()) return;
    isOpen = true;
    root.style.display = 'flex';
    pads.prime(readPads());
    build();
    hooks.sound?.('open');
  }
  function close(): void {
    if (!isOpen) return;
    isOpen = false;
    root.style.display = 'none';
    hooks.sound?.('close');
  }
  const toggle = (): void => (isOpen ? close() : open());
  const move = (dir: 'up' | 'down' | 'left' | 'right'): void => {
    const next = gridStep(index, slots.length, cols(), dir);
    if (next !== index) {
      index = next;
      mark();
      hooks.sound?.('move');
    }
  };

  const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  // Capture phase: while it is open the inventory owns the keys (Esc must close it, not open the pause menu).
  addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const toggles = e.code === 'KeyI' || e.code === 'Tab';
      if (!isOpen) {
        if (toggles) {
          e.preventDefault();
          if (!e.repeat) open();
        }
        return;
      }
      const nav = keyNav(e.code);
      if (toggles || nav === 'back') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) close();
      } else if (nav === 'up' || nav === 'down' || nav === 'left' || nav === 'right') {
        e.preventDefault();
        e.stopImmediatePropagation();
        move(nav);
      } else {
        e.stopImmediatePropagation(); // nothing else (weapon digits, dash) reacts under the overlay
      }
    },
    { capture: true },
  );
  root.addEventListener('click', (e) => {
    if (e.target === root) close();
  });

  return {
    get open(): boolean {
      return isOpen;
    },
    toggle,
    close,
    /** Call every frame (pad Select toggles, d-pad and stick move, B closes). Also refreshes the counts while open. */
    poll(now: number): void {
      const list = readPads();
      const select = list.some((p) => p.buttons[8]);
      if (select && !selectWas) toggle();
      selectWas = select;
      if (!isOpen) return;
      for (const ev of pads.poll(now, list)) {
        if (ev === 'back') close();
        else if (ev === 'up' || ev === 'down' || ev === 'left' || ev === 'right') move(ev);
      }
    },
    /** Rebuild the grid when what it shows changed (a pickup landed while it is open). */
    refresh(): void {
      if (isOpen) build();
    },
  };
}
export type Inventory = ReturnType<typeof createInventory>;
