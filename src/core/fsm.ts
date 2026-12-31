import type { GamePhase } from '../sim/types';

export const PHASE_TRANSITIONS: Readonly<Record<GamePhase, readonly GamePhase[]>> =
  Object.freeze({
    TITLE: Object.freeze<readonly GamePhase[]>(['SELECT', 'INTRO', 'FIGHTING']),
    SELECT: Object.freeze<readonly GamePhase[]>(['TITLE', 'INTRO', 'FIGHTING']),
    INTRO: Object.freeze<readonly GamePhase[]>(['FIGHTING', 'PAUSED', 'SELECT', 'TITLE']),
    FIGHTING: Object.freeze<readonly GamePhase[]>(['KO', 'ROUND_END', 'MATCH_END', 'PAUSED', 'INTRO', 'SELECT', 'TITLE']),
    KO: Object.freeze<readonly GamePhase[]>(['ROUND_END', 'MATCH_END', 'PAUSED', 'SELECT', 'TITLE']),
    ROUND_END: Object.freeze<readonly GamePhase[]>(['INTRO', 'MATCH_END', 'PAUSED', 'SELECT', 'TITLE']),
    MATCH_END: Object.freeze<readonly GamePhase[]>(['INTRO', 'SELECT', 'TITLE']),
    PAUSED: Object.freeze<readonly GamePhase[]>(['INTRO', 'FIGHTING', 'KO', 'ROUND_END', 'MATCH_END', 'SELECT', 'TITLE']),
  });

export function canTransitionPhase(from: GamePhase, to: GamePhase): boolean {
  if (!Object.hasOwn(PHASE_TRANSITIONS, from) || !Object.hasOwn(PHASE_TRANSITIONS, to)) {
    return false;
  }
  if (from === to) return true;
  return PHASE_TRANSITIONS[from].includes(to);
}

export function assertTransitionPhase(from: GamePhase, to: GamePhase): GamePhase {
  if (!canTransitionPhase(from, to)) {
    throw new Error(`Illegal phase transition: ${from} -> ${to}`);
  }
  return to;
}

export interface PhaseMachine {
  getPhase(): GamePhase;
  getPreviousPhase(): GamePhase | null;
  canTransition(to: GamePhase): boolean;
  transition(to: GamePhase): GamePhase;
  pause(): GamePhase;
  resume(): GamePhase;
  reset(initial?: GamePhase): void;
}

export function createPhaseMachine(initial: GamePhase = 'TITLE'): PhaseMachine {
  let current: GamePhase = initial;
  let previous: GamePhase | null = null;

  return {
    getPhase(): GamePhase {
      return current;
    },
    getPreviousPhase(): GamePhase | null {
      return previous;
    },
    canTransition(to: GamePhase): boolean {
      return canTransitionPhase(current, to);
    },
    transition(to: GamePhase): GamePhase {
      if (!canTransitionPhase(current, to)) {
        throw new Error(`Illegal phase transition: ${current} -> ${to}`);
      }
      if (current !== to) {
        previous = current;
        current = to;
      }
      return current;
    },
    pause(): GamePhase {
      if (current === 'PAUSED') return current;
      if (!canTransitionPhase(current, 'PAUSED')) {
        throw new Error(`Cannot pause from phase: ${current}`);
      }
      previous = current;
      current = 'PAUSED';
      return current;
    },
    resume(): GamePhase {
      if (current !== 'PAUSED') return current;
      const target: GamePhase =
        previous && previous !== 'PAUSED' ? previous : 'FIGHTING';
      previous = 'PAUSED';
      current = target;
      return current;
    },
    reset(nextInitial: GamePhase = 'TITLE'): void {
      current = nextInitial;
      previous = null;
    },
  };
}
