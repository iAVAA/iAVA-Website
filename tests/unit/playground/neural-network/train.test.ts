import { describe, expect, it } from "vitest";
import { generate, split } from "@/lib/playground/neural-network/datasets";
import { createNetwork } from "@/lib/playground/neural-network/network";
import {
  accuracy,
  createTrainer,
  DEFAULT_CONFIG,
  datasetLoss,
  trainBatch,
  trainEpoch,
} from "@/lib/playground/neural-network/train";

describe("training", () => {
  it("learns XOR to over 95% test accuracy within 150 epochs (fixed seed)", () => {
    const data = generate("xor", { n: 400, noise: 0, seed: 1 });
    const { train, test } = split(data, 0.5, 1);
    const net = createNetwork({
      hidden: [4, 4],
      activation: "tanh",
      task: "classification",
      seed: 1,
    });
    const t = createTrainer(net, { ...DEFAULT_CONFIG, learningRate: 0.03 }, 1);
    for (let e = 0; e < 150; e++) trainEpoch(t, train);
    expect(t.epoch).toBe(150);
    expect(accuracy(net, train)).toBeGreaterThan(0.95);
    expect(accuracy(net, test)).toBeGreaterThan(0.95);
  });

  it("decreases train and test loss on the circle with ReLU", () => {
    const { train, test } = split(generate("circle", { n: 300, noise: 0.05, seed: 2 }), 0.6, 2);
    const net = createNetwork({
      hidden: [6, 6],
      activation: "relu",
      task: "classification",
      seed: 2,
    });
    const t = createTrainer(net, { ...DEFAULT_CONFIG, learningRate: 0.03 }, 2);
    const train0 = datasetLoss(net, train);
    const test0 = datasetLoss(net, test);
    for (let e = 0; e < 100; e++) trainEpoch(t, train);
    expect(datasetLoss(net, train)).toBeLessThan(train0 * 0.3);
    expect(datasetLoss(net, test)).toBeLessThan(test0 * 0.3);
  });

  it("fits the regression plane with a linear output", () => {
    const { train, test } = split(generate("plane", { n: 200, noise: 0, seed: 3 }), 0.5, 3);
    const net = createNetwork({ hidden: [3], activation: "tanh", task: "regression", seed: 3 });
    const t = createTrainer(net, { ...DEFAULT_CONFIG, learningRate: 0.01 }, 3);
    for (let e = 0; e < 200; e++) trainEpoch(t, train);
    expect(datasetLoss(net, test)).toBeLessThan(0.01);
  });

  it("momentum speeds up learning on the same budget", () => {
    const { train } = split(generate("gaussians", { n: 200, noise: 0.1, seed: 4 }), 0.5, 4);
    const run = (momentum: number) => {
      const net = createNetwork({
        hidden: [2],
        activation: "tanh",
        task: "classification",
        seed: 4,
      });
      const t = createTrainer(net, { ...DEFAULT_CONFIG, learningRate: 0.003, momentum }, 4);
      for (let e = 0; e < 5; e++) trainEpoch(t, train);
      return datasetLoss(net, train);
    };
    expect(run(0.9)).toBeLessThan(run(0));
  });

  it("L2 regularisation shrinks the weights", () => {
    const { train } = split(generate("gaussians", { n: 200, noise: 0, seed: 5 }), 0.5, 5);
    const norm = (rate: number) => {
      const net = createNetwork({
        hidden: [4],
        activation: "tanh",
        task: "classification",
        seed: 5,
      });
      const t = createTrainer(
        net,
        { ...DEFAULT_CONFIG, learningRate: 0.1, regularization: "l2", regularizationRate: rate },
        5,
      );
      for (let e = 0; e < 50; e++) trainEpoch(t, train);
      return net.weights.reduce((s, w) => s + w.reduce((a, v) => a + v * v, 0), 0);
    };
    expect(norm(0.03)).toBeLessThan(norm(0) * 0.5);
  });

  it("counts epochs over mini-batches, including a short last batch", () => {
    const { train } = split(generate("xor", { n: 100, noise: 0, seed: 6 }), 0.5, 6);
    expect(train.length).toBe(50);
    const net = createNetwork({ hidden: [2], activation: "tanh", task: "classification", seed: 6 });
    const t = createTrainer(net, { ...DEFAULT_CONFIG, batchSize: 15 }, 6);
    const ends: boolean[] = [];
    for (let i = 0; i < 8; i++) ends.push(trainBatch(t, train));
    expect(ends).toEqual([false, false, false, true, false, false, false, true]);
    expect(t.epoch).toBe(2);
  });

  it("is deterministic for a fixed seed", () => {
    const run = () => {
      const { train } = split(generate("spiral", { n: 200, noise: 0.2, seed: 8 }), 0.5, 8);
      const net = createNetwork({
        hidden: [8, 8],
        activation: "tanh",
        task: "classification",
        seed: 8,
      });
      const t = createTrainer(net, { ...DEFAULT_CONFIG, momentum: 0.5 }, 8);
      for (let e = 0; e < 10; e++) trainEpoch(t, train);
      return net.weights.map((w) => Array.from(w));
    };
    expect(run()).toEqual(run());
  });

  it("reports NaN loss for an empty set and does nothing when training on one", () => {
    const net = createNetwork({ hidden: [2], activation: "tanh", task: "classification" });
    expect(datasetLoss(net, [])).toBeNaN();
    const t = createTrainer(net, DEFAULT_CONFIG);
    expect(trainBatch(t, [])).toBe(false);
    expect(t.epoch).toBe(0);
  });
});
