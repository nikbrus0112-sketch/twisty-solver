# Stage 7 — Cubes up to 100×100×100

**End-user goal:** pick any cube up to 100×100×100 (and cuboids up to 100 per side), turn and scramble it smoothly, press Solve and watch or scrub through the solution.
**Owner:** big-cube thread. Files: `src/engine/fastcube.ts`, sparse moves in `src/engine/state.ts`, `src/view/bigmesh.ts`, animator/playback/input changes, `src/solver/huge/`.

## Phase 7.1 — Engine at 100 per side `[x]`
- Test: `npx vitest run src/engine` (fastcube.test.ts).
- Criteria: [x] fast builder matches the generic builder on 8 small shapes (stickers, pieces, signatures, every grip permutation) · [x] 100³ builds in under 1 s · [x] sparse moves equal full permutations · [x] 101 rejected.
- Evidence: 100³ = 60,000 stickers, 58,808 pieces, 300 grips, built in 0.44–0.56 s; 1,960-move scramble applied in 59 ms.

## Phase 7.2 — Rendering big cubes `[x]`
- Test: headless Chromium, setShape cube-100, scramble, animated slice turn, meshMatchesState.
- Criteria: [x] one instanced mesh for all stickers above 10 layers · [x] turning layer animates with split body slabs · [x] picking by ray/box for drags · [x] multi-digit layer keys (e.g. 1 2 R = 12R).
- Evidence: 100³ renders at ~9 ms/frame headless (software GL), mesh matches state after turns.

## Phase 7.3 — Big-cube solver `[x]`
- Test: `npx vitest run src/solver/huge`.
- Method: middle centers (odd), per-orbit wing parity fix, corners (+ middle edges) through two-phase, then pure 3-cycles (library from a 9×9×9 reference cube, renamed by layer role) for centers and wings.
- Criteria: [x] library covers all 4,048 3-cycles of each orbit kind · [x] 4–13 solved, 3 scrambles each · [x] 100³ solved and verified · [x] big cuboids give a clear "not supported yet" message.
- Evidence: 10×10 1,689 moves in ~10 ms (old fewest: 1,862 moves, 14.6 s); 20×20 ~7,100 moves; 50×50 ~44,700 moves in ~0.1 s; 100×100×100 ~180,500 moves in 0.3–1.3 s, all verified solved.

## Phase 7.4 — Playback of huge solutions `[x]`
- Test: headless e2e on cube-100: scramble, solve, seek end/middle, play at 1000×.
- Criteria: [x] playback stores checkpoints (64 MB cap) instead of a state per move · [x] commits apply in place and recolor only moved stickers · [x] speeds 100×, 300×, 1000× added.
- Evidence: 180,286-move solution: worker solve 941 ms, ready in 2.7 s total, seek to end 22 ms, mid 11 ms, ~1,800 moves/s at 1000×, mesh matches state.

## Phase 7.5 — Hands-on check on Nik's Mac `[x]`
- Test: Remote Control on Nik's Mac, run the app, 100³ scramble/solve/scrub, plus 12×12 live playback.
- Evidence (2026-12-19, Remote Control on Nik's Mac, Chrome with Metal GPU, commit 694b86c): npm test 192/192, build ok; 100³ appears in ~0.4 s, orbit and turns at 60 fps, solve 402 ms (1.15 s to shown), 180,296 moves, scrub ~30 ms, ends solved; 1000× playback 60 fps at ~4,500 moves/s; 12×12 solve 3 ms, 1× turns look right. Cosmetic: faint moiré on 100³ faces.

## Phase 7.6 — A UI that works at 100 per side `[x]`
- Test: `npm test`, `node scripts/smoke.mjs`, headless checks on cube-100 (screenshots near and far).
- Criteria: [x] no moiré on solved faces · [x] size slider, presets and exact number · [x] chosen or hovered layer outlined on the cube and the map · [x] head-on face views and close zoom · [x] flat map of all six faces · [x] long solves have stage chapters, plain-words next move, time left and "watch it all in 10 min … 30 s" · [x] speed changes apply during playback.
- Evidence: 211/211 unit tests; smoke all ok; cube-100 drag turns one 400-sticker slice with mesh matching state. Not yet checked on a real GPU.
- Real-GPU check (55adaa8, M5): 60 fps at 100³; found 30 s playback taking 39 s, a 1.6 s freeze when a solution appears, the playback bar covering the puzzle, and the layer box accepting numbers past the deepest layer. Fixed afterwards: text and colors redraw once per frame at high speed, checkpoints built in slices (longest task 1.15 s → 0.15 s headless), puzzle framed above the bar, layer box clamps, stage drop-down when there are many stages. Re-checked on the M5 at bee6147: 30 s preset 30.0 s at 60 fps, freeze 0.08 s. A last freeze with animation off (1.1 s) was fixed after that (0.2 s headless).
