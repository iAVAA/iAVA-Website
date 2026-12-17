import { gaussian, mulberry32, type Rng } from "./rng";

/**
 * A fully connected network for 2D inputs, written out by hand on Float64Arrays.
 *
 * Layer l (0-based, l = 0 is the input) has sizes[l] units. weights[l] connects layer l to
 * layer l + 1 and is stored row-major as [out][in], so weights[l][j * sizes[l] + i] is the
 * weight from unit i of layer l to unit j of layer l + 1. biases[l] belongs to layer l + 1.
 */

export type Activation = "tanh" | "relu" | "sigmoid" | "linear";
export type Task = "classification" | "regression";
export type Regularization = "none" | "l1" | "l2";

export const ACTIVATIONS: readonly Activation[] = ["tanh", "relu", "sigmoid", "linear"];
export const MAX_HIDDEN_LAYERS = 4;
export const MAX_NEURONS = 8;
export const INPUTS = 2;

export interface Network {
  /** Units per layer, input first, output (always 1) last. */
  sizes: number[];
  /** Activation of every hidden layer. */
  activation: Activation;
  /** Classification uses one sigmoid output; regression one linear output. */
  task: Task;
  weights: Float64Array[];
  biases: Float64Array[];
}

export interface NetworkOptions {
  hidden: readonly number[];
  activation: Activation;
  task: Task;
  seed?: number;
  rng?: Rng;
}

export function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

export function activate(kind: Activation, z: number): number {
  switch (kind) {
    case "tanh":
      return Math.tanh(z);
    case "relu":
      return Math.max(z, 0);
    case "sigmoid":
      return sigmoid(z);
    default:
      return z;
  }
}

/** d activation / d z, written in terms of z and the already computed a = f(z). */
export function derivative(kind: Activation, z: number, a: number): number {
  switch (kind) {
    case "tanh":
      return 1 - a * a;
    case "relu":
      return z > 0 ? 1 : 0;
    case "sigmoid":
      return a * (1 - a);
    default:
      return 1;
  }
}

export function outputActivation(task: Task): Activation {
  return task === "classification" ? "sigmoid" : "linear";
}

/** Activation used by layer l (1-based over non-input layers). */
export function layerActivation(net: Network, layer: number): Activation {
  return layer === net.sizes.length - 1 ? outputActivation(net.task) : net.activation;
}

/**
 * Initial weights: He (std = sqrt(2 / fanIn)) for ReLU layers, Xavier/Glorot
 * (std = sqrt(2 / (fanIn + fanOut))) for everything else. Biases start at zero.
 */
export function createNetwork(opts: NetworkOptions): Network {
  const hidden = opts.hidden.slice(0, MAX_HIDDEN_LAYERS).map((n) => clampInt(n, 1, MAX_NEURONS));
  const sizes = [INPUTS, ...hidden, 1];
  const rng = opts.rng ?? mulberry32(opts.seed ?? 1);
  const net: Network = {
    sizes,
    activation: opts.activation,
    task: opts.task,
    weights: [],
    biases: [],
  };
  initWeights(net, rng);
  return net;
}

export function initWeights(net: Network, rng: Rng): void {
  net.weights = [];
  net.biases = [];
  for (let l = 0; l < net.sizes.length - 1; l++) {
    const fanIn = net.sizes[l] ?? 1;
    const fanOut = net.sizes[l + 1] ?? 1;
    const act = layerActivation(net, l + 1);
    const std = act === "relu" ? Math.sqrt(2 / fanIn) : Math.sqrt(2 / (fanIn + fanOut));
    const w = new Float64Array(fanIn * fanOut);
    for (let k = 0; k < w.length; k++) w[k] = gaussian(rng) * std;
    net.weights.push(w);
    net.biases.push(new Float64Array(fanOut));
  }
}

export function cloneNetwork(net: Network): Network {
  return {
    sizes: net.sizes.slice(),
    activation: net.activation,
    task: net.task,
    weights: net.weights.map((w) => w.slice()),
    biases: net.biases.map((b) => b.slice()),
  };
}

