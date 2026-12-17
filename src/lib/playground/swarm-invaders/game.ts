import {
  createDirector,
  type Director,
  onPlayerHit,
  onShot,
  onWaveCleared,
  stepDirector,
  type Tuning,
  tuning,
} from "./director";
import { chance, createRng, nextFloat, type Rng, range } from "./rng";
import { SpatialHash } from "./spatial-hash";
import {
  type Agent,
  alignment,
  arrive,
  clampLen,
  cohesion,
  containment,
  dodge,
  leadDirection,
  len,
  type Projectile,
  separation,
  type Vec,
} from "./steering";

/**
 * Swarm Invaders: a fixed shooter where the invaders are a flock. Everything here is pure
 * and deterministic: a fixed 1/120 s step, a seeded RNG stored in the state, and a logical
 * 800 x 600 world that the renderer scales to the canvas.
 */

export const WORLD = { w: 800, h: 600 } as const;
export const STEP = 1 / 120;
export const MAX_LIVES = 3;
export const NEIGHBOUR_RADIUS = 64;

export type Kind = "drifter" | "diver" | "shield" | "sniper" | "splitter" | "mini";
export type Mode = "enter" | "flock" | "dive" | "return" | "perch" | "guard";
export type Intent =
  "enter" | "flock" | "dodge" | "dive" | "return" | "guard" | "block" | "perch" | "aim";

export interface Weights {
  sep: number;
  ali: number;
  coh: number;
  form: number;
}

export interface KindSpec {
  radius: number;
  hp: number;
  maxSpeed: number;
  maxForce: number;
  points: number;
  weights: Weights;
  /** How much this kind cares about dodging (multiplies the director's dodge). */
  dodgeMul: number;
  /** Base shots per second. */
  fireRate: number;
  shotSpeed: number;
}

export const SPECS: Record<Kind, KindSpec> = {
  drifter: {
    radius: 11,
    hp: 1,
    maxSpeed: 150,
    maxForce: 520,
    points: 10,
    weights: { sep: 1.6, ali: 0.45, coh: 0.25, form: 1 },
    dodgeMul: 1,
    fireRate: 0.07,
    shotSpeed: 230,
  },
  diver: {
    radius: 11,
    hp: 1,
    maxSpeed: 170,
    maxForce: 560,
    points: 25,
    weights: { sep: 1.5, ali: 0.4, coh: 0.25, form: 1 },
    dodgeMul: 0.8,
    fireRate: 0,
    shotSpeed: 260,
  },
  shield: {
    radius: 17,
    hp: 3,
    maxSpeed: 95,
    maxForce: 300,
    points: 40,
    weights: { sep: 1.8, ali: 0.2, coh: 0, form: 1.2 },
    dodgeMul: 0,
    fireRate: 0,
    shotSpeed: 0,
  },
  sniper: {
    radius: 10,
    hp: 1,
    maxSpeed: 120,
    maxForce: 420,
    points: 60,
    weights: { sep: 1.8, ali: 0, coh: 0, form: 1 },
    dodgeMul: 1.3,
    fireRate: 0.22,
    shotSpeed: 360,
  },
  splitter: {
    radius: 14,
    hp: 1,
    maxSpeed: 120,
    maxForce: 420,
    points: 30,
    weights: { sep: 1.6, ali: 0.45, coh: 0.3, form: 1 },
    dodgeMul: 0.6,
    fireRate: 0.05,
    shotSpeed: 220,
  },
  mini: {
    radius: 7,
    hp: 1,
    maxSpeed: 190,
    maxForce: 600,
    points: 15,
    weights: { sep: 1.4, ali: 0.6, coh: 0.4, form: 0.8 },
    dodgeMul: 1.2,
    fireRate: 0,
    shotSpeed: 0,
  },
};

