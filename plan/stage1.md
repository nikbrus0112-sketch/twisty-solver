# Stage 1: Puzzle engine for every shape

**Status:** [x]   **Depends on:** none   **Phases:** 4

## End-user goal
Every shape the app offers (NxN cubes, any cuboid, Pyraminx, Skewb, Megaminx) exists as a correct model that can be turned, scrambled and checked for solved. Nothing visible yet; this is the foundation everything else stands on.

## Validation (whole stage)
- **Scenario:** Build each shape → apply 200 random moves → apply the inverse sequence → state equals solved; and each base move repeated its order times is identity.
- **Pass signal:** `npx vitest run src/engine` → all tests pass, 0 failed.
- **Run by:** Claude

## Testing layer
**AUTONOMOUS**

Every test in this stage can be run and its result read by Claude alone. Tools used: vitest.

---

## Phase 1.1: Geometry core

**Status:** [x]

**Goal:** Puzzles are generated from a polyhedron plus cut planes: faces are clipped into sticker polygons, and stickers are grouped into pieces.

**Deliverables:**
- `src/engine/geom.ts` — vector math, plane, convex polygon clipping
- `src/engine/build.ts` — `buildPuzzle(def)`: faces × cut planes → stickers (polygon, normal, color) and pieces (by plane-side signature)
- `src/engine/geom.test.ts`, `src/engine/build.test.ts`

**Test case (Claude-driven):**
- **Setup:** Fresh repo, deps installed.
- **Action:** `npx vitest run src/engine/geom src/engine/build`
- **Expected:** A 3×3 cube def yields 54 stickers in 26 pieces; 2×2 yields 24 stickers in 8 pieces.
- **Pass signal:** vitest exit 0 with sticker/piece-count assertions passing.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] `geom.ts` and `build.ts` exist with the stated exports

**Evidence:**
2026-12-18 — `npx vitest run src/engine/geom src/engine/build` → pass; 3×3 = 54 stickers / 26 pieces (8 corners, 12 edges, 6 centers), 2×2 = 24 / 8; piece solids close (6 faces each).

**Notes:**

---

## Phase 1.2: Moves as permutations

**Status:** [x]

**Goal:** Every move is a sticker permutation computed from geometry (rotate the stickers on one side of a cut plane, match to positions).

**Deliverables:**
- `src/engine/moves.ts` — move generation per axis/layer, permutation matching, inverse, compose
- `src/engine/moves.test.ts`

**Test case (Claude-driven):**
- **Setup:** Phase 1.1 done.
- **Action:** `npx vitest run src/engine/moves`
- **Expected:** On a 3×3, R⁴, U⁴ and every slice move to the 4th power are identity; R U R' U' has order 6.
- **Pass signal:** vitest exit 0.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Phase 1.1 tests still pass
- [x] Matching fails loudly (throws) if a rotated sticker has no target

**Evidence:**
2026-12-18 — `npx vitest run src/engine/moves` → pass; every 3×3 grip⁴ = identity, R U R' U' has order exactly 6, R moves F stickers to U.

**Notes:**

---

## Phase 1.3: All shape definitions

**Status:** [x]

**Goal:** Shape catalog: NxN (2–10), cuboid A×B×C (each 1–10, custom), Pyraminx, Skewb, Megaminx, with standard colors and move names.

**Deliverables:**
- `src/engine/shapes/cube.ts` — NxN + cuboid (non-square faces turn 180° only)
- `src/engine/shapes/pyraminx.ts`, `skewb.ts`, `megaminx.ts`
- `src/engine/shapes/index.ts` — catalog + `makeShape(spec)`
- `src/engine/shapes.test.ts`

**Test case (Claude-driven):**
- **Setup:** Phases 1.1–1.2 done.
- **Action:** `npx vitest run src/engine/shapes`
- **Expected:** Sticker counts: Pyraminx 36, Skewb 30, Megaminx 132, 2×3×4 cuboid 52, 7×7 294; every base move to its order is identity.
- **Pass signal:** vitest exit 0.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Phase 1.1–1.2 tests still pass
- [x] Invalid custom sizes (0, >10, non-integer) rejected with a clear error

**Evidence:**
2026-12-18 — `npx vitest run src/engine/shapes` → pass; Pyraminx 36, Skewb 30, Megaminx 132 (62 pieces), 2×3×4 52, 7×7 294, 10×10 600, 1×3×3 30; every catalog grip^order = identity; 6 bad specs rejected.

**Notes:**

---

## Phase 1.4: Puzzle state API

**Status:** [x]

**Goal:** A small state API: apply moves by name, parse/format notation, random-move scramble, isSolved (by colors, so identical centers count as solved), inverse sequences.

**Deliverables:**
- `src/engine/state.ts` — `PuzzleState`, `apply`, `parse`, `format`, `scramble(rng)`, `isSolved`, `invert`
- `src/engine/state.test.ts` — round-trip test over every catalog shape

**Test case (Claude-driven):**
- **Setup:** Phases 1.1–1.3 done.
- **Action:** `npx vitest run src/engine`
- **Expected:** For every shape: 200-move scramble + inverse = solved; scramble alone ≠ solved; seeded scrambles are reproducible.
- **Pass signal:** vitest exit 0, all shapes listed in output.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Phase 1.1–1.3 tests still pass
- [x] Committed: `feat(engine): generic twisty puzzle engine`

**Evidence:**
2026-12-18 — `npm test` → `Test Files 5 passed, Tests 79 passed`; all catalog shapes + 10×10 + 1×2×3 + 5×2×7: 200-move scramble+inverse solved, notation round-trip, simplify preserves state, wide moves expand, seeded scrambles reproducible. `tsc --noEmit` clean, `vite build` ok.

**Notes:**


## Stage validation evidence
2026-12-18 — `npx vitest run src/engine` → 79/79 passed in 0.4 s (every shape: scramble 200 + inverse = solved; every base move^order = identity).
