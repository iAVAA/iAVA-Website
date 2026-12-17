import { describe, expect, it } from "vitest";
import {
  ACTIVATIONS,
  type Activation,
  activate,
  activationGrid,
  cloneNetwork,
  createGradients,
  createNetwork,
  createState,
  derivative,
  forward,
  type Network,
  parameterCount,
  predict,
  type Regularization,
  sampleLoss,
  type Task,
} from "@/lib/playground/neural-network/network";
import { mulberry32 } from "@/lib/playground/neural-network/rng";
import { batchGradient, batchObjective, type Sample } from "@/lib/playground/neural-network/train";

function randomSamples(task: Task, n: number, seed: number): Sample[] {
  const rng = mulberry32(seed);
  return Array.from({ length: n }, () => {
    const x1 = rng() * 4 - 2;
    const x2 = rng() * 4 - 2;
    const y = task === "classification" ? (rng() < 0.5 ? 0 : 1) : rng() * 2 - 1;
    return { x1, x2, y };
  });
}

/**
 * Compares every analytic partial derivative with a central finite difference
 * (J(p + h) - J(p - h)) / 2h and returns the largest relative error.
 */
function gradientCheck(net: Network, samples: Sample[], reg: Regularization, rate: number) {
  const idx = samples.map((_, i) => i);
  const grads = createGradients(net);
  batchGradient(net, samples, idx, grads, createState(net), reg, rate);
  const h = 1e-5;
  let worst = 0;
  let checked = 0;
  const check = (params: Float64Array, analytic: Float64Array) => {
    for (let k = 0; k < params.length; k++) {
      const orig = params[k] as number;
      params[k] = orig + h;
      const plus = batchObjective(net, samples, idx, reg, rate);
      params[k] = orig - h;
      const minus = batchObjective(net, samples, idx, reg, rate);
      params[k] = orig;
      const numeric = (plus - minus) / (2 * h);
      const a = analytic[k] as number;
      const denom = Math.max(Math.abs(a) + Math.abs(numeric), 1e-7);
      worst = Math.max(worst, Math.abs(a - numeric) / denom);
      checked++;
    }
  };
  for (let l = 0; l < net.weights.length; l++) {
    check(net.weights[l] as Float64Array, grads.dW[l] as Float64Array);
    check(net.biases[l] as Float64Array, grads.dB[l] as Float64Array);
  }
  return { worst, checked };
}

describe("activations", () => {
  it("computes the textbook values", () => {
    expect(activate("tanh", 0.5)).toBeCloseTo(Math.tanh(0.5), 15);
    expect(activate("relu", -2)).toBe(0);
    expect(activate("relu", 3)).toBe(3);
    expect(activate("sigmoid", 0)).toBe(0.5);
    expect(activate("linear", -1.25)).toBe(-1.25);
  });

  it("keeps the sigmoid finite and symmetric for large inputs", () => {
    expect(activate("sigmoid", 800)).toBe(1);
    expect(activate("sigmoid", -800)).toBe(0);
    expect(activate("sigmoid", 3) + activate("sigmoid", -3)).toBeCloseTo(1, 15);
  });

  it.each(ACTIVATIONS)("derivative of %s matches a finite difference", (act: Activation) => {
    for (const z of [-2.3, -0.7, 0.4, 1.9]) {
      const h = 1e-6;
      const numeric = (activate(act, z + h) - activate(act, z - h)) / (2 * h);
      expect(derivative(act, z, activate(act, z))).toBeCloseTo(numeric, 8);
    }
  });
});

