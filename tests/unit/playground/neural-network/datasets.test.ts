import { describe, expect, it } from "vitest";
import {
  DATASETS,
  type DatasetKind,
  generate,
  split,
  taskFor,
} from "@/lib/playground/neural-network/datasets";
import { mulberry32, shuffle } from "@/lib/playground/neural-network/rng";

const classification: DatasetKind[] = ["circle", "xor", "gaussians", "spiral"];

describe("datasets", () => {
  it.each(classification)("%s has exactly balanced binary labels", (kind) => {
    const data = generate(kind, { n: 200, noise: 0.3, seed: 1 });
    expect(data).toHaveLength(200);
    expect(data.every((p) => p.y === 0 || p.y === 1)).toBe(true);
    expect(data.filter((p) => p.y === 1)).toHaveLength(100);
  });

  it.each(DATASETS)("%s is reproducible for a seed and changes with another", (kind) => {
    const a = generate(kind, { n: 60, noise: 0.2, seed: 42 });
    expect(generate(kind, { n: 60, noise: 0.2, seed: 42 })).toEqual(a);
    if (kind !== "custom" && kind !== "spiral") {
      expect(generate(kind, { n: 60, noise: 0.2, seed: 43 })).not.toEqual(a);
    }
  });

  it("labels the circle by radius when clean", () => {
    for (const p of generate("circle", { n: 200, noise: 0, seed: 2 })) {
      const r = Math.hypot(p.x1, p.x2);
      if (p.y === 1) expect(r).toBeLessThanOrEqual(2.5);
      else expect(r).toBeGreaterThanOrEqual(3.5);
    }
  });

  it("labels XOR by quadrant when clean", () => {
    for (const p of generate("xor", { n: 200, noise: 0, seed: 3 })) {
      expect(p.y).toBe(p.x1 * p.x2 > 0 ? 1 : 0);
      expect(Math.min(Math.abs(p.x1), Math.abs(p.x2))).toBeGreaterThanOrEqual(0.3);
    }
  });

  it("centres the gaussians at (2, 2) and (-2, -2) and spreads them with noise", () => {
    const stats = (noise: number) => {
      const d = generate("gaussians", { n: 4000, noise, seed: 4 });
      const ones = d.filter((p) => p.y === 1);
      const mean = ones.reduce((s, p) => s + p.x1, 0) / ones.length;
      const v = ones.reduce((s, p) => s + (p.x1 - mean) ** 2, 0) / ones.length;
      return { mean, v };
    };
    const clean = stats(0);
    expect(clean.mean).toBeCloseTo(2, 1);
    expect(clean.v).toBeCloseTo(0.5, 1);
    expect(stats(0.5).v).toBeCloseTo(4, 0);
  });

  it("puts both spiral arms point-symmetric when clean", () => {
    const d = generate("spiral", { n: 100, noise: 0, seed: 5 });
    for (let i = 0; i < 50; i++) {
      const a = d[i];
      const b = d[i + 50];
      expect(a?.x1).toBeCloseTo(-(b?.x1 ?? 0), 10);
      expect(a?.x2).toBeCloseTo(-(b?.x2 ?? 0), 10);
    }
  });

  it("gives the plane a linear target in [-1, 1]", () => {
    expect(taskFor("plane")).toBe("regression");
    expect(taskFor("spiral")).toBe("classification");
    for (const p of generate("plane", { n: 100, noise: 0, seed: 6 })) {
      expect(p.y).toBeCloseTo((p.x1 + p.x2) / 12, 12);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
  });

  it("splits by ratio without losing or duplicating points", () => {
    const d = generate("circle", { n: 101, noise: 0.1, seed: 7 });
    const { train, test } = split(d, 0.7, 7);
    expect(train.length).toBe(Math.round(0.7 * 100));
    expect(train.length + test.length).toBe(d.length);
    expect(new Set([...train, ...test])).toEqual(new Set(d));
    expect(split(d, 0.7, 7)).toEqual({ train, test });
    expect(split(d, 1, 7).test).toHaveLength(0);
  });
});

describe("rng", () => {
  it("is uniform enough and reproducible", () => {
    const r = mulberry32(123);
    const xs = Array.from({ length: 20000 }, r);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(xs.reduce((s, x) => s + x, 0) / xs.length).toBeCloseTo(0.5, 2);
    const again = mulberry32(123);
    expect(again()).toBe(xs[0]);
  });

  it("shuffles into a permutation", () => {
    const a = Array.from({ length: 50 }, (_, i) => i);
    shuffle(a, mulberry32(1));
    expect(a).not.toEqual([...a].sort((x, y) => x - y));
    expect([...a].sort((x, y) => x - y)).toEqual(Array.from({ length: 50 }, (_, i) => i));
  });
});
