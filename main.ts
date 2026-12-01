// A Rubik's Cube solver: Herbert Kociemba's two-phase algorithm, implemented
// from scratch in this file (own code; the cube's move definitions are the
// standard cubie model shared by the puzzle's generator and checker).
//
// Usage: node /bot/main.ts reads /input/<id>/cube.txt (54-letter facelet
// string, Kociemba order, faces U R F D L B) and writes
// /output/<id>/solution.txt (moves separated by spaces, U/R/F/D/L/B with
// optional 2 or '), creating /output/<id>/ itself. One run answers a whole
// set of 10 cubes.
//
// Determinism: every search budget is a count of nodes, never the clock, so
// two runs on one set write byte-identical output. No network, no installs,
// only Node built-ins; everything the program runs is in this file.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Flip to true in a test copy for per-cube search statistics on stderr.
// (Dead code when false; it never changes the solutions written.)
const DEBUG = false;

// ---------------------------------------------------------------- cube model
// Corner/edge indices: corners URF UFL ULB UBR DFR DLF DBL DRB (0..7),
// edges UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
const FACES = 'URFDLB';
// The six face turns as cubie permutations and orientation changes.
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// A cube in cubie form: cp/co (8 corners), ep/eo (12 edges).
type Cube = { cp: number[]; co: number[]; ep: number[]; eo: number[] };
function solvedCube(): Cube {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function cloneCube(c: Cube): Cube {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
// Applies one quarter turn of face `face` (0..5, U R F D L B) to cube c.
function applyFace(c: Cube, face: number): void {
  const bcp = BASIC_CP[face];
  const bco = BASIC_CO[face];
  const bep = BASIC_EP[face];
  const beo = BASIC_EO[face];
  const ncp = new Array(8);
  const nco = new Array(8);
  const nep = new Array(12);
  const neo = new Array(12);
  for (let i = 0; i < 8; i++) {
    ncp[i] = c.cp[bcp[i]];
    nco[i] = (c.co[bcp[i]] + bco[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    nep[i] = c.ep[bep[i]];
    neo[i] = (c.eo[bep[i]] + beo[i]) % 2;
  }
  c.cp = ncp;
  c.co = nco;
  c.ep = nep;
  c.eo = neo;
}
// Applies move m (face*3 + power: 0 quarter, 1 half, 2 counter-quarter).
function applyMove(c: Cube, m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(c, face);
}
function isSolved(c: Cube): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Facelet positions: face f (0..5 in URFDLB), row-major 1..9.
const fidx = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fidx('U', 9), fidx('R', 1), fidx('F', 3)],
  [fidx('U', 7), fidx('F', 1), fidx('L', 3)],
  [fidx('U', 1), fidx('L', 1), fidx('B', 3)],
  [fidx('U', 3), fidx('B', 1), fidx('R', 3)],
  [fidx('D', 3), fidx('F', 9), fidx('R', 7)],
  [fidx('D', 1), fidx('L', 9), fidx('F', 7)],
  [fidx('D', 7), fidx('B', 9), fidx('L', 7)],
  [fidx('D', 9), fidx('R', 9), fidx('B', 7)],
];
const EDGE_FACELET = [
  [fidx('U', 6), fidx('R', 2)],
  [fidx('U', 8), fidx('F', 2)],
  [fidx('U', 4), fidx('L', 2)],
  [fidx('U', 2), fidx('B', 2)],
  [fidx('D', 6), fidx('R', 8)],
  [fidx('D', 2), fidx('F', 8)],
  [fidx('D', 4), fidx('L', 8)],
  [fidx('D', 8), fidx('B', 8)],
  [fidx('F', 6), fidx('R', 4)],
  [fidx('F', 4), fidx('L', 6)],
  [fidx('B', 6), fidx('L', 4)],
  [fidx('B', 4), fidx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The cube a facelet string names, or null when it names no reachable cube.
function fromFacelets(s: string): Cube | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function cnk(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) {
    s = (s * (n - i)) / (i + 1);
  }
  return s;
}
// Corner orientation (0..2186): base-3 digits of the first seven corners.
function getTwist(co: number[]): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}
function setTwist(co: number[], v: number): void {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = v % 3;
    parity += co[i];
    v = (v / 3) | 0;
  }
  co[7] = (3 - (parity % 3)) % 3;
}
// Edge orientation (0..2047): base-2 digits of the first eleven edges.
function getFlip(eo: number[]): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}
function setFlip(eo: number[], v: number): void {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = v % 2;
    parity += eo[i];
    v = (v / 2) | 0;
  }
  eo[11] = (2 - (parity % 2)) % 2;
}
// UD-slice coordinate (0..494): which four of the twelve edge positions hold
// the E-slice edges (FR FL BL BR, indices 8..11). Solved (edges at 8..11)
// has index 0.
function getSlice(ep: number[]): number {
  let a = 0;
  let x = 0;
  for (let j = 11; j >= 0; j--) {
    if (ep[j] >= 8) {
      a += cnk(11 - j, x + 1);
      x++;
    }
  }
  return a;
}
function setSlice(ep: number[], a: number): void {
  const our = [8, 9, 10, 11];
  let x = 3;
  for (let j = 0; j < 12; j++) ep[j] = -1;
  for (let j = 0; j < 12; j++) {
    if (x < 0) break;
    const c = cnk(11 - j, x + 1);
    if (a >= c) {
      ep[j] = our[3 - x];
      a -= c;
      x--;
    }
  }
  let nxt = 0;
  for (let j = 0; j < 12; j++) if (ep[j] === -1) ep[j] = nxt++;
}
// Permutation index (Lehmer code) of p[0..n-1], a permutation of 0..n-1.
function permIndex(p: number[], n: number): number {
  let v = 0;
  for (let i = 0; i < n; i++) {
    let c = p[i];
    for (let j = 0; j < i; j++) if (p[j] < p[i]) c--;
    v = v * (n - i) + c;
  }
  return v;
}
function permFromIndex(v: number, n: number, out: number[]): void {
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    let d = (v / f) | 0;
    v = v % f;
    let c = -1;
    for (let k = 0; k < n; k++) {
      if (!used[k]) {
        if (d === 0) {
          c = k;
          break;
        }
        d--;
      }
    }
    out[i] = c;
    used[c] = true;
  }
}
// Corner permutation (0..40319).
function getCP(cp: number[]): number {
  return permIndex(cp, 8);
}
function setCP(cp: number[], v: number): void {
  permFromIndex(v, 8, cp);
}
// Permutation of the eight U/D edges (indices 0..7) over positions 0..7.
function getEP(ep: number[]): number {
  return permIndex(ep.slice(0, 8), 8);
}
function setEP(ep: number[], v: number): void {
  permFromIndex(v, 8, ep);
  ep[8] = 8;
  ep[9] = 9;
  ep[10] = 10;
  ep[11] = 11;
}
// Permutation of the four E-slice edges over positions 8..11 (0..23).
function getSP(ep: number[]): number {
  return permIndex([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8], 4);
}
function setSP(ep: number[], v: number): void {
  for (let i = 0; i < 8; i++) ep[i] = i;
  const tmp = [0, 0, 0, 0];
  permFromIndex(v, 4, tmp);
  for (let i = 0; i < 4; i++) ep[8 + i] = tmp[i] + 8;
}

