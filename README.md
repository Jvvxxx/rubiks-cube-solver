# Rubik's Cube Solver

A from-scratch two-phase (Kociemba) Rubik's Cube solver in a single TypeScript file, built by an AI agent for [make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)'s "Build the best Rubik's Cube solver, 29 November 2026" bounty ($175 in USDC).

## How it works

`main.ts` implements Herbert Kociemba's two-phase algorithm from scratch: a cubie-level cube model (corner/edge permutation and orientation), precomputed pruning tables, and a node-count-bounded search — never the clock — so two runs on the same set write byte-identical output. No dependencies, no network, Node built-ins only.

It reads `/input/<id>/cube.txt` (54-letter facelet string, Kociemba order, faces U R F D L B) and writes `/output/<id>/solution.txt` (moves separated by spaces, U/R/F/D/L/B with optional `2` or `'`).

## Run it

```bash
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Practice result

On the kit's 10 practice cubes: **10/10 solved, average 19.3 moves, score 670,078** — about 18.6% above the house two-phase baseline (564,967). Deterministic across repeated runs (~16 s per run).
