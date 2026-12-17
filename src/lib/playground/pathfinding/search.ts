import {
  type Cell,
  type Connectivity,
  coords,
  type Grid,
  type HeuristicId,
  heuristic,
  neighbors,
  pathCost,
  size,
} from "./grid";
import { IndexedHeap } from "./heap";

/**
 * Grid searches written as step functions: each step() expands one node and reports which node
 * it closed and which nodes it added to the frontier, so the UI can animate the search as it
 * happens. solve() runs a search to completion and times it.
 */
export type AlgorithmId = "astar" | "dijkstra" | "bfs" | "greedy" | "bidirectional";
export const ALGORITHMS: readonly AlgorithmId[] = [
  "astar",
  "dijkstra",
  "bfs",
  "greedy",
  "bidirectional",
];

/** Whether the algorithm uses the heuristic at all. */
export function usesHeuristic(id: AlgorithmId): boolean {
  return id === "astar" || id === "greedy" || id === "bidirectional";
}

export interface SearchOptions {
  connectivity: Connectivity;
  heuristic: HeuristicId;
}

export interface SearchResult {
  found: boolean;
  /** Cell indices from start to goal, empty when there is no path. */
  path: number[];
  /** Sum of step lengths along the path (Infinity when there is none). */
  cost: number;
  /** Nodes taken off the frontier and expanded. */
  expanded: number;
  /** Largest frontier (open set) size seen during the search. */
  maxFrontier: number;
}

export interface Search {
  readonly done: boolean;
  /** Node closed by the last step, or -1. */
  readonly closed: number;
  /** Nodes that entered the frontier during the last step. Reused between steps. */
  readonly opened: readonly number[];
  /** Current frontier (open set) size. */
  readonly frontier: number;
  /** Expands one node. Returns false once the search has finished. */
  step(): boolean;
  /** Set once done. */
  readonly result: SearchResult | null;
}

const EPS = 1e-9;

function cellH(g: Grid, id: HeuristicId, target: Cell): (i: number) => number {
  const c: Cell = { x: 0, y: 0, z: 0 };
  return (i) => {
    const x = i % g.w;
    const r = (i - x) / g.w;
    c.x = x;
    c.z = r % g.d;
    c.y = (r - c.z) / g.d;
    return heuristic(id, c, target);
  };
}

function walk(parent: Int32Array, from: number): number[] {
  const out: number[] = [];
  for (let n = from; n >= 0; n = parent[n] ?? -1) out.push(n);
  return out;
}

const NONE: SearchResult = { found: false, path: [], cost: Infinity, expanded: 0, maxFrontier: 0 };

abstract class Base implements Search {
  done = false;
  closed = -1;
  opened: number[] = [];
  result: SearchResult | null = null;
  protected expanded = 0;
  protected maxFrontier = 0;
  protected readonly nb = new Int32Array(26);
  protected readonly nbCost = new Float64Array(26);

  constructor(
    protected readonly g: Grid,
    protected readonly start: number,
    protected readonly goal: number,
    protected readonly opts: SearchOptions,
  ) {
    if (g.walls[start] || g.walls[goal]) {
      this.done = true;
      this.result = NONE;
    }
  }

  abstract step(): boolean;
  abstract get frontier(): number;

  protected finish(path: number[]) {
    this.done = true;
    this.result = {
      found: path.length > 0,
      path,
      cost: path.length > 0 ? pathCost(this.g, path) : Infinity,
      expanded: this.expanded,
      maxFrontier: this.maxFrontier,
    };
  }
}

type Mode = "astar" | "dijkstra" | "greedy";

/** A*, Dijkstra and greedy best-first differ only in the priority they give a node. */
class BestFirst extends Base {
  private readonly heap: IndexedHeap;
  private readonly gScore: Float64Array;
  private readonly parent: Int32Array;
  private readonly isClosed: Uint8Array;
  private readonly h: (i: number) => number;
  private readonly mode: Mode;

  constructor(g: Grid, start: number, goal: number, opts: SearchOptions, mode: Mode) {
    super(g, start, goal, opts);
    const n = size(g);
    this.heap = new IndexedHeap(n);
    this.gScore = new Float64Array(n).fill(Infinity);
    this.parent = new Int32Array(n).fill(-1);
    this.isClosed = new Uint8Array(n);
    const hf = cellH(g, opts.heuristic, coords(g, goal));
    this.h = mode === "dijkstra" ? () => 0 : hf;
    this.mode = mode;
    if (this.done) return;
    this.gScore[start] = 0;
    this.push(start);
    this.maxFrontier = 1;
  }

  get frontier() {
    return this.heap.size;
  }

