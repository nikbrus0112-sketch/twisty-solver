# Stage 2: 3D viewer you can turn and scramble

**Status:** [x]   **Depends on:** 1   **Phases:** 4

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

**Status:** [x]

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
- [x] Test case passes with pass signal recorded below
- [x] Stage 1 tests still pass
- [x] Screenshot saved to `scripts/out/2.1.png` and inspected by Claude

**Evidence:**
- 2026-12-19: `npm run build` exit 0; `node scripts/smoke.mjs 2.1` → `screenshot non-blank (pixel std 43.9): ok`, `3x3 shows 54 stickers: ok`, `console errors: 0: ok`.
- Engine + view unit tests: 98/98 pass (`npm test`), typecheck clean.
- `scripts/out/2.1.png` inspected: solved 3×3 seen from the U-F-R corner, white/green/red faces, dark gaps between stickers.

**Notes:**
- `scripts/smoke.mjs` serves `dist/` with a tiny built-in HTTP server (module scripts don't load from file://). Chromium runs WebGL through SwiftShader.
- Pieces never move between turns: a turn rotates the grip's piece groups, then snaps them back and recolors stickers from the new state. So sticker mesh `i` always shows position `i`.

---

## Phase 2.2: Shape picker and custom dimensions

**Status:** [x]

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
- [x] Test case passes with pass signal recorded below
- [x] Phase 2.1 smoke still passes
- [x] Bad input (e.g. 0×3×3) shows an inline error and keeps the old puzzle

**Evidence:**
- 2026-12-19: `node scripts/smoke.mjs 2.2` → all 15 catalog shapes report the right `data-stickers` (24, 54, 96, 150, 216, 294, Pyraminx 36, Skewb 30, Megaminx 132, cuboids 32/42/42/66/52/78) with non-blank screenshots; `custom 2x3x5: 62 stickers (want 62): ok`.
- Bad input: `bad input 0x3x3 shows error ("Each dimension must be a whole number from 1 to 10 (got 0).") and keeps cuboid-2x3x5: ok`.
- Screenshots `scripts/out/2.2-*.png` inspected (Pyraminx, Megaminx, 2×3×5 checked by eye).

**Notes:**
- The custom form has `noValidate` so the browser's min/max check doesn't swallow the engine's error text.
- Pyraminx starts from its own view direction so two faces show.

---

## Phase 2.3: Turning and scrambling

**Status:** [x]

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
- [x] Test case passes with pass signal recorded below
- [x] Phase 2.1–2.2 smoke still passes
- [x] Engine tests still pass

**Evidence:**
- 2026-12-19: `node scripts/smoke.mjs 2.3` → `sexy-move identity: ok`, `scramble: ok`, `mesh/state match: ok`, plus `keys R F 2D turn the puzzle: ok`, `reset solves: ok`, `drag on a sticker turns a layer: ok`, and every grip turns and undoes on Pyraminx, Skewb, Megaminx, cuboid 2×3×5 and 5×5.
- Full smoke (2.1–2.3) `all checks passed`, console errors 0; `npm test` 98/98.

**Notes:**
- Keys: letter = outer face, Shift = counter-clockwise, digit first = inner layer. Every grip (Megaminx `BR`, Pyraminx tips) also has a button, and the text box takes any notation.
- Drag: the grip whose motion at the touched point best lines up with the drag on screen wins; grips parallel to the touched face are skipped.
- Scramble applies instantly (shows the scramble text); typed and clicked turns animate.

---

## Phase 2.4: Look-and-feel check (Nik)

**Status:** [x]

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
- [x] Test case passes with pass signal recorded below
- [x] Nik's report recorded verbatim in Evidence
- [x] Any reported issues fixed or logged as new phases

**Evidence:**
- Nik's reply (2026-12-18, 8:03 PM PT), verbatim: "bro. you do it, just rc my computer". So Claude ran the check on Nik's MacBook Air over Remote Control (fresh clone of 46d8c47, Apple GPU, DPR 2, 1710 px wide plus 1024 and 760).
- Result: typecheck clean, 102/102 tests, build ok, smoke all checks passed, 0 console errors. Keys, drags (follow the finger), scramble and reset work; 7×7 turns at a steady 60 fps; sharp and framed at every size.
- Issues found and fixed in the next commit: Pyraminx `U L R B` left the tip out (engine grip now tip + middle layer, with a test; fewest bench pyraminx 30/30); Pyraminx and Megaminx start views showed one face or were edge-on (new start views); drags starting on the dark gap between stickers orbited instead of turning (now map to the piece's sticker); two blue buttons (Build is now plain).
- Logged, not fixed: Megaminx palette has two greens and pink/purple that look alike (engine palette, Stage 6 polish); Pyraminx tips have no keys (buttons and drag work).


**Notes:**

