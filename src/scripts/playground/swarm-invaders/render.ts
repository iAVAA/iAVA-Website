import type { SwarmStrings } from "@/i18n/playground/swarm-invaders";
import { tuning } from "@/lib/playground/swarm-invaders/director";
import {
  type Enemy,
  type Game,
  type GameEvent,
  type Intent,
  type Kind,
  NEIGHBOUR_RADIUS,
  PLAYER,
  WORLD,
} from "@/lib/playground/swarm-invaders/game";

/**
 * Canvas2D renderer for Swarm Invaders. Draws the logical 800 x 600 world letterboxed into
 * the stage at device resolution, plus the purely cosmetic layers that the simulation does
 * not know about: studio dust, kill bursts, diver trails, floating scores and the
 * "Show the AI" overlay.
 */

export const C = {
  deep: "#2b2422",
  lift: "#4a403c",
  key: "#f1ece6",
  dust: "#b9ada6",
  silver: "#c8cdd3",
  tally: "#ff5a3c",
  line: "rgba(241,236,230,0.14)",
} as const;

const FORCE_COLORS = {
  sep: C.silver,
  ali: "#8fb6c6",
  coh: "#d6b48a",
  form: C.dust,
  dodge: C.tally,
  seek: C.key,
} as const;
type ForceKey = keyof typeof FORCE_COLORS;

const KIND_COLOR: Record<Kind, string> = {
  drifter: C.silver,
  diver: C.key,
  shield: C.dust,
  sniper: C.silver,
  splitter: C.dust,
  mini: C.silver,
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
}

interface Floater {
  x: number;
  y: number;
  text: string;
  life: number;
}

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
}

