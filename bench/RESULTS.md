# Fewest-moves solver: speed proof

Same seeded scrambles (seed 1), same machine, same Node, each solution checked with `isSolved`.
"Before" is commit 36f6715 (the fewest solver before this work), "after" is the current solver.
Each shape runs in a fresh process, so the first solve includes building lookup tables.
In the app those tables are built in the solver worker as soon as the page loads, so the
"warm" column is what you feel when you press Solve.

Reproduce:

```
npx tsx scripts/bench-speed.ts --out bench/after.json        # on the new code
git worktree add /tmp/base 36f6715 && cd /tmp/base && npx tsx scripts/bench-speed.ts --out before.json
npx tsx scripts/bench-speed.ts --compare bench/before.json bench/after.json
```

Before: 36f6715 · After: 7430376 · Intel(R) Xeon(R) Processor @ 2.30GHz, 4 cores, Node v22.23.5

| Shape | Scrambles | Before: first solve ms | After: first solve ms | Before: warm avg ms | After: warm avg ms | Warm speedup | Overall speedup | Before: avg moves | After: avg moves | Solved (after) |
|---|---|---|---|---|---|---|---|---|---|---|
| cube-2 | 50 | 683 | 831 | 0.03 | 0.03 | 1.0× | 0.8× | 8.4 | 8.4 | 50/50 |
| pyraminx | 50 | 176 | 172 | 0.03 | 0.02 | 1.1× | 1.0× | 8.0 | 8.0 | 50/50 |
| skewb | 50 | 16.7 | 15.3 | 0.20 | 0.19 | 1.0× | 1.1× | 8.3 | 8.3 | 50/50 |
| cube-3 | 50 | 1077 | 409 | 191 | 23.9 | 8.0× | 6.6× | 20.2 | 20.0 | 50/50 |
| cube-4 | 10 | 3622 | 440 | 1088 | 21.9 | 49.8× | 21.1× | 100.4 | 99.3 | 10/10 |
| cube-5 | 10 | 4274 | 463 | 2678 | 27.7 | 96.5× | 39.8× | 201.4 | 189.9 | 10/10 |
| cube-6 | 5 | 5184 | 690 | 2316 | 85.0 | 27.3× | 14.0× | 544.0 | 379.0 | 5/5 |
| cube-7 | 5 | 5687 | 837 | 4274 | 30.3 | 141.3× | 23.8× | 799.2 | 684.8 | 5/5 |
| cube-8 | 3 | 8169 | 746 | 6072 | 26.9 | 225.4× | 25.4× | 1106.0 | 1042.0 | 3/3 |
| cube-10 | 3 | 14975 | 693 | 14119 | 18.4 | 765.8× | 59.2× | 1862.0 | 1685.3 | 3/3 |
| cuboid-2x3x4 | 10 | 424 | 410 | 195 | 245 | 0.8× | 0.8× | 18.5 | 18.5 | 10/10 |
| cuboid-3x3x5 | 5 | 833 | 788 | 584 | 522 | 1.1× | 1.1× | 83.2 | 83.2 | 5/5 |
| megaminx | 5 | 2087 | 2101 | 650 | 727 | 0.9× | 0.9× | 477.0 | 477.0 | 5/5 |

Whole suite: 163.9 s before, 17.98 s after, 9.1× faster.

## What changed
- **3×3:** cubie-level Kociemba two-phase (`src/solver/fewest/twophase.ts`) with coordinate move
  and pruning tables, searching six orientations at once. Same length (20 moves), 8× faster warm.
- **4×4 to 6×6:** a new reduction solver (`src/solver/fewest/nxn.ts`): centers by greedy pure
  commutators chosen in parallel, wing parity fixed per orbit, edges paired with short macros,
  then the two-phase 3×3. Solutions are also shorter (5×5: 201 → 190 moves, 6×6: 544 → 379).
- **7×7 to 10×10:** fewest mode now uses the big-cube solver (`src/solver/huge`, built for up to
  100×100×100), which is both faster and shorter than the old path.
- **Above 10:** the big-cube solver solves 100×100×100 in about 1 s (Stage 7).

## Where it is not 100× faster
- 2×2, Pyraminx, Skewb were already instant once tables exist (0.03 ms); the first solve is table building.
- 4×4 (50×) and 6×6 (27×) are fast but short of 100× warm; 3×3 is 8× (two-phase was already the right algorithm).
- Cuboids and Megaminx are unchanged: their time is in the human-method search, which was out of scope.
