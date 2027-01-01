import type {
  FighterSnap,
  ReadOnlyGameSnapshot,
  RenderMeta,
  SimEvent,
  UIStateSnapshot,
} from '../contracts';
import { FIXED_DT_SEC, MAX_DT_SEC } from '../core/fixedLoop';
import type { InputFrame } from '../core/inputTypes';
import { ARCADE_LADDER, getArcadeStage } from '../data/aiProfiles';
import { getArenaConfig } from '../data/arenas';
import { MANA_RULES, getFighterConfig } from '../data/roster';
import { getSpellConfig } from '../data/spells';
import { computeAIInput, createAIState } from './ai';
import { detectBeamClash, stepBeamClash } from './beamClash';
import { separateFighters } from './collision';
import { createFighterState, stepFighter } from './fighter';
import {
  advanceArcadeStage,
  applyTrainingFlags,
  computeArcadeRank,
  resetRound,
  stepMatchFlow,
} from './match';
import { spawnSpell, stepSpells } from './spells';
import type { FighterState, MatchConfig, SimState, TrainingFlags } from './types';

export { advanceArcadeStage, applyTrainingFlags, computeAIInput, resetRound };

const DEFAULT_TRAINING: TrainingFlags = {
  infiniteHp: false,
  infiniteMana: false,
  infiniteUlt: false,
  dummyBehavior: 'stand',
  showHitboxes: false,
};

/**
 * Creates a fresh deterministic SimState from a MatchConfig.
 */
export function createSim(config: MatchConfig): SimState {
  const seed = (config.seed ?? 0x46524945) >>> 0;
  const mode = config.mode;
  const arcadeStage = mode === 'arcade' ? 1 : 0;
  const stageCfg = mode === 'arcade' ? getArcadeStage(1) : null;

  const arenaId = stageCfg ? stageCfg.arenaId : config.arenaId;
  const difficulty = stageCfg ? stageCfg.difficulty : config.difficulty;
  const p0Id = config.fighters[0];
  const p1Id = stageCfg ? stageCfg.opponent : config.fighters[1];

  const arena = getArenaConfig(arenaId);
  const [spawn0, spawn1] = arena.spawnPoints;
  const f0 = createFighterState(0, p0Id, spawn0, spawn1);
  const f1 = createFighterState(1, p1Id, spawn1, spawn0);

  const training: TrainingFlags = {
    infiniteHp: config.training?.infiniteHp ?? (mode === 'practice' ? DEFAULT_TRAINING.infiniteHp : false),
    infiniteMana: config.training?.infiniteMana ?? DEFAULT_TRAINING.infiniteMana,
    infiniteUlt: config.training?.infiniteUlt ?? DEFAULT_TRAINING.infiniteUlt,
    dummyBehavior: config.training?.dummyBehavior ?? DEFAULT_TRAINING.dummyBehavior,
    showHitboxes: config.training?.showHitboxes ?? DEFAULT_TRAINING.showHitboxes,
  };

  const maxRounds = Math.max(1, config.maxRounds ?? 3);

  const state: SimState = {
    seed,
    rngState: seed,
    tick: 0,
    phase: mode === 'practice' ? 'FIGHTING' : 'INTRO',
    previousPhase: null,
    phaseTimer: mode === 'practice' ? 0 : MANA_RULES.introFrames,
    paused: false,

    mode,
    difficulty,
    arenaId: arena.id,
    arenaRadius: arena.radius,
    ceilingHeight: arena.ceilingHeight,
    pillars: arena.pillars.map((p) => ({ x: p.x, z: p.z, radius: p.radius, height: p.height })),

    round: 1,
    maxRounds,
    roundTimer: MANA_RULES.roundDurationSec,
    suddenDeath: false,
    arcadeStage,
    arcadeTotalStages: ARCADE_LADDER.length,
    arcadeScore: 0,
    arcadeRank: 'C',

    hitstopFrames: 0,
    slowmoFrames: 0,
    cutInOwner: null,
    cutInSpellName: '',
    cutInTimer: 0,
    cutInFrames: 0,

    fighters: [f0, f1],
    spells: [],
    pendingStrikes: [],
    afterimages: [],
    beamClash: null,
    nextUid: 1,

    roundWinner: null,
    winner: null,
    lastCallout: mode === 'practice' ? 'PRACTICE' : 'DUEL 1',
    lastCalloutTimer: 75,
    eventCount: 0,

    training,
    aiStates: [createAIState(), createAIState()],
  };

  applyTrainingFlags(state, training);
  return state;
}

/**
 * Helper for the Title Screen live animated 3D duel backdrop.
 */
