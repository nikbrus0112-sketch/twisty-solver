# Stage 3: Human-method solver with labeled stages

**Status:** [ ]   **Depends on:** 1   **Phases:** 4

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

**Status:** [ ]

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
- [ ] Test case passes with pass signal recorded below
- [ ] Stage 1 tests still pass

**Evidence:**

**Notes:**

---

## Phase 3.2: Macro library

**Status:** [ ]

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
- [ ] Test case passes with pass signal recorded below
- [ ] Phase 3.1 tests still pass

**Evidence:**

**Notes:**

---

## Phase 3.3: Staged solver on small puzzles

**Status:** [ ]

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
- [ ] Test case passes with pass signal recorded below
- [ ] Phase 3.1–3.2 tests still pass
- [ ] Output simplified (cancel/merge adjacent moves)

**Evidence:**

**Notes:**

---

## Phase 3.4: Big cubes, cuboids, Megaminx

**Status:** [ ]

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
- [ ] Test case passes with pass signal recorded below
- [ ] Phase 3.1–3.3 tests still pass
- [ ] Committed: `feat(solver): human-method solver`

**Evidence:**

**Notes:**