  private push(i: number) {
    const gi = this.gScore[i] ?? 0;
    const hi = this.h(i);
    // A* breaks f ties towards the goal (lower h); greedy breaks h ties by lower g.
    if (this.mode === "greedy") this.heap.set(i, hi, gi);
    else this.heap.set(i, gi + hi, hi);
  }

  step(): boolean {
    if (this.done) return false;
    this.opened.length = 0;
    this.closed = -1;
    const cur = this.heap.pop();
    if (cur < 0) {
      this.finish([]);
      return false;
    }
    this.isClosed[cur] = 1;
    this.closed = cur;
    this.expanded++;
    if (cur === this.goal) {
      this.finish(walk(this.parent, cur).reverse());
      return false;
    }
    const gc = this.gScore[cur] ?? 0;
    const count = neighbors(this.g, cur, this.opts.connectivity, this.nb, this.nbCost);
    for (let k = 0; k < count; k++) {
      const nb = this.nb[k] ?? 0;
      if (this.isClosed[nb]) continue;
      const ng = gc + (this.nbCost[k] ?? 1);
      if (ng < (this.gScore[nb] ?? Infinity) - EPS) {
        this.gScore[nb] = ng;
        this.parent[nb] = cur;
        if (!this.heap.has(nb)) this.opened.push(nb);
        this.push(nb);
      }
    }
    if (this.heap.size > this.maxFrontier) this.maxFrontier = this.heap.size;
    return true;
  }
}

/** Plain breadth-first search: minimises the number of steps, not their length. */
class Bfs extends Base {
  private readonly queue: Int32Array;
  private head = 0;
  private tail = 0;
  private readonly seen: Uint8Array;
  private readonly parent: Int32Array;

  constructor(g: Grid, start: number, goal: number, opts: SearchOptions) {
    super(g, start, goal, opts);
    const n = size(g);
    this.queue = new Int32Array(n);
    this.seen = new Uint8Array(n);
    this.parent = new Int32Array(n).fill(-1);
    if (this.done) return;
    this.queue[this.tail++] = start;
    this.seen[start] = 1;
    this.maxFrontier = 1;
  }

  get frontier() {
    return this.tail - this.head;
  }

  step(): boolean {
    if (this.done) return false;
    this.opened.length = 0;
    this.closed = -1;
    if (this.head === this.tail) {
      this.finish([]);
      return false;
    }
    const cur = this.queue[this.head++] ?? 0;
    this.closed = cur;
    this.expanded++;
    if (cur === this.goal) {
      this.finish(walk(this.parent, cur).reverse());
      return false;
    }
    const count = neighbors(this.g, cur, this.opts.connectivity, this.nb, this.nbCost);
    for (let k = 0; k < count; k++) {
      const nb = this.nb[k] ?? 0;
      if (this.seen[nb]) continue;
      this.seen[nb] = 1;
      this.parent[nb] = cur;
      this.queue[this.tail++] = nb;
      this.opened.push(nb);
    }
    const frontier = this.tail - this.head;
    if (frontier > this.maxFrontier) this.maxFrontier = frontier;
    return true;
  }
}

/**
 * Bidirectional A*: one search from the start towards the goal and one from the goal towards
 * the start, each with its own heuristic. Every time a node gets a better distance from one
 * side and is already known to the other, the pair is a candidate path (mu). With consistent
 * heuristics the frontier minimum of either side is a lower bound on any undiscovered path,
 * so the search stops as soon as either minimum reaches mu.
 */
class Bidirectional extends Base {
  private readonly heaps: [IndexedHeap, IndexedHeap];
  private readonly gs: [Float64Array, Float64Array];
  private readonly parents: [Int32Array, Int32Array];
  private readonly closedSets: [Uint8Array, Uint8Array];
  private readonly hs: [(i: number) => number, (i: number) => number];
  private mu = Infinity;
  private meet = -1;

  constructor(g: Grid, start: number, goal: number, opts: SearchOptions) {
    super(g, start, goal, opts);
    const n = size(g);
    this.heaps = [new IndexedHeap(n), new IndexedHeap(n)];
    this.gs = [new Float64Array(n).fill(Infinity), new Float64Array(n).fill(Infinity)];
    this.parents = [new Int32Array(n).fill(-1), new Int32Array(n).fill(-1)];
    this.closedSets = [new Uint8Array(n), new Uint8Array(n)];
    this.hs = [
      cellH(g, opts.heuristic, coords(g, goal)),
      cellH(g, opts.heuristic, coords(g, start)),
    ];
    if (this.done) return;
    if (start === goal) {
      this.finish([start]);
      return;
    }
    this.gs[0][start] = 0;
    this.gs[1][goal] = 0;
    this.heaps[0].set(start, this.hs[0](start), 0);
    this.heaps[1].set(goal, this.hs[1](goal), 0);
    this.maxFrontier = 2;
  }

