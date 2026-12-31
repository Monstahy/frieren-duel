import { ActionFlag, EMPTY_INPUT, type InputFrame } from '../core/inputTypes';
import { stepRngState } from '../core/prng';
import { getAIProfile } from '../data/aiProfiles';
import { getSpellConfig } from '../data/spells';
import { hasLineOfSight } from './collision';
import { getFighterChestPos, getTrueManaScore } from './fighter';
import { distXZ, dotVec3, normalizeXZ } from './math';
import type { AIState, FighterId, SimState } from './types';

export function createAIState(): AIState {
  return {
    reactionTimer: 0,
    decisionTimer: 0,
    strafeSign: 1,
    desiredRange: 13,
    intent: 'circle',
    clashMashCooldown: 0,
    lastUnleashCheckTick: -999,
    altModeTimer: 0,
  };
}

function nextRand(state: SimState): number {
  const step = stepRngState(state.rngState);
  state.rngState = step.state;
  return step.value;
}

function getPreferredRange(id: FighterId): { min: number; max: number } {
  switch (id) {
    case 'fern':
      return { min: 13, max: 21 };
    case 'ubel':
      return { min: 4.5, max: 10.5 };
    case 'aura':
      return { min: 9.5, max: 15.5 };
    case 'serie':
      return { min: 10, max: 17.5 };
    case 'frieren':
    default:
      return { min: 9.5, max: 16.5 };
  }
}

function hasIncomingThreat(state: SimState, slot: 0 | 1): {
  threat: boolean;
  dist: number;
  isBeam: boolean;
  isAuserleseWeighing: boolean;
} {
  const self = state.fighters[slot];
  const selfPos = getFighterChestPos(self);
  let nearest = Infinity;
  let isBeam = false;
  let isAuserleseWeighing = false;

  for (let i = 0; i < state.spells.length; i += 1) {
    const s = state.spells[i]!;
    if (!s.active || s.owner === slot) continue;
    if (s.kind === 'scales_judge' && s.auserleseWeighing && !s.auserleseResolved) {
      isAuserleseWeighing = true;
      continue;
    }
    if (s.warnOnly) continue;
    if (s.kind === 'beam') {
      const toSelf = normalizeXZ(selfPos.x - s.origin.x, selfPos.z - s.origin.z, { x: 1, z: 0 });
      const d = dotVec3({ x: toSelf.x, y: 0, z: toSelf.z }, { x: s.dir.x, y: 0, z: s.dir.z });
      if (d > 0.75) {
        const dist = distXZ(s.origin, selfPos);
        if (dist < nearest) {
          nearest = dist;
          isBeam = true;
        }
      }
      continue;
    }
    const dx = selfPos.x - s.pos.x;
    const dz = selfPos.z - s.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 14) continue;
    const dirDot = (dx * s.dir.x + dz * s.dir.z) / Math.max(0.01, dist);
    if (dirDot > 0.45 && dist < nearest) {
      nearest = dist;
      isBeam = false;
    }
  }

  for (let i = 0; i < state.pendingStrikes.length; i += 1) {
    const st = state.pendingStrikes[i]!;
    if (!st.active || st.owner === slot) continue;
    const dist = distXZ(st.targetPos, selfPos);
    if (dist <= st.radius + 1.5 && dist < nearest) {
      nearest = dist;
    }
  }

  const opp = state.fighters[slot === 0 ? 1 : 0];
  if (opp.activeSpellId === 'aura_auserlese' || opp.activeSpellId === 'aura_weight_of_mana') {
    isAuserleseWeighing = true;
  }

  return {
    threat: nearest < 10.5,
    dist: nearest,
    isBeam,
    isAuserleseWeighing,
  };
}

function buildInput(
  moveX: number,
  moveZ: number,
  held: number,
  justPressed: number,
  justReleased: number,
  clashMash = false,
): InputFrame {
  return {
    moveX,
    moveZ,
    actions: held,
    justPressed,
    justReleased,
    clashMash,
  };
}

