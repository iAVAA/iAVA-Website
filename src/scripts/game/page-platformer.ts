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
} from "@/lib/games/platformer";

/**
 * A tiny platformer played on top of the real home page. Letters of the name, headings,
 * buttons, cards and project rows are the platforms; the page reacts when you land on it
 * or bump it from below. Collect every commit to win.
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
  hintTouch?: string;
}

const PLATFORM_SELECTORS = [
  ".hero-name .ch",
  "#main .btn",
  "#main h2",
  "#main [data-platform]",
  ".project-row",
  "footer .footer-mail",
  "footer li a",
];

const SPRITE = {
  stand: [
    "..HHHHHHH..",
    ".HHHHHHHHH.",
    ".HHHHHHHHH.",
    ".HSSSSSSSH.",
    "..SSSESSE..",
    "..SSSSSSS..",
    "...SSSSS...",
    "..KWWTWWK..",
    ".KKKWTWKKK.",
    ".KKKKTKKKK.",
    ".KKKKTKKKK.",
    ".SKKKKKKKS.",
    "..KKKKKKK..",
    "..KKK.KKK..",
    "..KKK.KKK..",
    "..KK...KK..",
    ".KKK...KKK.",
  ],
  walk: ["...KKKKK...", "...KK.KK...", "..KK...KK..", ".KKK....KK.", ".........KK"],
  jump: ["..KKKKKKK..", ".KKK...KKK.", ".KK.....KK.", "...........", "..........."],
};
const COLORS: Record<string, string> = {
  H: "#1f1714",
  S: "#c69276",
  E: "#1f1714",
  W: "#f1ece6",
  T: "#c8cdd3",
  K: "#141010",
};
const PX = 3;
const BEST_KEY = "iava:best:platformer-ms";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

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

export function start(labels: Labels) {
  if (running) return;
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
  hud.innerHTML = `<span class="pp-count" role="status"></span><span class="pp-time"></span><span class="pp-hint"></span><button type="button" class="pp-quit">Esc</button>`;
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

  document.body.append(canvas, hud, win);
  if (coarse) document.body.append(pad);
  doc.classList.add("pp-playing");

  // ---------- world from the page ----------
  let elements: HTMLElement[] = [];
  let world: World = { width: 0, floor: 0, platforms: [] };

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
    elements.forEach((el, id) => {
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 4) return;
      if (getComputedStyle(el).visibility === "hidden") return;
      // Glyph boxes have room above the letters; trim so feet touch the type.
      const inset = el.classList.contains("ch") ? r.height * 0.16 : 0;
      platforms.push({ id, x: r.left, y: r.top + sy + inset, w: r.width });
    });
    world = { width: doc.clientWidth, floor: doc.scrollHeight - 2, platforms };
  }
  scan();

  // ---------- coins ("commits") hovering over marked elements ----------
  const coinHosts = [...document.querySelectorAll<HTMLElement>("[data-coin]")];
  let coins: Coin[] = [];
  function placeCoins(keepTaken: boolean) {
    const sy = window.scrollY;
    coins = coinHosts.map((el, id) => {
      const r = el.getBoundingClientRect();
      const fx = Number(el.dataset.coin) || 0.5;
      return {
        id,
        x: r.left + r.width * fx,
        y: r.top + sy - 42,
        taken: keepTaken ? (coins[id]?.taken ?? false) : false,
      };
    });
  }
  placeCoins(false);

  // ---------- player ----------
  function spawn(): Player {
    const first = document.querySelector<HTMLElement>(".hero-name .ch");
    const r = first?.getBoundingClientRect();
    return createPlayer((r?.left ?? 80) + 4, (r?.top ?? 200) + window.scrollY - 120);
  }
  let player = spawn();
  let particles: Particle[] = [];
  let startTime = performance.now();
  let finished = false;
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
      const s = speed * (0.4 + Math.random() * 0.6);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - speed * 0.3,
        life: 1,
        color,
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
    placeCoins(true);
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
          react(e.id, "land", Math.min(1.5, e.speed / 900));
          if (e.speed > 700) burst(player.x + player.w / 2, player.y + player.h, "#b9ada6", 8, 160);
        } else if (e.type === "bump") {
          react(e.id, "bump");
        } else if (e.air) {
          burst(player.x + player.w / 2, player.y + player.h, "#c8cdd3", 10, 140);
        }
      }
      for (const id of collect(player, coins)) {
        const c = coins[id];
        if (!c) continue;
        c.taken = true;
        burst(c.x, c.y, "#ff5a3c", 18, 260);
        const host = coinHosts[id];
        if (host && !reduced) {
          host.animate([{ translate: "0 0" }, { translate: "0 -6px" }, { translate: "0 0" }], {
            duration: 400,
            easing: "cubic-bezier(.16,1,.3,1)",
          });
        }
      }
      const got = coins.filter((c) => c.taken).length;
      countEl.textContent = `${got} / ${coins.length} ${labels.commits}`;
      timeEl.textContent = formatTime(now - startTime);
      if (coins.length > 0 && got === coins.length) finish(now - startTime);
      walkClock += Math.abs(player.vx) * dt;
      // Let other page effects (the particle portrait) feel the player.
      document.dispatchEvent(
        new CustomEvent("pp:player", {
          detail: { x: player.x + player.w / 2, y: player.y + player.h / 2 - window.scrollY },
        }),
      );

      // Camera: keep the player around the middle of the screen.
      const target = player.y + player.h / 2 - innerHeight * 0.5;
      const y = reduced ? target : window.scrollY + (target - window.scrollY) * Math.min(1, dt * 6);
      window.scrollTo({ top: y, behavior: "instant" });
    }

    for (const p of particles) {
      p.vy += 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt * 1.6;
    }
    particles = particles.filter((p) => p.life > 0);
    draw(now);
    anim = requestAnimationFrame(frame);
  }

  function draw(now: number) {
    if (!ctx) return;
    const sy = window.scrollY;
    ctx.clearRect(0, 0, innerWidth, innerHeight);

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

    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 2, p.y - sy - 2, 4, 4);
    }
    ctx.globalAlpha = 1;

    const air = player.ground === null;
    const moving = Math.abs(player.vx) > 30;
    const legs = air ? SPRITE.jump : moving && Math.floor(walkClock / 18) % 2 ? SPRITE.walk : null;
    const rows = legs ? [...SPRITE.stand.slice(0, 12), ...legs] : SPRITE.stand;
    const ox = Math.round(player.x);
    const oy = Math.round(player.y - sy);
    if (!air) {
      ctx.fillStyle = "rgba(0,0,0,.28)";
      ctx.fillRect(ox + 3, oy + player.h - 1, player.w - 6, 2);
    }
    rows.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) {
        const ch = row[player.facing === 1 ? rx : row.length - 1 - rx] ?? ".";
        const col = COLORS[ch];
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(ox + rx * PX, oy + ry * PX, PX, PX);
      }
    });
  }

  function finish(ms: number) {
    finished = true;
    const best = saveBestMs(ms);
    win.hidden = false;
    win.innerHTML = `<div class="pp-card" role="dialog" aria-modal="false" aria-labelledby="pp-title"><p class="pp-title" id="pp-title">${labels.winTitle}</p><p>${labels.winBody.replace("{time}", formatTime(ms))}</p><p class="pp-best">${labels.best} ${formatTime(best)}</p><div class="pp-actions"><button type="button" class="btn btn-key" data-a="again">${labels.again}</button><button type="button" class="btn btn-ghost" data-a="quit">${labels.quit}</button></div></div>`;
    const again = win.querySelector('[data-a="again"]') as HTMLButtonElement;
    again.onclick = restart;
    (win.querySelector('[data-a="quit"]') as HTMLButtonElement).onclick = () => cleanup();
    again.focus({ preventScroll: true });
  }

  function restart() {
    win.hidden = true;
    finished = false;
    placeCoins(false);
    player = spawn();
    startTime = performance.now();
  }

  const cleanup = () => {
    cancelAnimationFrame(anim);
    window.clearInterval(rescan);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKey);
    window.removeEventListener("resize", resize);
    document.removeEventListener("astro:before-swap", cleanup);
    canvas.remove();
    hud.remove();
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
