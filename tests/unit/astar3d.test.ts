import { describe, expect, it } from "vitest";
import { astar, type Grid3, index, randomGrid, type Vec3 } from "../../src/lib/astar3d";

const empty = (s: Vec3): Grid3 => ({ size: s, cells: new Uint8Array(s[0] * s[1] * s[2]) });

describe("astar3d", () => {
  it("walks the space diagonal in an empty grid", () => {
    const r = astar(empty([5, 5, 5]), [0, 0, 0], [4, 4, 4]);
    expect(r.path).toHaveLength(5);
    expect(r.path.at(-1)).toEqual([4, 4, 4]);
  });

  it("routes around a wall", () => {
    const g = empty([5, 1, 5]);
    for (let z = 0; z < 4; z++) g.cells[index(g.size, [2, 0, z])] = 1;
    const r = astar(g, [0, 0, 0], [4, 0, 0]);
    expect(r.path.length).toBeGreaterThan(5);
    for (const p of r.path) expect(g.cells[index(g.size, p)]).toBe(0);
  });

  it("returns no path when the goal is sealed", () => {
    const g = empty([3, 3, 3]);
    g.cells.fill(1);
    g.cells[index(g.size, [0, 0, 0])] = 0;
    g.cells[index(g.size, [2, 2, 2])] = 0;
    expect(astar(g, [0, 0, 0], [2, 2, 2]).path).toEqual([]);
  });

  it("is deterministic for a seed", () => {
    const a = randomGrid([8, 8, 8], 0.3, 42);
    const b = randomGrid([8, 8, 8], 0.3, 42);
    expect(a.cells).toEqual(b.cells);
  });
});
