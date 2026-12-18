# STYLE: B1 Clean cel

Locked by the owner (theme pick B1, `art/themes/comic-v/b1/lineup.png`). Nobody changes this file without the owner. Every asset starts from the references in `art/ref/` plus the prefix below, never from text alone.

Pitch: a tiny armoured white blood cell in a bright comic book. Thin even black ink outlines, flat two-tone shading, saturated pink / cyan / yellow / toxic green on pink-magenta tissue, almost no halftone. It must read at 40 px tall from the top-down 3/4 camera.

Anchors: `art/ref/knight.png`, `germ_chaser.png`, `germ_spiker.png`, `boss.png`, `building.png`, `prop_crystal.png` (cropped from the B1 lineup), `room_floor.png`, `room_wall_door.png`, `town_tree.png`, `town_island.png` (cropped from the concept stills), `layout_today_room.png` (today's game camera and layout, for composition only, never for style). Full-scene targets: `art/concept/scene_room.png`, `scene_town.png`.

## Palette

| role | hex | use |
|---|---|---|
| ink | `#141018` | every outline, shadows, door voids |
| paper | `#F4F2EC` | knight armour, bone, highlights |
| knight blue | `#2E8FD0` | knight trim, shield |
| cell red | `#E0303C` | red cross, heart, danger, hit flash accents |
| tissue pink | `#E0508A` | room floor light tile, tissue props |
| tissue deep | `#B03070` | floor dark tile, inner walls |
| magenta | `#E0208C` | Colossus, walls rim, enemy accent |
| plasma yellow | `#FFEE3A` | sword, slash arcs, doors, gold, UI highlight |
| cyan | `#20B8E0` | spiker germs, ore, World Tree leaves, shield FX |
| toxic green | `#8FD43A` | chaser germs, acid, poison |
| vein purple | `#5A2A8A` | vein stripes, void rim, space background `#1A0F22` |

Rule: at most 5 hues in one scene. Grey (`#A0A0A0`) is the lineup background only, never in game.

## Material words (copy into every prompt)

"clean cel shaded", "flat two-tone shading", "thin even black ink outline", "solid flat colour fills", "bold saturated", "simple solid black cast shadow", "comic book".
Surfaces: flat colour per material, one shade step for the shadow side, one rim highlight. No gradients, no soft glow except the plasma-yellow door/portal edge, no noise, no painterly brush texture, no photographic detail, no wet specular. Halftone dots only as a light accent in the largest shadow areas (smoke, Colossus belly).

## Prompt prefix and negative list (copy-paste, never rewrite)

Prefix:

> Clean cel shaded comic book game art, flat two-tone shading, thin even black ink outline, solid flat colour fills, bold saturated palette of pink, magenta, cyan, plasma yellow and toxic green, simple solid black cast shadow, cute but slightly menacing, top-down 3/4 isometric game camera about 55 degrees, same art style as the reference image.

Negative (append to every prompt, as "avoid: ..."):

> avoid: photorealistic, 3D render, glossy wet jelly, translucent, soft gradients, painterly texture, noise, blur, thick sketchy lines, dark moody lighting, vignette, grey tones, text, letters, logos, HUD, UI, watermark.

Asset line goes after the prefix, e.g. "A toxic-green round spiky chaser germ with angry pink eyes and sharp teeth, A-pose front view, neutral grey background."

Tool: `fal-ai/nano-banana/edit` with the matching anchor as `image_urls[0]` (and the B1 lineup second for style), `num_images: 1`. If the first result drifts, edit the result again with "keep everything, change only X" instead of restarting. 2-3 tries per asset.

## Pose and framing rules

- Characters: A-pose, front 3/4 view, feet on a small black ellipse shadow, neutral grey background, full body in frame, nothing cropped.
- Germs: one readable silhouette each (round chaser, star spiker); one big eye or angry eyes + teeth. Same eye and teeth language on all germs.
- Props and buildings: 3/4 view from above at the game camera, whole object visible, same outline weight as characters.
- Meshy input: concept background flat grey, no cast ground shadow baked into the object, no text, no tiny details under 1/30 of the height (they vanish in 3D). Textures are flat colour: after Meshy, the render adds the ink outline (see style-render), so do not paint heavy outline detail into textures.

## Budgets (from `art/budgets.json`, enforced by `npm run art:check`)

| class | tris | size | texture | height |
|---|---|---|---|---|
| hero (knight) | 20k | 1.5 MB | 1024 | 1.7 m |
| boss (Colossus) | 20k | 1.5 MB | 1024 | 3.2 m |
| germ | 8k | 0.5 MB | 512 | 0.9 m |
| building | 10k | 0.8 MB | 1024 | 2.0 m |
| prop | 2k | 0.15 MB | 512 | 1.0 m |

VFX: 256 px cells, white on black, coloured in `data/tuning/particles.json` from the palette. Shapes are bold comic ones: star bursts, speed lines, ring pops, flat droplets.

## Audio bible

Tone words: **snappy, bouncy, comic, bright**. Hits are "thwack", "pop", "boing"; UI is a toy-xylophone / glass "tink"; pickups are a rising two-note chime; germs squeak and splat cartoon-style (never gory, never realistic wet). Boss: big rubbery boom plus a low comic growl. Music: upbeat chunky chip-funk with a bouncy bass, minor key for fights, major for the town; layers on the beat of the base.
Reference sounds already in the game that fit: the sword swing whoosh, the glassy DNA pickup chime, the UI click.
Loudness: mono, RMS -20 dBFS, peak limit 0.84, silence trimmed, each under 60 KB (`npm run art:audio`). Music loops are exempt from the size cap (`--loop`).

## Process

Concept sheet of a batch in one image, then the lead's check against this file, then 3D / anim / audio, then the `?lineup` contact sheet, then the owner's OK, then merge. Every fal call is one row in `art/manifest.json`.
