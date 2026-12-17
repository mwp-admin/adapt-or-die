# Test Jam 1: workflow retro (facts only)

Written 17 Dec 04:20 against `main` @ 229395f/179dfe6. Gale and Kreso fill in the rest after the playtest.
Source for each row: `data/adaptations/*.json` plus the code that runs it.

## The 8 adaptations: JSON only, or code?

"Runtime" = the adaptation engine (`src/core/adapt`: rewrite / bind / mod / proc, tag matching, ranks, depth cap 2). It was written once and serves all 8 adaptations. The last column is what each adaptation needed **beyond** that.

| Adaptation | Kind | Content | New code beyond the runtime |
|---|---|---|---|
| Spore Shot | proc | JSON only | `projectile` effect (shared with Mitosis/Synapse/Infection/Spitter) |
| Mitosis | mod | JSON only | none (adds `count`/`spread` to the `projectile` effect's stats) |
| Synapse | mod | JSON only | `chain` stat in the `projectile` effect and `Transients` (redirect to nearest unhit germ) |
| Shockwave Rings | proc | JSON only | `ring` effect + `Transients` ring sim |
| Infection | proc | JSON only | `status` effect + `StatusComponent` (DoT); the `kill` event with a `target` tag filter |
| Cytokine Storm | mod + proc | JSON only | `damageSelf` effect; `proc` event for proc-on-proc (needed a `!drawback` tag match so it can't loop) |
| Pseudopod Lunge | rewrite | JSON only | **`lunge` tag behaviour is not registered in the game.** See "Gaps" |
| Charged Slam | rewrite | JSON only | **`charge` tag behaviour is not registered in the game.** See "Gaps" |

The count: **0 of 8** needed per-adaptation special cases in the runtime. **6 of 8** work end to end, and all use building blocks shared with the base kit: effects `projectile`, `ring`, `status`, `damageSelf`, and the `Transients` sim. The effects were written because the adaptations needed them, so "JSON only" means "no code once the effect type exists". A brand-new effect type is still code.

Covered by tests: `src/core/adapt/adaptations.test.ts` (runtime), `src/game/adaptations.test.ts` (grant/revoke/ranks of the real JSON), `tests/e2e/adapt-play.spec.ts` (grants all 8 through the panel and exercises inputs).

## Gaps found while writing this (not hidden)

- `registerTag` in the game only has `steer`, `gravity`, `face` and `velocity` (`src/game/tags/movement.ts`). `charge` (fills `vars.charge`) is registered only in a core test, and `lunge` is registered nowhere.
  - **Charged Slam:** the hold and the fall work (`velocity`), but `charge` never fills, so every slam uses `charge = 0` (radius 3, damage 20).
  - **Lunge:** granting it adds the tag to the swing states, but nothing reads it, so there is no lunge movement.
- Why the tests didn't catch it: the data validates, and a tag with no registered behaviour is a silent no-op by design (the skill loader only validates tag data when a schema is registered). The e2e only checks that inputs don't throw. Candidate fixes: fail at boot on a tag name with no behaviour (we already do this for effect types, 35af01d), and a test per adaptation that asserts its observable result.

## JSON to live: does hot reload work?

- **Dev server (`npm run dev`):** yes, without a page refresh. `dataHotReload()` in `vite.config.ts` catches a save of any `data/**/*.json`, reads it, and sends it over the Vite websocket to the debug panel (`src/debug/index.ts`). The panel validates it with the same zod loader as boot. If it is valid, the store changes and the game rebuilds from `store.onChange` (skills, character slots, movement stats; `live: true` in `main.ts`). If it is invalid, the old content is kept and the errors show in the panel's Data section and the console.
- **Panel editor:** the debug panel can also edit a file's JSON in the browser and apply it the same way.
- **Pages build:** no hot reload. The plugin is `apply: 'serve'` only; the deployed build reads the bundled JSON.
- **Not measured:** the seconds from saving to seeing the change. Not tested for adaptations already granted at rank N when the same file changes. What is covered by unit tests is in `src/debug/liveData.test.ts` and `src/game/reactions.test.ts`, which check the store and rebuild, not the whole round trip in a browser.

## Timeline from git (author time, 17 Dec)

| Time | What |
|---|---|
| 03:27 | repo created |
| 03:32 | scaffold + CI + Pages; all 8 adaptations and the player kit committed as JSON (data format v0.1) |
| 03:40 | core: ActionController, SkillAction, override stack, loader + validation |
| 03:51 | adaptation runtime (rewrite/bind/mod/proc, depth cap) |
| 03:54 | player wired to adaptations + slot input; Health/Reactions |
| 03:57 | all effect types registered at boot or fail (found by e2e: `damageSelf` was missing, Cytokine Storm threw) |
| 04:00 | real `projectile`, `hitbox`, `ring` |
| 04:07 | M3: DNA drops, pick 1 of 3, Systems HUD, proc feed |
| 04:13 | HP bar, death screen, restart (179dfe6) |

## What broke (so far)

- Cytokine Storm threw on first proc: `damageSelf` was a name in data with no effect registered (found by e2e, 35af01d). Fix: unknown effect type is now a boot error.
- Event feed buried the proc chain under `cast` lines (Gale's call, 229395f).
- Picks never appeared before waves existed because 3 chasers gave only 3 of 6 DNA (data fix, df98d8a).
- Charge/Lunge tag gap above.

## To fill in after the playtest

- What was slow.
- Which edits Gale made directly in JSON and how long each took to see.
- Whether any adaptation needed a code change after Kreso's playtest.
