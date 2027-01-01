import type { CameraBasisXZ } from '../contracts';
import { ActionFlag, type InputFrame } from '../core/inputTypes';
import type { GamePhase, MatchMode } from '../sim/types';

interface KeyMapping {
  target: 'p1' | 'p2';
  flag: number;
  aliasOnly?: boolean;
}

const MOVE_KEYS_P1 = {
  up: ['KeyW'],
  down: ['KeyS'],
  left: ['KeyA'],
  right: ['KeyD'],
} as const;

const MOVE_KEYS_P2 = {
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
} as const;

const ACTION_BINDINGS: Readonly<Record<string, readonly KeyMapping[]>> = Object.freeze({
  // Player 1
  Space: [{ target: 'p1', flag: ActionFlag.Ascend }],
  KeyC: [{ target: 'p1', flag: ActionFlag.Descend }],
  ShiftLeft: [{ target: 'p1', flag: ActionFlag.Dash }],
  KeyF: [{ target: 'p1', flag: ActionFlag.Primary }],
  KeyG: [{ target: 'p1', flag: ActionFlag.Heavy }],
  KeyH: [{ target: 'p1', flag: ActionFlag.Special }],
  KeyE: [{ target: 'p1', flag: ActionFlag.Guard }],
  KeyQ: [{ target: 'p1', flag: ActionFlag.ManaStance }],
  KeyR: [{ target: 'p1', flag: ActionFlag.Ultimate }],

  // Player 2 (and 1P convenience aliases for J/K/L/I/O/U when mode !== 'local_2p')
  Enter: [{ target: 'p2', flag: ActionFlag.Ascend }],
  Numpad5: [{ target: 'p2', flag: ActionFlag.Ascend }],
  Period: [{ target: 'p2', flag: ActionFlag.Descend }],
  Backslash: [{ target: 'p2', flag: ActionFlag.Descend }],
  ShiftRight: [{ target: 'p2', flag: ActionFlag.Dash }],
  Numpad4: [{ target: 'p2', flag: ActionFlag.Dash }],
  KeyJ: [
    { target: 'p2', flag: ActionFlag.Primary },
    { target: 'p1', flag: ActionFlag.Primary, aliasOnly: true },
  ],
  Numpad1: [{ target: 'p2', flag: ActionFlag.Primary }],
  KeyK: [
    { target: 'p2', flag: ActionFlag.Heavy },
    { target: 'p1', flag: ActionFlag.Heavy, aliasOnly: true },
  ],
  Numpad2: [{ target: 'p2', flag: ActionFlag.Heavy }],
  KeyL: [
    { target: 'p2', flag: ActionFlag.Special },
    { target: 'p1', flag: ActionFlag.Special, aliasOnly: true },
  ],
  Numpad3: [{ target: 'p2', flag: ActionFlag.Special }],
  KeyI: [
    { target: 'p2', flag: ActionFlag.Guard },
    { target: 'p1', flag: ActionFlag.Guard, aliasOnly: true },
  ],
  Numpad0: [{ target: 'p2', flag: ActionFlag.Guard }],
  KeyO: [
    { target: 'p2', flag: ActionFlag.ManaStance },
    { target: 'p1', flag: ActionFlag.ManaStance, aliasOnly: true },
  ],
  KeyU: [
    { target: 'p2', flag: ActionFlag.Ultimate },
    { target: 'p1', flag: ActionFlag.Ultimate, aliasOnly: true },
  ],
  Numpad6: [{ target: 'p2', flag: ActionFlag.Ultimate }],
});

const CLASH_MASH_MASK = ActionFlag.Primary | ActionFlag.Heavy | ActionFlag.Special;

const TEXT_INPUT_TYPES = new Set([
  'text',
  'password',
  'search',
  'email',
  'number',
  'tel',
  'url',
]);

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (tag === 'INPUT') {
    const type = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return TEXT_INPUT_TYPES.has(type);
  }
  return target.isContentEditable;
}

function axisFromCodes(
  held: ReadonlySet<string>,
  posCodes: readonly string[],
  negCodes: readonly string[],
): number {
  let pos = false;
  let neg = false;
  for (let i = 0; i < posCodes.length; i += 1) {
    const code = posCodes[i];
    if (code && held.has(code)) {
      pos = true;
      break;
    }
  }
  for (let i = 0; i < negCodes.length; i += 1) {
    const code = negCodes[i];
    if (code && held.has(code)) {
      neg = true;
      break;
    }
  }
  if (pos === neg) return 0;
  return pos ? 1 : -1;
}

