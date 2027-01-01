import type {
  AIDifficulty,
  ArenaId,
  FighterActionState,
  FighterId,
  GamePhase,
  ManaStance,
  MatchConfig,
  MatchMode,
  SimState,
  SpellSlot,
  TrainingDummyBehavior,
  TrainingFlags,
  Vec3,
} from './sim/types';

export type { MatchConfig };

export type QualityPreference = 'auto' | 'low' | 'medium' | 'high';
export type QualityTier = 'low' | 'medium' | 'high';
export type CameraMode = 'dynamic' | 'over_shoulder' | 'side_bias';
export type MusicContext = 'title' | 'battle' | 'victory';

export interface CalloutEvent {
  text: string;
  slot: 0 | 1 | null;
  colorHex?: string;
}

export type SimEvent =
  | {
      type: 'spellCast';
      slot: 0 | 1;
      spellId: string;
      spellSlot: SpellSlot;
      pos: Vec3;
      dir: Vec3;
      colorHex: string;
      heavy: boolean;
    }
  | {
      type: 'spellHit';
      attacker: 0 | 1;
      target: 0 | 1;
      spellId: string;
      pos: Vec3;
      damage: number;
      chip: boolean;
      heavy: boolean;
      comboCount: number;
      scaling: number;
      colorHex: string;
    }
  | {
      type: 'shieldBlock';
      target: 0 | 1;
      pos: Vec3;
      guardLeft: number;
      guardDamage: number;
      colorHex: string;
    }
  | {
      type: 'perfectParry';
      target: 0 | 1;
      pos: Vec3;
      reflected: boolean;
      isBeam?: boolean;
    }
  | {
      type: 'guardShatter';
      target: 0 | 1;
      pos: Vec3;
    }
  | {
      type: 'spellReflected';
      slot: 0 | 1;
      spellId: string;
      pos: Vec3;
      source: 'parry' | 'mistilziela';
    }
  | {
      type: 'pillarHit';
      pos: Vec3;
      normal: Vec3;
      spellId: string;
      colorHex: string;
    }
  | {
      type: 'sorganeilBlocked';
      attacker: 0 | 1;
      target: 0 | 1;
      pos: Vec3;
      reason: 'pillar' | 'angle' | 'range';
    }
  | {
      type: 'sorganeilBind';
      attacker: 0 | 1;
      target: 0 | 1;
      pos: Vec3;
      durationFrames: number;
    }
  | {
      type: 'auserleseTrigger';
      caster: 0 | 1;
      target: 0 | 1;
      winner: 0 | 1 | 'draw';
      reversal: boolean;
      pos: Vec3;
      isUltimate: boolean;
      casterManaScore: number;
      targetManaScore: number;
    }
  | {
      type: 'beamClashStart';
      pos: Vec3;
      spellA: number;
      spellB: number;
    }
  | {
      type: 'beamClashTick';
      pos: Vec3;
      balance: number;
      remainingSec: number;
    }
  | {
      type: 'beamClashEnd';
      winner: 0 | 1 | 'draw';
      pos: Vec3;
    }
  | {
      type: 'manaStanceChange';
      slot: 0 | 1;
      from: ManaStance;
      to: ManaStance;
      pos: Vec3;
    }
  | {
      type: 'dash';
      slot: 0 | 1;
      pos: Vec3;
      dir: Vec3;
      colorHex: string;
    }
  | {
      type: 'hitstop';
      frames: number;
      intensity: number;
    }
  | {
      type: 'callout';
      text: string;
      slot: 0 | 1 | null;
      colorHex?: string;
    }
  | {
      type: 'ultimateCutIn';
      slot: 0 | 1;
      fighterId: FighterId;
      spellId: string;
      spellName: string;
      frames: number;
      colorHex: string;
    }
  | {
      type: 'roundStart';
      round: number;
      suddenDeath: boolean;
    }
  | {
      type: 'roundEnd';
      round: number;
      winner: 0 | 1 | 'draw';
      doubleKo: boolean;
      timeout: boolean;
    }
  | {
      type: 'matchEnd';
      winner: 0 | 1 | 'draw';
      mode: MatchMode;
      arcadeStage: number;
      arcadeCleared: boolean;
    }
  | {
      type: 'wallBounce';
      slot: 0 | 1;
      pos: Vec3;
      normal: Vec3;
    }
  | {
      type: 'dryFizzle';
      slot: 0 | 1;
      spellId: string;
      pos: Vec3;
    };

