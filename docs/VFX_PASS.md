# VFX pass (polish P2)

Sprite atlas extended from 16 to 24 cells (5x5 grid, 256 px cells, `public/vfx/vfx_atlas_white.png`), and the recipes in
`data/tuning/particles.json` use them. No engine code changed: the new look is data only.

## New cells
Generated with fal `nano-banana` (white shape on black, alpha = luminance), cleaned and packed by `docs/vfx_atlas_build.py`.

| cell | what | used in |
|---|---|---|
| `splat_b` | second goo splat, different silhouette | `kill` floor splats, `hit_big` floor stain, `splash` |
| `slash_plasma` | glowing plasma crescent | `swing_burst`, `hit_big` accent |
| `membrane` | torn cell membrane ring | `kill`, `adapt`, `charge_full` |
| `bubbles_b` | cluster of glossy bubbles | `pickup`, `adapt`, `pop`, `puddle_tick` (alternates with `bubbles`) |
| `streak` | wet goo streak with drips (solid, stretched along velocity) | `kill`, `hit`, `hit_big`, `dash_trail` |
| `shard` | enamel splinters | `hurt` (player armour cracking) |
| `spores` | soft billowing spore cloud | `pop`, `dust` |
| `spray` | fine droplet spray | in the atlas, unused so far |

## Recipe changes
`kill` (two splat shapes, membrane pop, flung goo streaks), `hit`/`hit_big` (goo streaks, plasma accent, floor stain),
`hurt` (enamel shards), `pop` (spore cloud, bubbles), `dash_trail` (streak), `dust`, `pickup`, `adapt`, `charge_full`,
`splash`, `swing_burst`, `puddle_tick`.

## Not in this pass
Telegraphs and the swing smear are procedural meshes, unchanged. Hit flash, hitstop and shake belong to the hit-feedback work.
