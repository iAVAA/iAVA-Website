import type { SwarmStrings } from "@/i18n/playground/swarm-invaders";
import { readBest, saveBest } from "@/lib/game/storage";
import {
  accuracy,
  createGame,
  type Game,
  type GameEvent,
  type Input,
  MAX_LIVES,
  STEP,
  step,
} from "@/lib/playground/swarm-invaders/game";
import { Renderer } from "./render";

/**
 * Swarm Invaders: wires the pure simulation to the stage. Owns the loop (fixed 1/120 s steps
 * from a real-time accumulator), input, HUD, screens and the a11y announcements.
 */

const BEST_KEY = "swarm-invaders";
const MAX_STEPS_PER_FRAME = 24;
type State = "start" | "running" | "paused" | "over";

const IDLE: Input = { left: false, right: false, fire: false, targetX: null };

function isTyping(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLElement &&
    (t.isContentEditable ||
      t.tagName === "INPUT" ||
      t.tagName === "TEXTAREA" ||
      t.tagName === "SELECT")
  );
}

export function mount(root: HTMLElement): () => void {
  const labels = JSON.parse(root.dataset.labels ?? "{}") as SwarmStrings;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = matchMedia("(pointer: coarse)").matches;
  const scope: ParentNode = root.closest("section") ?? document;

  const q = <T extends HTMLElement>(sel: string, from: ParentNode = root) =>
    from.querySelector<T>(sel);
  const canvas = q<HTMLCanvasElement>(".si-canvas");
  const hud = q<HTMLElement>(".si-hud");
  if (!canvas || !hud) return () => {};

  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas, labels, reduced);
  } catch {
    return () => {};
  }

  const el = {
    score: q('[data-si="score"]'),
    combo: q('[data-si="combo"]'),
    wave: q('[data-si="wave"]'),
    lives: q('[data-si="lives"]'),
    iq: q('[data-si="iq"]'),
    iqFill: q('[data-si="iq-fill"]'),
    bestStart: q('[data-si="best-start"]'),
    newBest: q('[data-si="newbest"]'),
    finalScore: q('[data-si="final-score"]'),
    finalBest: q('[data-si="final-best"]'),
    finalWaves: q('[data-si="final-waves"]'),
    finalAcc: q('[data-si="final-acc"]'),
    touchHint: q('[data-si="touch-hint"]'),
    live: q('[data-si="live"]'),
    start: q<HTMLButtonElement>('[data-si="start"]'),
    resume: q<HTMLButtonElement>('[data-si="resume"]'),
    again: q<HTMLButtonElement>('[data-si="again"]'),
    pause: q<HTMLButtonElement>('[data-si="pause"]', scope),
    debug: q<HTMLButtonElement>('[data-si="debug"]', scope),
    restart: q<HTMLButtonElement>('[data-si="restart"]', scope),
  };
  const screens = {
    start: q<HTMLElement>('[data-screen="start"]'),
    pause: q<HTMLElement>('[data-screen="pause"]'),
    over: q<HTMLElement>('[data-screen="over"]'),
  };

  // The start screen shows the swarm idling in formation behind the card.
  const attract = createGame(7, 0.3);
  for (let i = 0; i < 480; i++) attractStep(attract);
  attract.events.length = 0;

  let game: Game | null = null;
  let state: State = "start";
  let visible = true;
  let raf = 0;
  let last = 0;
  let acc = 0;
  let overDelay = 0;
  let touched = false;
  let best = readBest(BEST_KEY);
  if (el.bestStart) el.bestStart.textContent = best.toLocaleString();

  function attractStep(g: Game) {
    // Hold the intro phase so the idle swarm never fires or dives.
    g.phase = "intro";
    g.phaseT = 0;
    step(g, IDLE);
  }

  // ---------------------------------------------------------------- input
  const keys = { left: false, right: false, fire: false };
  let pointerId: number | null = null;
  let pointerX: number | null = null;

  const keyMap: Record<string, keyof typeof keys> = {
    ArrowLeft: "left",
    KeyA: "left",
    ArrowRight: "right",
    KeyD: "right",
    Space: "fire",
  };

  const onKey = (e: KeyboardEvent) => {
    if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    const down = e.type === "keydown";
    if (down && e.code === "KeyV" && visible) {
      setDebug(!renderer.debug);
      return;
    }
    if (down && (e.code === "KeyP" || e.code === "Escape")) {
      if (state === "running") {
        e.preventDefault();
        pause();
      } else if (state === "paused") {
        e.preventDefault();
        resume();
      }
      return;
    }
    const k = keyMap[e.code];
    if (!k) return;
    if (state !== "running") {
      if (!down) keys[k] = false;
      return;
    }
    // Only now (game running) do we take Space and the arrows away from the page.
    e.preventDefault();
    keys[k] = down;
  };

  function localX(e: PointerEvent): number {
    const r = canvas?.getBoundingClientRect();
    return renderer.toWorldX(e.clientX - (r?.left ?? 0));
  }

  const onPointerDown = (e: PointerEvent) => {
    if (state !== "running" || pointerId !== null) return;
    if ((e.target as HTMLElement | null)?.closest("button")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointerId = e.pointerId;
    pointerX = localX(e);
    root.setPointerCapture?.(e.pointerId);
    e.preventDefault();
    if (!touched) {
      touched = true;
      if (el.touchHint) el.touchHint.hidden = true;
    }
  };
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    pointerX = localX(e);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    pointerX = null;
  };

  function input(): Input {
    const drag = pointerId !== null;
    return {
      left: keys.left,
      right: keys.right,
      fire: keys.fire || drag,
      targetX: drag ? pointerX : null,
    };
  }

  function clearInput() {
    keys.left = keys.right = keys.fire = false;
    pointerId = null;
    pointerX = null;
  }

  // ---------------------------------------------------------------- screens & HUD
  function show(screen: "start" | "pause" | "over" | null) {
    for (const [name, node] of Object.entries(screens)) if (node) node.hidden = name !== screen;
  }

  function announce(text: string) {
    if (el.live) el.live.textContent = text;
  }

  const hudCache = { score: "", combo: "", wave: "", lives: -1, iq: "" };
  function updateHud(g: Game) {
    const score = g.score.toLocaleString();
    if (score !== hudCache.score && el.score) el.score.textContent = hudCache.score = score;
    const mult = 1 + Math.min(g.combo, 8) * 0.25;
    const combo = g.combo > 0 ? `x${Number(mult.toFixed(2))}` : "";
    if (combo !== hudCache.combo && el.combo) {
      el.combo.textContent = hudCache.combo = combo;
      el.combo.hidden = combo === "";
    }
    const wave = String(g.wave);
    if (wave !== hudCache.wave && el.wave) el.wave.textContent = hudCache.wave = wave;
    if (g.lives !== hudCache.lives && el.lives) {
      hudCache.lives = g.lives;
      el.lives.replaceChildren(
        ...Array.from({ length: MAX_LIVES }, (_, i) => {
          const s = document.createElement("i");
          if (i >= g.lives) s.className = "lost";
          return s;
        }),
      );
    }
    const iq = String(Math.round(g.director.iq * 100));
    if (iq !== hudCache.iq) {
      hudCache.iq = iq;
      if (el.iq) el.iq.textContent = iq;
      if (el.iqFill) el.iqFill.style.width = `${iq}%`;
    }
  }

  function setDebug(on: boolean) {
    renderer.debug = on;
    el.debug?.setAttribute("aria-pressed", String(on));
    if (state !== "running") requestDraw();
  }

  function setControls() {
    const inGame = state === "running" || state === "paused";
    if (el.pause) {
      el.pause.disabled = !inGame;
      el.pause.setAttribute("aria-pressed", String(state === "paused"));
    }
    if (el.restart) el.restart.disabled = state === "start";
    root.classList.toggle("is-running", state === "running");
    if (el.touchHint) el.touchHint.hidden = !(coarse && state === "running" && !touched);
  }

  function start() {
    game = createGame((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0);
    renderer.reset();
    hudCache.lives = -1;
    state = "running";
    overDelay = 0;
    clearInput();
    show(null);
    setControls();
    updateHud(game);
    root.focus({ preventScroll: true });
    drain(game);
    kick();
  }

  function pause() {
    if (state !== "running") return;
    state = "paused";
    clearInput();
    show("pause");
    setControls();
    el.resume?.focus({ preventScroll: true });
    requestDraw();
  }

  function resume() {
    if (state !== "paused") return;
    state = "running";
    show(null);
    setControls();
    root.focus({ preventScroll: true });
    kick();
  }

  function gameOver(g: Game) {
    state = "over";
    clearInput();
    const prev = best;
    best = saveBest(BEST_KEY, g.score);
    if (el.finalScore) el.finalScore.textContent = g.score.toLocaleString();
    if (el.finalBest) el.finalBest.textContent = best.toLocaleString();
    if (el.finalWaves) el.finalWaves.textContent = String(g.wavesCleared);
    if (el.finalAcc) el.finalAcc.textContent = `${Math.round(accuracy(g) * 100)}%`;
    if (el.newBest) el.newBest.hidden = !(g.score > prev && g.score > 0);
    if (el.bestStart) el.bestStart.textContent = best.toLocaleString();
    show("over");
    setControls();
    el.again?.focus({ preventScroll: true });
  }

  function drain(g: Game) {
    for (const ev of g.events) {
      renderer.handle(ev);
      announceEvent(ev);
    }
    g.events.length = 0;
  }

  function announceEvent(ev: GameEvent) {
    if (ev.type === "wave") announce(labels.announceWave.replace("{n}", String(ev.wave)));
    else if (ev.type === "playerHit" && ev.lives > 0)
      announce(labels.announceHit.replace("{n}", String(ev.lives)));
    else if (ev.type === "over") {
      announce(labels.announceOver.replace("{score}", ev.score.toLocaleString()));
      overDelay = 1.1;
    }
  }

  // ---------------------------------------------------------------- loop
  function wantsLoop() {
    if (!visible) return false;
    if (state === "running") return true;
    if (state === "over") return true;
    // Start screen: the idle swarm drifts, unless the user prefers less motion.
    return state === "start" && !reduced;
  }

  function kick() {
    if (raf || !wantsLoop()) return;
    last = performance.now();
    acc = 0;
    raf = requestAnimationFrame(frame);
  }

  let drawQueued = 0;
  function requestDraw() {
    if (raf || drawQueued) return;
    drawQueued = requestAnimationFrame(() => {
      drawQueued = 0;
      render();
    });
  }

  function render() {
    if (state === "start") renderer.draw(attract, { showPlayer: false, dim: true, banner: false });
    else if (game)
      renderer.draw(game, { showPlayer: game.phase !== "over", dim: state === "paused" });
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;

    if (state === "running" && game) {
      acc += dt;
      let n = 0;
      const inp = input();
      while (acc >= STEP && n < MAX_STEPS_PER_FRAME) {
        step(game, inp);
        acc -= STEP;
        n++;
        if (game.phase === "over") break;
      }
      if (n === MAX_STEPS_PER_FRAME) acc = 0;
      drain(game);
      updateHud(game);
      if (game.phase === "over") {
        overDelay -= dt;
        if (overDelay <= 0) gameOver(game);
      }
      renderer.tick(dt, game, !reduced);
    } else if (state === "start") {
      acc += dt;
      while (acc >= STEP) {
        attractStep(attract);
        acc -= STEP;
      }
      attract.events.length = 0;
      renderer.tick(dt, attract, true);
    } else {
      renderer.tick(dt, game, !reduced);
    }
    render();
    if (wantsLoop()) raf = requestAnimationFrame(frame);
  }

  function stopLoop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  // ---------------------------------------------------------------- sizing & visibility
  function resize() {
    const r = root.getBoundingClientRect();
    renderer.resize(r.width, r.height, hud?.offsetHeight ?? 44);
    render();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(root);

  const io = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      visible = !!entry?.isIntersecting && !document.hidden;
      if (!visible) {
        if (state === "running") pause();
        stopLoop();
      } else {
        kick();
        requestDraw();
      }
    },
    { threshold: 0.25 },
  );
  io.observe(root);

  const onVisibility = () => {
    if (document.hidden) {
      if (state === "running") pause();
      stopLoop();
      visible = false;
    } else {
      const r = root.getBoundingClientRect();
      visible = r.bottom > 0 && r.top < innerHeight;
      kick();
      requestDraw();
    }
  };
  const onBlur = () => clearInput();

  // ---------------------------------------------------------------- wiring
  const onStart = () => start();
  const onResume = () => resume();
  const onPauseBtn = () => (state === "paused" ? resume() : pause());
  const onDebugBtn = () => setDebug(!renderer.debug);

  el.start?.addEventListener("click", onStart);
  el.again?.addEventListener("click", onStart);
  el.restart?.addEventListener("click", onStart);
  el.resume?.addEventListener("click", onResume);
  el.pause?.addEventListener("click", onPauseBtn);
  el.debug?.addEventListener("click", onDebugBtn);
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVisibility);
  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("pointermove", onPointerMove);
  root.addEventListener("pointerup", onPointerUp);
  root.addEventListener("pointercancel", onPointerUp);
  root.addEventListener("lostpointercapture", onPointerUp);

  updateHud(attract);
  setControls();
  resize();
  kick();

  return () => {
    stopLoop();
    if (drawQueued) cancelAnimationFrame(drawQueued);
    ro.disconnect();
    io.disconnect();
    el.start?.removeEventListener("click", onStart);
    el.again?.removeEventListener("click", onStart);
    el.restart?.removeEventListener("click", onStart);
    el.resume?.removeEventListener("click", onResume);
    el.pause?.removeEventListener("click", onPauseBtn);
    el.debug?.removeEventListener("click", onDebugBtn);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKey);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", onVisibility);
    root.removeEventListener("pointerdown", onPointerDown);
    root.removeEventListener("pointermove", onPointerMove);
    root.removeEventListener("pointerup", onPointerUp);
    root.removeEventListener("pointercancel", onPointerUp);
    root.removeEventListener("lostpointercapture", onPointerUp);
    root.classList.remove("is-running");
  };
}
