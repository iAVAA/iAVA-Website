import { describe, expect, it } from "vitest";
import {
  createDirector,
  type Director,
  onPlayerHit,
  onShot,
  onWaveCleared,
  stepDirector,
  tuning,
} from "@/lib/playground/swarm-invaders/director";
import {
  circlesOverlap,
  comboMultiplier,
  composeWave,
  createGame,
  type Enemy,
  findBulletHits,
  type Game,
  type Input,
  SPECS,
  STEP,
  step,
} from "@/lib/playground/swarm-invaders/game";

const idle: Input = { left: false, right: false, fire: false, targetX: null };

function runFor(g: Game, seconds: number, input: Input | ((t: number) => Input) = idle) {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) step(g, typeof input === "function" ? input(g.t) : input);
}

/** Replace the wave with a single enemy parked in the play phase. */
function solo(g: Game, kind: Enemy["kind"], x: number, y: number): Enemy {
  const e = g.enemies.find((o) => o.kind === kind) ?? (g.enemies[0] as Enemy);
  Object.assign(e, { kind, x, y, vx: 0, vy: 0, hp: SPECS[kind].hp, r: SPECS[kind].radius });
  e.mode = "flock";
  e.slotX = x - g.formation.x;
  e.slotY = y;
  g.enemies = [e];
  g.phase = "play";
  g.enemyShots = [];
  return e;
}

describe("collisions", () => {
  it("circle overlap is inclusive at the boundary", () => {
    expect(circlesOverlap(0, 0, 3, 10, 0, 7)).toBe(true);
    expect(circlesOverlap(0, 0, 3, 10.01, 0, 7)).toBe(false);
  });

  it("pairs each bullet with the nearest overlapping enemy, at most once each", () => {
    const enemies = [
      { x: 100, y: 100, r: 10 },
      { x: 112, y: 100, r: 10 },
      { x: 400, y: 100, r: 10 },
    ];
    const bullets = [
      { x: 110, y: 100, vx: 0, vy: -600 }, // nearer enemy 1
      { x: 109, y: 101, vx: 0, vy: -600 }, // enemy 1 already taken: falls to enemy 0
      { x: 250, y: 100, vx: 0, vy: -600 }, // nothing
    ];
    expect(findBulletHits(bullets, enemies)).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });

  it("a bullet fired under an enemy kills it and scores", () => {
    const g = createGame(1, 0);
    const e = solo(g, "drifter", 400, 300);
    e.forces.dodge = { x: 0, y: 0 };
    g.director.iq = 0; // weakest dodge
    g.player.x = 400;
    g.bullets.push({ id: 999, x: 400, y: 320, vx: 0, vy: -640 });
    step(g, idle);
    step(g, idle);
    step(g, idle);
    step(g, idle);
    expect(g.enemies.length).toBe(0);
    expect(g.score).toBeGreaterThanOrEqual(SPECS.drifter.points);
    expect(g.events.some((ev) => ev.type === "kill")).toBe(true);
  });

  it("shields take several hits and report blocks", () => {
    const g = createGame(2, 0);
    const e = solo(g, "shield", 400, 300);
    e.mode = "guard";
    g.bullets.push({ id: 1, x: 400, y: 310, vx: 0, vy: -640 });
    step(g, idle);
    step(g, idle);
    expect(g.enemies[0]?.hp).toBe(SPECS.shield.hp - 1);
    expect(g.events.some((ev) => ev.type === "block")).toBe(true);
  });

  it("splitters break into two minis", () => {
    const g = createGame(3, 0);
    solo(g, "splitter", 400, 300);
    g.bullets.push({ id: 1, x: 400, y: 305, vx: 0, vy: -640 });
    step(g, idle);
    expect(g.enemies.map((e) => e.kind)).toEqual(["mini", "mini"]);
  });

  it("an enemy shot costs a life and grants invulnerability", () => {
    const g = createGame(4, 0);
    solo(g, "drifter", 100, 100);
    g.enemyShots.push({ x: g.player.x, y: g.player.y - 4, vx: 0, vy: 200, kind: "drifter" });
    step(g, idle);
    expect(g.lives).toBe(2);
    expect(g.player.invuln).toBeGreaterThan(1.5);
  });
});

describe("dodging in the game", () => {
  function bulletVsDrifter(iq: number) {
    const g = createGame(5, iq);
    g.director.iq = iq;
    const e = solo(g, "drifter", 400, 200);
    g.bullets.push({ id: 1, x: 400.5, y: 500, vx: 0, vy: -640 });
    let hit = false;
    for (let i = 0; i < 120 && !hit; i++) {
      step(g, idle);
      hit = g.events.some((ev) => ev.type === "kill");
    }
    return { hit, moved: Math.abs(e.x - 400) };
  }

  it("a drifter at high swarm IQ steps out of a bullet's path", () => {
    const r = bulletVsDrifter(1);
    expect(r.hit).toBe(false);
    expect(r.moved).toBeGreaterThan(SPECS.drifter.radius);
  });

  it("the same drifter at minimum IQ barely reacts and gets hit", () => {
    expect(bulletVsDrifter(0).hit).toBe(true);
  });
});

