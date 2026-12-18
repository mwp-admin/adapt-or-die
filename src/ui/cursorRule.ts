// The one rule for the mouse cursor: hidden over the game while you play (the aim ring says where you aim),
// back whenever any UI needs the mouse. main.ts evaluates `uiNeedsMouse` once a frame; no screen toggles the cursor itself.

/** Everything that can sit over the game and want the mouse. A new overlay adds one line here, nowhere else. */
export interface MouseNeeds {
  /** the title card is up (the run has not started) */
  title: boolean;
  /** the pause card or Settings */
  menu: boolean;
  inventory: boolean;
  /** the DNA / adaptation pick */
  offer: boolean;
  /** the death card */
  death: boolean;
  /** a building panel or the incursion card in town */
  panel: boolean;
  /** the body map (town) or the bloodstream card between two legs of a chained run */
  map: boolean;
  /** the run is over: the recap card */
  recap: boolean;
  /** the debug or tune panel is open */
  debug: boolean;
}

export const uiNeedsMouse = (n: MouseNeeds): boolean => n.title || n.menu || n.inventory || n.offer || n.death || n.panel || n.map || n.recap || n.debug;

/** Body class that hides the cursor over the canvas; DOM panels over the game keep their own cursor (CSS cursor is per element). */
export const CURSOR_HIDDEN_CLASS = 'aim-cursor-hidden';

const CSS = `body.${CURSOR_HIDDEN_CLASS} canvas{cursor:none}`;

let injected = false;
/** Applies the rule: the cursor is hidden exactly when no UI needs the mouse. */
export function applyCursorRule(body: { classList: { toggle(cls: string, force: boolean): unknown } }, needsMouse: boolean): void {
  if (!injected && typeof document !== 'undefined') {
    injected = true;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  body.classList.toggle(CURSOR_HIDDEN_CLASS, !needsMouse);
}