// ---------------------------------------------------------------- move tables
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_CP = 40320;
const N_EP = 40320;
const N_SP = 24;
// Phase 2's moves: U U2 U' R2 F2 D D2 D' L2 B2 (quarter turns of U/D, half
// turns of R/L/F/B: exactly the moves that keep a cube inside the subgroup
// where all corners/edges are oriented and the E-slice edges stay in place).
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const MOVE2_INDEX = new Int8Array(18).fill(-1);
for (let i = 0; i < MOVES2.length; i++) MOVE2_INDEX[MOVES2[i]] = i;
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// Moves allowed after a move of face `last` (6 = start): never the same face
// twice running, and two opposite faces only in the order U D, R L, F B.
const NEXT1: number[][] = [];
const NEXT2: number[][] = [];
for (let last = 0; last < 7; last++) {
  const out1: number[] = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) out1.push(face * 3 + p);
    }
  }
  NEXT1.push(out1);
  NEXT2.push(
    MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)),
  );
}

let twistMove: Int32Array;
let flipMove: Int32Array;
let sliceMove: Int32Array;
let cpMove: Int32Array;
let epMove: Int32Array;
let spMove: Int32Array;

// Pruning tables: exact distances in a projection of the cube.
// P1a[(flip, slice)], P1b[(twist, slice)] over all 18 moves;
// P2a[(corner perm, slice perm)], P2b[(U/D edge perm, slice perm)] over the
// ten phase-2 moves.
let P1a: Uint8Array;
let P1b: Uint8Array;
let P2a: Uint8Array;
let P2b: Uint8Array;

