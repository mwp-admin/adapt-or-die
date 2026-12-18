# Room variety (polish P7)

Looks only: the level generator, layouts, spawns, collision and gameplay numbers are as before. Everything is data in `data/tuning/dressing.json` (+ three room moods in `scene.json` `atmosphere.moods`).

## Room types
Each chamber has a type, the one its minimap icon shows (`src/world/level/roomLook.ts`): `start` (home), `combat` (germs), `chest` (a branch with a cyst), `antechamber` (the last fight on the path before the boss), `boss` (skull).

| type | landmark (one, on the back or a side wall) | dressing set | light |
|---|---|---|---|
| start | lymph-node pods with a warm core | fewer props, soft bubbles and membrane, no bone | warm, lifted |
| combat | ribbed muscle column | the base set | as before |
| chest | lipid-droplet nest | bubbles and membrane, golden glints | golden rim |
| antechamber | rib-bone arch (a gateway) | dense bone, polyps and vein clumps | dimmer, hot red rim |
| boss | pulsing tumour with glowing cracks | densest: bone, vein clumps | the existing boss mood |

The landmark GLBs (`public/models/level/lm_*.glb`) are fal nano-banana concepts → Meshy image-to-3d, simplified to 1 to 3k triangles, meshopt + 512 px webp (30 to 70 KB each). Each one also appears small (`size`) as dressing in its own room type, so the room is full of its kin.

## Tissue palettes
Three sets (`palettes`), taken by how far along the main path a chamber is (`section`, 0 entrance to 1 boss): `flesh` (as before), `liver` (from 0.34: browner, orange vein light), `bruise` (from 0.7: violet). A palette moves the floor colour, the capillary sheets, the walls (colour and vein light), the fog while you stand in it, the tint of every prop and the chance of each prop. Corridors blend the palettes of the two rooms they join (`paletteWeights`). The floor stays one plane: the palette is a vertex-colour multiplier on it.

## Cost
Props stay instanced, no collision. Per level: +about 5 draw calls and +36k triangles (350k to 386k in the start room). e2e (swiftshader, lowfx): frame time within the noise of main.

## Code
- `src/world/level/roomLook.ts`: room type, palette index and blend weights (pure, tested).
- `src/world/level/dressing.ts`: scatter takes the room type, palette and landmark into account.
- `src/world/level/roomPalette.ts`: the render-side colours; `LevelView` hands them to `Environment` (`FloorLayout.tintAt`/`veinTints`, `buildBox(..., look)`, `setLean`).
- `LevelView.enter(chamber)` replaces the boss-only mood switch in `main.ts`.

Before/after: `docs/shots/room-variety-before-after.jpg` (start, combat, chest, antechamber, boss; left main, right now), `docs/shots/room-variety-depth.jpg` (the palettes along one path).
