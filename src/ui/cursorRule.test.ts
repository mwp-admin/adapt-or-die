import { describe, expect, it } from 'vitest';
import { CURSOR_HIDDEN_CLASS, applyCursorRule, uiNeedsMouse, type MouseNeeds } from './cursorRule';

const none: MouseNeeds = { title: false, menu: false, inventory: false, offer: false, death: false, panel: false, map: false, recap: false, debug: false };
const fakeBody = () => {
  const classes = new Set<string>();
  return { classes, classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) } };
};

describe('cursor rule', () => {
  it('playing: nothing needs the mouse', () => {
    expect(uiNeedsMouse(none)).toBe(false);
  });

  it('every overlay brings the cursor back, on its own', () => {
    for (const k of Object.keys(none) as (keyof MouseNeeds)[]) expect(uiNeedsMouse({ ...none, [k]: true }), k).toBe(true);
  });

  it('the cursor class toggles with a menu opening and closing', () => {
    const body = fakeBody();
    applyCursorRule(body, uiNeedsMouse(none));
    expect(body.classes.has(CURSOR_HIDDEN_CLASS)).toBe(true);
    applyCursorRule(body, uiNeedsMouse({ ...none, menu: true }));
    expect(body.classes.has(CURSOR_HIDDEN_CLASS)).toBe(false);
    applyCursorRule(body, uiNeedsMouse(none));
    expect(body.classes.has(CURSOR_HIDDEN_CLASS)).toBe(true);
  });
});