export function parameterCount(net: Network): number {
  let n = 0;
  for (let l = 0; l < net.weights.length; l++) {
    n += (net.weights[l]?.length ?? 0) + (net.biases[l]?.length ?? 0);
  }
  return n;
}

/** Everything a forward pass produces, kept per layer so it can be drawn. */
export interface ForwardState {
  /** Pre-activations; z[0] is the input itself. */
  z: Float64Array[];
  /** Activations; a[0] is the input, a[last][0] the prediction. */
  a: Float64Array[];
  /** dLoss/dz per layer, filled by backward(). */
  delta: Float64Array[];
}

export function createState(net: Network): ForwardState {
  return {
    z: net.sizes.map((n) => new Float64Array(n)),
    a: net.sizes.map((n) => new Float64Array(n)),
    delta: net.sizes.map((n) => new Float64Array(n)),
  };
}

/** Reshapes a state in place when the network's layer sizes changed since it was made. */
function fitState(net: Network, s: ForwardState): ForwardState {
  let fits = s.a.length === net.sizes.length;
  for (let l = 0; fits && l < net.sizes.length; l++) fits = s.a[l]?.length === net.sizes[l];
  if (!fits) {
    const fresh = createState(net);
    s.z = fresh.z;
    s.a = fresh.a;
    s.delta = fresh.delta;
  }
  return s;
}

/**
 * Forward pass for one input. Writes every layer's pre-activation and activation into
 * `state` (reshaped in place if needed) and returns it.
 */
export function forward(
  net: Network,
  x1: number,
  x2: number,
  state: ForwardState = createState(net),
): ForwardState {
  const s = fitState(net, state);
  const a0 = s.a[0] as Float64Array;
  const z0 = s.z[0] as Float64Array;
  a0[0] = z0[0] = x1;
  a0[1] = z0[1] = x2;
  for (let l = 1; l < net.sizes.length; l++) {
    const nIn = net.sizes[l - 1] as number;
    const nOut = net.sizes[l] as number;
    const w = net.weights[l - 1] as Float64Array;
    const b = net.biases[l - 1] as Float64Array;
    const prev = s.a[l - 1] as Float64Array;
    const z = s.z[l] as Float64Array;
    const a = s.a[l] as Float64Array;
    const act = layerActivation(net, l);
    for (let j = 0; j < nOut; j++) {
      let sum = b[j] as number;
      const row = j * nIn;
      for (let i = 0; i < nIn; i++) sum += (w[row + i] as number) * (prev[i] as number);
      z[j] = sum;
      a[j] = activate(act, sum);
    }
  }
  return s;
}

export function output(state: ForwardState): number {
  return state.a[state.a.length - 1]?.[0] ?? 0;
}

export function outputLogit(state: ForwardState): number {
  return state.z[state.z.length - 1]?.[0] ?? 0;
}

export function predict(net: Network, x1: number, x2: number, state?: ForwardState): number {
  return output(forward(net, x1, x2, state));
}

/**
 * Per-sample data loss. Classification: binary cross-entropy, computed from the logit z so it
 * stays finite for confident predictions: max(z, 0) - z*y + log(1 + e^-|z|).
 * Regression: squared error (yhat - y)^2, so the mean over a set is the MSE.
 */
export function sampleLoss(task: Task, state: ForwardState, y: number): number {
  if (task === "classification") {
    const z = outputLogit(state);
    return Math.max(z, 0) - z * y + Math.log1p(Math.exp(-Math.abs(z)));
  }
  const d = output(state) - y;
  return d * d;
}

export function regularizationLoss(net: Network, kind: Regularization, rate: number): number {
  if (kind === "none" || rate === 0) return 0;
  let sum = 0;
  for (const w of net.weights) {
    for (let k = 0; k < w.length; k++) {
      const v = w[k] as number;
      sum += kind === "l2" ? 0.5 * v * v : Math.abs(v);
    }
  }
  return rate * sum;
}

export interface Gradients {
  dW: Float64Array[];
  dB: Float64Array[];
}

export function createGradients(net: Network): Gradients {
  return {
    dW: net.weights.map((w) => new Float64Array(w.length)),
    dB: net.biases.map((b) => new Float64Array(b.length)),
  };
}

