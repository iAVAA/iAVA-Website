import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  NormalBlending,
  Points,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from "three";
import {
  type Field,
  type Pusher,
  sampleImage,
  scatter,
  shockwave,
  stepField,
} from "@/lib/particles/field";

/**
 * Turns the hero portrait into a few tens of thousands of particles that assemble on load,
 * scatter away from the cursor (or the platformer hero), and burst on click or tap.
 * The <img> stays in the page for SEO, LCP and as the fallback; it fades out once the
 * particles take over.
 */

const vertex = /* glsl */ `
  attribute vec2 home;
  attribute vec2 offset;
  attribute vec3 tint;
  attribute float size;
  attribute float alpha;
  uniform vec2 uView;
  uniform float uDpr;
  uniform float uTime;
  uniform float uReveal;
  varying vec3 vTint;
  varying float vAlpha;
  void main() {
    float seed = fract(sin(dot(home, vec2(12.9898, 78.233))) * 43758.5453);
    // A slow breath so the portrait never looks frozen, even when nothing is simulated.
    vec2 wobble = vec2(sin(uTime * 0.9 + seed * 6.28), cos(uTime * 0.7 + seed * 9.1)) * 0.6;
    vec2 p = home + offset + wobble;
    gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
    float moved = clamp(length(offset) / 60.0, 0.0, 1.0);
    gl_PointSize = size * uDpr * (1.0 - moved * 0.35);
    vTint = mix(tint, vec3(0.78, 0.80, 0.83), moved * 0.55);
    vAlpha = alpha * uReveal;
  }
`;

const fragment = /* glsl */ `
  varying vec3 vTint;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.4, d) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vTint, a);
  }
`;

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Mirrors the CSS feather on .portrait so we don't spend particles on hidden pixels. */
function mask(u: number, v: number) {
  const e = ((u - 0.5) / 0.74) ** 2 + ((v - 0.4) / 0.66) ** 2;
  const radial = Math.max(0, Math.min(1, (1 - e) / 0.35));
  const bottom = Math.max(0, Math.min(1, (0.99 - v) / 0.25));
  return radial * bottom;
}

/**
 * The studio backdrop is a lit, low-saturation warm grey. The suit and hair are darker, the
 * shirt is brighter and skin is more saturated, so this keeps the figure and thins the rest.
 */
function isBackdrop(r: number, g: number, b: number) {
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  return lum > 0.17 && lum < 0.56 && chroma < 36;
}

