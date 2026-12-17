/** Pure logic for "Stack the stack". Layers slide along x or z; dropping trims the overhang. */

export interface Layer {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface StackState {
  layers: Layer[];
  /** The sliding layer. */
  moving: Layer;
  axis: "x" | "z";
  over: boolean;
  perfectStreak: number;
}

export const BASE = 3;
const PERFECT = 0.08;
export const SPAWN = 4.5;

export function createStack(): StackState {
  const base: Layer = { x: 0, z: 0, w: BASE, d: BASE };
  return {
    layers: [base],
    moving: { ...base, x: -SPAWN },
    axis: "x",
    over: false,
    perfectStreak: 0,
  };
}

/** Position of the sliding layer at time t (seconds since it spawned), ping-pong. */
export function slide(t: number, speed: number): number {
  const span = SPAWN * 2;
  const p = (t * speed) % (span * 2);
  return p < span ? -SPAWN + p : SPAWN - (p - span);
}

export function speedFor(height: number): number {
  return 4 + Math.min(height, 30) * 0.18;
}

export interface DropResult {
  state: StackState;
  placed: Layer | null;
  /** The piece that fell off, for the falling animation. */
  chunk: Layer | null;
  perfect: boolean;
}

export function drop(state: StackState): DropResult {
  if (state.over) return { state, placed: null, chunk: null, perfect: false };
  const top = state.layers[state.layers.length - 1] as Layer;
  const m = state.moving;
  const key = state.axis;
  const size = key === "x" ? "w" : "d";
  let delta = m[key] - top[key];
  const overlap = top[size] - Math.abs(delta);

  if (overlap <= 0) {
    return { state: { ...state, over: true }, placed: null, chunk: { ...m }, perfect: false };
  }

  let perfect = false;
  if (Math.abs(delta) < PERFECT) {
    delta = 0;
    perfect = true;
  }

  const placed: Layer = {
    ...m,
    [size]: perfect ? top[size] : overlap,
    [key]: top[key] + delta / 2,
  };
  let chunk: Layer | null = null;
  if (!perfect) {
    const cut = m[size] - overlap;
    const sign = Math.sign(delta);
    chunk = { ...m, [size]: cut, [key]: placed[key] + sign * (overlap / 2 + cut / 2) };
  }

  const axis = key === "x" ? "z" : "x";
  const moving: Layer = { ...placed, [axis]: -SPAWN };
  return {
    state: {
      layers: [...state.layers, placed],
      moving,
      axis,
      over: false,
      perfectStreak: perfect ? state.perfectStreak + 1 : 0,
    },
    placed,
    chunk,
    perfect,
  };
}

export function score(state: StackState): number {
  return state.layers.length - 1;
}

export const STACK_LABELS = [
  "C",
  "C++",
  "Java",
  "Python",
  "SQL",
  "JavaScript",
  "Dart",
  "Flutter",
  "Node.js",
  "Docker",
  "FastAPI",
  "React",
  "three.js",
  "PyTorch",
  "LangGraph",
  "ROS",
  "Astro",
  "TypeScript",
] as const;
