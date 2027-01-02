import type { SimEvent } from '../contracts';
import { FIXED_DT_SEC } from '../core/fixedLoop';
import { ActionFlag, hasFlag, type InputFrame } from '../core/inputTypes';
import { MANA_RULES, getFighterConfig } from '../data/roster';
import { getSpellConfig } from '../data/spells';
import { FIGHTER_CHEST_OFFSET_Y, resolveArenaBounds, resolvePillarCollisions } from './collision';
import { clamp, lerp, normalizeXZ, yawFromDirXZ } from './math';
import type { FighterId, FighterState, ManaStance, SimState, SpellSlot, Vec3 } from './types';

export const STANCE_HOLD_UNLEASH_FRAMES = 21; // 0.35s @ 60 Hz
export const GUARD_MANA_DRAIN_PER_SEC = 6.0;
export const RAPID_CHAIN_WINDOW_FRAMES = 26;
export const COMBO_RESET_FRAMES = 50;
export const DPS_WINDOW_MAX_FRAMES = 120;
export const MAX_AFTERIMAGES = 24;

export function createFighterState(
  slot: 0 | 1,
  id: FighterId,
  spawnPos: Vec3,
  opponentPos: Vec3,
): FighterState {
  const cfg = getFighterConfig(id);
  const fwd = normalizeXZ(opponentPos.x - spawnPos.x, opponentPos.z - spawnPos.z, {
    x: slot === 0 ? 1 : -1,
    z: 0,
  });
  return {
    slot,
    id: cfg.id,
    pos: { x: spawnPos.x, y: spawnPos.y, z: spawnPos.z },
    vel: { x: 0, y: 0, z: 0 },
    yaw: yawFromDirXZ(fwd.x, fwd.z, slot === 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
    leanX: 0,
    leanZ: 0,
    grounded: spawnPos.y <= 0.01,

    hp: cfg.maxHp,
    maxHp: cfg.maxHp,
    ghostHp: cfg.maxHp,
    mana: cfg.maxMana,
    maxMana: cfg.maxMana,
    displayedMana: cfg.maxMana,
    stance: 'normal',
    stanceHoldFrames: 0,
    concealFirstHitReady: false,
    concealLockFrames: 0,
    lastCastTick: -999,

    barrier: cfg.barrierIntegrity,
    maxBarrier: cfg.barrierIntegrity,
    barrierBroken: false,
    barrierRegenDelay: 0,
    parryWindow: 0,
    guardActive: false,

    resonance: 0,
    maxResonance: MANA_RULES.maxResonance,

    action: 'idle',
    actionTimer: 0,
    actionDuration: 0,
    activeSpellSlot: null,
    activeSpellId: null,
    spellSpawnedThisAction: false,
    chargeFrames: 0,
    rapidChainCount: 0,
    rapidChainTimer: 0,

    hitstunFrames: 0,
    bindFrames: 0,
    invulnFrames: 0,
    dashFrames: 0,
    dashDir: { x: fwd.x, y: 0, z: fwd.z },
    reflectFrames: 0,
    wakeupQueued: false,
    wallBouncedThisStun: false,

    cooldowns: {
      primary: 0,
      primaryCharged: 0,
      heavy: 0,
      special: 0,
      dash: 0,
    },
    comboCount: 0,
    comboTimer: 0,
    comboDamage: 0,
    lastHitDamage: 0,
    lastComboScaling: 1,
    dpsWindowDamage: 0,
    dpsWindowFrames: 0,

    roundWins: 0,
    roundDamageDealt: 0,
    matchDamageDealt: 0,
    perfectRounds: 0,
    parryCount: 0,
    clashWins: 0,

    scaleTilt: 0,
    dryFizzleFrames: 0,
    lastForwardXZ: fwd,
    lastFrameData: null,
  };
}

/**
 * True effective mana output scaled by current mana ratio.
 */
export function getTrueManaScore(fighter: FighterState): number {
  const cfg = getFighterConfig(fighter.id);
  const ratio = fighter.maxMana > 0 ? clamp(fighter.mana / fighter.maxMana, 0, 1) : 0;
  return cfg.effectiveManaOutput * ratio;
}

/**
 * Currently visible effective mana output (shrinks under Conceal, reveals full under Normal/Unleash).
 */
export function getVisibleManaScore(fighter: FighterState): number {
  const cfg = getFighterConfig(fighter.id);
  const trueScore = getTrueManaScore(fighter);
  if (fighter.stance === 'conceal') {
    return trueScore * cfg.suppressedDisplayFactor;
  }
  return trueScore;
}

/**
 * Updates `fighter.displayedMana` according to stance:
 * - conceal: mana * suppressedDisplayFactor
 * - normal: mana
 * - unleash: effectiveManaOutput * (mana / maxMana)
 */
export function syncDisplayedMana(fighter: FighterState): void {
  const cfg = getFighterConfig(fighter.id);
  if (fighter.stance === 'conceal') {
    fighter.displayedMana = fighter.mana * cfg.suppressedDisplayFactor;
  } else if (fighter.stance === 'unleash') {
    fighter.displayedMana = getTrueManaScore(fighter);
  } else {
    fighter.displayedMana = fighter.mana;
  }
}

export function setManaStance(
  fighter: FighterState,
  next: ManaStance,
  state: SimState,
  events: SimEvent[],
  emitCallout = true,
): void {
  if (fighter.stance === next) return;
  const from = fighter.stance;
  fighter.stance = next;
  if (next === 'conceal') {
    fighter.concealFirstHitReady = true;
  } else if (next === 'normal' || next === 'unleash') {
    fighter.concealFirstHitReady = false;
  }
  syncDisplayedMana(fighter);
  events.push({
    type: 'manaStanceChange',
    slot: fighter.slot,
    from,
    to: next,
    pos: { x: fighter.pos.x, y: fighter.pos.y + FIGHTER_CHEST_OFFSET_Y, z: fighter.pos.z },
  });
  if (emitCallout && next !== 'normal') {
    const label = next === 'unleash' ? 'UNLEASH!' : 'CONCEAL';
    state.lastCallout = label;
    state.lastCalloutTimer = 60;
    events.push({
      type: 'callout',
      text: label,
      slot: fighter.slot,
      colorHex: next === 'unleash' ? getFighterConfig(fighter.id).palette.auraColor : '#94A3B8',
    });
  }
}

export function pushAfterimage(state: SimState, fighter: FighterState): void {
  const cfg = getFighterConfig(fighter.id);
  state.afterimages.push({
    slot: fighter.slot,
    pos: { x: fighter.pos.x, y: fighter.pos.y, z: fighter.pos.z },
    yaw: fighter.yaw,
    colorHex: cfg.palette.auraColor,
    age: 0,
    maxAge: 18,
  });
  if (state.afterimages.length > MAX_AFTERIMAGES) {
    state.afterimages.splice(0, state.afterimages.length - MAX_AFTERIMAGES);
  }
}

export function addResonance(fighter: FighterState, amount: number): void {
  fighter.resonance = clamp(fighter.resonance + amount, 0, fighter.maxResonance);
}

export function getFighterForwardXZ(fighter: FighterState, opponent: FighterState): { x: number; z: number } {
  const f = normalizeXZ(opponent.pos.x - fighter.pos.x, opponent.pos.z - fighter.pos.z, fighter.lastForwardXZ);
  fighter.lastForwardXZ = f;
  return f;
}

export function getFighterChestPos(fighter: FighterState): Vec3 {
  return { x: fighter.pos.x, y: fighter.pos.y + FIGHTER_CHEST_OFFSET_Y, z: fighter.pos.z };
}

export function isActionFreeForControl(fighter: FighterState): boolean {
  return (
    fighter.action === 'idle' ||
    fighter.action === 'move' ||
    fighter.action === 'fly' ||
    fighter.action === 'guard'
  );
}

export function triggerDryFizzle(
  fighter: FighterState,
  spellId: string,
  events: SimEvent[],
): void {
  fighter.dryFizzleFrames = 20;
  fighter.action = 'recovery';
  fighter.actionTimer = 14;
  fighter.actionDuration = 14;
  fighter.activeSpellId = null;
  fighter.activeSpellSlot = null;
  fighter.chargeFrames = 0;
  fighter.guardActive = false;
  events.push({
    type: 'dryFizzle',
    slot: fighter.slot,
    spellId,
    pos: getFighterChestPos(fighter),
  });
}

function beginSpellAction(
  fighter: FighterState,
  slot: SpellSlot,
  state: SimState,
  events: SimEvent[],
): boolean {
  const spellCfg = getSpellConfig(fighter.id, slot);
  if (slot === 'ultimate') {
    if (fighter.resonance < fighter.maxResonance) {
      return false;
    }
    if (fighter.mana < spellCfg.manaCost && !state.training.infiniteMana) {
      triggerDryFizzle(fighter, spellCfg.id, events);
      return false;
    }
    fighter.resonance = state.training.infiniteUlt ? fighter.maxResonance : 0;
    fighter.mana = state.training.infiniteMana
      ? fighter.maxMana
      : Math.max(0, fighter.mana - spellCfg.manaCost);
    fighter.lastCastTick = state.tick;
    fighter.guardActive = false;
    fighter.chargeFrames = 0;
    fighter.activeSpellSlot = slot;
    fighter.activeSpellId = spellCfg.id;
    fighter.spellSpawnedThisAction = false;
    fighter.lastFrameData = {
      startup: spellCfg.startupFrames,
      active: spellCfg.activeFrames,
      recovery: spellCfg.recoveryFrames,
      spellId: spellCfg.id,
    };
    fighter.action = 'ult_cutin';
    fighter.actionTimer = MANA_RULES.ultCutInFrames;
    fighter.actionDuration = MANA_RULES.ultCutInFrames;
    fighter.invulnFrames = Math.max(fighter.invulnFrames, MANA_RULES.ultCutInFrames + 6);
    state.cutInOwner = fighter.slot;
    state.cutInSpellName = spellCfg.name;
    state.cutInFrames = MANA_RULES.ultCutInFrames;
    state.cutInTimer = MANA_RULES.ultCutInFrames;
    state.lastCallout = spellCfg.name.toUpperCase();
    state.lastCalloutTimer = 75;
    events.push({
      type: 'ultimateCutIn',
      slot: fighter.slot,
      fighterId: fighter.id,
      spellId: spellCfg.id,
      spellName: spellCfg.name,
      frames: MANA_RULES.ultCutInFrames,
      colorHex: spellCfg.colorHex,
    });
    events.push({
      type: 'callout',
      text: spellCfg.name.toUpperCase(),
      slot: fighter.slot,
      colorHex: spellCfg.colorHex,
    });
    syncDisplayedMana(fighter);
    return true;
  }

  // Non-ultimate cooldown checks
  if (slot === 'primary' && fighter.cooldowns.primary > 0) return false;
  if (slot === 'primaryCharged' && fighter.cooldowns.primaryCharged > 0) return false;
  if (slot === 'heavy' && fighter.cooldowns.heavy > 0) return false;
  if (slot === 'special' && fighter.cooldowns.special > 0) return false;

  if (fighter.mana < spellCfg.manaCost && !state.training.infiniteMana) {
    triggerDryFizzle(fighter, spellCfg.id, events);
    return false;
  }

  fighter.mana = state.training.infiniteMana
    ? fighter.maxMana
    : Math.max(0, fighter.mana - spellCfg.manaCost);
  fighter.lastCastTick = state.tick;
  fighter.guardActive = false;
  fighter.chargeFrames = 0;
  fighter.activeSpellSlot = slot;
  fighter.activeSpellId = spellCfg.id;
  fighter.spellSpawnedThisAction = false;
  fighter.lastFrameData = {
    startup: spellCfg.startupFrames,
    active: spellCfg.activeFrames,
    recovery: spellCfg.recoveryFrames,
    spellId: spellCfg.id,
  };
  fighter.action = 'startup';
  fighter.actionTimer = spellCfg.startupFrames;
  fighter.actionDuration = spellCfg.startupFrames;

  if (slot === 'primary') {
    fighter.cooldowns.primary = spellCfg.cooldownFrames;
    if (fighter.id === 'fern') {
      fighter.rapidChainCount =
        fighter.rapidChainTimer > 0 ? (fighter.rapidChainCount % 3) + 1 : 1;
      fighter.rapidChainTimer = RAPID_CHAIN_WINDOW_FRAMES;
    }
  } else if (slot === 'primaryCharged') {
    fighter.cooldowns.primaryCharged = spellCfg.cooldownFrames;
  } else if (slot === 'heavy') {
    fighter.cooldowns.heavy = spellCfg.cooldownFrames;
  } else if (slot === 'special') {
    fighter.cooldowns.special = spellCfg.cooldownFrames;
  }

  syncDisplayedMana(fighter);
  return true;
}

export function triggerGuardShatter(
  fighter: FighterState,
  state: SimState,
  events: SimEvent[],
): void {
  fighter.barrier = 0;
  fighter.barrierBroken = true;
  fighter.guardActive = false;
  fighter.parryWindow = 0;
  fighter.barrierRegenDelay = 0;
  fighter.action = 'shatter';
  fighter.hitstunFrames = MANA_RULES.shatterStunFrames;
  fighter.actionTimer = MANA_RULES.shatterStunFrames;
  fighter.actionDuration = MANA_RULES.shatterStunFrames;
  fighter.activeSpellSlot = null;
  fighter.activeSpellId = null;
  fighter.chargeFrames = 0;

  state.hitstopFrames = Math.max(state.hitstopFrames, 9);
  state.lastCallout = 'SHATTER!';
  state.lastCalloutTimer = 60;
  events.push({
    type: 'guardShatter',
    target: fighter.slot,
    pos: getFighterChestPos(fighter),
  });
  events.push({
    type: 'hitstop',
    frames: 9,
    intensity: 0.9,
  });
  events.push({
    type: 'callout',
    text: 'SHATTER!',
    slot: fighter.slot,
    colorHex: '#FF6B6B',
  });
}

function tickFighterCounters(fighter: FighterState, state: SimState, events: SimEvent[]): void {
  const cfg = getFighterConfig(fighter.id);

  // Cooldowns
  if (fighter.cooldowns.primary > 0) fighter.cooldowns.primary -= 1;
  if (fighter.cooldowns.primaryCharged > 0) fighter.cooldowns.primaryCharged -= 1;
  if (fighter.cooldowns.heavy > 0) fighter.cooldowns.heavy -= 1;
  if (fighter.cooldowns.special > 0) fighter.cooldowns.special -= 1;
  if (fighter.cooldowns.dash > 0) fighter.cooldowns.dash -= 1;

  if (fighter.parryWindow > 0) fighter.parryWindow -= 1;
  if (fighter.invulnFrames > 0) fighter.invulnFrames -= 1;
  if (fighter.reflectFrames > 0) fighter.reflectFrames -= 1;
  if (fighter.dryFizzleFrames > 0) fighter.dryFizzleFrames -= 1;
  if (fighter.concealLockFrames > 0) fighter.concealLockFrames -= 1;
  if (fighter.rapidChainTimer > 0) {
    fighter.rapidChainTimer -= 1;
    if (fighter.rapidChainTimer === 0) fighter.rapidChainCount = 0;
  }

  // Smoothly decay Aura scale tilt back to neutral
  fighter.scaleTilt = lerp(fighter.scaleTilt, 0, 0.08);

  // Ghost HP bar trail
  if (fighter.ghostHp > fighter.hp) {
    fighter.ghostHp = Math.max(fighter.hp, fighter.ghostHp - Math.max(1.5, (fighter.ghostHp - fighter.hp) * 0.07));
  } else {
    fighter.ghostHp = fighter.hp;
  }

  // DPS window tracking
  if (fighter.dpsWindowDamage > 0) {
    fighter.dpsWindowFrames += 1;
    if (fighter.dpsWindowFrames > DPS_WINDOW_MAX_FRAMES) {
      fighter.dpsWindowDamage = 0;
      fighter.dpsWindowFrames = 0;
    }
  }

  // Combo decay (attacker's counter resets if opponent isn't stunned/bound)
  const opponent = state.fighters[fighter.slot === 0 ? 1 : 0];
  if (fighter.comboCount > 0) {
    if (
      opponent.hitstunFrames <= 0 &&
      opponent.bindFrames <= 0 &&
      opponent.action !== 'knockdown' &&
      opponent.action !== 'shatter'
    ) {
      fighter.comboTimer += 1;
      if (fighter.comboTimer > COMBO_RESET_FRAMES) {
        fighter.comboCount = 0;
        fighter.comboDamage = 0;
        fighter.comboTimer = 0;
      }
    } else {
      fighter.comboTimer = 0;
    }
  }

  // Training overrides
  if (state.training.infiniteHp) {
    fighter.hp = fighter.maxHp;
    fighter.ghostHp = fighter.maxHp;
  }
  if (state.training.infiniteMana) {
    fighter.mana = fighter.maxMana;
  }
  if (state.training.infiniteUlt) {
    fighter.resonance = fighter.maxResonance;
  }

  // Mana regen / unleash drain
  if (!state.training.infiniteMana) {
    if (fighter.stance === 'unleash') {
      fighter.mana = Math.max(0, fighter.mana - MANA_RULES.unleashDrainPerSec * FIXED_DT_SEC);
      if (fighter.mana <= MANA_RULES.unleashMinManaCutoff) {
        setManaStance(fighter, 'normal', state, events, false);
      }
    } else if (state.tick - fighter.lastCastTick > MANA_RULES.regenDelayFrames) {
      const rate =
        fighter.stance === 'conceal'
          ? MANA_RULES.concealRegenPerSec
          : MANA_RULES.normalRegenPerSec;
      fighter.mana = Math.min(fighter.maxMana, fighter.mana + rate * FIXED_DT_SEC);
    }
  }
  syncDisplayedMana(fighter);

  // Barrier regeneration (begins after shatter stun ends, or after regen delay when not guarding)
  if (fighter.barrierRegenDelay > 0) fighter.barrierRegenDelay -= 1;
  const canRegenBarrier =
    !fighter.guardActive &&
    fighter.action !== 'shatter' &&
    fighter.barrier < fighter.maxBarrier &&
    (fighter.barrierBroken || fighter.barrierRegenDelay <= 0);
  if (canRegenBarrier) {
    const regenRate = (fighter.maxBarrier / 3.5) * FIXED_DT_SEC;
    fighter.barrier = Math.min(fighter.maxBarrier, fighter.barrier + regenRate);
    if (
      fighter.barrierBroken &&
      fighter.barrier >= fighter.maxBarrier * (MANA_RULES.barrierEnableThreshold / 100)
    ) {
      fighter.barrierBroken = false;
    }
  }

  // Hold-guard passive mana cost
  if (fighter.guardActive && !state.training.infiniteMana) {
    fighter.mana = Math.max(0, fighter.mana - GUARD_MANA_DRAIN_PER_SEC * FIXED_DT_SEC);
    if (fighter.mana <= 0) {
      fighter.guardActive = false;
      if (fighter.action === 'guard') {
        fighter.action = fighter.grounded ? 'idle' : 'fly';
      }
    }
  }

  // Ensure yaw never becomes NaN
  if (!Number.isFinite(fighter.yaw)) {
    fighter.yaw = yawFromDirXZ(cfg.id === 'frieren' ? 1 : -1, 0);
  }
}

export interface FighterStepCallbacks {
  onSpawnSpell: (fighter: FighterState, slot: SpellSlot, state: SimState, events: SimEvent[]) => void;
}

/**
 * Advances one fighter by a single fixed 60 Hz tick.
 */
export function stepFighter(
  fighter: FighterState,
  opponent: FighterState,
  input: InputFrame,
  state: SimState,
  events: SimEvent[],
  callbacks: FighterStepCallbacks,
): void {
  const cfg = getFighterConfig(fighter.id);
  tickFighterCounters(fighter, state, events);

  // Skip autonomous control during KO / victory / beam clash / cut-in wait
  if (fighter.action === 'ko' || fighter.action === 'victory' || fighter.action === 'clash') {
    if (fighter.action === 'ko' && fighter.pos.y > 0) {
      fighter.vel.y -= 18 * FIXED_DT_SEC;
      fighter.pos.y += fighter.vel.y * FIXED_DT_SEC;
      resolveArenaBounds(fighter, cfg.hurtboxRadius, state, events);
    }
    return;
  }

  // Smooth lock-on facing toward opponent
  const fwd = getFighterForwardXZ(fighter, opponent);
  if (fighter.action !== 'dash' && fighter.action !== 'knockdown' && fighter.action !== 'shatter') {
    fighter.yaw = yawFromDirXZ(fwd.x, fwd.z, fighter.yaw);
  }

  // Mana stance toggle (allowed even during Auserlese weighing window, charge, idle, move, fly, guard!)
  // Blocked ONLY when bound, KO, shatter, knockdown, or conceal-locked.
  const canToggleStance =
    fighter.bindFrames <= 0 &&
    fighter.action !== 'shatter' &&
    fighter.action !== 'knockdown' &&
    fighter.action !== 'bound';
  if (canToggleStance) {
    if (hasFlag(input.actions, ActionFlag.ManaStance)) {
      fighter.stanceHoldFrames += 1;
      if (
        fighter.stanceHoldFrames >= STANCE_HOLD_UNLEASH_FRAMES &&
        fighter.stance !== 'unleash' &&
        (fighter.mana > MANA_RULES.unleashMinManaCutoff || state.training.infiniteMana)
      ) {
        setManaStance(fighter, 'unleash', state, events);
      }
    } else if (hasFlag(input.justReleased, ActionFlag.ManaStance)) {
      if (fighter.stanceHoldFrames > 0 && fighter.stanceHoldFrames < STANCE_HOLD_UNLEASH_FRAMES) {
        if (fighter.stance === 'unleash') {
          setManaStance(fighter, 'normal', state, events);
        } else if (fighter.stance === 'conceal') {
          if (fighter.concealLockFrames <= 0) {
            setManaStance(fighter, 'normal', state, events);
          }
        } else {
          setManaStance(fighter, 'conceal', state, events);
        }
      }
      fighter.stanceHoldFrames = 0;
    } else {
      fighter.stanceHoldFrames = 0;
    }
  } else {
    fighter.stanceHoldFrames = 0;
  }

  // Active Sorganeil bind freezes movement & casting completely
  if (fighter.bindFrames > 0) {
    fighter.bindFrames -= 1;
    fighter.action = 'bound';
    fighter.guardActive = false;
    fighter.chargeFrames = 0;
    fighter.vel.x = 0;
    fighter.vel.y = 0;
    fighter.vel.z = 0;
    if (fighter.bindFrames === 0) {
      fighter.action = fighter.grounded ? 'idle' : 'fly';
    }
    return;
  }

  // Active hitstun / shatter / knockdown / wakeup
  if (
    fighter.action === 'hitstun' ||
    fighter.action === 'shatter' ||
    fighter.action === 'knockdown' ||
    fighter.action === 'wakeup'
  ) {
    fighter.guardActive = false;
    fighter.chargeFrames = 0;
    if (fighter.hitstunFrames > 0) fighter.hitstunFrames -= 1;
    if (fighter.actionTimer > 0) fighter.actionTimer -= 1;

    // Physics integration with friction & gravity
    fighter.pos.x += fighter.vel.x * FIXED_DT_SEC;
    fighter.pos.y += fighter.vel.y * FIXED_DT_SEC;
    fighter.pos.z += fighter.vel.z * FIXED_DT_SEC;

    const drag = fighter.grounded ? 0.86 : 0.94;
    fighter.vel.x *= drag;
    fighter.vel.z *= drag;
    if (!fighter.grounded) {
      fighter.vel.y -= 18 * FIXED_DT_SEC;
    }

    resolvePillarCollisions(fighter, cfg.hurtboxRadius, state.pillars);
    resolveArenaBounds(fighter, cfg.hurtboxRadius, state, events);

    if (fighter.action === 'knockdown') {
      if (fighter.hitstunFrames <= 0 && fighter.grounded) {
        fighter.action = 'wakeup';
        fighter.actionTimer = MANA_RULES.wakeupIFrames;
        fighter.actionDuration = MANA_RULES.wakeupIFrames;
        fighter.invulnFrames = Math.max(fighter.invulnFrames, MANA_RULES.wakeupIFrames);
        fighter.wallBouncedThisStun = false;
      }
    } else if (fighter.action === 'wakeup') {
      if (fighter.actionTimer <= 0) {
        fighter.action = fighter.grounded ? 'idle' : 'fly';
      }
    } else if (fighter.hitstunFrames <= 0) {
      fighter.action = fighter.grounded ? 'idle' : 'fly';
      fighter.wallBouncedThisStun = false;
    }
    return;
  }

  // Ultimate cut-in animation state
  if (fighter.action === 'ult_cutin') {
    fighter.actionTimer -= 1;
    fighter.vel.x *= 0.8;
    fighter.vel.z *= 0.8;
    if (fighter.actionTimer <= 0 && fighter.activeSpellSlot) {
      const spellCfg = getSpellConfig(fighter.id, fighter.activeSpellSlot);
      fighter.action = 'startup';
      fighter.actionTimer = spellCfg.startupFrames;
      fighter.actionDuration = spellCfg.startupFrames;
    }
    return;
  }

  // Spell startup -> active -> recovery lifecycle
  if (
    fighter.action === 'startup' ||
    fighter.action === 'active' ||
    fighter.action === 'recovery'
  ) {
    // Dissidia-style dash cancel out of spell recovery to keep aerial exchanges fluid!
    if (
      fighter.action === 'recovery' &&
      fighter.actionTimer <= Math.max(12, Math.ceil(fighter.actionDuration * 0.7)) &&
      hasFlag(input.justPressed, ActionFlag.Dash) &&
      tryStartDash(fighter, input, fwd, state, events)
    ) {
      return;
    }

    fighter.actionTimer -= 1;
    // Smooth momentum carry during casts (Dissidia-style aerial gliding)
    fighter.pos.x += fighter.vel.x * FIXED_DT_SEC;
    fighter.pos.y += fighter.vel.y * FIXED_DT_SEC;
    fighter.pos.z += fighter.vel.z * FIXED_DT_SEC;
    fighter.vel.x *= 0.89;
    fighter.vel.z *= 0.89;
    if (!fighter.grounded && fighter.vel.y < 0) fighter.vel.y *= 0.88;
    resolvePillarCollisions(fighter, cfg.hurtboxRadius, state.pillars);
    resolveArenaBounds(fighter, cfg.hurtboxRadius, state, events);

    if (fighter.actionTimer <= 0) {
      if (fighter.activeSpellSlot) {
        const spellCfg = getSpellConfig(fighter.id, fighter.activeSpellSlot);
        if (fighter.action === 'startup') {
          fighter.action = 'active';
          fighter.actionTimer = spellCfg.activeFrames;
          fighter.actionDuration = spellCfg.activeFrames;
          if (!fighter.spellSpawnedThisAction) {
            fighter.spellSpawnedThisAction = true;
            fighter.barrierRegenDelay = Math.max(fighter.barrierRegenDelay, 18);
            callbacks.onSpawnSpell(fighter, fighter.activeSpellSlot, state, events);
          }
        } else if (fighter.action === 'active') {
          fighter.action = 'recovery';
          fighter.actionTimer = spellCfg.recoveryFrames;
          fighter.actionDuration = spellCfg.recoveryFrames;
        } else {
          fighter.activeSpellSlot = null;
          fighter.activeSpellId = null;
          fighter.spellSpawnedThisAction = false;
          fighter.action = fighter.grounded ? 'idle' : 'fly';
        }
      } else {
        fighter.action = fighter.grounded ? 'idle' : 'fly';
      }
    }
    return;
  }

  // Quick Dash movement state
  if (fighter.action === 'dash') {
    fighter.dashFrames -= 1;
    fighter.pos.x += fighter.vel.x * FIXED_DT_SEC;
    fighter.pos.z += fighter.vel.z * FIXED_DT_SEC;
    if (fighter.dashFrames === 8 || fighter.dashFrames === 4) {
      pushAfterimage(state, fighter);
    }
    resolvePillarCollisions(fighter, cfg.hurtboxRadius, state.pillars);
    resolveArenaBounds(fighter, cfg.hurtboxRadius, state, events);
    if (fighter.dashFrames <= 0) {
      fighter.vel.x *= 0.25;
      fighter.vel.z *= 0.25;
      fighter.action = fighter.grounded ? 'idle' : 'fly';
    }
    return;
  }

  // Primary Charge hold state (tap -> bolt, hold 16-18f -> Charged Beam)
  if (fighter.action === 'charge') {
    const primaryCfg = getSpellConfig(fighter.id, 'primary');
    const chargedCfg = getSpellConfig(fighter.id, 'primaryCharged');
    const holdTarget = chargedCfg.chargeHoldFrames ?? 18;

    // Slow movement drift while charging
    applyMovementVelocity(fighter, input, cfg.walkSpeed * 0.35, cfg.flightSpeed * 0.35);
    fighter.pos.x += fighter.vel.x * FIXED_DT_SEC;
    fighter.pos.y += fighter.vel.y * FIXED_DT_SEC;
    fighter.pos.z += fighter.vel.z * FIXED_DT_SEC;
    resolvePillarCollisions(fighter, cfg.hurtboxRadius, state.pillars);
    resolveArenaBounds(fighter, cfg.hurtboxRadius, state, events);

    // Allow dash cancel out of charge
    if (hasFlag(input.justPressed, ActionFlag.Dash) && tryStartDash(fighter, input, fwd, state, events)) {
      return;
    }

    if (hasFlag(input.actions, ActionFlag.Primary)) {
      fighter.chargeFrames += 1;
      if (fighter.chargeFrames >= holdTarget) {
        if (
          fighter.cooldowns.primaryCharged <= 0 &&
          (fighter.mana >= chargedCfg.manaCost || state.training.infiniteMana)
        ) {
          beginSpellAction(fighter, 'primaryCharged', state, events);
        } else if (fighter.mana >= primaryCfg.manaCost || state.training.infiniteMana) {
          beginSpellAction(fighter, 'primary', state, events);
        } else {
          triggerDryFizzle(fighter, chargedCfg.id, events);
        }
      }
    } else {
      // Released before holdTarget -> quick Primary bolt!
      if (fighter.mana >= primaryCfg.manaCost || state.training.infiniteMana) {
        beginSpellAction(fighter, 'primary', state, events);
      } else {
        triggerDryFizzle(fighter, primaryCfg.id, events);
      }
    }
    return;
  }

  // Free control: idle / move / fly / guard
  // 1. Dash cancel / Quick Dash
  if (hasFlag(input.justPressed, ActionFlag.Dash) && tryStartDash(fighter, input, fwd, state, events)) {
    return;
  }

  // 2. Ultimate check
  if (hasFlag(input.justPressed, ActionFlag.Ultimate)) {
    if (beginSpellAction(fighter, 'ultimate', state, events)) {
      return;
    }
  }

  // 3. Special / Heavy / Primary cast inputs
  if (hasFlag(input.justPressed, ActionFlag.Special)) {
    if (beginSpellAction(fighter, 'special', state, events)) return;
    if (fighter.dryFizzleFrames > 0) return;
  }
  if (hasFlag(input.justPressed, ActionFlag.Heavy)) {
    if (beginSpellAction(fighter, 'heavy', state, events)) return;
    if (fighter.dryFizzleFrames > 0) return;
  }
  if (hasFlag(input.justPressed, ActionFlag.Primary)) {
    const primaryCfg = getSpellConfig(fighter.id, 'primary');
    if (fighter.cooldowns.primary <= 0) {
      if (fighter.mana >= primaryCfg.manaCost || state.training.infiniteMana) {
        fighter.action = 'charge';
        fighter.chargeFrames = 1;
        fighter.guardActive = false;
        return;
      }
      triggerDryFizzle(fighter, primaryCfg.id, events);
      return;
    }
  }

  // 4. Defensive Magic (Hex Barrier & Perfect Parry window)
  const minGuardToStart = fighter.maxBarrier * (MANA_RULES.barrierEnableThreshold / 100);
  const canStartGuard =
    !fighter.barrierBroken &&
    fighter.barrier >= minGuardToStart &&
    (fighter.mana > 0 || state.training.infiniteMana);
  const canContinueGuard =
    fighter.guardActive &&
    !fighter.barrierBroken &&
    fighter.barrier > 0 &&
    (fighter.mana > 0 || state.training.infiniteMana);

  if (hasFlag(input.justPressed, ActionFlag.Guard) && canStartGuard) {
    fighter.guardActive = true;
    fighter.parryWindow = MANA_RULES.parryWindowFrames;
    fighter.action = 'guard';
  } else if (hasFlag(input.actions, ActionFlag.Guard) && (canContinueGuard || (!fighter.guardActive && canStartGuard))) {
    if (!fighter.guardActive) {
      fighter.parryWindow = MANA_RULES.parryWindowFrames;
    }
    fighter.guardActive = true;
    fighter.action = 'guard';
  } else {
    fighter.guardActive = false;
  }

  // 5. XZ Movement & vertical Hover / Flight
  const speedMult = fighter.stance === 'unleash' ? MANA_RULES.unleashSpeedMult : 1.0;
  const guardMult = fighter.guardActive ? 0.35 : 1.0;
  applyMovementVelocity(
    fighter,
    input,
    cfg.walkSpeed * speedMult * guardMult,
    cfg.flightSpeed * speedMult * guardMult,
  );

  fighter.pos.x += fighter.vel.x * FIXED_DT_SEC;
  fighter.pos.y += fighter.vel.y * FIXED_DT_SEC;
  fighter.pos.z += fighter.vel.z * FIXED_DT_SEC;

  resolvePillarCollisions(fighter, cfg.hurtboxRadius, state.pillars);
  resolveArenaBounds(fighter, cfg.hurtboxRadius, state, events);

  // Visual lean feedback for renderer
  const moveMag = Math.hypot(input.moveX, input.moveZ);
  fighter.leanX = lerp(fighter.leanX, clamp(input.moveX, -1, 1) * 0.22, 0.2);
  fighter.leanZ = lerp(fighter.leanZ, clamp(input.moveZ, -1, 1) * 0.22, 0.2);

  if (fighter.guardActive) {
    fighter.action = 'guard';
  } else if (!fighter.grounded) {
    fighter.action = 'fly';
  } else if (moveMag > 0.1) {
    fighter.action = 'move';
  } else {
    fighter.action = 'idle';
  }
}

function applyMovementVelocity(
  fighter: FighterState,
  input: InputFrame,
  walkSpeed: number,
  flightSpeed: number,
): void {
  const mx = clamp(input.moveX, -1, 1);
  const mz = clamp(input.moveZ, -1, 1);
  const len = Math.hypot(mx, mz);
  const nx = len > 1 ? mx / len : mx;
  const nz = len > 1 ? mz / len : mz;
  const speed = fighter.grounded ? walkSpeed : flightSpeed;

  fighter.vel.x = nx * speed;
  fighter.vel.z = nz * speed;

  // Vertical flight: Ascend rises smoothly up to ceiling; Descend drops quickly to ground.
  const ascend = hasFlag(input.actions, ActionFlag.Ascend);
  const descend = hasFlag(input.actions, ActionFlag.Descend);
  if (ascend && !descend) {
    fighter.vel.y = 9.4;
    fighter.grounded = false;
  } else if (descend && !ascend) {
    fighter.vel.y = fighter.grounded ? 0 : -12.0;
  } else {
    // Stable hover in mid-air (zero unwanted fall while casting/strafing at altitude)
    fighter.vel.y = 0;
  }
}

function tryStartDash(
  fighter: FighterState,
  input: InputFrame,
  fwd: { x: number; z: number },
  state: SimState,
  events: SimEvent[],
): boolean {
  if (fighter.cooldowns.dash > 0) return false;
  if (fighter.mana < MANA_RULES.dashManaCost && !state.training.infiniteMana) return false;

  const cfg = getFighterConfig(fighter.id);
  const dirXZ =
    Math.hypot(input.moveX, input.moveZ) > 0.1
      ? normalizeXZ(input.moveX, input.moveZ, fwd)
      : fwd;
  const distMult = fighter.stance === 'conceal' ? MANA_RULES.concealDashDistMult : 1.0;
  const dashDist = cfg.dashDistance * distMult;
  const dashSpeed = dashDist / (MANA_RULES.dashDurationFrames * FIXED_DT_SEC);

  fighter.mana = state.training.infiniteMana
    ? fighter.maxMana
    : Math.max(0, fighter.mana - MANA_RULES.dashManaCost);
  fighter.lastCastTick = state.tick;
  fighter.cooldowns.dash = cfg.dashCooldownFrames;
  fighter.dashFrames = MANA_RULES.dashDurationFrames;
  fighter.invulnFrames = Math.max(fighter.invulnFrames, MANA_RULES.dashIFrames);
  fighter.dashDir = { x: dirXZ.x, y: 0, z: dirXZ.z };
  fighter.vel.x = dirXZ.x * dashSpeed;
  fighter.vel.z = dirXZ.z * dashSpeed;
  fighter.vel.y = 0;
  fighter.guardActive = false;
  fighter.chargeFrames = 0;
  fighter.action = 'dash';
  fighter.actionTimer = MANA_RULES.dashDurationFrames;
  fighter.actionDuration = MANA_RULES.dashDurationFrames;
  fighter.yaw = yawFromDirXZ(dirXZ.x, dirXZ.z, fighter.yaw);

  pushAfterimage(state, fighter);
  syncDisplayedMana(fighter);
  events.push({
    type: 'dash',
    slot: fighter.slot,
    pos: getFighterChestPos(fighter),
    dir: { x: dirXZ.x, y: 0, z: dirXZ.z },
    colorHex: cfg.palette.auraColor,
  });
  return true;
}
