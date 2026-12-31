export const FIXED_HZ = 60;
export const FIXED_DT_SEC = 1 / FIXED_HZ;
export const MAX_DT_SEC = 0.05;

export interface FixedLoopResult {
  ticksRun: number;
  clampedDt: number;
  accumulator: number;
  alpha: number;
}

export interface FixedLoop {
  advance(rawDtSec: number, paused: boolean, onTick: (dtSec: number) => void): FixedLoopResult;
  reset(): void;
  getAccumulator(): number;
}

/**
 * Fixed 60 Hz simulation accumulator with MAX_DT_SEC = 0.05 clamp
 * (max 3 fixed ticks per large frame hitch) and clean pause safety.
 */
export function createFixedLoop(
  fixedDtSec: number = FIXED_DT_SEC,
  maxDtSec: number = MAX_DT_SEC,
): FixedLoop {
  if (!Number.isFinite(fixedDtSec) || fixedDtSec <= 0) {
    throw new RangeError(`fixedDtSec must be a finite number > 0 (got ${fixedDtSec})`);
  }
  if (!Number.isFinite(maxDtSec) || maxDtSec <= 0) {
    throw new RangeError(`maxDtSec must be a finite number > 0 (got ${maxDtSec})`);
  }

  const maxTicksPerAdvance = Math.max(1, Math.round(maxDtSec / fixedDtSec));
  let accumulator = 0;

  return {
    advance(
      rawDtSec: number,
      paused: boolean,
      onTick: (dtSec: number) => void,
    ): FixedLoopResult {
      if (paused) {
        return {
          ticksRun: 0,
          clampedDt: 0,
          accumulator,
          alpha: Math.min(1, Math.max(0, accumulator / fixedDtSec)),
        };
      }

      const safeRaw = Number.isFinite(rawDtSec) && rawDtSec > 0 ? rawDtSec : 0;
      const clampedDt = Math.min(safeRaw, maxDtSec);
      accumulator += clampedDt;

      // Floating-point epsilon so exact multiples like 0.05s run all 3 ticks at 1/60s,
      // while the hard cap prevents a 4th tick from accumulated IEEE-754 remainder.
      const eps = 1e-9;
      let ticksRun = 0;
      while (ticksRun < maxTicksPerAdvance && accumulator + eps >= fixedDtSec) {
        accumulator = Math.max(0, accumulator - fixedDtSec);
        onTick(fixedDtSec);
        ticksRun += 1;
      }

      return {
        ticksRun,
        clampedDt,
        accumulator,
        alpha: Math.min(1, Math.max(0, accumulator / fixedDtSec)),
      };
    },

    reset(): void {
      accumulator = 0;
    },

    getAccumulator(): number {
      return accumulator;
    },
  };
}
