export type FighterId = 'frieren' | 'fern' | 'aura' | 'ubel' | 'serie';
export type ArenaId = 'sanctuary' | 'dungeon' | 'citadel';
export type MatchMode = 'arcade' | 'vs_cpu' | 'local_2p' | 'online_2p' | 'practice';
export type AIDifficulty = 'easy' | 'normal' | 'hard' | 'archmage';
export type GamePhase =
  | 'TITLE'
  | 'SELECT'
  | 'INTRO'
  | 'FIGHTING'
  | 'KO'
  | 'ROUND_END'
  | 'MATCH_END'
  | 'PAUSED';
export type ManaStance = 'normal' | 'conceal' | 'unleash';

export type SpellSlot =
  | 'primary'
  | 'primaryCharged'
  | 'heavy'
  | 'special'
  | 'ultimate';

export type SpellKind =
  | 'bolt'
  | 'beam'
  | 'cone'
  | 'sky_strike'
  | 'slash'
  | 'bind_ray'
  | 'shockwave'
  | 'ultimate'
  | 'reflect_pulse'
  | 'scales_judge';

export type FighterActionState =
  | 'idle'
  | 'move'
  | 'fly'
  | 'dash'
  | 'charge'
  | 'startup'
  | 'active'
  | 'recovery'
  | 'guard'
  | 'parry'
  | 'hitstun'
  | 'bound'
  | 'shatter'
  | 'knockdown'
  | 'wakeup'
  | 'clash'
  | 'ult_cutin'
  | 'ko'
  | 'victory';

