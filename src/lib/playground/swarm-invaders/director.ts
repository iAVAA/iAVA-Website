/**
 * Adaptive difficulty ("the director"). It watches how the player is doing through a few
 * exponential moving averages and folds them into a skill estimate in [0, 1]. The visible
 * "swarm IQ" chases that estimate with a time constant, so difficulty never jumps, and it
 * drops when the player is struggling (hits taken, low lives, slow clears).
 */

export interface Director {
  /** EMA of shot outcomes (1 hit, 0 miss). */
  accuracy: number;
  /** EMA of how long the player survived between hits, normalised to [0, 1]. */
  survival: number;
  /** EMA of wave clear speed relative to par, normalised to [0, 1]. */
  pace: number;
  /** Seconds since the player was last hit. */
  sinceHit: number;
  /** Lives left, normalised to [0, 1]. */
  lives: number;
  /** Instant skill estimate, [0, 1]. */
  skill: number;
  /** Smoothed value the swarm actually uses ("swarm IQ"), [0, 1]. */
  iq: number;
}

export const DIRECTOR = {
  start: 0.3,
  accuracyAlpha: 0.08,
  survivalAlpha: 0.35,
  paceAlpha: 0.5,
  /** Seconds without being hit that count as "fully comfortable". */
  comfortable: 30,
  /** Time constant (s) for IQ to follow the skill estimate. */
  tau: 5,
  weights: { accuracy: 0.35, survival: 0.3, pace: 0.2, lives: 0.15 },
} as const;

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : Number.isFinite(x) ? x : 0;
}

export function ema(prev: number, sample: number, alpha: number): number {
  return prev + (sample - prev) * alpha;
}

export function createDirector(start: number = DIRECTOR.start): Director {
  const s = clamp01(start);
  return {
    accuracy: s,
    survival: s,
    pace: s,
    sinceHit: 0,
    lives: 1,
    skill: s,
    iq: s,
  };
}

/** A player bullet resolved: it hit something, or it left the screen. */
export function onShot(d: Director, hit: boolean): void {
  d.accuracy = clamp01(ema(d.accuracy, hit ? 1 : 0, DIRECTOR.accuracyAlpha));
}

/** The player took a hit. */
export function onPlayerHit(d: Director): void {
  d.survival = clamp01(
    ema(d.survival, clamp01(d.sinceHit / DIRECTOR.comfortable), DIRECTOR.survivalAlpha),
  );
  d.sinceHit = 0;
}

/** A wave was cleared in `seconds`; `par` is the expected time for that wave. */
export function onWaveCleared(d: Director, seconds: number, par: number): void {
  // At par -> 0.5; twice as fast -> 1; twice as slow -> ~0.
  const ratio = par / Math.max(1, seconds);
  const sample = clamp01((ratio - 0.5) / 1.0);
  d.pace = clamp01(ema(d.pace, sample, DIRECTOR.paceAlpha));
}

/** Skill estimate from the current averages; pure. */
export function estimateSkill(d: Director): number {
  const w = DIRECTOR.weights;
  // Survival mixes the long-term average with the live streak, so a long clean run counts
  // before the next hit closes the interval.
  const streak = clamp01(d.sinceHit / DIRECTOR.comfortable);
  const survival = Math.max(d.survival, 0.5 * d.survival + 0.5 * streak);
  return clamp01(
    w.accuracy * d.accuracy + w.survival * survival + w.pace * d.pace + w.lives * d.lives,
  );
}

/** Advance time; `lives01` is lives left / max lives. */
export function stepDirector(d: Director, dt: number, lives01: number): void {
  d.sinceHit += dt;
  d.lives = clamp01(lives01);
  d.skill = estimateSkill(d);
  const k = 1 - Math.exp(-dt / DIRECTOR.tau);
  d.iq = clamp01(d.iq + (d.skill - d.iq) * k);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export interface Tuning {
  /** Multiplier on every enemy's fire rate. */
  fireMul: number;
  /** Strength of the predictive bullet dodge, [0, 1]. */
  dodge: number;
  /** How far ahead (s) enemies look along bullet paths. */
  lookahead: number;
  /** Chance per second that an idle diver starts a dive. */
  diveRate: number;
  /** Divers allowed in the air at once. */
  maxDivers: number;
  /** Multiplier on enemy bullet speed. */
  shotSpeedMul: number;
}

/** Map swarm IQ to concrete behaviour knobs. Monotonic in iq and bounded. */
export function tuning(iq: number): Tuning {
  const t = clamp01(iq);
  return {
    fireMul: lerp(0.5, 1.5, t),
    dodge: lerp(0.06, 0.8, t),
    lookahead: lerp(0.25, 0.65, t),
    diveRate: lerp(0.03, 0.2, t),
    maxDivers: 1 + Math.round(t * 3),
    shotSpeedMul: lerp(0.85, 1.2, t),
  };
}
