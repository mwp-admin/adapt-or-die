// Draws the first-run control prompt (the logic is in promptModel.ts): a small pill above the ability bar with the glyphs
// for the device in use. Call `sync` every frame; it only touches the DOM when something changed.
import type { Prompts } from './promptModel';
import type { InputDevice } from './inputDevice';
import { glyphRow } from './glyphs';
import { installOnboardingCss } from './onboardingCss';

export function createTips(model: Prompts, device: InputDevice) {
  installOnboardingCss();
  const root = document.createElement('div');
  root.className = 'hud-tip';
  root.dataset.role = 'tip';
  document.body.appendChild(root);
  let shown: { id: string; device: string; done: boolean } | null = null;
  let outTimer: ReturnType<typeof setTimeout> | undefined;

  const fill = (id: string, done: boolean): void => {
    const v = model.current!;
    root.replaceChildren();
    if (done) {
      const tick = document.createElement('span');
      tick.className = 'hud-tip-tick';
      tick.textContent = '✓';
      root.appendChild(tick);
    }
    root.appendChild(glyphRow(device.value, device.value === 'pad' ? v.def.pad : v.def.kb));
    const text = document.createElement('span');
    text.className = 'hud-tip-text';
    text.textContent = v.def.text;
    root.appendChild(text);
    root.dataset.tip = id;
  };

  return {
    /** The prompt on screen, if any (e2e hook). */
    get id(): string | null {
      return shown?.id ?? null;
    },
    /** `covered`: something is over the game, so the pill steps aside (the model stops its clock too). */
    sync(covered: boolean): void {
      const v = model.current;
      if (!v || covered) {
        if (shown && !root.classList.contains('out')) {
          root.classList.remove('in');
          root.classList.add('out');
          clearTimeout(outTimer);
          outTimer = setTimeout(() => root.classList.remove('out'), 340);
        }
        if (!v) shown = null;
        else if (covered) shown = null; // it comes back in when the cover goes
        return;
      }
      if (shown && shown.id === v.id && shown.device === device.value && shown.done === v.done) return;
      const fresh = !shown || shown.id !== v.id;
      shown = { id: v.id, device: device.value, done: v.done };
      clearTimeout(outTimer);
      fill(v.id, v.done);
      root.classList.remove('out');
      if (fresh) {
        root.classList.remove('in');
        void root.offsetWidth; // replay the entrance
      }
      root.classList.add('in');
      root.classList.toggle('done', v.done);
    },
  };
}

export type Tips = ReturnType<typeof createTips>;
