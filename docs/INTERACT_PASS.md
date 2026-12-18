# Interactables pass (polish P6)

Looks and sound of the things you walk up to. No gameplay change: collision, locks, loot amounts, pickup range, pad reach and prompts are as before.
Everything is data in `data/tuning/interact.json` (format in `docs/DATA_FORMAT.md`).

| thing | before | now |
|---|---|---|
| Chamber door | a red slab that popped in and out | two halves that slam in hot (flare + dust + `door_lock`), and when the chamber is cleared wait for the clear sting, turn cyan, peel apart and thin away, with a burst at the doorway and a strip of chevrons on the floor pointing out of the chamber for a few seconds |
| Cyst | a pulsing peach ball | a lumpy sac with a light inside and a ring on the floor; a chip flares white and shakes it (`cyst_hit`); the last hit swells it, then it bursts (`cyst_burst`: shards, goo, a stain, loot glints) and the DNA is thrown out in arcs |
| DNA orb | bobbing orb | grows in, a pool of light on the floor breathes against the bob, a sparkle in the germ's colour where it is taken |
| Town pad | disc, rim, bigger on stand | a ripple always rising off it; stood on: a column of light, motes rising, a ring burst, quicker ripple (eased in and out) |
| Gate | a faint flat plane | a swirling membrane that fills the arch (shader, rounded-door mask), faster and brighter when you stand on the gate pad, motes drift up from it |

## Code
- `src/world/level/doorAnim.ts`: the door's clock and frames (pure, tested). `LevelView` poses the halves and hands `onFx` cues (`doorClose`, `doorOpen`, `chestBurst`) to `main.ts`, which plays recipes and sounds.
- `src/game/render/DnaOrbs.ts`: `launch(drop, from, delay)` throws an orb in an arc to where it lies; `onFx` for the land and pickup sparkles.
- `src/scenes/townFx.ts`: pad ripple/column, the gate portal shader. The town has its own `Particles` (same recipes) for the motes.
- New sounds (`cyst_hit`, `cyst_burst`, `door_lock`) are fal sound effects processed by `docs/interact_sfx_process.py`.

Before/after: `docs/shots/interact-*-before-after.jpg`.