  get frontier() {
    return this.heaps[0].size + this.heaps[1].size;
  }

  private shouldStop(): boolean {
    const [f, b] = this.heaps;
    if (f.size === 0 || b.size === 0) return true;
    return f.peekKey() >= this.mu - EPS || b.peekKey() >= this.mu - EPS;
  }

  private end() {
    if (this.meet < 0) {
      this.finish([]);
      return;
    }
    const front = walk(this.parents[0], this.meet).reverse();
    const back = walk(this.parents[1], this.meet);
    back.shift();
    this.finish(front.concat(back));
  }

  step(): boolean {
    if (this.done) return false;
    this.opened.length = 0;
    this.closed = -1;
    if (this.shouldStop()) {
      this.end();
      return false;
    }
    // Expand the side with the smaller frontier: it keeps the two searches balanced.
    const s = this.heaps[0].size <= this.heaps[1].size ? 0 : 1;
    const o = s === 0 ? 1 : 0;
    const heap = this.heaps[s];
    const gS = this.gs[s];
    const gO = this.gs[o];
    const parent = this.parents[s];
    const isClosed = this.closedSets[s];
    const h = this.hs[s];
    const cur = heap.pop();
    isClosed[cur] = 1;
    this.closed = cur;
    this.expanded++;
    const gc = gS[cur] ?? 0;
    const count = neighbors(this.g, cur, this.opts.connectivity, this.nb, this.nbCost);
    for (let k = 0; k < count; k++) {
      const nb = this.nb[k] ?? 0;
      if (isClosed[nb]) continue;
      const ng = gc + (this.nbCost[k] ?? 1);
      if (ng < (gS[nb] ?? Infinity) - EPS) {
        gS[nb] = ng;
        parent[nb] = cur;
        const hn = h(nb);
        if (!heap.has(nb) && !this.closedSets[o][nb]) this.opened.push(nb);
        heap.set(nb, ng + hn, hn);
        const total = ng + (gO[nb] ?? Infinity);
        if (total < this.mu - EPS) {
          this.mu = total;
          this.meet = nb;
        }
      }
    }
    const frontier = this.heaps[0].size + this.heaps[1].size;
    if (frontier > this.maxFrontier) this.maxFrontier = frontier;
    if (this.shouldStop()) {
      this.end();
      return false;
    }
    return true;
  }
}

export function createSearch(
  algorithm: AlgorithmId,
  g: Grid,
  start: number,
  goal: number,
  opts: SearchOptions,
): Search {
  switch (algorithm) {
    case "bfs":
      return new Bfs(g, start, goal, opts);
    case "bidirectional":
      return new Bidirectional(g, start, goal, opts);
    default:
      return new BestFirst(g, start, goal, opts, algorithm);
  }
}

export interface SolveResult extends SearchResult {
  timeMs: number;
}

const clock = () => performance.now();

/** Runs a search to completion and measures it. */
export function solve(
  algorithm: AlgorithmId,
  g: Grid,
  start: number,
  goal: number,
  opts: SearchOptions,
  now: () => number = clock,
): SolveResult {
  const t0 = now();
  const s = createSearch(algorithm, g, start, goal, opts);
  while (s.step()) {
    // expand until done
  }
  const timeMs = now() - t0;
  return { ...(s.result ?? NONE), timeMs };
}

export interface BenchOptions {
  budgetMs?: number;
  maxRuns?: number;
  now?: () => number;
}

/**
 * Solves repeatedly until about budgetMs has been spent (at most maxRuns times) and reports
 * the mean time, so sub-millisecond searches still get a stable number despite coarse
 * browser timers. The first run is a warm-up and is not counted unless it is the only one.
 */
export function benchmark(
  algorithm: AlgorithmId,
  g: Grid,
  start: number,
  goal: number,
  opts: SearchOptions,
  { budgetMs = 25, maxRuns = 40, now = clock }: BenchOptions = {},
): SolveResult {
  const first = solve(algorithm, g, start, goal, opts, now);
  let total = 0;
  let runs = 0;
  while (runs < maxRuns && (runs === 0 || total < budgetMs)) {
    total += solve(algorithm, g, start, goal, opts, now).timeMs;
    runs++;
  }
  return { ...first, timeMs: runs > 0 ? total / runs : first.timeMs };
}

export interface RaceRow extends SolveResult {
  algorithm: AlgorithmId;
}

/** Benchmarks every algorithm on the same grid. */
export function race(
  g: Grid,
  start: number,
  goal: number,
  opts: SearchOptions,
  bench: BenchOptions = {},
): RaceRow[] {
  return ALGORITHMS.map((algorithm) => ({
    ...benchmark(algorithm, g, start, goal, opts, bench),
    algorithm,
  }));
}