function computeTrainingDummyInput(state: SimState, slot: 0 | 1): InputFrame {
  const self = state.fighters[slot];
  const opp = state.fighters[slot === 0 ? 1 : 0];
  const behavior = state.training.dummyBehavior;

  if (behavior === 'stand') {
    return { ...EMPTY_INPUT };
  }
  if (behavior === 'guard') {
    const just = !self.guardActive ? ActionFlag.Guard : 0;
    return buildInput(0, 0, ActionFlag.Guard, just, 0);
  }
  if (behavior === 'conceal') {
    if (self.stance !== 'conceal') {
      const held = self.stanceHoldFrames === 0 ? ActionFlag.ManaStance : 0;
      const just = self.stanceHoldFrames === 0 ? ActionFlag.ManaStance : 0;
      const rel = self.stanceHoldFrames > 0 ? ActionFlag.ManaStance : 0;
      return buildInput(0, 0, held, just, rel);
    }
    return { ...EMPTY_INPUT };
  }
  if (behavior === 'unleash') {
    if (self.stance !== 'unleash') {
      return buildInput(0, 0, ActionFlag.ManaStance, self.stanceHoldFrames === 0 ? ActionFlag.ManaStance : 0, 0);
    }
    return { ...EMPTY_INPUT };
  }
  if (behavior === 'evade') {
    const threat = hasIncomingThreat(state, slot);
    const toOpp = normalizeXZ(opp.pos.x - self.pos.x, opp.pos.z - self.pos.z, { x: 1, z: 0 });
    const strafeX = -toOpp.z;
    const strafeZ = toOpp.x;
    if (threat.threat && self.cooldowns.dash <= 0) {
      return buildInput(strafeX, strafeZ, ActionFlag.Dash, ActionFlag.Dash, 0);
    }
    return buildInput(strafeX * 0.7, strafeZ * 0.7, 0, 0, 0);
  }
  if (behavior === 'counter') {
    const threat = hasIncomingThreat(state, slot);
    if (threat.threat && threat.dist < 6.5) {
      const just = !self.guardActive ? ActionFlag.Guard : 0;
      return buildInput(0, 0, ActionFlag.Guard, just, 0);
    }
    if (self.cooldowns.primary <= 0 && self.action === 'idle') {
      return buildInput(0, 0, ActionFlag.Primary, ActionFlag.Primary, 0);
    }
    if (self.action === 'charge' && self.chargeFrames >= 2) {
      return buildInput(0, 0, 0, 0, ActionFlag.Primary);
    }
    return { ...EMPTY_INPUT };
  }
  return { ...EMPTY_INPUT };
}

/**
 * Generates a deterministic tactical InputFrame for the AI controlling `slot`.
 */
