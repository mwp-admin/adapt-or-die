// Key and pad-button glyphs for the prompts, the title card and the recap. A name is drawn as a keycap on the keyboard
// and as a pad button on a gamepad; the device comes from InputDevice (whichever was used last).
import type { Device } from './inputDevice';

/** Face buttons are round and coloured like a standard pad; triggers, sticks and menu buttons are pills. */
const FACE = new Set(['A', 'B', 'X', 'Y']);

export function glyph(device: Device, name: string): HTMLElement {
  const e = document.createElement('span');
  if (device === 'kb') {
    e.className = 'hud-key';
  } else {
    e.className = `hud-pad ${FACE.has(name) ? `hud-pad-${name.toLowerCase()}` : 'hud-pad-wide'}`;
  }
  e.textContent = name;
  return e;
}

/** The glyphs for `names`, in a row. A keyboard row with several keys reads as one group (WASD, 1 2 3). */
export function glyphRow(device: Device, names: readonly string[]): HTMLElement {
  const row = document.createElement('span');
  row.className = 'hud-glyphs';
  for (const n of names) row.appendChild(glyph(device, n));
  return row;
}
