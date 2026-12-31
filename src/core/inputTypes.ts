export const ActionFlag = {
  None: 0,
  Primary: 1 << 0,
  Heavy: 1 << 1,
  Special: 1 << 2,
  Ultimate: 1 << 3,
  Guard: 1 << 4,
  Dash: 1 << 5,
  Ascend: 1 << 6,
  Descend: 1 << 7,
  ManaStance: 1 << 8,
} as const;

export type ActionFlagBit = (typeof ActionFlag)[keyof typeof ActionFlag];

export interface InputFrame {
  /** Camera-relative right axis in [-1, 1] */
  moveX: number;
  /** Camera-relative forward axis in [-1, 1] */
  moveZ: number;
  /** Bitmask of ActionFlag currently held */
  actions: number;
  /** Bitmask of ActionFlag newly pressed this tick */
  justPressed: number;
  /** Bitmask of ActionFlag newly released this tick */
  justReleased: number;
  /** Edge trigger for rapid Beam Clash mash */
  clashMash: boolean;
}

export const EMPTY_INPUT: Readonly<InputFrame> = Object.freeze({
  moveX: 0,
  moveZ: 0,
  actions: 0,
  justPressed: 0,
  justReleased: 0,
  clashMash: false,
});

export function cloneInputFrame(input: InputFrame): InputFrame {
  return {
    moveX: input.moveX,
    moveZ: input.moveZ,
    actions: input.actions,
    justPressed: input.justPressed,
    justReleased: input.justReleased,
    clashMash: input.clashMash,
  };
}

export function hasFlag(mask: number, flag: number): boolean {
  return (mask & flag) !== 0;
}

export interface BufferedAction {
  flag: number;
  tick: number;
}

export const DEFAULT_INPUT_BUFFER_FRAMES = 8;
export const DEFAULT_MAX_BUFFER_ENTRIES = 16;

const BUFFERABLE_FLAGS: readonly number[] = Object.freeze([
  ActionFlag.Primary,
  ActionFlag.Heavy,
  ActionFlag.Special,
  ActionFlag.Ultimate,
  ActionFlag.Guard,
  ActionFlag.Dash,
  ActionFlag.Ascend,
  ActionFlag.Descend,
  ActionFlag.ManaStance,
]);

/**
 * 8-frame timestamped input buffer so actions pressed slightly during
 * hitstop or end-lag still execute crisply when control returns.
 */
export class InputBuffer {
  private readonly maxAgeFrames: number;
  private readonly maxEntries: number;
  private entries: BufferedAction[] = [];

  constructor(
    maxAgeFrames: number = DEFAULT_INPUT_BUFFER_FRAMES,
    maxEntries: number = DEFAULT_MAX_BUFFER_ENTRIES,
  ) {
    this.maxAgeFrames =
      Number.isFinite(maxAgeFrames) && maxAgeFrames >= 0
        ? maxAgeFrames
        : DEFAULT_INPUT_BUFFER_FRAMES;
    this.maxEntries =
      Number.isFinite(maxEntries) && maxEntries >= 1
        ? Math.floor(maxEntries)
        : DEFAULT_MAX_BUFFER_ENTRIES;
  }

  record(justPressedMask: number, tick: number): void {
    if (!Number.isFinite(tick)) return;
    this.prune(tick);
    if (!Number.isFinite(justPressedMask) || justPressedMask === 0) return;

    for (let i = 0; i < BUFFERABLE_FLAGS.length; i += 1) {
      const flag = BUFFERABLE_FLAGS[i];
      if (flag !== undefined && (justPressedMask & flag) !== 0) {
        const existingIndex = this.entries.findIndex((entry) => entry.flag === flag);
        if (existingIndex !== -1) {
          this.entries.splice(existingIndex, 1);
        }
        this.entries.push({ flag, tick });
      }
    }

    while (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }
  }

  has(flag: number, currentTick: number): boolean {
    if (!Number.isFinite(currentTick)) return false;
    this.prune(currentTick);
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      const entry = this.entries[i];
      if (entry && entry.flag === flag) {
        return true;
      }
    }
    return false;
  }

  consume(flag: number, currentTick: number): boolean {
    if (!Number.isFinite(currentTick)) return false;
    this.prune(currentTick);
    let consumed = false;
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      const entry = this.entries[i];
      if (entry && entry.flag === flag) {
        this.entries.splice(i, 1);
        consumed = true;
      }
    }
    return consumed;
  }

  prune(currentTick: number): void {
    if (!Number.isFinite(currentTick)) return;
    this.entries = this.entries.filter(
      (entry) =>
        currentTick >= entry.tick &&
        currentTick - entry.tick <= this.maxAgeFrames,
    );
  }

  clear(): void {
    this.entries = [];
  }

  getSize(): number {
    return this.entries.length;
  }
}
