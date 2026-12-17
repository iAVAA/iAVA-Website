import { describe, expect, it } from "vitest";
import { rng } from "../../src/lib/astar3d";
import { LANGS, nextRound, points, SNIPPETS } from "../../src/lib/games/guess";
import { createStack, drop, SPAWN, score, slide } from "../../src/lib/games/stack";

describe("stack", () => {
  it("keeps the full width on a perfect drop", () => {
    const s = createStack();
    s.moving.x = 0.02;
    const r = drop(s);
    expect(r.perfect).toBe(true);
    expect(r.placed?.w).toBe(3);
    expect(r.state.axis).toBe("z");
  });

  it("trims the overhang and returns the falling chunk", () => {
    const s = createStack();
    s.moving.x = 1;
    const r = drop(s);
    expect(r.placed?.w).toBeCloseTo(2);
    expect(r.placed?.x).toBeCloseTo(0.5);
    expect(r.chunk?.w).toBeCloseTo(1);
    expect(r.chunk?.x).toBeCloseTo(2);
    expect(score(r.state)).toBe(1);
  });

  it("ends the game on a full miss", () => {
    const s = createStack();
    s.moving.x = 3.5;
    expect(drop(s).state.over).toBe(true);
  });

  it("slides back and forth inside the spawn range", () => {
    for (let t = 0; t < 10; t += 0.37) {
      const x = slide(t, 5);
      expect(Math.abs(x)).toBeLessThanOrEqual(SPAWN + 1e-9);
    }
  });
});

describe("guess", () => {
  it("offers four distinct options including the answer", () => {
    const r = rng(1);
    for (let i = 0; i < 50; i++) {
      const { round } = nextRound(r);
      expect(new Set(round.options).size).toBe(4);
      expect(round.options).toContain(round.snippet.lang);
    }
  });

  it("avoids recently used snippets", () => {
    const recent = SNIPPETS.map((_, i) => i).slice(1);
    expect(nextRound(rng(3), recent).index).toBe(0);
  });

  it("rewards speed", () => {
    expect(points(8000, 8000)).toBe(200);
    expect(points(0, 8000)).toBe(100);
    expect(LANGS.length).toBeGreaterThan(4);
  });
});
