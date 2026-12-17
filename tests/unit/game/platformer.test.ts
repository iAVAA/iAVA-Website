import { describe, expect, it } from "vitest";
import {
  collect,
  createPlayer,
  formatTime,
  type Input,
  type Player,
  step,
  TUNING,
  type World,
} from "@/lib/game/platformer";

const idle: Input = { left: false, right: false, down: false, jumpPressed: false, jumpHeld: false };
const world: World = { width: 1000, floor: 1000, platforms: [{ id: 1, x: 100, y: 500, w: 300 }] };

function run(p: Player, input: Input, frames: number, w = world) {
  let cur = p;
  const events = [];
  for (let i = 0; i < frames; i++) {
    const r = step(cur, i === 0 ? input : { ...input, jumpPressed: false }, 1 / 60, w);
    cur = r.player;
    events.push(...r.events);
  }
  return { p: cur, events };
}

describe("platformer physics", () => {
  it("lands on a platform's top edge", () => {
    const { p, events } = run(createPlayer(200, 300), idle, 60);
    expect(p.ground).toBe(1);
    expect(p.y + p.h).toBe(500);
    expect(events.some((e) => e.type === "land" && e.id === 1)).toBe(true);
  });

  it("falls to the floor when walking off the edge", () => {
    const start = run(createPlayer(380, 400), idle, 30).p;
    const { p } = run(start, { ...idle, right: true }, 120);
    expect(p.ground).toBe(-1);
    expect(p.y + p.h).toBe(1000);
  });

  it("jumps up through a platform and reports the bump", () => {
    const low: World = { ...world, platforms: [{ id: 1, x: 100, y: 900, w: 300 }] };
    const below = run(createPlayer(200, 950), idle, 30, low).p;
    expect(below.ground).toBe(-1);
    const { events } = run(below, { ...idle, jumpPressed: true, jumpHeld: true }, 40, low);
    expect(events.some((e) => e.type === "bump" && e.id === 1)).toBe(true);
  });

  it("reaches about jump²/2g with one jump and higher with the double jump", () => {
    const floor = run(createPlayer(600, 900), idle, 30).p;
    const single = run(floor, { ...idle, jumpPressed: true, jumpHeld: true }, 25).p;
    const apex = 1000 - (single.y + single.h);
    expect(apex).toBeGreaterThan((TUNING.jump ** 2 / (2 * TUNING.gravity)) * 0.85);
    let p = run(floor, { ...idle, jumpPressed: true, jumpHeld: true }, 20).p;
    p = run(p, { ...idle, jumpPressed: true, jumpHeld: true }, 20).p;
    expect(1000 - (p.y + p.h)).toBeGreaterThan(apex * 1.4);
  });

  it("drops through a platform when pressing down", () => {
    const on = run(createPlayer(200, 300), idle, 60).p;
    const { p } = run(on, { ...idle, down: true }, 60);
    expect(p.ground).toBe(-1);
  });

  it("collects nearby coins only", () => {
    const p = createPlayer(100, 100);
    const ids = collect(p, [
      { id: 1, x: 111, y: 117, taken: false },
      { id: 2, x: 400, y: 117, taken: false },
      { id: 3, x: 111, y: 117, taken: true },
    ]);
    expect(ids).toEqual([1]);
  });

  it("formats times", () => {
    expect(formatTime(83_400)).toBe("1:23.4");
    expect(formatTime(5_000)).toBe("0:05.0");
  });
});

describe("standing on page elements that move", () => {
  const settle = (w: World) => run(createPlayer(200, 300), idle, 90, w).p;

  it("stays on a platform that shifts up a few px under the feet", () => {
    let p = settle(world);
    expect(p.ground).toBe(1);
    const moved: World = { ...world, platforms: [{ id: 1, x: 100, y: 494, w: 300 }] };
    p = run(p, idle, 30, moved).p;
    expect(p.ground).toBe(1);
    expect(p.y + p.h).toBeCloseTo(494);
  });

  it("walks across letters whose tops differ by a few px", () => {
    const letters: World = {
      width: 1000,
      floor: 2000,
      platforms: [
        { id: 1, x: 100, y: 500, w: 40 },
        { id: 2, x: 143, y: 497, w: 40 },
        { id: 3, x: 186, y: 502, w: 40 },
        { id: 4, x: 229, y: 496, w: 40 },
      ],
    };
    let p = run(createPlayer(104, 420), idle, 60, letters).p;
    expect(p.ground).toBe(1);
    // Every frame while still over the letters, the feet stay on a letter top.
    while (p.x < 229) {
      p = run(p, { ...idle, right: true }, 1, letters).p;
      expect(p.y + p.h).toBeLessThan(503);
    }
  });

  it("still drops through on purpose", () => {
    const p = settle(world);
    const r = run(p, { ...idle, down: true }, 20, world).p;
    expect(r.y + r.h).toBeGreaterThan(520);
  });
});

describe("dropping through a row", () => {
  it("drops through every letter of a word, not just the one underfoot", () => {
    const word: World = {
      width: 1000,
      floor: 2000,
      platforms: [
        { id: 1, x: 100, y: 500, w: 20 },
        { id: 2, x: 118, y: 500, w: 36 },
        { id: 3, x: 100, y: 700, w: 300 },
      ],
    };
    let p = run(createPlayer(104, 420), idle, 60, word).p;
    expect([1, 2]).toContain(p.ground);
    p = run(p, { ...idle, down: true }, 1, word).p;
    p = run(p, idle, 60, word).p;
    expect(p.ground).toBe(3);
  });
});
