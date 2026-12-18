// The info on the body map, all pure DOM from data: the hover popups of a body part and of a run site, and the biome panel of a region view.
// A site popup lists ALL of the site's resources from the start: no "?". Nothing here has a button: clicking the thing is the action.
import { prettifyId, type SiteDef, type Town } from '../meta';
import { levelSizeText, runSetup } from '../meta/runSetup';
import { resourcePool } from '../meta/sites';
import { div } from './BuildingPanel';
import { resourceIcon } from './ResourceIcon';

const CARD = 'width:300px;flex:none;padding:16px 18px;background:#1a0a12f2;border-radius:10px;color:var(--text,#eee);font:600 14px/1.5 var(--hud-body,ui-monospace,monospace);box-shadow:0 8px 40px #000a';
const KEY = 'color:var(--dim,#999);font-size:12px;text-transform:uppercase;letter-spacing:.06em;padding-top:2px';

/** Icon + name rows for resource ids, in the order given. `data-resource` on each row. */
function resourceRows(town: Town, ids: readonly string[], parent: HTMLElement): void {
  for (const id of ids) {
    const def = town.meta.resources.get(id);
    if (!def) continue;
    const row = div('display:flex;align-items:center;gap:8px', undefined, parent);
    row.dataset.resource = id;
    row.append(resourceIcon(def, 24));
    div('', def.name, row);
  }
}

/** A small tooltip card: no button, it only informs (hover or D-pad focus). */
const POPUP = 'width:250px;padding:10px 12px;background:#12060ef5;border-radius:10px;color:var(--text,#eee);font:600 13px/1.4 var(--hud-body,ui-monospace,monospace);box-shadow:0 6px 28px #000b';

function head(color: string, name: string, parent: HTMLElement, size = 16): HTMLElement {
  const h = div(`display:flex;align-items:center;gap:8px;font-size:${size}px;font-weight:800`, undefined, parent);
  div(`width:11px;height:11px;border-radius:50%;background:${color};flex:none`, undefined, h);
  div('', name, h).dataset.role = 'name';
  return h;
}

/** Resource names as a wrapped row of icon + name chips. */
function resourceChips(town: Town, ids: readonly string[], parent: HTMLElement): HTMLElement {
  const row = div('display:flex;flex-wrap:wrap;gap:4px 10px', undefined, parent);
  for (const id of ids) {
    const def = town.meta.resources.get(id);
    if (!def) continue;
    const chip = div('display:flex;align-items:center;gap:4px', undefined, row);
    chip.dataset.resource = id;
    chip.append(resourceIcon(def, 16));
    div('', def.name, chip);
  }
  return row;
}

/** Hover / focus popup of a body part: name, a line about it, what its sites carry, its bosses. Locked parts say so. */
export function partPopup(town: Town, incursionId: string, color: string): HTMLElement {
  const inc = town.meta.incursions.get(incursionId)!;
  const open = town.incursionOpen(incursionId);
  const root = div(POPUP + ';border:2px solid ' + (open ? color : '#666'));
  root.dataset.popup = incursionId;
  head(color, inc.name, root);
  div('margin:4px 0 6px;color:var(--dim,#bbb)', inc.blurb ?? inc.text ?? '', root).dataset.role = 'blurb';
  if (!open) {
    div('color:#e8a;font-weight:800', 'Locked: not reachable yet', root).dataset.role = 'locked';
    return root;
  }
  const grid = div('display:grid;grid-template-columns:52px 1fr;gap:4px 8px', undefined, root);
  div(KEY, 'Ore', grid);
  resourceChips(town, resourcePool(inc), grid);
  div(KEY, 'Boss', grid);
  div('', town.unlockedBosses(incursionId).map(prettifyId).join(', ') || 'None yet', grid).dataset.role = 'boss';
  div(KEY, 'Threat', grid);
  div('', threatDots(inc.threat), grid).dataset.role = 'threat';
  return root;
}

/** Hover / focus popup of a run site: its resources, boss and size. Clicking the site starts the run; there is no button. */
export function sitePopup(town: Town, site: SiteDef, color: string): HTMLElement {
  const setup = runSetup(town, site.region, site.id);
  const root = div(POPUP + ';border:2px solid ' + color);
  root.dataset.popupSite = site.id;
  head(color, site.name, root);
  const grid = div('display:grid;grid-template-columns:52px 1fr;gap:4px 8px;margin-top:6px', undefined, root);
  div(KEY, 'Ore', grid);
  const ore = resourceChips(town, site.resources, grid);
  ore.dataset.role = 'resources';
  div(KEY, 'Boss', grid);
  div('', prettifyId(setup.boss), grid).dataset.role = 'boss';
  div(KEY, 'Size', grid);
  div('', levelSizeText(setup.level), grid).dataset.role = 'size';
  return root;
}

function threatDots(n: number): string {
  return '●'.repeat(n) + '○'.repeat(Math.max(0, 3 - n));
}

/** The side panel of a region view: what the biome is like, which ore is found there, how hard it is. Always on while inside the region. */
export function biomePanel(town: Town, incursionId: string, color: string, compact = false): HTMLElement {
  const inc = town.meta.incursions.get(incursionId)!;
  // compact (a phone, the card sits under the map): tighter text, the ore in a row, so the whole card fits the screen
  const root = div(CARD + ';border:2px solid ' + color + (compact ? ';padding:10px 14px;font-size:13px;line-height:1.35' : ''));
  root.dataset.panel = incursionId;
  head(color, inc.name, root, 20);
  for (const para of inc.info.length ? inc.info : inc.text ? [inc.text] : []) div(`margin:${compact ? 5 : 8}px 0 0;color:var(--dim,#bbb)`, para, root).dataset.role = 'info';
  const grid = div(`display:grid;grid-template-columns:78px 1fr;gap:${compact ? 5 : 8}px 10px;margin-top:${compact ? 8 : 12}px`, undefined, root);
  div(KEY, 'Ore here', grid);
  const pool = div(compact ? 'display:flex;flex-wrap:wrap;gap:3px 12px' : 'display:flex;flex-direction:column;gap:3px', undefined, grid);
  pool.dataset.role = 'pool';
  resourceRows(town, resourcePool(inc), pool);
  div(KEY, 'Threat', grid);
  div('', threatDots(inc.threat), grid).dataset.role = 'threat';
  div(KEY, 'Features', grid);
  div('', inc.features.length ? inc.features.map(prettifyId).join(', ') : 'None', grid).dataset.role = 'features';
  div(KEY, 'Bosses', grid);
  div('', town.unlockedBosses(incursionId).map(prettifyId).join(', ') || 'None yet', grid).dataset.role = 'bosses';
  div(KEY, 'Level', grid);
  div('', levelSizeText(inc.level ?? null), grid).dataset.role = 'size';
  return root;
}

/** A small line in the corner of a run: where you are and what waits at the end. `set(null)` hides it. */
export function createRunTag() {
  const root = div('position:fixed;left:12px;top:12px;padding:6px 12px;background:#000a;border:1px solid var(--edge,#6fd);border-radius:8px;color:var(--text,#eee);font:700 13px var(--hud-body,ui-monospace,monospace);pointer-events:none;display:none;z-index:15');
  root.dataset.role = 'run-tag';
  document.body.appendChild(root);
  return {
    set(text: string | null): void {
      root.style.display = text ? 'block' : 'none';
      if (text) root.textContent = text;
    },
  };
}
