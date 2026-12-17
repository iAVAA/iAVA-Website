import { type Cell, createGrid, type Grid, inBounds, index, neighbors, size } from "./grid";
import { IndexedHeap } from "./heap";

/** Small, fast, seedable PRNG (mulberry32). Returns floats in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whether goal can be reached from start with face moves only (the stricter connectivity). */
export function isConnected(g: Grid, start: number, goal: number): boolean {
  if (g.walls[start] || g.walls[goal]) return false;
  const n = size(g);
  const seen = new Uint8Array(n);
  const queue = new Int32Array(n);
  const nb = new Int32Array(26);
  const nc = new Float64Array(26);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  seen[start] = 1;
  while (head < tail) {
    const cur = queue[head++] ?? 0;
    if (cur === goal) return true;
    const count = neighbors(g, cur, 6, nb, nc);
    for (let k = 0; k < count; k++) {
      const i = nb[k] ?? 0;
      if (seen[i]) continue;
      seen[i] = 1;
      queue[tail++] = i;
    }
  }
  return false;
}

/**
 * Makes goal reachable from start by knocking down as few walls as possible: a Dijkstra over
 * every cell where walls are expensive but passable, then clearing the walls on that route.
 * Returns how many walls were removed.
 */
export function carvePath(g: Grid, start: number, goal: number, wallCost = 12): number {
  const n = size(g);
  const dist = new Float64Array(n).fill(Infinity);
  const parent = new Int32Array(n).fill(-1);
  const heap = new IndexedHeap(n);
  const open = createGrid(g.w, g.h, g.d);
  const nb = new Int32Array(26);
  const nc = new Float64Array(26);
  dist[start] = 0;
  heap.set(start, 0);
  while (heap.size > 0) {
    const cur = heap.pop();
    if (cur === goal) break;
    const count = neighbors(open, cur, 6, nb, nc);
    for (let k = 0; k < count; k++) {
      const i = nb[k] ?? 0;
      const nd = (dist[cur] ?? 0) + (g.walls[i] ? wallCost : 1);
      if (nd < (dist[i] ?? Infinity)) {
        dist[i] = nd;
        parent[i] = cur;
        heap.set(i, nd);
      }
    }
  }
  let removed = 0;
  for (let i = goal; i >= 0; i = parent[i] ?? -1) {
    if (g.walls[i]) {
      g.walls[i] = 0;
      removed++;
    }
  }
  return removed;
}

export interface MazeOptions {
  w: number;
  h: number;
  d: number;
  seed: number;
  start: Cell;
  goal: Cell;
  /** 0..1, how cluttered the volume is. */
  density?: number;
}

/**
 * A seeded 3D obstacle course that stays readable from outside: wall segments rising from the
 * floor to random heights (a ruined maze), a few floating platforms to fly under or over, and
 * loose voxels. Afterwards start and goal are cleared and, if needed, joined by carving the
 * cheapest tunnel, so every maze is solvable.
 */
export function generateMaze({ w, h, d, seed, start, goal, density = 0.5 }: MazeOptions): Grid {
  const g = createGrid(w, h, d);
  const rand = rng(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const set = (x: number, y: number, z: number) => {
    if (inBounds(g, x, y, z)) g.walls[index(g, x, y, z)] = 1;
  };

  const segments = Math.round(((w * d) / 16) * (0.6 + density));
  for (let k = 0; k < segments; k++) {
    const len = int(3, 8);
    const alongX = rand() < 0.5;
    const x0 = int(0, w - 1);
    const z0 = int(0, d - 1);
    const top = int(2, h);
    for (let t = 0; t < len; t++) {
      const x = alongX ? x0 + t : x0;
      const z = alongX ? z0 : z0 + t;
      for (let y = 0; y < top; y++) set(x, y, z);
    }
  }

  const platforms = int(2, 3);
  for (let k = 0; k < platforms; k++) {
    const pw = int(4, 8);
    const pd = int(4, 8);
    const px = int(0, w - pw);
    const pz = int(0, d - pd);
    const py = int(3, Math.max(3, h - 3));
    for (let z = pz; z < pz + pd; z++) for (let x = px; x < px + pw; x++) set(x, py, z);
  }

  const loose = Math.round(w * h * d * 0.012 * (0.5 + density));
  for (let k = 0; k < loose; k++) set(int(0, w - 1), int(1, h - 1), int(0, d - 1));

  const s = index(g, start.x, start.y, start.z);
  const t = index(g, goal.x, goal.y, goal.z);
  g.walls[s] = 0;
  g.walls[t] = 0;
  if (!isConnected(g, s, t)) carvePath(g, s, t);
  return g;
}