export const DIVE_SPEED = 300;
/** Dodge stamina drain and recovery per second. */
export const NERVE_DRAIN = 1.4;
export const NERVE_RECOVER = 0.3;
export const PLAYER = {
  y: 556,
  radius: 11,
  speed: 380,
  bulletSpeed: 640,
  cooldown: 0.24,
  maxBullets: 4,
  invuln: 2,
} as const;
export const COMBO_WINDOW = 1.4;

export interface Forces {
  sep: Vec;
  ali: Vec;
  coh: Vec;
  form: Vec;
  dodge: Vec;
  seek: Vec;
}

export interface Enemy extends Agent {
  id: number;
  kind: Kind;
  hp: number;
  r: number;
  /** Formation slot: x relative to the formation centre, y absolute. */
  slotX: number;
  slotY: number;
  mode: Mode;
  intent: Intent;
  /** Seconds in the current mode. */
  timer: number;
  /** Seconds until the next fire roll. */
  fireIn: number;
  /** Sniper: seconds of aiming left, or -1 when not aiming. */
  aimT: number;
  aimX: number;
  aimY: number;
  /** Diver: curl of the pursuit path (signed). */
  curve: number;
  fired: boolean;
  /** Seconds of hit flash left. */
  flash: number;
  /** Dodge stamina, 0..1: drains while dodging, recovers slowly, so nobody dodges forever. */
  nerve: number;
  /** Shield: id of the ally being covered, or -1. */
  ward: number;
  /** Last weighted steering forces, for the "Show the AI" overlay. */
  forces: Forces;
  /** Ids of neighbours found in the last step. */
  nb: number[];
}

export interface Bullet extends Projectile {
  id: number;
}

export interface EnemyShot extends Projectile {
  kind: Kind;
}

export interface Player {
  x: number;
  vx: number;
  y: number;
  cooldown: number;
  invuln: number;
}

export interface Input {
  left: boolean;
  right: boolean;
  fire: boolean;
  /** Pointer target in world x (drag-to-move), or null. */
  targetX: number | null;
}

export type Phase = "intro" | "play" | "cleared" | "over";

export type GameEvent =
  | { type: "kill"; x: number; y: number; kind: Kind; points: number; combo: number }
  | { type: "block"; x: number; y: number }
  | { type: "split"; x: number; y: number }
  | { type: "playerHit"; x: number; y: number; lives: number }
  | { type: "enemyShot"; x: number; y: number; kind: Kind }
  | { type: "shot"; x: number; y: number }
  | { type: "wave"; wave: number; count: number }
  | { type: "cleared"; wave: number; bonus: number }
  | { type: "over"; score: number };

export interface Game {
  rng: Rng;
  t: number;
  phase: Phase;
  phaseT: number;
  wave: number;
  waveT: number;
  /** Enemies the current wave started with. */
  waveSize: number;
  wavesCleared: number;
  score: number;
  lives: number;
  combo: number;
  comboT: number;
  shots: number;
  hits: number;
  player: Player;
  enemies: Enemy[];
  bullets: Bullet[];
  enemyShots: EnemyShot[];
  director: Director;
  formation: { x: number; y: number; vx: number; vy: number };
  nextId: number;
  /** Events since the renderer last drained them. */
  events: GameEvent[];
}

export function createGame(seed: number, startIq?: number): Game {
  const g: Game = {
    rng: createRng(seed),
    t: 0,
    phase: "intro",
    phaseT: 0,
    wave: 0,
    waveT: 0,
    waveSize: 0,
    wavesCleared: 0,
    score: 0,
    lives: MAX_LIVES,
    combo: 0,
    comboT: 0,
    shots: 0,
    hits: 0,
    player: { x: WORLD.w / 2, vx: 0, y: PLAYER.y, cooldown: 0, invuln: 0 },
    enemies: [],
    bullets: [],
    enemyShots: [],
    director: createDirector(startIq),
    formation: { x: WORLD.w / 2, y: 0, vx: 0, vy: 0 },
    nextId: 1,
    events: [],
  };
  startWave(g, 1);
  return g;
}

// ---------------------------------------------------------------- waves

