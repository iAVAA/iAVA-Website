/** Compact 3D A* on a voxel grid, 26-connected, with an exploration log for animation. */

export type Vec3 = readonly [number, number, number];

export interface Grid3 {
  size: Vec3;
  /** 1 = blocked, indexed by index(). */
  cells: Uint8Array;
}

export interface SearchResult {
  path: Vec3[];
  /** Cells in the order they were expanded (closed), for animation. */
  visited: Vec3[];
}

export function index(size: Vec3, [x, y, z]: Vec3): number {
  return x + size[0] * (y + size[1] * z);
}

export function inBounds(size: Vec3, [x, y, z]: Vec3): boolean {
  return x >= 0 && y >= 0 && z >= 0 && x < size[0] && y < size[1] && z < size[2];
}

/** Mulberry32: tiny seeded PRNG so mazes are reproducible in tests. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomGrid(size: Vec3, density: number, seed: number, keep: Vec3[] = []): Grid3 {
  const r = rng(seed);
  const cells = new Uint8Array(size[0] * size[1] * size[2]);
  for (let i = 0; i < cells.length; i++) cells[i] = r() < density ? 1 : 0;
  for (const k of keep) cells[index(size, k)] = 0;
  return { size, cells };
}

const NEIGHBOURS: Vec3[] = [];
for (let dx = -1; dx <= 1; dx++)
  for (let dy = -1; dy <= 1; dy++)
    for (let dz = -1; dz <= 1; dz++) if (dx || dy || dz) NEIGHBOURS.push([dx, dy, dz]);

function octile(a: Vec3, b: Vec3): number {
  const d = [Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])].sort(
    (p, q) => p - q,
  ) as [number, number, number];
  // 3D octile distance: diagonal moves cost sqrt(3), face-diagonals sqrt(2).
  return (Math.SQRT2 - 1) * d[1] + (Math.sqrt(3) - Math.SQRT2) * d[0] + d[2];
}

/** Binary min-heap keyed by f-score. */
class Heap {
  private items: { i: number; f: number }[] = [];
  get size() {
    return this.items.length;
  }
  push(i: number, f: number) {
    const a = this.items;
    a.push({ i, f });
    let n = a.length - 1;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if ((a[p] as { f: number }).f <= f) break;
      [a[n], a[p]] = [a[p] as { i: number; f: number }, a[n] as { i: number; f: number }];
      n = p;
    }
  }
  pop(): number {
    const a = this.items;
    const top = a[0] as { i: number };
    const last = a.pop() as { i: number; f: number };
    if (a.length) {
      a[0] = last;
      let n = 0;
      for (;;) {
        const l = 2 * n + 1;
        const r = l + 1;
        let m = n;
        if (l < a.length && (a[l] as { f: number }).f < (a[m] as { f: number }).f) m = l;
        if (r < a.length && (a[r] as { f: number }).f < (a[m] as { f: number }).f) m = r;
        if (m === n) break;
        [a[n], a[m]] = [a[m] as { i: number; f: number }, a[n] as { i: number; f: number }];
        n = m;
      }
    }
    return top.i;
  }
}

export function astar(grid: Grid3, start: Vec3, goal: Vec3): SearchResult {
  const { size, cells } = grid;
  const n = cells.length;
  const g = new Float64Array(n).fill(Number.POSITIVE_INFINITY);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const coord = (i: number): Vec3 => {
    const x = i % size[0];
    const y = Math.floor(i / size[0]) % size[1];
    const z = Math.floor(i / (size[0] * size[1]));
    return [x, y, z];
  };
  const s = index(size, start);
  const t = index(size, goal);
  const open = new Heap();
  g[s] = 0;
  open.push(s, octile(start, goal));
  const visited: Vec3[] = [];

  while (open.size) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const c = coord(cur);
    visited.push(c);
    if (cur === t) {
      const path: Vec3[] = [];
      for (let i = cur; i !== -1; i = from[i] as number) path.push(coord(i));
      return { path: path.reverse(), visited };
    }
    for (const d of NEIGHBOURS) {
      const nb: Vec3 = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
      if (!inBounds(size, nb)) continue;
      const ni = index(size, nb);
      if (cells[ni] || closed[ni]) continue;
      const step = Math.hypot(d[0], d[1], d[2]);
      const cand = (g[cur] as number) + step;
      if (cand < (g[ni] as number)) {
        g[ni] = cand;
        from[ni] = cur;
        open.push(ni, cand + octile(nb, goal));
      }
    }
  }
  return { path: [], visited };
}
