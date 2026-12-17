import { describe, expect, it } from "vitest";
import { IndexedHeap } from "@/lib/playground/pathfinding/heap";
import { rng } from "@/lib/playground/pathfinding/maze";

describe("IndexedHeap", () => {
  it("pops in ascending key order", () => {
    const rand = rng(7);
    const n = 500;
    const heap = new IndexedHeap(n);
    const keys: number[] = [];
    for (let i = 0; i < n; i++) {
      const k = Math.floor(rand() * 1000);
      keys.push(k);
      heap.set(i, k);
    }
    expect(heap.size).toBe(n);
    const out: number[] = [];
    for (let node = heap.pop(); node >= 0; node = heap.pop()) out.push(keys[node] ?? -1);
    expect(out).toEqual([...keys].sort((a, b) => a - b));
    expect(heap.size).toBe(0);
    expect(heap.pop()).toBe(-1);
    expect(heap.peekKey()).toBe(Infinity);
  });

  it("supports decrease-key and increase-key without duplicates", () => {
    const heap = new IndexedHeap(10);
    heap.set(1, 5);
    heap.set(2, 3);
    heap.set(3, 8);
    heap.set(3, 1); // decrease
    expect(heap.size).toBe(3);
    expect(heap.peek()).toBe(3);
    heap.set(3, 9); // increase
    expect(heap.pop()).toBe(2);
    expect(heap.pop()).toBe(1);
    expect(heap.pop()).toBe(3);
    expect(heap.has(3)).toBe(false);
  });

  it("breaks ties on the secondary key", () => {
    const heap = new IndexedHeap(4);
    heap.set(0, 2, 5);
    heap.set(1, 2, 1);
    heap.set(2, 2, 3);
    expect([heap.pop(), heap.pop(), heap.pop()]).toEqual([1, 2, 0]);
  });

  it("stays consistent under random interleaved operations", () => {
    const rand = rng(99);
    const n = 200;
    const heap = new IndexedHeap(n);
    const ref = new Map<number, number>();
    for (let step = 0; step < 5000; step++) {
      if (rand() < 0.6) {
        const node = Math.floor(rand() * n);
        const k = rand() * 100;
        heap.set(node, k);
        ref.set(node, k);
      } else if (ref.size > 0) {
        const min = Math.min(...ref.values());
        const node = heap.pop();
        expect(ref.get(node)).toBe(min);
        ref.delete(node);
      }
      expect(heap.size).toBe(ref.size);
    }
  });
});
