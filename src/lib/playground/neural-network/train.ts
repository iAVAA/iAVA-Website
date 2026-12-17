import {
  addRegularizationGradient,
  backward,
  createGradients,
  createState,
  type ForwardState,
  forward,
  type Gradients,
  type Network,
  output,
  type Regularization,
  regularizationLoss,
  sampleLoss,
  zeroGradients,
} from "./network";
import { mulberry32, type Rng, shuffle } from "./rng";

/** One labelled point. Classification: y is 0 or 1. Regression: y is a real target. */
export interface Sample {
  x1: number;
  x2: number;
  y: number;
}

export interface TrainConfig {
  learningRate: number;
  /** Classical momentum coefficient, 0 disables it. */
  momentum: number;
  batchSize: number;
  regularization: Regularization;
  regularizationRate: number;
}

export const DEFAULT_CONFIG: TrainConfig = {
  learningRate: 0.03,
  momentum: 0,
  batchSize: 10,
  regularization: "none",
  regularizationRate: 0,
};

export interface Trainer {
  net: Network;
  config: TrainConfig;
  grads: Gradients;
  velW: Float64Array[];
  velB: Float64Array[];
  state: ForwardState;
  order: Uint32Array;
  cursor: number;
  epoch: number;
  rng: Rng;
}

export function createTrainer(net: Network, config: TrainConfig, seed = 7): Trainer {
  return {
    net,
    config: { ...config },
    grads: createGradients(net),
    velW: net.weights.map((w) => new Float64Array(w.length)),
    velB: net.biases.map((b) => new Float64Array(b.length)),
    state: createState(net),
    order: new Uint32Array(0),
    cursor: 0,
    epoch: 0,
    rng: mulberry32(seed),
  };
}

/**
 * Gradient of the mini-batch objective J = mean(data loss over the batch) + regularisation,
 * written into trainer-style grads. Returns J.
 */
export function batchGradient(
  net: Network,
  samples: readonly Sample[],
  indices: ArrayLike<number>,
  grads: Gradients,
  state: ForwardState,
  regularization: Regularization,
  rate: number,
): number {
  zeroGradients(grads);
  const n = indices.length;
  if (n === 0) return 0;
  let loss = 0;
  for (let k = 0; k < n; k++) {
    const s = samples[indices[k] as number];
    if (!s) continue;
    forward(net, s.x1, s.x2, state);
    loss += sampleLoss(net.task, state, s.y);
    backward(net, state, s.y, grads, 1 / n);
  }
  addRegularizationGradient(net, grads, regularization, rate);
  return loss / n + regularizationLoss(net, regularization, rate);
}

/** Objective J for the given indices, without gradients (used by gradient checks). */
export function batchObjective(
  net: Network,
  samples: readonly Sample[],
  indices: ArrayLike<number>,
  regularization: Regularization,
  rate: number,
): number {
  const state = createState(net);
  let loss = 0;
  for (let k = 0; k < indices.length; k++) {
    const s = samples[indices[k] as number];
    if (!s) continue;
    forward(net, s.x1, s.x2, state);
    loss += sampleLoss(net.task, state, s.y);
  }
  return loss / Math.max(1, indices.length) + regularizationLoss(net, regularization, rate);
}

/** SGD with optional momentum: v = mu*v - lr*g; w = w + v. */
function applyUpdate(t: Trainer): void {
  const { learningRate: lr, momentum: mu } = t.config;
  const step = (p: Float64Array, g: Float64Array, v: Float64Array) => {
    for (let k = 0; k < p.length; k++) {
      const vk = mu * (v[k] as number) - lr * (g[k] as number);
      v[k] = vk;
      p[k] = (p[k] as number) + vk;
    }
  };
  for (let l = 0; l < t.net.weights.length; l++) {
    step(
      t.net.weights[l] as Float64Array,
      t.grads.dW[l] as Float64Array,
      t.velW[l] as Float64Array,
    );
    step(t.net.biases[l] as Float64Array, t.grads.dB[l] as Float64Array, t.velB[l] as Float64Array);
  }
}

/**
 * Runs one mini-batch step. The training order is reshuffled at the start of every epoch.
 * Returns true when this step finished an epoch.
 */
export function trainBatch(t: Trainer, samples: readonly Sample[]): boolean {
  if (samples.length === 0) return false;
  if (t.order.length !== samples.length || t.cursor === 0) {
    if (t.order.length !== samples.length) {
      t.order = new Uint32Array(samples.length);
      t.cursor = 0;
    }
    for (let i = 0; i < t.order.length; i++) t.order[i] = i;
    shuffle(t.order, t.rng);
  }
  const size = Math.max(1, Math.round(t.config.batchSize));
  const end = Math.min(samples.length, t.cursor + size);
  const batch = t.order.subarray(t.cursor, end);
  batchGradient(
    t.net,
    samples,
    batch,
    t.grads,
    t.state,
    t.config.regularization,
    t.config.regularizationRate,
  );
  applyUpdate(t);
  t.cursor = end;
  if (t.cursor >= samples.length) {
    t.cursor = 0;
    t.epoch++;
    return true;
  }
  return false;
}

export function trainEpoch(t: Trainer, samples: readonly Sample[]): void {
  if (samples.length === 0) return;
  while (!trainBatch(t, samples)) {
    // keep stepping until the epoch wraps
  }
}

/** Mean data loss (cross-entropy or MSE) over a set, NaN for an empty set. */
export function datasetLoss(
  net: Network,
  samples: readonly Sample[],
  state?: ForwardState,
): number {
  if (samples.length === 0) return Number.NaN;
  const s = state ?? createState(net);
  let loss = 0;
  for (const p of samples) {
    forward(net, p.x1, p.x2, s);
    loss += sampleLoss(net.task, s, p.y);
  }
  return loss / samples.length;
}

/** Fraction of points on the right side of 0.5 (classification only). */
export function accuracy(net: Network, samples: readonly Sample[]): number {
  if (samples.length === 0) return Number.NaN;
  const s = createState(net);
  let ok = 0;
  for (const p of samples) {
    forward(net, p.x1, p.x2, s);
    if (output(s) >= 0.5 === p.y >= 0.5) ok++;
  }
  return ok / samples.length;
}
