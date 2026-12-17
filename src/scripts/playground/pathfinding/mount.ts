import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  Color,
  CurvePath,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineCurve3,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
  Scene,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  type Cell,
  type Connectivity,
  createGrid,
  type Grid,
  type HeuristicId,
  index,
  isAdmissible,
} from "@/lib/playground/pathfinding/grid";
import { generateMaze } from "@/lib/playground/pathfinding/maze";
import {
  ALGORITHMS,
  type AlgorithmId,
  benchmark,
  createSearch,
  type RaceRow,
  race,
  type Search,
  type SolveResult,
  usesHeuristic,
} from "@/lib/playground/pathfinding/search";

/**
 * "Pathfinding in 3D": a voxel volume rendered with three.js. Walls, explored nodes and the
 * frontier are InstancedMeshes, so a full Dijkstra flood (every cell) is still one draw call
 * per layer of meaning. The searches themselves live in src/lib and are stepped from here.
 */

interface Labels {
  locale: string;
  algorithms: Record<AlgorithmId, string>;
  run: string;
  stop: string;
  cost: string;
  expanded: string;
  frontier: string;
  time: string;
  ms: string;
  noPath: string;
  searching: string;
  ready: string;
  done: string;
  doneNone: string;
  raced: string;
  inadmissible: string;
  noWebgl: string;
  best: string;
  none: string;
  hintOrbit: string;
  hintEdit: string;
}

const W = 24;
const H = 10;
const D = 24;
const N = W * H * D;

const C = {
  deep: new Color(0x2b2422),
  backdrop: new Color(0x3d3431),
  lift: new Color(0x4a403c),
  wallTop: new Color(0x8c7f78),
  key: new Color(0xf1ece6),
  dust: new Color(0xb9ada6),
  /** Dust, pulled down so closed nodes sit behind the bright frontier under the key light. */
  closed: new Color(0x857a74),
  silver: new Color(0xc8cdd3),
  tally: new Color(0xff5a3c),
};

/** Nodes expanded per second for each step of the speed slider. */
const SPEEDS = [40, 150, 500, 1500, 5000];
const FADE_MS = 380;

type Tool = "voxel" | "column" | "start" | "goal";

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Flat grid of lines over a w x d footprint centred on the origin. */
function gridLines(w: number, d: number): BufferGeometry {
  const pts: number[] = [];
  for (let x = 0; x <= w; x++) pts.push(x - w / 2, 0, -d / 2, x - w / 2, 0, d / 2);
  for (let z = 0; z <= d; z++) pts.push(-w / 2, 0, z - d / 2, w / 2, 0, z - d / 2);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pts, 3));
  return g;
}

