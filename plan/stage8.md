# Stage 8 — Pyraminx, Skewb and Megaminx with 2–10 layers

**End-user goal:** pick 2 to 10 layers for the Pyraminx, Skewb or Megaminx, turn and scramble it, and press Solve.
**Owner:** shape-sizes thread. Files: `src/engine/shapes/{sizes,pyraminx,skewb,megaminx,evenMegaminx}.ts`, `src/solver/commutator/`. The size picker is in `src/ui` (UI thread).

## Phase 8.1 — Engine and view `[x]`
- Test: `npx vitest run src/solver/commutator src/engine`; headless Chromium screenshots at rest and mid-turn.
- Criteria: [x] `pyraminx-N`, `skewb-N`, `megaminx-N` for N = 2..10, plain names unchanged · [x] every turn is a sticker permutation · [x] mesh matches state.
- Evidence: all 27 build in under 0.1 s each; largest Megaminx 1500 stickers, Skewb 1086, Pyraminx 400. 8 of them checked on screen with no console errors.

## Phase 8.2 — Solver `[x]`
- Test: `npx vitest run src/solver/commutator` (every family and size, both modes).
- Method: twist pieces that never move; search the few types with no lone 3-cycle (Skewb corners and centers, some Pyraminx face centers); pure 3-cycles for the rest. Default sizes keep their old solvers.
- Criteria: [x] every size solves in both modes · [x] solve time under 5 s.
- Evidence (container): slowest Megaminx 10 at 2.6 s with about 8,500 moves; Skewb 10 1.6 s / 4,400; Pyraminx 10 0.4 s / 1,200.

## Phase 8.3 — Size picker `[x]`
- Test: `node scripts/smoke.mjs`; headless pick of each family at 10 layers, scramble, solve.
- Criteria: [x] a layer slider appears for the picked shape · [x] 10-layer Pyraminx, Skewb and Megaminx build and solve from the UI.
- Evidence: smoke all ok; solved 1,090 / 4,371 / 8,379 moves, no console errors.
