import { describe, expect, it } from "vitest";
import {
  commitsFor,
  DOOR,
  exitSpot,
  fellOff,
  LIFT_HIGH,
  LIFT_LOW,
  levelIndex,
  parseCarry,
  pickCommits,
  touches,
} from "@/lib/game/levels";
import type { Platform } from "@/lib/game/platformer";

const levels = ["/en/", "/en/work/", "/en/resume/", "/en/playground/", "/en/contact/"];
const page: Platform[] = Array.from({ length: 40 }, (_, i) => ({
  id: i,
  x: (i % 4) * 200,
  y: 100 + i * 50,
  w: 150,
}));

describe("levels", () => {
  it("adds four commits per level", () => {
    expect([0, 1, 2, 3, 4].map(commitsFor)).toEqual([8, 12, 16, 20, 24]);
  });

  it("finds the level of a page with or without the trailing slash", () => {
    expect(levelIndex("/en/", levels)).toBe(0);
    expect(levelIndex("/en/resume", levels)).toBe(2);
    expect(levelIndex("/en/work/some-project/", levels)).toBe(-1);
  });

  it("spreads commits over distinct platforms from top to bottom", () => {
    const picks = pickCommits(page, 12, 7);
    expect(picks).toHaveLength(12);
    expect(new Set(picks.map((p) => p.id)).size).toBe(12);
    const ys = picks.map((p) => page[p.id]?.y ?? 0);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(Math.min(...ys)).toBeLessThan(600);
    expect(Math.max(...ys)).toBeGreaterThan(1500);
    for (const p of picks) {
      expect(p.fx).toBeGreaterThanOrEqual(0.2);
      expect(p.fx).toBeLessThanOrEqual(0.8);
      expect([LIFT_LOW, LIFT_HIGH]).toContain(p.lift);
    }
  });

  it("hangs several commits over a wide row", () => {
    const wide: Platform[] = [{ id: 0, x: 0, y: 400, w: 1200 }];
    const picks = pickCommits(wide, 12, 5);
    expect(picks).toHaveLength(8);
    const xs = picks.map((p) => p.fx);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });

  it("never hangs a high commit above the top margin", () => {
    const top: Platform[] = [{ id: 0, x: 0, y: 120, w: 140 }];
    for (let seed = 0; seed < 20; seed++) {
      expect(pickCommits(top, 1, seed)[0]?.lift).toBe(LIFT_LOW);
    }
  });

  it("is deterministic and capped by the platforms available", () => {
    expect(pickCommits(page, 10, 3)).toEqual(pickCommits(page, 10, 3));
    expect(pickCommits(page.slice(0, 5), 24, 1)).toHaveLength(5);
    expect(pickCommits([{ id: 0, x: 0, y: 500, w: 10 }], 4, 1)).toHaveLength(0);
  });

  it("puts the exit on the lowest platform, at its right end", () => {
    const door = exitSpot(page);
    const low = page[39] as Platform;
    expect(door).toEqual({ x: low.x + low.w - DOOR.w - 4, y: low.y - DOOR.h, ...DOOR });
    expect(exitSpot([])).toBeNull();
  });

  it("detects touching the door and falling off the page", () => {
    const door = { x: 100, y: 100, w: 36, h: 54 };
    expect(touches({ x: 90, y: 110, w: 33, h: 51 }, door)).toBe(true);
    expect(touches({ x: 10, y: 110, w: 33, h: 51 }, door)).toBe(false);
    expect(fellOff({ y: 2000 }, 2000)).toBe(false);
    expect(fellOff({ y: 2030 }, 2000)).toBe(true);
  });

  it("only resumes a fresh, valid run", () => {
    const c = { level: 2, lives: 2, elapsed: 4000, at: 1000 };
    expect(parseCarry(JSON.stringify(c), 2000)).toEqual(c);
    expect(parseCarry(JSON.stringify(c), 60_000)).toBeNull();
    expect(parseCarry(JSON.stringify({ ...c, lives: 0 }), 2000)).toBeNull();
    expect(parseCarry("{oops", 2000)).toBeNull();
    expect(parseCarry(null, 2000)).toBeNull();
  });
});