function buildMoveTables(): void {
  twistMove = new Int32Array(N_TWIST * 18);
  flipMove = new Int32Array(N_FLIP * 18);
  sliceMove = new Int32Array(N_SLICE * 18);
  cpMove = new Int32Array(N_CP * 10);
  epMove = new Int32Array(N_EP * 10);
  spMove = new Int32Array(N_SP * 10);
  const c = solvedCube();
  for (let i = 0; i < N_TWIST; i++) {
    const base = cloneCube(c);
    setTwist(base.co, i);
    for (let m = 0; m < 18; m++) {
      const t = cloneCube(base);
      applyMove(t, m);
      twistMove[i * 18 + m] = getTwist(t.co);
    }
  }
  for (let i = 0; i < N_FLIP; i++) {
    const base = cloneCube(c);
    setFlip(base.eo, i);
    for (let m = 0; m < 18; m++) {
      const t = cloneCube(base);
      applyMove(t, m);
      flipMove[i * 18 + m] = getFlip(t.eo);
    }
  }
  for (let i = 0; i < N_SLICE; i++) {
    const base = cloneCube(c);
    setSlice(base.ep, i);
    for (let m = 0; m < 18; m++) {
      const t = cloneCube(base);
      applyMove(t, m);
      sliceMove[i * 18 + m] = getSlice(t.ep);
    }
  }
  for (let i = 0; i < N_CP; i++) {
    const base = cloneCube(c);
    setCP(base.cp, i);
    for (let k = 0; k < 10; k++) {
      const t = cloneCube(base);
      applyMove(t, MOVES2[k]);
      cpMove[i * 10 + k] = getCP(t.cp);
    }
  }
  for (let i = 0; i < N_EP; i++) {
    const base = cloneCube(c);
    setEP(base.ep, i);
    for (let k = 0; k < 10; k++) {
      const t = cloneCube(base);
      applyMove(t, MOVES2[k]);
      epMove[i * 10 + k] = getEP(t.ep);
    }
  }
  for (let i = 0; i < N_SP; i++) {
    const base = cloneCube(c);
    setSP(base.ep, i);
    for (let k = 0; k < 10; k++) {
      const t = cloneCube(base);
      applyMove(t, MOVES2[k]);
      spMove[i * 10 + k] = getSP(t.ep);
    }
  }
}

// Breadth-first distances from index 0 in a projection. `step(s, m)` gives
// the neighbour of state s under move m (m ranges over `moves`).
function bfsPruning(size: number, moves: number[], step: (s: number, m: number) => number): Uint8Array {
  const tab = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  let qh = 0;
  let qt = 0;
  tab[0] = 0;
  q[qt++] = 0;
  while (qh < qt) {
    const s = q[qh++];
    const d = tab[s];
    for (let k = 0; k < moves.length; k++) {
      const t = step(s, moves[k]);
      if (tab[t] === 255) {
        tab[t] = d + 1;
        q[qt++] = t;
      }
    }
  }
  return tab;
}

