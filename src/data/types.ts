import type {
  AIDifficulty,
  ArenaId,
  ArenaPillar,
  FighterId,
  SpellKind,
  SpellSlot,
} from '../sim/types';

export interface FighterPalette {
  hair: string;
  eyes: string;
  skin: string;
  primary: string;
  secondary: string;
  accent: string;
  trim: string;
  weaponShaft: string;
  weaponAccent: string;
  vfxPrimary: string;
  vfxSecondary: string;
  auraColor: string;
  outline: string;
}

export interface FighterRigConfig {
  height: number;
  shoulderWidth: number;
  headScale: number;
  hairStyle: 'twin_tails' | 'long_straight' | 'triple_braids' | 'side_ponytail' | 'loose_locks';
  earStyle: 'elf' | 'human' | 'demon_horns';
  outfitStyle: 'coat_cape' | 'long_cloak' | 'frill_dress' | 'tactical_dress' | 'regal_tunic';
  weaponKey: 'crescent_staff' | 'ribbon_staff' | 'golden_scales' | 'spear_staff' | 'rune_rings';
  barefoot: boolean;
  capeLength: number;
}

export interface FighterConfig {
  id: FighterId;
  name: string;
  title: string;
  archetype: string;
  quote: string;
  emblemKey: 'crescent' | 'butterfly' | 'scales' | 'blade' | 'halo';
  maxHp: number;
  maxMana: number;
  effectiveManaOutput: number;
  suppressedDisplayFactor: number;
  walkSpeed: number;
  flightSpeed: number;
  dashDistance: number;
  dashCooldownFrames: number;
  barrierIntegrity: number;
  barrierDrainMult: number;
  hurtboxRadius: number;
  palette: FighterPalette;
  rig: FighterRigConfig;
}

export interface SpellConfig {
  id: string;
  fighterId: FighterId;
  slot: SpellSlot;
  name: string;
  kind: SpellKind;
  startupFrames: number;
  activeFrames: number;
  recoveryFrames: number;
  damage: number;
  chipDamage: number;
  guardDamage: number;
  manaCost: number;
  cooldownFrames: number;
  speed: number;
  range: number;
  radius: number;
  width: number;
  colorHex: string;
  accentColorHex: string;
  knockback: number;
  hitstopFrames: number;
  hitstunFrames: number;
  guardBreak?: boolean;
  unblockable?: boolean;
  bypassBarrier?: boolean;
  clashEligible?: boolean;
  clashPriority: number;
  chargeHoldFrames?: number;
  homingDegPerSec?: number;
  coneAngleDeg?: number;
  projectileCount?: number;
  perHitDamage?: number;
  multiHitInterval?: number;
  delayFrames?: number;
  noMagicCircle?: boolean;
  pillarSplashRadius?: number;
  blinkDistance?: number;
  concealLockFrames?: number;
  lungeDistance?: number;
  bindDurationFrames?: number;
  boundBonusMult?: number;
  healAmount?: number;
  reversalDamage?: number;
  reversalStunFrames?: number;
  weighWindowFrames?: number;
  reflectMult?: number;
}

export interface ArenaPalette {
  skyTop: string;
  skyHorizon: string;
  ground: string;
  groundAccent: string;
  stone: string;
  stoneDark: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  accent: string;
  secondaryAccent: string;
  ambientLight: string;
  sunLight: string;
  sunIntensity: number;
  ambientIntensity: number;
}

export type ArenaVfxPreset =
  | 'blue_moon_petals'
  | 'dungeon_runes'
  | 'citadel_mist';

export interface ArenaConfig {
  id: ArenaId;
  name: string;
  subtitle: string;
  radius: number;
  ceilingHeight: number;
  spawnPoints: readonly [{ x: number; y: number; z: number }, { x: number; y: number; z: number }];
  pillars: readonly ArenaPillar[];
  palette: ArenaPalette;
  vfxPreset: ArenaVfxPreset;
}

export interface AIProfile {
  id: AIDifficulty;
  name: string;
  reactionDelayMinFrames: number;
  reactionDelayMaxFrames: number;
  parryChance: number;
  evadeChance: number;
  suppressionUsage: number;
  unleashCounterChance: number;
  clashMashPerSec: number;
  aggression: number;
  heavyVsGuardChance: number;
}

export interface ArcadeStage {
  stage: number;
  opponent: FighterId;
  arenaId: ArenaId;
  difficulty: AIDifficulty;
  title: string;
}

export interface ManaRulesConfig {
  normalRegenPerSec: number;
  concealRegenPerSec: number;
  unleashDrainPerSec: number;
  unleashPowerMult: number;
  unleashSpeedMult: number;
  unleashClashMult: number;
  unleashMinManaCutoff: number;
  concealFirstHitMult: number;
  concealDashDistMult: number;
  regenDelayFrames: number;
  resonanceOnHit: number;
  resonanceOnBlock: number;
  resonanceOnHurt: number;
  resonanceOnParry: number;
  resonanceOnClashWin: number;
  maxResonance: number;
  maxAltitude: number;
  dashIFrames: number;
  dashDurationFrames: number;
  dashManaCost: number;
  parryWindowFrames: number;
  shatterStunFrames: number;
  barrierRegenPerSec: number;
  barrierRegenDelayFrames: number;
  barrierEnableThreshold: number;
  wakeupIFrames: number;
  wallBounceMinSpeed: number;
  wallBounceRestitution: number;
  clashDurationFrames: number;
  clashPushPerPress: number;
  clashMaxPressesPerSec: number;
  clashWinDamage: number;
  clashWinKnockback: number;
  clashTieDamage: number;
  roundDurationSec: number;
  suddenDeathDurationSec: number;
  introFrames: number;
  koSlowmoFrames: number;
  roundEndFrames: number;
  ultCutInFrames: number;
}
