export interface SeededRng {
  next(): number;
  range(min: number, max: number): number;
  int(min: number, max: number): number;
  getState(): number;
}

/**
 * Deterministic Mulberry32 PRNG.
 * Same seed always produces the exact same sequence in [0, 1).
 */
export function createRng(seed: number): SeededRng {
  let state = seed >>> 0;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const range = (min: number, max: number): number => {
    if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) {
      throw new RangeError(`RNG range bounds must be finite with max (${max}) >= min (${min})`);
    }
    return min + (max - min) * next();
  };

  const int = (min: number, max: number): number => {
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      throw new RangeError(`RNG int bounds must be finite (min=${min}, max=${max})`);
    }
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (hi < lo) {
      throw new RangeError(`RNG int max (${max}) must be >= min (${min})`);
    }
    return lo + Math.floor(next() * (hi - lo + 1));
  };

  const getState = (): number => state >>> 0;

  return { next, range, int, getState };
}

/**
 * Functional single-step Mulberry32 advance for pure state structs
 * that serialize `rngState` directly inside `SimState`.
 */
export function stepRngState(state: number): { state: number; value: number } {
  const nextState = ((state >>> 0) + 0x6d2b79f5) >>> 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { state: nextState, value };
}
