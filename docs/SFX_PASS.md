# SFX pass (polish phase)

Style: **wet and squishy for germs, crisp enamel whooshes for the player.** Recorded with
`fal-ai/elevenlabs/sound-effects/v2`, three takes per prompt, then run through `docs/sfx_pass_process.py`
(mono, peak-normalised to -3.5 dBFS, trimmed, capped in length, RMS about -20 dBFS where the peak allows, 64 kbps mp3).
Pitch jitter and volume jitter are data (`data/tuning/sfx.json`); no variant plays twice in a row.

## Event audit

| Event | Before | After |
|---|---|---|
| Sword swing (3 combo hits) | 3 variants | 3 new (ceramic whoosh) |
| Spear thrust / lunge / spin | 3 variants (shared with heavy at 0.8 pitch) | 3 new (bone-spear whoosh), heavy = same at 0.8 pitch |
| **Bow shot** (shot, charged, volley, harpoon) | **reused the germ `spit`** | 3 new twang + arrow whoosh (`bow_shot`) |
| **Bow draw** (charged arrow, wide volley) | **generic `windup`** | `bow_draw` (string creak) |
| Hit on a germ | 3 variants | 3 new, hits capped at 0.25 s |
| Heavy hit | the light hit at 0.8 pitch | 3 own recordings (`hit_heavy`) at 0.9 pitch |
| Germ dies | 4 variants, same for every germ | 3 new + 1 old; **brute and boss die with `kill_big`** (own voice, per character in data) |
| **Germ hurt** | **none** (only the blade's hit sound) | `germ_hurt` x3 (brute: `germ_hurt_big`, same takes at 0.7 pitch) when a hit does not kill |
| Dash | 1 file | 3 new |
| Player hurt | 1 file | 3 (old + 2 new enamel cracks) |
| DNA pickup | 1 file | 3 (old + 2 new droplet chimes), pitch still climbs with the combo |
| Germ spit / lobber / brute hurl | 1 file | 3 new |
| Ground slam (brute, boss, air/charged slam) | synth preset only | 2 recordings (`slam`), pitch set per skill |
| **Boss roar** (phase roar `colossus_burst`) | synth `windup` at 0.4 pitch | `boss_roar` x2 |
| **Footsteps** | **none** | `step` x4, every 1.15 m while walking (run and town); not while dashing, airborne or teleporting |
| **Town pad** | **none** | `pad_enter` when you step onto an entrance pad |
| **Town gate** | UI click | `door_open` |
| UI click | 1 file | 2 (old + new glassy click) |

Unchanged: wave start/clear, card appear/pick, adapt (safe/risky), meter full, windups per germ type, projectile impact, glob splat,
clink (resist), bloater pop, heartbeat, death, puddle sizzle, jump, bite (these keep their recordings or presets).
Still synth-only: `jump`, `bite`. Not covered yet (no hook in the game): a separate sound for each chamber door.

## Mix

All new files are at about -20 dBFS RMS or quieter (short transients such as hits, steps and clicks are peak-limited, so their RMS is lower; the
`volume` in the sample entry makes up for it). Peaks are at or below -3 dBFS before the mp3 encode, no clipping.
In-game level order (loudest first): boss roar 1.0, big kill 1.0, heavy hit 0.95, kill 0.9, slam 0.75, dash 0.75, bow 0.8, spit 0.7, germ hurt 0.5-0.6, pad 0.55, **footsteps 0.3**.

## Checks

- `npm test` (new: variant counts, every named file exists, footsteps cadence), `npm run build`.
- `tests/e2e/sfx-pass.spec.ts`: all 71 recorded files decode in Chromium, walking plays footsteps, a brute dies with `kill_big`.
- **Not done:** listening by ear. The takes were chosen and levelled by measurement only; please judge the balance (especially footsteps, the door and the bow draw, which came out quiet in the source).
