# Stage 2: 3D viewer you can turn and scramble

**Status:** [ ]   **Depends on:** 1   **Phases:** 4

## End-user goal
Nik opens the app, picks any shape or types custom cuboid dimensions, sees it in 3D, orbits around it, turns faces with mouse or keyboard, and scrambles it.

## Validation (whole stage)
- **Scenario:** `npm run dev` → pick Megaminx → scramble → pick custom 2×3×5 → turn a few faces by drag and keyboard.
- **Pass signal:** Shape renders, every turn animates and lands on a valid state, scramble button changes the puzzle.
- **Run by:** Claude prepares, human observes

## Testing layer
**HUMAN-INTERRUPTED**

The following phases need a person, because Claude cannot judge how turning feels or whether the 3D view looks right on Nik's screen:
- Phase 2.4: Nik runs the app locally and reports how it looks and feels
All other phases in this stage are autonomous.

---

## Phase 2.1: App shell and renderer

**Status:** [ ]

**Goal:** A Vite page renders any engine puzzle with three.js: sticker polygons on dark piece bodies, orbit camera, resizes with the window.

**Deliverables:**
- `index.html`, `src/main.ts`, `vite.config.ts`
- `src/view/renderer.ts` — scene, camera, OrbitControls, `showPuzzle(puzzle)`
- `src/view/meshes.ts` — sticker meshes from engine polygons

**Test case (Claude-driven):**
- **Setup:** Stage 1 done.
- **Action:** `npm run build && node scripts/smoke.mjs` (headless Chromium via Playwright loads `dist`, screenshots canvas)
- **Expected:** Build succeeds; screenshot shows a colored 3×3; no console errors.
- **Pass signal:** Build exit 0, `console errors: 0`, screenshot file non-blank (pixel variance > threshold).
- **Layer:** Autonomous

**Completion criteria:**
- [ ] Test case passes with pass signal recorded below
- [ ] Stage 1 tests still pass
- [ ] Screenshot saved to `scripts/out/2.1.png` and inspected by Claude

**Evidence:**

**Notes:**

---

## Phase 2.2: Shape picker and custom dimensions

**Status:** [ ]

**Goal:** A side panel lists every shape and has an A×B×C custom input that validates and rebuilds the puzzle.

**Deliverables:**
- `src/ui/panel.ts` — shape list, custom dimension inputs, error text
- `src/ui/styles.css`

**Test case (Claude-driven):**
- **Setup:** Phase 2.1 done.
- **Action:** Smoke script selects each catalog shape and custom 2×3×5, screenshots each.
- **Expected:** Each selection renders the right sticker count (read from a `data-stickers` attribute) and a screenshot.
- **Pass signal:** All shapes report expected `data-stickers`; 0 console errors.
- **Layer:** Autonomous

**Completion criteria:**
- [ ] Test case passes with pass signal recorded below
- [ ] Phase 2.1 smoke still passes
- [ ] Bad input (e.g. 0×3×3) shows an inline error and keeps the old puzzle

**Evidence:**

**Notes:**

---

## Phase 2.3: Turning and scrambling

**Status:** [ ]

**Goal:** Turns animate smoothly: keyboard notation (R, U', 2R…), drag on a face to turn, scramble button, reset button.

**Deliverables:**
- `src/view/animator.ts` — animated turn queue (rotate pieces in a group, then commit state)
- `src/view/input.ts` — keyboard + pointer-drag → move
- Panel: Scramble / Reset buttons

**Test case (Claude-driven):**
- **Setup:** Phase 2.2 done.
- **Action:** Smoke script presses keys R U R' U' ×6 and checks `isSolved` exposed on `window.__app`; clicks Scramble and checks not solved.
- **Expected:** State returns to solved after the sextuple; scramble leaves it unsolved; mesh colors match engine state after animation.
- **Pass signal:** Script prints `sexy-move identity: ok`, `scramble: ok`, `mesh/state match: ok`.
- **Layer:** Autonomous

**Completion criteria:**
- [ ] Test case passes with pass signal recorded below
- [ ] Phase 2.1–2.2 smoke still passes
- [ ] Engine tests still pass

**Evidence:**

**Notes:**

---

## Phase 2.4: Look-and-feel check (Nik)

**Status:** [ ]

**Goal:** Nik confirms the viewer is usable on his Mac.

**Deliverables:**
- `docs/RUNNING.md` — how to run locally

**Test case (Claude-driven):**
- **Setup:** Phases 2.1–2.3 done, code pushed.
- **Action:** Nik: `git clone`, `npm install`, `npm run dev`, try each shape, a custom size, drag turns, keys, scramble.
- **Expected:** Everything renders and turns as expected.
- **Pass signal:** Nik's reply: OK or a list of issues.
- **Layer:** Human-interrupted (Nik tries it and reports)

**Completion criteria:**
- [ ] Test case passes with pass signal recorded below
- [ ] Nik's report recorded verbatim in Evidence
- [ ] Any reported issues fixed or logged as new phases

**Evidence:**

**Notes:**

