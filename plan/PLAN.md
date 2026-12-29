# Twisty Solver — Execution Plan

**Created:** 2026-12-18   **Last updated:** 2026-12-29
**Plan owner:** Claude (executes) · Nik (approves HUMAN-INTERRUPTED checks)

## Project goal
A browser app where you pick a twisty puzzle (2×2 up to big NxN cubes, any cuboid like 2×3×4 via custom dimensions, Pyraminx, Skewb, Megaminx), see it in 3D, turn and scramble it, then press Solve. The computer finds a solution and plays it back move by move, live, with a speed slider. A toggle picks between a human-style method (each stage labeled) and a fewest-moves solve. Done means every listed shape scrambles and solves reliably in the browser, and the code lives in a GitHub repo that's easy to keep building on.

## Assumptions and constraints
- Stack: TypeScript + Vite + three.js, tests with vitest, Node 22 (assumed).
- One generic geometry engine: every puzzle is a polyhedron cut by planes; stickers come from clipping faces, moves are sticker permutations. Shapes are data, not separate code paths (assumed).
- Cuboids: a face whose two side lengths differ only turns 180° (standard cuboid rules).
- "Fewest moves" is truly optimal only where that's feasible (2×2, Pyraminx, Skewb); 3×3 uses Kociemba two-phase (near-optimal, ~20 moves); big cubes, cuboids and Megaminx get a best-effort shortened solve, and the UI says so (assumed).
- Solving runs in a Web Worker so the page never freezes (assumed).
- Repo: `nikbrus0112-sketch/twisty-solver`, private.
- Parallel work: see "Working in parallel" in `CLAUDE.md`.

## Stage table

| Stage | End-user goal | Testing layer | Depends on | Phases |
|---|---|---|---|---|
| 1 | Every puzzle shape exists as a correct, turnable model (proven by tests) | AUTONOMOUS | — | 4 |
| 2 | Open the app, pick any shape or custom size, see it in 3D, turn and scramble it | HUMAN-INTERRUPTED (2.4) | 1 | 4 |
| 3 | Any scrambled puzzle can be solved with a human-style, stage-labeled method | AUTONOMOUS | 1 | 4 |
| 4 | Fewest-moves toggle gives much shorter solutions | AUTONOMOUS | 1, 3 | 4 |
| 5 | Press Solve and watch it solve live, with speed, pause, step and stage labels | HUMAN-INTERRUPTED (5.4) | 2, 3, 4 | 4 |
| 6 | Polished, documented, pushed to GitHub, easy to run | HUMAN-INTERRUPTED (6.3) | 5 | 3 |
| 7 | Cubes up to 100×100×100: build, render, turn, solve, play back | HUMAN-INTERRUPTED (7.5) | 1–6 | 6 |
| 8 | Pyraminx, Skewb and Megaminx with 2–10 layers | AUTONOMOUS | 1–5 | 3 |

## Status board

Tokens: `[ ]` not started · `[~]` in progress · `[x]` done · `[!]` blocked

