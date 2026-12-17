import type { Task } from "./network";
import { gaussian, mulberry32, type Rng, shuffle, uniform } from "./rng";
import type { Sample } from "./train";

/** Input space is the square [-EXTENT, EXTENT]^2. */
export const EXTENT = 6;

export type DatasetKind = "circle" | "xor" | "gaussians" | "spiral" | "plane" | "custom";
export const DATASETS: readonly DatasetKind[] = [
  "circle",
  "xor",
  "gaussians",
  "spiral",
  "plane",
  "custom",
];

export function taskFor(kind: DatasetKind): Task {
  return kind === "plane" ? "regression" : "classification";
}

export interface GenerateOptions {
  /** Number of points (rounded down to an even count, or a multiple of 4 for XOR). */
  n: number;
  /** 0 (clean) to 0.5 (very noisy). */
  noise: number;
  seed: number;
}

/** Two classes: a disc (label 1) inside a ring (label 0). Half the points each. */
export function circle(n: number, noise: number, rng: Rng): Sample[] {
  const radius = 5;
  const out: Sample[] = [];
  const half = Math.floor(n / 2);
  const ring = (lo: number, hi: number, y: number) => {
    for (let i = 0; i < half; i++) {
      const r = uniform(rng, lo, hi);
      const angle = uniform(rng, 0, 2 * Math.PI);
      const x1 = r * Math.cos(angle) + uniform(rng, -radius, radius) * noise;
      const x2 = r * Math.sin(angle) + uniform(rng, -radius, radius) * noise;
      out.push({ x1, x2, y });
    }
  };
  ring(0, radius * 0.5, 1);
  ring(radius * 0.7, radius, 0);
  return out;
}

/** Points in the four quadrants; label 1 where x1*x2 > 0. A quarter per quadrant. */
export function xor(n: number, noise: number, rng: Rng): Sample[] {
  const out: Sample[] = [];
  const quarter = Math.floor(n / 4);
  const padding = 0.3;
  for (const [sx, sy] of [
    [1, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
  ] as const) {
    for (let i = 0; i < quarter; i++) {
      const cx = sx * uniform(rng, padding, 5);
      const cy = sy * uniform(rng, padding, 5);
      const y = cx * cy > 0 ? 1 : 0;
      out.push({
        x1: cx + uniform(rng, -5, 5) * noise,
        x2: cy + uniform(rng, -5, 5) * noise,
        y,
      });
    }
  }
  return out;
}

/** Two isotropic gaussian blobs at (2, 2) (label 1) and (-2, -2) (label 0). */
export function gaussians(n: number, noise: number, rng: Rng): Sample[] {
  const out: Sample[] = [];
  const half = Math.floor(n / 2);
  // Variance grows from 0.5 (clean) to 4 (noise 0.5), as in the classic TF playground.
  const variance = 0.5 + (Math.min(0.5, Math.max(0, noise)) / 0.5) * 3.5;
  const std = Math.sqrt(variance);
  for (const [c, y] of [
    [2, 1],
    [-2, 0],
  ] as const) {
    for (let i = 0; i < half; i++) {
      out.push({ x1: c + gaussian(rng) * std, x2: c + gaussian(rng) * std, y });
    }
  }
  return out;
}

/** Two interleaved spiral arms, half the points each. */
export function spiral(n: number, noise: number, rng: Rng): Sample[] {
  const out: Sample[] = [];
  const half = Math.floor(n / 2);
  for (const [delta, y] of [
    [0, 1],
    [Math.PI, 0],
  ] as const) {
    for (let i = 0; i < half; i++) {
      const r = (i / half) * 5;
      const t = 1.75 * (i / half) * 2 * Math.PI + delta;
      out.push({
        x1: r * Math.sin(t) + uniform(rng, -1, 1) * noise,
        x2: r * Math.cos(t) + uniform(rng, -1, 1) * noise,
        y,
      });
    }
  }
  return out;
}

/** Regression: target (x1 + x2) / (2 * EXTENT) in [-1, 1], measured before input noise. */
export function plane(n: number, noise: number, rng: Rng): Sample[] {
  const out: Sample[] = [];
  for (let i = 0; i < n; i++) {
    const x1 = uniform(rng, -EXTENT, EXTENT);
    const x2 = uniform(rng, -EXTENT, EXTENT);
    const y = (x1 + x2) / (2 * EXTENT);
    out.push({
      x1: x1 + uniform(rng, -EXTENT, EXTENT) * noise,
      x2: x2 + uniform(rng, -EXTENT, EXTENT) * noise,
      y,
    });
  }
  return out;
}

export function generate(kind: DatasetKind, opts: GenerateOptions): Sample[] {
  const rng = mulberry32(opts.seed);
  const noise = Math.min(0.5, Math.max(0, opts.noise));
  switch (kind) {
    case "circle":
      return circle(opts.n, noise, rng);
    case "xor":
      return xor(opts.n, noise, rng);
    case "gaussians":
      return gaussians(opts.n, noise, rng);
    case "spiral":
      return spiral(opts.n, noise, rng);
    case "plane":
      return plane(opts.n, noise, rng);
    default:
      return [];
  }
}

/**
 * Shuffles a copy of the samples and splits it: the first round(ratio * n) go to training.
 * The input array is left untouched.
 */
export function split(
  samples: readonly Sample[],
  trainRatio: number,
  seed: number,
): { train: Sample[]; test: Sample[] } {
  const copy = samples.slice();
  shuffle(copy, mulberry32(seed ^ 0x9e3779b9));
  const cut = Math.round(Math.min(1, Math.max(0, trainRatio)) * copy.length);
  return { train: copy.slice(0, cut), test: copy.slice(cut) };
}