function projectToWorldXZ(
  rawX: number,
  rawZ: number,
  basis: CameraBasisXZ,
): { moveX: number; moveZ: number } {
  if (rawX === 0 && rawZ === 0) {
    return { moveX: 0, moveZ: 0 };
  }

  let rx = basis.rightX;
  let rz = basis.rightZ;
  let fx = basis.forwardX;
  let fz = basis.forwardZ;

  const rLen = Math.hypot(rx, rz);
  const fLen = Math.hypot(fx, fz);
  if (!Number.isFinite(rLen) || rLen < 1e-4 || !Number.isFinite(fLen) || fLen < 1e-4) {
    rx = 1;
    rz = 0;
    fx = 0;
    fz = 1;
  } else {
    rx /= rLen;
    rz /= rLen;
    fx /= fLen;
    fz /= fLen;
  }

  const worldX = rx * rawX + fx * rawZ;
  const worldZ = rz * rawX + fz * rawZ;
  const len = Math.hypot(worldX, worldZ);
  if (len > 1) {
    return { moveX: worldX / len, moveZ: worldZ / len };
  }
  return { moveX: worldX, moveZ: worldZ };
}

export interface BrowserInputController {
  pollFrames(cameraBasis: CameraBasisXZ, mode: MatchMode): [InputFrame, InputFrame];
  isPausePressed(): boolean;
  isPracticeResetPressed(): boolean;
  setPhase(phase: GamePhase): void;
  setMode(mode: MatchMode): void;
  clearAll(): void;
  dispose(): void;
}

