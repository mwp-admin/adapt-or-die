// Turns raw keys, mouse buttons and pad state into the actions the prompts wait for (move, dash, ...). It reads the page's own
// events instead of the game's input component, so it works the same in the town and in a run, and a quick tap is never missed.
import type { PromptAction } from '../core/content/schema';

/** Which actions a key press means. E is both the town's interact and the run's adaptation; the prompt's scene tells them apart. */
export function keyActions(code: string): PromptAction[] {
  if (/^(KeyW|KeyA|KeyS|KeyD|Arrow(Up|Down|Left|Right))$/.test(code)) return ['move'];
  if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') return ['dash'];
  if (code === 'KeyE') return ['special', 'interact'];
  if (/^Digit[1-9]$/.test(code)) return ['weapon'];
  return [];
}

export const mouseActions = (button: number): PromptAction[] => (button === 0 ? ['primary'] : button === 2 ? ['secondary'] : []);

const STICK = 0.3;

/** Standard mapping: A (0) dashes in a run and interacts in the town, B (1) dashes, Y (3) is the adaptation, LT (6) / RT (7) the secondary / primary. */
export function padActions(buttons: readonly boolean[], axes: readonly number[], was: readonly boolean[]): PromptAction[] {
  const out: PromptAction[] = [];
  const edge = (i: number): boolean => !!buttons[i] && !was[i];
  if (Math.hypot(axes[0] ?? 0, axes[1] ?? 0) > STICK) out.push('move');
  if (edge(0)) out.push('dash', 'interact');
  if (edge(1)) out.push('dash');
  if (edge(3)) out.push('special');
  if (edge(6)) out.push('secondary');
  if (edge(7)) out.push('primary');
  return out;
}

/** `did` is called for each action; `covered` says the game is under a card or menu, so presses there don't count. */
export function attachPromptInput(did: (a: PromptAction) => void, covered: () => boolean) {
  const fire = (list: PromptAction[]): void => {
    if (!covered()) for (const a of list) did(a);
  };
  // capture: the title card's own press (which starts the game) arrives while the card still covers it
  addEventListener('keydown', (e) => !e.repeat && fire(keyActions(e.code)), true);
  addEventListener('mousedown', (e) => fire(mouseActions(e.button)), true);
  let was: boolean[] = [];
  return {
    /** Call every frame with the connected pads (see menuModel.readPads). */
    poll(pads: readonly { buttons: readonly boolean[]; axes: readonly number[] }[]): void {
      const now: boolean[] = [];
      for (const p of pads) {
        fire(padActions(p.buttons, p.axes, was));
        p.buttons.forEach((b, i) => (now[i] ||= b));
      }
      was = now;
    },
  };
}