describe("director", () => {
  function play(d: Director, seconds: number, good: boolean) {
    for (let t = 0; t < seconds; t += 0.1) {
      stepDirector(d, 0.1, good ? 1 : 1 / 3);
      if (Math.round(t * 10) % 5 === 0) onShot(d, good);
      if (!good && Math.round(t * 10) % 40 === 0) onPlayerHit(d);
    }
    onWaveCleared(d, good ? 8 : 80, 25);
  }

  it("rises with good play", () => {
    const d = createDirector(0.3);
    play(d, 60, true);
    expect(d.iq).toBeGreaterThan(0.75);
  });

  it("falls with bad play", () => {
    const d = createDirector(0.8);
    play(d, 60, false);
    expect(d.iq).toBeLessThan(0.3);
  });

  it("changes smoothly and stays within [0, 1]", () => {
    const d = createDirector(0.5);
    let prev = d.iq;
    for (let i = 0; i < 5000; i++) {
      stepDirector(d, STEP, i % 2 ? 1 : 0);
      if (i % 7 === 0) onShot(d, i % 3 === 0);
      if (i % 301 === 0) onPlayerHit(d);
      if (i % 997 === 0) onWaveCleared(d, i % 2 ? 0.1 : 9999, 20);
      expect(d.iq).toBeGreaterThanOrEqual(0);
      expect(d.iq).toBeLessThanOrEqual(1);
      expect(Math.abs(d.iq - prev)).toBeLessThan(0.01);
      prev = d.iq;
    }
  });

  it("tuning is monotonic in IQ and bounded", () => {
    const lo = tuning(0);
    const hi = tuning(1);
    expect(hi.fireMul).toBeGreaterThan(lo.fireMul);
    expect(hi.dodge).toBeGreaterThan(lo.dodge);
    expect(hi.diveRate).toBeGreaterThan(lo.diveRate);
    expect(hi.maxDivers).toBeGreaterThan(lo.maxDivers);
    expect(tuning(5)).toEqual(hi);
    expect(tuning(-3)).toEqual(lo);
  });

  it("wave composition grows with the wave and the IQ", () => {
    expect(composeWave(1, 0.5)).not.toContain("sniper");
    expect(composeWave(3, 0.5)).toContain("splitter");
    expect(composeWave(5, 0.5).length).toBeGreaterThan(composeWave(1, 0.5).length);
    expect(composeWave(4, 1).length).toBeGreaterThan(composeWave(4, 0).length);
    expect(composeWave(50, 1).length).toBeLessThanOrEqual(44);
  });

  it("combo multiplier is capped", () => {
    expect(comboMultiplier(0)).toBe(1);
    expect(comboMultiplier(100)).toBe(comboMultiplier(8));
  });
});

describe("whole game", () => {
  const script = (t: number): Input => ({
    left: Math.sin(t * 1.3) < -0.2,
    right: Math.sin(t * 1.3) > 0.2,
    fire: true,
    targetX: null,
  });

  it("is deterministic for the same seed", () => {
    const a = createGame(42);
    const b = createGame(42);
    runFor(a, 25, script);
    runFor(b, 25, script);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = createGame(43);
    runFor(c, 25, script);
    expect(JSON.stringify(c)).not.toBe(JSON.stringify(a));
  });

  it("keeps every enemy finite and in a sane area over a long run", () => {
    const g = createGame(9);
    runFor(g, 90, script);
    for (const e of g.enemies) {
      expect(Number.isFinite(e.x) && Number.isFinite(e.y)).toBe(true);
      expect(e.x).toBeGreaterThan(-50);
      expect(e.x).toBeLessThan(850);
    }
    expect(g.director.iq).toBeGreaterThanOrEqual(0);
    expect(g.director.iq).toBeLessThanOrEqual(1);
  });

  it("the swarm settles into formation after the intro", () => {
    const g = createGame(10, 0);
    g.director.iq = 0;
    runFor(g, 4);
    const settled = g.enemies.filter((e) => e.mode !== "enter").length;
    expect(settled / g.enemies.length).toBeGreaterThan(0.8);
  });

  it("clearing a wave starts the next one", () => {
    const g = createGame(11);
    g.phase = "play";
    g.enemies = [];
    step(g, idle);
    expect(g.phase).toBe("cleared");
    runFor(g, 1.5);
    expect(g.wave).toBe(2);
    expect(g.enemies.length).toBeGreaterThan(0);
  });
});