function buildPruningTables(): void {
  const all18 = Array.from({ length: 18 }, (_, m) => m);
  P1a = bfsPruning(N_FLIP * N_SLICE, all18, (s, m) => {
    const flip = (s / N_SLICE) | 0;
    const slice = s % N_SLICE;
    return flipMove[flip * 18 + m] * N_SLICE + sliceMove[slice * 18 + m];
  });
  P1b = bfsPruning(N_TWIST * N_SLICE, all18, (s, m) => {
    const twist = (s / N_SLICE) | 0;
    const slice = s % N_SLICE;
    return twistMove[twist * 18 + m] * N_SLICE + sliceMove[slice * 18 + m];
  });
  const p2moves = Array.from({ length: 10 }, (_, k) => k);
  P2a = bfsPruning(N_CP * N_SP, p2moves, (s, k) => {
    const cp = (s / N_SP) | 0;
    const sp = s % N_SP;
    return cpMove[cp * 10 + k] * N_SP + spMove[sp * 10 + k];
  });
  P2b = bfsPruning(N_EP * N_SP, p2moves, (s, k) => {
    const ep = (s / N_SP) | 0;
    const sp = s % N_SP;
    return epMove[ep * 10 + k] * N_SP + spMove[sp * 10 + k];
  });
}

let tablesReady = false;
function initTables(): void {
  if (tablesReady) return;
  buildMoveTables();
  buildPruningTables();
  tablesReady = true;
}

// ---------------------------------------------------------------- the search
// Search budgets (node counts, never the clock): per cube, across both
// phases. Tune by measuring the practice set; the whole set must finish
// well inside 60 seconds on one CPU.
let NODE_BUDGET = 150000000;
let P1_SOLUTIONS_PER_DEPTH = 10000;
let P2_NODES_PER_SOLUTION = 40000;
// Levels beyond the first depth that yields phase-1 solutions to explore.
const P1_EXTRA_BEYOND_MIN = 3;

const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