/** Kinds in a wave. Size and mix grow with the wave number and with swarm IQ. */
export function composeWave(wave: number, iq: number): Kind[] {
  const total = Math.round(Math.min(44, (10 + wave * 4) * (0.85 + 0.3 * iq)));
  const diver = Math.round(total * (0.12 + 0.1 * iq));
  const shield = wave >= 2 ? Math.max(1, Math.round(total * (0.06 + 0.06 * iq))) : 0;
  const sniper = wave >= 2 ? Math.min(5, Math.max(1, Math.round(total * (0.04 + 0.06 * iq)))) : 0;
  const splitter = wave >= 3 ? Math.round(total * (0.08 + 0.06 * iq)) : 0;
  const drifter = Math.max(0, total - diver - shield - sniper - splitter);
  const out: Kind[] = [];
  const push = (k: Kind, n: number) => {
    for (let i = 0; i < n; i++) out.push(k);
  };
  push("sniper", sniper);
  push("splitter", splitter);
  push("diver", diver);
  push("drifter", drifter);
  push("shield", shield);
  return out;
}

/** Expected seconds to clear a wave of `n` enemies; used by the director. */
export function parTime(n: number): number {
  return 8 + n * 0.9;
}

function makeEnemy(g: Game, kind: Kind, slotX: number, slotY: number, row: number): Enemy {
  const s = SPECS[kind];
  return {
    id: g.nextId++,
    kind,
    hp: s.hp,
    r: s.radius,
    slotX,
    slotY,
    x: WORLD.w / 2 + slotX * 0.5 + range(g.rng, -80, 80),
    y: -30 - row * 26 - range(g.rng, 0, 40),
    vx: 0,
    vy: 120,
    mode: "enter",
    intent: "enter",
    timer: 0,
    fireIn: range(g.rng, 1, 4),
    aimT: -1,
    aimX: 0,
    aimY: 1,
    curve: 0,
    fired: false,
    flash: 0,
    nerve: 1,
    ward: -1,
    forces: emptyForces(),
    nb: [],
  };
}

function emptyForces(): Forces {
  return {
    sep: { x: 0, y: 0 },
    ali: { x: 0, y: 0 },
    coh: { x: 0, y: 0 },
    form: { x: 0, y: 0 },
    dodge: { x: 0, y: 0 },
    seek: { x: 0, y: 0 },
  };
}

export function startWave(g: Game, wave: number): void {
  g.wave = wave;
  g.waveT = 0;
  g.phase = "intro";
  g.phaseT = 0;
  const kinds = composeWave(wave, g.director.iq);
  const snipers = kinds.filter((k) => k === "sniper");
  const shields = kinds.filter((k) => k === "shield");
  const body = kinds.filter((k) => k !== "sniper" && k !== "shield");
  const enemies: Enemy[] = [];

  snipers.forEach((k, i) => {
    const x = ((i + 0.5) / snipers.length - 0.5) * 560;
    enemies.push(makeEnemy(g, k, x, 56, 0));
  });
  const cols = Math.min(10, Math.max(4, Math.ceil(Math.sqrt(body.length * 2.4))));
  const sx = 54;
  const sy = 42;
  const top = 112;
  const rows = Math.ceil(body.length / cols);
  body.forEach((k, i) => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? body.length - row * cols : cols;
    const col = i % cols;
    const x = (col - (inRow - 1) / 2) * sx;
    enemies.push(makeEnemy(g, k, x, top + row * sy, row + 1));
  });
  const frontY = top + rows * sy + 14;
  shields.forEach((k, i) => {
    const x = ((i + 0.5) / shields.length - 0.5) * Math.min(520, shields.length * 110);
    enemies.push(makeEnemy(g, k, x, frontY, rows + 1));
  });
  g.enemies = enemies;
  g.waveSize = enemies.length;
  g.events.push({ type: "wave", wave, count: enemies.length });
}

// ---------------------------------------------------------------- simulation

const hash = new SpatialHash(NEIGHBOUR_RADIUS);
const scratch: number[] = [];

