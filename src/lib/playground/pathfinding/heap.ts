/**
 * Indexed binary min-heap over node ids 0..capacity-1. Each node is in the heap at most once,
 * so a better key is a decrease-key in O(log n) instead of a duplicate entry, and the size is
 * the real frontier size.
 *
 * Ordering is lexicographic on (k1, k2): k1 is the search priority (f, g or h) and k2 breaks
 * ties (A* prefers the node closer to the goal, which saves a lot of work on open grids).
 */
const EPS = 1e-9;

export class IndexedHeap {
  private readonly items: Int32Array;
  private readonly pos: Int32Array;
  private readonly k1: Float64Array;
  private readonly k2: Float64Array;
  size = 0;

  constructor(capacity: number) {
    this.items = new Int32Array(capacity);
    this.pos = new Int32Array(capacity).fill(-1);
    this.k1 = new Float64Array(capacity);
    this.k2 = new Float64Array(capacity);
  }

  has(node: number): boolean {
    return (this.pos[node] ?? -1) >= 0;
  }

  /** Primary key of the minimum, or Infinity when empty. */
  peekKey(): number {
    const top = this.items[0];
    return this.size > 0 && top !== undefined ? (this.k1[top] ?? Infinity) : Infinity;
  }

  peek(): number {
    return this.size > 0 ? (this.items[0] ?? -1) : -1;
  }

  /** Inserts the node, or moves it to its new keys if it is already in the heap. */
  set(node: number, k1: number, k2 = 0): void {
    const at = this.pos[node] ?? -1;
    this.k1[node] = k1;
    this.k2[node] = k2;
    if (at < 0) {
      const i = this.size++;
      this.items[i] = node;
      this.pos[node] = i;
      this.up(i);
    } else {
      this.up(at);
      this.down(this.pos[node] ?? at);
    }
  }

  /** Removes and returns the minimum node, or -1 when empty. */
  pop(): number {
    if (this.size === 0) return -1;
    const top = this.items[0] ?? -1;
    const last = this.items[--this.size] ?? -1;
    this.pos[top] = -1;
    if (this.size > 0) {
      this.items[0] = last;
      this.pos[last] = 0;
      this.down(0);
    }
    return top;
  }

  clear(): void {
    for (let i = 0; i < this.size; i++) this.pos[this.items[i] ?? 0] = -1;
    this.size = 0;
  }

  private less(a: number, b: number): boolean {
    const d = (this.k1[a] ?? 0) - (this.k1[b] ?? 0);
    if (d < -EPS) return true;
    if (d > EPS) return false;
    return (this.k2[a] ?? 0) < (this.k2[b] ?? 0);
  }

  private swap(i: number, j: number) {
    const a = this.items[i] ?? 0;
    const b = this.items[j] ?? 0;
    this.items[i] = b;
    this.items[j] = a;
    this.pos[b] = i;
    this.pos[a] = j;
  }

  private up(i: number) {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(this.items[i] ?? 0, this.items[p] ?? 0)) break;
      this.swap(i, p);
      i = p;
    }
  }

  private down(i: number) {
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < this.size && this.less(this.items[l] ?? 0, this.items[m] ?? 0)) m = l;
      if (r < this.size && this.less(this.items[r] ?? 0, this.items[m] ?? 0)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
  }
}
