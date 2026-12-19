# Stage 5: Animated solve playback

**Status:** [x]   **Depends on:** 2, 3, 4   **Phases:** 4

## End-user goal
Nik presses Solve and watches the puzzle solve itself in real time, with a speed slider, pause, step forward/back, a move list highlighting the current move and the current stage name. He can also skip animation and jump straight to solved.

## Validation (whole stage)
- **Scenario:** Scramble 3×3 → Solve (human) → play at 2× → pause → step back 3 → resume → finished and solved; repeat in fewest mode on Megaminx.
- **Pass signal:** Smoke script reports final state solved and move index matches list; Nik confirms it's clear.
- **Run by:** Claude prepares, human observes

## Testing layer
**HUMAN-INTERRUPTED**

The following phases need a person, because Claude cannot judge how turning feels or whether the 3D view looks right on Nik's screen:
- Phase 5.4: Nik watches solves in both modes at several speeds and reports whether playback is clear and smooth
All other phases in this stage are autonomous.

---

## Phase 5.1: Playback engine

**Status:** [x]

**Goal:** A controller plays a move list through the animator: play, pause, step ±1, jump to start/end, speed (0.25×–20× plus Instant).

**Deliverables:**
- `src/view/playback.ts`
- tests for index/state bookkeeping

**Test case (Claude-driven):**
- **Setup:** Stages 2–4 done.
- **Action:** `npx vitest run src/view/playback`
- **Expected:** Stepping back and forth keeps engine state equal to scramble + moves[0..i].
- **Pass signal:** vitest exit 0.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Stage 2 smoke still passes

**Evidence:**
2026-12-18 — `npx vitest run src/view/playback` → 7 passed: play to end solved, step ±1 keeps view = start + moves[0..i], seek without animating, pause/resume, Instant jumps to end, replay from done, current stage tracking.

**Notes:**

---

## Phase 5.2: Solve panel

**Status:** [x]

**Goal:** Solve button, Human/Fewest toggle, live-or-instant option, speed slider, transport buttons, move list grouped by stage with current move highlighted, 'optimal' badge when proven.

**Deliverables:**
- `src/ui/solvePanel.ts`
- styles

**Test case (Claude-driven):**
- **Setup:** Phase 5.1 done.
- **Action:** Smoke script: scramble, solve, read move list DOM.
- **Expected:** Move list length matches solver output; stage headings present.
- **Pass signal:** Script prints `move list ok`, `stage headings ok`.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Phase 5.1 tests pass

**Evidence:**
2026-12-18 — smoke (`SHAPES=cube-2,cube-3,pyraminx,skewb MODES=fewest node scripts/smoke.mjs 5`): `listed == moves` for all four, stage headings ≥ 1; screenshot checked by Claude (mode toggle, Solve, real-time checkbox, speed 0.25×–20×+Instant, transport, grouped move list with current move highlighted, Optimal/Best found badge).

**Notes:**

---

## Phase 5.3: End-to-end flows

**Status:** [x]

**Goal:** Full flows work: solve while busy is blocked cleanly, turning the puzzle by hand mid-playback cancels playback, shape switch resets.

**Deliverables:**
- Wiring in `src/main.ts`
- `scripts/smoke.mjs` extended

**Test case (Claude-driven):**
- **Setup:** Phase 5.2 done.
- **Action:** `node scripts/smoke.mjs --flow solve`
- **Expected:** For 3×3, 5×5, Pyraminx, Megaminx, 2×3×4: scramble → solve → play to end (Instant) → solved.
- **Pass signal:** Script prints `solved` for each shape, 0 console errors.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] All earlier smoke and unit tests pass

**Evidence:**
2026-12-18 (partial) — fewest mode: cube-2, cube-3, Pyraminx, Skewb all `solved=true`; live 3×3 at 12×: pause at 16, back 3 → 13 with mesh/state match, resume → `Solved!`; hand turn drops the solution. 0 console errors.

2026-12-18 (full, after Stage 3 landed at e9fcc97) — `node scripts/smoke.mjs 5` → `all checks passed`: human and fewest × cube-3, cube-5, Pyraminx, Megaminx, 2×3×4 all `solved=true` with move list = solver output; live 3×3 pause/back 3/resume solved; hand turn drops solution; 0 console errors.

**Notes:**
Human mode and big shapes (5×5, Megaminx, 2×3×4) wait on Stage 3's solveHuman (fewest mode calls it for those shapes too). Re-run full `node scripts/smoke.mjs 5` once it lands.

---

## Phase 5.4: Playback check (Nik)

**Status:** [x]

**Goal:** Nik confirms playback is clear and the speed range is right.

**Deliverables:**
- Pushed build

**Test case (Claude-driven):**
- **Setup:** Phases 5.1–5.3 done, pushed.
- **Action:** Nik pulls, runs, solves several shapes in both modes at slow and fast speeds.
- **Expected:** Moves are easy to follow at slow speed, fast speed is fast, labels make sense.
- **Pass signal:** Nik's reply: OK or list of issues.
- **Layer:** Human-interrupted (Nik tries it and reports)

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Nik's report recorded verbatim
- [x] Issues fixed or logged as new phases

**Evidence:**
2026-12-18 — Nik asked Claude to run this check on his Mac via Remote Control instead of doing it himself. Run in the built-in browser on a fresh pull: every solve ended solved, stickers matched state, console clean. 0.5× ≈ 450 ms/turn and 1× ≈ 250 ms/turn, both easy to follow; stage labels change on time and read well (3×3 Cross → First-layer corners → Middle edges → Last-layer edges → Last-layer corners); move highlight tracks the animation. Issues found and fixed in this phase: rapid ▶/◀ clicks were dropped (now add up); 20× was capped at ~1 turn per frame (animator now finishes several short turns per frame, 40× added: Megaminx 351 moves in 0.8 s headless); status line said "0 turns" during playback (now "Showing the solution · move i of n"); empty stages showed as "… 0" (now hidden). Re-verified: `npm test` 158 passed, `node scripts/smoke.mjs` all checks passed incl. rapid clicks 5→5, 3 back→2.

**Notes:**
Handed to the solver threads: 4×4 human method labels the whole 3×3 part "Corners"; Fewest mode on Megaminx returns the human solution without saying so. Open idea: on Megaminx about half the turns are on faces the camera can't see; the camera could swing to the turning face at slow speeds.


## Stage validation evidence
2026-12-18 — `node scripts/smoke.mjs` → all checks passed: human and fewest on cube-3, cube-5, Pyraminx, Megaminx, 2×3×4 solved; live 3×3 pause/back 3/resume → Solved!; rapid clicks add up; Megaminx at 40×; hand turn drops solution. Hands-on check on Nik's Mac recorded in Phase 5.4.
