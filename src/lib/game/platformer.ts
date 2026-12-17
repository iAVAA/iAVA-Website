/**
 * Pure physics for the home-page platformer. Everything is in document pixels (y grows down).
 * Platforms are one-way: you land on their top edge, jump up through them, and press down
 * to drop through. The page bottom is solid ground.
 */

export interface Platform {
  id: number;
  x: number;
  y: number;
  w: number;
}

export interface Input {
  left: boolean;
  right: boolean;
  down: boolean;
  /** True on the frame the jump key went down. */
  jumpPressed: boolean;
  /** True while the jump key is held. */
  jumpHeld: boolean;
}

export interface Player {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  facing: 1 | -1;
  /** Platform id we stand on, -1 for the floor, null while airborne. */
  ground: number | null;
  airJumps: number;
  coyote: number;
  buffer: number;
  dropping: number;
  dropFrom: number | null;
}

export interface World {
  width: number;
  floor: number;
  platforms: Platform[];
}

export type PhysicsEvent =
  | { type: "land"; id: number; speed: number }
  | { type: "bump"; id: number }
  | { type: "jump"; air: boolean };

export const TUNING = {
  gravity: 2600,
  maxFall: 1500,
  run: 380,
  accelGround: 3600,
  accelAir: 2000,
  friction: 3000,
  jump: 900,
  /** Releasing jump early cuts the upward speed: variable jump height. */
  jumpCut: 0.45,
  coyoteTime: 0.09,
  bufferTime: 0.12,
  airJumps: 1,
  /**
   * How far a platform may move, or differ in height from its neighbour, while you stand on
   * it. Page elements shift a few px when they react, get re-measured, or sit on subpixel
   * positions; without this the feet end up just below the top edge and you drop through.
   */
  stickiness: 14,
};

export function createPlayer(x: number, y: number): Player {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    w: 33,
    h: 51,
    facing: 1,
    ground: null,
    airJumps: TUNING.airJumps,
    coyote: 0,
    buffer: 0,
    dropping: 0,
    dropFrom: null,
  };
}

function approach(v: number, target: number, delta: number) {
  return v < target ? Math.min(v + delta, target) : Math.max(v - delta, target);
}

export function step(
  p0: Player,
  input: Input,
  dt: number,
  world: World,
): { player: Player; events: PhysicsEvent[] } {
  const t = TUNING;
  const p = { ...p0 };
  const events: PhysicsEvent[] = [];
  dt = Math.min(dt, 1 / 30);

  // Horizontal
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const accel = p.ground !== null ? t.accelGround : t.accelAir;
  if (dir !== 0) {
    p.vx = approach(p.vx, dir * t.run, accel * dt);
    p.facing = dir as 1 | -1;
  } else {
    p.vx = approach(p.vx, 0, (p.ground !== null ? t.friction : t.accelAir * 0.5) * dt);
  }

  // Timers
  p.coyote = p.ground !== null ? t.coyoteTime : Math.max(0, p.coyote - dt);
  p.buffer = input.jumpPressed ? t.bufferTime : Math.max(0, p.buffer - dt);
  p.dropping = Math.max(0, p.dropping - dt);

  // Drop through the platform we're on
  if (input.down && p.ground !== null && p.ground >= 0 && input.jumpPressed === false) {
    p.dropFrom = p.ground;
    p.dropping = 0.25;
    p.ground = null;
    p.vy = 60;
  }

  // Jump (ground or coyote), then air jump
  if (p.buffer > 0 && (p.ground !== null || p.coyote > 0)) {
    p.vy = -t.jump;
    p.ground = null;
    p.coyote = 0;
    p.buffer = 0;
    events.push({ type: "jump", air: false });
  } else if (input.jumpPressed && p.ground === null && p.airJumps > 0) {
    p.vy = -t.jump * 0.88;
    p.airJumps -= 1;
    p.buffer = 0;
    events.push({ type: "jump", air: true });
  }
  if (!input.jumpHeld && p.vy < 0) p.vy *= 1 - (1 - t.jumpCut) * Math.min(1, dt * 20);

  // Gravity
  p.vy = Math.min(p.vy + t.gravity * dt, t.maxFall);

  // Move X, clamp to the page
  p.x = Math.max(0, Math.min(world.width - p.w, p.x + p.vx * dt));
  if (p.x <= 0 || p.x >= world.width - p.w) p.vx = 0;

  // Move Y against one-way platforms
  const prevTop = p.y;
  const prevBottom = p.y + p.h;
  p.y += p.vy * dt;
  const bottom = p.y + p.h;

  // Still standing? Walking off an edge makes us airborne.
  if (p.ground !== null && p.ground >= 0) {
    const g = world.platforms.find((pl) => pl.id === p.ground);
    if (!g || p.x + p.w < g.x || p.x > g.x + g.w) p.ground = null;
  }

  if (p.vy >= 0) {
    // Standing (or just stepping off onto the next letter): accept a top edge a little above
    // the feet too. In the air only a real crossing of the edge counts.
    const wasStanding = p0.ground !== null && p.dropping === 0;
    const reach = wasStanding ? t.stickiness : 1;
    // Dropping goes through the whole row we stood on, e.g. every letter of a word.
    const fromY =
      p.dropping > 0 ? world.platforms.find((pl) => pl.id === p.dropFrom)?.y : undefined;
    let best: Platform | null = null;
    for (const pl of world.platforms) {
      if (p.dropping > 0 && pl.id === p.dropFrom) continue;
      if (fromY !== undefined && Math.abs(pl.y - fromY) <= t.stickiness) continue;
      if (p.x + p.w <= pl.x + 2 || p.x >= pl.x + pl.w - 2) continue;
      const crosses = prevBottom <= pl.y + reach && bottom >= pl.y;
      // Prefer the platform under us; among others the highest one.
      if (
        crosses &&
        (!best || best.id !== p0.ground) &&
        (pl.id === p0.ground || !best || pl.y < best.y)
      )
        best = pl;
    }
    if (best) {
      if (p.ground !== best.id) events.push({ type: "land", id: best.id, speed: p.vy });
      p.y = best.y - p.h;
      p.vy = 0;
      p.ground = best.id;
      p.airJumps = t.airJumps;
    } else if (bottom >= world.floor) {
      if (p.ground !== -1) events.push({ type: "land", id: -1, speed: p.vy });
      p.y = world.floor - p.h;
      p.vy = 0;
      p.ground = -1;
      p.airJumps = t.airJumps;
    } else if (p.ground === null || p.ground === -1) {
      p.ground = p.ground === -1 && bottom >= world.floor - 0.5 ? -1 : null;
    }
  } else {
    p.ground = null;
    // Head passes up through an element: tell the page so it can react.
    for (const pl of world.platforms) {
      if (p.x + p.w <= pl.x || p.x >= pl.x + pl.w) continue;
      if (prevTop >= pl.y && p.y < pl.y) events.push({ type: "bump", id: pl.id });
    }
  }
  if (p.y < 0) {
    p.y = 0;
    p.vy = 0;
  }
  return { player: p, events };
}

export interface Coin {
  id: number;
  x: number;
  y: number;
  taken: boolean;
}

export function collect(p: Player, coins: Coin[], radius = 18): number[] {
  const cx = p.x + p.w / 2;
  const cy = p.y + p.h / 2;
  return coins
    .filter(
      (c) =>
        !c.taken && Math.abs(c.x - cx) < radius + p.w / 2 && Math.abs(c.y - cy) < radius + p.h / 2,
    )
    .map((c) => c.id);
}

export function formatTime(ms: number): string {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toFixed(1).padStart(4, "0")}`;
}
