# Running Twisty Solver locally

You need [Node.js](https://nodejs.org) 22 or newer and git.

```sh
git clone https://github.com/nikbrus0112-sketch/twisty-solver.git
cd twisty-solver
npm install
npm run dev
```

Open the address Vite prints (usually http://localhost:5173).

## Using the viewer

- **Pick a puzzle** in the side panel: cubes 2×2 to 7×7, Pyraminx, Skewb, Megaminx, or a cuboid.
- **Custom size:** type width × height × depth (1–10 each) and press **Build**. Equal sizes give a cube, so 10×10×10 works here.
- **Turn by dragging** a sticker in the direction you want it to move. Drag the background to look around; scroll or pinch to zoom.
- **Turn with keys:** the face letter (R, U, F, L, D, B) turns it clockwise; hold Shift for counter-clockwise. Press a digit first for an inner layer: `2` then `R` turns 2R.
- **Move buttons** in the panel list every turn the puzzle has (Megaminx `BR`, Pyraminx tips `u l r b`, …). Click for clockwise, Shift-click or right-click for counter-clockwise.
- **Type moves** like `R U R' U'` or `Rw2 3Uw'` in the text box and press Go.
- **Scramble** jumbles the puzzle (the scramble is shown below the buttons); **Reset** puts it back to solved.

Cuboid faces that are not square only turn 180°, like the real puzzles.

## Checks

```sh
npm test                                  # unit tests
npm run build && node scripts/smoke.mjs   # headless browser smoke test, screenshots in scripts/out/
```
