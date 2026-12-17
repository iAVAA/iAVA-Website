import type { NeuralStrings } from "@/i18n/playground/neural-network";
import {
  type DatasetKind,
  EXTENT,
  generate,
  split,
  taskFor,
} from "@/lib/playground/neural-network/datasets";
import {
  type Activation,
  activationGrid,
  createNetwork,
  createState,
  type ForwardState,
  forward,
  layerActivation,
  MAX_HIDDEN_LAYERS,
  MAX_NEURONS,
  type Network,
  output,
  type Regularization,
} from "@/lib/playground/neural-network/network";
import {
  createTrainer,
  datasetLoss,
  type Sample,
  type Trainer,
  trainBatch,
} from "@/lib/playground/neural-network/train";
import { drawDiagram, type Hit, hitTest, type Layout, layoutDiagram, type Trace } from "./diagram";
import { drawMap, drawSpark, fromPx, toPx } from "./map";
import { FONT, fill, fitCanvas, fmt, paintField, type Surface, toUnit } from "./paint";

/**
 * Neural network playground: wires the pure network/training library to three canvases
 * (diagram, decision map, loss sparkline) and the controls around the stage.
 */

const RES = 64;
const POINTS = 300;
const FRAME_BUDGET_MS = 8;
const LAYER_MS = 420;
const HISTORY_MAX = 400;
const LIVE_EVERY_MS = 3000;

interface Custom {
  x1: number;
  x2: number;
  cls: 0 | 1;
}

function q<T extends Element>(scope: ParentNode, name: string): T | null {
  return scope.querySelector<T>(`[data-nn="${name}"]`);
}

