import type { Task } from "@/lib/playground/neural-network/network";
import type { Sample } from "@/lib/playground/neural-network/train";
import { diverging, RGB, rgba, type Surface } from "./paint";

/** Output map: the network's prediction over the input square, data points on top. */

export interface MapView {
  extent: number;
  task: Task;
  output: HTMLCanvasElement | null;
  train: readonly Sample[];
  test: readonly Sample[];
  marker: { x1: number; x2: number } | null;
  coarse: boolean;
}

export function toPx(s: Surface, extent: number, x1: number, x2: number): [number, number] {
  return [((x1 + extent) / (2 * extent)) * s.w, ((extent - x2) / (2 * extent)) * s.h];
}

export function fromPx(s: Surface, extent: number, px: number, py: number): [number, number] {
  return [(px / s.w) * 2 * extent - extent, extent - (py / s.h) * 2 * extent];
}

function drawPoint(
  s: Surface,
  task: Task,
  p: Sample,
  x: number,
  y: number,
  r: number,
  alpha: number,
) {
  const { ctx } = s;
  ctx.globalAlpha = alpha;
  if (task === "regression") {
    const [cr, cg, cb] = diverging(p.y);
    ctx.fillStyle = `rgb(${cr} ${cg} ${cb})`;
    ctx.strokeStyle = rgba(RGB.key, 0.9);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (p.y >= 0.5) {
    ctx.fillStyle = rgba(RGB.key);
    ctx.strokeStyle = rgba(RGB.deep, 0.9);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Silver ring with a dark under-stroke so it reads on both sides of the map.
    ctx.strokeStyle = rgba(RGB.deep, 0.85);
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(x, y, r - 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = rgba(RGB.silver);
    ctx.lineWidth = 1.75;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function drawMap(s: Surface, v: MapView): void {
  const { ctx, w, h } = s;
  ctx.clearRect(0, 0, w, h);
  if (v.output) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(v.output, 0, 0, w, h);
  } else {
    ctx.fillStyle = rgba(RGB.deep);
    ctx.fillRect(0, 0, w, h);
  }

  // Axes through the origin and a tick every 2 units.
  ctx.strokeStyle = rgba(RGB.key, 0.08);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let t = -v.extent + 2; t < v.extent; t += 2) {
    const [x] = toPx(s, v.extent, t, 0);
    const [, y] = toPx(s, v.extent, 0, t);
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, h);
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(w, Math.round(y) + 0.5);
  }
  ctx.stroke();
  ctx.strokeStyle = rgba(RGB.key, 0.2);
  ctx.beginPath();
  ctx.moveTo(Math.round(w / 2) + 0.5, 0);
  ctx.lineTo(Math.round(w / 2) + 0.5, h);
  ctx.moveTo(0, Math.round(h / 2) + 0.5);
  ctx.lineTo(w, Math.round(h / 2) + 0.5);
  ctx.stroke();

  const r = Math.max(3, Math.min(5.5, w / 110)) + (v.coarse ? 0.5 : 0);
  for (const p of v.test) {
    const [x, y] = toPx(s, v.extent, p.x1, p.x2);
    drawPoint(s, v.task, p, x, y, r * 0.9, 0.4);
  }
  for (const p of v.train) {
    const [x, y] = toPx(s, v.extent, p.x1, p.x2);
    drawPoint(s, v.task, p, x, y, r, 1);
  }

  if (v.marker) {
    const [x, y] = toPx(s, v.extent, v.marker.x1, v.marker.x2);
    ctx.strokeStyle = rgba(RGB.deep, 0.8);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, r + 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = rgba(RGB.key);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - r - 12, y);
    ctx.lineTo(x - r - 8, y);
    ctx.moveTo(x + r + 8, y);
    ctx.lineTo(x + r + 12, y);
    ctx.moveTo(x, y - r - 12);
    ctx.lineTo(x, y - r - 8);
    ctx.moveTo(x, y + r + 8);
    ctx.lineTo(x, y + r + 12);
    ctx.stroke();
  }
}

/** Loss sparkline: train solid key, test dashed silver, shared y scale from zero. */
export function drawSpark(s: Surface, train: readonly number[], test: readonly number[]): void {
  const { ctx, w, h } = s;
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = rgba(RGB.key, 0.14);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h - 0.5);
  ctx.lineTo(w, h - 0.5);
  ctx.stroke();
  const n = Math.max(train.length, test.length);
  if (n < 2) return;
  let max = 0;
  for (const v of train) if (Number.isFinite(v)) max = Math.max(max, v);
  for (const v of test) if (Number.isFinite(v)) max = Math.max(max, v);
  if (max <= 0) return;
  const line = (vals: readonly number[], dash: number[], color: string) => {
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let started = false;
    vals.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      const x = (i / (n - 1)) * (w - 2) + 1;
      const y = h - 2 - (v / max) * (h - 4);
      if (started) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      started = true;
    });
    ctx.stroke();
    ctx.setLineDash([]);
  };
  line(test, [4, 3], rgba(RGB.silver, 0.9));
  line(train, [], rgba(RGB.key));
}