function enemyShotCap(g: Game): number {
  return Math.min(12, 3 + g.wave + Math.round(g.director.iq * 4));
}

function updatePlayer(g: Game, input: Input, dt: number): void {
  const p = g.player;
  let desired = 0;
  if (input.targetX !== null) {
    desired = Math.max(-PLAYER.speed, Math.min(PLAYER.speed, (input.targetX - p.x) * 12));
  } else {
    desired = ((input.right ? 1 : 0) - (input.left ? 1 : 0)) * PLAYER.speed;
  }
  p.vx += (desired - p.vx) * Math.min(1, dt * 22);
  p.x += p.vx * dt;
  if (p.x < 24) {
    p.x = 24;
    p.vx = 0;
  } else if (p.x > WORLD.w - 24) {
    p.x = WORLD.w - 24;
    p.vx = 0;
  }
  p.cooldown = Math.max(0, p.cooldown - dt);
  p.invuln = Math.max(0, p.invuln - dt);
  if (input.fire && p.cooldown === 0 && g.bullets.length < PLAYER.maxBullets) {
    p.cooldown = PLAYER.cooldown;
    g.bullets.push({ id: g.nextId++, x: p.x, y: p.y - 16, vx: 0, vy: -PLAYER.bulletSpeed });
    g.shots++;
    g.events.push({ type: "shot", x: p.x, y: p.y - 16 });
  }
}

function fireEnemyShot(g: Game, e: Enemy, dx: number, dy: number, speed: number): void {
  const l = len(dx, dy) || 1;
  g.enemyShots.push({
    x: e.x,
    y: e.y + e.r,
    vx: (dx / l) * speed,
    vy: (dy / l) * speed,
    kind: e.kind,
  });
  g.events.push({ type: "enemyShot", x: e.x, y: e.y, kind: e.kind });
}

function pickWard(g: Game, shield: Enemy, taken: Set<number>): number {
  let best = -1;
  let bestScore = -Infinity;
  for (const o of g.enemies) {
    if (o.kind === "shield" || o.kind === "diver" || taken.has(o.id)) continue;
    const score = SPECS[o.kind].points - Math.abs(o.x - shield.x) * 0.12;
    if (score > bestScore) {
      bestScore = score;
      best = o.id;
    }
  }
  return best;
}