export interface FighterSnap {
  slot: 0 | 1;
  id: FighterId;
  name: string;
  pos: Vec3;
  yaw: number;
  grounded: boolean;
  hp: number;
  maxHp: number;
  ghostHp: number;
  mana: number;
  maxMana: number;
  displayedMana: number;
  stance: ManaStance;
  isSuppressed: boolean;
  isUnleashed: boolean;
  barrier: number;
  maxBarrier: number;
  barrierBroken: boolean;
  resonance: number;
  maxResonance: number;
  action: FighterActionState;
  actionTimer: number;
  comboCount: number;
  comboDamage: number;
  lastHitDamage: number;
  lastComboScaling: number;
  dps: number;
  roundWins: number;
  bindFrames: number;
  parryWindow: number;
  invulnFrames: number;
  cooldowns: {
    primary: number;
    primaryCharged: number;
    heavy: number;
    special: number;
    dash: number;
  };
  cooldownMax: {
    heavy: number;
    special: number;
    dash: number;
  };
  frameData: {
    startup: number;
    active: number;
    recovery: number;
    spellId: string;
  } | null;
  scaleTilt: number;
  dryFizzleFrames: number;
}

export interface DamagePopupHint {
  id: number;
  slot: 0 | 1;
  damage: number;
  pos: Vec3;
  chip: boolean;
  heavy: boolean;
}

export interface UIStateSnapshot {
  phase: GamePhase;
  mode: MatchMode;
  arenaId: ArenaId;
  difficulty: AIDifficulty;
  tick: number;
  round: number;
  maxRounds: number;
  roundTimer: number;
  suddenDeath: boolean;
  arcadeStage: number;
  arcadeTotalStages: number;
  arcadeScore: number;
  arcadeRank: 'C' | 'B' | 'A' | 'S';
  paused: boolean;
  beamClashActive: boolean;
  clashBalance: number;
  clashRemainingSec: number;
  cutIn: {
    active: boolean;
    slot: 0 | 1;
    fighterId: FighterId;
    spellName: string;
  } | null;
  roundWinner: 0 | 1 | 'draw' | null;
  winner: 0 | 1 | 'draw' | null;
  lastCallout: CalloutEvent | null;
  fighters: [FighterSnap, FighterSnap];
  training: TrainingFlags;
  fpsEstimate: number;
  qualityTier: QualityTier;
  webglRenderer: string;
  audioUnlocked: boolean;
  muted: boolean;
  activeSpellCount: number;
  eventCount: number;
  recentPopups?: DamagePopupHint[];
  online?: {
    active: boolean;
    roomCode: string;
    slot: 0 | 1;
    pingMs: number;
    peerConnected: boolean;
  };
}

export interface ReadOnlyGameSnapshot {
  phase: GamePhase;
  mode: MatchMode;
  arenaId: ArenaId;
  difficulty: AIDifficulty;
  tick: number;
  round: number;
  maxRounds: number;
  arcadeStage: number;
  roundTimer: number;
  fpsEstimate: number;
  qualityTier: QualityTier;
  webglRenderer: string;
  activeSpellCount: number;
  beamClashActive: boolean;
  clashBalance: number;
  eventCount: number;
  paused: boolean;
  audioUnlocked: boolean;
  muted: boolean;
  fighters: [FighterSnap, FighterSnap];
  lastCallout: CalloutEvent | null;
  training: TrainingFlags;
}

/**
 * Strictly READ-ONLY telemetry surface exposed on window.__FRIEREN_GAME__.
 * ZERO mutators, cheats, teleports, or auto-win hooks permitted.
 */
export interface ReadOnlyDebugHandle {
  readonly version: string;
  getSnapshot(): ReadOnlyGameSnapshot;
}

export interface RenderMeta {
  fpsEstimate: number;
  qualityTier: QualityTier;
  webglRenderer: string;
  audioUnlocked: boolean;
  muted: boolean;
}

export interface UserSettings {
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  muted: boolean;
  quality: QualityPreference;
  bloomEnabled: boolean;
  cameraMode: CameraMode;
  showDamageNumbers: boolean;
  showHitboxes: boolean;
  fettyWapMode: boolean;
}

export const DEFAULT_SETTINGS: Readonly<UserSettings> = Object.freeze({
  masterVolume: 0.75,
  sfxVolume: 0.85,
  musicVolume: 0.45,
  muted: false,
  quality: 'auto',
  bloomEnabled: true,
  cameraMode: 'dynamic',
  showDamageNumbers: true,
  showHitboxes: false,
  fettyWapMode: false,
});

export interface ControlBindingSpec {
  action: string;
  p1: string;
  p2: string;
  alias1p: string;
  notes: string;
}

