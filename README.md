# Adapt or Die

3D web action roguelite: you are a white blood cell that kills germs, eats them for DNA and adapts. Test Jam 1, 17–18 Dec 2026.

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

Stack: Three.js + TypeScript (strict) + Vite. Content lives as JSON in `data/` (see `DATA_FORMAT.md` in the team folder).