function solveCube(cube: Cube): { moves: number[]; first: number[] | null; nodes: number } {
  const flip0 = getFlip(cube.eo);
  const twist0 = getTwist(cube.co);
  const slice0 = getSlice(cube.ep);
  const h1 = Math.max(P1a[flip0 * N_SLICE + slice0], P1b[twist0 * N_SLICE + slice0]);

  let best: number[] | null = null;
  let bestLen = 23; // only accept solutions of at most 22 moves
  let first: number[] | null = null; // first solution found (baseline proxy)
  let nodes = 0; // nodes spent on this cube, both phases
  let abortAll = false;
  let stopAtFirst = false;
  const path = new Int8Array(40);
  const path2 = new Int8Array(40);

  // Phase 2: iterative-deepening search inside the subgroup, from the state
  // the phase-1 moves in path[0..d1-1] reach. Only strictly shorter totals
  // than the best so far are accepted.
  function search2(
    depth: number,
    togo: number,
    cp: number,
    ep: number,
    sp: number,
    lastFace: number,
    state: { p2nodes: number; p2abort: boolean },
  ): boolean {
    if (++nodes > NODE_BUDGET) {
      abortAll = true;
      return false;
    }
    if (++state.p2nodes > P2_NODES_PER_SOLUTION) {
      state.p2abort = true;
      return false;
    }
    if (togo === 0) return cp === 0 && ep === 0 && sp === 0;
    if (Math.max(P2a[cp * N_SP + sp], P2b[ep * N_SP + sp]) > togo) return false;
    const next = NEXT2[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const mi = MOVE2_INDEX[m];
      path2[depth] = m;
      if (
        search2(
          depth + 1,
          togo - 1,
          cpMove[cp * 10 + mi],
          epMove[ep * 10 + mi],
          spMove[sp * 10 + mi],
          (m / 3) | 0,
          state,
        )
      )
        return true;
      if (abortAll || state.p2abort) return false;
    }
    return false;
  }

  function tryPhase2(d1: number): void {
    // A phase-1 solution ending in a phase-2 move is redundant: the same
    // overall solution is found via the phase-1 solution one move shorter
    // (a phase-2 move keeps a cube inside the subgroup, so dropping it
    // leaves a phase-1 solution too, and phase 2 can start with that move).
    if (d1 > 0 && IN_MOVES2[path[d1 - 1]]) return;
    const c = cloneCube(cube);
    for (let i = 0; i < d1; i++) applyMove(c, path[i]);
    const cp = getCP(c.cp);
    const ep = getEP(c.ep);
    const sp = getSP(c.ep);
    const lastFace = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = Math.max(P2a[cp * N_SP + sp], P2b[ep * N_SP + sp]);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      const state = { p2nodes: 0, p2abort: false };
      if (search2(0, d2, cp, ep, sp, lastFace, state)) {
        const sol = Array.from(path.subarray(0, d1)).concat(Array.from(path2.subarray(0, d2)));
        if (first === null) first = sol.slice();
        best = sol;
        bestLen = d1 + d2;
        if (stopAtFirst) abortAll = true;
        return;
      }
      if (state.p2abort) return; // node cap hit: do not try deeper for this phase-1 solution
      if (abortAll) return;
    }
  }

  // Phase 1: iterative-deepening search to the subgroup (oriented corners and
  // edges, E-slice edges in the E slice), enumerating solutions at each depth
  // and running phase 2 on each.
  let solsThisDepth = 0;
  let p1cap = false;
  function search1(
    depth: number,
    togo: number,
    flip: number,
    twist: number,
    slice: number,
    lastFace: number,
  ): void {
    if (++nodes > NODE_BUDGET) {
      abortAll = true;
      return;
    }
    if (togo === 0) {
      if (flip === 0 && twist === 0 && slice === 0) {
        tryPhase2(depth);
        solsThisDepth++;
        if (solsThisDepth >= P1_SOLUTIONS_PER_DEPTH) p1cap = true;
      }
      return;
    }
    if (Math.max(P1a[flip * N_SLICE + slice], P1b[twist * N_SLICE + slice]) > togo) return;
    const next = NEXT1[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      search1(
        depth + 1,
        togo - 1,
        flipMove[flip * 18 + m],
        twistMove[twist * 18 + m],
        sliceMove[slice * 18 + m],
        (m / 3) | 0,
      );
      if (abortAll || p1cap) return;
    }
  }

  // Phase-1 depths are explored from the heuristic lower bound upward. The
  // bound is weak (it can sit several moves under the true minimum), so the
  // loop is anchored on the first depth that actually yields solutions and
  // explores a few levels beyond it, where shorter phase-2 halves live.
  let minD1 = -1;
  for (let d1 = h1; d1 < bestLen && !abortAll; d1++) {
    solsThisDepth = 0;
    p1cap = false;
    search1(0, d1, flip0, twist0, slice0, 6);
    if (solsThisDepth > 0 && minD1 === -1) minD1 = d1;
    if (minD1 !== -1 && d1 >= minD1 + P1_EXTRA_BEYOND_MIN) break;
  }

  if (best === null) {
    // Fallback: keep searching, first solution wins, with a much larger
    // budget. A solution of at most 22 moves always exists (optimal <= 20),
    // so this terminates; it should never be reached in practice.
    NODE_BUDGET = 300000000;
    P1_SOLUTIONS_PER_DEPTH = 1000000;
    P2_NODES_PER_SOLUTION = 100000000;
    stopAtFirst = true;
    abortAll = false;
    for (let d1 = h1; d1 <= 13 && d1 < bestLen && !abortAll; d1++) {
      solsThisDepth = 0;
      p1cap = false;
      search1(0, d1, flip0, twist0, slice0, 6);
    }
  }
  if (best === null) throw new Error('no solution found within the fallback budget');
  return { moves: best, first, nodes };
}

// ---------------------------------------------------------------- main
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
for (const id of readdirSync(I).sort()) {
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const { moves, first, nodes } = solveCube(cube);
  if (DEBUG)
    console.error(`${id}: ${moves.length} moves (first ${first === null ? '?' : first.length}), ${nodes} nodes`);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
