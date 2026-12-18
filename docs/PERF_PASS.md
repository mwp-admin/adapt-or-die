# Character perf + load pass (polish P6)

No visual or gameplay change. The numbers come from `window.__perf` (`src/debug/perf.ts`): draw calls, triangles, frame times, skinned meshes, bones, shadow casters, and the GPU's program / geometry / texture counts. Headless software GL is slow (2-10 fps), so the counts are the figures to trust; frame times only compare runs of the same build on a quiet machine.

## What the numbers said
- Spawning a germ is cheap already (~1 ms): geometry, the rig's bake and the clips are shared between instances (`Model.ts`, `GermRig.ts` `prepared`). What each instance owns is a skeleton (its own pose) and materials (its own flash and tint). Those cannot be shared.
- The first frame a kind of germ is on screen cost 350-870 ms (software GL; a shader compile and a GPU upload): 9 new germ-body programs for the 6 germs.
- It came back every room: a program is freed when the last material using it is disposed, so once the last chaser of a room died the next room's first chaser compiled again.
- The GLBs were already meshopt + webp + quantized. The one big thing left was the knight's 2048 px texture (345 KB, 16 MB on the GPU with mips).

## What changed
| | before | now |
|---|---|---|
| Germ-body programs compiled when the first germs appear | 9 | 0 (the town draws each character once, off screen) |
| Compile on a later room's first germs | yes (all 9 again: 41 → 28 programs when the room cleared, back up next room) | no (the warmed bodies are kept, so their programs stay alive) |
| First frame waits for | every character GLB | the player and the held weapons; the germs and the boss load behind the town, and the gate to a run waits if they are not in yet (`SceneManager` ready gate) |
| `knight_3d.glb` | 785 KB, 2048 px | 557 KB, 1024 px (same mesh, skeleton and 23 clips; see `docs/shrink_glb_textures.mjs`) |
| Germs that cast a shadow | all | the player, a boss, and the 8 nearest germs (`scene.json` `renderer.shadowActors`) |

`?nopreload` turns the deferred load and the town warm-up off, to compare. `?oldknight`, `?oldgerms` and `?oldboss` work as before.

## Not done (needs the owner's call)
- A germ is ~12k triangles (the knight 14k) for something 60-100 px tall: a third of the busy room's main pass. A 50% simplify (meshopt, tiny error) would cut it, but it is a visible change to judge by eye, so it is not in this pass.
- With shadows on, the level's casters are most of the shadow pass (walls ~180k triangles, instanced dressing ~550k, drawn whole because an instanced mesh is culled as one object). That is level code, not characters.
- The VFX `basic` / `sprite` programs (telegraphs, particles, glows) still compile on first use; `Fx.warm` covers only some, and only with full effects on.
