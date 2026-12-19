# Stage 3: Human-method solver with labeled stages

**Status:** [x]   **Depends on:** 1   **Phases:** 4

## End-user goal
Any scrambled puzzle can be solved by a human-style method: pieces get solved in stages a person would recognize (e.g. cross → first layer → middle layer → last layer on 3×3; centers → edges → 3×3 stage on big cubes), and each move is tagged with its stage name.

## Validation (whole stage)
- **Scenario:** For every catalog shape plus 3 random cuboids: 50 seeded scrambles → `solveHuman` → apply solution → solved.
- **Pass signal:** `npx vitest run src/solver/human` → 100% solved, every move carries a stage label, time limits met.
- **Run by:** Claude

## Testing layer
**AUTONOMOUS**

Every test in this stage can be run and its result read by Claude alone. Tools used: vitest, a benchmark script printing solve rate / move count / time.

---

## Phase 3.1: Stage plans per puzzle family

**Status:** [x]

**Goal:** Each family declares its stages: which pieces get solved in which order, with human-readable labels.

**Deliverables:**
- `src/solver/human/stages.ts` — stage plans for NxN, cuboid, Pyraminx, Skewb, Megaminx
- `src/solver/human/pieces.ts` — piece classification (corner/edge/center/wing/tip) from engine pieces
- tests

**Test case (Claude-driven):**
- **Setup:** Stage 1 done.
- **Action:** `npx vitest run src/solver/human/stages`
- **Expected:** Every piece of every shape belongs to exactly one stage; 3×3 plan lists Cross, First-layer corners, Middle edges, Last-layer edges, Last-layer corners.
- **Pass signal:** vitest exit 0.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Stage 1 tests still pass

**Evidence:**
- 2026-12-19: `npx vitest run src/solver/human/stages` → 5/5 test groups pass (every movable piece in exactly one stage for all catalog shapes + 1x2x3, 3x4x5, 8x8; 3×3 labels Cross, First-layer corners, Middle edges, Last-layer edges, Last-layer corners). Engine tests 79/79 still pass.

**Notes:**

---

## Phase 3.2: Macro library

**Status:** [x]

**Goal:** Per puzzle, an auto-built library of useful sequences (commutators, conjugates, short algorithms) indexed by which pieces they affect, cached per shape.

**Deliverables:**
- `src/solver/human/macros.ts` — generator + effect index
- tests

**Test case (Claude-driven):**
- **Setup:** Phase 3.1 done.
- **Action:** `npx vitest run src/solver/human/macros`
- **Expected:** For 3×3 the library contains pure 3-cycles of edges and corners and corner twists; for 5×5, wing 3-cycles; generation < 2 s per shape.
- **Pass signal:** vitest exit 0, timing assertion passes.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Phase 3.1 tests still pass

**Evidence:**
- 2026-12-19: `npx vitest run src/solver/human/macros` passes: 3×3 has pure edge/corner 3-cycles, corner twists and edge flips; 5×5 has wing and center 3-cycles; every checked macro's recorded effect matches applying its moves. Build times: 3×3 0.3 s, 5×5 1.3 s, 7×7 1.0 s, Megaminx 1.4 s, 3×3×5 0.4 s (all < 2 s).

**Notes:**

---

## Phase 3.3: Staged solver on small puzzles

**Status:** [x]

**Goal:** `solveHuman(state)` solves piece by piece (search over setup moves + macros, never disturbing finished pieces) on 2×2, 3×3, Pyraminx, Skewb.

**Deliverables:**
- `src/solver/human/solve.ts`
- `src/solver/human/solve.test.ts`
- `scripts/bench.mjs` — solve rate, average moves, average time

**Test case (Claude-driven):**
- **Setup:** Phase 3.2 done.
- **Action:** `npx vitest run src/solver/human/solve` + `node scripts/bench.mjs --shapes 2,3,pyraminx,skewb --n 200`
- **Expected:** 200/200 solved per shape; 3×3 average under 150 moves and under 500 ms.
- **Pass signal:** Bench prints `solved 200/200` for each shape.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Phase 3.1–3.2 tests still pass
- [x] Output simplified (cancel/merge adjacent moves)