/** Advance the whole swarm by dt. */
function updateEnemies(g: Game, dt: number, tun: Tuning): void {
  const enemies = g.enemies;
  const p = g.player;
  const f = g.formation;
  const playing = g.phase === "play";
  hash.clear();
  for (const e of enemies) hash.insert(e.x, e.y);

  const divers = enemies.filter((e) => e.mode === "dive").length;
  let diveBudget = playing ? tun.maxDivers - divers : 0;
  const shotCap = enemyShotCap(g);
  const byId = new Map<number, Enemy>();
  for (const e of enemies) byId.set(e.id, e);
  const warded = new Set<number>();
  for (const e of enemies) if (e.kind === "shield" && byId.has(e.ward)) warded.add(e.ward);

  // First pass: compute forces from the current positions (no in-place drift).
  const accel: { x: number; y: number; maxSpeed: number }[] = [];
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i] as Enemy;
    const s = SPECS[e.kind];
    e.timer += dt;
    e.flash = Math.max(0, e.flash - dt);

    hash.query(e.x, e.y, NEIGHBOUR_RADIUS, scratch, i);
    const all: Enemy[] = [];
    const flockmates: Enemy[] = [];
    e.nb.length = 0;
    for (const j of scratch) {
      const o = enemies[j];
      if (!o) continue;
      all.push(o);
      e.nb.push(o.id);
      if (o.mode === e.mode && o.mode !== "dive") flockmates.push(o);
    }

    let maxSpeed = s.maxSpeed;
    let maxForce = s.maxForce;
    const w: Weights = { ...s.weights };
    let dodgeW = tun.dodge * s.dodgeMul * 2;
    const fo = emptyForces();
    let slotTx = f.x + e.slotX;
    const slotTy = f.y + e.slotY;

    // Mode transitions and mode-specific targets.
    if (e.mode === "enter") {
      maxSpeed *= 1.8;
      maxForce *= 1.4;
      w.ali = 0;
      w.coh = 0;
      dodgeW *= 0.3;
      const d = len(slotTx - e.x, slotTy - e.y);
      if (d < 14) {
        e.mode = e.kind === "sniper" ? "perch" : e.kind === "shield" ? "guard" : "flock";
        e.timer = 0;
      }
    } else if (e.mode === "flock" && e.kind === "diver" && diveBudget > 0) {
      if (chance(g.rng, tun.diveRate * dt)) {
        e.mode = "dive";
        e.timer = 0;
        e.fired = false;
        const side = e.x < p.x ? -1 : 1;
        e.curve = side * range(g.rng, 0.7, 1.15);
        diveBudget--;
      }
    } else if (e.mode === "dive") {
      if (e.y > 512 || e.timer > 3.2) {
        e.mode = "return";
        e.timer = 0;
      }
    } else if (e.mode === "return") {
      maxSpeed = 240;
      if (len(slotTx - e.x, slotTy - e.y) < 16) {
        e.mode = "flock";
        e.timer = 0;
      }
    }

    if (e.mode === "guard") {
      let ward = byId.get(e.ward);
      if (!ward) {
        e.ward = pickWard(g, e, warded);
        if (e.ward >= 0) warded.add(e.ward);
        ward = byId.get(e.ward);
      }
      if (ward) slotTx = ward.x;
      e.intent = "guard";
      // Block: slide under a player bullet that is about to come through.
      let blockX = Number.NaN;
      let bestDy = Infinity;
      for (const b of g.bullets) {
        const dy = b.y - e.y;
        if (dy > 0 && dy < 260 && Math.abs(b.x - e.x) < 90 && dy < bestDy) {
          bestDy = dy;
          blockX = b.x;
        }
      }
      if (!Number.isNaN(blockX)) {
        slotTx = blockX;
        e.intent = "block";
      }
    }

    // Classic boids terms.
    if (w.sep > 0) {
      fo.sep = scaleV(separation(e, all, NEIGHBOUR_RADIUS * 0.62, maxSpeed, maxForce), w.sep);
    }
    if (w.ali > 0 && flockmates.length > 0) {
      fo.ali = scaleV(alignment(e, flockmates, maxForce), w.ali);
    }
    if (w.coh > 0 && flockmates.length > 0) {
      fo.coh = scaleV(cohesion(e, flockmates, maxSpeed, maxForce), w.coh);
    }

    if (e.mode === "dive") {
      // Curved pursuit: aim at where the player will be, rotated by a curl that fades.
      const tx = p.x + p.vx * 0.35;
      const ty = p.y + 4;
      const ang = e.curve * Math.exp(-e.timer * 1.3) * 1.25;
      const dx = tx - e.x;
      const dy = ty - e.y;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      const rx = dx * c - dy * sn;
      const ry = dx * sn + dy * c;
      const speed = DIVE_SPEED + 70 * g.director.iq;
      const l = len(rx, ry) || 1;
      maxSpeed = speed;
      maxForce = 760;
      fo.seek = clampLen({ x: (rx / l) * speed - e.vx, y: (ry / l) * speed - e.vy }, maxForce);
      fo.sep = scaleV(fo.sep, 0.25);
      dodgeW *= 0.35;
      e.intent = "dive";
      if (!e.fired && e.timer > 0.45) {
        e.fired = true;
        if (
          playing &&
          g.enemyShots.length < shotCap &&
          chance(g.rng, Math.min(1, 0.5 * tun.fireMul))
        ) {
          fireEnemyShot(g, e, p.x - e.x, p.y - e.y, 260 * tun.shotSpeedMul);
        }
      }
    } else if (e.mode === "perch") {
      // Snipers hang back high and drift slowly along their perch.
      const tx = f.x * 0.4 + WORLD.w * 0.3 + e.slotX * 1.05;
      fo.form = scaleV(
        arrive(e, tx, 56 + Math.sin(g.t * 0.8 + e.id) * 6, maxSpeed, maxForce, 50),
        w.form,
      );
      e.intent = e.aimT >= 0 ? "aim" : "perch";
    } else {
      const carry = e.mode === "return" ? { x: 0, y: 0 } : { x: f.vx, y: f.vy };
      const slow = e.mode === "guard" ? 30 : 46;
      const fw = e.mode === "return" || e.mode === "enter" ? 2 : w.form;
      fo.form = scaleV(arrive(e, slotTx, slotTy, maxSpeed, maxForce, slow, carry), fw);
      if (e.mode === "enter") e.intent = "enter";
      else if (e.mode === "return") e.intent = "return";
      else if (e.mode === "flock") e.intent = "flock";
    }

    let dodging = false;
    if (dodgeW > 0 && e.nerve > 0) {
      fo.dodge = scaleV(dodge(e, g.bullets, tun.lookahead, e.r + 14, maxForce), dodgeW * e.nerve);
      const dl = len(fo.dodge.x, fo.dodge.y);
      dodging = dl > 0;
      if (dl > maxForce * 0.25 && (e.mode === "flock" || e.mode === "perch")) e.intent = "dodge";
    }
    e.nerve = dodging
      ? Math.max(0, e.nerve - dt * NERVE_DRAIN)
      : Math.min(1, e.nerve + dt * NERVE_RECOVER);

    const maxY = e.mode === "dive" || e.mode === "return" ? WORLD.h + 40 : 470;
    const minY = e.mode === "enter" ? -400 : 24;
    const wall = containment(e, 16, minY, WORLD.w - 16, maxY, 30, maxForce * 2);

    let ax = fo.sep.x + fo.ali.x + fo.coh.x + fo.form.x + fo.dodge.x + fo.seek.x + wall.x;
    let ay = fo.sep.y + fo.ali.y + fo.coh.y + fo.form.y + fo.dodge.y + fo.seek.y + wall.y;
    const total = clampLen({ x: ax, y: ay }, maxForce * 2.2);
    ax = total.x;
    ay = total.y;
    e.forces = fo;
    accel.push({ x: ax, y: ay, maxSpeed });

    // Firing.
    if (playing && e.mode !== "enter") {
      if (e.kind === "sniper") {
        if (e.aimT >= 0) {
          const lead = leadDirection(
            { x: e.x, y: e.y },
            { x: p.x, y: p.y, vx: p.vx, vy: 0 },
            s.shotSpeed * tun.shotSpeedMul,
          );
          e.aimX = lead.x;
          e.aimY = lead.y;
          e.aimT -= dt;
          if (e.aimT < 0) {
            e.aimT = -1;
            if (g.enemyShots.length < shotCap) {
              fireEnemyShot(g, e, lead.x, lead.y, s.shotSpeed * tun.shotSpeedMul);
            }
          }
        } else {
          e.fireIn -= dt;
          if (e.fireIn <= 0) {
            e.fireIn = nextFire(g.rng, s.fireRate * tun.fireMul);
            e.aimT = 0.6;
          }
        }
      } else if (s.fireRate > 0 && (e.mode === "flock" || e.mode === "guard")) {
        e.fireIn -= dt;
        if (e.fireIn <= 0) {
          e.fireIn = nextFire(g.rng, s.fireRate * tun.fireMul);
          if (Math.abs(e.x - p.x) < 160 && g.enemyShots.length < shotCap) {
            fireEnemyShot(g, e, (p.x - e.x) * 0.15, p.y - e.y, s.shotSpeed * tun.shotSpeedMul);
          }
        }
      }
    }
  }

  // Second pass: integrate.
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i] as Enemy;
    const a = accel[i];
    if (!a) continue;
    e.vx += a.x * dt;
    e.vy += a.y * dt;
    const v = clampLen({ x: e.vx, y: e.vy }, a.maxSpeed);
    e.vx = v.x;
    e.vy = v.y;
    e.x += e.vx * dt;
    e.y += e.vy * dt;
  }
}

