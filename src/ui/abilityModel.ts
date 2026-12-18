// The numbers behind the ability bar: how much of a cooldown is left, when a slot just became ready, how far a hold has charged.
// No DOM here, so it is testable; AbilityBar.ts draws it.

/** Watches one slot's cooldown. The slot only reports seconds left, so the length of the cooldown is the most it has shown since it began. */
export class CooldownGauge {
  private total = 0;
  private was = 0;

  /** `left` in seconds (0 = ready). `frac` is 1 just after use and runs to 0; `justReady` is true on the tick it reaches 0. */
  update(left: number): { frac: number; justReady: boolean } {
    if (left > this.was + 1e-6) this.total = left;
    const justReady = this.was > 0 && left <= 0;
    this.was = left;
    if (left <= 0) this.total = 0;
    return { frac: this.total > 0 ? Math.min(1, left / this.total) : 0, justReady };
  }

  /** A new weapon is in the hands: its slots are different skills, so nothing of the old reading carries over. */
  reset(): void {
    this.total = 0;
    this.was = 0;
  }
}

/** 0..1: how far a held button has come toward its charged version (0 when the slot has no hold, or nothing is held). */
export function chargeFraction(heldFor: number, holdTime: number, hasHold: boolean): number {
  if (!hasHold || heldFor <= 0 || holdTime <= 0) return 0;
  return Math.min(1, heldFor / holdTime);
}

/** The seconds printed on a cooling tile: "2.4" while it matters, "3" for whole seconds above 10, nothing at 0. */
export function cooldownText(left: number): string {
  if (left <= 0) return '';
  if (left >= 10) return String(Math.ceil(left));
  return left.toFixed(1);
}

/** The cooldown that shows on a slot: the longest of its skills (a tap and its charged hold share the button). */
export function slotCooldown(skillIds: readonly string[], cooldownLeft: (id: string) => number): number {
  let left = 0;
  for (const id of skillIds) left = Math.max(left, cooldownLeft(id));
  return left;
}

/** Which step of a combo is running (index into the slot's taps), or -1. */
export function comboStep(taps: readonly string[], currentActionId: string | null): number {
  return currentActionId ? taps.indexOf(currentActionId) : -1;
}
