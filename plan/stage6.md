# Stage 6: Polish and ship

**Status:** [ ]   **Depends on:** 5   **Phases:** 3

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

**Status:** [ ]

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
- [ ] Test case passes with pass signal recorded below
- [ ] All tests pass locally

**Evidence:**

**Notes:**

---

## Phase 6.2: Robustness pass

**Status:** [ ]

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
- [ ] Test case passes with pass signal recorded below
- [ ] Phase 6.1 CI still green

**Evidence:**

**Notes:**

---

## Phase 6.3: Fresh-clone check (Nik)

**Status:** [ ]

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
- [ ] Test case passes with pass signal recorded below
- [ ] Nik's report recorded verbatim

**Evidence:**

**Notes:**