function scaleV(v: Vec, k: number): Vec {
  return { x: v.x * k, y: v.y * k };
}

/** Exponentially distributed wait for a Poisson process with `rate` per second. */
function nextFire(rng: Rng, rate: number): number {
  if (rate <= 0) return Infinity;
  return -Math.log(1 - nextFloat(rng) * 0.999) / rate;
}

/** Circle overlap test (touching counts). */
export function circlesOverlap(
  ax: number,
  ay: number,
  ar: number,
  bx: number,
  by: number,
  br: number,
): boolean {
  const dx = ax - bx;
  const dy = ay - by;
  const r = ar + br;
  return dx * dx + dy * dy <= r * r;
}

export const BULLET_RADIUS = 3;

/**
 * Pair every bullet with the first enemy it overlaps (nearest), using a spatial hash.
 * Returns [bulletIndex, enemyIndex] pairs; each enemy and bullet appears at most once.
 */
export function findBulletHits(
  bullets: readonly Projectile[],
  enemies: readonly { x: number; y: number; r: number }[],
): [number, number][] {
  const h = new SpatialHash(NEIGHBOUR_RADIUS);
  let maxR = 0;
  for (const e of enemies) {
    h.insert(e.x, e.y);
    maxR = Math.max(maxR, e.r);
  }
  const out: [number, number][] = [];
  const used = new Set<number>();
  const found: number[] = [];
  bullets.forEach((b, bi) => {
    h.query(b.x, b.y, maxR + BULLET_RADIUS, found);
    let best = -1;
    let bestD = Infinity;
    for (const ei of found) {
      if (used.has(ei)) continue;
      const e = enemies[ei];
      if (!e || !circlesOverlap(b.x, b.y, BULLET_RADIUS, e.x, e.y, e.r)) continue;
      const d = len(b.x - e.x, b.y - e.y);
      if (d < bestD) {
        bestD = d;
        best = ei;
      }
    }
    if (best >= 0) {
      used.add(best);
      out.push([bi, best]);
    }
  });
  return out;
}

