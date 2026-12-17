import { describe, expect, it } from "vitest";
import { createRng, nextFloat } from "@/lib/playground/swarm-invaders/rng";
import { SpatialHash } from "@/lib/playground/swarm-invaders/spatial-hash";
import {
  type Agent,
  alignment,
  cohesion,
  dodge,
  leadDirection,
  separation,
  threatOf,
} from "@/lib/playground/swarm-invaders/steering";

function bruteForce(pts: [number, number][], x: number, y: number, r: number, skip = -1) {
  const out: number[] = [];
  pts.forEach(([px, py], i) => {
    if (i !== skip && (px - x) ** 2 + (py - y) ** 2 <= r * r) out.push(i);
  });
  return out;
}

describe("SpatialHash", () => {
  it("returns exactly the brute-force neighbours for many random queries", () => {
    const rng = createRng(7);
    for (const cell of [16, 40, 64, 150]) {
      const h = new SpatialHash(cell);
      const pts: [number, number][] = [];
      for (let i = 0; i < 400; i++) {
        // Include negative coordinates and points outside the world.
        const p: [number, number] = [nextFloat(rng) * 1000 - 100, nextFloat(rng) * 800 - 100];
        pts.push(p);
        h.insert(p[0], p[1]);
      }
      for (let q = 0; q < 200; q++) {
        const x = nextFloat(rng) * 1000 - 100;
        const y = nextFloat(rng) * 800 - 100;
        const r = nextFloat(rng) * 120;
        const got = [...h.query(x, y, r)].sort((a, b) => a - b);
        expect(got).toEqual(bruteForce(pts, x, y, r));
      }
    }
  });

  it("includes points exactly on the radius, skips self and handles cell borders", () => {
    const h = new SpatialHash(10);
    h.insert(0, 0); // 0
    h.insert(10, 0); // 1: exactly r away, on a cell border
    h.insert(-10.0001, 0); // 2: just outside
    h.insert(9.99, 0.01); // 3
    expect(h.query(0, 0, 10, [], 0).sort()).toEqual([1, 3]);
    expect(h.query(0, 0, 10).sort()).toEqual([0, 1, 3]);
  });

  it("reuses the output array and resets on clear", () => {
    const h = new SpatialHash(32);
    h.insert(5, 5);
    const out = [99, 98, 97];
    expect(h.query(0, 0, 10, out)).toBe(out);
    expect(out).toEqual([0]);
    h.clear();
    expect(h.size).toBe(0);
    expect(h.query(0, 0, 100)).toEqual([]);
  });

  it("rejects a non-positive cell size", () => {
    expect(() => new SpatialHash(0)).toThrow();
  });
});

const agent = (x: number, y: number, vx = 0, vy = 0): Agent => ({ x, y, vx, vy });

describe("boids", () => {
  it("separation pushes away from close neighbours, harder when closer", () => {
    const self = agent(0, 0);
    const near = separation(self, [agent(5, 0)], 40, 100, 200);
    const far = separation(self, [agent(30, 0)], 40, 100, 200);
    expect(near.x).toBeLessThan(0);
    expect(Math.abs(near.y)).toBeLessThan(1e-9);
    expect(Math.abs(near.x)).toBeGreaterThan(Math.abs(far.x));
    expect(separation(self, [agent(50, 0)], 40, 100, 200)).toEqual({ x: 0, y: 0 });
  });

  it("separation actually increases the distance between two agents over time", () => {
    const a = agent(0, 0);
    const b = agent(6, 2);
    const d0 = Math.hypot(a.x - b.x, a.y - b.y);
    for (let i = 0; i < 60; i++) {
      const fa = separation(a, [b], 40, 100, 300);
      const fb = separation(b, [a], 40, 100, 300);
      for (const [ag, f] of [
        [a, fa],
        [b, fb],
      ] as const) {
        ag.vx += f.x / 120;
        ag.vy += f.y / 120;
        ag.x += ag.vx / 120;
        ag.y += ag.vy / 120;
      }
    }
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(d0 + 5);
  });

  it("separation of coincident agents still produces a push", () => {
    const f = separation(agent(1, 1), [agent(1, 1)], 40, 100, 200);
    expect(Math.hypot(f.x, f.y)).toBeGreaterThan(0);
  });

  it("alignment steers towards the average heading and vanishes once matched", () => {
    const self = agent(0, 0, 0, 50);
    const nbs = [agent(10, 0, 100, 0), agent(-10, 0, 100, 0)];
    const f = alignment(self, nbs, 1000);
    expect(f.x).toBeCloseTo(100);
    expect(f.y).toBeCloseTo(-50);
    // Integrating alignment makes the headings converge.
    for (let i = 0; i < 1200; i++) {
      const s = alignment(self, nbs, 300);
      self.vx += s.x / 120;
      self.vy += s.y / 120;
    }
    expect(self.vx).toBeCloseTo(100, 1);
    expect(self.vy).toBeCloseTo(0, 1);
    expect(alignment(self, [], 300)).toEqual({ x: 0, y: 0 });
  });

  it("cohesion steers towards the centre of mass", () => {
    const f = cohesion(agent(0, 0), [agent(100, 0), agent(100, 100)], 100, 1000);
    expect(f.x).toBeGreaterThan(0);
    expect(f.y).toBeGreaterThan(0);
    expect(f.x).toBeGreaterThan(f.y);
  });
});