| Phase | Status | Evidence / note |
|---|---|---|
| 1.1 | [x] | engine tests 79/79, see stage1.md |
| 1.2 | [x] | engine tests 79/79, see stage1.md |
| 1.3 | [x] | engine tests 79/79, see stage1.md |
| 1.4 | [x] | engine tests 79/79, see stage1.md |
| 2.1 | [x] | smoke 2.1 ok, 0 console errors, see stage2.md |
| 2.2 | [x] | all 15 shapes + custom 2×3×5 + bad input ok |
| 2.3 | [x] | sexy-move identity, scramble, mesh/state match ok |
| 2.4 | [x] | run on Nik's Mac via Remote Control at his request; 4 issues fixed, see stage2.md |
| 3.1 | [x] | stage plans, tests pass, see stage3.md |
| 3.2 | [x] | macro library < 2 s per shape, see stage3.md |
| 3.3 | [x] | 200/200 on 2x2/3x3/Pyraminx/Skewb, 3x3 avg 93 moves |
| 3.4 | [x] | 50/50 on 4x4/5x5/7x7/2x3x4/3x3x5/Megaminx; 3x4x5, 2x5x7 now solve; 4x5x6 slow, 4/5 |
| 4.1 | [x] | optimal 2x2/Pyraminx/Skewb, bench 100/100, see stage4.md |
| 4.2 | [x] | 3x3 two-phase avg 20.1, max 22, see stage4.md |
| 4.3 | [x] | 4x4 0.52, 5x5 0.56, 2x3x4 0.67 of human; Megaminx = human (Nik's call), see stage4.md |
| 4.4 | [x] | worker + client, vitest 67/67, browser-checked |
| 4.5 | [x] | 100× speed work: 5×5 97×, 7–10 141–766× warm, 3×3 8×, see bench/RESULTS.md |
| 4.6 | [x] | round 2 + graph: Megaminx 98×, 10-layer shapes 4–7×, big cubes ~2×, see bench/v2/RESULTS.md |
| 5.1 | [x] | playback unit tests 7/7 |
| 5.2 | [x] | smoke: move list matches solver output |
| 5.3 | [x] | smoke 5: both modes × 5 shapes solved |
| 5.4 | [x] | checked on Nik's Mac via Remote Control; 4 issues fixed |
| 6.1 | [x] | README + CI green |
| 6.2 | [x] | 10×10 16.7 ms/frame, progress shown |
| 6.3 | [x] | fresh clone on Nik's Mac ran first try |
| 6.4 | [x] | UI rework: smoke all ok, checked on Nik's Mac, see stage6.md |
| 7.1 | [x] | 100³ builds in ~0.5 s, fast builder = generic on small shapes, see stage7.md |
| 7.2 | [x] | instanced renderer, ~9 ms/frame for 100³ headless |
| 7.3 | [x] | big-cube solver: 100³ in ~1 s, ~180k moves, verified |
| 7.4 | [x] | 180k-move playback: seek 22 ms, 1000× speed |
| 7.5 | [x] | checked on Nik's Mac: 60 fps, 100³ solve 0.4 s, 1000× smooth |
| 7.6 | [x] | big-cube UI: face views, zoom, flat map, layer outline, chapters; smoke all ok, see stage7.md |
| 8.1 | [x] | sizes 2–10 build, turn and render, see stage8.md |
| 8.2 | [x] | every size solves in both modes, see stage8.md |
| 8.3 | [x] | size picker in the UI, smoke all ok, see stage8.md |

**Current phase:** none, all stages done
**Waiting on human:** none

## Human checkpoints
- Phase 2.4: Nik runs `npm run dev`, tries each shape + a custom size, turns and scrambles → reports anything that looks or feels wrong
- Phase 5.4: Nik scrambles several shapes, solves in both modes at several speeds → reports whether playback is clear and smooth (Nik prefers Claude does these checks itself over Remote Control on his Mac)
- Phase 6.3: Nik clones the repo fresh and follows the README → reports it ran first try

## Conventions
- Stage files: `stage<N>.md`, one per stage, never renumbered.
- Phase IDs: `<stage>.<phase>`, never reused.
- A phase is `[x]` only when its test passed AND every completion criterion is ticked AND evidence is recorded in the stage file.
- Status board here is updated in the same turn as any stage-file status change.

## Revision log
| Date | Change | Reason |
|---|---|---|
| 2026-12-18 | Plan created | — |
| 2026-12-18 | Stages 2, 3 and 4 run as parallel threads after Stage 1; shared solver API stubbed in `src/solver/` and bench in `scripts/bench.ts`; Stage 4.3 waits for Stage 3 | Nik asked to split stages across threads |
| 2026-12-19 | Stage 7 added: cubes up to 100 per side | Nik asked for 100³ |
| 2026-12-19 | Big-cube human method relabeled into 3x3 stage names; all-half-turn cuboids (3x4x5 etc.) fixed | Stage 5 hands-on check |

| 2026-12-29 | Stage 8 added: 2–10 layers for Pyraminx, Skewb, Megaminx | Nik asked for bigger versions of the other shapes |

## Tombstones
