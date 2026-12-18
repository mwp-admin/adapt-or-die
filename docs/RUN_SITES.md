# Run sites (body map)

Hover a body part on the map: it lights up and a small popup shows its name, a line about it, its ore and bosses. Click it and the screen goes into that region's own picture, with a biome panel at the side (general info, ore found there, threat, features, bosses). 4-6 run sites sit on the picture. A site is one run: hover it for a popup with **every** resource it has ore of (icon + name, no "?"), its boss and its size; **click it and the run starts** (no Go button, no click-then-button anywhere). Esc, right-click, the small arrow or the pad's B goes back to the body. Pad: D-pad moves the focus (same popup as hover), A enters, B backs out. On a touch screen the first tap on a site shows its popup, a second tap starts the run.

## Data
- `data/meta/incursions/<part>.json` → `sites` (all fields optional):
  - `count` `[min, max]` sites shown (max 6, the spots in the layout).
  - `resources` the pool a site draws from (default: the keys of `loot`).
  - `perSite` `[min, max]` resources per site (default `[2, 3]`).
  - `sizeSpread` a site is up to this many chambers smaller or bigger than the part's `level` (default 1).
  - `names` site names (shuffled; "Site A, B…" when they run out).
- `data/meta/incursions/<part>.json` → `blurb` (the popup's line) and `info` (paragraphs for the biome panel).
- `src/scenes/body_map.shapes.json`: `body.parts[<incursion id>]` = hover `shape`/`shapes` (ellipse or polygon, fractions 0..1 of `body_map.jpg`), `color`, optional `label`; `regions[<incursion id>]` = the region's close-up `image` and its site `sites` anchors (6+, slot i = site i), optional `crop` to show a window of the image while a region has no picture of its own.
- `src/scenes/body_map.layout.json`: fallbacks for an incursion with no entry: `spare` spots (small ellipses) and default `siteSlots`.

## Rules
- Sites are rolled the first time a part's map is opened, seeded (`siteSeed` in the save) and saved, so a reload shows the same ones.
- Every return to town from a run rerolls all sites (`Town.rerollSites`). Booting into the town and going back from the map to the town do not.
- First visit of a part with a `firstBoss`: its first site has that boss. Otherwise the boss is rolled from the part's unlocked pool.
- `runSetup(town, incursion, siteId)` carries the site's `resources`, `boss` and size into the run. Only the Colony Colossus fights until step 5 (`fightBoss`); other bosses show on the card.
- Save: `sites` + `siteSeed` have defaults, so older saves load with no sites (no version bump).

Code: `src/meta/sites.ts` (roll, seeded), `Town.sitesFor`, `src/ui/BodyMap.ts` (views, input), `src/ui/bodyMapModel.ts` (shapes, D-pad focus, popup placement; pure), `src/ui/IncursionCard.ts` (`partPopup`, `sitePopup`, `biomePanel`).
