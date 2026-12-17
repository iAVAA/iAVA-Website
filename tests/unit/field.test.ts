import { describe, expect, it } from "vitest";
import { sampleImage, scatter, shockwave, stepField } from "@/lib/particles/field";

function solid(w: number, h: number, rgb: [number, number, number]) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set([...rgb, 255], i * 4);
  return d;
}
const fixed = () => 0.5;

describe("particle field", () => {
  it("samples one particle per grid cell with the pixel colour", () => {
    const f = sampleImage(solid(40, 20, [255, 0, 0]), 40, 20, { step: 10, random: fixed });
    expect(f.count).toBe(8);
    expect(f.color[0]).toBe(1);
    expect(f.color[1]).toBe(0);
    expect(f.home[0]).toBe(5);
    expect(f.home[1]).toBe(5);
  });

  it("drops masked points and thins out the backdrop", () => {
    const masked = sampleImage(solid(40, 40, [0, 0, 0]), 40, 40, {
      step: 10,
      random: fixed,
      mask: (u) => (u < 0.5 ? 1 : 0),
    });
    expect(masked.count).toBe(8);
    const bg = sampleImage(solid(40, 40, [61, 52, 49]), 40, 40, {
      step: 10,
      random: fixed,
      backdrop: [61, 52, 49],
    });
    expect(bg.count).toBe(0);
  });

  it("springs scattered particles back home", () => {
    const f = sampleImage(solid(20, 20, [9, 9, 9]), 20, 20, { step: 10, random: fixed });
    scatter(f, 300, fixed);
    let left = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 400; i++) left = stepField(f, [], 1 / 60);
    expect(left).toBeLessThan(0.5);
  });

  it("pushes particles away from the pointer and from a shockwave", () => {
    const f = sampleImage(solid(20, 10, [9, 9, 9]), 20, 10, { step: 10, random: fixed });
    // Particles sit at x=5 and x=15; the pointer is between them.
    stepField(f, [{ x: 10, y: 5, radius: 40, strength: 1 }], 1 / 60);
    expect(f.offset[0]).toBeLessThan(0);
    expect(f.offset[2]).toBeGreaterThan(0);
    shockwave(f, 0, 5, 100, 500);
    expect(f.velocity[2]).toBeGreaterThan(0);
  });
});
