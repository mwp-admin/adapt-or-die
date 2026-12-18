// The weapons (data/meta/weapons/*.json): each one is a combo, an optional hold and a secondary. `withLoadout` puts one in the player's hands.
import { z } from 'zod';
import type { CharacterDef } from '../core';
import { Held, HudAbility } from '../meta/schema';
import { withLoadout } from './loadout';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/);

export const Weapon = z.strictObject({
  id,
  name: z.string(),
  /** the weapon you start with */
  starter: z.boolean().optional(),
  /** place on the temporary 1/2/3 pick */
  order: z.number().int().optional(),
  /** LMB taps, in order */
  combo: z.array(id).min(1),
  /** LMB held: the charged attack (a weapon without one keeps attacking while the button stays down) */
  hold: id.optional(),
  /** LMB held this long (s) before the charged attack starts; a release before it is the tap (default: the character file's 0.2) */
  primaryHoldTime: z.number().positive().optional(),
  /** RMB */
  secondary: id,
  /** RMB held: the charged secondary */
  secondaryHold: id.optional(),
  /** LMB / RMB on the ability bar: an icon and a name */
  hud: z.strictObject({ primary: HudAbility, secondary: HudAbility }).optional(),
  /** the mesh in the player's hand (game/render/HeldWeapon.ts) */
  held: Held.optional(),
});
export type WeaponDef = z.infer<typeof Weapon>;

const files: Record<string, unknown> = import.meta.glob('../../data/meta/weapons/*.json', { eager: true, import: 'default' });

/** Parses weapon files (path -> json); throws on a bad file so a typo fails at boot. */
export function parseWeapons(raw: Record<string, unknown>): WeaponDef[] {
  return Object.entries(raw).map(([path, json]) => {
    const r = Weapon.safeParse(json);
    if (!r.success) throw new Error(`${path}: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    return r.data;
  });
}

/** Every weapon in `order`. */
export const WEAPONS: readonly WeaponDef[] = parseWeapons(files).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name));

/** The keys 1, 2, 3... pick a weapon in this order (sword, spear, bow). */
export const weaponByIndex = (i: number): WeaponDef | undefined => WEAPONS[i];

/**
 * Switches `def` (the player's live character def, the one the adaptation runtime reads slots from) to `weapon`:
 * LMB combo + hold, RMB secondary. Everything else on the def (dash, DNA binds on top of the slots) stays.
 */
export function equip(def: CharacterDef, base: CharacterDef, weapon: WeaponDef): void {
  Object.assign(def, { slots: withLoadout(base, weapon).slots });
}