export function computeAIInput(state: SimState, slot: 0 | 1): InputFrame {
  if (state.phase !== 'FIGHTING') {
    return { ...EMPTY_INPUT };
  }
  if (state.mode === 'practice' && slot === 1) {
    return computeTrainingDummyInput(state, slot);
  }

  const ai = state.aiStates[slot];
  const self = state.fighters[slot];
  const opp = state.fighters[slot === 0 ? 1 : 0];
  const profile = getAIProfile(state.difficulty);

  // 1. Beam Clash mashing scaled strictly by difficulty clashMashPerSec
  if (state.beamClash) {
    if (ai.clashMashCooldown > 0) {
      ai.clashMashCooldown -= 1;
      return { ...EMPTY_INPUT };
    }
    const baseInterval = Math.max(6, Math.round(60 / Math.max(1, profile.clashMashPerSec)));
    const jitter = Math.floor(nextRand(state) * 3) - 1;
    ai.clashMashCooldown = Math.max(6, baseInterval + jitter);
    return buildInput(0, 0, ActionFlag.Primary, ActionFlag.Primary, 0, true);
  }

  const threat = hasIncomingThreat(state, slot);

  // 2. Anti-Auserlese Unleash counter during weighing window!
  if (threat.isAuserleseWeighing && self.stance !== 'unleash') {
    const canReverse = getTrueManaScore(self) > getTrueManaScore(opp);
    if (canReverse) {
      if (ai.lastUnleashCheckTick !== state.tick && self.stanceHoldFrames === 0) {
        ai.lastUnleashCheckTick = state.tick;
        if (nextRand(state) < profile.unleashCounterChance) {
          return buildInput(0, 0, ActionFlag.ManaStance, ActionFlag.ManaStance, 0);
        }
      }
      if (self.stanceHoldFrames > 0) {
        return buildInput(0, 0, ActionFlag.ManaStance, 0, 0);
      }
    }
  }

  // Continue charging Primary if already started
  if (self.action === 'charge') {
    const chargedCfg = getSpellConfig(self.id, 'primaryCharged');
    const holdTarget = chargedCfg.chargeHoldFrames ?? 18;
    const shouldReleaseForBolt = self.id === 'fern' && ai.intent !== 'zone' && self.chargeFrames >= 2;
    if (!shouldReleaseForBolt && self.chargeFrames < holdTarget && self.cooldowns.primaryCharged <= 0 && self.mana >= chargedCfg.manaCost) {
      return buildInput(0, 0, ActionFlag.Primary, 0, 0);
    }
    return buildInput(0, 0, 0, 0, ActionFlag.Primary);
  }

  // Continue holding ManaStance until Unleash triggers if already holding
  if (self.stanceHoldFrames > 0 && self.stance !== 'unleash') {
    return buildInput(0, 0, ActionFlag.ManaStance, 0, 0);
  }

  const dist = distXZ(self.pos, opp.pos);
  const toOpp = normalizeXZ(opp.pos.x - self.pos.x, opp.pos.z - self.pos.z, { x: 1, z: 0 });
  const strafe = { x: -toOpp.z * ai.strafeSign, z: toOpp.x * ai.strafeSign };
  const range = getPreferredRange(self.id);

  // Decrement decision/reaction timers
  if (ai.decisionTimer > 0) ai.decisionTimer -= 1;
  if (ai.reactionTimer > 0) ai.reactionTimer -= 1;

  // Periodic strafe flip and intent choice
  if (ai.decisionTimer <= 0) {
    ai.decisionTimer =
      profile.reactionDelayMinFrames +
      Math.floor(
        nextRand(state) *
          Math.max(1, profile.reactionDelayMaxFrames - profile.reactionDelayMinFrames + 1),
      );
    if (nextRand(state) < 0.25) {
      ai.strafeSign = ai.strafeSign === 1 ? -1 : 1;
    }
    if (dist > range.max) ai.intent = 'approach';
    else if (dist < range.min) ai.intent = 'retreat';
    else ai.intent = nextRand(state) < profile.aggression ? 'pressure' : 'circle';
  }

  // 3. Reactive defense against incoming spells
  if (threat.threat && ai.reactionTimer <= 0) {
    const roll = nextRand(state);
    // Serie uses Mistilziela reflection when ready!
    if (self.id === 'serie' && self.cooldowns.special <= 0 && self.mana >= 75 && roll < profile.parryChance + 0.25) {
      ai.reactionTimer = profile.reactionDelayMinFrames + 8;
      return buildInput(0, 0, ActionFlag.Special, ActionFlag.Special, 0);
    }
    if (roll < profile.parryChance && !self.barrierBroken) {
      ai.reactionTimer = profile.reactionDelayMinFrames + 6;
      return buildInput(0, 0, ActionFlag.Guard, ActionFlag.Guard, 0);
    }
    if (roll < profile.parryChance + profile.evadeChance && self.cooldowns.dash <= 0) {
      ai.reactionTimer = profile.reactionDelayMinFrames + 10;
      return buildInput(strafe.x, strafe.z, ActionFlag.Dash, ActionFlag.Dash, 0);
    }
    if (!self.barrierBroken && threat.dist < 7.5 && nextRand(state) < 0.5) {
      return buildInput(0, 0, ActionFlag.Guard, !self.guardActive ? ActionFlag.Guard : 0, 0);
    }
  }

  // Compute movement vector
  let mx = strafe.x * 0.55;
  let mz = strafe.z * 0.55;
  if (ai.intent === 'approach') {
    mx += toOpp.x * 0.8;
    mz += toOpp.z * 0.8;
  } else if (ai.intent === 'retreat') {
    mx -= toOpp.x * 0.7;
    mz -= toOpp.z * 0.7;
  }
  const moveLen = Math.hypot(mx, mz);
  if (moveLen > 1) {
    mx /= moveLen;
    mz /= moveLen;
  }

  let held = 0;
  let just = 0;
  let rel = 0;

  // Occasional flight altitude changes for aerial duels
  if (ai.altModeTimer > 0) {
    ai.altModeTimer -= 1;
    if (self.pos.y < 3.6) held |= ActionFlag.Ascend;
  } else if (self.pos.y > 0.2 && nextRand(state) < 0.015) {
    held |= ActionFlag.Descend;
  } else if (self.grounded && nextRand(state) < 0.008) {
    ai.altModeTimer = 36;
    held |= ActionFlag.Ascend;
  }

  // Early suppression for high-mana characters (Frieren/Serie/Fern)
  if (
    self.stance === 'normal' &&
    profile.suppressionUsage > 0 &&
    (self.id === 'frieren' || self.id === 'serie' || self.id === 'fern') &&
    ai.reactionTimer <= 0 &&
    nextRand(state) < profile.suppressionUsage * 0.03
  ) {
    return buildInput(mx, mz, ActionFlag.ManaStance, ActionFlag.ManaStance, ActionFlag.ManaStance);
  }

  // 4. Offensive actions when ready
  if (ai.reactionTimer <= 0 && (self.action === 'idle' || self.action === 'move' || self.action === 'fly')) {
    const actionRoll = nextRand(state);

    // Ultimate burst when resonance = 100 and in range
    const ultCfg = getSpellConfig(self.id, 'ultimate');
    if (
      self.resonance >= self.maxResonance &&
      self.mana >= ultCfg.manaCost &&
      dist <= ultCfg.range * 0.9 &&
      actionRoll < profile.aggression * 0.45
    ) {
      ai.reactionTimer = profile.reactionDelayMaxFrames;
      return buildInput(mx, mz, ActionFlag.Ultimate, ActionFlag.Ultimate, 0);
    }

    // Punish guarding opponent with Heavy guard-break or Übel's Sorganeil
    if (opp.guardActive && !opp.barrierBroken) {
      if (
        self.id === 'ubel' &&
        self.cooldowns.special <= 0 &&
        dist <= 18 &&
        hasLineOfSight(getFighterChestPos(self), getFighterChestPos(opp), state.pillars)
      ) {
        ai.reactionTimer = profile.reactionDelayMinFrames + 8;
        return buildInput(mx, mz, ActionFlag.Special, ActionFlag.Special, 0);
      }
      if (self.cooldowns.heavy <= 0 && nextRand(state) < profile.heavyVsGuardChance) {
        ai.reactionTimer = profile.reactionDelayMinFrames + 8;
        return buildInput(mx, mz, ActionFlag.Heavy, ActionFlag.Heavy, 0);
      }
    }

    // Character-specific tactical Special
    const specCfg = getSpellConfig(self.id, 'special');
    if (self.cooldowns.special <= 0 && self.mana >= specCfg.manaCost && actionRoll < profile.aggression * 0.16) {
      if (self.id === 'ubel') {
        if (dist <= 18 && hasLineOfSight(getFighterChestPos(self), getFighterChestPos(opp), state.pillars)) {
          just |= ActionFlag.Special;
          held |= ActionFlag.Special;
        }
      } else if (self.id === 'aura') {
        if (dist <= 17 && opp.stance === 'conceal') {
          just |= ActionFlag.Special;
          held |= ActionFlag.Special;
        }
      } else if (self.id === 'frieren' || self.id === 'fern') {
        just |= ActionFlag.Special;
        held |= ActionFlag.Special;
      }
    }

    // Heavy spell
    const heavyCfg = getSpellConfig(self.id, 'heavy');
    if (
      just === 0 &&
      self.cooldowns.heavy <= 0 &&
      self.mana >= heavyCfg.manaCost &&
      dist <= heavyCfg.range * 0.9 &&
      actionRoll < profile.aggression * 0.25
    ) {
      just |= ActionFlag.Heavy;
      held |= ActionFlag.Heavy;
    }

    // Primary tap / hold beam
    const primCfg = getSpellConfig(self.id, 'primary');
    if (
      just === 0 &&
      self.cooldowns.primary <= 0 &&
      self.mana >= primCfg.manaCost &&
      nextRand(state) < profile.aggression * 0.55
    ) {
      just |= ActionFlag.Primary;
      held |= ActionFlag.Primary;
    }

    if (just !== 0) {
      ai.reactionTimer =
        profile.reactionDelayMinFrames +
        Math.floor(
          nextRand(state) *
            Math.max(1, profile.reactionDelayMaxFrames - profile.reactionDelayMinFrames),
        );
    }
  }

  return buildInput(mx, mz, held, just, rel);
}
