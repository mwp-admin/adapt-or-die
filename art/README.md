# art/

Everything the presentation pipeline needs. Budgets live in `budgets.json`, the asset list in `manifest.json`. CI runs `npm run art:check`.

| you have | run | result |
|---|---|---|
| a Meshy GLB | `npm run art:ingest -- in.glb --class germ --out public/models/germs/chaser.glb` | metres (class height), pivot at the feet, +Z forward, textures capped, simplified to the tri budget, meshopt + webp. Exit 1 and no file when still over budget |
| raw generated sounds | `npm run art:audio -- raw/hit.mp3 raw/boom.mp3 --out public/sfx` | mono mp3, silence trimmed, RMS -20 dBFS, limited, fade-out, under 60 KB (drops to 48/40/32 kbps, then fails) |
| a folder of white-on-black sprites (`<cell_name>.png`) | `npm run art:vfx -- raw/vfx --write-particles` | rebuilds `public/vfx/vfx_atlas_white.png` (256 px cells, new names appended, same names replaced, grid grows) and the `atlas` block of `data/tuning/particles.json` |
| anything | `npm run art:check` | manifest valid; every GLB in `public/models` and every sfx in `public/sfx` inside its budget |

Options: `ingest` takes `--height <m>` (override the class height), `--forward +z|-z|+x|-x` (which way the source model faces, default `+z`), `--no-simplify`, `--dry`. `audio` takes `--loop` (keep the whole clip, no trim/fade), `--max-seconds`, `--ogg`. `vfx` takes `--fresh` (ignore the existing atlas).
Audio needs `ffmpeg` on the PATH; the other tools are Node only.

## Model classes (`budgets.json`)

| class | tris | size | texture | height |
|---|---|---|---|---|
| hero (knight) | 20k | 1.5 MB | 1024 | 1.7 m |
| boss (Colossus) | 20k | 1.5 MB | 1024 | 3.2 m |
| germ | 8k | 0.5 MB | 512 | 0.9 m |
| building | 10k | 0.8 MB | 1024 | 2.0 m |
| prop | 2k | 0.15 MB | 512 | 1.0 m |

Heights are the default target for `ingest`; the game still scales per character in its data. Pick a class per asset, not per file name.

## Manifest

One row per asset in `manifest.json` (`art/tools/manifest.mjs` holds the schema; fields: `id`, `type`, `class` (models), `batch`, `model` (fal model), `prompt`, `refs`, `falRequestId`, `owner`, `status` = `concept` -> `approved` -> `in-game`, `file`, `notes`).
`approved` and `in-game` rows need an existing `file`; a model row's class sets its budget. A GLB in `public/models` that is neither in the manifest nor in `legacy.json` fails CI.

`legacy.json` freezes the models that predate the manifest at their current size: they may only get smaller (several are over today's class budgets, e.g. the 12k-tri germs). When one is replaced, delete its entry; after shrinking one, `node art/tools/art_check.mjs --freeze-legacy` rewrites the file.

## Looking at a batch

`?lineup` (every model side by side, the knight for scale), `npm run art:contact -- --batch germs` (a picture of it to `art/contact/`) and `npm run art:reel -- --group sfx` (sounds in one mp3): see `docs/LINEUP.md`.