export function createAttractSim(seed = 0x5a4f4c54): SimState {
  const sim = createSim({
    mode: 'vs_cpu',
    fighters: ['frieren', 'fern'],
    arenaId: 'sanctuary',
    difficulty: 'normal',
    seed,
  });
  sim.phase = 'FIGHTING';
  sim.phaseTimer = 0;
  sim.lastCallout = null;
  sim.lastCalloutTimer = 0;
  sim.training.infiniteHp = true;
  sim.training.infiniteMana = true;
  return sim;
}

/**
 * Advances the simulation by exactly ONE fixed 60 Hz tick.
 */
export function stepSimTick(
  state: SimState,
  inputs: [InputFrame, InputFrame],
): SimEvent[] {
  const events: SimEvent[] = [];
  if (state.paused) return events;

  state.tick += 1;

  // Match phase gates: TITLE / SELECT / MATCH_END only decay timers safely
  if (state.phase === 'TITLE' || state.phase === 'SELECT' || state.phase === 'MATCH_END') {
    if (state.lastCalloutTimer > 0) {
      state.lastCalloutTimer -= 1;
      if (state.lastCalloutTimer === 0) state.lastCallout = null;
    }
    return events;
  }

  // Hitstop freeze frames (preserve input & UI ticks, pause combat physics)
  if (state.hitstopFrames > 0) {
    state.hitstopFrames -= 1;
    state.eventCount += events.length;
    return events;
  }

  // Ultimate cut-in banner timer
  if (state.cutInTimer > 0) {
    state.cutInTimer -= 1;
    if (state.cutInTimer === 0) {
      state.cutInOwner = null;
      state.cutInSpellName = '';
      state.cutInFrames = 0;
    }
  }

  // KO slow-motion (advance physics at 0.25x cadence)
  if (state.phase === 'KO' && state.slowmoFrames > 0 && state.tick % 4 !== 0) {
    stepMatchFlow(state, events);
    state.eventCount += events.length;
    return events;
  }

  // Match flow (INTRO countdown, roundTimer, KO/ROUND_END transitions)
  stepMatchFlow(state, events);

  if (state.phase === 'FIGHTING') {
    // Active Beam Clash freezes normal movement/casts while progressing tug-of-war
    if (state.beamClash) {
      stepBeamClash(state, inputs, events);
    } else {
      const f0 = state.fighters[0];
      const f1 = state.fighters[1];
      const callbacks = { onSpawnSpell: spawnSpell };

      stepFighter(f0, f1, inputs[0], state, events, callbacks);
      stepFighter(f1, f0, inputs[1], state, events, callbacks);

      separateFighters(
        f0,
        f1,
        getFighterConfig(f0.id).hurtboxRadius,
        getFighterConfig(f1.id).hurtboxRadius,
      );

      // Detect head-on beam clashes BEFORE applying instant beam damage
      if (!detectBeamClash(state, events)) {
        stepSpells(state, events);
      }
    }
  } else if (state.phase === 'KO') {
    // Let KO'd fighter fall smoothly and particles/spells clear out
    const f0 = state.fighters[0];
    const f1 = state.fighters[1];
    const callbacks = { onSpawnSpell: spawnSpell };
    stepFighter(f0, f1, inputs[0], state, events, callbacks);
    stepFighter(f1, f0, inputs[1], state, events, callbacks);
    for (let i = 0; i < state.afterimages.length; i += 1) {
      state.afterimages[i]!.age += 1;
    }
    state.afterimages = state.afterimages.filter((a) => a.age < a.maxAge);
  }

  state.eventCount += events.length;
  return events;
}

/**
 * Advances simulation by `dtSec`, clamped to MAX_DT_SEC (0.05s = max 3 ticks @ 60 Hz).
 * Zero hidden global state: deterministic for identical call sequences.
 */
export function stepSim(
  state: SimState,
  inputs: [InputFrame, InputFrame],
  dtSec: number,
): SimEvent[] {
  if (state.paused || !Number.isFinite(dtSec) || dtSec <= 0) {
    return [];
  }
  const clamped = Math.min(dtSec, MAX_DT_SEC);
  const ticks = Math.min(3, Math.max(0, Math.round(clamped / FIXED_DT_SEC)));
  if (ticks === 0) return [];

  const allEvents: SimEvent[] = [];
  for (let i = 0; i < ticks; i += 1) {
    const tickEvents = stepSimTick(state, inputs);
    for (let j = 0; j < tickEvents.length; j += 1) {
      allEvents.push(tickEvents[j]!);
    }
  }
  return allEvents;
}

