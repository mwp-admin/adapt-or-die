// The cards on the body map: a body part (threat, features, what its sites can carry) and a run site (its resources, boss, size).
// Pure DOM from data. A site card lists ALL of the site's resources from the start: no "?".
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

function actionButton(label: string, action: string, color: string, enabled: boolean, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.disabled = !enabled;
  btn.dataset.action = action;
  btn.style.cssText = `margin-top:14px;width:100%;padding:10px;border-radius:8px;border:2px solid ${color};background:${enabled ? color + '33' : '#222'};color:#fff;font:800 15px var(--hud-body,ui-monospace,monospace);cursor:${enabled ? 'pointer' : 'default'}`;
  btn.addEventListener('click', onClick);
  return btn;
}

/** The body part itself (before zooming in): how hard it is, what is in the air, which resources its sites can carry. */
export function incursionCard(town: Town, incursionId: string, color: string, zoom: () => void): HTMLElement {
  const inc = town.meta.incursions.get(incursionId)!;
  const open = town.incursionOpen(incursionId);
  const dots = '●'.repeat(inc.threat) + '○'.repeat(Math.max(0, 3 - inc.threat));
  const root = div(CARD + ';border:2px solid ' + color);
  root.dataset.card = incursionId;
  const head = div('display:flex;align-items:center;gap:8px;font-size:19px;font-weight:800', undefined, root);
  div(`width:12px;height:12px;border-radius:50%;background:${color}`, undefined, head);
  div('', inc.name, head).dataset.role = 'name';
  if (inc.text) div('margin:6px 0 10px;color:var(--dim,#bbb)', inc.text, root);
  const grid = div('display:grid;grid-template-columns:78px 1fr;gap:6px 10px', undefined, root);
  const row = (k: string, role: string): HTMLElement => {
    div(KEY, k, grid);
    const v = div('', undefined, grid);
    v.dataset.role = role;
    return v;
  };
  row('Threat', 'threat').textContent = dots;
  row('Features', 'features').textContent = inc.features.length ? inc.features.map(prettifyId).join(', ') : 'None';
  row('Level', 'size').textContent = levelSizeText(inc.level ?? null);
  const pool = row('Ore', 'pool');
  pool.style.cssText = 'display:flex;flex-direction:column;gap:3px';
  resourceRows(town, resourcePool(inc), pool);
  root.append(actionButton(open ? 'Zoom in' : 'Locked', 'zoom', color, open, zoom));
  return root;
}

/** One run site: every resource it carries (icon + name), its boss, its size. The Go button starts the run. */
export function siteCard(town: Town, site: SiteDef, color: string, go: () => void): HTMLElement {
  const setup = runSetup(town, site.region, site.id);
  const root = div(CARD + ';border:2px solid ' + color);
  root.dataset.cardSite = site.id;
  const head = div('display:flex;align-items:center;gap:8px;font-size:19px;font-weight:800', undefined, root);
  div(`width:12px;height:12px;border-radius:50%;background:${color}`, undefined, head);
  div('', site.name, head).dataset.role = 'name';
  div('margin:2px 0 10px;color:var(--dim,#bbb);font-size:12px', town.meta.incursions.get(site.region)!.name, root);
  const grid = div('display:grid;grid-template-columns:78px 1fr;gap:6px 10px', undefined, root);
  div(KEY, 'Ore', grid);
  const ore = div('display:flex;flex-direction:column;gap:4px', undefined, grid);
  ore.dataset.role = 'resources';
  resourceRows(town, site.resources, ore);
  div(KEY, 'Boss', grid);
  div('', prettifyId(setup.boss), grid).dataset.role = 'boss';
  div(KEY, 'Level', grid);
  div('', levelSizeText(setup.level), grid).dataset.role = 'size';
  root.append(actionButton('Go', 'go', color, true, go));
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