export type TrainingDummyBehavior =
  | 'stand'
  | 'guard'
  | 'evade'
  | 'counter'
  | 'conceal'
  | 'unleash';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ArenaPillar {
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface AfterimageHint {
  slot: 0 | 1;
  pos: Vec3;
  yaw: number;
  colorHex: string;
  age: number;
  maxAge: number;
}

export interface CooldownState {
  primary: number;
  primaryCharged: number;
  heavy: number;
  special: number;
  dash: number;
}

export interface FrameDataInfo {
  startup: number;
  active: number;
  recovery: number;
  spellId: string;
}

export interface FighterState {
  slot: 0 | 1;
  id: FighterId;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  leanX: number;
  leanZ: number;
  grounded: boolean;

  hp: number;
  maxHp: number;
  ghostHp: number;
  mana: number;
  maxMana: number;
  displayedMana: number;
  stance: ManaStance;
  stanceHoldFrames: number;
  concealFirstHitReady: boolean;
  concealLockFrames: number;
  lastCastTick: number;

  barrier: number;
  maxBarrier: number;
  barrierBroken: boolean;
  barrierRegenDelay: number;
  parryWindow: number;
  guardActive: boolean;

  resonance: number;
  maxResonance: number;

  action: FighterActionState;
  actionTimer: number;
  actionDuration: number;
  activeSpellSlot: SpellSlot | null;
  activeSpellId: string | null;
  spellSpawnedThisAction: boolean;
  chargeFrames: number;
  rapidChainCount: number;
  rapidChainTimer: number;

  hitstunFrames: number;
  bindFrames: number;
  invulnFrames: number;
  dashFrames: number;
  dashDir: Vec3;
  reflectFrames: number;
  wakeupQueued: boolean;
  wallBouncedThisStun: boolean;

  cooldowns: CooldownState;
  comboCount: number;
  comboTimer: number;
  comboDamage: number;
  lastHitDamage: number;
  lastComboScaling: number;
  dpsWindowDamage: number;
  dpsWindowFrames: number;

  roundWins: number;
  roundDamageDealt: number;
  matchDamageDealt: number;
  perfectRounds: number;
  parryCount: number;
  clashWins: number;

  scaleTilt: number;
  dryFizzleFrames: number;
  lastForwardXZ: { x: number; z: number };
  lastFrameData: FrameDataInfo | null;
}

export interface SpellInstance {
  uid: number;
  owner: 0 | 1;
  spellId: string;
  slot: SpellSlot;
  kind: SpellKind;
  origin: Vec3;
  pos: Vec3;
  dir: Vec3;
  length: number;
  radius: number;
  width: number;
  age: number;
  maxAge: number;
  active: boolean;
  colorHex: string;
  accentColorHex?: string;
  warnOnly?: boolean;
  reflected?: boolean;

  damage: number;
  chipDamage: number;
  guardDamage: number;
  guardBreak?: boolean;
  unblockable?: boolean;
  bypassBarrier?: boolean;
  clashEligible?: boolean;
  clashPriority: number;
  speed: number;
  maxRange: number;
  homingDegPerSec: number;
  knockback: number;
  hitstopFrames: number;
  hitstunFrames: number;
  coneAngleDeg?: number;
  comboStepKey: number;
  multiHitCount?: number;
  multiHitInterval?: number;
  hitTargets: number[];
  lastHitTickByTarget: [number, number];
  powerMult: number;
  concealBonus: boolean;
  pillarSplashRadius?: number;
  auserleseResolved?: boolean;
  auserleseWeighing?: boolean;
  auserleseIsUlt?: boolean;
  sorganeilChecked?: boolean;
}

export interface PendingStrike {
  uid: number;
  owner: 0 | 1;
  spellId: string;
  slot: SpellSlot;
  kind: SpellKind;
  targetPos: Vec3;
  radius: number;
  delayFrames: number;
  age: number;
  active: boolean;
  damage: number;
  chipDamage: number;
  guardDamage: number;
  colorHex: string;
  accentColorHex?: string;
  knockback: number;
  hitstopFrames: number;
  hitstunFrames: number;
  comboStepKey: number;
  powerMult: number;
  concealBonus: boolean;
  reflected?: boolean;
  ignorePillars?: boolean;
}

export interface BeamClashState {
  active: boolean;
  pos: Vec3;
  spellA: number;
  spellB: number;
  /** 0 = P2 wins, 50 = even, 100 = P1 wins */
  balance: number;
  timer: number;
  maxTimer: number;
  p0LastPressTick: number;
  p1LastPressTick: number;
  p0PressCount: number;
  p1PressCount: number;
}

export interface TrainingFlags {
  infiniteHp: boolean;
  infiniteMana: boolean;
  infiniteUlt: boolean;
  dummyBehavior: TrainingDummyBehavior;
  showHitboxes: boolean;
}

export interface MatchConfig {
  mode: MatchMode;
  fighters: [FighterId, FighterId];
  arenaId: ArenaId;
  difficulty: AIDifficulty;
  seed?: number;
  maxRounds?: number;
  training?: Partial<TrainingFlags>;
}

export interface AIState {
  reactionTimer: number;
  decisionTimer: number;
  strafeSign: -1 | 1;
  desiredRange: number;
  intent:
    | 'approach'
    | 'zone'
    | 'retreat'
    | 'circle'
    | 'guard'
    | 'evade'
    | 'pressure'
    | 'punish';
  clashMashCooldown: number;
  lastUnleashCheckTick: number;
  altModeTimer: number;
}

export interface SimState {
  seed: number;
  rngState: number;
  tick: number;
  phase: GamePhase;
  previousPhase: GamePhase | null;
  phaseTimer: number;
  paused: boolean;

  mode: MatchMode;
  difficulty: AIDifficulty;
  arenaId: ArenaId;
  arenaRadius: number;
  ceilingHeight: number;
  pillars: ArenaPillar[];

  round: number;
  maxRounds: number;
  roundTimer: number;
  suddenDeath: boolean;
  arcadeStage: number;
  arcadeTotalStages: number;
  arcadeScore: number;
  arcadeRank: 'C' | 'B' | 'A' | 'S';

  hitstopFrames: number;
  slowmoFrames: number;
  cutInOwner: 0 | 1 | null;
  cutInSpellName: string;
  cutInTimer: number;
  cutInFrames: number;

  fighters: [FighterState, FighterState];
  spells: SpellInstance[];
  pendingStrikes: PendingStrike[];
  afterimages: AfterimageHint[];
  beamClash: BeamClashState | null;
  nextUid: number;

  roundWinner: 0 | 1 | 'draw' | null;
  winner: 0 | 1 | 'draw' | null;
  lastCallout: string | null;
  lastCalloutTimer: number;
  eventCount: number;

  training: TrainingFlags;
  aiStates: [AIState, AIState];
}
