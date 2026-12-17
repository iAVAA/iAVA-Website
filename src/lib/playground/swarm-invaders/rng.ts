/**
 * Mulberry32: a tiny, fast, seedable PRNG. The state is a plain number so the whole game
 * state stays serialisable and two runs with the same seed are bit-for-bit identical.
 */
export interface Rng {
  state: number;
}

export function createRng(seed: number): Rng {
  return { state: seed >>> 0 };
}

/** Uniform float in [0, 1). */
export function nextFloat(rng: Rng): number {
  rng.state = (rng.state + 0x6d2b79f5) >>> 0;
  let t = rng.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function range(rng: Rng, min: number, max: number): number {
  return min + (max - min) * nextFloat(rng);
}

export function chance(rng: Rng, p: number): boolean {
  return nextFloat(rng) < p;
}
