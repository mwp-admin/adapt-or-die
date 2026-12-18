# Run sites (body map zoom)

Pick a body part on the map and the picture zooms into it. 4-6 run sites sit on the part. A site is one run: its card shows **every** resource it has ore of (icon + name, no "?"), its boss and its size. Go starts that run.

## Data
- `data/meta/incursions/<part>.json` → `sites` (all fields optional):
  - `count` `[min, max]` sites shown (max 6, the spots in the layout).
  - `resources` the pool a site draws from (default: the keys of `loot`).
  - `perSite` `[min, max]` resources per site (default `[2, 3]`).
  - `sizeSpread` a site is up to this many chambers smaller or bigger than the part's `level` (default 1).
  - `names` site names (shuffled; "Site A, B…" when they run out).
- `src/scenes/body_map.layout.json`: `zoom` (scale), `siteSlots` (where the sites sit on the zoomed picture, stage fractions).

## Rules
- Sites are rolled the first time a part's map is opened, seeded (`siteSeed` in the save) and saved, so a reload shows the same ones.
- Every return to town from a run rerolls all sites (`Town.rerollSites`). Booting into the town and going back from the map to the town do not.
- First visit of a part with a `firstBoss`: its first site has that boss. Otherwise the boss is rolled from the part's unlocked pool.
- `runSetup(town, incursion, siteId)` carries the site's `resources`, `boss` and size into the run. Only the Colony Colossus fights until step 5 (`fightBoss`); other bosses show on the card.
- Save: `sites` + `siteSeed` have defaults, so older saves load with no sites (no version bump).

Code: `src/meta/sites.ts` (roll, seeded), `Town.sitesFor`, `src/ui/BodyMap.ts` (zoom), `src/ui/IncursionCard.ts` (`siteCard`).
