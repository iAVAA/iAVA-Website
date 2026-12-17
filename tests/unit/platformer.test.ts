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
} from "../../src/lib/games/platformer";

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