function killEnemy(g: Game, e: Enemy): void {
  g.combo = g.comboT > 0 ? g.combo + 1 : 0;
  g.comboT = COMBO_WINDOW;
  const mult = comboMultiplier(g.combo);
  const base = SPECS[e.kind].points * (e.mode === "dive" ? 2 : 1);
  const points = Math.round(base * mult);
  g.score += points;
  g.events.push({ type: "kill", x: e.x, y: e.y, kind: e.kind, points, combo: g.combo });
  if (e.kind === "splitter") {
    g.events.push({ type: "split", x: e.x, y: e.y });
    for (const side of [-1, 1]) {
      const m = makeEnemy(g, "mini", e.slotX + side * 14, e.slotY, 0);
      m.x = e.x + side * 8;
      m.y = e.y;
      m.vx = side * 160;
      m.vy = -40;
      m.mode = "flock";
      m.intent = "flock";
      m.flash = 0.2;
      g.enemies.push(m);
    }
  }
}

export function comboMultiplier(combo: number): number {
  return 1 + Math.min(combo, 8) * 0.25;
}

function hitPlayer(g: Game): void {
  const p = g.player;
  g.lives--;
  p.invuln = PLAYER.invuln;
  g.combo = 0;
  g.comboT = 0;
  onPlayerHit(g.director);
  g.events.push({ type: "playerHit", x: p.x, y: p.y, lives: g.lives });
  g.enemyShots.length = 0;
  if (g.lives <= 0) {
    g.lives = 0;
    g.phase = "over";
    g.phaseT = 0;
    g.events.push({ type: "over", score: g.score });
  }
}

