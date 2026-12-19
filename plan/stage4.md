# Stage 4: Fewest-moves solver

**Status:** [~]   **Depends on:** 1, 3   **Phases:** 4

## End-user goal
Flipping the toggle to Fewest moves gives much shorter solutions: provably optimal where feasible, near-optimal on 3×3, and best-effort short everywhere else, with the UI saying which.

## Validation (whole stage)
- **Scenario:** Same scrambles solved in both modes per shape; compare lengths.
- **Pass signal:** Bench: fewest-moves length ≤ human length on 100% of scrambles; 3×3 average ≤ 22 moves.
- **Run by:** Claude

## Testing layer
**AUTONOMOUS**

Every test in this stage can be run and its result read by Claude alone. Tools used: vitest, bench script.

---

## Phase 4.1: Optimal solver for small puzzles

**Status:** [x]

**Goal:** IDA* with pattern databases gives optimal solutions for 2×2, Pyraminx, Skewb.

**Deliverables:**
- `src/solver/fewest/model.ts` (piece model + whole-puzzle rotations), `coord.ts` (coordinates, move tables, PDBs, IDA*), `small.ts` (2×2, Pyraminx, Skewb)
- tests: `src/solver/fewest/fewest.test.ts`

**Test case (Claude-driven):**
- **Setup:** Stage 1 done.
- **Action:** `npx tsx scripts/bench.ts --mode fewest --shapes cube-2,pyraminx,skewb --n 100`
- **Expected:** All solved; 2×2 ≤ 11 moves (HTM), Skewb ≤ 11, Pyraminx ≤ 11 + tips; each under 1 s.
- **Pass signal:** Bench `solved 100/100` and max length within God's number.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Stage 1 tests still pass

**Evidence:**
- 2026-12-19 bench: `cube-2 solved 100/100 moves avg 8.4 max 10 ms avg 9 max 852` (max = first solve, builds the 3.67M-entry distance table); `pyraminx solved 100/100 avg 8.0 max 12` (core ≤ 11 + tips); `skewb solved 100/100 avg 8.3 max 10 ms max 8`.
- vitest `src/solver/fewest`: solutions match a brute-force shortest search on short scrambles; engine tests 79/79.

**Notes:**
- 2×2: whole-cube rotation puts the DBL corner home, then a full distance table over R/U/F. Pyraminx: full core table (U/L/R/B) then tips. Skewb: IDA* with two PDBs; the corner opposite B never moves.

---

## Phase 4.2: 3×3 two-phase

**Status:** [x]

**Goal:** Kociemba two-phase solver for 3×3.

**Deliverables:**
- `src/solver/fewest/kociemba.ts` (own implementation on the engine's grips)
- tests

**Test case (Claude-driven):**
- **Setup:** Phase 4.1 done.
- **Action:** `npx tsx scripts/bench.ts --mode fewest --shapes cube-3 --n 100`
- **Expected:** All solved, average ≤ 22 moves, under 1 s each after tables built.
- **Pass signal:** Bench `solved 100/100`, `avg ≤ 22`.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Phase 4.1 tests still pass

**Evidence:**
- 2026-12-19 bench: `cube-3 fewest solved 100/100 moves avg 20.1 max 22 ms avg 191 max 1032`. Tables take ~0.9 s on first use; after that max 401 ms per solve (100 scrambles).

**Notes:**
- Stops at ≤ 20 moves or after a 400 ms budget. Slice moves (M/E/S) in a scramble are handled by reorienting so centers are home and mapping moves back.

---

## Phase 4.3: Best-effort short solves

**Status:** [ ]

**Goal:** Big cubes and cuboids: reduction with shorter search, then two-phase on the reduced 3×3; Megaminx: deeper per-step search. Always pick the shorter of human vs this.

**Deliverables:**
- `src/solver/fewest.ts`
- tests

**Test case (Claude-driven):**
- **Setup:** Phase 4.2 done.
- **Action:** `node scripts/bench.mjs --mode fewest --shapes 4,5,2x3x4,megaminx --n 30`
- **Expected:** All solved, average length clearly below human mode.
- **Pass signal:** Bench shows `solved 30/30` and `fewest/human ratio < 0.8`.
- **Layer:** Autonomous

**Completion criteria:**
- [ ] Test case passes with pass signal recorded below
- [ ] Phase 4.1–4.2 tests still pass
- [ ] Stage 3 bench still passes

**Evidence:**

**Notes:**

---

## Phase 4.4: Solver worker

**Status:** [ ]

**Goal:** Both solvers run in a Web Worker behind one API: `solve(state, mode) → {moves, stages, optimal: bool}` with progress and cancel.

**Deliverables:**
- `src/solver/worker.ts`, `src/solver/client.ts`
- tests (worker logic tested in Node)

**Test case (Claude-driven):**
- **Setup:** Phase 4.3 done.
- **Action:** `npx vitest run src/solver`
- **Expected:** API returns labeled moves for both modes; cancel stops work.
- **Pass signal:** vitest exit 0.
- **Layer:** Autonomous

**Completion criteria:**
- [ ] Test case passes with pass signal recorded below
- [ ] All solver tests pass
- [ ] Committed: `feat(solver): fewest-moves mode + worker`

**Evidence:**

**Notes:**

