/**
 * A 3D voxel grid. Cells are indexed x + w * (z + d * y), so a horizontal layer (fixed y) is
 * one contiguous slice. A cell is either free or a wall; moving between free cells costs the
 * Euclidean length of the step (1, sqrt 2 or sqrt 3).
 */
export type Connectivity = 6 | 26;
export type HeuristicId = "manhattan" | "euclidean" | "octile";

export interface Grid {
  readonly w: number;
  readonly h: number;
  readonly d: number;
  readonly walls: Uint8Array;
}

export function createGrid(w: number, h: number, d: number): Grid {
  return { w, h, d, walls: new Uint8Array(w * h * d) };
}

export function cloneGrid(g: Grid): Grid {
  return { w: g.w, h: g.h, d: g.d, walls: g.walls.slice() };
}

export function size(g: Grid): number {
  return g.w * g.h * g.d;
}

export function index(g: Grid, x: number, y: number, z: number): number {
  return x + g.w * (z + g.d * y);
}

export function inBounds(g: Grid, x: number, y: number, z: number): boolean {
  return x >= 0 && y >= 0 && z >= 0 && x < g.w && y < g.h && z < g.d;
}

export interface Cell {
  x: number;
  y: number;
  z: number;
}

export function coords(g: Grid, i: number): Cell {
  const x = i % g.w;
  const r = (i - x) / g.w;
  const z = r % g.d;
  return { x, y: (r - z) / g.d, z };
}

export function isWall(g: Grid, i: number): boolean {
  return g.walls[i] === 1;
}

interface Move {
  dx: number;
  dy: number;
  dz: number;
  cost: number;
  /** Offsets (flattened x,y,z triples) of the cells a diagonal move squeezes past. */
  via: number[];
}

function buildMoves(connectivity: Connectivity): Move[] {
  const out: Move[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const k = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
        if (k === 0 || (connectivity === 6 && k > 1)) continue;
        const via: number[] = [];
        // No corner cutting: every cell in the move's bounding box must be free.
        for (const a of dx ? [0, dx] : [0]) {
          for (const b of dy ? [0, dy] : [0]) {
            for (const c of dz ? [0, dz] : [0]) {
              const kk = Math.abs(a) + Math.abs(b) + Math.abs(c);
              if (kk === 0 || kk === k) continue;
              via.push(a, b, c);
            }
          }
        }
        out.push({ dx, dy, dz, cost: Math.sqrt(k), via });
      }
    }
  }
  return out;
}

const MOVES: Record<Connectivity, Move[]> = { 6: buildMoves(6), 26: buildMoves(26) };

/**
 * Writes the free neighbours of cell i into out/outCost and returns how many there are.
 * The buffers must hold at least 26 entries.
 */
export function neighbors(
  g: Grid,
  i: number,
  connectivity: Connectivity,
  out: Int32Array,
  outCost: Float64Array,
): number {
  const x = i % g.w;
  const r = (i - x) / g.w;
  const z = r % g.d;
  const y = (r - z) / g.d;
  const walls = g.walls;
  let n = 0;
  for (const m of MOVES[connectivity]) {
    const nx = x + m.dx;
    const ny = y + m.dy;
    const nz = z + m.dz;
    if (nx < 0 || ny < 0 || nz < 0 || nx >= g.w || ny >= g.h || nz >= g.d) continue;
    const ni = nx + g.w * (nz + g.d * ny);
    if (walls[ni]) continue;
    let blocked = false;
    for (let k = 0; k < m.via.length; k += 3) {
      const vi =
        x + (m.via[k] ?? 0) + g.w * (z + (m.via[k + 2] ?? 0) + g.d * (y + (m.via[k + 1] ?? 0)));
      if (walls[vi]) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    out[n] = ni;
    outCost[n] = m.cost;
    n++;
  }
  return n;
}

/** Length of a single step between two adjacent cells. */
export function stepCost(g: Grid, a: number, b: number): number {
  const p = coords(g, a);
  const q = coords(g, b);
  const k = Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + Math.abs(p.z - q.z);
  return Math.sqrt(k);
}

export function pathCost(g: Grid, path: readonly number[]): number {
  let c = 0;
  for (let i = 1; i < path.length; i++) c += stepCost(g, path[i - 1] ?? 0, path[i] ?? 0);
  return c;
}

const R2 = Math.SQRT2 - 1;
const R3 = Math.sqrt(3) - Math.SQRT2;

export function heuristic(id: HeuristicId, a: Cell, b: Cell): number {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  const dz = Math.abs(a.z - b.z);
  if (id === "manhattan") return dx + dy + dz;
  if (id === "euclidean") return Math.sqrt(dx * dx + dy * dy + dz * dz);
  // 3D octile: the exact cost on an empty 26-connected grid; a lower bound on 6.
  const hi = Math.max(dx, dy, dz);
  const lo = Math.min(dx, dy, dz);
  const mid = dx + dy + dz - hi - lo;
  return hi + R2 * mid + R3 * lo;
}

/** Whether the heuristic never overestimates, so A* is guaranteed optimal. */
export function isAdmissible(id: HeuristicId, connectivity: Connectivity): boolean {
  return !(id === "manhattan" && connectivity === 26);
}
