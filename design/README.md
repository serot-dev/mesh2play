# Design: Mesh2Play 0.5

This folder holds the design contract of Mesh2Play 0.5 while it is built. It is not released: the code today is 0.4. Spanish: [README.es.md](README.es.md).

| File | What it is |
|---|---|
| [architecture.md](architecture.md) · [architecture.es.md](architecture.es.md) | The architecture: Anchored Mesh, its five pieces, the six kinds of data, rooms, running the game, packages and phases |
| [roadmap.md](roadmap.md) · [roadmap.es.md](roadmap.es.md) | Everything left for 0.5 and what waits for 0.6, with what could go wrong in each part, and every 0.4 name with what becomes of it |
| [api/](api) | The public API as TypeScript declarations: `mesh2play`, and what `core`, `weave`, `verified`, `proof` and the hub add |

`npm run docs:check` checks it (`scripts/check-design.mjs`): the declarations compile under strict TypeScript, and every TypeScript block of the pages compiles against them. When 0.5 ships, the pages move into the documentation site and the packages replace `api/`.
