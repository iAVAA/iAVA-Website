import {
  type ForwardState,
  layerActivation,
  type Network,
} from "@/lib/playground/neural-network/network";
import { FONT, fmt, RGB, rgba, type Surface, toUnit } from "./paint";

/** Geometry of the network diagram: one row per layer, input at the top, output at the bottom. */
export interface Layout {
  rows: { y: number; xs: number[] }[];
  r: number;
  left: number;
  right: number;
}

export type Hit =
  | { kind: "neuron"; layer: number; index: number }
  | { kind: "weight"; layer: number; from: number; to: number };

/** Space kept on the right of hidden rows for the +/- neuron buttons. */
export const ROW_CONTROLS = 76;

export function layoutDiagram(sizes: readonly number[], w: number, h: number, labelW = 70): Layout {
  const left = labelW;
  const right = w - ROW_CONTROLS;
  const aw = Math.max(40, right - left);
  const maxN = Math.max(...sizes);
  const rowsN = sizes.length;
  const roughGap = h / Math.max(1, rowsN);
  const r = Math.max(8, Math.min(24, aw / (maxN * 2.5), roughGap * 0.3));
  const top = r + 22;
  const bottom = r + 22;
  const gap = rowsN > 1 ? (h - top - bottom) / (rowsN - 1) : 0;
  const spacing = Math.min(aw / maxN, r * 3.4);
  const cx = (left + right) / 2;
  const rows = sizes.map((n, l) => ({
    y: top + l * gap,
    xs: Array.from({ length: n }, (_, k) => cx + (k - (n - 1) / 2) * spacing),
  }));
  return { rows, r, left, right };
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function hitTest(lay: Layout, x: number, y: number, touch: boolean): Hit | null {
  const reach = touch ? 10 : 4;
  for (let l = 0; l < lay.rows.length; l++) {
    const row = lay.rows[l];
    if (!row) continue;
    for (let i = 0; i < row.xs.length; i++) {
      if (Math.hypot(x - (row.xs[i] ?? 0), y - row.y) <= lay.r + reach) {
        return { kind: "neuron", layer: l, index: i };
      }
    }
  }
  let best: Hit | null = null;
  let bestD = touch ? 12 : 6;
  for (let l = 0; l < lay.rows.length - 1; l++) {
    const a = lay.rows[l];
    const b = lay.rows[l + 1];
    if (!a || !b) continue;
    if (y < a.y + lay.r || y > b.y - lay.r) continue;
    for (let i = 0; i < a.xs.length; i++) {
      for (let j = 0; j < b.xs.length; j++) {
        const d = segDist(x, y, a.xs[i] ?? 0, a.y, b.xs[j] ?? 0, b.y);
        if (d < bestD) {
          bestD = d;
          best = { kind: "weight", layer: l, from: i, to: j };
        }
      }
    }
  }
  return best;
}

export interface Trace {
  state: ForwardState;
  /** Layers revealed so far, 0..L (fractional while animating). */
  progress: number;
  /** Connections pulse while animating; off for reduced motion and live hover. */
  animate: boolean;
}

export interface DiagramView {
  net: Network;
  lay: Layout;
  images: HTMLCanvasElement[][];
  rowNames: string[];
  inputNames: string[];
  hover: Hit | null;
  focus: { layer: number; index: number } | null;
  showFocus: boolean;
  trace: Trace | null;
}

function weightOf(net: Network, l: number, i: number, j: number): number {
  return net.weights[l]?.[j * (net.sizes[l] ?? 0) + i] ?? 0;
}

function unitKind(net: Network, l: number) {
  if (l === 0) return "input" as const;
  return layerActivation(net, l);
}

function sameWeight(h: Hit | null, l: number, i: number, j: number) {
  return h?.kind === "weight" && h.layer === l && h.from === i && h.to === j;
}

export function drawDiagram(s: Surface, v: DiagramView): void {
  const { ctx, w, h } = s;
  const { net, lay, trace } = v;
  ctx.clearRect(0, 0, w, h);
  ctx.lineCap = "round";
  const revealed = (l: number) => (trace ? Math.max(0, Math.min(1, trace.progress - l + 1)) : 0);
  const dimForTrace = trace !== null;

  // Connections first so neurons sit on top.
  for (let l = 0; l < lay.rows.length - 1; l++) {
    const a = lay.rows[l];
    const b = lay.rows[l + 1];
    if (!a || !b) continue;
    const reveal = revealed(l + 1);
    for (let i = 0; i < a.xs.length; i++) {
      for (let j = 0; j < b.xs.length; j++) {
        const wv = weightOf(net, l, i, j);
        const mag = Math.abs(wv);
        const hot = sameWeight(v.hover, l, i, j);
        let alpha = Math.min(0.95, 0.12 + mag * 0.45);
        if (dimForTrace && reveal === 0) alpha *= 0.35;
        if (hot) alpha = 1;
        ctx.strokeStyle = rgba(wv >= 0 ? RGB.silver : RGB.tally, alpha);
        ctx.lineWidth = Math.max(0.5, Math.min(7, mag * 1.8)) + (hot ? 1.5 : 0);
        ctx.beginPath();
        ctx.moveTo(a.xs[i] ?? 0, a.y);
        ctx.lineTo(b.xs[j] ?? 0, b.y);
        ctx.stroke();
      }
    }
    // Pulses: one dot per connection travelling towards the next layer.
    if (trace?.animate && reveal > 0 && reveal < 1) {
      const prev = trace.state.a[l];
      for (let i = 0; i < a.xs.length; i++) {
        const signal = Math.abs(prev?.[i] ?? 0);
        for (let j = 0; j < b.xs.length; j++) {
          const wv = weightOf(net, l, i, j);
          const x = (a.xs[i] ?? 0) + ((b.xs[j] ?? 0) - (a.xs[i] ?? 0)) * reveal;
          const y = a.y + (b.y - a.y) * reveal;
          const size = 1.5 + Math.min(4, Math.abs(wv) * Math.min(1, signal) * 3);
          ctx.fillStyle = rgba(wv >= 0 ? RGB.key : RGB.tally, 0.9);
          ctx.beginPath();
          ctx.arc(x, y, size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  ctx.font = `500 12px ${FONT}`;
  ctx.textBaseline = "middle";
  for (let l = 0; l < lay.rows.length; l++) {
    const row = lay.rows[l];
    if (!row) continue;
    ctx.fillStyle = rgba(RGB.dust);
    ctx.textAlign = "left";
    ctx.fillText(v.rowNames[l] ?? "", 0, row.y);
    const lit = trace ? (l === 0 ? 1 : revealed(l)) : 0;
    for (let i = 0; i < row.xs.length; i++) {
      const x = row.xs[i] ?? 0;
      const y = row.y;
      const r = lay.r;
      const img = v.images[l]?.[i];
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = rgba(RGB.deep);
      ctx.fill();
      ctx.clip();
      if (img) {
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = dimForTrace && lit < 1 ? 0.45 : 1;
        ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
      }
      ctx.restore();

      const hovered = v.hover?.kind === "neuron" && v.hover.layer === l && v.hover.index === i;
      const focused = v.showFocus && v.focus?.layer === l && v.focus.index === i;
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(RGB.key, 0.35);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();

      // Activation glow while tracing a sample.
      if (trace && lit > 0) {
        const value = trace.state.a[l]?.[i] ?? 0;
        const t = toUnit(unitKind(net, l), value);
        ctx.lineWidth = 2 + Math.abs(t) * 3;
        ctx.strokeStyle = rgba(t >= 0 ? RGB.key : RGB.umber, (0.25 + Math.abs(t) * 0.75) * lit);
        ctx.beginPath();
        ctx.arc(x, y, r + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.fillStyle = rgba(RGB.key, lit);
        ctx.font = `600 11px ${FONT}`;
        ctx.fillText(fmt(value, 2), x, y + r + 12);
        ctx.font = `500 12px ${FONT}`;
      }

      // Bias ring and value for the hovered or focused neuron.
      if ((hovered || focused) && l > 0) {
        const b = net.biases[l - 1]?.[i] ?? 0;
        ctx.lineWidth = Math.max(1.5, Math.min(5, Math.abs(b) * 2 + 1.5));
        ctx.strokeStyle = rgba(b >= 0 ? RGB.silver : RGB.tally, 0.95);
        ctx.beginPath();
        ctx.arc(x, y, r + 6, 0, Math.PI * 2);
        ctx.stroke();
        if (!trace) {
          ctx.textAlign = "center";
          ctx.fillStyle = rgba(RGB.key);
          ctx.fillText(`b ${fmt(b, 3)}`, x, y + r + 14);
        }
      }
      if (hovered || focused) {
        ctx.setLineDash(focused ? [3, 3] : []);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = rgba(RGB.silver);
        ctx.beginPath();
        ctx.arc(x, y, r + 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (l === 0) {
        ctx.textAlign = "center";
        ctx.fillStyle = rgba(RGB.key);
        ctx.font = `600 12px ${FONT}`;
        ctx.fillText(v.inputNames[i] ?? "", x, y - r - 10);
        ctx.font = `500 12px ${FONT}`;
      }
    }
  }

  // Exact weight next to a hovered connection.
  if (v.hover?.kind === "weight") {
    const a = lay.rows[v.hover.layer];
    const b = lay.rows[v.hover.layer + 1];
    if (a && b) {
      const ax = a.xs[v.hover.from] ?? 0;
      const bx = b.xs[v.hover.to] ?? 0;
      const mx = (ax + bx) / 2;
      const my = (a.y + b.y) / 2;
      const text = fmt(weightOf(net, v.hover.layer, v.hover.from, v.hover.to), 3);
      ctx.font = `600 12px ${FONT}`;
      const tw = ctx.measureText(text).width + 12;
      ctx.fillStyle = rgba(RGB.deep, 0.92);
      ctx.fillRect(mx - tw / 2, my - 10, tw, 20);
      ctx.fillStyle = rgba(RGB.key);
      ctx.textAlign = "center";
      ctx.fillText(text, mx, my + 0.5);
    }
  }
}