export function mount(root: HTMLElement): () => void {
  let labels: NeuralStrings;
  try {
    labels = JSON.parse(root.dataset.labels ?? "") as NeuralStrings;
  } catch {
    return () => {};
  }
  const page = root.closest("section") ?? document;
  const diagramCanvas = q<HTMLCanvasElement>(root, "diagram");
  const mapCanvas = q<HTMLCanvasElement>(root, "map");
  const sparkCanvas = q<HTMLCanvasElement>(root, "spark");
  const rowButtonsEl = q<HTMLElement>(root, "row-buttons");
  const mapWrapEl = q<HTMLElement>(root, "map-wrap");
  if (!diagramCanvas || !mapCanvas || !sparkCanvas || !rowButtonsEl || !mapWrapEl) return () => {};
  const rowButtons: HTMLElement = rowButtonsEl;
  const mapWrap: HTMLElement = mapWrapEl;

  const el = {
    play: q<HTMLButtonElement>(page, "play"),
    step: q<HTMLButtonElement>(page, "step"),
    trace: q<HTMLButtonElement>(page, "trace"),
    reset: q<HTMLButtonElement>(page, "reset"),
    dataset: q<HTMLSelectElement>(page, "dataset"),
    noise: q<HTMLInputElement>(page, "noise"),
    noiseOut: q<HTMLOutputElement>(page, "noise-out"),
    ratio: q<HTMLInputElement>(page, "ratio"),
    ratioOut: q<HTMLOutputElement>(page, "ratio-out"),
    lr: q<HTMLSelectElement>(page, "lr"),
    momentum: q<HTMLSelectElement>(page, "momentum"),
    activation: q<HTMLSelectElement>(page, "activation"),
    reg: q<HTMLSelectElement>(page, "reg"),
    regRate: q<HTMLSelectElement>(page, "reg-rate"),
    layersOut: q<HTMLOutputElement>(root, "layers-out"),
    layerAdd: q<HTMLButtonElement>(root, "layer-add"),
    layerRemove: q<HTMLButtonElement>(root, "layer-remove"),
    draw: q<HTMLButtonElement>(root, "draw"),
    clear: q<HTMLButtonElement>(root, "clear"),
    classes: Array.from(root.querySelectorAll<HTMLButtonElement>('[data-nn="class"]')),
    readout: q<HTMLElement>(root, "readout"),
    mapHint: q<HTMLElement>(root, "map-hint"),
    epoch: q<HTMLElement>(root, "epoch"),
    trainLoss: q<HTMLElement>(root, "train-loss"),
    testLoss: q<HTMLElement>(root, "test-loss"),
    live: q<HTMLElement>(root, "live"),
  };

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = matchMedia("(pointer: coarse)").matches;
  const ac = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement | null,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
  ) => target?.addEventListener(type, fn, { signal: ac.signal });

  // ---------------------------------------------------------------- state
  const st = {
    kind: (el.dataset?.value ?? "circle") as DatasetKind,
    noise: Number(el.noise?.value ?? 0) / 100,
    ratio: Number(el.ratio?.value ?? 50) / 100,
    hidden: [4, 2],
    activation: (el.activation?.value ?? "tanh") as Activation,
    lr: Number(el.lr?.value ?? 0.03),
    momentum: Number(el.momentum?.value ?? 0),
    reg: (el.reg?.value ?? "none") as Regularization,
    regRate: Number(el.regRate?.value ?? 0.001),
    seedData: 1,
    seedNet: 1,
    playing: false,
    visible: true,
    drawing: false,
    drawClass: 1 as 0 | 1,
  };
  let custom: Custom[] = [];
  let generated: { train: Sample[]; test: Sample[] } = { train: [], test: [] };
  let trainAll: Sample[] = [];
  let net: Network = createNetwork({
    hidden: st.hidden,
    activation: st.activation,
    task: "classification",
  });
  let trainer: Trainer = createTrainer(net, trainerConfig());
  let grid: Float32Array[][] | undefined;
  let gridDirty = true;
  let images: HTMLCanvasElement[][] = [];
  const outputImage = document.createElement("canvas");
  const lossState: ForwardState = createState(net);
  let lossTrain = Number.NaN;
  let lossTest = Number.NaN;
  let histTrain: number[] = [];
  let histTest: number[] = [];
  let histStride = 1;
  let lastLive = 0;

  let lay: Layout = layoutDiagram(net.sizes, 300, 300);
  let diagramSurface: Surface | null = null;
  let mapSurface: Surface | null = null;
  let sparkSurface: Surface | null = null;
  let hover: Hit | null = null;
  let focus: { layer: number; index: number } | null = null;
  let showFocus = false;

  /** Point being traced through the network: from the step button or live hover. */
  let traced: {
    x1: number;
    x2: number;
    y: number | null;
    k: number | null;
    start: number;
    animate: boolean;
  } | null = null;
  let traceCursor = 0;
  const traceState: ForwardState = createState(net);

  function trainerConfig() {
    return {
      learningRate: st.lr,
      momentum: st.momentum,
      batchSize: 10,
      regularization: st.reg,
      regularizationRate: st.regRate,
    };
  }

  function customSamples(): Sample[] {
    const task = taskFor(st.kind);
    return custom.map((c) => ({
      x1: c.x1,
      x2: c.x2,
      y: task === "classification" ? c.cls : c.cls === 1 ? 1 : -1,
    }));
  }

  function rebuildTrainSet() {
    trainAll = [...generated.train, ...customSamples()];
    if (el.clear) el.clear.disabled = custom.length === 0;
  }

  function rebuildData() {
    const all = generate(st.kind, { n: POINTS, noise: st.noise, seed: st.seedData });
    generated = split(all, st.ratio, st.seedData);
    rebuildTrainSet();
  }

  function rebuildNet() {
    net = createNetwork({
      hidden: st.hidden,
      activation: st.activation,
      task: taskFor(st.kind),
      seed: st.seedNet,
    });
    trainer = createTrainer(net, trainerConfig(), st.seedNet);
    gridDirty = true;
    histTrain = [];
    histTest = [];
    histStride = 1;
    hover = null;
    if (
      focus &&
      (focus.layer >= net.sizes.length || focus.index >= (net.sizes[focus.layer] ?? 0))
    ) {
      focus = null;
    }
    images = net.sizes.map((n, l) => {
      const prev = images[l] ?? [];
      return Array.from({ length: n }, (_, i) => prev[i] ?? document.createElement("canvas"));
    });
    buildRowButtons();
    measureLoss();
    pushHistory();
    syncStructureControls();
  }

  function measureLoss() {
    lossTrain = datasetLoss(net, trainAll, lossState);
    lossTest = datasetLoss(net, generated.test, lossState);
  }

  function pushHistory() {
    if (trainer.epoch % histStride !== 0) return;
    histTrain.push(lossTrain);
    histTest.push(lossTest);
    if (histTrain.length > HISTORY_MAX) {
      histTrain = histTrain.filter((_, i) => i % 2 === 0);
      histTest = histTest.filter((_, i) => i % 2 === 0);
      histStride *= 2;
    }
  }

  function onEpoch() {
    measureLoss();
    pushHistory();
    const now = performance.now();
    if (now - lastLive > LIVE_EVERY_MS) announce();
  }

  function announce() {
    lastLive = performance.now();
    if (el.live) {
      el.live.textContent = fill(labels.live, {
        epoch: trainer.epoch,
        train: fmt(lossTrain),
        test: fmt(lossTest),
      });
    }
  }

  // ---------------------------------------------------------------- loop
  let raf = 0;
  const active = () => st.visible && !document.hidden;
  const wake = () => {
    if (!raf && active()) raf = requestAnimationFrame(frame);
  };

  function traceAnimating(now: number) {
    return traced?.animate === true && now - traced.start < (net.sizes.length - 1) * LAYER_MS;
  }

  function frame(now: number) {
    raf = 0;
    if (!active()) return;
    if (st.playing && trainAll.length > 0) {
      const t0 = performance.now();
      gridDirty = true;
      while (performance.now() - t0 < FRAME_BUDGET_MS) {
        if (trainBatch(trainer, trainAll)) {
          onEpoch();
          break;
        }
      }
    }
    render(now);
    if (st.playing || traceAnimating(now)) wake();
  }

  function refreshImages() {
    grid = activationGrid(net, RES, EXTENT, grid);
    for (let l = 0; l < net.sizes.length; l++) {
      const kind = l === 0 ? "input" : layerActivation(net, l);
      for (let i = 0; i < (net.sizes[l] ?? 0); i++) {
        const values = grid[l]?.[i];
        const img = images[l]?.[i];
        if (values && img) paintField(img, values, RES, (v) => toUnit(kind, v, EXTENT));
      }
    }
    const out = grid[net.sizes.length - 1]?.[0];
    if (out) {
      const map =
        net.task === "classification"
          ? (v: number) => 2 * v - 1
          : (v: number) => Math.max(-1, Math.min(1, v));
      paintField(outputImage, out, RES, map, 0.78);
    }
    gridDirty = false;
  }

  function currentTrace(now: number): Trace | null {
    if (!traced) return null;
    forward(net, traced.x1, traced.x2, traceState);
    const L = net.sizes.length - 1;
    const progress = traced.animate ? Math.min(L, (now - traced.start) / LAYER_MS) : L;
    return { state: traceState, progress, animate: traced.animate && !reduced };
  }

  function render(now = performance.now()) {
    if (gridDirty) refreshImages();
    const trace = currentTrace(now);
    if (diagramSurface) {
      const rowNames = net.sizes.map((_, l) => layerName(l));
      const { ctx } = diagramSurface;
      ctx.font = `500 12px ${FONT}`;
      const labelW = Math.max(...rowNames.map((n) => ctx.measureText(n).width)) + 12;
      lay = layoutDiagram(net.sizes, diagramSurface.w, diagramSurface.h, labelW);
      placeRowButtons();
      drawDiagram(diagramSurface, {
        net,
        lay,
        images,
        rowNames,
        inputNames: [fill(labels.inputName, { n: 1 }), fill(labels.inputName, { n: 2 })],
        hover,
        focus,
        showFocus,
        trace,
      });
    }
    if (mapSurface) {
      drawMap(mapSurface, {
        extent: EXTENT,
        task: net.task,
        output: outputImage.width > 0 ? outputImage : null,
        train: trainAll,
        test: generated.test,
        marker: traced,
        coarse,
      });
    }
    if (sparkSurface) drawSpark(sparkSurface, histTrain, histTest);
    updateText(trace);
  }

  function setText(node: HTMLElement | null, text: string) {
    if (node && node.textContent !== text) node.textContent = text;
  }

  function updateText(trace: Trace | null) {
    setText(el.epoch, String(trainer.epoch));
    setText(el.trainLoss, fmt(lossTrain));
    setText(el.testLoss, fmt(lossTest));
    setText(el.readout, readoutText());
    let hint: string = coarse ? labels.mapHintTouch : labels.mapHint;
    if (trace && traced) {
      const out = fmt(output(trace.state), 3);
      hint =
        traced.k !== null && traced.y !== null
          ? fill(labels.sampleInfo, {
              k: traced.k + 1,
              x1: fmt(traced.x1, 2),
              x2: fmt(traced.x2, 2),
              y: net.task === "classification" ? String(traced.y) : fmt(traced.y, 2),
              out,
            })
          : fill(labels.traceInfo, { x1: fmt(traced.x1, 2), x2: fmt(traced.x2, 2), out });
    } else if (trainAll.length === 0) hint = labels.emptyHint;
    else if (st.drawing) hint = labels.drawHint;
    setText(el.mapHint, hint);
  }

  function layerName(l: number) {
    if (l === 0) return labels.input;
    if (l === net.sizes.length - 1) return labels.output;
    return fill(labels.hidden, { n: l });
  }

  function readoutText(): string {
    const target: Hit | null =
      hover ??
      (focus && showFocus ? { kind: "neuron", layer: focus.layer, index: focus.index } : null);
    if (!target) return labels.hint;
    if (target.kind === "weight") {
      const nIn = net.sizes[target.layer] ?? 0;
      const w = net.weights[target.layer]?.[target.to * nIn + target.from] ?? 0;
      return fill(labels.weightInfo, {
        from: layerName(target.layer),
        i: target.from + 1,
        to: layerName(target.layer + 1),
        j: target.to + 1,
        w: fmt(w, 4),
      });
    }
    if (target.layer === 0) {
      return fill(labels.inputInfo, {
        n: target.index + 1,
        axis: target.index === 0 ? labels.axisH : labels.axisV,
      });
    }
    const nIn = net.sizes[target.layer - 1] ?? 0;
    const w = net.weights[target.layer - 1];
    const incoming = Array.from({ length: nIn }, (_, i) =>
      fmt(w?.[target.index * nIn + i] ?? 0, 3),
    );
    return fill(labels.neuronInfo, {
      layer: layerName(target.layer),
      n: target.index + 1,
      bias: fmt(net.biases[target.layer - 1]?.[target.index] ?? 0, 4),
      weights: incoming.join(", "),
    });
  }

  // ---------------------------------------------------------------- structure controls
  function buildRowButtons() {
    rowButtons.replaceChildren();
    for (let h = 0; h < st.hidden.length; h++) {
      const box = document.createElement("div");
      box.className = "nn-row-ctl";
      box.dataset.row = String(h + 1);
      const n = st.hidden[h] ?? 1;
      for (const [sign, label, icon] of [
        [-1, labels.removeNeuron, "M5 12h14"],
        [1, labels.addNeuron, "M5 12h14M12 5v14"],
      ] as const) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "nn-row-btn";
        b.setAttribute("aria-label", fill(label, { n: h + 1 }));
        b.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="${icon}"/></svg>`;
        b.disabled = sign < 0 ? n <= 1 : n >= MAX_NEURONS;
        b.addEventListener(
          "click",
          () => {
            const cur = st.hidden[h] ?? 1;
            st.hidden[h] = Math.max(1, Math.min(MAX_NEURONS, cur + sign));
            const focusLabel = b.getAttribute("aria-label");
            structureChanged();
            // Keep keyboard focus on the same control after the rebuild.
            const again = Array.from(rowButtons.querySelectorAll("button")).find(
              (x) => x.getAttribute("aria-label") === focusLabel && !x.disabled,
            );
            again?.focus();
          },
          { signal: ac.signal },
        );
        box.append(b);
      }
      rowButtons.append(box);
    }
  }

  function placeRowButtons() {
    for (const box of Array.from(rowButtons.children) as HTMLElement[]) {
      const row = lay.rows[Number(box.dataset.row)];
      if (row) box.style.top = `${row.y}px`;
    }
  }

  function syncStructureControls() {
    if (el.layersOut) el.layersOut.textContent = String(st.hidden.length);
    if (el.layerAdd) el.layerAdd.disabled = st.hidden.length >= MAX_HIDDEN_LAYERS;
    if (el.layerRemove) el.layerRemove.disabled = st.hidden.length === 0;
  }

  function structureChanged() {
    rebuildNet();
    requestRender();
  }

  // ---------------------------------------------------------------- actions
  function requestRender() {
    if (raf) return;
    if (active()) raf = requestAnimationFrame(frame);
  }

  function setPlaying(on: boolean) {
    st.playing = on;
    el.play?.setAttribute("aria-pressed", String(on));
    if (on) {
      if (traced?.k !== null) traced = null;
      wake();
    } else {
      announce();
    }
  }

  function stepEpoch() {
    setPlaying(false);
    if (trainAll.length === 0) return;
    const target = trainer.epoch + 1;
    while (trainer.epoch < target) trainBatch(trainer, trainAll);
    onEpoch();
    announce();
    gridDirty = true;
    requestRender();
  }

  function stepThrough() {
    setPlaying(false);
    const pool = trainAll.length > 0 ? trainAll : generated.test;
    if (pool.length === 0) return;
    const k = traceCursor % pool.length;
    traceCursor = k + 1;
    const p = pool[k];
    if (!p) return;
    traced = { x1: p.x1, x2: p.x2, y: p.y, k, start: performance.now(), animate: !reduced };
    requestRender();
    if (el.live) {
      forward(net, p.x1, p.x2, traceState);
      el.live.textContent = fill(labels.sampleInfo, {
        k: k + 1,
        x1: fmt(p.x1, 2),
        x2: fmt(p.x2, 2),
        y: net.task === "classification" ? String(p.y) : fmt(p.y, 2),
        out: fmt(output(traceState), 3),
      });
    }
  }

  function dataChanged() {
    rebuildData();
    rebuildNet();
    traced = null;
    traceCursor = 0;
    requestRender();
  }

  function setDrawing(on: boolean) {
    st.drawing = on;
    el.draw?.setAttribute("aria-pressed", String(on));
    mapWrap.dataset.drawing = String(on);
    requestRender();
  }

  on(el.play, "click", () => setPlaying(!st.playing));
  on(el.step, "click", stepEpoch);
  on(el.trace, "click", stepThrough);
  on(el.reset, "click", () => {
    st.seedNet++;
    rebuildNet();
    traced = null;
    announce();
    requestRender();
  });
  on(el.dataset, "change", () => {
    st.kind = (el.dataset?.value ?? "circle") as DatasetKind;
    if (st.kind === "custom") setDrawing(true);
    dataChanged();
  });
  on(el.noise, "input", () => {
    st.noise = Number(el.noise?.value ?? 0) / 100;
    if (el.noiseOut) el.noiseOut.textContent = `${Math.round(st.noise * 100)}%`;
    dataChanged();
  });
  on(el.ratio, "input", () => {
    st.ratio = Number(el.ratio?.value ?? 50) / 100;
    if (el.ratioOut) el.ratioOut.textContent = `${Math.round(st.ratio * 100)}%`;
    dataChanged();
  });
  on(el.lr, "change", () => {
    st.lr = Number(el.lr?.value ?? 0.03);
    trainer.config.learningRate = st.lr;
  });
  on(el.momentum, "change", () => {
    st.momentum = Number(el.momentum?.value ?? 0);
    trainer.config.momentum = st.momentum;
  });
  on(el.reg, "change", () => {
    st.reg = (el.reg?.value ?? "none") as Regularization;
    trainer.config.regularization = st.reg;
    if (el.regRate) el.regRate.disabled = st.reg === "none";
  });
  on(el.regRate, "change", () => {
    st.regRate = Number(el.regRate?.value ?? 0.001);
    trainer.config.regularizationRate = st.regRate;
  });
  on(el.activation, "change", () => {
    st.activation = (el.activation?.value ?? "tanh") as Activation;
    structureChanged();
  });
  on(el.layerAdd, "click", () => {
    if (st.hidden.length >= MAX_HIDDEN_LAYERS) return;
    st.hidden.push(Math.min(MAX_NEURONS, st.hidden[st.hidden.length - 1] ?? 4));
    structureChanged();
  });
  on(el.layerRemove, "click", () => {
    st.hidden.pop();
    structureChanged();
  });
  on(el.draw, "click", () => setDrawing(!st.drawing));
  for (const b of el.classes) {
    on(b, "click", () => {
      st.drawClass = b.dataset.class === "0" ? 0 : 1;
      for (const x of el.classes) x.setAttribute("aria-pressed", String(x === b));
    });
  }
  on(el.clear, "click", () => {
    custom = [];
    rebuildTrainSet();
    measureLoss();
    traced = null;
    requestRender();
  });

  // ---------------------------------------------------------------- diagram input
  function diagramPoint(e: PointerEvent): [number, number] {
    const r = diagramCanvas?.getBoundingClientRect();
    return r ? [e.clientX - r.left, e.clientY - r.top] : [0, 0];
  }
  function sameHit(a: Hit | null, b: Hit | null) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  on(diagramCanvas, "pointermove", (e) => {
    const [x, y] = diagramPoint(e);
    const h = hitTest(lay, x, y, e.pointerType !== "mouse");
    if (!sameHit(h, hover)) {
      hover = h;
      requestRender();
    }
  });
  on(diagramCanvas, "pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    const [x, y] = diagramPoint(e);
    hover = hitTest(lay, x, y, true);
    requestRender();
  });
  on(diagramCanvas, "pointerleave", (e) => {
    if (e.pointerType !== "mouse") return;
    hover = null;
    requestRender();
  });
  on(diagramCanvas, "focus", () => {
    showFocus = diagramCanvas.matches(":focus-visible");
    if (showFocus && !focus) focus = { layer: 0, index: 0 };
    requestRender();
  });
  on(diagramCanvas, "blur", () => {
    showFocus = false;
    requestRender();
  });
  on(diagramCanvas, "keydown", (e) => {
    const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    showFocus = true;
    const f = focus ?? { layer: 0, index: 0 };
    let { layer, index } = f;
    const last = net.sizes.length - 1;
    if (e.key === "ArrowUp") layer = Math.max(0, layer - 1);
    if (e.key === "ArrowDown") layer = Math.min(last, layer + 1);
    if (e.key === "Home") index = 0;
    if (e.key === "End") index = (net.sizes[layer] ?? 1) - 1;
    const n = net.sizes[layer] ?? 1;
    if (e.key === "ArrowLeft") index = Math.max(0, index - 1);
    if (e.key === "ArrowRight") index = Math.min(n - 1, index + 1);
    index = Math.min(index, n - 1);
    focus = { layer, index };
    hover = null;
    requestRender();
  });

  // ---------------------------------------------------------------- map input
  function mapPoint(e: PointerEvent): [number, number] | null {
    if (!mapSurface) return null;
    const r = mapCanvas?.getBoundingClientRect();
    if (!r) return null;
    const [x1, x2] = fromPx(mapSurface, EXTENT, e.clientX - r.left, e.clientY - r.top);
    return [Math.max(-EXTENT, Math.min(EXTENT, x1)), Math.max(-EXTENT, Math.min(EXTENT, x2))];
  }

  function traceAt(e: PointerEvent) {
    const p = mapPoint(e);
    if (!p || !mapSurface) return;
    const r = mapCanvas?.getBoundingClientRect();
    const px = e.clientX - (r?.left ?? 0);
    const py = e.clientY - (r?.top ?? 0);
    // Snap to a nearby data point so its label shows too.
    let best: { s: Sample; k: number } | null = null;
    let bestD = e.pointerType === "mouse" ? 10 : 18;
    trainAll.forEach((s, k) => {
      if (!mapSurface) return;
      const [sx, sy] = toPx(mapSurface, EXTENT, s.x1, s.x2);
      const d = Math.hypot(sx - px, sy - py);
      if (d < bestD) {
        bestD = d;
        best = { s, k };
      }
    });
    const hit = best as { s: Sample; k: number } | null;
    traced = hit
      ? { x1: hit.s.x1, x2: hit.s.x2, y: hit.s.y, k: hit.k, start: 0, animate: false }
      : { x1: p[0], x2: p[1], y: null, k: null, start: 0, animate: false };
    requestRender();
  }

  on(mapCanvas, "pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    traceAt(e);
  });
  on(mapCanvas, "pointerleave", (e) => {
    if (e.pointerType !== "mouse" || traced?.animate) return;
    traced = null;
    requestRender();
  });
  on(mapCanvas, "pointerdown", (e) => {
    if (!st.drawing) {
      if (e.pointerType !== "mouse") traceAt(e);
      return;
    }
    const p = mapPoint(e);
    if (!p) return;
    custom.push({ x1: p[0], x2: p[1], cls: st.drawClass });
    rebuildTrainSet();
    measureLoss();
    requestRender();
  });

  // ---------------------------------------------------------------- sizing and visibility
  function resize() {
    diagramSurface = diagramCanvas ? fitCanvas(diagramCanvas) : null;
    mapSurface = mapCanvas ? fitCanvas(mapCanvas) : null;
    sparkSurface = sparkCanvas ? fitCanvas(sparkCanvas) : null;
    requestRender();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(diagramCanvas);
  ro.observe(mapCanvas);
  ro.observe(sparkCanvas);

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) st.visible = entry.isIntersecting;
    if (active()) {
      if (st.playing) wake();
      else requestRender();
    }
  });
  io.observe(root);
  const onVisibility = () => {
    if (active() && st.playing) wake();
  };
  document.addEventListener("visibilitychange", onVisibility, { signal: ac.signal });

  // ---------------------------------------------------------------- start
  if (el.regRate) el.regRate.disabled = st.reg === "none";
  rebuildData();
  rebuildNet();
  resize();
  announce();

  return () => {
    ac.abort();
    cancelAnimationFrame(raf);
    raf = 0;
    ro.disconnect();
    io.disconnect();
    rowButtons.replaceChildren();
    st.playing = false;
  };
}
