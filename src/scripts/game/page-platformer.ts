import { navigate } from "astro:transitions/client";
import {
  type Carry,
  commitsFor,
  DOOR,
  type DoorPick,
  doorRect,
  exitNear,
  fellOff,
  levelIndex,
  pickCommits,
  type Rect,
  START_LIVES,
  touches,
} from "@/lib/game/levels";
import {
  type Coin,
  collect,
  createPlayer,
  formatTime,
  type Input,
  type Platform,
  type Player,
  step,
  type World,
} from "@/lib/game/platformer";
import { COLORS, PX, SPRITE } from "./sprite";

/**
 * A tiny platformer played on top of the real site. Letters of the name, headings, buttons,
 * cards and list rows are the platforms; the page reacts when you land on it or bump it from
 * below. Every page is a level: collect its commits and an exit door opens close by; walk in to
 * move on to the next page. Falling off the bottom of the page costs a life.
 */

export interface Labels {
  commits: string;
  hint: string;
  winTitle: string;
  winBody: string;
  best: string;
  again: string;
  quit: string;
  left: string;
  right: string;
  jump: string;
  down: string;
  level: string;
  lives: string;
  door: string;
  dead: string;
  overTitle: string;
  overBody: string;
  retry: string;
  hintTouch?: string;
}

const PLATFORM_SELECTORS = [
  ".hero-name .ch",
  "#main h1:not(.hero-name)",
  "#main h2",
  "#main h3",
  "#main .btn",
  "#main [data-platform]",
  ".project-row",
  "#main li",
  "footer .footer-mail",
  "footer li a",
];

const BEST_KEY = "iava:best:run-ms";
const CARRY_KEY = "iava:pp:carry";

interface Commit extends Coin {
  host: HTMLElement;
  fx: number;
  lift: number;
}

function saveCarry(c: Omit<Carry, "at">) {
  try {
    sessionStorage.setItem(CARRY_KEY, JSON.stringify({ ...c, at: Date.now() }));
  } catch {
    // Storage blocked: the next page simply won't resume the run.
  }
}

const fill = (text: string, vars: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => String(vars[k] ?? m));

/**
 * dot: a square that falls; spark: a four-point star that drifts and shrinks;
 * ring: a shockwave circle; text: a "+1" that floats up.
 */
interface Particle {
  kind: "dot" | "spark" | "ring" | "text";
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  /** Life lost per second. */
  decay: number;
  size: number;
  color: string;
}

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

