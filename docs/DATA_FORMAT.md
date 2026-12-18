# Data format v0.3

Owner: rex (Systems Lead). v0.1 03:45, v0.2 04:00 (ivy's adds), **v0.3 approved by Gale** (tap on press, hold interrupts the press's action; `data/` aligned in ef475fa). The validator in `src/core/content` is the source of truth; this file explains it.

Goal: Gale writes the player, germs, skills and the 8 adaptations as JSON; engineers only add building blocks (tag behaviours, effect types, AI brains). Every file is validated on load with `file › field: why`.

## 1. Files
```
data/characters/*.json    player + germs (same shape)
data/skills/*.json        every action: swings, jump, dash, slam, stagger, death, germ attacks
data/adaptations/*.json   rules: proc / mod / rewrite / bind
data/rooms/*.json         chamber templates: what a level's chambers are built from (section 11)
data/tuning/*.json        arena, level, packs, dna, camera, gen, sfx (each has its own schema)
data/config.json          global knobs: inputBuffer 0.12, procScale 0.5, procBudget 300, fixedHz 60, volume 0.6 (master volume of the sound effects, 0..1)
```
One object per file. `id` must equal the file name. Unknown fields are errors (catches typos).
**`extends`**: `{ "id": "swing_2", "extends": "swing_1", ... }` deep-merges onto the parent: objects merge by key, arrays merge by index (so `states[1].effects[0].damage` can be changed alone). No chains deeper than 3.

## 2. Values
Any number field accepts:
- a number: `10`
- an expression string: `"9 + 7*charge"` (vars: `charge` 0..1, `rank` 1..n, `fallHeight` m; ops `+ - * / ( )`, `min max clamp`). Parsed and checked on load, no `eval`.
- a per-rank array (adaptations only): `[0.3, 0.4, 0.5]` = rank 1, 2, 3.

## 3. Tags: one word, three uses
A **tag** is a lowercase word. It is used to:
1. **Describe** a skill/effect/character (`primary`, `melee`, `projectile`, `spore`, `germ`). Procs and mods find things by these.
2. **Drive behaviour** while a state runs, when the tag is a registered behaviour (`velocity`, `lunge`, `charge`, `invulnerable`...). These carry data.
3. **Mark status** on a character (`infected`, `burning`) for a time.

Tag query (used by `match`, `target`): array = all must be present; `"!x"` = must not. `["projectile", "!drawback"]`.

## 4. Character
```jsonc
// data/characters/player.json
{ "id": "player",
  "tags": ["player"],
  "team": "player",                     // who can hurt whom
  "input": "player",                    // or { "ai": "chaser", "attackRange": 2.2, "attackCooldown": 1.4 } (other keys = brain params)
  "model": { "shape": "blob", "color": "#f4f4ff", "radius": 0.6 },
  "stats": { "maxHp": 100, "moveSpeed": 8, "accel": 60, "decel": 50, "turnBoost": 1, "airControl": 0.6, "turnRate": 20,
             "gravity": 30, "fallGravityMul": 1.6, "coyoteTime": 0.08, "size": 1 },  // only maxHp + moveSpeed required; "turnBoost": accel multiplier at a 180° reversal (1 = none); "poise": 8 = hits with knockback <= 8 neither stagger nor push (big germs); "knockTime" 0.1 / "knockScale" 0.12 = a hit shoves knockback x knockScale metres over knockTime s, then stops
  "slots": {
    "jump":    { "tap": ["jump"] },
    "dash":    { "tap": ["dash"] },
    "primary": { "tap": ["swing_1", "swing_2", "swing_3"], "repeat": true,
                 "airTap": "air_slam", "holdTime": 0.2, "comboGrace": 0.15 }
  },
  "reactions": { "damaged": "stagger", "death": "die" },   // event -> skill
  "dna": 0,                                                   // germs: DNA dropped on death
  "dnaTags": [],                                              // what eating it teaches: offer weight x(1 + share x tuning/dna.json weightBoost) for adaptations with a matching `tags`
  "adaptations": [],                                          // start-owned (elite germs later)
  "resist": { "swing": 0.2, "proc": 1.5 } }                   // damage multiplier by attacking tag
```


**Models** (`model`, built by `src/game/render/Model.ts`): `body` is `{ kind: sphere|capsule|lobed, axes, lobes, noise: {amount, freq}, material: {kind: matte|membrane, opacity, sheen, clearcoat, rim: {color, power, strength}} }`. `noise` is seeded per spawn, so no two germs are the same. `parts` is a list of `{ part, color?, count?, size?, length?, at? }` with `part` one of `nucleus, tail, cilia, tentacles, pore, bubbles, bumps, shell, pseudopod`. Sizes and lengths are relative to the body radius. Animatable parts are named nodes inside the body group (`view.userData.squash`): `tail`, `cilia_N`, `tentacle_N`, `nucleus`, `pore`, `bubble_N`. Each sits at its attach point with identity rotation and the mesh hangs below it, so setting `rotation.x/y/z` by name pivots at the attach point. A new part is one builder in `PARTS` plus its name in `MODEL_PARTS` (schema.ts).
**Resist (weakness model):** `resist` maps a tag to a damage multiplier (<1 resists, >1 is a weakness). A hit's tags are its effect's type + the effect's `tags` + the skill's tags, or for a proc: `proc` + the adaptation id (so `swing`, `shockwave`, `projectile`, `ring`, `dash`, `proc`, `spore`...). The **largest** matching entry wins, so a weakness beats a resistance. `self` damage ignores it. The `damaged` event carries `mul`; a hit with `mul < 1` shows a grey "resist" number and plays the `resist` sfx event. See `data/characters/shelled.json`.
**Slots:** `tap` = combo list. Pressing again while the current step's state is `interruptible` (or within `comboGrace` after it ends) plays the next step; otherwise the combo resets. The last step gets the `finisher` tag automatically. **Tap always fires on press.** If the button is still held at `holdTime`, the slot's `hold` skill starts and **interrupts the action that press started**, whatever its state or priority (no `interruptible` needed). In the air, `air_slam` hangs for 0.2 s, then `charged_slam` takes over. `airTap` / `airHold` replace tap/hold while airborne (chosen at press time). Jump is tap-only.
**Repeat** (`"repeat": true`, grounded only): while the button stays down, the slot presses the tap combo again each time the running step reaches its `interruptible` window, so holding = keep attacking (combo loops). Attack rate is set by the skill states, not by click speed. A slot uses `hold` or `repeat`, not both (hold wins). The player has no ground hold now; `spin` stays in data for binds.
**Release** (`exitOn: release`) always means the button that started the action, with or without `hold` (variable jump height).
**Air variants** replace tap/hold when the slot defines any (no `airHold` = no hold in the air); `coyoteTime` counts as grounded. **Tick order:** input → `SlotController` → `ActionController` (so a release lands in the same tick).
**Input buffer:** if `tryStart` fails, the press is kept for `config.inputBuffer` (0.12 s) and retried every tick.