function collide(g: Game): void {
  // Player bullets against enemies.
  const hits = findBulletHits(g.bullets, g.enemies);
  if (hits.length > 0) {
    const deadBullets = new Set<number>();
    const killed = new Set<number>();
    for (const [bi, ei] of hits) {
      const e = g.enemies[ei];
      if (!e) continue;
      deadBullets.add(bi);
      g.hits++;
      onShot(g.director, true);
      e.hp--;
      e.flash = 0.12;
      if (e.hp <= 0) killed.add(ei);
      else g.events.push({ type: "block", x: e.x, y: e.y + e.r });
    }
    g.bullets = g.bullets.filter((_, i) => !deadBullets.has(i));
    const dead = g.enemies.filter((_, i) => killed.has(i));
    g.enemies = g.enemies.filter((_, i) => !killed.has(i));
    for (const e of dead) killEnemy(g, e);
  }

  if (g.phase === "over") return;
  const p = g.player;
  if (p.invuln > 0) return;
  for (const s of g.enemyShots) {
    if (circlesOverlap(s.x, s.y, 3, p.x, p.y, PLAYER.radius)) {
      hitPlayer(g);
      return;
    }
  }
  for (let i = 0; i < g.enemies.length; i++) {
    const e = g.enemies[i] as Enemy;
    if (e.mode !== "dive" && e.y < p.y - 40) continue;
    if (circlesOverlap(e.x, e.y, e.r, p.x, p.y, PLAYER.radius + 2)) {
      g.enemies.splice(i, 1);
      killEnemy(g, e);
      hitPlayer(g);
      return;
    }
  }
}

function moveProjectiles(g: Game, dt: number): void {
  const keep: Bullet[] = [];
  for (const b of g.bullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.y < -10) onShot(g.director, false);
    else keep.push(b);
  }
  g.bullets = keep;
  const shots: EnemyShot[] = [];
  for (const s of g.enemyShots) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (s.y < WORLD.h + 10 && s.x > -10 && s.x < WORLD.w + 10) shots.push(s);
  }
  g.enemyShots = shots;
}

/** Advance the game by one fixed step. */
export function step(g: Game, input: Input, dt: number = STEP): void {
  if (g.phase === "over") return;
  g.t += dt;
  g.phaseT += dt;
  g.waveT += dt;

  const tun = tuning(g.director.iq);
  stepDirector(g.director, dt, g.lives / MAX_LIVES);

  // The formation sways side to side and breathes a little.
  const fx = WORLD.w / 2 + Math.sin(g.t * 0.42) * 90;
  const fy = Math.sin(g.t * 0.9) * 6;
  g.formation.vx = (fx - g.formation.x) / dt;
  g.formation.vy = (fy - g.formation.y) / dt;
  g.formation.x = fx;
  g.formation.y = fy;

  if (g.comboT > 0) {
    g.comboT = Math.max(0, g.comboT - dt);
    if (g.comboT === 0) g.combo = 0;
  }

  if (g.phase === "intro" && g.phaseT > 1.8) {
    g.phase = "play";
    g.phaseT = 0;
  }

  updatePlayer(g, input, dt);
  updateEnemies(g, dt, tun);
  moveProjectiles(g, dt);
  collide(g);
  // collide() may have ended the game; re-read the phase (TS narrowed it above).
  if ((g.phase as Phase) === "over") return;

  if (g.enemies.length === 0 && (g.phase === "play" || g.phase === "intro")) {
    const bonus = g.wave * 50;
    g.score += bonus;
    g.wavesCleared++;
    onWaveCleared(g.director, g.waveT, parTime(g.waveSize));
    g.events.push({ type: "cleared", wave: g.wave, bonus });
    g.phase = "cleared";
    g.phaseT = 0;
  } else if (g.phase === "cleared" && g.phaseT > 1.4) {
    startWave(g, g.wave + 1);
  }
}

/** Accuracy so far, 0..1. */
export function accuracy(g: Game): number {
  return g.shots === 0 ? 0 : g.hits / g.shots;
}