export function zeroGradients(g: Gradients): void {
  for (const w of g.dW) w.fill(0);
  for (const b of g.dB) b.fill(0);
}

/**
 * Backpropagation for one sample after forward(). Adds scale * dLoss/dparam into grads.
 * The output delta is dL/dz: sigmoid + cross-entropy gives (a - y), linear + squared error
 * gives 2(a - y). Hidden deltas follow delta_l = (W_l^T delta_{l+1}) * f'(z_l).
 */
export function backward(
  net: Network,
  state: ForwardState,
  y: number,
  grads: Gradients,
  scale = 1,
): void {
  const L = net.sizes.length - 1;
  const out = output(state);
  const dOut = state.delta[L] as Float64Array;
  dOut[0] = net.task === "classification" ? out - y : 2 * (out - y);

  for (let l = L; l >= 1; l--) {
    const nIn = net.sizes[l - 1] as number;
    const nOut = net.sizes[l] as number;
    const w = net.weights[l - 1] as Float64Array;
    const dW = grads.dW[l - 1] as Float64Array;
    const dB = grads.dB[l - 1] as Float64Array;
    const delta = state.delta[l] as Float64Array;
    const prev = state.a[l - 1] as Float64Array;
    for (let j = 0; j < nOut; j++) {
      const d = (delta[j] as number) * scale;
      dB[j] = (dB[j] as number) + d;
      const row = j * nIn;
      for (let i = 0; i < nIn; i++) dW[row + i] = (dW[row + i] as number) + d * (prev[i] as number);
    }
    if (l > 1) {
      const prevDelta = state.delta[l - 1] as Float64Array;
      const prevZ = state.z[l - 1] as Float64Array;
      for (let i = 0; i < nIn; i++) {
        let sum = 0;
        for (let j = 0; j < nOut; j++) sum += (w[j * nIn + i] as number) * (delta[j] as number);
        prevDelta[i] = sum * derivative(net.activation, prevZ[i] as number, prev[i] as number);
      }
    }
  }
}

/** Adds the regularisation gradient (weights only, never biases). */
export function addRegularizationGradient(
  net: Network,
  grads: Gradients,
  kind: Regularization,
  rate: number,
): void {
  if (kind === "none" || rate === 0) return;
  for (let l = 0; l < net.weights.length; l++) {
    const w = net.weights[l] as Float64Array;
    const dW = grads.dW[l] as Float64Array;
    for (let k = 0; k < w.length; k++) {
      const v = w[k] as number;
      dW[k] = (dW[k] as number) + rate * (kind === "l2" ? v : Math.sign(v));
    }
  }
}

function clampInt(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

/**
 * Evaluates every unit of the network on a res x res grid over [-extent, extent]^2.
 * Result: grid[l][j] is a Float32Array of res*res activations for unit j of layer l, row by
 * row from the top (x2 = +extent) to the bottom, left (x1 = -extent) to right.
 */
export function activationGrid(
  net: Network,
  res: number,
  extent: number,
  reuse?: Float32Array[][],
): Float32Array[][] {
  const fits =
    reuse !== undefined &&
    reuse.length === net.sizes.length &&
    reuse.every((l, i) => l.length === net.sizes[i] && l.every((g) => g.length === res * res));
  const grid =
    fits && reuse
      ? reuse
      : net.sizes.map((n) => Array.from({ length: n }, () => new Float32Array(res * res)));
  const state = createState(net);
  for (let r = 0; r < res; r++) {
    const x2 = extent - ((r + 0.5) / res) * 2 * extent;
    for (let c = 0; c < res; c++) {
      const x1 = -extent + ((c + 0.5) / res) * 2 * extent;
      forward(net, x1, x2, state);
      const k = r * res + c;
      for (let l = 0; l < net.sizes.length; l++) {
        const a = state.a[l] as Float64Array;
        const layer = grid[l] as Float32Array[];
        for (let j = 0; j < a.length; j++) (layer[j] as Float32Array)[k] = a[j] as number;
      }
    }
  }
  return grid;
}
