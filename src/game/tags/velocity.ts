import { Vector2 } from 'three';
import type { Character } from '../core';
import { InputComponent } from '../input/Input';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** DATA_FORMAT §5 `velocity` tag data. Only the listed axes are set. */
export interface VelocityData {
  forward?: number;
  up?: number;
  down?: number;
  dir?: 'move' | 'aim' | 'facing' | 'target';
  /** Re-apply every tick instead of one impulse at start. */
  hold?: boolean;
}

/**
 * The `velocity` behaviour tag. One instance per state run: the direction is
 * picked at start (`move` falls back to facing) and kept for the whole state.
 * Writes velocity only, so there is nothing to restore in end().
 */
export function velocityTag(data: VelocityData) {
  const dir = new Vector2();

  const apply = (ch: Character): void => {
    const v = ch.get(RigidbodyComponent).velocity;
    if (data.forward !== undefined) {
      v.x = dir.x * data.forward;
      v.z = dir.y * data.forward;
    }
    if (data.up !== undefined) v.y = data.up;
    if (data.down !== undefined) v.y = -data.down;
  };

  return {
    /** Unit XZ direction chosen at start. */
    dir,
    start(ch: Character): void {
      pickDirection(ch, data.dir ?? 'move', dir);
      apply(ch);
    },
    update(ch: Character, _dt: number): void {
      if (data.hold) apply(ch);
    },
    end(_ch: Character): void {},
  };
}

export type VelocityTag = ReturnType<typeof velocityTag>;

function pickDirection(ch: Character, mode: NonNullable<VelocityData['dir']>, out: Vector2): void {
  const input = ch.find(InputComponent);
  const facing = ch.get(MoverComponent).facing;
  let src: Vector2 = facing;
  if (input && mode === 'move' && input.axis('move').lengthSq() > 1e-4) src = input.axis('move');
  else if (input && (mode === 'aim' || mode === 'target')) src = input.axis('aim');
  out.copy(src);
  if (out.lengthSq() < 1e-8) out.copy(facing);
  out.normalize();
}
