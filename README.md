# Adapt or Die

3D web action roguelite: you are a white blood cell that kills germs, eats them for DNA and adapts. Test Jam 1, 17–18 Dec 2026.

A run is one generated level: a start chamber, three or four fights joined by corridors, dead ends with a cyst full of DNA, acid and spikes on the floor, and a boss chamber at the end with the Colony Colossus in it (two phases, a health bar; killing it wins the run). Doors close while a chamber's fight runs. `?seed=N` replays a level.

**Play (live):** https://mwp-admin.github.io/adapt-or-die/

Every push to `main` runs CI (typecheck + Vitest + build) and deploys to GitHub Pages. The build number and commit are shown bottom-right in-game; name them in bug reports.

## Dev

```sh
npm install
npm run dev        # local dev server
npm run typecheck  # tsc --noEmit (strict)
npm test           # Vitest
npm run build      # production build to dist/
```

Stack: Three.js + TypeScript (strict) + Vite. Content lives as JSON in `data/` (spec: `docs/DATA_FORMAT.md`).
