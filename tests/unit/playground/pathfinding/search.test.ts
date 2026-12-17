import { describe, expect, it } from "vitest";
import {
  type Connectivity,
  createGrid,
  type Grid,
  type HeuristicId,
  index,
  isAdmissible,
  neighbors,
  pathCost,
} from "@/lib/playground/pathfinding/grid";
import { rng } from "@/lib/playground/pathfinding/maze";
import { ALGORITHMS, createSearch, race, solve } from "@/lib/playground/pathfinding/search";

function randomGrid(seed: number, w = 12, h = 6, d = 12, p = 0.3): Grid {
  const g = createGrid(w, h, d);
  const rand = rng(seed);
  for (let i = 0; i < g.walls.length; i++) g.walls[i] = rand() < p ? 1 : 0;
  return g;
}

/** Checks a path is made of legal moves between free cells, from start to goal. */
function expectValidPath(g: Grid, path: number[], start: number, goal: number, c: Connectivity) {
  expect(path[0]).toBe(start);
  expect(path.at(-1)).toBe(goal);
  const nb = new Int32Array(26);
  const nc = new Float64Array(26);
  for (let i = 1; i < path.length; i++) {
    const prev = path[i - 1] ?? -1;
    const count = neighbors(g, prev, c, nb, nc);
    expect(Array.from(nb.subarray(0, count))).toContain(path[i]);
  }
}

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("pathfinding searches", () => {
  const conns: Connectivity[] = [6, 26];
  const heuristics: HeuristicId[] = ["manhattan", "euclidean", "octile"];

  it("A* with an admissible heuristic matches Dijkstra's optimal cost on random grids", () => {
    let compared = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const g = randomGrid(seed);
      const start = index(g, 0, 0, 0);
      const goal = index(g, g.w - 1, g.h - 1, g.d - 1);
      g.walls[start] = 0;
      g.walls[goal] = 0;
      for (const connectivity of conns) {
        const base = solve("dijkstra", g, start, goal, { connectivity, heuristic: "octile" });
        for (const heuristic of heuristics) {
          if (!isAdmissible(heuristic, connectivity)) continue;
          const opts = { connectivity, heuristic };
          const a = solve("astar", g, start, goal, opts);
          const bi = solve("bidirectional", g, start, goal, opts);
          expect(a.found).toBe(base.found);
          expect(bi.found).toBe(base.found);
          if (!base.found) continue;
          compared++;
          close(a.cost, base.cost);
          close(bi.cost, base.cost);
          close(pathCost(g, a.path), a.cost);
          expectValidPath(g, a.path, start, goal, connectivity);
          expectValidPath(g, bi.path, start, goal, connectivity);
          expect(a.expanded).toBeLessThanOrEqual(base.expanded);
        }
      }
    }
    expect(compared).toBeGreaterThan(50);
  });

  it("BFS finds the same cost as Dijkstra on unit weights (6-connectivity)", () => {
    for (let seed = 100; seed < 140; seed++) {
      const g = randomGrid(seed, 10, 5, 10, 0.28);
      const start = index(g, 1, 0, 1);
      const goal = index(g, 8, 4, 8);
      g.walls[start] = 0;
      g.walls[goal] = 0;
      const opts = { connectivity: 6 as const, heuristic: "manhattan" as const };
      const b = solve("bfs", g, start, goal, opts);
      const dj = solve("dijkstra", g, start, goal, opts);
      expect(b.found).toBe(dj.found);
      if (b.found) {
        close(b.cost, dj.cost);
        expect(b.path.length - 1).toBe(dj.cost);
        expectValidPath(g, b.path, start, goal, 6);
      }
    }
  });

  it("greedy always finds a valid path when one exists, but it may be longer", () => {
    let longer = 0;
    for (let seed = 200; seed < 260; seed++) {
      const g = randomGrid(seed, 14, 4, 14, 0.3);
      const start = index(g, 0, 0, 0);
      const goal = index(g, 13, 3, 13);
      g.walls[start] = 0;
      g.walls[goal] = 0;
      const opts = { connectivity: 26 as const, heuristic: "octile" as const };
      const gr = solve("greedy", g, start, goal, opts);
      const dj = solve("dijkstra", g, start, goal, opts);
      expect(gr.found).toBe(dj.found);
      if (!gr.found) continue;
      expectValidPath(g, gr.path, start, goal, 26);
      expect(gr.cost).toBeGreaterThanOrEqual(dj.cost - 1e-9);
      if (gr.cost > dj.cost + 1e-6) longer++;
    }
    expect(longer).toBeGreaterThan(0);
  });

  it("reports no path when the goal is walled in", () => {
    const g = createGrid(8, 4, 8);
    const goal = index(g, 5, 2, 5);
    for (const [dx, dy, dz] of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ] as const) {
      g.walls[index(g, 5 + dx, 2 + dy, 5 + dz)] = 1;
    }
    const start = index(g, 0, 0, 0);
    for (const connectivity of conns) {
      for (const algorithm of ALGORITHMS) {
        const r = solve(algorithm, g, start, goal, { connectivity, heuristic: "octile" });
        expect(r.found, `${algorithm} ${connectivity}`).toBe(false);
        expect(r.path).toEqual([]);
        expect(r.cost).toBe(Infinity);
        expect(r.expanded).toBeGreaterThan(0);
      }
    }
  });

  it("does not cut corners on 26-connectivity", () => {
    const g = createGrid(2, 1, 2);
    g.walls[index(g, 1, 0, 0)] = 1;
    const r = solve("astar", g, index(g, 0, 0, 0), index(g, 1, 0, 1), {
      connectivity: 26,
      heuristic: "octile",
    });
    expect(r.path.length).toBe(3);
    close(r.cost, 2);
  });

  it("handles start equal to goal and walled endpoints", () => {
    const g = createGrid(4, 4, 4);
    const s = index(g, 1, 1, 1);
    for (const algorithm of ALGORITHMS) {
      const r = solve(algorithm, g, s, s, { connectivity: 6, heuristic: "manhattan" });
      expect(r.path).toEqual([s]);
      expect(r.cost).toBe(0);
    }
    g.walls[s] = 1;
    const r = solve("astar", g, s, index(g, 0, 0, 0), { connectivity: 6, heuristic: "manhattan" });
    expect(r.found).toBe(false);
  });

  it("A* expands far fewer nodes than Dijkstra on an open grid", () => {
    const g = createGrid(24, 10, 24);
    const opts = { connectivity: 6 as const, heuristic: "manhattan" as const };
    const s = index(g, 0, 0, 0);
    const t = index(g, 23, 9, 23);
    const a = solve("astar", g, s, t, opts);
    const dj = solve("dijkstra", g, s, t, opts);
    expect(a.cost).toBe(55);
    expect(dj.cost).toBe(55);
    expect(a.expanded).toBeLessThan(dj.expanded / 10);
  });

  it("step() reports closed and newly opened nodes consistently", () => {
    const g = randomGrid(5);
    const start = index(g, 0, 0, 0);
    const goal = index(g, 11, 5, 11);
    g.walls[start] = 0;
    g.walls[goal] = 0;
    for (const algorithm of ALGORITHMS) {
      const s = createSearch(algorithm, g, start, goal, { connectivity: 26, heuristic: "octile" });
      let steps = 0;
      let closedCount = 0;
      const opened = new Set<number>([start, goal]);
      let running = true;
      while (running) {
        running = s.step();
        steps++;
        if (s.closed >= 0) {
          closedCount++;
          expect(g.walls[s.closed]).toBe(0);
        }
        for (const n of s.opened) {
          expect(g.walls[n]).toBe(0);
          opened.add(n);
        }
      }
      expect(s.done).toBe(true);
      expect(s.result?.expanded).toBe(closedCount);
      expect(steps).toBeGreaterThan(0);
      for (const n of s.result?.path ?? []) expect(opened.has(n)).toBe(true);
    }
  });

  it("race runs every algorithm and averages the time", () => {
    const g = randomGrid(3);
    let t = 0;
    const rows = race(
      g,
      index(g, 0, 0, 0),
      index(g, 1, 0, 0),
      {
        connectivity: 6,
        heuristic: "manhattan",
      },
      {
        maxRuns: 4,
        budgetMs: 1000,
        now: () => {
          t += 1;
          return t;
        },
      },
    );
    expect(rows.map((r) => r.algorithm)).toEqual([...ALGORITHMS]);
    for (const r of rows) expect(r.timeMs).toBe(1);
  });
});
