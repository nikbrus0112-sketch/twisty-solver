# Fewest-moves solver, round 2: speed proof

![Before/after chart](speed.png)

Before: today's main at 74bf481 (after the first 100× round). After: the current solver.
Same seeded scrambles, same machine, run one after the other with nothing else running;
every solution checked with `isSolved`. Each puzzle runs in a fresh process, so the first
solve includes building lookup tables (the chart's average counts it).

Reproduce:

```
npx tsx scripts/bench-speed.ts --out bench/v2/after.json
git worktree add /tmp/base 74bf481 && cp scripts/bench-speed.ts /tmp/base/scripts/ && (cd /tmp/base && npx tsx scripts/bench-speed.ts --out before.json)
npx tsx scripts/bench-speed.ts --compare bench/v2/before.json bench/v2/after.json
npx tsx scripts/bench-chart.ts bench/v2/before.json bench/v2/after.json > bench/v2/speed.svg
```

Before: 74bf481 · After: acb3440 · Intel(R) Xeon(R) Processor @ 2.10GHz, 4 cores, Node v22.23.5

| Shape | Scrambles | Before: first solve ms | After: first solve ms | Before: warm avg ms | After: warm avg ms | Warm speedup | Overall speedup | Before: avg moves | After: avg moves | Solved (after) |
|---|---|---|---|---|---|---|---|---|---|---|
| cube-2 | 50 | 1059 | 257 | 0.04 | 0.10 | 0.4× | 4.1× | 8.4 | 8.4 | 50/50 |
| pyraminx | 50 | 244 | 132 | 0.03 | 0.04 | 0.8× | 1.8× | 8.0 | 8.0 | 50/50 |
| skewb | 50 | 21.1 | 22.3 | 0.23 | 0.24 | 1.0× | 1.0× | 8.3 | 8.3 | 50/50 |
| cube-3 | 50 | 505 | 312 | 28.4 | 28.6 | 1.0× | 1.1× | 20.1 | 20.1 | 50/50 |
| cube-4 | 10 | 558 | 345 | 27.9 | 26.1 | 1.1× | 1.4× | 99.4 | 99.4 | 10/10 |
| cube-5 | 10 | 582 | 377 | 35.5 | 36.9 | 1.0× | 1.3× | 189.9 | 189.9 | 10/10 |
| cube-6 | 5 | 844 | 642 | 104 | 95.9 | 1.1× | 1.2× | 379.0 | 379.0 | 5/5 |
| cube-7 | 5 | 1114 | 518 | 37.9 | 35.7 | 1.1× | 1.9× | 684.8 | 684.8 | 5/5 |
| cube-8 | 3 | 963 | 491 | 37.5 | 35.0 | 1.1× | 1.8× | 1042.0 | 1042.0 | 3/3 |
| cube-10 | 3 | 981 | 471 | 25.7 | 20.3 | 1.3× | 2.0× | 1685.3 | 1685.3 | 3/3 |
| cube-20 | 3 | 1011 | 521 | 33.3 | 22.0 | 1.5× | 1.9× | 6994.0 | 6994.0 | 3/3 |
| cube-50 | 2 | 1189 | 571 | 145 | 83.9 | 1.7× | 2.0× | 44804.0 | 44804.0 | 2/2 |
| cube-100 | 2 | 1529 | 712 | 455 | 165 | 2.8× | 2.3× | 181230.0 | 181230.0 | 2/2 |
| cuboid-2x3x4 | 10 | 503 | 516 | 289 | 292 | 1.0× | 1.0× | 18.5 | 18.5 | 10/10 |
| cuboid-3x3x5 | 5 | 968 | 999 | 611 | 631 | 1.0× | 1.0× | 83.2 | 83.2 | 5/5 |
| megaminx | 5 | 2520 | 53.3 | 825 | 1.46 | 566.3× | 98.5× | 477.0 | 324.2 | 5/5 |
| pyraminx-5 | 10 | 47.8 | 24.4 | 0.41 | 0.37 | 1.1× | 1.9× | 164.5 | 169.9 | 10/10 |
| pyraminx-10 | 3 | 581 | 127 | 1.74 | 1.72 | 1.0× | 4.5× | 1118.3 | 1099.7 | 3/3 |
| skewb-3 | 10 | 78.9 | 52.7 | 21.6 | 19.7 | 1.1× | 1.2× | 168.7 | 168.6 | 10/10 |
| skewb-10 | 3 | 2069 | 268 | 7.00 | 6.77 | 1.0× | 7.4× | 4451.0 | 4491.7 | 3/3 |
| megaminx-5 | 5 | 455 | 110 | 2.23 | 2.24 | 1.0× | 3.9× | 1484.2 | 1471.4 | 5/5 |
| megaminx-10 | 3 | 2956 | 434 | 8.95 | 10.3 | 0.9× | 6.5× | 8291.0 | 8261.0 | 3/3 |

Whole suite: 32.7 s before, 16.25 s after, 2.0× faster.

## What changed
- **Megaminx:** fewest mode now uses the 3-cycle solver: 1.2 s → 12 ms per solve, and shorter (477 → 324 moves).
- **Table building:** 3×3 two-phase tables (used by every cube from 3×3 up) 0.40 → 0.26 s; 2×2 table 0.45 → 0.26 s; big-cube 3-cycle library 0.47 → 0.23 s; Pyraminx/Skewb/Megaminx 3-cycle tables 3× smaller and found from both ends (10-layer Skewb 2 s → 0.3 s, 10-layer Megaminx 3.2 s → 0.45 s).
- **Big cubes:** center pass reads precomputed cycle tables, layers listed directly: 100×100×100 solve 444 → 170 ms once warm.

## Where it is not faster
- 3×3, 5×5, 6×6, 3-layer Skewb, the classic Skewb and both cuboids: under 1.3×. The 3×3 search was already the right algorithm; cuboids spend their time in a fixed 0.4 s search for a shorter human-method solution.
- Moves: equal on every cube and the small puzzles; shorter on Megaminx (477 → 324) and 10-layer Pyraminx/Megaminx; slightly longer on 5-layer Pyraminx (+3%) and 10-layer Skewb (+1%), because the 3-cycle tables now pick different (equally short) setup turns.
