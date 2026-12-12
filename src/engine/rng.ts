/** Returns the next value in [0, 1). Rules never call Math.random directly. */
export type Rng = () => number;

/**
 * mulberry32. The whole generator state is one unsigned 32-bit integer, so it
 * can live inside the serialized game and a saved game replays identically.
 */
export function createRng(seed: number): { next: Rng; readonly state: number } {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    get state() {
      return a;
    },
  };
}

/** In-place Fisher–Yates shuffle, identical in call order to the prototype's. */
export function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const held = items[i] as T;
    items[i] = items[j] as T;
    items[j] = held;
  }
  return items;
}