**Evidence:**
- 2026-12-19: `npx tsx scripts/bench.ts --mode human --shapes cube-2,cube-3,pyraminx,skewb --n 200` → exit 0:
  - cube-2 solved 200/200, moves avg 26.5, ms avg 101
  - cube-3 solved 200/200, moves avg 93.3 (max 127), ms avg 241
  - pyraminx solved 200/200, moves avg 22.8, ms avg 10
  - skewb solved 200/200, moves avg 26.7, ms avg 4
- `npx vitest run src/solver/human` 43/43 pass. Every stage's moves are run through `simplify`.

**Notes:**
Bench is `scripts/bench.ts` (already in repo) instead of `scripts/bench.mjs`. Method: each piece is placed by a meet-in-the-middle search over the tracked pieces (cheap early on) or by a commutator macro conjugated with ≤2–3 setup moves; finished pieces are never disturbed. The first step also makes the permutation parity of every orbit of distinct pieces even, so 3-cycles can always finish an orbit.

---

## Phase 3.4: Big cubes, cuboids, Megaminx

**Status:** [x]

**Goal:** Same solver handles 4×4–7×7 (incl. parity), cuboids, and Megaminx.

**Deliverables:**
- Parity handling in `solve.ts`
- Cuboid- and Megaminx-specific stage tweaks
- Bench coverage

**Test case (Claude-driven):**
- **Setup:** Phase 3.3 done.
- **Action:** `node scripts/bench.mjs --shapes 4,5,7,2x3x4,3x3x5,megaminx --n 50`
- **Expected:** 50/50 solved per shape; 5×5 under 5 s average.
- **Pass signal:** Bench prints `solved 50/50` for each shape.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Phase 3.1–3.3 tests still pass
- [x] Committed: `feat(solver): human-method solver`

**Evidence:**
- 2026-12-19: `npx tsx scripts/bench.ts --mode human --shapes cube-4,cube-5,cuboid-2x3x4,cuboid-3x3x5,megaminx --n 50` → exit 0:
  - cube-4 50/50, moves avg 200.9, ms avg 1053
  - cube-5 50/50, moves avg 348.0, ms avg 1540 (< 5 s)
  - cuboid-2x3x4 50/50, moves avg 23.5, ms avg 8
  - cuboid-3x3x5 50/50, moves avg 90.8, ms avg 336
  - megaminx 50/50, moves avg 492.2, ms avg 1088
- `--shapes cube-7 --n 50` → 50/50, moves avg 824.2, ms avg 5797 (run alongside two other benches on 4 cores).

**Notes:**
Big-cube parity (wings, PLL-style) is handled by that same first-step parity fix, so there are no separate parity stages. Big cubes are labeled Centers, Cross, Middle edges, Last-layer edges, First-layer corners, Last-layer corners (edges-first 3x3 stage; each edge's wings are paired and placed together). Parity is fixed by the first move of the Centers stage, so there is no separate parity stage.
- 2026-12-19 follow-up: cuboids whose faces all half-turn (e.g. 3×4×5, 2×5×7, 4×5×6) used to dead-end. Fix: on those, the solver first runs without the parity rule (it forces very long sequences there), uses a deeper IDA* fallback (`deep.ts`) and backs off by un-finishing recent pieces, retrying with a shuffled order. Bench: 3×4×5 10/10 (avg 4.1 s, max 12 s), 2×5×7 10/10 (avg 0.8 s), 4×5×6 4/5 (avg 15 s), and 2×2×3, 3×3×2, 2×3×3, 3×3×4, 1×2×3, 4×2×5 10/10. All catalog shapes unchanged at 100%. Remaining gap: big all-half-turn cuboids like 4×5×6 are slow and can still fail.