export function createBrowserInput(): BrowserInputController {
  const heldCodes = new Set<string>();

  let p1PendingPressed = 0;
  let p1PendingReleased = 0;
  let p2PendingPressed = 0;
  let p2PendingReleased = 0;

  let p1ClashMash = false;
  let p2ClashMash = false;

  let pausePending = false;
  let practiceResetPending = false;

  let activePhase: GamePhase = 'TITLE';
  let activeMode: MatchMode = 'vs_cpu';
  let disposed = false;

  const isScrollPreventedKey = (code: string): boolean => {
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      return true;
    }
    if (code === 'Enter' && (activePhase === 'FIGHTING' || activePhase === 'INTRO')) {
      return true;
    }
    if (
      code === 'Backspace' &&
      activeMode === 'practice' &&
      (activePhase === 'FIGHTING' || activePhase === 'INTRO')
    ) {
      return true;
    }
    return false;
  };

  const computeActionMask = (target: 'p1' | 'p2', mode: MatchMode): number => {
    let mask = 0;
    const allowAliases = mode !== 'local_2p';
    heldCodes.forEach((code) => {
      const mappings = ACTION_BINDINGS[code];
      if (!mappings) return;
      for (let i = 0; i < mappings.length; i += 1) {
        const mapping = mappings[i];
        if (!mapping || mapping.target !== target) continue;
        if (mapping.aliasOnly && !allowAliases) continue;
        mask |= mapping.flag;
      }
    });
    return mask;
  };

  const clearAll = (): void => {
    heldCodes.clear();
    p1PendingPressed = 0;
    p1PendingReleased = 0;
    p2PendingPressed = 0;
    p2PendingReleased = 0;
    p1ClashMash = false;
    p2ClashMash = false;
    pausePending = false;
    practiceResetPending = false;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (disposed) return;
    const code = event.code;
    const editable = isEditableElement(event.target);

    if (code === 'Escape') {
      if (!event.repeat) {
        pausePending = true;
      }
      return;
    }

    if (editable) {
      return;
    }

    if (isScrollPreventedKey(code)) {
      event.preventDefault();
    }

    if (code === 'KeyP' && !event.repeat) {
      pausePending = true;
      return;
    }

    if (code === 'Backspace' && !event.repeat) {
      practiceResetPending = true;
    }

    // Ignore auto-repeat for edge flags; keep heldCodes accurate.
    const wasHeld = heldCodes.has(code);
    heldCodes.add(code);
    if (event.repeat || wasHeld) {
      return;
    }

    const allowAliases = activeMode !== 'local_2p';
    const mappings = ACTION_BINDINGS[code];
    if (!mappings) return;

    for (let i = 0; i < mappings.length; i += 1) {
      const mapping = mappings[i];
      if (!mapping) continue;
      if (mapping.aliasOnly && !allowAliases) continue;
      if (mapping.target === 'p1') {
        p1PendingPressed |= mapping.flag;
        if ((mapping.flag & CLASH_MASH_MASK) !== 0) {
          p1ClashMash = true;
        }
      } else {
        p2PendingPressed |= mapping.flag;
        if ((mapping.flag & CLASH_MASH_MASK) !== 0) {
          p2ClashMash = true;
        }
      }
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (disposed) return;
    const code = event.code;
    const wasHeld = heldCodes.delete(code);
    if (!wasHeld) return;

    const allowAliases = activeMode !== 'local_2p';
    const mappings = ACTION_BINDINGS[code];
    if (!mappings) return;

    for (let i = 0; i < mappings.length; i += 1) {
      const mapping = mappings[i];
      if (!mapping) continue;
      if (mapping.aliasOnly && !allowAliases) continue;
      if (mapping.target === 'p1') {
        p1PendingReleased |= mapping.flag;
      } else {
        p2PendingReleased |= mapping.flag;
      }
    }
  };

  const onBlur = (): void => {
    clearAll();
  };

  const onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      clearAll();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return {
    pollFrames(cameraBasis: CameraBasisXZ, mode: MatchMode): [InputFrame, InputFrame] {
      activeMode = mode;
      const allowAliases = mode !== 'local_2p';

      let p1RawX = axisFromCodes(heldCodes, MOVE_KEYS_P1.right, MOVE_KEYS_P1.left);
      let p1RawZ = axisFromCodes(heldCodes, MOVE_KEYS_P1.up, MOVE_KEYS_P1.down);

      let p2RawX = 0;
      let p2RawZ = 0;

      if (allowAliases) {
        if (p1RawX === 0) {
          p1RawX = axisFromCodes(heldCodes, MOVE_KEYS_P2.right, MOVE_KEYS_P2.left);
        }
        if (p1RawZ === 0) {
          p1RawZ = axisFromCodes(heldCodes, MOVE_KEYS_P2.up, MOVE_KEYS_P2.down);
        }
      } else {
        p2RawX = axisFromCodes(heldCodes, MOVE_KEYS_P2.right, MOVE_KEYS_P2.left);
        p2RawZ = axisFromCodes(heldCodes, MOVE_KEYS_P2.up, MOVE_KEYS_P2.down);
      }

      const p1Move = projectToWorldXZ(p1RawX, p1RawZ, cameraBasis);
      const p2Move = projectToWorldXZ(p2RawX, p2RawZ, cameraBasis);

      const frame1: InputFrame = {
        moveX: p1Move.moveX,
        moveZ: p1Move.moveZ,
        actions: computeActionMask('p1', mode),
        justPressed: p1PendingPressed,
        justReleased: p1PendingReleased,
        clashMash: p1ClashMash,
      };

      const frame2: InputFrame = {
        moveX: p2Move.moveX,
        moveZ: p2Move.moveZ,
        actions: mode === 'local_2p' ? computeActionMask('p2', mode) : 0,
        justPressed: mode === 'local_2p' ? p2PendingPressed : 0,
        justReleased: mode === 'local_2p' ? p2PendingReleased : 0,
        clashMash: mode === 'local_2p' ? p2ClashMash : false,
      };

      p1PendingPressed = 0;
      p1PendingReleased = 0;
      p2PendingPressed = 0;
      p2PendingReleased = 0;
      p1ClashMash = false;
      p2ClashMash = false;

      return [frame1, frame2];
    },

    isPausePressed(): boolean {
      const value = pausePending;
      pausePending = false;
      return value;
    },

    isPracticeResetPressed(): boolean {
      const value = practiceResetPending;
      practiceResetPending = false;
      return value;
    },

    setPhase(phase: GamePhase): void {
      activePhase = phase;
    },

    setMode(mode: MatchMode): void {
      if (activeMode !== mode) {
        activeMode = mode;
        p1PendingPressed = 0;
        p1PendingReleased = 0;
        p2PendingPressed = 0;
        p2PendingReleased = 0;
        p1ClashMash = false;
        p2ClashMash = false;
      }
    },

    clearAll,

    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearAll();
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    },
  };
}
