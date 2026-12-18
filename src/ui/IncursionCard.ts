// The card on the body map: what an incursion throws at you. Pure DOM from data (costs and loot come with step 3).
import { prettifyId, type Town } from '../meta';
import { levelSizeText, runSetup } from '../meta/runSetup';
import { div } from './BuildingPanel';

export function incursionCard(town: Town, incursionId: string, color: string, go: () => void): HTMLElement {
  const inc = town.meta.incursions.get(incursionId)!;
  const open = town.incursionOpen(incursionId);
  const setup = runSetup(town, incursionId); // rolls (and saves) this visit's boss the first time the card is shown
  const dots = '●'.repeat(inc.threat) + '○'.repeat(Math.max(0, 3 - inc.threat));
  const root = div('width:300px;flex:none;padding:16px 18px;background:#1a0a12f2;border:2px solid ' + color + ';border-radius:10px;color:var(--text,#eee);font:600 14px/1.5 var(--hud-body,ui-monospace,monospace);box-shadow:0 8px 40px #000a');
  root.dataset.card = incursionId;
  const head = div('display:flex;align-items:center;gap:8px;font-size:19px;font-weight:800', undefined, root);
  div(`width:12px;height:12px;border-radius:50%;background:${color}`, undefined, head);
  div('', inc.name, head).dataset.role = 'name';
  if (inc.text) div('margin:6px 0 10px;color:var(--dim,#bbb)', inc.text, root);
  const rows: [string, string, string][] = [
    ['Threat', dots, 'threat'],
    ['Boss', prettifyId(setup.boss), 'boss'],
    ['Level', levelSizeText(setup.level), 'size'],
    ['Features', inc.features.length ? inc.features.map(prettifyId).join(', ') : 'None', 'features'],
  ];
  const grid = div('display:grid;grid-template-columns:78px 1fr;gap:6px 10px', undefined, root);
  for (const [k, v, role] of rows) {
    div('color:var(--dim,#999);font-size:12px;text-transform:uppercase;letter-spacing:.06em;padding-top:2px', k, grid);
    div('', v, grid).dataset.role = role;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = open ? 'Go' : 'Locked';
  btn.disabled = !open;
  btn.dataset.action = 'go';
  btn.style.cssText = `margin-top:14px;width:100%;padding:10px;border-radius:8px;border:2px solid ${color};background:${open ? color + '33' : '#222'};color:#fff;font:800 15px var(--hud-body,ui-monospace,monospace);cursor:${open ? 'pointer' : 'default'}`;
  btn.addEventListener('click', go);
  root.append(btn);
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
