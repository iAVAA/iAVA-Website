import type { Platform, Player } from "./platformer";

/**
 * Level rules for "Play the page": every page of the site is a level, played in nav order.
 * Each level hides more commits than the last; once they are all collected an exit door opens
 * close to the player. Pure functions only, so the rules stay testable.
 */

export const START_LIVES = 3;

/** Commits to collect on a level (0-based): 8, 12, 16, 20, 24... */
export function commitsFor(level: number): number {
  return 8 + 4 * Math.max(0, level);
}

const trim = (p: string) => p.replace(/\/+$/, "") || "/";

/** Index of the level for a pathname, or -1 when the page is not part of the run. */
export function levelIndex(pathname: string, levels: readonly string[]): number {
  const here = trim(pathname);
  return levels.findIndex((l) => trim(l) === here);
}

/** Small deterministic PRNG so a level always hides its commits in the same places. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface CommitPick {
  /** Platform id the commit hovers over. */
  id: number;
  /** Horizontal position along the platform, 0..1. */
  fx: number;
  /** Height above the platform top, in px. High ones need a jump. */
  lift: number;
}

export const LIFT_LOW = 42;
export const LIFT_HIGH = 118;

/** Wide platforms are split into slots this wide, so long rows can hold several commits. */
export const SLOT = 140;

/**
 * Spread `count` commits over the page: platforms are cut into slots, sorted top to bottom
 * and split into equal buckets, one commit per bucket, so they cover the whole page instead
 * of clumping. High commits (that need a jump) never go above `minY`.
 */
export function pickCommits(
  platforms: readonly Platform[],
  count: number,
  seed: number,
  { minWidth = 24, minY = 90 } = {},
): CommitPick[] {
  const rand = mulberry32(seed);
  const slots = platforms
    .filter((p) => p.w >= minWidth && p.y >= minY)
    .flatMap((p) => {
      const k = Math.max(1, Math.floor(p.w / SLOT));
      return Array.from({ length: k }, (_, j) => ({ p, lo: j / k, hi: (j + 1) / k }));
    })
    .sort((a, b) => a.p.y - b.p.y || a.p.x + a.lo * a.p.w - (b.p.x + b.lo * b.p.w));
  const n = Math.min(count, slots.length);
  const picks: CommitPick[] = [];
  for (let i = 0; i < n; i++) {
    const idx = Math.min(slots.length - 1, Math.floor(((i + rand() * 0.999) * slots.length) / n));
    const slot = slots[idx];
    if (!slot) continue;
    const fx = slot.lo + (slot.hi - slot.lo) * (0.2 + rand() * 0.6);
    const high = rand() < 0.3 && slot.p.y - LIFT_HIGH >= minY;
    picks.push({ id: slot.p.id, fx, lift: high ? LIFT_HIGH : LIFT_LOW });
  }
  return picks;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DOOR = { w: 36, h: 54 };

export interface DoorPick {
  /** Platform id the door stands on. */
  id: number;
  /** Left edge of the door along the platform, 0..1. */
  fx: number;
}

/**
 * Where the exit appears once every commit is in: on a platform in view, about `reach` px
 * from the player, preferring level ground or a short climb over a big jump up.
 */
export function exitNear(
  platforms: readonly Platform[],
  player: Pick<Player, "x" | "y" | "w" | "h">,
  view: { top: number; bottom: number },
  reach = 300,
): DoorPick | null {
  const px = player.x + player.w / 2;
  const feet = player.y + player.h;
  const fits = platforms.filter((p) => p.w >= DOOR.w + 8);
  const inView = fits.filter((p) => p.y - DOOR.h >= view.top + 24 && p.y <= view.bottom - 24);
  let best: { pick: DoorPick; score: number } | null = null;
  for (const p of inView.length > 0 ? inView : fits) {
    const lo = p.x + 4;
    const hi = p.x + p.w - DOOR.w - 4;
    // Try the spot `reach` away on each side, clamped onto the platform.
    for (const side of [1, -1]) {
      const left = Math.min(hi, Math.max(lo, px + side * reach - DOOR.w / 2));
      const dx = left + DOOR.w / 2 - px;
      const dy = p.y - feet;
      const dist = Math.hypot(dx, dy);
      const score =
        Math.abs(dist - reach) + (dy < -140 ? (-140 - dy) * 2 : 0) + (dist < 120 ? 400 : 0);
      if (!best || score < best.score) best = { pick: { id: p.id, fx: (left - p.x) / p.w }, score };
    }
  }
  return best?.pick ?? null;
}

/** The door's box for a pick, given where its platform is now. */
export function doorRect(pick: DoorPick, platform: Platform): Rect {
  return { x: platform.x + pick.fx * platform.w, y: platform.y - DOOR.h, w: DOOR.w, h: DOOR.h };
}

export function touches(p: Pick<Player, "x" | "y" | "w" | "h">, r: Rect): boolean {
  return p.x < r.x + r.w && p.x + p.w > r.x && p.y < r.y + r.h && p.y + p.h > r.y;
}

/** You fall off the page once your head is past its bottom edge. */
export function fellOff(p: Pick<Player, "y">, pageHeight: number): boolean {
  return p.y > pageHeight + 20;
}

/** State carried from one page to the next while the run is going. */
export interface Carry {
  level: number;
  lives: number;
  elapsed: number;
  at: number;
}

export function parseCarry(raw: string | null, now: number, maxAge = 20_000): Carry | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as Partial<Carry>;
    if (
      typeof c.level !== "number" ||
      typeof c.lives !== "number" ||
      typeof c.elapsed !== "number" ||
      typeof c.at !== "number" ||
      c.lives < 1 ||
      now - c.at > maxAge
    )
      return null;
    return { level: c.level, lives: c.lives, elapsed: c.elapsed, at: c.at };
  } catch {
    return null;
  }
}
