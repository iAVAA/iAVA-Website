export function readBest(key: string): number {
  try {
    return Number(localStorage.getItem(`iava:best:${key}`)) || 0;
  } catch {
    return 0;
  }
}

export function saveBest(key: string, value: number): number {
  const best = Math.max(readBest(key), value);
  try {
    localStorage.setItem(`iava:best:${key}`, String(best));
  } catch {
    // Private mode: keep the score in memory only.
  }
  return best;
}
