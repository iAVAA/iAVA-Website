import { describe, expect, it } from "vitest";
import { createGrid, index } from "@/lib/playground/pathfinding/grid";
import { carvePath, generateMaze, isConnected, rng } from "@/lib/playground/pathfinding/maze";
import { solve } from "@/lib/playground/pathfinding/search";

const start = { x: 1, y: 0, z: 1 };
const goal = { x: 22, y: 8, z: 22 };

describe("maze generation", () => {
  it("always leaves start and goal connected", () => {
    for (let seed = 0; seed < 150; seed++) {
      const density = (seed % 5) / 4;
      const g = generateMaze({ w: 24, h: 10, d: 24, seed, start, goal, density });
      const s = index(g, start.x, start.y, start.z);
      const t = index(g, goal.x, goal.y, goal.z);
      expect(isConnected(g, s, t), `seed ${seed}`).toBe(true);
      for (const connectivity of [6, 26] as const) {
        expect(solve("astar", g, s, t, { connectivity, heuristic: "octile" }).found).toBe(true);
      }
    }
  });

  it("is deterministic for a seed and different across seeds", () => {
    const a = generateMaze({ w: 16, h: 8, d: 16, seed: 42, start, goal: { x: 14, y: 6, z: 14 } });
    const b = generateMaze({ w: 16, h: 8, d: 16, seed: 42, start, goal: { x: 14, y: 6, z: 14 } });
    const c = generateMaze({ w: 16, h: 8, d: 16, seed: 43, start, goal: { x: 14, y: 6, z: 14 } });
    expect(a.walls).toEqual(b.walls);
    expect(a.walls).not.toEqual(c.walls);
    const filled = a.walls.reduce((n, v) => n + v, 0);
    expect(filled).toBeGreaterThan(a.walls.length * 0.1);
  });

  it("carves through a sealed wall with as few removals as possible", () => {
    const g = createGrid(9, 3, 9);
    for (let y = 0; y < 3; y++) for (let z = 0; z < 9; z++) g.walls[index(g, 4, y, z)] = 1;
    const s = index(g, 0, 1, 4);
    const t = index(g, 8, 1, 4);
    expect(isConnected(g, s, t)).toBe(false);
    expect(carvePath(g, s, t)).toBe(1);
    expect(isConnected(g, s, t)).toBe(true);
  });

  it("rng is deterministic and in range", () => {
    const a = rng(1);
    const b = rng(1);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