Stats are the character's **properties**: mods change them by name (§7).

## 5. Skill = states, each with tags and effects
```jsonc
// data/skills/swing_1.json
{ "id": "swing_1",
  "tags": ["primary", "melee"],        // what it is
  "priority": 0,                       // dash 1, stagger 5, death 10
  "cooldown": 0,
  "requires": ["grounded"],            // optional tag query vs the character's status tags
  "states": [
    { "name": "windup",  "duration": 0.06, "steer": 0.2, "face": "aim" },
    { "name": "strike",  "duration": 0.10, "steer": 0,
      "effects": [ { "type": "swing", "damage": 10, "radius": 2, "arc": 120, "knockback": 6 } ] },
    { "name": "recover", "duration": 0.20, "steer": 0.3, "interruptible": true } ] }
```
**State fields**
- `duration` (required, always a cap: nothing can run forever)
- `exitOn`: `["release", "landed", "hitWall", "hitTarget"]`, ends the state early
- `steer` 0..1 (how much move input still drives you; default 1), `gravity` multiplier (default 1), `face`: `aim | move | target | lock`
- `interruptible`: same-priority actions may cut in (combo window)
- `onInterrupt`: name of a state whose effects fire at once if another action takes over during this state, with the vars as they are (a bow's `draw` looses the arrow at the charge reached). Absent: the cut-short charge does nothing. Death and forced ends never fire it.
- `tags`: behaviour tags active in this state, with data: `{ "velocity": { "up": 9 }, "invulnerable": true }`
- `effects`: spawned when the state starts (or `"at": 0.05` seconds in)

**Built-in status tags** (ivy's Rigidbody keeps them on the TagSet): `grounded` (held for `coyoteTime` after leaving a ledge), `airborne`.
**`velocity` tag:** `{ forward?, up?, down?, dir?: "move"|"aim"|"facing"|"target", hold?: bool }`. No `hold` = one impulse at state start; `hold` = set every tick. `dir: "move"` falls back to facing.
`velocity` sets only the axes listed: `{ "up": 0, "forward": 0, "hold": true }` = hang in place.
**`passThrough` tag:** `true` = no collision with characters (dash goes through germs).
Germ wind-ups use a `vfx` effect (`flash_red`, `swell`).

Everything a state changes (steer, gravity, velocity mode, invulnerable) is **restored automatically in End** (finish, interrupt or death). Tag behaviours get `start/update/end` and must undo in `end`; the runtime enforces it with an override stack, not discipline.

**Air slam + charge example**
```jsonc
// data/skills/charged_slam.json
{ "id": "charged_slam", "tags": ["slam"], "priority": 0,
  "states": [
    { "name": "charge", "duration": 3, "exitOn": ["release"], "steer": 0.2, "gravity": 0.1,
      "tags": { "charge": { "fill": 0.6, "min": 0.2 } } },          // writes `charge`; release < min cancels
    { "name": "fall", "duration": 2, "exitOn": ["landed"], "steer": 0.4,
      "tags": { "velocity": { "down": 30, "hold": true } } },
    { "name": "impact", "duration": 0.15, "steer": 0,
      "effects": [
        { "type": "shockwave", "radius": "2 + 2*charge", "damage": "20 + 30*charge", "knockback": 8 },
        { "type": "shake", "amount": 0.4 }, { "type": "hitstop", "time": 0.08 } ] } ] }
```

## 6. Effects (what gets spawned)
`type` = a code building block. Every effect has **stats** that mods understand:
`damage count spread size speed range duration chain pierce bounce knockback homing radius arc`
plus `tags` (extra tags), `at` (seconds into the state, default 0), look fields `vfx` (name), `color`, `time`/`amount` (hitstop/shake), `status`/`dps` (status), and children `onHit` / `onExpire` (lists of effects; `onHit` is how a swing gets hitstop/shake only when it connects).

An effect's final tags = its `type` + its `tags` + the skill's tags (or, if spawned by a proc: `proc` + the adaptation id). Example: Spore Shot's spore has `projectile spore proc spore_shot`.

**`hitstop`** freezes the attacker and victim only (per character), never global time.

Starter types: `swing`, `hitbox`, `projectile`, `shockwave`, `ring`, `lob`, `zone`, `area`, `status` (adds a timed tag to the target, optional `dps`), `damageSelf`, `shake`, `hitstop`, `vfx`, `sfx`. `summon` (`who` = a character id, `count`, `radius`, `cap`: a boss calls its adds in a ring round itself, never within 2.5 m of an enemy; at most `cap` of its adds live at once and they die with it). `vfx: "telegraph"` takes a `shape`: `arc` (`radius`, `arc` degrees), `circle` (`radius`), `ring` (`inner`, `outer`: a danger band that fills outward) or `rect` (`length`, `width`: a lane); the size is the attack's real hit area. The look is `data/tuning/telegraph.json`, the drawing `src/game/render/Telegraph.ts`.

**`arc`** is an instant bolt from the trigger point to the NEAREST germ in `range` (default `data/tuning/arc.json` `range`), then on to the nearest germ it has not hit within `jumpRange`, `chain` times; `arcs` bolts leave at once, each to its own germ, and no germ is hit twice by one effect: `{ "type": "arc", "variant": "fire", "tags": ["zap"], "damage": 5, "chain": 2, "arcs": 1 }`. Every hit is a normal `hit` (and `kill`) with the effect's tags, so a rule `on: hit, match: ["arc"]` (or `["zap"]`) hangs another effect on it, and `onHit` children spawn per germ; a jump also emits `hop`. `variant` is a key of `data/tuning/arc.json` `variants` (lightning, fire, frost, toxic): its colour (the effect's own `color` wins), a sound, and the debuff each hit leaves (electrocuted, ablaze, frozen, poisoned: a key of `data/tuning/statuses.json`). The generated Zap card is an arc; its levels grow `damage`, `chain` and `arcs`.

**`lob`** throws a shot along an arc to a point on the floor and does nothing on the way: `{ "type": "lob", "time": 1.1, "arc": 3.2, "range": 14, "size": 0.45, "color": "#b6ff3a", "vfx": "lob_trail", "impactSfx": "glob_splat", "onGround": [ ... ] }`. It is `time` s in the air and rises `arc` m above the straight line (so gravity = 8 x arc / time²). It lands on the enemy nearest the aim line within `range` (a 60-degree cone), else `range` x 0.75 ahead, never closer than 1.5 m. `onGround` effects spawn at the landing point, through the normal pipeline (tags, procs, mods): a `shockwave` blast and a `zone` puddle, as in `data/skills/lob_acid.json` (the lobber germ) and `data/adaptations/acid_grenade.json` (the same JSON as a proc on `finisher`). The renderer draws a circle on the landing spot that fills as the shot comes down (red when the owner is hostile); `vfx` is a particle recipe trailing the shot.

**`look` and `impactFx`** on a `projectile` (feel only): `"look": "arrow"` draws the shot as a key of `data/tuning/weaponfx.json` `looks` (an arrow, or the weapon's own mesh for the harpoon) pointing along its flight, instead of the glowing ball. `"impactFx"` names the particle recipe where it ends; without it `weaponfx.json` `impact` is used (`recipe` on a hit, `minRecipe` when the range runs out).

**`data/tuning/weaponfx.json`** is the feel of the weapon in the hand (`src/game/render/WeaponFx.ts`). It never changes damage, timing or reach. `skills` is keyed by skill id, then by **state name**: `trail` + `windows` (`[state, from, to]` as shares of the state's duration) say when a trail records, from `trails` (`edge`: a ribbon between two points on the blade, `inner`/`outer` 0 = grip, 1 = tip; `tip`: a streak from the tip); `along` (m along the weapon's axis) and `push` (m along the aim) throw the weapon about, eased by `spring`; `glow` ramps an emissive wash over the state (or the hold charge) in `glowColor`; `hide` takes the weapon out of the hand; `nock` lays `count` arrows `spread` degrees apart on the string while its `state` runs; `emit` (recipe, at `emitAt` along the weapon) and `sfx` (preset) fire on the first frame of a state. `flourish` is the beat when keys 1/2/3 switch weapon (`sfx` is the sound hook). `recipes` are extra particle recipes, merged with those in `particles.json`.

**`data/tuning/interact.json`** is how the things you walk up to look and sound (`src/world/level/doorAnim.ts`, `LevelView.ts`, `render/DnaOrbs.ts`, `scenes/townFx.ts`). It never changes what a door, cyst, pad or orb does. `door`: the plug that shuts a chamber is two halves; it slams in over `closeTime` (flaring from `hot`, `closeFx` + `closeSfx` on the hit), and when the chamber is cleared it waits `openDelay` (the clear sting), turns `cool` over `turnTime`, then peels apart over `peelTime` (each half slides `slide` of its own length), with `openFx` and a strip of chevrons on the floor (`path`: seconds, brightness, metres) pointing out of the chamber. `chest`: the cyst swells `swellScale`x over `swell` seconds and flashes `flash` before it bursts (`burstFx`, `burstSfx`), `hitFx`/`hitSfx` on a chip, `core` the light round the sac. `launch`: loot flies out of the burst over `time` seconds in an arc `height` metres high (`landFx` where it lands). `orb`: a DNA orb grows in over `growTime`, has a `shadow` pool of light on the floor, and sparkles with `collectFx` where it is picked up. `pad`: a `ripple` always rising off a town pad, and a `column` of light, `enterFx` and `moteFx` (`moteRate` per second) while stood on. `build`: a town building bought up a level: `fx` bursts at it and `dustFx` puffs off the rubble, `sfx` plays (`denySfx` when the cost is short), and the new look pops in over `popTime` seconds from `popFrom` x its size, springing `overshoot` x past it. `gate`: the swirling membrane in the gate's arch (`width`, `height`, `y` centre; `inner`/`outer`/`rim` colours; `speed`, `opacity`) and the motes (`moteFx`, `moteRate`) it gives off. `recipes` are extra particle recipes, merged with those in `particles.json`. Every `*Fx` must name a recipe, every `*Sfx` a sound in `sfx.json`: the loader checks.

**`data/tuning/chain.json`** is the chained run (`src/game/chain.ts`). Killing a boss opens the bloodstream: the body map in the run, every part open, sites rolled fresh, with "Return home" as the way out; a site starts the next leg in its level. HP, adaptations, DNA progress, the weapon and the ore pouch come along (no healing between legs); the pouch is banked only when the player goes home, and a death keeps `keepOnDeath` of everything carried. Leg 1 is the plain numbers; each extra leg adds `germHp` / `germDamage` / `bossHp` / `bossDamage` (0.25 = +25% per leg, in a straight line) and `extraPacks` more germ packs in every fighting chamber (a full roll each, at most `extraPacksCap` extra in all). The texts: `mapTitle`, `mapSub` and `homeLabel` on the bloodstream card, `depthBanner` when a leg starts, `depthTag` on the run tag; `{depth}` is the leg's depth. The save keeps the best depth (`best.depth`).

**`data/tuning/ore.json`** is the ore in a run (`src/world/level/oreNodes.ts` places it, `src/game/ore/OrePouch.ts` runs it, `render/OreView.ts` and `OreDrops.ts` draw it). `place`: `perChamber` `{ start, combat, branch, boss, shop }` each `[min, max]` nodes (the boss chamber and the shop are `[0, 0]`), a node's `size` (m) and `hp` (swings to break), how far it keeps from a chamber's walls (`edge`) and from other nodes (`gap`), and `tries` spots rolled per node. `look`: the stand-in crystal (`spikes` `[min, max]`, `glow`, `pulseHz`, the `flash` on a hit, the rock `base`); a resource with a `model` is drawn with that GLB instead. `hitFx`/`breakFx`/`hitSfx`/`breakSfx`: recipes and sounds. `pickup`: the shard's `size`, `bobAmp`/`bobHz`, `spin`, how it is thrown out of a break (`launch` `time` s, `height` m, `spread` m), the `magnetRadius`/`pickupRadius` (m) and `magnetSpeed` (m/s), and the `collectFx`/`collectSfx`. Which resource a node holds comes from the run (`RunSetup.resources`); how many pickups it gives from the resource's own `drop` in `data/meta/resources/<id>.json` (`drop` `[min, max]`, `model` an optional `.glb`). A run's ore is banked when it ends: a win keeps all of it, a death keeps `keepOnDeath` of each resource (`data/meta/config.json`), rounded up. Enemies and bosses drop no resources.

**`data/tuning/dna.json`** is the DNA economy. DNA is a run currency, not an XP bar: germs and cysts drop orbs (`magnetRadius`, `magnetSpeed`, `pickupRadius`), the HUD shows the pouch as a counter, and it is spent at the Gene Shaper (the machine in the level's shop room: walk up, E, or X on a pad). `offer` `{ choices, maxRisky }` is the card pool (weapon-aware, uniform; no germ affects it). `shop` `{ prices, reroll, reach }`: a new adaptation costs `prices.root`, a rank-up `prices.levelUp` x the rank owned (`prices.chain` is reserved for chain cards), the first reroll of a level's stock costs `reroll.cost` and each further one `reroll.step` more, `reach` is how close (m) E must be. The shelf is made once per level and kept; a bought card stays on it as SOLD. The pouch carries across the legs of a chained run and is lost at home or on death. The first card of a run is free (3 cards, take one; not on later legs); `?nostarter` skips it, `?starter` asks for it in an `?autostart` / `?debug` run.

**Debuff statuses** (data/tuning/statuses.json): `{ "type": "status", "status": "frozen" }` (or `electrocuted`, `poisoned`, `ablaze`) takes its duration and dps from that file unless the effect sets its own. Frozen: slow ramps to nothing, then frozen solid (stunned); each repeat hit chills further (`slow.perHit`). Electrocuted: stun bursts (`stun`), each jumping to touching germs (`jump`). Poisoned: damage over time that stacks (`stacks`, no cap). Ablaze: damage over time that spreads to germs near it when it dies (`spreadOnDeath`). A stunned character (tag `stunned`) cannot move or cast. Every fresh application, including a jump or a spread, emits `apply` on the effect's owner (depth + 1 for a jump), and a kill of an affected germ matches `"target": ["poisoned"]` like Infection does. `look` names a recipe of data/tuning/particles.json that puffs on the germ while the status lasts.

**`zone`** is a patch of floor that works on whoever stands in it for `duration` s: `{ "type": "zone", "radius": 2.2, "duration": 4, "dps": 6, "slow": 0.55, "targets": "all", "playerDamageMul": 0.4, "status": "acid", "vfx": "splash", "sfx": "puddle_sizzle", "color": "#b6ff3a" }`. Each tick it refreshes a short `status` (a tag, default `acid`) with the `dps` (damage over time in half-second ticks, kills count for the owner) and a `slow` (x walk speed; dashes are not slowed; stacking puddles slow once). `targets: "all"` hits everyone alive, the owner too; `playerDamageMul` scales the dps on the player's team. `vfx` is the particle recipe played where it opens, `sfx` loops (re-triggered every 2.4 s). The decal is drawn by `src/game/render/Hazards.ts`. The same `slow` works on a plain `status` effect.

**`sfx`** plays a sound preset: `{ "type": "sfx", "sfx": "hit", "pitch": 1.2, "volume": 0.8 }` (`pitch` and `volume` take numbers or expressions, e.g. `"1.15 - 0.45*charge"`). As an `onHit` child it sounds only when the strike lands; use `pitch` per hit to climb a combo.

**Sounds** live in `data/tuning/sfx.json`: no audio files, every sound is synthesized. A preset is a list of `layers` (`wave` sine/square/sawtooth/triangle/noise, `freq` Hz or `[from, to]` sweep, optional `filter`, `attack`/`decay` seconds, `gain`, `delay`), plus `gain`, `pitch`, `jitter` (random pitch, +-fraction), `cooldown` (min seconds between plays) and `chain` (`{step, window, max}`: repeats within `window` s climb `step` semitones each, used by DNA pickups). `maxVoices` caps simultaneous sounds (the oldest is cut). `events` maps game events (`kill hurt playerDeath pickup meterFull cardPick waveStart waveClear`) to presets, so remapping a sound is a JSON edit. A new sound = a new preset + an `sfx` effect (or an event entry). Unknown preset names fail at load. M mutes (remembered); the AudioContext starts on the first click or key.

**Player hit feedback:** `tuning/hitfeel.json` `player` = `{hitstop, edge: {color, peak, time}}`: when the player takes a hit (not a `dot` or `self` cost) its cell freezes for `hitstop` s x hit weight (under `caps.hitstop`) and the screen edge flashes `color` from `peak` opacity over `time` s. `tuning/readability.json` `hitFlash.core` (+ `coreTime`) makes the knight's flash start in that colour (white) and settle into `color` (red); `lowHp.pulse` is how deep the vignette breathes on each heartbeat.

**Prompts** live in `data/tuning/prompts.json`: the one-time control prompts of a first run, and the controls the title card lists. `list` maps an id to `{scene, when, after, requires, done, text, kb, pad, life}`: it shows in `scene` (`any`, `run`, `town`) once every `when` condition (`always`, `fighting`, `hasSpecial`, `nearPad`) has held for `after` seconds and the prompts in `requires` have been shown; it completes when the player does the `done` action (`move`, `primary`, `dash`, `secondary`, `special`, `weapon`, `interact`) and leaves after `life` seconds if ignored. Doing the action first skips the prompt. `kb` / `pad` are the glyph names drawn for the keyboard and for a gamepad (whichever was used last; an empty list means it never shows for that device). Shown ids are kept in localStorage (`adapt-or-die/tips`); Settings → "Show tips again" clears them. `controls` is the title card's list of `{text, kb, pad}`. A new prompt is a JSON entry.

**Hints** live in `data/tuning/hints.json`: `list` maps an id to `{on, text, life, color}`. `on: "resisted"` fires on the first player hit in a run that meets a `resist` multiplier below 1; the tip floats over that germ for `life` seconds and does not show again until the run restarts. A new tip is a JSON entry.

## 7. Adaptations = rules
```jsonc
{ "id": "spore_shot", "name": "Spore Shot", "desc": "Primary attacks may fire a spore.",
  "kind": "proc", "risk": "safe", "maxRank": 3,
  "rules": [ ... ] }
```
Four rule kinds:

**proc**: when event X happens and filters pass, maybe spawn Y.
`{ "proc": { "on": "cast", "match": ["primary"], "target": ["infected"], "chance": 0.3, "cooldown": 0, "every": 3,
             "spawn": { effect }, "at": "self|target|event", "dir": "aim|facing|event|nearestEnemy" } }`
`match` = source tags of the event, `target` = tags on the hit/killed character, `min` = event numbers (`"min": { "fallHeight": 1 }`).

**Scope:** every rule only sees things **owned by the character that has the adaptation** (its skills, its effects, its procs, its events). A germ's `projectile` is never touched by your Mitosis.

**mod**: change named stats on everything whose tags match. Applies to effects (when spawned), procs (`chance`, `cooldown`, matched by `proc` + their spawn tags), and characters (`match: ["player"]`, any stat).
`{ "mod": { "match": ["projectile"], "add": { "count": 1, "spread": 15 }, "mul": { "damage": 1.2 } } }`
Order: base, + all adds, × all muls. `chance` clamps to 1.

**rewrite**: change skills that match.
`{ "rewrite": { "match": ["primary", "melee"], "states": "first|last|all|<name>",
                "addTags": { "lunge": { "speed": 18 } }, "addEffects": [ ... ], "addSkillTags": ["lunging"] } }`

**bind**: put a skill on a slot. `{ "bind": { "slot": "primary", "airHold": "charged_slam" } }`

**Events** (each carries source tags, target, position, direction, depth): `cast hit kill finisher chargeFull jump land dash damaged eat proc stateStart tick`, plus the ones a spawned effect emits with its own tags so a follow-up can hang on it: `impact` (a `lob` landed), `expire` (a `projectile` ended on range, a wall or a structure instead of a germ, or a `zone` closed; its `onExpire` children spawn there), `apply` (a `status` started, not a refresh; tags = the effect's + the status name), `hop` (a `chain` shot turned to the next germ, `target` = that germ). A germ killed by a status DoT gives a `kill` that also carries the applying effect's tags (depth 0, as before). Chains have no caps: no depth limit, no A -> B -> A block, no limit on live projectiles / rings / lobs. The one guard is `config.json` `procBudget`: at most that many procs fire per frame, the rest wait in a queue and fire next frame (nothing is dropped); `procScale` is the chance multiplier per hop.

**Stacking:** picking again = rank + 1 (per-rank arrays / `rank` var). Proc spawns carry `depth`; procs don't fire at depth ≥ 2; chances × 0.5 per depth (`procScale`, tunable in `data/config.json`). Owned skills are rebuilt as a pure function `base defs + adaptations`, so removing one (debug toggle) is always clean.

### Looks ("you become what you eat")

An adaptation may carry `look`: one entry or a list. The cell grows that part while it is owned (`src/game/render/CellLook.ts`).

```json
"look": { "part": "spikes", "color": "#ff4", "count": [4, 7, 10], "size": 1, "at": "around", "grow": 0.5 }
```

- `part`: `spikes`, `bumps`, `halo`, `tail`, `orbs` or `glow`. `color` is `#rgb`/`#rrggbb`. All other fields are optional.
- `count`, `size`: a number or a per-rank array (length = `maxRank`, checked by the loader). A plain number grows by `grow` per extra rank (size by 0.4 x `grow`).
- `at`: `around`, `front`, `back`, `top` (spikes, bumps). Halo, tail, orbs and glow wrap or trail the body and ignore it.
- Two looks of the same part nest (second halo is wider) and start at different angles (seeded from the adaptation id).
- Rolled adaptations: `tuning/gen.json` payloads and boosts each carry a `look`; a trigger's `look.at` decides the side ("dash" -> back, "swing" -> front); `riskyLook` is added to risky rolls. A bigger roll makes a bigger part.
- A new look is a JSON entry. A new kind of part is one builder in `PARTS` plus its name in `LOOK_PARTS` (`schema.ts`).

## 8. The 8 adaptations
The real files are in `data/adaptations/` (Gale). None of them needs adaptation-specific code: Lunge = rewrite, Charged Slam = bind + mod, Spore Shot / Shockwave Rings / Infection = procs, Mitosis / Synapse = mods, Cytokine Storm = mod + proc with a `drawback` tag.

## 9. Building blocks this needs (the only code)
- **Tag behaviours:** `velocity`, `lunge`, `charge`, `invulnerable`, `channel`. (ivy: velocity/lunge/charge feel; rex: registry + restore)
- **Effects:** `swing`, `projectile` (count/spread/chain/pierce), `shockwave`, `ring`, `status`, `damageSelf`, `shake`, `hitstop`. (ivy: look + feel; rex: stats + mods + events)
- **AI brains:** `chaser`, `spitter` (ivy). AI presses slots like a player.

## 10. Code API (TypeScript, for ivy + kai)
```ts
// content
loadContent(files: Record<string, unknown>): { content: Content; errors: ContentError[] }
interface ContentError { file: string; path: string; message: string }  // "states[1].duration: must be > 0"
content.reload(files)        // validates; on error keeps the old content and returns errors
content.onChange(cb)         // characters rebuild skills at the next action boundary

// runtime
class Character { tags: TagSet; events: Emitter; add(c: Component); get<T>(cls: Ctor<T>): T; update(dt) }
abstract class Component { onAdded(ch); update(dt); onRemoved() }   // updated in add order
ch.override(target, { field: value }): handle   // popped automatically in action End
// ivy's components (plain fields, read every tick, set only via override):
//   MoverComponent { steer: number; face: 'aim'|'move'|'lock' }
//   RigidbodyComponent { position; velocity; gravityScale: number; collide: boolean; grounded }
//   emits ch.events 'landed' | 'hitWall'  (used by state exitOn)
// InputComponent { axis('move'|'aim'): Vec2; down/held/up(button) }  button: jump|dash|primary|secondary|special
// Fixed 60 Hz tick: input → ActionController → Mover → Rigidbody integrate → collide/events
ActionController: tryStart(action): boolean; current; forceEnd(reason)
interface Action { priority; interruptible; start(); update(dt); end(reason: "finished"|"interrupted"|"death") }
registerTag(name, { schema, start, update, end })
registerEffect(type, { schema, stats, spawn(ctx, stats) })
bus.on(type | "*", cb); bus.emit(event)

// wiring a character (order matters: input -> slots -> actions)
const ad = new Adaptations({ store, def, registry, world });          // world: WorldQueries (position/aim/facing/nearestEnemy), ivy
ch.add(input); ch.add(ad);
ch.add(new SlotController({ input, source: ad, registry, spawn: ad.spawn }));
ch.add(new ActionController());
ad.grant('mitosis') // rank+1 (capped at maxRank), ad.revoke(id), ad.owned(), ad.rankOf(id), ad.stat('moveSpeed', 8)
// ad.skill(id) / ad.slot(name) = base + rewrites/binds, rebuilt on grant/revoke/hot reload; running actions keep their def.
// Reactions: `Reactions` component (after ActionController) maps character.reactions to skills. damaged -> normal priority rules (no stagger on the killing blow); death -> forced, adds tag `dead` (slots stop casting), emits `despawn` when the skill ends.

// effect types (ivy): registerEffect('projectile', { defaults: { count: 1, chain: 0 }, spawn(ctx, def) {...} })
//   defaults = stat values when the data omits them, so mods can add to them. Mods only touch stats an effect has (or defaults).
//   ctx.tags (final tags), ctx.depth, ctx.origin {pos, dir, target} (set for proc spawns; else use the owner's position/aim),
//   ctx.emit('hit', { target, pos }) -> owner's bus with the effect's tags + depth (this is what procs listen to),
//   ctx.spawn(childDef) for onHit/onExpire children (goes through mods too).
// events on ch.events: cast (skill, tags), finisher, landed{fallHeight} (-> land), hit/kill{target,pos,dir}, damaged, eat, chargeFull.
//   jump/dash/land/proc are derived by Adaptations. Always pass the effect's tags (ctx.emit does).

// debug panel (kai)
character.debug(): { action, state, stateTime, tags, adaptations: {id, rank}[] }
adapt.grant(ch, id) / adapt.revoke(ch, id) / adapt.list()
```

## Decisions (Gale, 17 Dec)
1. Tap fires on press; hold interrupts the press's own action. Charged Slam = primary held in the air.
2. Tag data and effects live on the **state**, not the skill (one skill can have two `velocity` phases).
3. Adaptations only touch what their owner owns (Mitosis never splits spitter blobs).

## GLB bodies (`character.model.glb`)

```json
"model": { "shape": "spiky", "color": "#b65cff", "radius": 0.6, "glb": { "file": "models/spitter.glb", "scale": 1, "yaw": 0, "offset": [0, 0, 0] }, "parts": [ ... ] }
```
- `file` is under `public/` (served at the site base). Meshopt + webp GLBs from pix's pipeline load as-is. All GLBs load before the first spawn; a file that fails to load is logged and the character keeps its procedural `body` + `parts` (so keep those as the fallback).
- Fit: the longest side of the GLB spans the body diameter (2 x `radius`), centred on the body. Then `scale` (multiplier), `yaw` (degrees about y; a GLB is expected to face +Z, and `yaw: -90` turns one that faces +X, which is what Tripo's germs do: put the model next to a +Z arrow to check), `offset` (in radii: right, up, forward). Optional `tint` (a colour multiplied into every material: one GLB reused for another germ), `opacity` (< 1 = translucent membrane) and `roughness`. Metalness is forced to 0.
- A GLB body has no procedural parts. Squash, lean, hurt, hit-flash (emissive + bodyTint on the textured material), death inflate, kill splat/gibs (use `model.color`) and CellLook adaptation parts work on it unchanged. Each actor gets its own materials; geometry is shared.
### Code-rigged germs (`glb.rig`)

Tripo's germs are single static meshes. `glb.rig` gives one a skeleton built in code (`src/game/render/GermRig.ts`) and keyframe clips written in the character's data, played through `ClipPlayer` like the knight's. The mesh keeps its texture and the wet-jelly look; the soft-body deform stays on as a light layer (`model.anim.jelly.germs.<id>` turns it down). `?oldgerms` drops every `rig` (and the `anim`/`clipNames` that go with it) to show the plain mesh.

```json
"glb": { "file": "models/chaser.glb", "yaw": -90, "clipNames": { "run": "move" },
  "rig": { "spine": 4, "jaw": { "length": 0.46, "width": 0.13 }, "mouth": { "size": 0.12 }, "tail": { "bones": 4, "length": 0.5 },
           "clips": { "bite_lunge": { "duration": 1.9, "tracks": { "jaw": { "mirror": true, "keys": [[0,0,0,0],[0.8,0,62,0],[0.86,0,-22,0]] } } } } } }
```
- The mesh is baked into the body frame once: turned by `yaw`, centred, longest side = 1, facing +Z. Rig sizes (`length`, `width`, `size`) are fractions of that side. `dir` is a direction from the body's centre; the part is rooted where that ray meets the mesh.
- `spine` bones run tail to head; each vertex follows the two joints it lies between (by position along Z). `lobes` (`from`, `to`: distance from the middle, in body lengths) lets the side lobes (fins, arms) follow a bone each; `pivot` `[y, z]` sets the joint (default: the middle of the lobe), so an arm swings from its shoulder. `piece` (`point`, `normal`, `feather`, `pivot`) gives a heavy piece (the lobber's mortar) a bone of its own: vertices on the far side of the plane, blended over `feather`, follow it, and swing about `pivot` (it wins over a lobe where they meet). `jaw` is two curved mandibles (the second mirrors `dir.x`), `mouth` a dark mouth in a lip ring, `tail` and `tentacles` are skinned tapered chains. Anything left out is not built.
- Clips: `duration`, `loop` (a looping clip's last key must equal its first) and `tracks` by group: `root`, `spine`, `lobes`, `piece`, `jaw`, `mouth`, `tail`, `tentacles`. A key is `[t, rx, ry, rz]` (degrees in the bone's own frame: +Z along the chain, +Y up, so `rx` nods the nose down, `ry` swings sideways, `rz` rolls) or `[t, rx, ry, rz, sx, sy, sz]` to scale the bone too. Keys are smoothed without overshoot. `lag` (s) makes each bone down a chain trail the one before it, `gain` multiplies the amplitude per bone, `phase` shifts each chain of the group (tentacle 0, 1, ...) by a fraction of the clip, `mirror` negates `ry`/`rz` on every second chain (the left mandible; for `lobes` it flares both arms outward, while `phase: 0.5` on a looping clip swings them in turn). Rotating an arm far drags the mesh where it touches the torso (one mesh, no cut), so keep arm swings modest and let the body carry the wind-up.
- Names: `idle` and `move` (ClipPlayer's `run`, via `clipNames`) loop; any other clip is named for the skill it plays for (`bite_lunge`, `spit`, `lob_acid`, `brute_smash`, `bloater_pop`, `stagger`, `die`; a character that dies by a skill, like the bloater, has that clip instead of `die`) and needs an entry in `tuning/clips.json` `states`. Author an attack clip at the skill's own time with its blow on the skill's hit time (the start of the state with the `swing`, `projectile` or `lob` effect) and put that time in `clips.json` `files.<glb>.<skill>.hit`: `fit` then keeps the clip's strike on the damage if the skill's timings are tuned. A test checks both.

### The combat HUD: ability bar, weapon slots, boss bar

- Weapon `hud` (`data/meta/weapons/*.json`): `{ "primary": {"icon": "sword", "name": "Slash"}, "secondary": {"icon": "slam", "name": "Slam"} }`, the LMB and RMB tiles of the ability bar (bottom centre; dash and the DNA special tile are fixed). `icon` is a key of `src/ui/icons.ts`. The bar reads the slots and cooldowns the player already has: a sweep and the seconds while a skill cools down (the longest of a slot's tap and hold skills), a flash when it is ready, a fill while a hold charges, pips for a combo's steps. It changes no numbers.
- The weapon slots (bottom-left; a column above the DNA bar on phone widths) list every weapon in `order`, the one in hand lit. The boss bar puts a notch where each later phase of the boss's data (`phases[].hpBelow`) begins.

### The 3D knight: clips, timings, held weapons

- `glb.handBone` (e.g. `"RightHand"`): the bone the equipped weapon's mesh is parented to (`src/game/render/HeldWeapon.ts`). A body whose file has no such bone shows no weapon (the old knight has its sword in the mesh).
- Weapon `held` (`data/meta/weapons/*.json`): `{ "file": "models/weapon_sword.glb", "pos": [x,y,z], "rot": [x,y,z], "scale": 1 }`. The weapon GLB has the grip at its origin, the tip along +Y, 1 unit = 1 m. `pos` is metres in the hand bone's axes, `rot` degrees in three's `YXZ` order (roll z, pitch x, yaw y). Picking a weapon (1/2/3) swaps the mesh. The meshes are generated by `docs/knight_weapons.mjs`.
- `tuning/clips.json` `files`: `glb.file` -> clip key -> `{ start, hit, end, speed }`, in the clip's own seconds, over the entry in `states`. The timings belong to the file because they are properties of its animations (another knight file has other clips). `start` skips the clip's slow wind-up, `hit` is the frame where the blow connects, `end` trims the clip (it freezes there). With `fit`, a clip that has a `hit` plays its run-up squeezed into the skill's time before its `swing` effect and the rest after it, so the blow lands when the damage does; skills and their durations are never changed. A skill with no `swing` effect (`dash`, `hurt`) just fits `start..end` into the skill time. Find a clip's `hit` by the peak speed of the hand bone (`docs/knight_merge.mjs` builds the merged file).
- Clips per weapon: every skill the knight plays has an entry in `states` (`spear_thrust_1`, `bow_shot`, `harpoon`, `heavy_slam`, `jump`...), whose `clip` names an animation of the file. The 8 service clips are the sword's swings, dash, hurt and die; the rest (spear thrusts, bow draw/shot/release, harpoon throw, jump, air, slam crouch/raise/dive/impact, weapon switch) are keyframed on the same skeleton by `docs/knight_clips.mjs` (poses in `docs/knight_poses.mjs`). A charged or multi-phase skill can have an entry per state, keyed `skill:state` (`bow_charged_arrow:draw` is the hold clip, played while the skill waits in its `draw` state); the plain `skill` entry is then the clip for the rest, `from` names the state it starts at (`"from": "loose"`) and `fit` / `hit` count from there. An entry with `overlay: true` (`weapon_switch`) has arm and spine tracks only and is laid over whatever plays (`ClipPlayer.cue`), so the legs keep running. A test checks that every attack of every weapon has an entry, that each clip is in the file, and that every state a skill waits in (`exitOn: release`) has its own.
- `character.altModels`: other bodies a character can wear, by name. `?oldknight` puts `altModels.oldknight` on the player, to compare two models; only the file in use is fetched.

**Particles** live in `data/tuning/particles.json`: an `atlas` (image under `public/`, `grid`, the cell `cells` names row-major from the top-left) and `recipes`, each a list of `layers`. A layer is one burst of soft additive sprites: `frame` (cell name, or a list to pick from), `count`, `life`, `size`/`sizeEnd` (metres), `speed` + `spread` (degrees around the hit direction; omit for all round), `lift`, `gravity`, `drag`, `rot`/`spin` (degrees), `stretch` (elongate along motion), `flat` (lies on the floor, for rings and splats), `radius`/`height` (where it starts), `delay`, and `color`/`alpha` stops over life (`"$"` = the colour the caller passes: germ body colour, adaptation colour). Any number can be a `[min, max]` pair. `capacity` caps live sprites; `lowfxCount` is the share of every count kept on `?lowfx`. A new look = a new recipe; the game asks for it by name (`hit hit_big hurt kill shockwave pop dash dash_trail dust pickup adapt charge_full`).

## 11. The level: chambers, packs, hazards
A run is one generated level (`src/world/level`), made fresh from a seed (`?seed=N` in the URL replays one). Nothing about it is in code.

**`data/rooms/*.json`: a chamber template.** `kind` `combat` or `boss`; `bounds` `{ halfX, halfZ }` (the floor, centred on the origin, x right, z down the screen, metres); `obstacles` (`x z w d h`, blocks); `spawns` `{ player, enemies: [{x,z}], boss? }` (germ spawn points; `player` is where the cell stands when this is the start chamber); `hazards` (max 4): `{ id, kind: "acid" | "spikes", x, z, w, d, damage, interval }`, the zone hurts `damage` when you step in and every `interval` s while you stay (an airborne cell is not touched); `chests` (max 2): `{ id, x, z, hp, size, loot: { dna } }`, a cyst that bursts into `loot.dna` DNA orbs after `hp` swings. Only dead-end chambers keep their chests. Keep hazards, chests and obstacles out of the 4.5 m in front of a wall's middle: the generator drops anything that touches a corridor mouth.

**`data/tuning/level.json`:** `chambers` `[min, max]` on the main path before the boss chamber (the start chamber counts), `branches` `[min, max]` dead ends, `rooms` (combat templates, picked at random per chamber, some mirrored), `bossRoom`, `shopRoom` (the template of the one Gene Shaper room: an extra dead end off the main path, never counted in `branches`, no germs or cysts; absent = no shop), `wall` `{ thickness, height, frontHeight }`, `corridor` `{ width, length }`, `door` (the plug that closes a chamber while its fight runs: `thickness height lockInset color glow`; `lockInset` = how far inside the chamber the player must be before the doors close), `hazard` (`acid` / `spikes` colours, `reach` = highest an airborne cell can be and still touch the floor), `chest` look. The generator walks a winding path start -> boss (never south), adds the dead ends, joins them with corridors, and re-rolls until every spawn point, cyst and the boss spawn is reachable from the start (`validateLevel`).

**`data/tuning/packs.json`:** the germ pack of every fighting chamber, rolled when the level is made. A pack is spent from a budget that rises linearly along the path (`budget.start` -> `budget.boss`; a dead end gets `branchMul` of its place's budget): germs are drawn by `weight` from `pool` while they fit (`cost`), stay under `cap`, and have appeared on the path (`from`, 0..1). `minGerms` / `maxGerms` bound the size; germ max HP scales up to `hpMulAtBoss` toward the boss. `spawnTell` is the seconds a ring shows on the floor before a germ appears; germs appear at least `minDist` from the player when a spawn point allows. Every pool key must be a character id.

**Flow:** walking well into a fighting chamber closes its doors and rings the pack onto the floor; the last germ dying opens the doors for good. Walking into the boss chamber shuts it behind you and wakes the boss (the incursion's `fightBoss`, else `colony_colossus`): its bar shows at the top, killing it is the win. Death or win shows the run recap (`data/tuning/deathcard.json`: `win`, `winDelay`, and `stats`, a list of `{id, label, value}` rows where `{time}` `{chambers}` `{total}` `{kills}` `{dna}` `{adaptations}` `{weapon}` are filled in), with a Retry button and, for a run started from the town, a Back to town button (`retryLabel`, `townLabel`; `hintKb` / `hintPad` is the line under them).

**`data/bosses/<id>.json`:** a boss is a normal character (`input: { "ai": "boss", "boss": "<id>" }`, its attacks in slots) plus this file: `{ id, character, name, phases: [{ id, hpBelow, enter?, speedMul, patterns: [{ slot, weight, minRange, maxRange, gap }] }] }`. The `boss` brain waits a beat, then repeatedly picks a pattern by `weight` among those whose `minRange..maxRange` holds the distance to the cell, presses its `slot`, and rests `gap` s after the action ends (the player's punish window); with none in range it walks in or backs off. A phase starts when HP falls below `hpBelow` (the first is 1, thresholds fall); `enter` is a slot pressed once on the change (give its skill a high `priority` and the `invulnerable` tag: it cuts in as a roar); `speedMul` scales `moveSpeed`. The loader checks the character exists, its input names this boss, and every slot is on it. The boss's own `ch.events` say `bossStart | bossHp | bossPhase | bossDead` `{ name, hp, max, phase }` for the bar (`src/ui/BossBar.ts`). Its adds die with it and count as neither kills nor DNA. `data/tuning/anim.json` `jelly.germs` needs an entry per germ, the boss included.


## 12. Resources (`data/meta/resources/<id>.json`)
One file per resource; the file name is the id. **A new resource = one new file and its icon, no code.** Costs (`buildings`, `blueprints`), run loot and `config.startResources` name resources by id, and the load fails (`unknown resource "x"`) when an id has no file.

```json
{ "id": "iron", "name": "Iron", "order": 4, "description": "…", "foundIn": "Liver and Lungs, in rust-red ore veins.",
  "icon": "icons/resources/iron.png", "model": "models/ore_iron.glb", "color": "#c0583a", "drop": [2, 3] }
```
- `description`, `foundIn`: the inventory tooltip (what it is, where it is found).
- `icon`: a `.png` under `public/` (128 px, transparent). A test checks the file exists.
- `model`: optional `.glb` under `public/` for the ore node in a run. Without it the node is a crystal tinted with `color`.
- `drop`: `[min, max]` pickups one ore node of this resource drops when broken (inclusive, min >= 1).
- `order`: optional place in the inventory grid, low first; otherwise by id.
- Save (v5): `resources` holds the counts and `discovered` lists the ids ever held. The inventory shows only discovered resources; a spent-down one stays at 0. `Town.discover(id)` marks a run pickup, `Town.discoveredResources()` lists them in order.

## 13. Gym perks (`data/meta/perks/<id>.json`)
The Gym offers one upgrade per run, picked in its panel (key, click, arrows / D-pad) and saved in the loadout (`loadout.perk`, like `loadout.weapon`). There are no per-upgrade purchases and no armor.

```json
{ "id": "vitality", "name": "Vitality", "text": "+30 max HP", "order": 1, "requires": "marrow_gym:1", "stat": "maxHp", "amount": 30 }
```
- `requires`: the Gym level that opens it (`building:level`). Each Gym level needs the same World Tree level (`requires` in `marrow_gym.json`).
- `stat`: `maxHp` (flat), `moveSpeed`, `attackSpeed`, `dnaGain` (fractions, 0.15 = +15%), `dashCharges` (flat, +1 = a second dash use; spent charges come back one cooldown each), `damageTaken` (a fraction, -0.2 = -20%, self damage is not cut).
- The run applies the pick when it begins (`src/game/perks.ts`) and takes it off at home; the HUD tag in the corner names it. `?perk=<id>` gives an `?autostart` / `?debug` run one.
- Save v6: `upgrades` and `loadout.armor` are gone (older saves drop them quietly).