const fill = (s: string, vars: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");

export function mount(root: HTMLElement): () => void {
  const labels = JSON.parse(root.dataset.labels ?? "{}") as Labels;
  const scope: ParentNode = root.closest("section") ?? document;
  const $ = <T extends Element>(sel: string) => scope.querySelector<T>(sel);
  const $$ = <T extends Element>(sel: string) => Array.from(scope.querySelectorAll<T>(sel));
  const host = root.querySelector<HTMLElement>("[data-pf-canvas]");
  const status = $<HTMLElement>("[data-pf-status]");
  if (!host) return () => {};
  if (!hasWebGL()) {
    if (status) status.textContent = labels.noWebgl;
    return () => {};
  }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = matchMedia("(pointer: coarse)").matches;
  const num = new Intl.NumberFormat(labels.locale, { maximumFractionDigits: 0 });
  const dec = new Intl.NumberFormat(labels.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  // ---------- state ----------
  let dirty = true;
  let start: Cell = { x: 1, y: 0, z: D - 2 };
  let goal: Cell = { x: W - 2, y: H - 2, z: 1 };
  let seed = 7;
  let grid: Grid = generateMaze({ w: W, h: H, d: D, seed, start, goal });
  let algorithm: AlgorithmId = "astar";
  let heuristicId: HeuristicId = "manhattan";
  let connectivity: Connectivity = 6;
  let speed = 3;
  let editing = false;
  let tool: Tool = "voxel";
  let layer = 0;

  // ---------- three ----------
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(C.deep);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.className = "pf-canvas";
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", host.dataset.alt ?? "");
  host.append(canvas);

  const scene = new Scene();
  scene.fog = new Fog(C.deep, 40, 110);
  const camera = new PerspectiveCamera(38, 1, 0.1, 300);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reduced;
  controls.dampingFactor = 0.08;
  controls.target.set(0, H * 0.35, 0);
  controls.minDistance = 12;
  controls.maxDistance = 130;
  controls.maxPolarAngle = Math.PI * 0.495;

  scene.add(new HemisphereLight(C.key, C.deep, 0.9));
  scene.add(new AmbientLight(C.key, 0.25));
  const keyLight = new DirectionalLight(0xfff3e8, 2.4);
  keyLight.position.set(-16, 30, 14);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  const sc = keyLight.shadow.camera;
  sc.left = -20;
  sc.right = 20;
  sc.top = 20;
  sc.bottom = -20;
  sc.near = 1;
  sc.far = 90;
  keyLight.shadow.bias = -0.0008;
  keyLight.shadow.radius = 4;
  scene.add(keyLight);
  const fillLight = new DirectionalLight(C.silver, 0.55);
  fillLight.position.set(20, 10, -16);
  scene.add(fillLight);

  // Floor, floor grid and the volume's outline.
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => {
    disposables.push(x);
    return x;
  };
  const floor = new Mesh(
    keep(new PlaneGeometry(W, D).rotateX(-Math.PI / 2)),
    keep(new MeshStandardMaterial({ color: C.backdrop, roughness: 1 })),
  );
  floor.receiveShadow = true;
  scene.add(floor);
  const lineMat = keep(
    new LineBasicMaterial({ color: C.key, transparent: true, opacity: 0.09, depthWrite: false }),
  );
  const floorGrid = new LineSegments(keep(gridLines(W, D)), lineMat);
  floorGrid.position.y = 0.002;
  scene.add(floorGrid);
  const outline = new LineSegments(
    keep(new EdgesGeometry(keep(new BoxGeometry(W, H, D)))),
    lineMat,
  );
  outline.position.y = H / 2;
  scene.add(outline);

  const pos = (c: Cell, out = new Vector3()) =>
    out.set(c.x - W / 2 + 0.5, c.y + 0.5, c.z - D / 2 + 0.5);
  const cellOf = (i: number): Cell => {
    const x = i % W;
    const r = (i - x) / W;
    const z = r % D;
    return { x, y: (r - z) / D, z };
  };
  const idx = (c: Cell) => index(grid, c.x, c.y, c.z);

  // Walls: solid ones, plus a ghosted copy for everything above the layer being edited.
  const box = keep(new BoxGeometry(0.97, 0.97, 0.97));
  const wallMat = keep(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }));
  const ghostMat = keep(
    new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
    }),
  );
  const walls = new InstancedMesh(box, wallMat, N);
  walls.castShadow = true;
  walls.receiveShadow = true;
  const ghosts = new InstancedMesh(box, ghostMat, N);
  scene.add(walls, ghosts);
  const dummy = new Object3D();
  const tmpColor = new Color();
  const tmpV = new Vector3();

  function rebuildWalls() {
    let a = 0;
    let b = 0;
    for (let i = 0; i < N; i++) {
      if (!grid.walls[i]) continue;
      const c = cellOf(i);
      dummy.position.copy(pos(c, tmpV));
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      tmpColor.copy(C.lift).lerp(C.wallTop, c.y / (H - 1));
      if (editing && c.y > layer) {
        ghosts.setMatrixAt(b, dummy.matrix);
        ghosts.setColorAt(b, tmpColor);
        b++;
      } else {
        walls.setMatrixAt(a, dummy.matrix);
        walls.setColorAt(a, tmpColor);
        a++;
      }
    }
    walls.count = a;
    ghosts.count = b;
    walls.instanceMatrix.needsUpdate = true;
    ghosts.instanceMatrix.needsUpdate = true;
    if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
    if (ghosts.instanceColor) ghosts.instanceColor.needsUpdate = true;
    walls.computeBoundingSphere();
    ghosts.computeBoundingSphere();
    dirty = true;
  }

  // Explored nodes and frontier share one InstancedMesh; each node gets a slot when first seen.
  const nodeGeo = keep(new BoxGeometry(1, 1, 1));
  const nodeMat = keep(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
  const nodes = new InstancedMesh(nodeGeo, nodeMat, N);
  nodes.count = 0;
  nodes.frustumCulled = false;
  scene.add(nodes);
  const slotOf = new Int32Array(N).fill(-1);
  /** Cells under the path tube: their node cubes are hidden so the tube reads as one line. */
  const onPath = new Uint8Array(N);
  let fading: { slot: number; node: number; t0: number }[] = [];
  const OPEN_SIZE = 0.34;
  const CLOSED_SIZE = 0.22;

  function placeNode(slot: number, node: number, s: number, color: Color) {
    dummy.position.copy(pos(cellOf(node), tmpV));
    dummy.scale.setScalar(onPath[node] ? 0 : s);
    dummy.updateMatrix();
    nodes.setMatrixAt(slot, dummy.matrix);
    nodes.setColorAt(slot, color);
  }
  function markNode(node: number, closed: boolean, now: number) {
    if (node === idx(start) || node === idx(goal)) return;
    let slot = slotOf[node] ?? -1;
    if (slot < 0) {
      slot = nodes.count++;
      slotOf[node] = slot;
    }
    if (!closed) placeNode(slot, node, OPEN_SIZE, C.silver);
    else if (reduced || now < 0) placeNode(slot, node, CLOSED_SIZE, C.closed);
    else {
      placeNode(slot, node, OPEN_SIZE, C.key);
      fading.push({ slot, node, t0: now });
    }
  }
  function flushNodes() {
    nodes.instanceMatrix.needsUpdate = true;
    if (nodes.instanceColor) nodes.instanceColor.needsUpdate = true;
    dirty = true;
  }
  function stepFades(now: number) {
    if (fading.length === 0) return;
    const next: typeof fading = [];
    for (const f of fading) {
      const k = Math.min(1, (now - f.t0) / FADE_MS);
      const e = 1 - (1 - k) ** 3;
      tmpColor.copy(C.key).lerp(C.closed, e);
      placeNode(f.slot, f.node, OPEN_SIZE + (CLOSED_SIZE - OPEN_SIZE) * e, tmpColor);
      if (k < 1) next.push(f);
    }
    fading = next;
    flushNodes();
  }

  // Path tube with a draw-on reveal.
  const pathMat = keep(
    new MeshStandardMaterial({
      color: C.key,
      emissive: C.silver,
      emissiveIntensity: 0.55,
      roughness: 0.35,
    }),
  );
  const pathMesh = new Mesh(new BufferGeometry(), pathMat);
  pathMesh.castShadow = true;
  scene.add(pathMesh);
  let reveal: { t0: number; dur: number; total: number } | null = null;

  function showPath(path: number[], animate: boolean) {
    pathMesh.geometry.dispose();
    onPath.fill(0);
    for (const n of path) {
      onPath[n] = 1;
      const slot = slotOf[n] ?? -1;
      if (slot >= 0) placeNode(slot, n, 0, C.closed);
    }
    flushNodes();
    if (path.length < 2) {
      pathMesh.geometry = new BufferGeometry();
      reveal = null;
      dirty = true;
      return;
    }
    const curve = new CurvePath<Vector3>();
    for (let i = 1; i < path.length; i++) {
      curve.add(new LineCurve3(pos(cellOf(path[i - 1] ?? 0)), pos(cellOf(path[i] ?? 0))));
    }
    const geo = new TubeGeometry(curve, (path.length - 1) * 6, 0.11, 8, false);
    pathMesh.geometry = geo;
    const total = geo.index?.count ?? 0;
    if (animate && !reduced) {
      geo.setDrawRange(0, 0);
      reveal = { t0: performance.now(), dur: Math.min(1400, 300 + path.length * 25), total };
    } else {
      reveal = null;
    }
    dirty = true;
  }
  function stepReveal(now: number) {
    if (!reveal) return;
    const k = Math.min(1, (now - reveal.t0) / reveal.dur);
    const e = 1 - (1 - k) ** 2;
    const count = Math.floor((reveal.total * e) / 3) * 3;
    pathMesh.geometry.setDrawRange(0, count);
    if (k >= 1) reveal = null;
    dirty = true;
  }

  // Start and goal markers, each with a faint stem to the floor so height reads in 3D.
  const sphere = keep(new SphereGeometry(0.38, 32, 16));
  const startMesh = new Mesh(
    sphere,
    keep(new MeshStandardMaterial({ color: C.silver, metalness: 0.55, roughness: 0.22 })),
  );
  const goalMesh = new Mesh(
    sphere,
    keep(
      new MeshStandardMaterial({
        color: C.tally,
        emissive: C.tally,
        emissiveIntensity: 0.45,
        roughness: 0.4,
      }),
    ),
  );
  startMesh.castShadow = true;
  goalMesh.castShadow = true;
  const stemMat = keep(new LineBasicMaterial({ color: C.key, transparent: true, opacity: 0.3 }));
  const makeStem = () => {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3));
    return new LineSegments(keep(g), stemMat);
  };
  const startStem = makeStem();
  const goalStem = makeStem();
  scene.add(startMesh, goalMesh, startStem, goalStem);
  function placeMarkers() {
    for (const [m, stem, c] of [
      [startMesh, startStem, start],
      [goalMesh, goalStem, goal],
    ] as const) {
      pos(c, m.position);
      stem.position.set(m.position.x, 0.002, m.position.z);
      stem.scale.y = Math.max(0.001, m.position.y);
    }
    dirty = true;
  }

  // Edit layer: a translucent slice with its own grid, and a cursor box.
  const slice = new Group();
  const slicePlane = new Mesh(
    keep(new PlaneGeometry(W, D).rotateX(-Math.PI / 2)),
    keep(
      new MeshBasicMaterial({
        color: C.silver,
        transparent: true,
        opacity: 0.07,
        side: DoubleSide,
        depthWrite: false,
      }),
    ),
  );
  const sliceGrid = new LineSegments(
    keep(gridLines(W, D)),
    keep(new LineBasicMaterial({ color: C.silver, transparent: true, opacity: 0.22 })),
  );
  slice.add(slicePlane, sliceGrid);
  slice.visible = false;
  scene.add(slice);
  const cursor = new LineSegments(
    keep(new EdgesGeometry(keep(new BoxGeometry(1.02, 1.02, 1.02)))),
    keep(new LineBasicMaterial({ color: C.key })),
  );
  cursor.visible = false;
  scene.add(cursor);
  let cursorCell: Cell | null = null;

  // ---------- DOM ----------
  const algSel = $<HTMLSelectElement>("[data-pf-algorithm]");
  const heurSel = $<HTMLSelectElement>("[data-pf-heuristic]");
  const connBtns = $$<HTMLButtonElement>("[data-pf-conn]");
  const speedIn = $<HTMLInputElement>("[data-pf-speed]");
  const runBtn = $<HTMLButtonElement>("[data-pf-run]");
  const runLabel = runBtn?.querySelector<HTMLElement>("[data-label]") ?? null;
  const raceBtn = $<HTMLButtonElement>("[data-pf-race]");
  const mazeBtn = $<HTMLButtonElement>("[data-pf-maze]");
  const clearBtn = $<HTMLButtonElement>("[data-pf-clear]");
  const editBtn = $<HTMLButtonElement>("[data-pf-edit]");
  const editPanel = $<HTMLElement>("[data-pf-editpanel]");
  const toolBtns = $$<HTMLButtonElement>("[data-pf-tool]");
  const layerIn = $<HTMLInputElement>("[data-pf-layer]");
  const layerOut = $<HTMLElement>("[data-pf-layer-out]");
  const hint = $<HTMLElement>("[data-pf-hint]");
  const note = $<HTMLElement>("[data-pf-note]");
  const statEls = {
    cost: $<HTMLElement>("[data-pf-stat=cost]"),
    expanded: $<HTMLElement>("[data-pf-stat=expanded]"),
    frontier: $<HTMLElement>("[data-pf-stat=frontier]"),
    time: $<HTMLElement>("[data-pf-stat=time]"),
  };
  const rowsEl = $<HTMLTableSectionElement>("[data-pf-rows]");
  const tableEl = $<HTMLElement>("[data-pf-table]");
  const emptyEl = $<HTMLElement>("[data-pf-empty]");

  const say = (text: string) => {
    if (status) status.textContent = text;
  };
  const setStats = (r: SolveResult | null) => {
    const dash = "–";
    const put = (el: HTMLElement | null, text: string) => {
      if (el) el.textContent = r ? text : dash;
    };
    put(statEls.cost, r?.found ? dec.format(r.cost) : labels.none);
    put(statEls.expanded, num.format(r?.expanded ?? 0));
    put(statEls.frontier, num.format(r?.maxFrontier ?? 0));
    put(statEls.time, `${dec.format(r?.timeMs ?? 0)} ${labels.ms}`);
  };

  function syncControls() {
    if (heurSel) heurSel.disabled = !usesHeuristic(algorithm);
    for (const b of connBtns)
      b.setAttribute("aria-pressed", String(b.dataset.pfConn === String(connectivity)));
    for (const b of toolBtns) b.setAttribute("aria-pressed", String(b.dataset.pfTool === tool));
    editBtn?.setAttribute("aria-pressed", String(editing));
    if (editPanel) editPanel.hidden = !editing;
    if (layerOut) layerOut.textContent = String(layer);
    if (hint) hint.textContent = editing ? labels.hintEdit : labels.hintOrbit;
    if (note) {
      const bad = usesHeuristic(algorithm) && !isAdmissible(heuristicId, connectivity);
      note.hidden = !bad;
      note.textContent = bad ? labels.inadmissible : "";
    }
    if (runLabel) runLabel.textContent = anim ? labels.stop : labels.run;
    slice.visible = editing;
    slice.position.y = layer + 0.5;
    controls.enableRotate = !editing;
    if (!editing) cursor.visible = false;
    dirty = true;
  }

  // ---------- search playback ----------
  let anim: {
    search: Search;
    solved: SolveResult;
    alg: AlgorithmId;
    budget: number;
    expanded: number;
  } | null = null;

  function clearSearch() {
    anim = null;
    slotOf.fill(-1);
    nodes.count = 0;
    fading = [];
    showPath([], false);
    setStats(null);
    flushNodes();
    syncControls();
  }

  const opts = () => ({ connectivity, heuristic: heuristicId });

  function announce(alg: AlgorithmId, r: SolveResult) {
    say(
      fill(r.found ? labels.done : labels.doneNone, {
        alg: labels.algorithms[alg],
        cost: dec.format(r.cost),
        n: num.format(r.expanded),
      }),
    );
  }

  function finishAnim(animatePath: boolean) {
    if (!anim) return;
    const { solved, alg } = anim;
    anim = null;
    setStats(solved);
    showPath(solved.path, animatePath);
    announce(alg, solved);
    syncControls();
  }

  /** Steps the search, painting each closed and opened node. Returns false when finished. */
  function advance(n: number, now: number): boolean {
    if (!anim) return false;
    const s = anim.search;
    for (let k = 0; k < n; k++) {
      const more = s.step();
      if (s.closed >= 0) {
        markNode(s.closed, true, now);
        anim.expanded++;
      }
      for (const o of s.opened) markNode(o, false, now);
      if (!more) return false;
    }
    return true;
  }

  function runSelected(instant: boolean, known?: SolveResult) {
    clearSearch();
    const s = idx(start);
    const t = idx(goal);
    const solved = known ?? benchmark(algorithm, grid, s, t, opts(), { budgetMs: 12, maxRuns: 30 });
    anim = {
      search: createSearch(algorithm, grid, s, t, opts()),
      solved,
      alg: algorithm,
      budget: 0,
      expanded: 0,
    };
    if (instant || reduced) {
      advance(N * 2, -1);
      flushNodes();
      finishAnim(false);
      return;
    }
    say(`${labels.searching}: ${labels.algorithms[algorithm]}`);
    syncControls();
  }

  function onRun() {
    if (anim) {
      // Skip to the end of the current search.
      stepFades(Number.POSITIVE_INFINITY);
      advance(N * 2, -1);
      flushNodes();
      finishAnim(true);
      return;
    }
    runSelected(false);
  }

  function renderRace(rows: RaceRow[]) {
    if (!rowsEl) return;
    const found = rows.filter((r) => r.found);
    const minOf = (f: (r: RaceRow) => number, list: RaceRow[]) =>
      list.length ? Math.min(...list.map(f)) : Infinity;
    const best = {
      cost: minOf((r) => r.cost, found),
      expanded: minOf((r) => r.expanded, rows),
      frontier: minOf((r) => r.maxFrontier, rows),
      time: minOf((r) => r.timeMs, rows),
    };
    rowsEl.replaceChildren();
    for (const r of rows) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = labels.algorithms[r.algorithm];
      tr.append(th);
      const cells: [string, boolean][] = [
        [r.found ? dec.format(r.cost) : labels.none, r.found && r.cost - best.cost < 1e-6],
        [num.format(r.expanded), r.expanded === best.expanded],
        [num.format(r.maxFrontier), r.maxFrontier === best.frontier],
        [dec.format(r.timeMs), r.timeMs === best.time],
      ];
      for (const [text, isBest] of cells) {
        const td = document.createElement("td");
        td.textContent = text;
        if (isBest) {
          td.className = "is-best";
          const sr = document.createElement("span");
          sr.className = "sr-only";
          sr.textContent = ` (${labels.best})`;
          td.append(sr);
        }
        tr.append(td);
      }
      if (r.algorithm === algorithm) tr.className = "is-current";
      rowsEl.append(tr);
    }
    if (tableEl) tableEl.hidden = false;
    if (emptyEl) emptyEl.hidden = true;
    const fewest = rows.reduce((a, b) => (b.expanded < a.expanded ? b : a));
    say(fill(labels.raced, { alg: labels.algorithms[fewest.algorithm] }));
  }

  function onRace() {
    if (raceBtn) raceBtn.disabled = true;
    // Let the button state paint before the (blocking, ~100 ms) benchmark.
    window.setTimeout(() => {
      const rows = race(grid, idx(start), idx(goal), opts());
      runSelected(
        true,
        rows.find((r) => r.algorithm === algorithm),
      );
      renderRace(rows);
      if (raceBtn) raceBtn.disabled = false;
    }, 30);
  }

  function gridChanged() {
    clearSearch();
    say("");
    rebuildWalls();
    placeMarkers();
  }

  // ---------- editing ----------
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const plane = new Plane(new Vector3(0, 1, 0), 0);
  const hit = new Vector3();

  function cellAt(e: PointerEvent): Cell | null {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    plane.constant = -(layer + 0.5);
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    const x = Math.floor(hit.x + W / 2);
    const z = Math.floor(hit.z + D / 2);
    if (x < 0 || z < 0 || x >= W || z >= D) return null;
    return { x, y: layer, z };
  }

  function showCursor(c: Cell | null) {
    cursorCell = c;
    cursor.visible = !!c && editing;
    if (c) pos(c, cursor.position);
    dirty = true;
  }

  const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y && a.z === b.z;
  const isEndpoint = (c: Cell) => same(c, start) || same(c, goal);

  /** Decides from the first cell whether a stroke adds or removes walls. */
  function strokeMode(c: Cell): 0 | 1 {
    if (tool === "column") {
      for (let y = 0; y < H; y++) if (grid.walls[index(grid, c.x, y, c.z)]) return 0;
      return 1;
    }
    return grid.walls[idx(c)] ? 0 : 1;
  }

  function apply(c: Cell, mode: 0 | 1) {
    if (tool === "start" || tool === "goal") {
      const other = tool === "start" ? goal : start;
      if (same(c, other)) return;
      grid.walls[idx(c)] = 0;
      if (tool === "start") start = c;
      else goal = c;
      gridChanged();
      return;
    }
    let changed = false;
    const ys = tool === "column" ? Array.from({ length: H }, (_, y) => y) : [c.y];
    for (const y of ys) {
      const cc = { x: c.x, y, z: c.z };
      if (mode === 1 && isEndpoint(cc)) continue;
      const i = idx(cc);
      if (grid.walls[i] !== mode) {
        grid.walls[i] = mode;
        changed = true;
      }
    }
    if (changed) gridChanged();
  }

  let stroke: { id: number; mode: 0 | 1; last: string } | null = null;
  const onPointerDown = (e: PointerEvent) => {
    if (!editing || e.button !== 0) return;
    if (stroke) {
      // A second finger means a pinch: abandon the stroke.
      stroke = null;
      return;
    }
    const c = cellAt(e);
    if (!c) return;
    stroke = { id: e.pointerId, mode: strokeMode(c), last: "" };
    paint(c);
  };
  function paint(c: Cell) {
    if (!stroke) return;
    const key = `${c.x},${c.z}`;
    if (key === stroke.last) return;
    stroke.last = key;
    apply(c, stroke.mode);
    showCursor(c);
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!editing) return;
    const c = cellAt(e);
    if (stroke && e.pointerId === stroke.id && c && tool !== "start" && tool !== "goal") paint(c);
    else if (e.pointerType !== "touch") showCursor(c);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (stroke && e.pointerId === stroke.id) stroke = null;
  };
  const onPointerLeave = () => {
    if (!stroke) showCursor(null);
  };
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);

  const setLayer = (v: number) => {
    layer = Math.max(0, Math.min(H - 1, v));
    if (layerIn) layerIn.value = String(layer);
    if (cursorCell) showCursor({ ...cursorCell, y: layer });
    rebuildWalls();
    syncControls();
  };

  const onKey = (e: KeyboardEvent) => {
    if (!editing) return;
    const c = cursorCell ?? { x: Math.floor(W / 2), y: layer, z: Math.floor(D / 2) };
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const m = move[e.key];
    if (m) {
      e.preventDefault();
      showCursor({
        x: Math.max(0, Math.min(W - 1, c.x + m[0])),
        y: layer,
        z: Math.max(0, Math.min(D - 1, c.z + m[1])),
      });
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      setLayer(layer + (e.key === "PageUp" ? 1 : -1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const target = { ...c, y: layer };
      apply(target, strokeMode(target));
      showCursor(target);
    }
  };
  canvas.addEventListener("keydown", onKey);

  // ---------- control wiring ----------
  const offs: (() => void)[] = [];
  const on = <K extends keyof HTMLElementEventMap>(
    el: HTMLElement | null,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
  ) => {
    if (!el) return;
    el.addEventListener(type, fn);
    offs.push(() => el.removeEventListener(type, fn));
  };

  on(algSel, "change", () => {
    const v = algSel?.value as AlgorithmId;
    if (ALGORITHMS.includes(v)) algorithm = v;
    clearSearch();
  });
  on(heurSel, "change", () => {
    heuristicId = (heurSel?.value as HeuristicId) ?? "manhattan";
    clearSearch();
  });
  for (const b of connBtns) {
    on(b, "click", () => {
      connectivity = b.dataset.pfConn === "26" ? 26 : 6;
      clearSearch();
    });
  }
  on(speedIn, "input", () => {
    speed = Math.max(0, Math.min(SPEEDS.length - 1, Number(speedIn?.value ?? 4) - 1));
  });
  on(runBtn, "click", onRun);
  on(raceBtn, "click", onRace);
  on(mazeBtn, "click", () => {
    seed = (seed * 48271 + 11) % 2147483647;
    grid = generateMaze({ w: W, h: H, d: D, seed, start, goal });
    gridChanged();
  });
  on(clearBtn, "click", () => {
    grid = createGrid(W, H, D);
    gridChanged();
  });
  on(editBtn, "click", () => {
    editing = !editing;
    stroke = null;
    rebuildWalls();
    syncControls();
    if (editing) canvas.focus({ preventScroll: true });
  });
  for (const b of toolBtns) {
    on(b, "click", () => {
      tool = (b.dataset.pfTool as Tool) ?? "voxel";
      syncControls();
    });
  }
  on(layerIn, "input", () => setLayer(Number(layerIn?.value ?? 0)));

  // Pick up whatever the browser restored into the form controls.
  if (algSel && ALGORITHMS.includes(algSel.value as AlgorithmId))
    algorithm = algSel.value as AlgorithmId;
  if (heurSel?.value) heuristicId = heurSel.value as HeuristicId;
  if (speedIn) speed = Math.max(0, Math.min(SPEEDS.length - 1, Number(speedIn.value) - 1));
  if (layerIn) layerIn.max = String(H - 1);

  // ---------- size & camera ----------
  let width = 0;
  let height = 0;
  let framed = false;
  function resize() {
    const r = root.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    if (w === width && h === height) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!framed) {
      // Fit the volume's bounding sphere in the narrower field of view.
      const radius = 0.5 * Math.hypot(W, H, D);
      const vfov = (camera.fov * Math.PI) / 180;
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
      const dist = (radius / Math.sin(Math.min(vfov, hfov) / 2)) * 0.88;
      const dir = new Vector3(0.95, 0.85, 1.15).normalize();
      camera.position.copy(controls.target).addScaledVector(dir, dist);
      if (scene.fog instanceof Fog) {
        scene.fog.near = dist * 0.85;
        scene.fog.far = dist * 2.2;
      }
      framed = true;
    }
    controls.update();
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(root);

  // ---------- loop ----------
  let visible = true;
  const io = new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
  });
  io.observe(root);
  const onControlsChange = () => {
    dirty = true;
  };
  controls.addEventListener("change", onControlsChange);

  let raf = 0;
  let last = performance.now();
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!visible || document.hidden) return;
    controls.update();
    if (anim) {
      anim.budget += dt * (SPEEDS[speed] ?? 500);
      const n = Math.floor(anim.budget);
      anim.budget -= n;
      if (n > 0) {
        const more = advance(n, now);
        flushNodes();
        if (statEls.expanded) statEls.expanded.textContent = num.format(anim.expanded);
        if (statEls.frontier) statEls.frontier.textContent = num.format(anim.search.frontier);
        if (!more) finishAnim(true);
      }
    }
    stepFades(now);
    stepReveal(now);
    if (dirty) {
      renderer.render(scene, camera);
      dirty = false;
    }
  }

  rebuildWalls();
  placeMarkers();
  setStats(null);
  syncControls();
  resize();
  say(labels.ready);
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    for (const off of offs) off();
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("keydown", onKey);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    controls.removeEventListener("change", onControlsChange);
    controls.dispose();
    pathMesh.geometry.dispose();
    walls.dispose();
    ghosts.dispose();
    nodes.dispose();
    for (const d of disposables) d.dispose();
    renderer.dispose();
    canvas.remove();
  };
}
