import type { CharacterDef, SlotDef } from '../core';

/** The part of a meta weapon (data/meta/weapons) the slots need. */
export interface WeaponSlots {
  combo: readonly string[];
  hold?: string;
  /** hold LMB this long (s) before `hold` takes over; unset keeps the character file's */
  primaryHoldTime?: number;
  secondary: string;
  secondaryHold?: string;
}

/** Hold a secondary this long (s) for its charged version. */
export const SECONDARY_HOLD_TIME = 0.25;

const slot = (tap: readonly string[], hold: string | undefined, base: SlotDef | undefined, holdTime?: number, deferTap?: boolean): SlotDef => ({
  ...base,
  tap: [...tap],
  hold,
  ...(holdTime === undefined ? {} : { holdTime }),
  ...(deferTap ? { deferTap } : {}),
});

/**
 * The player's character file with a weapon in the hands: LMB `primary` is the weapon's combo (+ hold), RMB `secondary` is its
 * own secondary (+ charged), Q `special` is the DNA-picked special or empty. Other slots (dash) and the timing a slot already has
 * in the character file (holdTime, comboGrace) are kept.
 */
export function withLoadout(base: CharacterDef, weapon: WeaponSlots, special?: string): CharacterDef {
  const slots = { ...base.slots };
  slots.primary = slot(weapon.combo, weapon.hold, base.slots.primary, weapon.primaryHoldTime, weapon.primaryHoldTime !== undefined && !!weapon.hold);
  slots.secondary = slot([weapon.secondary], weapon.secondaryHold, base.slots.secondary, SECONDARY_HOLD_TIME);
  if (special) slots.special = slot([special], undefined, base.slots.special);
  else delete slots.special;
  return { ...base, slots };
}
