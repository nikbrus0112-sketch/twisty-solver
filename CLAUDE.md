# Twisty Solver

Browser app: pick a twisty puzzle, turn/scramble it in 3D, press Solve, watch the solution play back.
TypeScript + Vite + three.js, tests with vitest. Node 22.

## Commands
- `npm run dev` — local app
- `npm test` — all unit tests (`npx vitest run src/engine` for one folder)
- `npm run typecheck`, `npm run build`
- `npx tsx scripts/bench.ts --mode human|fewest --shapes cube-3,pyraminx --n 100` — solver benchmark (exit 1 on any failure)

## Plan
`plan/PLAN.md` is the source of truth for what's done and next; each stage file holds phases with tests and evidence. Update the phase's status, criteria and Evidence in the stage file AND the status board in `PLAN.md` in the same commit.

## Engine API (src/engine, Stage 1, done — treat as stable)
- `makeShape(spec)` → `Puzzle` (cached). Specs: `cube-N` (2–10), `cuboid-AxBxC` (1–10 each), `pyraminx`, `skewb`, `megaminx`, plus `pyraminx-N` / `skewb-N` / `megaminx-N` for N = 2..10 layers (`SHAPE_SIZES`, `shapeSpec(family, size)`, `puzzle.def.size`). `CATALOG` lists picker entries. Bad specs throw user-readable errors.
- `Puzzle`: `stickers` (polygon, center, normal, color, face, piece), `pieces` (stickers, center, signature), `grips` (name, normal, order, perm, stickers, pieces), `gripByName`, `faceStickers`, `cuts`, `def.palette` (CSS colors), `def.family`, `def.dims`.
- `pieceSolid(puzzle, pieceId)` → convex polygons of the piece body (for rendering).
- `State` = `Uint16Array`, `state[position] = sticker id`. `solvedState`, `applyMove(s)`, `applyMoveInPlace`, `isSolved` (every face one color), `colors`.
- `Move = {grip, amount}`; amount 1 = one clockwise step seen from outside along the grip normal. `gripPerm`, `invertMove(s)`, `simplify`, `gripAxes`, `parseMoves`, `formatMove(s)`, `scramble(p, rng, len)`, `makeRng(seed)`.
- Cube grips: `R L U D F B` outer, `2R`, `3R`… inner slices from each side up to half, `M E S` middle slice on odd sizes (M follows L, E follows D, S follows F). Wide `Rw`/`3Rw` parse into atomic moves. Non-square cuboid faces have order 2 (half turns only).
- Pyraminx: `U L R B` (tip + middle layer, order 3) and tips `u l r b`. Skewb: `R U L B` fixed-corner turns. Megaminx: `U F R L BR BL D DR DL B DBR DBL`, order 5.
- Other layer counts use single slices named like cube layers (`U`, `2U`, `3U`…): Megaminx up to half, Pyraminx and Skewb up to N−1 from each corner. Their solver (both modes) is `src/solver/commutator/`.

## Solver API (src/solver/types.ts)
`Solver = (puzzle, state, opts?) => SolveResult` with `{mode, moves, stages: {label,start,end}[], optimal, ms}`. `getSolver(mode)` in `src/solver/index.ts`. Human solver lives in `src/solver/human/`, fewest-moves in `src/solver/fewest/`.

## Viewer API (src/view, src/ui, Stage 2)
- `window.__app` (set in `src/main.ts`): `puzzle`, `state` (settable; recolors), `setShape(spec)`, `queue(moves)`, `scramble()`, `reset()`, `isSolved()`, `busy`, `whenIdle()`, `setInputEnabled(on)`, `meshMatchesState()`, plus `animator`, `view`, `panel`.
- `Animator` (`src/view/animator.ts`): `enqueue(moves)`, `speed` (multiplier, `Infinity` = instant), `clear()`, `finish()`, `whenIdle()`, `onCommit(move)`, `onIdle()`.
- `panel.addSection(title, el)` adds a panel section (for Stage 5 solve controls).
- Smoke test: `npm run build && node scripts/smoke.mjs [2.1 2.2 2.3]`.

## Working in parallel
Several threads work on this repo at once, each on one stage. Commit straight to `main`, small commits, `git pull --rebase` before every push. Only edit files your stage owns (listed in its stage file / brief). Shared files (`package.json`, `CLAUDE.md`, `plan/PLAN.md`, `src/engine/*`) get minimal, additive edits; if the engine needs a change, keep it backward compatible and add a test.

## Commit authorship (Nik's standing rule)
Claude must never appear as a contributor. Never add `Co-Authored-By: Claude`, `Claude-Session` or any other Claude attribution to commits or PRs, and never commit under a Claude identity. Before committing, set the repo-local identity:
`git config user.name "nikbrus0112-sketch" && git config user.email "227448587+nikbrus0112-sketch@users.noreply.github.com"`
