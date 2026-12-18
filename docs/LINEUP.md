# ?lineup, contact sheets, audio reels

The review gates of the presentation overhaul: look and listen to a batch next to everything else before it goes in the game.

## ?lineup (debug scene)

`<site>/?lineup` shows every model the game uses side by side on a grey floor, in the game's light (`data/tuning/scene.json`, post
included, vignette and drifting life off) and from the game's camera (`data/tuning/camera.json`), true to scale. The knight stands in
the middle (gold label); a sheet without a knight of its own gets a `player (scale)` one. Characters play their idle clip and the
jelly/breathing pose; each label has the id, the size in metres and the triangle count (the numbers the budget check uses).

- `?type=germ,boss`: by type (`town`, `prop`, `boss`, `germ`, `weapon`, `knight`, `unused`)
- `?batch=germs`: by batch (`knight`, `germs`, `boss`, `town`, `props`, or 1-5 in the order of the presentation queue)
- `?id=chaser,brute`: by id. `?labels=0` hides the labels, `?fx` / `?lowfx` force the full or the cheap look (software rendering gets the cheap one)
- wheel zooms, drag pans

What is listed: every model the data uses (characters, held weapons, `town.layout.json`, `dressing.json` props, landmarks shown a second
time at landmark size) plus every `art/manifest.json` row with a `.glb` `file` that the game does not use yet (a new model: shown as it is
at its budget class, `class` also sets its type; its idle clip plays if it has one). The label carries the manifest `status`
(`concept` / `approved` / `in-game`), or `legacy` for a model from `art/legacy.json`. With a filter, GLBs in `public/models` that nothing
uses are listed as `unused` too (scaled to 1.8 m, it says so).

`window.__lineup` = `{ ready, items: [{id, type, batch, file, status, w, h, tris, error}], errors, triangles }`.
A model that fails to load stays on the sheet as a red wire box and is in `errors`.

Code: `src/lineup/` (`catalog.ts` what is listed and how it is filtered, `layout.ts` where it stands, `index.ts` the scene). `src/entry.ts` picks
this or the game by the query, so the lineup boots none of the game.

## Contact sheet

```
npm run build
npm run art:contact -- --batch germs        # art/contact/germs.png + germs.json (the numbers)
npm run art:contact -- --type boss,germ --name colossus_vs_germs
npm run art:contact                          # everything -> art/contact/all.png
```

1920x1080 by default (`--size`), full look on a real GPU (Metal on a Mac; `ART_GPU=swiftshader` forces software), `--url <page>` checks a
deployed build instead of dist/. It prints one line per model and exits 1 if a model failed to load or the console shows an error.

## Audio reel

```
npm run art:reel -- --group sfx                      # every file of public/sfx (or music, ambient)
npm run art:reel -- --sound swing,hit,kill           # sounds by id in data/tuning/sfx.json (every file each plays)
npm run art:reel -- --match '^(bloater|chaser)'      # files of public/sfx by name
npm run art:reel -- --batch germs                    # the audio rows of art/manifest.json with that batch
```

One mp3 in `art/contact/` with 0.3 s (`--gap`) of silence after each sound and a `.txt` beside it saying what starts when. Needs ffmpeg.