describe("predictive dodge", () => {
  it("detects a bullet on a collision course and ignores ones moving away or too far", () => {
    const bullet = { x: 3, y: 300, vx: 0, vy: -600 };
    const th = threatOf({ x: 0, y: 0 }, bullet, 1);
    expect(th?.t).toBeCloseTo(0.5);
    expect(th?.dist).toBeCloseTo(3);
    expect(th?.awayX).toBeCloseTo(-1);
    expect(threatOf({ x: 0, y: 0 }, { ...bullet, vy: 600 }, 1)).toBeNull();
    expect(threatOf({ x: 0, y: 0 }, bullet, 0.2)).toBeNull();
  });

  it("pushes sideways, away from the bullet's line", () => {
    const f = dodge(agent(0, 0), [{ x: 4, y: 200, vx: 0, vy: -600 }], 0.6, 25, 500);
    expect(f.x).toBeLessThan(0);
    expect(Math.abs(f.y)).toBeLessThan(1e-9);
    // A bullet that will miss by more than safeRadius is ignored.
    expect(dodge(agent(0, 0), [{ x: 40, y: 200, vx: 0, vy: -600 }], 0.6, 25, 500)).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("moves an agent out of the bullet's path in time", () => {
    const a = agent(0, 0);
    const b = { x: 0.5, y: 330, vx: 0, vy: -600 };
    let minDist = Infinity;
    for (let i = 0; i < 120; i++) {
      const f = dodge(a, [b], 0.6, 25, 600);
      a.vx += f.x / 120;
      a.vy += f.y / 120;
      a.x += a.vx / 120;
      a.y += a.vy / 120;
      b.y += b.vy / 120;
      minDist = Math.min(minDist, Math.hypot(a.x - b.x, a.y - b.y));
    }
    expect(minDist).toBeGreaterThan(11 + 3);
  });
});

describe("leadDirection", () => {
  it("hits a target moving at constant velocity", () => {
    const from = { x: 400, y: 50 };
    const target = agent(200, 550, 180, 0);
    const speed = 360;
    const d = leadDirection(from, target, speed);
    const hx = from.x + d.x * speed * d.t;
    const hy = from.y + d.y * speed * d.t;
    expect(hx).toBeCloseTo(target.x + target.vx * d.t, 3);
    expect(hy).toBeCloseTo(target.y + target.vy * d.t, 3);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
  });

  it("aims straight at a still target and falls back when interception is impossible", () => {
    const still = leadDirection({ x: 0, y: 0 }, agent(0, 100), 50);
    expect(still.x).toBeCloseTo(0);
    expect(still.y).toBeCloseTo(1);
    const fast = leadDirection({ x: 0, y: 0 }, agent(0, 100, 0, 500), 50);
    expect(fast.y).toBeCloseTo(1);
  });
});
