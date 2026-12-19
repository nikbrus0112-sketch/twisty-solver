# Stage 4: Fewest-moves solver

**Status:** [ ]   **Depends on:** 1, 3   **Phases:** 4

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

**Status:** [ ]

**Goal:** IDA* with pattern databases gives optimal solutions for 2×2, Pyraminx, Skewb.

**Deliverables:**
- `src/solver/optimal/ida.ts`, `pdb.ts`
- tests

**Test case (Claude-driven):**
- **Setup:** Stage 1 done.
- **Action:** `node scripts/bench.mjs --mode fewest --shapes 2,pyraminx,skewb --n 100`
- **Expected:** All solved; 2×2 ≤ 11 moves (HTM), Skewb ≤ 11, Pyraminx ≤ 11 + tips; each under 1 s.
- **Pass signal:** Bench `solved 100/100` and max length within God's number.
- **Layer:** Autonomous

**Completion criteria:**
- [ ] Test case passes with pass signal recorded below
- [ ] Stage 1 tests still pass

**Evidence:**

**Notes:**

---

## Phase 4.2: 3×3 two-phase

**Status:** [ ]

**Goal:** Kociemba two-phase solver for 3×3.

**Deliverables:**
- `src/solver/kociemba/` (own implementation or MIT library, wired to engine notation)
- tests

**Test case (Claude-driven):**
- **Setup:** Phase 4.1 done.
- **Action:** `node scripts/bench.mjs --mode fewest --shapes 3 --n 100`
- **Expected:** All solved, average ≤ 22 moves, under 1 s each after tables built.
- **Pass signal:** Bench `solved 100/100`, `avg ≤ 22`.
- **Layer:** Autonomous

**Completion criteria:**
- [ ] Test case passes with pass signal recorded below
- [ ] Phase 4.1 tests still pass

**Evidence:**

**Notes:**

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

