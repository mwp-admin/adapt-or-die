# Audio pass 2 (polish P8)

Sounds for everything added since the first pass (the new knight clips, the germ tells, spawns and deaths), a quiet bed under every room, and a mix pass.
No gameplay numbers changed. Every sound is data (`data/tuning/sfx.json` `samples`, `data/tuning/music.json` `beds`, the skills' `sfx` effects).
Recorded with `fal-ai/elevenlabs/sound-effects/v2` (2 to 4 takes per prompt, unusable ones dropped and regenerated) and `fal-ai/stable-audio-25` (the beds),
processed by `docs/audio2_process.py` (same chain as pass 1: mono, peak -3.5 dBFS, RMS about -20 dBFS, length capped to the beat it belongs to, 64 kbps mp3).

## New and changed sounds

| Event | Before | After |
|---|---|---|
| Spear thrust 1/2 | `swing` (the ceramic whoosh) | `spear_stab` x3 (whoosh into a dry stab) |
| Spear lunge (finisher) | `windup` + `swing_heavy` | `spear_charge` (short, pitched up) into `spear_finisher` x2 (heavy pierce) |
| Spear charged thrust | `windup` + `swing_heavy` | `spear_charge` x2 (rising scrape over the whole charge) into `spear_finisher` |
| Harpoon | nothing on the nock, `bow_shot` at 0.8 | `bow_nock` low, `harpoon` x2 (rope crack + whoosh) |
| Bow shot | the release only | `bow_nock` x3 on the draw, `bow_shot` on the release |
| Bow charged arrow | `bow_draw` (1 file), `bow_shot` | `bow_draw` x3, `bow_release` x2 (heavier snap) |
| Volley / wide volley | `bow_shot` | `bow_nock` + `volley` x2 (several arrows) |
| Spin | `swing_heavy` | `spin` x3 (circular sweep) |
| Sword heavy slam | `windup` at 0.7, no impact sound of its own | `slam_charge` x2, `plunge` on the fall, `slam` on the impact |
| Charged slam / air slam | the impact only | + `slam_charge` (charge), `plunge` (fall) |
| Jump | one synth blip | `jump` x3 |
| Landing (new) | none | `land` x3, scaled by the fall; not when a slam lands |
| Weapon switch | `clink` pitched up | `weapon_switch` x3 (blade shing + clack) |
| Germ spawn (new) | none | `spawn` x3 (wet pop), `spawn_big` x2 for the brute |
| Spit / lob / brute hurl tell | the generic `windup` | `windup_spit` x3, `windup_lob` x3 (the brute's at 0.7 pitch) |
| Chaser bite, brute smash, bloater swell, charge tells | 1 recording each | 3 or 4 each |
| Colossus tells (ram, smash, spray, stomp) | the generic `windup` | `windup_boss` x3, pitched per attack to fit the tell |
| Germ deaths | one `kill` for all | chaser `die_chaser`, spitter `die_spitter`, lobber the same at 0.8, shelled `die_shell` (x3 each); brute `kill_big` (now 3) |
| Colossus death | `kill_big` | `boss_die` x2 (2 s) |
| Frequent one-offs with 1 or 2 files | `clink`, `proj_impact`, `lob`, `glob_splat`, `bloater_pop`, `ui_click`, `slam` | 3 each |

Every frequent sound now has 3 or more variants (a unit test holds the list), never the same one twice in a row, with pitch and volume jitter from the data.

## Room beds

Seven loops of 12 s (ogg + mp3, 54 to 80 KB each, `public/ambient/`), faded in and out on the `ambient` bus by the chamber the player stands in
(`LevelView.roomOf` hands the room type and palette id to `Soundscape`). A bed of the chamber's **tissue palette** (depth) plays under a bed of its **room type**.

| Bed | Plays in | Character |
|---|---|---|
| `bed_flesh` | the first third of the path | soft blood flow, a far muffled heartbeat |
| `bed_liver` | the middle | thick bubbling, a deep warm drone |
| `bed_bruise` | the last third | cold, hollow, sparse drips |
| `bed_start` | the start room | warm airy hum, slow breathing |
| `bed_chest` | cyst rooms | faint glassy droplets over water |
| `bed_ante` | the room before the boss | low dread, a distant slow pound |
| `bed_boss` | the boss chamber | deep pulsing sub throb |

Combat rooms take the palette bed alone. The town has none (its theme is the bed). When a bed is running the synth blood flow stops (the recording has its own); the low-health heartbeat is untouched.
Beds are about 5 dB under the music at rest. Walking between rooms crossfades over 2 s; a bed that has been silent for a while stops and starts from its top next time.

## Mix

- **Ducking**: a sample with `duck` dips the music and the bed while it plays (`data/tuning/sfx.json`). Boss roar: music to 30 %, bed to 45 %, 1.1 s hold, 1 s back. Boss death: 25 % / 35 %, 1.6 s hold. Big kill: 70 % for a beat. Wave start/clear, adapt: a light 85 % dip. Sound effects are never ducked. The dip is quick (0.06 to 0.1 s); the way back follows the sample's `release`.
- **No clipping**: the master chain is now a faster compressor (-12 dB threshold, 16:1, 2 ms attack) into a soft clipper that rounds anything above 78 % of full scale and cannot pass 97 %. Voice caps are unchanged (12 sfx, 32 music, 6 ambient).
- **Measured**: headless Chromium with a real AudioContext and an analyser on the output. 10 germs on screen and 6 of the loudest sounds fired every 30 ms for 4 s (the voice cap held at 12): peak 0.77 of full scale, no frame above 0.985. `tests/e2e/audio-2.spec.ts` keeps a version of it (< 0.975).
- Debug: `__game.sfx.level()` is the current output peak, `__game.music()` lists the running tracks, beds and the music duck.

## Not done / limits

- **Not listened to.** I can't hear. Takes were picked by measurement (level envelope, length, no near-silent files) and the mix was set by loudness arithmetic and the peak meter. The ear-check list in the PR is the real test.
- Beds are plain 12 s loops with a baked 2 s crossfade. On a browser that plays the mp3 (no opus) there can be a very short dip at the wrap (mp3 padding).
- Some tells are one burst, not a build (the model returns a click for very short prompts): the bite tells were regenerated as longer takes. The colossus tells are pitched to fit their windows.
- Skills that don't exist as clips yet have no sound (nothing in the data names them).

## Redo

`python3 docs/audio2_process.py <sfx raw dir> <bed raw dir>` (needs numpy, soundfile, ffmpeg). Raw names are in the script's `MAP`.