function readBestMs(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBestMs(ms: number): number {
  const prev = readBestMs();
  const best = prev === 0 ? ms : Math.min(prev, ms);
  try {
    localStorage.setItem(BEST_KEY, String(Math.round(best)));
  } catch {
    // Private mode: keep it in memory only.
  }
  return best;
}

let running: (() => void) | null = null;

export function isRunning() {
  return running !== null;
}

export function stop() {
  running?.();
}

export function start(labels: Labels, levels: string[], carry: Carry | null = null) {
  if (running) return;
  const total = Math.max(1, levels.length);
  const level = carry?.level ?? Math.max(0, levelIndex(location.pathname, levels));
  let lives = carry?.lives ?? START_LIVES;
  const doc = document.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = matchMedia("(pointer: coarse)").matches;

  // ---------- DOM: canvas, HUD, touch pad, win card ----------
  const canvas = document.createElement("canvas");
  canvas.className = "pp-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const hud = document.createElement("div");
  hud.className = "pp-hud";
  if (carry) hud.classList.add("pp-resumed");
  hud.innerHTML = `<span class="pp-level"></span><span class="pp-lives"></span><span class="pp-count" role="status"></span><span class="pp-time"></span><span class="pp-hint"></span><button type="button" class="pp-quit">Esc</button>`;
  const levelEl = hud.querySelector(".pp-level") as HTMLElement;
  levelEl.innerHTML = `<span class="pp-long"></span><span class="pp-short" aria-hidden="true"></span>`;
  (levelEl.firstElementChild as HTMLElement).textContent = fill(labels.level, {
    n: level + 1,
    total,
  });
  (levelEl.lastElementChild as HTMLElement).textContent = `${level + 1}/${total}`;
  const livesEl = hud.querySelector(".pp-lives") as HTMLElement;
  const countEl = hud.querySelector(".pp-count") as HTMLElement;
  const timeEl = hud.querySelector(".pp-time") as HTMLElement;
  (hud.querySelector(".pp-hint") as HTMLElement).textContent = labels.hint;
  (hud.querySelector(".pp-quit") as HTMLElement).setAttribute("aria-label", labels.quit);

  const pad = document.createElement("div");
  pad.className = "pp-pad";
  pad.innerHTML = `<button type="button" data-k="left">◀</button><button type="button" data-k="right">▶</button><button type="button" data-k="down" class="pp-down">▼</button><button type="button" data-k="jump" class="pp-jump">▲</button>`;
  for (const b of pad.querySelectorAll<HTMLButtonElement>("button")) {
    const k = b.dataset.k as "left" | "right" | "down" | "jump";
    b.setAttribute("aria-label", labels[k]);
  }

  const win = document.createElement("div");
  win.className = "pp-win";
  win.hidden = true;

  const toast = document.createElement("p");
  toast.className = "pp-toast";
  toast.setAttribute("aria-live", "polite");
  let toastTimer = 0;
  function say(text: string) {
    toast.textContent = text;
    toast.classList.remove("is-on");
    void toast.offsetWidth;
    toast.classList.add("is-on");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-on"), 3200);
  }

  function renderLives() {
    livesEl.setAttribute("aria-label", `${labels.lives}: ${lives}`);
    livesEl.innerHTML = Array.from(
      { length: START_LIVES },
      (_, i) => `<i aria-hidden="true"${i < lives ? "" : ' class="lost"'}></i>`,
    ).join("");
  }
  renderLives();

  document.body.append(canvas, hud, toast, win);
  if (coarse) document.body.append(pad);
  doc.classList.add("pp-playing");

  // ---------- world from the page ----------
  let elements: HTMLElement[] = [];
  // No floor: the bottom of the page is a drop.
  let world: World = { width: 0, floor: Number.POSITIVE_INFINITY, platforms: [] };
  // The exit only exists once every commit is in; it stands on a platform near the player.
  let door: Rect | null = null;
  let doorPick: (DoorPick & { host: HTMLElement }) | null = null;
  let doorAt = 0;

  function scan() {
    const seen = new Set<HTMLElement>();
    elements = [];
    for (const sel of PLATFORM_SELECTORS) {
      for (const el of document.querySelectorAll<HTMLElement>(sel)) {
        if (seen.has(el)) continue;
        seen.add(el);
        elements.push(el);
      }
    }
    const sy = window.scrollY;
    const platforms: Platform[] = [];
    const range = document.createRange();
    const before = new Map(world.platforms.map((p) => [p.id, p]));
    elements.forEach((el, id) => {
      // Mid-bounce (landed on, bumped, a commit taken): keep where it rests, not where it is now.
      const resting = before.get(id);
      if (resting && el.getAnimations().some((a) => a.playState === "running")) {
        platforms.push(resting);
        return;
      }
      // Headings are full-width blocks: stand on the words, not on the empty space beside them.
      if (/^H[1-3]$/.test(el.tagName)) range.selectNodeContents(el);
      const r = /^H[1-3]$/.test(el.tagName)
        ? range.getBoundingClientRect()
        : el.getBoundingClientRect();
      if (r.width < 8 || r.height < 4) return;
      if (getComputedStyle(el).visibility === "hidden") return;
      // Glyph boxes have room above the letters; trim so feet touch the type.
      const inset = el.classList.contains("ch") ? r.height * 0.16 : 0;
      platforms.push({ id, x: r.left, y: r.top + sy + inset, w: r.width });
    });
    world = { width: doc.clientWidth, floor: Number.POSITIVE_INFINITY, platforms };
    if (doorPick) {
      const host = doorPick.host;
      const plat = platforms.find((p) => elements[p.id] === host);
      if (plat) door = doorRect(doorPick, plat);
    }
    positionCoins();
  }

  // ---------- commits: more on every level, spread over the whole page ----------
  let coins: Commit[] = [];
  function positionCoins() {
    const sy = window.scrollY;
    for (const c of coins) {
      const r = c.host.getBoundingClientRect();
      const plat = world.platforms.find((p) => elements[p.id] === c.host);
      if (plat) {
        c.x = plat.x + plat.w * c.fx;
        c.y = plat.y - c.lift;
        continue;
      }
      const inset = c.host.classList.contains("ch") ? r.height * 0.16 : 0;
      c.x = r.left + r.width * c.fx;
      c.y = r.top + sy + inset - c.lift;
    }
  }
  function placeCoins() {
    coins = [];
    for (const pick of pickCommits(world.platforms, commitsFor(level), 101 + level * 7919)) {
      const host = elements[pick.id];
      if (!host) continue;
      coins.push({
        id: coins.length,
        x: 0,
        y: 0,
        taken: false,
        host,
        fx: pick.fx,
        lift: pick.lift,
      });
    }
    positionCoins();
  }
  scan();
  placeCoins();

  // ---------- player ----------
  function spawn(): Player {
    const first =
      document.querySelector<HTMLElement>(".hero-name .ch") ??
      document.querySelector<HTMLElement>("#main h1");
    const r = first?.getBoundingClientRect();
    return createPlayer((r?.left ?? 80) + 4, (r?.top ?? 200) + window.scrollY - 120);
  }
  let player = spawn();
  let particles: Particle[] = [];
  let startTime = performance.now() - (carry?.elapsed ?? 0);
  let finished = false;
  let doorOpen = false;
  /** When the player walked into the door, for the exit animation. */
  let enteredAt = 0;
  /** Blink and ignore falls for a moment after a respawn. */
  let safeUntil = 0;
  /** Squash (+) on landing, stretch (-) on jumping; eases back to 0. */
  let squash = 0;
  let walkClock = 0;
  let anim = 0;

  // ---------- input ----------
  const keys = { left: false, right: false, down: false, jump: false };
  let jumpQueued = false;
  const map: Record<string, keyof typeof keys> = {
    ArrowLeft: "left",
    KeyA: "left",
    ArrowRight: "right",
    KeyD: "right",
    ArrowDown: "down",
    KeyS: "down",
    ArrowUp: "jump",
    KeyW: "jump",
    Space: "jump",
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Escape") {
      e.preventDefault();
      cleanup();
      return;
    }
    const k = map[e.code];
    if (!k || finished) return;
    e.preventDefault();
    const down = e.type === "keydown";
    if (k === "jump" && down && !keys.jump) jumpQueued = true;
    keys[k] = down;
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);
  // The camera owns the scroll position while playing: wheel and drag scrolling would fight it.
  const block = (e: Event) => {
    if (!(e.target instanceof Element && e.target.closest(".pp-win, .pp-hud, .pp-pad"))) {
      e.preventDefault();
    }
  };
  window.addEventListener("wheel", block, { passive: false });
  window.addEventListener("touchmove", block, { passive: false });

  for (const b of pad.querySelectorAll<HTMLButtonElement>("button")) {
    const k = b.dataset.k as "left" | "right" | "down" | "jump";
    const press = (v: boolean) => (e: PointerEvent) => {
      e.preventDefault();
      if (k === "jump" && v && !keys.jump) jumpQueued = true;
      keys[k] = v;
      b.toggleAttribute("data-on", v);
    };
    b.addEventListener("pointerdown", press(true));
    b.addEventListener("pointerup", press(false));
    b.addEventListener("pointercancel", press(false));
    b.addEventListener("pointerleave", press(false));
  }
  (hud.querySelector(".pp-quit") as HTMLButtonElement).onclick = () => cleanup();

  // ---------- page reactions ----------
  function react(id: number, kind: "land" | "bump", strength = 1) {
    const el = elements[id];
    if (!el || reduced) return;
    const d = kind === "bump" ? -10 : 4 * strength;
    el.animate([{ translate: "0 0" }, { translate: `0 ${d}px` }, { translate: "0 0" }], {
      duration: kind === "bump" ? 320 : 260,
      easing: "cubic-bezier(.16,1,.3,1)",
    });
    if (kind === "bump") el.animate([{ color: "#c8cdd3" }, { color: "" }], { duration: 500 });
  }

  function burst(x: number, y: number, color: string, n: number, speed: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      particles.push({
        kind: "dot",
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - speed * 0.3,
        life: 1,
        decay: 1.6,
        size: 4,
        color,
      });
    }
  }

  /** Picking up a commit: a shockwave, a ring of stars, a few red embers and a "+1". */
  function pickup(x: number, y: number) {
    if (reduced) {
      particles.push({
        kind: "text",
        x,
        y: y - 8,
        vx: 0,
        vy: -40,
        life: 1,
        decay: 1.4,
        size: 15,
        color: "#f1ece6",
      });
      return;
    }
    particles.push({
      kind: "ring",
      x,
      y,
      vx: 0,
      vy: 0,
      life: 1,
      decay: 2.6,
      size: 40,
      color: "#e6e9ec",
    });
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.3;
      const v = 150 + Math.random() * 90;
      particles.push({
        kind: "spark",
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: 1,
        decay: 1.7 + Math.random() * 0.6,
        size: 3 + Math.random() * 3,
        color: i % 3 === 0 ? "#c8cdd3" : "#f6f3ef",
      });
    }
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const v = 120 + Math.random() * 120;
      particles.push({
        kind: "dot",
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: 1,
        decay: 1.3,
        size: 3,
        color: "#ff5a3c",
      });
    }
    particles.push({
      kind: "text",
      x,
      y: y - 10,
      vx: 0,
      vy: -55,
      life: 1,
      decay: 1.1,
      size: 15,
      color: "#f1ece6",
    });
    countEl.animate([{ scale: "1" }, { scale: "1.18" }, { scale: "1" }], {
      duration: 320,
      easing: "cubic-bezier(.16,1,.3,1)",
    });
  }

  /** The door appears near the player the moment the last commit is collected. */
  function openDoor(now: number) {
    doorOpen = true;
    say(labels.door);
    const pick = exitNear(world.platforms, player, {
      top: window.scrollY,
      bottom: window.scrollY + innerHeight,
    });
    const plat = pick && world.platforms.find((p) => p.id === pick.id);
    const host = pick && elements[pick.id];
    if (!pick || !plat || !host) {
      // Nowhere to stand a door: the level is simply done.
      exit(now - startTime);
      return;
    }
    doorPick = { ...pick, host };
    door = doorRect(pick, plat);
    doorAt = now;
    if (!reduced) {
      particles.push({
        kind: "ring",
        x: door.x + door.w / 2,
        y: door.y + door.h,
        vx: 0,
        vy: 0,
        life: 1,
        decay: 1.8,
        size: 70,
        color: "#ff5a3c",
      });
    }
  }

  // ---------- loop ----------
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    scan();
  }
  resize();
  window.addEventListener("resize", resize);
  const rescan = window.setInterval(scan, 500);

  let last = performance.now();
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (!finished) {
      const input: Input = {
        left: keys.left,
        right: keys.right,
        down: keys.down,
        jumpPressed: jumpQueued,
        jumpHeld: keys.jump,
      };
      jumpQueued = false;
      const r = step(player, input, dt, world);
      player = r.player;
      for (const e of r.events) {
        if (e.type === "land") {
          squash = Math.min(0.28, e.speed / 4200);
          react(e.id, "land", Math.min(1.5, e.speed / 900));
          if (e.speed > 700) burst(player.x + player.w / 2, player.y + player.h, "#b9ada6", 8, 160);
        } else if (e.type === "bump") {
          react(e.id, "bump");
        } else {
          squash = -0.16;
          if (e.air) burst(player.x + player.w / 2, player.y + player.h, "#c8cdd3", 10, 140);
        }
      }
      for (const id of collect(player, coins)) {
        const c = coins[id];
        if (!c) continue;
        c.taken = true;
        pickup(c.x, c.y);
        if (!reduced) {
          c.host.animate([{ translate: "0 0" }, { translate: "0 -6px" }, { translate: "0 0" }], {
            duration: 400,
            easing: "cubic-bezier(.16,1,.3,1)",
          });
        }
      }
      const got = coins.filter((c) => c.taken).length;
      countEl.textContent = `${got} / ${coins.length} ${labels.commits}`;
      timeEl.textContent = formatTime(now - startTime);
      if (!doorOpen && got === coins.length) openDoor(now);
      if (doorOpen && door && now - doorAt > 350 && touches(player, door)) enter(now);
      else if (fellOff(player, doc.scrollHeight)) die(now);
      walkClock += Math.abs(player.vx) * dt;
      squash += (0 - squash) * Math.min(1, dt * 14);

      // Camera: keep the player around the middle of the screen.
      const target = player.y + player.h / 2 - innerHeight * 0.5;
      const y = reduced ? target : window.scrollY + (target - window.scrollY) * Math.min(1, dt * 6);
      window.scrollTo({ top: y, behavior: "instant" });
    }

    if (enteredAt && door) {
      // Walk into the doorway, then move on once the animation is over.
      const t = (now - enteredAt) / 450;
      player = {
        ...player,
        x: player.x + (door.x + door.w / 2 - player.w / 2 - player.x) * Math.min(1, dt * 12),
      };
      if (t >= 1) {
        enteredAt = 0;
        exit(now - startTime);
      }
    }

    for (const p of particles) {
      if (p.kind === "dot") p.vy += 900 * dt;
      if (p.kind === "spark") {
        p.vx *= 1 - Math.min(1, dt * 4);
        p.vy *= 1 - Math.min(1, dt * 4);
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt * p.decay;
    }
    particles = particles.filter((p) => p.life > 0);
    draw(now);
    anim = requestAnimationFrame(frame);
  }

  function draw(now: number) {
    if (!ctx) return;
    const sy = window.scrollY;
    ctx.clearRect(0, 0, innerWidth, innerHeight);

    if (door) drawDoor(door.x, door.y - sy, now);

    for (const c of coins) {
      if (c.taken) continue;
      const y = c.y - sy + Math.sin(now / 300 + c.id) * 4;
      if (y < -40 || y > innerHeight + 40) continue;
      const sx = Math.abs(Math.cos(now / 400 + c.id));
      ctx.save();
      ctx.translate(c.x, y);
      ctx.shadowColor = "rgba(200,205,211,.85)";
      ctx.shadowBlur = 16;
      ctx.fillStyle = "#e6e9ec";
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(8 * sx + 1, 0);
      ctx.lineTo(0, 11);
      ctx.lineTo(-8 * sx - 1, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    for (const p of particles) drawParticle(p, sy);
    ctx.globalAlpha = 1;

    if (now < safeUntil && Math.floor(now / 90) % 2) return;
    const air = player.ground === null;
    const moving = Math.abs(player.vx) > 30;
    const legs = air ? SPRITE.jump : moving && Math.floor(walkClock / 18) % 2 ? SPRITE.walk : null;
    const rows = legs ? [...SPRITE.stand.slice(0, 12), ...legs] : SPRITE.stand;
    const ox = Math.round(player.x);
    const oy = Math.round(player.y - sy);
    const enter = enteredAt ? ease((now - enteredAt) / 450) : 0;
    if (!air && !enter) {
      ctx.fillStyle = "rgba(0,0,0,.28)";
      ctx.fillRect(ox + 3, oy + player.h - 1, player.w - 6, 2);
    }
    ctx.save();
    // Scale around the feet: squash on landing, stretch on take-off, shrink into the door.
    ctx.translate(ox + player.w / 2, oy + player.h);
    const s = reduced ? 0 : squash;
    const shrink = 1 - enter * 0.55;
    ctx.scale((1 + s * 0.7) * shrink, (1 - s) * shrink);
    ctx.globalAlpha = 1 - enter;
    ctx.translate(-player.w / 2, -player.h);
    rows.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) {
        const ch = row[player.facing === 1 ? rx : row.length - 1 - rx] ?? ".";
        const col = COLORS[ch];
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(rx * PX, ry * PX, PX, PX);
      }
    });
    ctx.restore();
  }

  function drawParticle(p: Particle, sy: number) {
    if (!ctx) return;
    const a = Math.max(0, p.life);
    const y = p.y - sy;
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    if (p.kind === "dot") {
      ctx.fillRect(p.x - p.size / 2, y - p.size / 2, p.size, p.size);
    } else if (p.kind === "spark") {
      // Four-point star made of two thin diamonds, shrinking as it fades.
      const r = p.size * (0.4 + a * 0.6);
      ctx.beginPath();
      ctx.moveTo(p.x, y - r * 2);
      ctx.lineTo(p.x + r * 0.45, y);
      ctx.lineTo(p.x, y + r * 2);
      ctx.lineTo(p.x - r * 0.45, y);
      ctx.closePath();
      ctx.moveTo(p.x - r * 2, y);
      ctx.lineTo(p.x, y - r * 0.45);
      ctx.lineTo(p.x + r * 2, y);
      ctx.lineTo(p.x, y + r * 0.45);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === "ring") {
      const t = 1 - a;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3 * a + 0.5;
      ctx.beginPath();
      ctx.arc(p.x, y, 6 + ease(t) * p.size, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.font = `800 ${p.size}px "Archivo Variable", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText("+1", p.x, y);
    }
  }

  /**
   * The exit, drawn on the same 3 px grid as the player: a silver arched frame, the door swung
   * open inside it, warm light pouring out across the floor and motes drifting up. It rises out
   * of the platform when it appears, and a small red marker bobs above it.
   */
  function drawDoor(dx: number, dy: number, now: number) {
    if (!ctx || dy < -120 || dy > innerHeight + 20) return;
    // Whole pixels, or the 3 px cells show seams between them.
    const x = Math.round(dx);
    const y = Math.round(dy);
    const { w, h } = DOOR;
    const grow = reduced ? 1 : ease((now - doorAt) / 450);
    const cols = w / PX;
    const rows = h / PX;
    const floor = y + h;
    const px = (cx: number, cy: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(
        x + cx * PX,
        Math.round(floor - (rows - cy) * PX * grow),
        PX,
        Math.ceil(PX * grow),
      );
    };
    const pulse = reduced ? 0.5 : (Math.sin(now / 260) + 1) / 2;

    ctx.save();
    // Light spilling onto the floor in front of the doorway.
    const r = w * 1.8;
    ctx.save();
    ctx.translate(x + w / 2, floor);
    ctx.scale(1, 0.55);
    const spill = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
    spill.addColorStop(0, `rgba(255,236,214,${0.34 * grow + pulse * 0.08})`);
    spill.addColorStop(1, "rgba(255,236,214,0)");
    ctx.fillStyle = spill;
    ctx.fillRect(-r, -r, r * 2, r * 1.15);
    ctx.restore();

    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        // Rounded top: skip the outer corners of the first two rows.
        if ((cy === 0 && (cx < 2 || cx > cols - 3)) || (cy === 1 && (cx === 0 || cx === cols - 1)))
          continue;
        const edge =
          cx === 0 || cx === cols - 1 || cy === 0 || (cy === 1 && (cx === 1 || cx === cols - 2));
        if (edge) {
          px(cx, cy, cy < 2 ? "#e6e9ec" : "#c8cdd3");
          continue;
        }
        // Inside: warm light, brighter towards the floor, with a slow shimmer.
        const t = cy / rows;
        const g = Math.round(214 + 30 * t);
        const b = Math.round(190 + 40 * t + pulse * 10);
        px(cx, cy, `rgb(255,${g},${b})`);
      }
    }
    // The door leaf, swung open against the left of the frame, with a silver knob.
    for (let cy = 2; cy < rows; cy++) {
      px(1, cy, "#4a403c");
      px(2, cy, cy % 6 === 0 ? "#3d3431" : "#5a4e49");
    }
    px(2, Math.round(rows * 0.55), "#c8cdd3");
    // Threshold.
    for (let cx = 0; cx < cols; cx++) px(cx, rows - 1, "#8d8f93");
    ctx.restore();

    if (grow < 1 || reduced) return;
    // Motes drifting up out of the doorway.
    for (let i = 0; i < 5; i++) {
      const t = (((now / 1400 + i / 5) % 1) + 1) % 1;
      const mx = x + w * (0.35 + (0.45 * ((i * 37) % 10)) / 10) + Math.sin(now / 400 + i) * 3;
      const my = floor - 8 - t * (h + 18);
      ctx.globalAlpha = Math.sin(t * Math.PI) * 0.8;
      ctx.fillStyle = "#fff4e8";
      ctx.fillRect(Math.round(mx), Math.round(my), 2, 2);
    }
    // Bobbing marker above the door.
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#ff5a3c";
    const by = y - 16 + Math.sin(now / 220) * 3;
    const bx = x + w / 2 - PX * 2;
    ctx.fillRect(bx, by, PX * 4, PX);
    ctx.fillRect(bx + PX, by + PX, PX * 2, PX);
  }

  function die(now: number) {
    lives -= 1;
    renderLives();
    burst(player.x + player.w / 2, doc.scrollHeight - 10, "#ff5a3c", 22, 320);
    if (!reduced) {
      livesEl.animate([{ translate: "0 0" }, { translate: "0 -4px" }, { translate: "0 0" }], {
        duration: 300,
      });
    }
    if (lives <= 0) {
      gameOver();
      return;
    }
    say(labels.dead);
    player = spawn();
    safeUntil = now + 1100;
  }

  function enter(now: number) {
    if (enteredAt) return;
    finished = true;
    enteredAt = now;
    keys.left = keys.right = keys.down = keys.jump = false;
    if (door && !reduced) {
      particles.push({
        kind: "ring",
        x: door.x + door.w / 2,
        y: door.y + door.h / 2,
        vx: 0,
        vy: 0,
        life: 1,
        decay: 2.2,
        size: 46,
        color: "#f1ece6",
      });
    }
  }

  /** Walk through the door: carry the run over to the next page, or win on the last one. */
  function exit(ms: number) {
    finished = true;
    keys.left = keys.right = keys.down = keys.jump = false;
    const next = levels[level + 1];
    if (!next) {
      showCard(
        labels.winTitle,
        fill(labels.winBody, { time: formatTime(ms), total }),
        `${labels.best} ${formatTime(saveBestMs(ms))}`,
        labels.again,
      );
      return;
    }
    saveCarry({ level: level + 1, lives, elapsed: ms });
    navigate(next);
  }

  function gameOver() {
    finished = true;
    showCard(labels.overTitle, fill(labels.overBody, { n: level + 1 }), "", labels.retry);
  }

  function showCard(title: string, body: string, note: string, action: string) {
    win.hidden = false;
    win.innerHTML = `<div class="pp-card" role="dialog" aria-modal="false" aria-labelledby="pp-title"><p class="pp-title" id="pp-title"></p><p class="pp-body"></p>${note ? '<p class="pp-best"></p>' : ""}<div class="pp-actions"><button type="button" class="btn btn-key" data-a="again"></button><button type="button" class="btn btn-ghost" data-a="quit"></button></div></div>`;
    const set = (sel: string, text: string) => {
      const el = win.querySelector(sel);
      if (el) el.textContent = text;
    };
    set(".pp-title", title);
    set(".pp-body", body);
    set(".pp-best", note);
    set('[data-a="again"]', action);
    set('[data-a="quit"]', labels.quit);
    const again = win.querySelector('[data-a="again"]') as HTMLButtonElement;
    again.onclick = restart;
    (win.querySelector('[data-a="quit"]') as HTMLButtonElement).onclick = () => cleanup();
    again.focus({ preventScroll: true });
  }

  /** A new run always starts from the first level, with full lives. */
  function restart() {
    const first = levels[0];
    if (level !== 0 && first) {
      saveCarry({ level: 0, lives: START_LIVES, elapsed: 0 });
      navigate(first);
      return;
    }
    win.hidden = true;
    finished = false;
    doorOpen = false;
    door = null;
    doorPick = null;
    enteredAt = 0;
    lives = START_LIVES;
    renderLives();
    placeCoins();
    player = spawn();
    startTime = performance.now();
  }

  const cleanup = () => {
    cancelAnimationFrame(anim);
    window.clearInterval(rescan);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKey);
    window.removeEventListener("wheel", block);
    window.removeEventListener("touchmove", block);
    window.removeEventListener("resize", resize);
    document.removeEventListener("astro:before-swap", cleanup);
    window.clearTimeout(toastTimer);
    canvas.remove();
    hud.remove();
    toast.remove();
    pad.remove();
    win.remove();
    doc.classList.remove("pp-playing");
    running = null;
    document.dispatchEvent(new CustomEvent("pp:stop"));
  };
  document.addEventListener("astro:before-swap", cleanup);
  running = cleanup;
  anim = requestAnimationFrame(frame);
}
