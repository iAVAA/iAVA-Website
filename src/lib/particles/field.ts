/**
 * Pure logic for the particle portrait: turn an image into particles, then move them with
 * springs back to their home pixel while a pointer pushes them around. No DOM, no WebGL.
 */

export interface Field {
  count: number;
  /** Home position of each particle, x/y pairs in CSS pixels. */
  home: Float32Array;
  /** Offset from home, x/y pairs. The shader draws home + offset. */
  offset: Float32Array;
  velocity: Float32Array;
  /** r, g, b in 0..1 */
  color: Float32Array;
  /** Point size in CSS pixels. */
  size: Float32Array;
  /** Opacity 0..1, lower in the backdrop so the figure reads first. */
  alpha: Float32Array;
}

export interface SampleOptions {
  /** Grid spacing in CSS pixels. */
  step: number;
  /** 0..1 weight for a point in normalised (0..1) coordinates; 0 drops it. */
  mask?: (u: number, v: number) => number;
  /** Backdrop colour; pixels close to it become sparse and faint. */
  backdrop?: [number, number, number];
  /** Custom backdrop test; wins over `backdrop` when given. */
  isBackdrop?: (r: number, g: number, b: number) => boolean;
  /** Deterministic random in [0, 1). */
  random?: () => number;
}

export function sampleImage(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  { step, mask = () => 1, backdrop, isBackdrop, random = Math.random }: SampleOptions,
): Field {
  const home: number[] = [];
  const color: number[] = [];
  const size: number[] = [];
  const alpha: number[] = [];
  for (let y = step / 2; y < height; y += step) {
    for (let x = step / 2; x < width; x += step) {
      // Jitter breaks up the grid so it reads as grain, not as a screen door.
      const jx = Math.min(width - 1, Math.max(0, x + (random() - 0.5) * step * 0.7));
      const jy = Math.min(height - 1, Math.max(0, y + (random() - 0.5) * step * 0.7));
      const m = mask(jx / width, jy / height);
      if (m <= 0.02) continue;
      const i = (Math.floor(jy) * width + Math.floor(jx)) * 4;
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const a = (data[i + 3] ?? 255) / 255;
      if (a < 0.1) continue;
      let weight = m;
      const bg = isBackdrop
        ? isBackdrop(r, g, b)
        : backdrop && Math.hypot(r - backdrop[0], g - backdrop[1], b - backdrop[2]) < 34;
      if (bg) {
        if (random() > 0.06) continue;
        weight *= 0.45;
      }
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      home.push(jx, jy);
      color.push(r / 255, g / 255, b / 255);
      size.push(step * (1.35 + lum * 0.45));
      alpha.push(weight);
    }
  }
  const count = alpha.length;
  return {
    count,
    home: Float32Array.from(home),
    offset: new Float32Array(count * 2),
    velocity: new Float32Array(count * 2),
    color: Float32Array.from(color),
    size: Float32Array.from(size),
    alpha: Float32Array.from(alpha),
  };
}

/** Scatter every particle away from home, for the entrance. */
export function scatter(field: Field, spread: number, random: () => number = Math.random) {
  for (let i = 0; i < field.count; i++) {
    const a = random() * Math.PI * 2;
    const r = spread * (0.35 + random() * 0.65);
    field.offset[i * 2] = Math.cos(a) * r;
    field.offset[i * 2 + 1] = Math.sin(a) * r * 0.6 + spread * 0.25;
    field.velocity[i * 2] = 0;
    field.velocity[i * 2 + 1] = 0;
  }
}

export interface Pusher {
  x: number;
  y: number;
  /** Radius of influence in CSS pixels. */
  radius: number;
  /** 0..1, scales the push (e.g. by pointer speed). */
  strength: number;
}

export const FIELD_TUNING = {
  spring: 26,
  damping: 7.5,
  push: 5200,
  swirl: 0.35,
};

/**
 * Advance the field. Returns the largest offset left, so the caller can stop simulating
 * once everything is home and nothing is pushing.
 */
export function stepField(field: Field, pushers: Pusher[], dt: number, spring = 1): number {
  const k = FIELD_TUNING.spring * spring;
  const damp = Math.exp(-FIELD_TUNING.damping * dt);
  const { home, offset, velocity } = field;
  let maxOffset = 0;
  for (let i = 0; i < field.count; i++) {
    const ix = i * 2;
    const iy = ix + 1;
    let ox = offset[ix] ?? 0;
    let oy = offset[iy] ?? 0;
    let vx = (velocity[ix] ?? 0) - ox * k * dt;
    let vy = (velocity[iy] ?? 0) - oy * k * dt;
    const px = (home[ix] ?? 0) + ox;
    const py = (home[iy] ?? 0) + oy;
    for (const p of pushers) {
      const dx = px - p.x;
      const dy = py - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= p.radius * p.radius || d2 < 1e-4) continue;
      const d = Math.sqrt(d2);
      const f = (1 - d / p.radius) ** 2 * FIELD_TUNING.push * p.strength * dt;
      vx += (dx / d) * f - (dy / d) * f * FIELD_TUNING.swirl;
      vy += (dy / d) * f + (dx / d) * f * FIELD_TUNING.swirl;
    }
    vx *= damp;
    vy *= damp;
    ox += vx * dt;
    oy += vy * dt;
    offset[ix] = ox;
    offset[iy] = oy;
    velocity[ix] = vx;
    velocity[iy] = vy;
    const m = Math.abs(ox) + Math.abs(oy);
    if (m > maxOffset) maxOffset = m;
  }
  return maxOffset;
}

/** Radial kick, for a click or tap. */
export function shockwave(field: Field, x: number, y: number, radius: number, power: number) {
  for (let i = 0; i < field.count; i++) {
    const dx = (field.home[i * 2] ?? 0) + (field.offset[i * 2] ?? 0) - x;
    const dy = (field.home[i * 2 + 1] ?? 0) + (field.offset[i * 2 + 1] ?? 0) - y;
    const d = Math.hypot(dx, dy);
    if (d >= radius || d < 1e-3) continue;
    const f = (1 - d / radius) * power;
    field.velocity[i * 2] = (field.velocity[i * 2] ?? 0) + (dx / d) * f;
    field.velocity[i * 2 + 1] = (field.velocity[i * 2 + 1] ?? 0) + (dy / d) * f;
  }
}