describe("network structure", () => {
  it("builds layer sizes and parameter counts", () => {
    const net = createNetwork({ hidden: [4, 3], activation: "tanh", task: "classification" });
    expect(net.sizes).toEqual([2, 4, 3, 1]);
    expect(net.weights.map((w) => w.length)).toEqual([8, 12, 3]);
    expect(parameterCount(net)).toBe(8 + 4 + 12 + 3 + 3 + 1);
  });

  it("clamps layers and neurons to the playground limits", () => {
    const net = createNetwork({
      hidden: [12, 0, 3, 3, 3, 3],
      activation: "relu",
      task: "regression",
    });
    expect(net.sizes).toEqual([2, 8, 1, 3, 3, 1]);
  });

  it("supports a network with no hidden layers (logistic regression)", () => {
    const net = createNetwork({ hidden: [], activation: "tanh", task: "classification" });
    net.weights[0]?.set([2, -1]);
    net.biases[0]?.set([0.5]);
    expect(predict(net, 1, 3)).toBeCloseTo(1 / (1 + Math.exp(-(2 - 3 + 0.5))), 15);
  });

  it("uses Xavier spread for tanh and He spread for ReLU", () => {
    const std = (act: Activation) => {
      const net = createNetwork({
        hidden: [8, 8, 8, 8],
        activation: act,
        task: "regression",
        seed: 3,
      });
      // Hidden-to-hidden layers have fanIn = fanOut = 8.
      const all = [net.weights[1], net.weights[2], net.weights[3]].flatMap((w) =>
        Array.from(w ?? []),
      );
      const mean = all.reduce((s, v) => s + v, 0) / all.length;
      return Math.sqrt(all.reduce((s, v) => s + (v - mean) ** 2, 0) / all.length);
    };
    expect(std("tanh")).toBeGreaterThan(Math.sqrt(2 / 16) * 0.8);
    expect(std("tanh")).toBeLessThan(Math.sqrt(2 / 16) * 1.2);
    expect(std("relu")).toBeGreaterThan(Math.sqrt(2 / 8) * 0.8);
    expect(std("relu")).toBeLessThan(Math.sqrt(2 / 8) * 1.2);
  });

  it("keeps pre-activations and activations for every layer", () => {
    const net = createNetwork({ hidden: [3], activation: "relu", task: "regression", seed: 2 });
    const s = forward(net, 0.3, -1.2);
    for (let j = 0; j < 3; j++) {
      const w = net.weights[0] as Float64Array;
      const z = (w[j * 2] as number) * 0.3 + (w[j * 2 + 1] as number) * -1.2;
      expect(s.z[1]?.[j]).toBeCloseTo(z, 15);
      expect(s.a[1]?.[j]).toBe(Math.max(0, z));
    }
    expect(s.a[0]).toEqual(new Float64Array([0.3, -1.2]));
  });

  it("computes cross-entropy stably from the logit", () => {
    const net = createNetwork({ hidden: [], activation: "tanh", task: "classification" });
    net.weights[0]?.set([100, 0]);
    const s = forward(net, 10, 0); // logit 1000
    expect(sampleLoss("classification", s, 1)).toBeCloseTo(0, 12);
    expect(sampleLoss("classification", s, 0)).toBeCloseTo(1000, 9);
    net.weights[0]?.set([0, 0]);
    forward(net, 1, 1, s);
    expect(sampleLoss("classification", s, 1)).toBeCloseTo(Math.LN2, 15);
  });

  it("evaluates a full activation grid in the right orientation", () => {
    const net = createNetwork({ hidden: [], activation: "tanh", task: "regression" });
    net.weights[0]?.set([1, 0]);
    const g = activationGrid(net, 4, 6);
    const out = g[1]?.[0] as Float32Array;
    expect(out[0]).toBeCloseTo(-4.5, 5); // left column
    expect(out[3]).toBeCloseTo(4.5, 5); // right column
    const x2 = g[0]?.[1] as Float32Array;
    expect(x2[0]).toBeCloseTo(4.5, 5); // top row
    expect(x2[12]).toBeCloseTo(-4.5, 5); // bottom row
    expect(activationGrid(net, 4, 6, g)).toBe(g);
  });
});

describe("backpropagation gradient check", () => {
  const cases: [Activation, Task, Regularization][] = [];
  for (const act of ACTIVATIONS) {
    cases.push([act, "classification", "none"]);
    cases.push([act, "regression", "none"]);
  }
  cases.push(["tanh", "classification", "l2"], ["sigmoid", "regression", "l1"]);

  it.each(cases)("%s hidden units, %s, %s regularisation", (act, task, reg) => {
    const net = createNetwork({ hidden: [5, 4, 3], activation: act, task, seed: 11 });
    // Small non-zero biases so ReLU units sit away from their kink at z = 0.
    const rng = mulberry32(5);
    for (const b of net.biases) for (let k = 0; k < b.length; k++) b[k] = rng() * 0.4 - 0.2;
    const { worst, checked } = gradientCheck(net, randomSamples(task, 12, 9), reg, 0.01);
    expect(checked).toBe(10 + 5 + 20 + 4 + 12 + 3 + 3 + 1);
    expect(worst).toBeLessThan(1e-4);
  });

  it("leaves the network untouched while checking", () => {
    const net = createNetwork({ hidden: [3], activation: "tanh", task: "classification", seed: 4 });
    const before = cloneNetwork(net);
    gradientCheck(net, randomSamples("classification", 5, 1), "none", 0);
    expect(net.weights).toEqual(before.weights);
    expect(net.biases).toEqual(before.biases);
  });
});

describe("forward state reuse", () => {
  it("reshapes a state made for another architecture in place", () => {
    const small = createNetwork({
      hidden: [2],
      activation: "tanh",
      task: "classification",
      seed: 1,
    });
    const big = createNetwork({
      hidden: [5, 3],
      activation: "tanh",
      task: "classification",
      seed: 1,
    });
    const s = createState(small);
    const out = forward(big, 0.5, -0.5, s);
    expect(out).toBe(s);
    expect(s.a.map((a) => a.length)).toEqual([2, 5, 3, 1]);
    expect(s.a[3]?.[0]).toBeCloseTo(predict(big, 0.5, -0.5), 15);
  });
});