export interface View {
  /** CSS px size of the canvas. */
  w: number;
  h: number;
  dpr: number;
  /** World -> CSS px. */
  scale: number;
  ox: number;
  oy: number;
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private particles: Particle[] = [];
  private floaters: Floater[] = [];
  private motes: Mote[] = [];
  private trails = new Map<number, { x: number; y: number }[]>();
  private shake = 0;
  private playerFlash = 0;
  private ring = 0;
  view: View = { w: 1, h: 1, dpr: 1, scale: 1, ox: 0, oy: 0 };
  debug = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly labels: SwarmStrings,
    private readonly reduced: boolean,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    this.ctx = ctx;
  }

  /** Fit the world into the stage; `top` is the space the HUD takes. */
  resize(w: number, h: number, top: number): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    const pad = w < 640 ? 8 : 20;
    const availW = w - pad * 2;
    const availH = h - top - pad * 2;
    const scale = Math.max(0.1, Math.min(availW / WORLD.w, availH / WORLD.h));
    const ox = (w - WORLD.w * scale) / 2;
    // Portrait: keep the playfield at the top so the free space below is a thumb area.
    const portrait = h > w * 1.1;
    const oy = top + pad + (portrait ? 0 : (availH - WORLD.h * scale) / 2);
    this.view = { w, h, dpr, scale, ox, oy };
    if (this.motes.length === 0) this.seedMotes();
  }

  /** CSS px (relative to the canvas) -> world x. */
  toWorldX(px: number): number {
    return (px - this.view.ox) / this.view.scale;
  }

  private seedMotes(): void {
    const n = 70;
    for (let i = 0; i < n; i++) {
      this.motes.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.004,
        vy: -0.002 - Math.random() * 0.006,
        r: 0.4 + Math.random() * 1.3,
        a: 0.05 + Math.random() * 0.22,
      });
    }
  }

  reset(): void {
    this.particles = [];
    this.floaters = [];
    this.trails.clear();
    this.shake = 0;
    this.playerFlash = 0;
    this.ring = 0;
  }

  /** Turn simulation events into cosmetic effects. */
  handle(ev: GameEvent): void {
    switch (ev.type) {
      case "kill": {
        const n = this.reduced ? 6 : 16;
        this.burst(ev.x, ev.y, KIND_COLOR[ev.kind], n, ev.kind === "shield" ? 240 : 180);
        const mult =
          ev.combo > 0
            ? `  x${(1 + Math.min(ev.combo, 8) * 0.25).toFixed(2).replace(/\.?0+$/, "")}`
            : "";
        this.floaters.push({ x: ev.x, y: ev.y - 10, text: `+${ev.points}${mult}`, life: 0.9 });
        break;
      }
      case "block":
        this.burst(ev.x, ev.y, C.dust, this.reduced ? 3 : 7, 120);
        break;
      case "playerHit":
        this.burst(ev.x, ev.y, C.tally, this.reduced ? 8 : 26, 260);
        this.playerFlash = 0.5;
        this.ring = 0.6;
        if (!this.reduced) this.shake = 1;
        break;
      case "over":
        if (!this.reduced) this.shake = 1;
        break;
      default:
        break;
    }
  }

  private burst(x: number, y: number, color: string, n: number, speed: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      const life = 0.35 + Math.random() * 0.45;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life,
        max: life,
        color,
        size: 1.2 + Math.random() * 1.8,
      });
    }
  }

  /** Advance cosmetic effects (real time, not the sim clock). */
  tick(dt: number, game: Game | null, animateDust: boolean): void {
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - dt * 2.5;
      p.vy *= 1 - dt * 2.5;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const f of this.floaters) {
      f.y -= 28 * dt;
      f.life -= dt;
    }
    this.floaters = this.floaters.filter((f) => f.life > 0);
    this.shake = Math.max(0, this.shake - dt * 3);
    this.playerFlash = Math.max(0, this.playerFlash - dt);
    this.ring = Math.max(0, this.ring - dt);
    if (animateDust) {
      for (const m of this.motes) {
        m.x = (m.x + m.vx * dt + 1) % 1;
        m.y = (m.y + m.vy * dt + 1) % 1;
      }
    }
    if (game) {
      const alive = new Set<number>();
      for (const e of game.enemies) {
        if (e.kind !== "diver") continue;
        alive.add(e.id);
        let t = this.trails.get(e.id);
        if (!t) {
          t = [];
          this.trails.set(e.id, t);
        }
        if (e.mode === "dive" || e.mode === "return") {
          t.push({ x: e.x, y: e.y });
          if (t.length > 14) t.shift();
        } else if (t.length > 0) {
          t.shift();
        }
      }
      for (const id of this.trails.keys()) if (!alive.has(id)) this.trails.delete(id);
    }
  }

  draw(game: Game | null, opts: { showPlayer: boolean; dim: boolean; banner?: boolean }): void {
    const { ctx } = this;
    const v = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Studio dust over the whole stage, in CSS px.
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    for (const m of this.motes) {
      ctx.globalAlpha = m.a;
      ctx.fillStyle = C.key;
      ctx.beginPath();
      ctx.arc(m.x * v.w, m.y * v.h, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const sk = this.shake * this.shake * 5;
    const sx = sk ? (Math.random() - 0.5) * sk : 0;
    const sy = sk ? (Math.random() - 0.5) * sk : 0;
    const s = v.scale * v.dpr;
    ctx.setTransform(s, 0, 0, s, (v.ox + sx) * v.dpr, (v.oy + sy) * v.dpr);

    this.drawFrame();
    if (!game) return;
    if (opts.dim) ctx.globalAlpha = 0.55;

    if (this.debug) this.drawDebugUnder(game);
    this.drawTrails();
    for (const e of game.enemies) this.drawEnemy(e, game);
    this.drawProjectiles(game);
    if (opts.showPlayer) this.drawPlayer(game);
    this.drawParticles();
    if (this.debug) this.drawDebugOver(game);
    ctx.globalAlpha = 1;
    if (opts.banner !== false) this.drawBanner(game);

    if (this.debug) {
      ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
      this.drawDebugLegend(game);
    }
  }

  // ------------------------------------------------------------------ layers

  private drawFrame(): void {
    const { ctx } = this;
    const px = 1 / this.view.scale;
    ctx.strokeStyle = C.line;
    ctx.lineWidth = px;
    // Viewfinder corners rather than a box: the stage is a studio, the world is the frame.
    const L = 18;
    const corners: [number, number, number, number][] = [
      [0, 0, 1, 1],
      [WORLD.w, 0, -1, 1],
      [0, WORLD.h, 1, -1],
      [WORLD.w, WORLD.h, -1, -1],
    ];
    ctx.beginPath();
    for (const [x, y, dx, dy] of corners) {
      ctx.moveTo(x + dx * L, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * L);
    }
    ctx.stroke();
    // Floor line under the player.
    ctx.beginPath();
    ctx.moveTo(40, PLAYER.y + 26);
    ctx.lineTo(WORLD.w - 40, PLAYER.y + 26);
    ctx.stroke();
  }

  private glow(color: string, blur: number): void {
    this.ctx.shadowColor = color;
    this.ctx.shadowBlur = blur * this.view.scale * this.view.dpr;
  }

  private drawEnemy(e: Enemy, g: Game): void {
    const { ctx } = this;
    const color = KIND_COLOR[e.kind];
    ctx.save();
    ctx.translate(e.x, e.y);
    let rot = Math.max(-0.45, Math.min(0.45, e.vx / 380));
    if (e.mode === "dive" || e.mode === "return") rot = Math.atan2(e.vy, e.vx) - Math.PI / 2;
    ctx.rotate(rot);
    ctx.scale(e.r, e.r);
    ctx.lineWidth = (e.kind === "shield" ? 2.6 : 1.8) / e.r;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = color;
    ctx.fillStyle = e.flash > 0 ? C.key : "rgba(241,236,230,0.06)";
    this.glow(color, e.flash > 0 ? 18 : 9);
    shapePath(ctx, e.kind);
    if (e.kind !== "shield") ctx.fill();
    ctx.stroke();
    if (e.kind === "shield" && e.hp < 3) {
      // Damage notches.
      ctx.shadowBlur = 0;
      ctx.strokeStyle = C.deep;
      ctx.lineWidth = 2 / e.r;
      ctx.beginPath();
      for (let i = 0; i < 3 - e.hp; i++) {
        const a = Math.PI * (0.35 + i * 0.3);
        ctx.moveTo(Math.cos(a) * 0.8, -0.3 + Math.sin(a) * 0.8);
        ctx.lineTo(Math.cos(a) * 1.15, -0.3 + Math.sin(a) * 1.15);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.shadowBlur = 0;

    // Snipers telegraph their lead shot with a thin red sight line.
    if (e.kind === "sniper" && e.aimT >= 0 && g.phase === "play") {
      const k = 1 - e.aimT / 0.6;
      ctx.save();
      ctx.strokeStyle = C.tally;
      ctx.globalAlpha *= 0.15 + 0.45 * k;
      ctx.lineWidth = 1 / this.view.scale;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + e.aimX * 700, e.y + e.aimY * 700);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawTrails(): void {
    const { ctx } = this;
    ctx.lineCap = "round";
    for (const t of this.trails.values()) {
      for (let i = 1; i < t.length; i++) {
        const a = t[i - 1];
        const b = t[i];
        if (!a || !b) continue;
        const k = i / t.length;
        ctx.strokeStyle = `rgba(241,236,230,${(k * 0.35).toFixed(3)})`;
        ctx.lineWidth = 1 + k * 4;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }

  private drawProjectiles(g: Game): void {
    const { ctx } = this;
    ctx.lineCap = "round";
    ctx.strokeStyle = C.key;
    ctx.lineWidth = 2.5;
    this.glow(C.key, 8);
    ctx.beginPath();
    for (const b of g.bullets) {
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x, b.y + 12);
    }
    ctx.stroke();
    ctx.fillStyle = C.tally;
    this.glow(C.tally, 10);
    for (const s of g.enemyShots) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
  }

  private drawPlayer(g: Game): void {
    const { ctx } = this;
    const p = g.player;
    if (p.invuln > 0 && Math.floor(p.invuln * 10) % 2 === 1 && !this.reduced) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.max(-0.25, Math.min(0.25, p.vx / 1600)));
    const hit = this.playerFlash > 0;
    ctx.fillStyle = hit ? C.tally : C.key;
    this.glow(hit ? C.tally : C.key, hit ? 22 : 12);
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(13, 11);
    ctx.lineTo(4, 7);
    ctx.lineTo(0, 11);
    ctx.lineTo(-4, 7);
    ctx.lineTo(-13, 11);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = C.deep;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(2.6, 2);
    ctx.lineTo(-2.6, 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (this.ring > 0 && !this.reduced) {
      const k = 1 - this.ring / 0.6;
      ctx.strokeStyle = C.tally;
      ctx.globalAlpha = 1 - k;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 14 + k * 60, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  private drawParticles(): void {
    const { ctx } = this;
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.font = `600 ${this.fontPx(13)}px "Archivo Variable", sans-serif`;
    ctx.textAlign = "center";
    for (const f of this.floaters) {
      ctx.globalAlpha = Math.min(1, f.life * 2);
      ctx.fillStyle = C.dust;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
  }

  /** World-unit font size that never renders below `min` CSS px. */
  private fontPx(size: number, min = 10): number {
    return Math.max(size, min / this.view.scale);
  }

  private setStretch(stretch: "normal" | "expanded" | "ultra-expanded"): void {
    const ctx = this.ctx as CanvasRenderingContext2D & { fontStretch?: string };
    if ("fontStretch" in ctx) ctx.fontStretch = stretch;
  }

  private drawBanner(g: Game): void {
    const { ctx } = this;
    let title = "";
    let sub = "";
    let alpha = 0;
    if (g.phase === "intro") {
      title = this.labels.waveTitle.replace("{n}", String(g.wave));
      sub = this.labels.waveSub.replace("{n}", String(g.waveSize));
      alpha = Math.min(1, g.phaseT * 4, (1.8 - g.phaseT) * 3);
    } else if (g.phase === "cleared") {
      title = this.labels.cleared;
      sub = this.labels.bonus.replace("{n}", String(g.wave * 50));
      alpha = Math.min(1, g.phaseT * 4, (1.4 - g.phaseT) * 4);
    }
    if (alpha <= 0) return;
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.textAlign = "center";
    ctx.fillStyle = C.key;
    this.setStretch("ultra-expanded");
    ctx.font = `800 ${this.fontPx(56, 28)}px "Archivo Variable", sans-serif`;
    ctx.fillText(title, WORLD.w / 2, WORLD.h * 0.62);
    this.setStretch("normal");
    ctx.fillStyle = C.dust;
    ctx.font = `500 ${this.fontPx(17, 13)}px "Archivo Variable", sans-serif`;
    ctx.fillText(sub, WORLD.w / 2, WORLD.h * 0.62 + this.fontPx(34, 22));
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ AI overlay

  private drawDebugUnder(g: Game): void {
    const { ctx } = this;
    const px = 1 / this.view.scale;
    // Spatial hash cells.
    ctx.strokeStyle = "rgba(241,236,230,0.045)";
    ctx.lineWidth = px;
    ctx.beginPath();
    for (let x = 0; x <= WORLD.w; x += NEIGHBOUR_RADIUS) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD.h);
    }
    for (let y = 0; y <= WORLD.h; y += NEIGHBOUR_RADIUS) {
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD.w, y);
    }
    ctx.stroke();

    // Formation anchor.
    ctx.strokeStyle = "rgba(185,173,166,0.35)";
    ctx.setLineDash([3 * px, 4 * px]);
    ctx.beginPath();
    ctx.moveTo(g.formation.x, 20);
    ctx.lineTo(g.formation.x, 470);
    ctx.stroke();
    ctx.setLineDash([]);

    const byId = new Map<number, Enemy>();
    for (const e of g.enemies) byId.set(e.id, e);
    // Neighbour links (each pair once) and neighbour radii.
    ctx.strokeStyle = "rgba(200,205,211,0.13)";
    ctx.beginPath();
    for (const e of g.enemies) {
      for (const id of e.nb) {
        if (id < e.id) continue;
        const o = byId.get(id);
        if (!o) continue;
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(o.x, o.y);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(241,236,230,0.07)";
    for (const e of g.enemies) {
      ctx.beginPath();
      ctx.arc(e.x, e.y, NEIGHBOUR_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Formation slots.
    ctx.fillStyle = "rgba(185,173,166,0.35)";
    for (const e of g.enemies) {
      if (e.mode !== "flock" && e.mode !== "enter" && e.mode !== "return") continue;
      ctx.fillRect(
        g.formation.x + e.slotX - 1.5 * px,
        g.formation.y + e.slotY - 1.5 * px,
        3 * px,
        3 * px,
      );
    }

    // Bullet look-ahead: the stretch of path the swarm is currently reacting to.
    const tun = tuning(g.director.iq);
    ctx.strokeStyle = "rgba(255,90,60,0.4)";
    ctx.setLineDash([4 * px, 4 * px]);
    ctx.beginPath();
    for (const b of g.bullets) {
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x + b.vx * tun.lookahead, b.y + b.vy * tun.lookahead);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawDebugOver(g: Game): void {
    const { ctx } = this;
    const px = 1 / this.view.scale;
    ctx.lineWidth = 1.6 * px;
    for (const e of g.enemies) {
      for (const key of Object.keys(FORCE_COLORS) as ForceKey[]) {
        const f = e.forces[key];
        // Square-root scale so small corrections stay visible next to big pushes.
        const mag = Math.hypot(f.x, f.y);
        const l = Math.min(44, Math.sqrt(mag) * 1.7);
        if (l < 3) continue;
        const k = l / mag;
        arrow(ctx, e.x, e.y, e.x + f.x * k, e.y + f.y * k, FORCE_COLORS[key], 5 * px);
      }
      // Dive target.
      if (e.mode === "dive") {
        const tx = g.player.x + g.player.vx * 0.35;
        ctx.strokeStyle = "rgba(241,236,230,0.5)";
        ctx.beginPath();
        ctx.arc(tx, g.player.y, 9, 0, Math.PI * 2);
        ctx.moveTo(tx - 14, g.player.y);
        ctx.lineTo(tx + 14, g.player.y);
        ctx.stroke();
      }
    }
    // Intent labels.
    ctx.font = `500 ${this.fontPx(10.5, 9)}px "Archivo Variable", sans-serif`;
    ctx.textAlign = "center";
    const crowded = this.view.scale < 0.8;
    for (const e of g.enemies) {
      // On small screens only label the interesting decisions.
      if (crowded && (e.intent === "flock" || e.intent === "enter")) continue;
      ctx.fillStyle = intentColor(e.intent);
      ctx.fillText(this.labels.intents[e.intent], e.x, e.y + e.r + this.fontPx(13, 11));
    }
  }

  private drawDebugLegend(g: Game): void {
    const { ctx } = this;
    const v = this.view;
    const tun = tuning(g.director.iq);
    const small = v.w < 640;
    const fs = small ? 10.5 : 12;
    const rows: [string, string][] = (Object.keys(FORCE_COLORS) as ForceKey[]).map((k) => [
      FORCE_COLORS[k],
      this.labels.debugLegend[k],
    ]);
    const x = v.ox + 12;
    const lh = fs + 6;
    const below = v.h - (v.oy + v.scale * WORLD.h);
    const y0 =
      below > lh * (rows.length + 2)
        ? v.oy + v.scale * WORLD.h + lh * 1.5
        : v.oy + v.scale * WORLD.h - 12 - lh * (rows.length + 1);
    ctx.font = `500 ${fs}px "Archivo Variable", sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    rows.forEach(([color, label], i) => {
      const y = y0 + i * lh;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 16, y);
      ctx.stroke();
      ctx.fillStyle = C.dust;
      ctx.fillText(label, x + 22, y);
    });
    ctx.fillStyle = C.silver;
    const iq = `${this.labels.iq} ${Math.round(g.director.iq * 100)}`;
    const stats = this.labels.debugStats
      .replace("{d}", tun.dodge.toFixed(2))
      .replace("{f}", tun.fireMul.toFixed(2))
      .replace("{v}", tun.diveRate.toFixed(2));
    ctx.fillText(small ? iq : `${iq}     ${stats}`, x, y0 + rows.length * lh);
    ctx.textBaseline = "alphabetic";
  }
}

function intentColor(i: Intent): string {
  if (i === "dodge" || i === "aim" || i === "dive") return C.tally;
  if (i === "block" || i === "guard") return C.silver;
  return "rgba(185,173,166,0.85)";
}

function arrow(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  head: number,
): void {
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.moveTo(x1 - Math.cos(a - 0.5) * head, y1 - Math.sin(a - 0.5) * head);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 - Math.cos(a + 0.5) * head, y1 - Math.sin(a + 0.5) * head);
  ctx.stroke();
}

/** Unit-radius outline for each kind; mirrors the SVGs in the page legend. */
export function shapePath(ctx: CanvasRenderingContext2D, kind: Kind): void {
  ctx.beginPath();
  switch (kind) {
    case "drifter":
    case "mini":
      ctx.moveTo(-1, -0.6);
      ctx.lineTo(0, 0.6);
      ctx.lineTo(1, -0.6);
      ctx.lineTo(0, -0.05);
      ctx.closePath();
      break;
    case "diver":
      ctx.moveTo(0, -1);
      ctx.lineTo(0.62, 0);
      ctx.lineTo(0, 1);
      ctx.lineTo(-0.62, 0);
      ctx.closePath();
      ctx.moveTo(0, -0.45);
      ctx.lineTo(0, 0.45);
      break;
    case "shield":
      ctx.arc(0, -0.3, 1, 0.3, Math.PI - 0.3);
      ctx.moveTo(Math.cos(0.45) * 0.6, -0.3 + Math.sin(0.45) * 0.6);
      ctx.arc(0, -0.3, 0.6, 0.45, Math.PI - 0.45);
      break;
    case "sniper":
      ctx.arc(0, 0, 0.72, 0, Math.PI * 2);
      ctx.moveTo(0.14, 0);
      ctx.arc(0, 0, 0.14, 0, Math.PI * 2);
      ctx.moveTo(0, -1.1);
      ctx.lineTo(0, -0.82);
      ctx.moveTo(0, 1.1);
      ctx.lineTo(0, 0.82);
      ctx.moveTo(-1.1, 0);
      ctx.lineTo(-0.82, 0);
      ctx.moveTo(1.1, 0);
      ctx.lineTo(0.82, 0);
      break;
    case "splitter":
      ctx.arc(-0.36, 0, 0.6, 0, Math.PI * 2);
      ctx.moveTo(0.96, 0);
      ctx.arc(0.36, 0, 0.6, 0, Math.PI * 2);
      break;
  }
}
