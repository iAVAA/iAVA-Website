/**
 * Uniform spatial hash grid for neighbour queries. Points are bucketed into square cells of
 * `cellSize`; a radius query only visits the cells overlapping the query circle's bounding
 * box and then filters by exact distance, so results match a brute-force scan exactly.
 * Choosing cellSize close to the query radius keeps that to 3x3 cells.
 */
export class SpatialHash {
  readonly cellSize: number;
  private readonly cells = new Map<number, number[]>();
  private xs: number[] = [];
  private ys: number[] = [];

  constructor(cellSize: number) {
    if (!(cellSize > 0)) throw new Error("cellSize must be positive");
    this.cellSize = cellSize;
  }

  private static key(cx: number, cy: number): number {
    // Offsets keep negative cells unique; a 1M-cell span per axis is far beyond the world.
    return (cy + 1_048_576) * 2_097_152 + (cx + 1_048_576);
  }

  clear(): void {
    this.cells.clear();
    this.xs = [];
    this.ys = [];
  }

  /** Insert a point; returns its index (insertion order). */
  insert(x: number, y: number): number {
    const id = this.xs.length;
    this.xs.push(x);
    this.ys.push(y);
    const k = SpatialHash.key(Math.floor(x / this.cellSize), Math.floor(y / this.cellSize));
    const bucket = this.cells.get(k);
    if (bucket) bucket.push(id);
    else this.cells.set(k, [id]);
    return id;
  }

  get size(): number {
    return this.xs.length;
  }

  /**
   * Indices of all points within `radius` (inclusive) of (x, y), excluding `skip`.
   * Results are written into `out` (cleared first) to avoid allocations in the hot loop.
   */
  query(x: number, y: number, radius: number, out: number[] = [], skip = -1): number[] {
    out.length = 0;
    const s = this.cellSize;
    const x0 = Math.floor((x - radius) / s);
    const x1 = Math.floor((x + radius) / s);
    const y0 = Math.floor((y - radius) / s);
    const y1 = Math.floor((y + radius) / s);
    const r2 = radius * radius;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const bucket = this.cells.get(SpatialHash.key(cx, cy));
        if (!bucket) continue;
        for (const id of bucket) {
          if (id === skip) continue;
          const dx = (this.xs[id] ?? 0) - x;
          const dy = (this.ys[id] ?? 0) - y;
          if (dx * dx + dy * dy <= r2) out.push(id);
        }
      }
    }
    return out;
  }
}