function toFighterSnap(f: FighterState): FighterSnap {
  const cfg = getFighterConfig(f.id);
  const heavyCfg = getSpellConfig(f.id, 'heavy');
  const specCfg = getSpellConfig(f.id, 'special');
  const dps =
    f.dpsWindowFrames > 0
      ? Math.round((f.dpsWindowDamage / Math.max(1, f.dpsWindowFrames)) * 60)
      : 0;

  return {
    slot: f.slot,
    id: f.id,
    name: cfg.name,
    pos: { x: Number(f.pos.x.toFixed(3)), y: Number(f.pos.y.toFixed(3)), z: Number(f.pos.z.toFixed(3)) },
    yaw: Number(f.yaw.toFixed(4)),
    grounded: f.grounded,
    hp: Math.round(f.hp),
    maxHp: f.maxHp,
    ghostHp: Math.round(f.ghostHp),
    mana: Math.round(f.mana),
    maxMana: f.maxMana,
    displayedMana: Math.round(f.displayedMana),
    stance: f.stance,
    isSuppressed: f.stance === 'conceal',
    isUnleashed: f.stance === 'unleash',
    barrier: Math.round(f.barrier),
    maxBarrier: f.maxBarrier,
    barrierBroken: f.barrierBroken,
    resonance: Math.round(f.resonance),
    maxResonance: f.maxResonance,
    action: f.action,
    actionTimer: f.actionTimer,
    comboCount: f.comboCount,
    comboDamage: Math.round(f.comboDamage),
    lastHitDamage: Math.round(f.lastHitDamage),
    lastComboScaling: Number(f.lastComboScaling.toFixed(2)),
    dps,
    roundWins: f.roundWins,
    bindFrames: f.bindFrames,
    parryWindow: f.parryWindow,
    invulnFrames: f.invulnFrames,
    cooldowns: {
      primary: f.cooldowns.primary,
      primaryCharged: f.cooldowns.primaryCharged,
      heavy: f.cooldowns.heavy,
      special: f.cooldowns.special,
      dash: f.cooldowns.dash,
    },
    cooldownMax: {
      heavy: heavyCfg.cooldownFrames,
      special: specCfg.cooldownFrames,
      dash: cfg.dashCooldownFrames,
    },
    frameData: f.lastFrameData
      ? {
          startup: f.lastFrameData.startup,
          active: f.lastFrameData.active,
          recovery: f.lastFrameData.recovery,
          spellId: f.lastFrameData.spellId,
        }
      : null,
    scaleTilt: Number(f.scaleTilt.toFixed(3)),
    dryFizzleFrames: f.dryFizzleFrames,
  };
}

export function toUIStateSnapshot(state: SimState, meta: RenderMeta): UIStateSnapshot {
  const f0 = toFighterSnap(state.fighters[0]);
  const f1 = toFighterSnap(state.fighters[1]);
  return {
    phase: state.phase,
    mode: state.mode,
    arenaId: state.arenaId,
    difficulty: state.difficulty,
    tick: state.tick,
    round: state.round,
    maxRounds: state.maxRounds,
    roundTimer: Number(state.roundTimer.toFixed(2)),
    suddenDeath: state.suddenDeath,
    arcadeStage: state.arcadeStage,
    arcadeTotalStages: state.arcadeTotalStages,
    arcadeScore: state.arcadeScore,
    arcadeRank: computeArcadeRank(state),
    paused: state.paused,
    beamClashActive: state.beamClash !== null,
    clashBalance: state.beamClash ? Number(state.beamClash.balance.toFixed(2)) : 50,
    clashRemainingSec: state.beamClash ? Number(Math.max(0, state.beamClash.timer / 60).toFixed(2)) : 0,
    cutIn:
      state.cutInOwner !== null && state.cutInTimer > 0
        ? {
            active: true,
            slot: state.cutInOwner,
            fighterId: state.fighters[state.cutInOwner].id,
            spellName: state.cutInSpellName,
          }
        : null,
    roundWinner: state.roundWinner,
    winner: state.winner,
    lastCallout: state.lastCallout ? { text: state.lastCallout, slot: null } : null,
    fighters: [f0, f1],
    training: {
      infiniteHp: state.training.infiniteHp,
      infiniteMana: state.training.infiniteMana,
      infiniteUlt: state.training.infiniteUlt,
      dummyBehavior: state.training.dummyBehavior,
      showHitboxes: state.training.showHitboxes,
    },
    fpsEstimate: Math.round(meta.fpsEstimate),
    qualityTier: meta.qualityTier,
    webglRenderer: meta.webglRenderer,
    audioUnlocked: meta.audioUnlocked,
    muted: meta.muted,
    activeSpellCount: state.spells.length,
    eventCount: state.eventCount,
  };
}