export function mountParticlePortrait(host: HTMLElement, img: HTMLImageElement): () => void {
  if (!hasWebGL()) return () => {};
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = matchMedia("(pointer: coarse)").matches;

  const canvas = document.createElement("canvas");
  canvas.className = "portrait-particles";
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);

  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: false,
    powerPreference: "high-performance",
  });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);
  const scene = new Scene();
  const camera = new Camera();
  const uniforms = {
    uView: { value: [1, 1] },
    uDpr: { value: dpr },
    uTime: { value: 0 },
    uReveal: { value: 0 },
  };
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: NormalBlending,
    uniforms,
  });
  let geometry = new BufferGeometry();
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  let field: Field | null = null;
  let offsetAttr: BufferAttribute | null = null;
  let width = 0;
  let height = 0;

  function build() {
    const r = host.getBoundingClientRect();
    width = Math.round(r.width);
    height = Math.round(r.height);
    if (width < 10 || height < 10 || !img.naturalWidth) return;
    renderer.setSize(width, height, false);
    uniforms.uView.value = [width, height];

    // Draw the photo the way CSS shows it: object-fit cover, anchored to the top.
    const off = document.createElement("canvas");
    off.width = width;
    off.height = height;
    const c = off.getContext("2d", { willReadFrequently: true });
    if (!c) return;
    const s = Math.max(width / img.naturalWidth, height / img.naturalHeight);
    const dw = img.naturalWidth * s;
    c.drawImage(img, (width - dw) / 2, 0, dw, img.naturalHeight * s);
    const { data } = c.getImageData(0, 0, width, height);
    const step = 3;
    field = sampleImage(data, width, height, { step, mask, isBackdrop });

    geometry.dispose();
    geometry = new BufferGeometry();
    geometry.setAttribute("home", new BufferAttribute(field.home, 2));
    offsetAttr = new BufferAttribute(field.offset, 2);
    geometry.setAttribute("offset", offsetAttr);
    geometry.setAttribute("tint", new BufferAttribute(field.color, 3));
    geometry.setAttribute("size", new BufferAttribute(field.size, 1));
    geometry.setAttribute("alpha", new BufferAttribute(field.alpha, 1));
    // three needs a position attribute to know how many points to draw.
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(field.count * 3), 3));
    points.geometry = geometry;
  }

  // ---------- input ----------
  const pointer: Pusher & { active: boolean; lx: number; ly: number; lt: number } = {
    x: 0,
    y: 0,
    radius: coarse ? 90 : 120,
    strength: 0,
    active: false,
    lx: 0,
    ly: 0,
    lt: 0,
  };
  const player: Pusher & { until: number } = { x: 0, y: 0, radius: 70, strength: 1, until: 0 };
  let awake = true;

  const toLocal = (cx: number, cy: number) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: cx - r.left,
      y: cy - r.top,
      inside: cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom,
    };
  };
  const onMove = (e: PointerEvent) => {
    const p = toLocal(e.clientX, e.clientY);
    const now = performance.now();
    const dt = Math.max(16, now - pointer.lt);
    const speed = Math.hypot(p.x - pointer.lx, p.y - pointer.ly) / (dt / 1000);
    pointer.x = p.x;
    pointer.y = p.y;
    pointer.lx = p.x;
    pointer.ly = p.y;
    pointer.lt = now;
    pointer.active = p.inside;
    pointer.strength = Math.min(1, 0.35 + speed / 1400);
    if (p.inside) awake = true;
  };
  const onLeave = () => {
    pointer.active = false;
  };
  const onDown = (e: PointerEvent) => {
    const p = toLocal(e.clientX, e.clientY);
    if (!p.inside || !field) return;
    shockwave(field, p.x, p.y, 260, 900);
    awake = true;
  };
  const onPlayer = (e: Event) => {
    const d = (e as CustomEvent<{ x: number; y: number }>).detail;
    const p = toLocal(d.x, d.y);
    if (!p.inside) return;
    player.x = p.x;
    player.y = p.y;
    player.until = performance.now() + 80;
    awake = true;
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerdown", onDown, { passive: true });
  document.addEventListener("pointerleave", onLeave);
  document.addEventListener("pp:player", onPlayer);

  // ---------- loop ----------
  let visible = true;
  const io = new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
  });
  io.observe(host);

  build();
  if (!field) {
    canvas.remove();
    renderer.dispose();
    return () => {};
  }
  if (!reduced) scatter(field, Math.max(width, height) * 0.8);
  host.classList.add("has-particles");

  let raf = 0;
  let last = performance.now();
  const start = last;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    if (!visible || document.hidden || !field || !offsetAttr) return;
    const t = (now - start) / 1000;
    uniforms.uTime.value = reduced ? 0 : t;
    uniforms.uReveal.value = Math.min(1, t / 0.9);

    const pushers: Pusher[] = [];
    if (pointer.active) pushers.push(pointer);
    if (player.until > now) pushers.push(player);
    if (awake || pushers.length) {
      // Softer spring during the entrance so the figure gathers instead of snapping.
      const spring = Math.min(1, 0.18 + t / 2.2);
      const left = stepField(field, pushers, dt, spring);
      offsetAttr.needsUpdate = true;
      awake = left > 0.3 || pushers.length > 0;
    }
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  let resizeTimer = 0;
  const onResize = () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      const r = host.getBoundingClientRect();
      if (Math.abs(r.width - width) < 2 && Math.abs(r.height - height) < 2) return;
      build();
      awake = true;
    }, 200);
  };
  window.addEventListener("resize", onResize);

  return () => {
    cancelAnimationFrame(raf);
    io.disconnect();
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerdown", onDown);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("pointerleave", onLeave);
    document.removeEventListener("pp:player", onPlayer);
    host.classList.remove("has-particles");
    geometry.dispose();
    material.dispose();
    renderer.dispose();
    canvas.remove();
  };
}
