import type { Activation } from "@/lib/playground/neural-network/network";

/** Studio palette as RGB triples for pixel work, plus helpers shared by the canvases. */
export const RGB = {
  deep: [43, 36, 34],
  backdrop: [61, 52, 49],
  lift: [74, 64, 60],
  key: [241, 236, 230],
  dust: [185, 173, 166],
  silver: [200, 205, 211],
  tally: [255, 90, 60],
  umber: [176, 114, 78],
} as const satisfies Record<string, readonly [number, number, number]>;

export const FONT = '"Archivo Variable", ui-sans-serif, system-ui, sans-serif';

export function rgba(c: readonly [number, number, number], a = 1): string {
  return `rgb(${c[0]} ${c[1]} ${c[2]} / ${a})`;
}

/**
 * Diverging scale for t in [-1, 1]: warm umber for negative, the deep backdrop at zero,
 * silver for positive. `strength` < 1 keeps the map quiet under the data points.
 */
export function diverging(t: number, strength = 1): [number, number, number] {
  const c = Math.max(-1, Math.min(1, Number.isFinite(t) ? t : 0));
  const end = c < 0 ? RGB.umber : RGB.silver;
  const m = Math.abs(c) ** 0.85 * strength;
  return [
    RGB.deep[0] + (end[0] - RGB.deep[0]) * m,
    RGB.deep[1] + (end[1] - RGB.deep[1]) * m,
    RGB.deep[2] + (end[2] - RGB.deep[2]) * m,
  ];
}

/** Brings any unit's activation into [-1, 1] so every neuron uses the same colour scale. */
export function toUnit(kind: Activation | "input" | "probability", v: number, extent = 6): number {
  switch (kind) {
    case "input":
      return v / extent;
    case "tanh":
      return v;
    case "sigmoid":
    case "probability":
      return 2 * v - 1;
    default:
      return Math.tanh(v);
  }
}

/** Fixed decimals with a real minus sign and no negative zero. */
export function fmt(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return "–";
  const s = v.toFixed(digits);
  if (Number(s) === 0) return (0).toFixed(digits);
  return s.startsWith("-") ? `\u2212${s.slice(1)}` : s;
}

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}

export interface Surface {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  dpr: number;
}

/** Sizes a canvas to its CSS box at device pixel ratio so lines stay crisp. */
export function fitCanvas(canvas: HTMLCanvasElement): Surface | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width));
  const h = Math.max(1, Math.round(r.height));
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h, dpr };
}

/** Paints a res x res field of values (already in [-1, 1]) into an offscreen canvas. */
export function paintField(
  target: HTMLCanvasElement,
  values: Float32Array,
  res: number,
  map: (v: number) => number,
  strength = 1,
): void {
  if (target.width !== res) target.width = res;
  if (target.height !== res) target.height = res;
  const ctx = target.getContext("2d");
  if (!ctx) return;
  const img = ctx.createImageData(res, res);
  const d = img.data;
  for (let k = 0; k < res * res; k++) {
    const [r, g, b] = diverging(map(values[k] ?? 0), strength);
    d[k * 4] = r;
    d[k * 4 + 1] = g;
    d[k * 4 + 2] = b;
    d[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
