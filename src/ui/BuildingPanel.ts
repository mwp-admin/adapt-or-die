// The panel behind E at a building. Read-only for now: name, level, what each level unlocks. Costs and Build come with the economy (step 3).
// Everything shown is read from the building's data (data/meta/buildings), so a new building in JSON shows up without touching this file.
import { type Town, prettifyId } from '../meta';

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

/** The panel's content for one building. Pure DOM, no game state beyond `town`. */
export function buildingPanel(town: Town, buildingId: string): HTMLElement {
  const b = town.meta.buildings.get(buildingId);
  const root = div('min-width:340px;max-width:440px;padding:18px 22px;background:#1a0a12f2;border:2px solid var(--edge,#6fd);border-radius:10px;color:var(--text,#eee);font:600 14px/1.5 var(--hud-body,ui-monospace,monospace);box-shadow:0 8px 40px #000a');
  root.dataset.panel = buildingId;
  if (!b) {
    div('font-size:18px', 'Unknown building', root);
    div('color:#f88', `No building "${buildingId}" in data.`, root);
  } else {
    const level = town.buildingLevel(b.id);
    const max = b.levels.length - 1;
    const head = div('display:flex;justify-content:space-between;align-items:baseline;gap:16px', undefined, root);
    div('font-size:20px;font-weight:800;letter-spacing:.04em', b.name, head).dataset.role = 'name';
    div('color:var(--gold,#ffd23f)', `Level ${level}/${max}`, head).dataset.role = 'level';
    const intro = b.levels[level]?.text ?? (level === 0 ? 'Ruined. It will be rebuilt later.' : b.text);
    if (intro) div('margin:8px 0 10px;color:var(--dim,#bbb)', intro, root);
    if (b.text && b.text !== intro) div('margin:0 0 10px;color:var(--dim,#bbb)', b.text, root);
    const ladder = div('display:flex;flex-direction:column;gap:3px', undefined, root);
    for (let i = 1; i <= max; i++) {
      const lv = b.levels[i]!;
      const what = lv.unlocks.map(unlockText).join(', ') || lv.text || 'Stronger';
      const done = i <= level;
      div(`display:flex;gap:10px;color:${done ? '#7f7' : i === level + 1 ? '#eee' : '#777'}`, undefined, ladder).append(div('width:26px', done ? '✓' : `L${i}`), div('', what));
    }
  }
  div('margin-top:14px;color:var(--dim,#999);font-size:12px', 'E / Esc: close', root);
  root.addEventListener('click', (e) => e.stopPropagation());
  return root;
}

/** One full-screen overlay that shows a panel at a time. */
export class PanelHost {
  private layer: HTMLElement;
  private current: string | null = null;

  constructor(private town: Town) {
    this.layer = div('position:fixed;inset:0;z-index:25;background:#0008;display:none;align-items:center;justify-content:center');
    document.body.appendChild(this.layer);
    this.layer.addEventListener('click', () => this.close());
    addEventListener('keydown', (e) => {
      if (this.current && !e.repeat && (e.code === 'Escape' || e.code === 'KeyE')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close();
      }
    }, { capture: true });
  }

  get open(): boolean {
    return this.current !== null;
  }

  get building(): string | null {
    return this.current;
  }

  show(buildingId: string): void {
    this.layer.replaceChildren(buildingPanel(this.town, buildingId));
    this.layer.style.display = 'flex';
    this.current = buildingId;
  }

  close(): void {
    this.current = null;
    this.layer.style.display = 'none';
    this.layer.replaceChildren();
  }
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
