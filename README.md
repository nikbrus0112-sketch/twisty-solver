# Twisty Solver

Virtual twisty puzzles in your browser. Pick a puzzle, scramble it, turn it yourself, then press **Solve** and watch the computer solve it move by move.

![Twisty Solver solving a 3×3 with the human method](docs/screenshot.png)

## What it does

- **Puzzles:** cubes from 2×2 to 10×10, any cuboid from 1 to 10 per side (type your own size, like 2×3×5), Pyraminx, Skewb and Megaminx with 2 to 10 layers each.
- **Turn it:** drag a sticker, press face letters on the keyboard, click the move buttons, or type notation like `R U R' U'`.
- **Two ways to solve:**
  - **Human method** solves in stages a person would use, and labels each one (Cross, First-layer corners, Middle edges… on a 3×3; centers, edges, then the 3×3 stage on bigger cubes).
  - **Fewest moves** gives the shortest solution it can find. It's proven shortest on the 2×2, Pyraminx and Skewb (marked **Optimal**), about 20 moves on the 3×3, and about half the human method's length on the 4×4 and 5×5. On the Megaminx it currently gives the human-method solution and says so.
- **Playback:** watch the solve in real time or jump straight to the end. The speed goes from 0.25× to 40×. You can pause, step forward and back, and click any move in the list to jump there. The current stage and move are highlighted as it plays.
- **Sound:** a click for each turn, notes that climb in pitch as a solution plays, and a chime when it's solved. Mute and volume sit beside Scramble and Reset.

Solving runs in a background worker, so the page stays responsive on big puzzles.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/nikbrus0112-sketch/twisty-solver.git
cd twisty-solver
npm install
npm run dev
```

Open the address it prints (usually http://localhost:5173).

Newer npm versions may end the install with an `allow-scripts` warning about esbuild and fsevents. You can ignore it: the app runs without approving anything. More on the controls is in [docs/RUNNING.md](docs/RUNNING.md).

## Develop

```sh
npm test            # unit tests (engine, solvers, playback)
npm run typecheck
npm run build && node scripts/smoke.mjs   # headless browser test (needs Playwright)
npx tsx scripts/bench.ts --mode fewest --shapes cube-3,megaminx --n 20   # solver benchmark
```

How it's built:

- `src/engine/` is one generic puzzle engine. Every puzzle is a polyhedron cut by planes. Stickers come from clipping the faces, and each turn is a permutation of stickers worked out from the geometry. Adding a shape is mostly data.
- `src/solver/human/` is the stage-by-stage human-method solver. It works piece by piece with setup moves and commutators.
- `src/solver/fewest/` has IDA* with pattern databases for the small puzzles, Kociemba two-phase for the 3×3, and reduction plus two-phase for big cubes. `worker.ts` and `client.ts` run it off the main thread.
- `src/view/` handles the three.js rendering, animation, input and solve playback. `src/ui/` has the side panel.
- `plan/` has the build plan, with each stage's tests and evidence.

CI runs the type check, unit tests and build on every push.

## License

MIT