export const CONTROL_BINDINGS: readonly ControlBindingSpec[] = Object.freeze([
  {
    action: 'Move XZ (camera-relative)',
    p1: 'W A S D',
    p2: 'Arrow Keys',
    alias1p: 'Arrow Keys',
    notes: 'Strafe and orbit around locked rival',
  },
  {
    action: 'Ascend / Jump / Flight',
    p1: 'Space',
    p2: 'Enter (Numpad5)',
    alias1p: '—',
    notes: 'Hold to levitate up to 7.5m',
  },
  {
    action: 'Descend / Ground Drop',
    p1: 'C',
    p2: 'Period (\\)',
    alias1p: '—',
    notes: 'Drop quickly behind cover',
  },
  {
    action: 'Quick Dash / Evade',
    p1: 'Left Shift',
    p2: 'Right Shift (Numpad4)',
    alias1p: '—',
    notes: '10f i-frames with afterimage',
  },
  {
    action: 'Primary Spell (Tap / Hold)',
    p1: 'F',
    p2: 'J (Numpad1)',
    alias1p: 'J',
    notes: 'Tap quick bolt; hold 16–18f for Charged Beam',
  },
  {
    action: 'Heavy / Guard-Break',
    p1: 'G',
    p2: 'K (Numpad2)',
    alias1p: 'K',
    notes: 'High guard damage against Hex Barrier',
  },
  {
    action: 'Special / Signature Tech',
    p1: 'H',
    p2: 'L (Numpad3)',
    alias1p: 'L',
    notes: 'Judradjim / Step / Auserlese / Sorganeil / Mistilziela',
  },
  {
    action: 'Defensive Magic (Barrier)',
    p1: 'E',
    p2: 'I (Numpad0)',
    alias1p: 'I',
    notes: 'Hold to guard; tap 0–8f before hit to Perfect Parry',
  },
  {
    action: 'Mana Stance',
    p1: 'Q',
    p2: 'O',
    alias1p: 'O',
    notes: 'Tap toggles Conceal; hold 0.35s triggers Unleash',
  },
  {
    action: 'Ultimate (Grimoire Burst)',
    p1: 'R',
    p2: 'U (Numpad6)',
    alias1p: 'U',
    notes: 'Requires 100% Resonance Gauge',
  },
  {
    action: 'Pause',
    p1: 'Esc / P',
    p2: 'Esc',
    alias1p: '—',
    notes: 'Pauses simulation and lowers music',
  },
  {
    action: 'Practice Reset',
    p1: 'Backspace',
    p2: '—',
    alias1p: '—',
    notes: 'Practice mode only: clears spells and resets duel',
  },
]);

export interface UICallbacks {
  onNavigate(screen: 'TITLE' | 'SELECT'): void;
  onStartMatch(config: MatchConfig): void;
  onNextArcadeStage(): void;
  onRetryStage(): void;
  onRematch(): void;
  onRestartRound(): void;
  onTogglePause(): void;
  onReturnToSelect(): void;
  onReturnToTitle(): void;
  onUpdateSettings(patch: Partial<UserSettings>): void;
  onResetSettings(): void;
  onUpdateTraining(patch: Partial<TrainingFlags>): void;
  onPracticeReset(): void;
  onSetDummyBehavior(behavior: TrainingDummyBehavior): void;
  onUnlockAudio(): void;
  onReloadRenderer?(): void;
  onOpenOnlineLobby?(): void;
}

export interface CameraBasisXZ {
  rightX: number;
  rightZ: number;
  forwardX: number;
  forwardZ: number;
}

export type SceneInitResult =
  | { ok: true; tier: QualityTier; rendererInfo: string }
  | { ok: false; reason: string };

export interface SceneAdapter {
  init(canvas: HTMLCanvasElement, settings: UserSettings): SceneInitResult;
  setArena(arenaId: ArenaId): void;
  setFighters(f0: FighterId, f1: FighterId): void;
  sync(
    state: SimState,
    events: readonly SimEvent[],
    rawDt: number,
    settings: UserSettings,
    localSlot?: 0 | 1,
  ): void;
  getCameraBasisXZ(): CameraBasisXZ;
  resize(width: number, height: number): void;
  dispose(): void;
}

export interface AudioAdapter {
  unlock(): void;
  handleEvents(events: readonly SimEvent[], state: SimState): void;
  applySettings(settings: UserSettings): void;
  setPaused(paused: boolean): void;
  setMusicContext(ctx: MusicContext): void;
  dispose(): void;
}

export interface UIAdapter {
  mount(root: HTMLElement, callbacks: UICallbacks): void;
  render(snapshot: UIStateSnapshot, settings: UserSettings): void;
  showWebGLFallback(reason: string): void;
  dispose(): void;
}
