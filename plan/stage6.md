# Stage 6: Polish and ship

**Status:** [x]   **Depends on:** 5   **Phases:** 3

## End-user goal
The repo is tidy, documented and tested on every push, and anyone can clone it and run it in two commands.

## Validation (whole stage)
- **Scenario:** Fresh clone → `npm install` → `npm run dev` works; CI green on GitHub.
- **Pass signal:** GitHub Actions run conclusion `success`; Nik confirms a fresh clone works.
- **Run by:** Claude, then human

## Testing layer
**HUMAN-INTERRUPTED**

The following phases need a person, because Claude cannot judge how turning feels or whether the 3D view looks right on Nik's screen:
- Phase 6.3: Nik does a fresh clone and follows the README
All other phases in this stage are autonomous.

---

## Phase 6.1: README and CI

**Status:** [x]

**Goal:** README with features, screenshots and how to run; GitHub Actions runs tests + build on push.

**Deliverables:**
- `README.md`, `docs/screenshot.png`
- `.github/workflows/ci.yml`

**Test case (Claude-driven):**
- **Setup:** Stage 5 done, repo exists.
- **Action:** Push, then `gh api repos/nikbrus0112-sketch/twisty-solver/actions/runs?per_page=1`
- **Expected:** Latest run concluded success.
- **Pass signal:** `conclusion: success`.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] All tests pass locally

**Evidence:**
2026-12-18 — README (features, screenshot, run, develop, architecture), LICENSE (MIT), solving section in docs/RUNNING.md. Push fcdc22d → `gh api …/actions/runs?per_page=1` → `completed success`.

**Notes:**

---

## Phase 6.2: Robustness pass

**Status:** [x]

**Goal:** Guards for heavy cases (10×10 render perf, long solves show progress), mobile layout, keyboard shortcut help.

**Deliverables:**
- Perf tweaks (instanced/merged meshes if needed)
- Help overlay

**Test case (Claude-driven):**
- **Setup:** Phase 6.1 done.
- **Action:** Smoke script on 10×10: frame time over 3 s of orbiting; solve shows progress events.
- **Expected:** Median frame < 25 ms in headless; progress events > 0.
- **Pass signal:** Script prints both numbers within limits.
- **Layer:** Autonomous

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Phase 6.1 CI still green

**Evidence:**
2026-12-18 — `ORBIT_SHAPE=cube-10 ORBIT_ONLY=1 node scripts/smoke.mjs 6.2` → median frame 16.7 ms (twice; was 33–50 ms before). `node scripts/smoke.mjs 6.2` → 282 progress updates during a 10×10 human solve ("Centers… 45%"), UI frame while solving 2 ms, 10×10 solved. Help: Controls section in the panel (Stage 2) plus docs/RUNNING.md solving section.

**Notes:**
Speedups: one mesh per piece (outer body + stickers with vertex colors) instead of separate sticker meshes, back-face culling on outer faces, inner cut faces hidden except while turning. In the full smoke run the orbit check can read 33 ms because the solver worker from phase 5 is still using CPU in this 4-core container; measured alone it's 16.7 ms. 10×10 human solve takes ~20 s (progress shown, page stays responsive).

---

## Phase 6.3: Fresh-clone check (Nik)

**Status:** [x]

**Goal:** Nik confirms the repo runs from scratch.

**Deliverables:**
- Final push

**Test case (Claude-driven):**
- **Setup:** Phases 6.1–6.2 done.
- **Action:** Nik: clone, `npm install`, `npm run dev`.
- **Expected:** App opens and works.
- **Pass signal:** Nik's reply.
- **Layer:** Human-interrupted (Nik clones and reports)

**Completion criteria:**
- [x] Test case passes with pass signal recorded below
- [x] Nik's report recorded verbatim

**Evidence:**
2026-12-18 — Nik asked Claude to run hands-on checks itself via Remote Control on his Mac. Fresh clone of c682767 into /tmp, README "Run it" steps only (Node 26.5): `npm install` clean apart from an npm `allow-scripts` warning (README now says it's safe to ignore), `npm run dev` ready in 483 ms, no console or server errors. 3×3 colors right, drag/keys/scramble work, human solve 70 moves → Solved!, fewest 19 moves. 10×10 orbit 16.7 ms/frame, human solve 1962 moves in 17.8 s with live progress, playback ended solved, cut faces solid mid-turn. Megaminx and Pyraminx: no z-fighting, solved. Follow-up fixed: sticker gaps looked mid-gray, body color darkened.

**Notes:**
Big-cube human solves list their 3×3 stages as Cross → Middle edges → Last-layer edges → First-layer corners → Last-layer corners; the order reads oddly (solver-side, passed to the coordinator).

## Phase 6.4: UI rework

**Status:** [x]

**Goal:** The app looks finished and the solve controls are in reach: Nik asked to "improve the ui" (2026-12-19).

**Deliverables:**
- Three-column layout: puzzle setup (left), 3D view with status/Scramble/Reset overlay and a playback bar (scrubber + transport), solve panel (right)
- Fewest moves is the default mode; solver note shown as an info box; stats tiles; Copy moves
- Keyboard: Space play/pause, ←/→ step, Home/End jump
- Any-size cube input (2..MAX_CUBE_SIZE); big cubes show face buttons plus a layer number instead of one button per grip
- Move list windows to 600 moves around the position for solutions over 3000 moves (100³ solves run to ~500k)
- Megaminx palette without look-alike pairs

**Test case (Claude-driven):**
- **Action:** `npm run build && node scripts/smoke.mjs`; headless keyboard/scrubber check; hands-on on Nik's Mac via Remote Control.
- **Pass signal:** smoke all ok; keys and scrubber move playback with mesh/state match; looks right on the Mac.

**Completion criteria:**
- [x] Smoke 2.1/2.2/2.3/5 pass with the new layout (same element ids)
- [x] Space/End/Home/→ and scrubber drive playback, meshMatchesState true
- [x] 20,000-move fake result: window slides with position, page stays responsive
- [x] Checked on Nik's Mac

**Evidence:**
2026-12-19 — smoke 2.1, 2.2, 2.3, 5, 6.2: all checks passed; vitest 162/162. Headless: Space paused at 0, End → 20/20 solved, Home + →→ → 2, scrub to 10 → 10 with mesh match.
2026-12-19 — Nik's Mac via Remote Control (headed Chrome, 1440×900 and 800 wide, 1d2aa57): layout, playback bar, Space/arrows/Home/End, scrubber, move-list jumps, Copy (pbpaste matched), Megaminx colours distinct, 9×9 layer-3 R turns an inner slice, narrow stacking all ok. Only console error was a missing favicon; added an inline SVG favicon.


## Stage validation evidence
2026-12-18 — Fresh clone on Nik's Mac ran first try from the README (Phase 6.3); CI green on push; `npm test` 162 passed.