/**
 * Returns a strictly deep-copied plain JSON ReadOnlyGameSnapshot for window.__FRIEREN_GAME__.
 */
export function toReadOnlySnapshot(state: SimState, meta: RenderMeta): ReadOnlyGameSnapshot {
  const ui = toUIStateSnapshot(state, meta);
  return JSON.parse(
    JSON.stringify({
      phase: ui.phase,
      mode: ui.mode,
      arenaId: ui.arenaId,
      difficulty: ui.difficulty,
      tick: ui.tick,
      round: ui.round,
      maxRounds: ui.maxRounds,
      arcadeStage: ui.arcadeStage,
      roundTimer: ui.roundTimer,
      fpsEstimate: ui.fpsEstimate,
      qualityTier: ui.qualityTier,
      webglRenderer: ui.webglRenderer,
      activeSpellCount: ui.activeSpellCount,
      beamClashActive: ui.beamClashActive,
      clashBalance: ui.clashBalance,
      eventCount: ui.eventCount,
      paused: ui.paused,
      audioUnlocked: ui.audioUnlocked,
      muted: ui.muted,
      fighters: ui.fighters,
      lastCallout: ui.lastCallout,
      training: ui.training,
    }),
  ) as ReadOnlyGameSnapshot;
}

export interface OnlineStatePatch {
  tick: number;
  rngState: number;
  phase: SimState['phase'];
  phaseTimer: number;
  round: number;
  roundTimer: number;
  suddenDeath: boolean;
  hitstopFrames: number;
  slowmoFrames: number;
  cutInOwner: SimState['cutInOwner'];
  cutInSpellName: string;
  cutInTimer: number;
  cutInFrames: number;
  roundWinner: SimState['roundWinner'];
  winner: SimState['winner'];
  lastCallout: string | null;
  lastCalloutTimer: number;
  eventCount: number;
  nextUid: number;
  fighters: SimState['fighters'];
  spells: SimState['spells'];
  pendingStrikes: SimState['pendingStrikes'];
  afterimages: SimState['afterimages'];
  beamClash: SimState['beamClash'];
}

export function extractOnlineState(state: SimState): OnlineStatePatch {
  return {
    tick: state.tick,
    rngState: state.rngState,
    phase: state.phase,
    phaseTimer: state.phaseTimer,
    round: state.round,
    roundTimer: state.roundTimer,
    suddenDeath: state.suddenDeath,
    hitstopFrames: state.hitstopFrames,
    slowmoFrames: state.slowmoFrames,
    cutInOwner: state.cutInOwner,
    cutInSpellName: state.cutInSpellName,
    cutInTimer: state.cutInTimer,
    cutInFrames: state.cutInFrames,
    roundWinner: state.roundWinner,
    winner: state.winner,
    lastCallout: state.lastCallout,
    lastCalloutTimer: state.lastCalloutTimer,
    eventCount: state.eventCount,
    nextUid: state.nextUid,
    fighters: state.fighters,
    spells: state.spells,
    pendingStrikes: state.pendingStrikes,
    afterimages: state.afterimages,
    beamClash: state.beamClash,
  };
}

export function applyOnlineState(target: SimState, patch: OnlineStatePatch): void {
  if (!patch || typeof patch !== 'object') return;
  target.tick = patch.tick;
  target.rngState = patch.rngState;
  target.phase = patch.phase;
  target.phaseTimer = patch.phaseTimer;
  target.round = patch.round;
  target.roundTimer = patch.roundTimer;
  target.suddenDeath = patch.suddenDeath;
  target.hitstopFrames = patch.hitstopFrames;
  target.slowmoFrames = patch.slowmoFrames;
  target.cutInOwner = patch.cutInOwner;
  target.cutInSpellName = patch.cutInSpellName;
  target.cutInTimer = patch.cutInTimer;
  target.cutInFrames = patch.cutInFrames;
  target.roundWinner = patch.roundWinner;
  target.winner = patch.winner;
  target.lastCallout = patch.lastCallout;
  target.lastCalloutTimer = patch.lastCalloutTimer;
  target.eventCount = patch.eventCount;
  target.nextUid = patch.nextUid;
  if (Array.isArray(patch.fighters) && patch.fighters.length === 2) {
    target.fighters = [patch.fighters[0], patch.fighters[1]];
  }
  if (Array.isArray(patch.spells)) {
    target.spells = patch.spells;
  }
  if (Array.isArray(patch.pendingStrikes)) {
    target.pendingStrikes = patch.pendingStrikes;
  }
  if (Array.isArray(patch.afterimages)) {
    target.afterimages = patch.afterimages;
  }
  target.beamClash = patch.beamClash ?? null;
}

