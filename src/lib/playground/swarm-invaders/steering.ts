/**
 * Reynolds-style steering behaviours. Every behaviour returns a steering force in the
 * "desired velocity minus current velocity" form, clamped to maxForce, so they can be
 * weighted and summed. All functions are pure.
 */

export interface Vec {
  x: number;
  y: number;
}

export interface Agent {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export const ZERO: Readonly<Vec> = Object.freeze({ x: 0, y: 0 });

export function len(x: number, y: number): number {
  return Math.hypot(x, y);
}

export function clampLen(v: Vec, max: number): Vec {
  const l = len(v.x, v.y);
  if (l <= max || l === 0) return { x: v.x, y: v.y };
  return { x: (v.x / l) * max, y: (v.y / l) * max };
}

export function add(a: Vec, b: Vec, k = 1): Vec {
  return { x: a.x + b.x * k, y: a.y + b.y * k };
}

export function scale(a: Vec, k: number): Vec {
  return { x: a.x * k, y: a.y * k };
}

/** Steer so the velocity turns towards `dir` at full `maxSpeed`. */
export function steerToward(
  dir: Vec,
  agent: Agent,
  maxSpeed: number,
  maxForce: number,
  speed = maxSpeed,
): Vec {
  const l = len(dir.x, dir.y);
  if (l === 0) return { x: 0, y: 0 };
  const s = Math.min(speed, maxSpeed);
  return clampLen({ x: (dir.x / l) * s - agent.vx, y: (dir.y / l) * s - agent.vy }, maxForce);
}

/**
 * Separation: move away from neighbours, weighted so close ones push much harder
 * (linear falloff to zero at `radius`). Coincident agents get a deterministic nudge.
 */
export function separation(
  self: Agent,
  neighbours: readonly Agent[],
  radius: number,
  maxSpeed: number,
  maxForce: number,
): Vec {
  let sx = 0;
  let sy = 0;
  for (const n of neighbours) {
    const dx = self.x - n.x;
    const dy = self.y - n.y;
    const d = len(dx, dy);
    if (d >= radius) continue;
    const w = 1 - d / radius;
    if (d < 1e-6) {
      sx += w;
      continue;
    }
    sx += (dx / d) * w;
    sy += (dy / d) * w;
  }
  if (sx === 0 && sy === 0) return { x: 0, y: 0 };
  const strength = Math.min(1, len(sx, sy));
  return steerToward({ x: sx, y: sy }, self, maxSpeed, maxForce, maxSpeed * strength + 1e-9);
}

/** Alignment: match the neighbours' average velocity (heading and speed). */
export function alignment(self: Agent, neighbours: readonly Agent[], maxForce: number): Vec {
  if (neighbours.length === 0) return { x: 0, y: 0 };
  let vx = 0;
  let vy = 0;
  for (const n of neighbours) {
    vx += n.vx;
    vy += n.vy;
  }
  vx /= neighbours.length;
  vy /= neighbours.length;
  return clampLen({ x: vx - self.vx, y: vy - self.vy }, maxForce);
}

/** Cohesion: steer towards the neighbours' centre of mass. */
export function cohesion(
  self: Agent,
  neighbours: readonly Agent[],
  maxSpeed: number,
  maxForce: number,
): Vec {
  if (neighbours.length === 0) return { x: 0, y: 0 };
  let cx = 0;
  let cy = 0;
  for (const n of neighbours) {
    cx += n.x;
    cy += n.y;
  }
  cx /= neighbours.length;
  cy /= neighbours.length;
  return arrive(self, cx, cy, maxSpeed, maxForce, 60);
}

/**
 * Arrive: seek a target and slow down inside `slowRadius`. `carry` is the target's own
 * velocity (e.g. a moving formation slot) so the agent can track it without lagging.
 */
export function arrive(
  self: Agent,
  tx: number,
  ty: number,
  maxSpeed: number,
  maxForce: number,
  slowRadius: number,
  carry: Vec = ZERO,
): Vec {
  const dx = tx - self.x;
  const dy = ty - self.y;
  const d = len(dx, dy);
  let desiredX = carry.x;
  let desiredY = carry.y;
  if (d > 1e-6) {
    const s = maxSpeed * Math.min(1, d / slowRadius);
    desiredX += (dx / d) * s;
    desiredY += (dy / d) * s;
  }
  return clampLen({ x: desiredX - self.vx, y: desiredY - self.vy }, maxForce);
}

/** Soft walls: push back inside the box when closer than `margin` to an edge. */
export function containment(
  self: Agent,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  margin: number,
  maxForce: number,
): Vec {
  let fx = 0;
  let fy = 0;
  if (self.x < minX + margin) fx += (minX + margin - self.x) / margin;
  if (self.x > maxX - margin) fx -= (self.x - (maxX - margin)) / margin;
  if (self.y < minY + margin) fy += (minY + margin - self.y) / margin;
  if (self.y > maxY - margin) fy -= (self.y - (maxY - margin)) / margin;
  return clampLen({ x: fx * maxForce, y: fy * maxForce }, maxForce);
}

export interface Threat {
  /** Time (s) until the projectile is closest. */
  t: number;
  /** Closest distance between projectile and agent centre. */
  dist: number;
  /** Lateral unit vector pointing from the projectile's line towards the agent. */
  awayX: number;
  awayY: number;
}

/**
 * Closest point of approach between an agent (assumed to hold still: we want to know
 * whether staying put is safe) and a projectile moving in a straight line. Returns null
 * if the projectile is moving away or closest approach is beyond `lookahead` seconds.
 */
export function threatOf(self: Vec, p: Projectile, lookahead: number): Threat | null {
  const rx = self.x - p.x;
  const ry = self.y - p.y;
  const v2 = p.vx * p.vx + p.vy * p.vy;
  if (v2 === 0) return null;
  const t = (rx * p.vx + ry * p.vy) / v2;
  if (t < 0 || t > lookahead) return null;
  const cx = p.x + p.vx * t;
  const cy = p.y + p.vy * t;
  let ax = self.x - cx;
  let ay = self.y - cy;
  const dist = len(ax, ay);
  if (dist < 1e-6) {
    // Dead centre: pick the perpendicular side deterministically.
    const vl = Math.sqrt(v2);
    ax = -p.vy / vl;
    ay = p.vx / vl;
  } else {
    ax /= dist;
    ay /= dist;
  }
  return { t, dist, awayX: ax, awayY: ay };
}

/**
 * Predictive dodge: look ahead along every projectile's velocity and steer sideways out
 * of the ones whose path would pass within `safeRadius`. Urgency grows as the projectile
 * gets closer in time and as the miss distance shrinks.
 */
export function dodge(
  self: Agent,
  projectiles: readonly Projectile[],
  lookahead: number,
  safeRadius: number,
  maxForce: number,
): Vec {
  let fx = 0;
  let fy = 0;
  for (const p of projectiles) {
    const th = threatOf(self, p, lookahead);
    if (!th || th.dist >= safeRadius) continue;
    const urgency = (1 - th.t / lookahead) * (1 - th.dist / safeRadius);
    fx += th.awayX * urgency;
    fy += th.awayY * urgency;
  }
  if (fx === 0 && fy === 0) return { x: 0, y: 0 };
  const l = len(fx, fy);
  const k = Math.min(1, l * 2.5);
  return { x: (fx / l) * maxForce * k, y: (fy / l) * maxForce * k };
}

/**
 * Lead aiming: unit direction to fire a projectile at `speed` from `from` so that it meets
 * a target moving at constant velocity. Falls back to aiming straight at the target when
 * no interception is possible (target too fast).
 */
export function leadDirection(
  from: Vec,
  target: Agent,
  speed: number,
): { x: number; y: number; t: number } {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const a = target.vx * target.vx + target.vy * target.vy - speed * speed;
  const b = 2 * (dx * target.vx + dy * target.vy);
  const c = dx * dx + dy * dy;
  let t = -1;
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) > 1e-9) t = -c / b;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      const t1 = (-b - s) / (2 * a);
      const t2 = (-b + s) / (2 * a);
      const cands = [t1, t2].filter((x) => x > 0);
      if (cands.length > 0) t = Math.min(...cands);
    }
  }
  if (t <= 0) {
    const d = len(dx, dy) || 1;
    return { x: dx / d, y: dy / d, t: d / speed };
  }
  const ax = dx + target.vx * t;
  const ay = dy + target.vy * t;
  const d = len(ax, ay) || 1;
  return { x: ax / d, y: ay / d, t };
}
