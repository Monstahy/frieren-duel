import type { SimEvent } from '../contracts';
import { FIXED_DT_SEC } from '../core/fixedLoop';
import { MANA_RULES, getFighterConfig } from '../data/roster';
import { getSpellConfig } from '../data/spells';
import {
  FIGHTER_CHEST_OFFSET_Y,
  FIGHTER_HEIGHT,
  raycastPillars,
  resolveArenaBounds,
  resolvePillarCollisions,
} from './collision';
import {
  addResonance,
  getFighterChestPos,
  getTrueManaScore,
  getVisibleManaScore,
  pushAfterimage,
  setManaStance,
  syncDisplayedMana,
  triggerGuardShatter,
} from './fighter';
import {
  DEG_TO_RAD,
  RAD_TO_DEG,
  addVec3,
  clamp,
  distVec3,
  distXZ,
  dotVec3,
  isTargetInCone,
  lenVec3,
  normalizeVec3,
  normalizeXZ,
  pointToSegmentDistSq,
  rotateDirToward,
  rotateVecXZ,
  scaleVec3,
  segmentIntersectsFighter,
  subVec3,
  yawFromDirXZ,
} from './math';
import type {
  FighterState,
  PendingStrike,
  SimState,
  SpellInstance,
  SpellSlot,
  Vec3,
} from './types';

function allocUid(state: SimState): number {
  const uid = state.nextUid;
  state.nextUid += 1;
  return uid;
}

export function getComboScaling(comboCount: number): number {
  if (comboCount <= 1) return 1.0;
  if (comboCount === 2) return 0.9;
  if (comboCount === 3) return 0.8;
  if (comboCount === 4) return 0.7;
  return Math.max(0.5, 0.6);
}

function aimDir(from: Vec3, to: Vec3, fallback: Vec3 = { x: 1, y: 0, z: 0 }): Vec3 {
  return normalizeVec3(subVec3(to, from), fallback);
}

function computeMovingMaxAge(speed: number, range: number, activeFrames: number): number {
  if (speed > 0 && range > 0) {
    return Math.max(12, Math.ceil((range / speed) * 60) + 4);
  }
  return Math.max(1, activeFrames);
}

function pushCallout(
  state: SimState,
  events: SimEvent[],
  text: string,
  slot: 0 | 1 | null,
  colorHex?: string,
): void {
  state.lastCallout = text;
  state.lastCalloutTimer = 60;
  events.push({ type: 'callout', text, slot, colorHex });
}

interface HitParams {
  attackerSlot: 0 | 1;
  target: FighterState;
  spellId: string;
  pos: Vec3;
  rawDamage: number;
  chipDamage: number;
  guardDamage: number;
  knockbackDir: Vec3;
  knockbackSpeed: number;
  hitstopFrames: number;
  hitstunFrames: number;
  colorHex: string;
  heavy: boolean;
  unblockable?: boolean;
  bypassBarrier?: boolean;
  guardBreak?: boolean;
  comboStepKey: number;
  isBeam?: boolean;
  isSkyStrike?: boolean;
  isUltimate?: boolean;
  reflected?: boolean;
  spellInstance?: SpellInstance;
  pendingStrike?: PendingStrike;
}

function reflectSpellInstance(
  spell: SpellInstance,
  defender: FighterState,
  attacker: FighterState,
  source: 'parry' | 'mistilziela',
  speedMult: number,
  damageMult: number,
  state: SimState,
  events: SimEvent[],
): void {
  const newOrigin = getFighterChestPos(defender);
  const newDir = aimDir(newOrigin, getFighterChestPos(attacker), scaleVec3(spell.dir, -1));
  spell.owner = defender.slot;
  spell.origin = newOrigin;
  spell.pos = addVec3(newOrigin, scaleVec3(newDir, 0.9));
  spell.dir = newDir;
  spell.speed *= speedMult;
  spell.damage *= damageMult;
  spell.chipDamage *= damageMult;
  spell.guardDamage *= damageMult;
  spell.reflected = true;
  spell.hitTargets = [];
  spell.lastHitTickByTarget = [-999, -999];
  spell.age = 0;
  spell.maxAge = computeMovingMaxAge(spell.speed, spell.maxRange, Math.max(24, spell.maxAge));

  events.push({
    type: 'spellReflected',
    slot: defender.slot,
    spellId: spell.spellId,
    pos: newOrigin,
    source,
  });
  if (source === 'mistilziela') {
    state.hitstopFrames = Math.max(state.hitstopFrames, 6);
    pushCallout(state, events, 'MISTILZIELA!', defender.slot, '#FFD966');
    events.push({ type: 'hitstop', frames: 6, intensity: 0.7 });
  }
}

function applyHit(state: SimState, events: SimEvent[], p: HitParams): boolean {
  const attacker = state.fighters[p.attackerSlot];
  const target = p.target;
  const targetCfg = getFighterConfig(target.id);

  if (target.action === 'ko' || state.phase !== 'FIGHTING') return false;

  // Dash / wake-up / cut-in i-frames
  if (target.invulnFrames > 0) return false;

  // Serie's Mistilziela mirror reflection
  if (target.reflectFrames > 0 && !p.reflected && p.spellId !== 'ubel_spear_staff_rend') {
    if (p.isUltimate && p.spellId !== 'aura_weight_of_mana') {
      // Spec §7.1: Mistilziela halves non-Auserlese Ultimate damage rather than full-reflect
      p.rawDamage *= 0.5;
      p.chipDamage *= 0.5;
    } else if (p.spellInstance) {
      const cfg = getSpellConfig(target.id, 'special');
      const mult = cfg.reflectMult ?? 1.25;
      reflectSpellInstance(p.spellInstance, target, attacker, 'mistilziela', mult, mult, state, events);
      return true;
    } else if (p.pendingStrike) {
      // Reflect Judradjim sky strike downward onto attacker's XZ!
      const atkPos = { x: attacker.pos.x, y: attacker.pos.y, z: attacker.pos.z };
      state.pendingStrikes.push({
        uid: allocUid(state),
        owner: target.slot,
        spellId: p.pendingStrike.spellId,
        slot: p.pendingStrike.slot,
        kind: 'sky_strike',
        targetPos: atkPos,
        radius: p.pendingStrike.radius,
        delayFrames: 10,
        age: 0,
        active: true,
        damage: p.pendingStrike.damage * 1.25,
        chipDamage: p.pendingStrike.chipDamage * 1.25,
        guardDamage: p.pendingStrike.guardDamage,
        colorHex: '#FFD966',
        accentColorHex: '#FFFFFF',
        knockback: p.pendingStrike.knockback,
        hitstopFrames: p.pendingStrike.hitstopFrames,
        hitstunFrames: p.pendingStrike.hitstunFrames,
        comboStepKey: allocUid(state),
        powerMult: 1.0,
        concealBonus: false,
        reflected: true,
        ignorePillars: true,
      });
      events.push({
        type: 'spellReflected',
        slot: target.slot,
        spellId: p.pendingStrike.spellId,
        pos: getFighterChestPos(target),
        source: 'mistilziela',
      });
      pushCallout(state, events, 'MISTILZIELA!', target.slot, '#FFD966');
      p.pendingStrike.active = false;
      return true;
    }
  }

  // Perfect Parry (0..8f tap before impact) — does not block unblockable / bind / command / ultimates
  if (target.parryWindow > 0 && !p.unblockable && !p.bypassBarrier && !p.isUltimate) {
    target.parryCount += 1;
    let resGain: number = MANA_RULES.resonanceOnParry;
    let reflected = false;

    if (p.isSkyStrike) {
      resGain = 14;
      if (p.pendingStrike) p.pendingStrike.active = false;
    } else if (p.isBeam && p.spellInstance) {
      resGain = 15;
      // Deflect charged beam upward into the sky
      p.spellInstance.dir = normalizeVec3({ x: p.spellInstance.dir.x * 0.2, y: 0.95, z: p.spellInstance.dir.z * 0.2 });
      p.spellInstance.active = false;
      p.spellInstance.reflected = true;
      reflected = true;
    } else if (p.spellInstance && p.spellInstance.kind === 'bolt') {
      reflectSpellInstance(p.spellInstance, target, attacker, 'parry', 1.15, 1.0, state, events);
      reflected = true;
    } else if (p.spellInstance && (p.spellInstance.kind === 'cone' || p.spellInstance.kind === 'slash')) {
      // Heavy/physical-mass parry reduces guard dmg by 75%, no reflect
      const reduced = p.guardDamage * 0.25 * targetCfg.barrierDrainMult;
      target.barrier = Math.max(0, target.barrier - reduced);
      target.barrierRegenDelay = MANA_RULES.barrierRegenDelayFrames;
    }

    addResonance(target, resGain);
    target.action = 'parry';
    target.actionTimer = 10;
    target.actionDuration = 10;
    target.parryWindow = 0;

    state.hitstopFrames = Math.max(state.hitstopFrames, 6);
    pushCallout(state, events, 'PARRY!', target.slot, '#6EE7B7');
    events.push({
      type: 'perfectParry',
      target: target.slot,
      pos: p.pos,
      reflected,
      isBeam: p.isBeam,
    });
    events.push({ type: 'hitstop', frames: 6, intensity: 0.7 });
    return true;
  }

  // Standard Hex Barrier Block
  if (target.guardActive && !target.barrierBroken && !p.unblockable && !p.bypassBarrier) {
    const drain = p.guardDamage * targetCfg.barrierDrainMult;
    target.barrier = Math.max(0, target.barrier - drain);
    target.barrierRegenDelay = MANA_RULES.barrierRegenDelayFrames;

    // Physical-mass / Mistilziela partial chip note for Spear-Staff Rend vs Mistilziela
    const chip = Math.round(p.chipDamage);
    if (chip > 0 && !state.training.infiniteHp) {
      target.hp = Math.max(0, target.hp - chip);
    }
    addResonance(attacker, MANA_RULES.resonanceOnBlock);
    addResonance(target, Math.round(MANA_RULES.resonanceOnHurt * 0.35));

    events.push({
      type: 'shieldBlock',
      target: target.slot,
      pos: p.pos,
      guardLeft: target.barrier,
      guardDamage: drain,
      colorHex: p.colorHex,
    });
    if (chip > 0) {
      events.push({
        type: 'spellHit',
        attacker: p.attackerSlot,
        target: target.slot,
        spellId: p.spellId,
        pos: p.pos,
        damage: chip,
        chip: true,
        heavy: false,
        comboCount: attacker.comboCount,
        scaling: 1,
        colorHex: p.colorHex,
      });
    }

    if (target.barrier <= 0) {
      triggerGuardShatter(target, state, events);
    } else {
      // Push blocker slightly backward
      const pushXZ = normalizeXZ(p.knockbackDir.x, p.knockbackDir.z, { x: 1, z: 0 });
      target.vel.x += pushXZ.x * Math.min(8, p.knockbackSpeed * 0.35);
      target.vel.z += pushXZ.z * Math.min(8, p.knockbackSpeed * 0.35);
      state.hitstopFrames = Math.max(state.hitstopFrames, Math.max(2, Math.floor(p.hitstopFrames * 0.6)));
    }
    return true;
  }

  // Clean Hit!
  // Determine whether this increments combo count (multi-hit same comboStepKey counts as 1 step)
  const isNewComboStep =
    p.comboStepKey !== (target as FighterState & { _lastStepKey?: number })._lastStepKey ||
    (target.hitstunFrames <= 0 && target.bindFrames <= 0);
  if (isNewComboStep) {
    if (target.hitstunFrames > 0 || target.bindFrames > 0 || target.action === 'shatter') {
      attacker.comboCount += 1;
    } else {
      attacker.comboCount = 1;
      attacker.comboDamage = 0;
    }
    attacker.comboTimer = 0;
    (target as FighterState & { _lastStepKey?: number })._lastStepKey = p.comboStepKey;
  }

  const scaling = getComboScaling(attacker.comboCount);
  let damage = p.rawDamage * scaling;

  // Mistilziela partial chip for spear-staff rend physical lunge
  if (target.reflectFrames > 0 && p.spellId === 'ubel_spear_staff_rend') {
    damage *= 0.25;
  }

  // Unblockable attack shatters active barrier on hit (e.g., The Height of Magic)
  if (p.unblockable && target.guardActive && !target.barrierBroken) {
    triggerGuardShatter(target, state, events);
  }

  damage = Math.max(1, Math.round(damage));
  if (!state.training.infiniteHp) {
    target.hp = Math.max(0, target.hp - damage);
  }
  // Reset barrier regeneration delay (1.0s) on clean hit to reward sustained pressure
  target.barrierRegenDelay = Math.max(target.barrierRegenDelay, 60);

  attacker.comboDamage += damage;
  attacker.lastHitDamage = damage;
  attacker.lastComboScaling = scaling;
  attacker.roundDamageDealt += damage;
  attacker.matchDamageDealt += damage;
  attacker.dpsWindowDamage += damage;
  if (attacker.dpsWindowFrames === 0) attacker.dpsWindowFrames = 1;

  addResonance(attacker, MANA_RULES.resonanceOnHit);
  addResonance(target, MANA_RULES.resonanceOnHurt);

  // Hitstun / Knockdown / Knockback
  const fernBonusStun = p.spellId === 'fern_rapid_zoltraak' && attacker.rapidChainCount === 3 ? 4 : 0;
  const totalStun = p.hitstunFrames + fernBonusStun;
  const shouldKnockdown = p.heavy && p.knockbackSpeed >= 18;
  const kbXZ = normalizeXZ(p.knockbackDir.x, p.knockbackDir.z, { x: attacker.lastForwardXZ.x, z: attacker.lastForwardXZ.z });

  if (target.bindFrames <= 0) {
    target.action = shouldKnockdown ? 'knockdown' : 'hitstun';
    target.hitstunFrames = Math.max(target.hitstunFrames, totalStun);
    target.actionTimer = target.hitstunFrames;
    target.actionDuration = target.hitstunFrames;
    target.activeSpellSlot = null;
    target.activeSpellId = null;
    target.chargeFrames = 0;
    target.guardActive = false;
    target.vel.x = kbXZ.x * p.knockbackSpeed;
    target.vel.z = kbXZ.z * p.knockbackSpeed;
    if (shouldKnockdown) {
      target.vel.y = Math.max(target.vel.y, 4.0);
      target.grounded = false;
    }
    target.wallBouncedThisStun = false;
  }

  state.hitstopFrames = Math.max(state.hitstopFrames, p.hitstopFrames);
  events.push({
    type: 'spellHit',
    attacker: p.attackerSlot,
    target: target.slot,
    spellId: p.spellId,
    pos: p.pos,
    damage,
    chip: false,
    heavy: p.heavy,
    comboCount: attacker.comboCount,
    scaling,
    colorHex: p.colorHex,
  });
  events.push({
    type: 'hitstop',
    frames: p.hitstopFrames,
    intensity: clamp(p.hitstopFrames / 12, 0.25, 1),
  });
  return true;
}

/**
 * Spawns spell entities / instant effects when a fighter finishes startupFrames.
 */
export function spawnSpell(
  caster: FighterState,
  slot: SpellSlot,
  state: SimState,
  events: SimEvent[],
): void {
  const target = state.fighters[caster.slot === 0 ? 1 : 0];
  const cfg = getSpellConfig(caster.id, slot);
  const origin = getFighterChestPos(caster);
  const targetChest = getFighterChestPos(target);
  const forward = aimDir(origin, targetChest, { x: caster.lastForwardXZ.x, y: 0, z: caster.lastForwardXZ.z });

  const powerMult =
    caster.stance === 'unleash' && slot !== 'ultimate' ? MANA_RULES.unleashPowerMult : 1.0;
  const isOffensive = cfg.damage > 0 || cfg.kind === 'bind_ray';
  const concealBonus = isOffensive && caster.concealFirstHitReady;
  if (concealBonus) {
    caster.concealFirstHitReady = false;
  }
  const concealMult = concealBonus ? MANA_RULES.concealFirstHitMult : 1.0;
  const totalMult = powerMult * concealMult;
  const comboStepKey = allocUid(state);

  events.push({
    type: 'spellCast',
    slot: caster.slot,
    spellId: cfg.id,
    spellSlot: slot,
    pos: origin,
    dir: forward,
    colorHex: cfg.colorHex,
    heavy: slot === 'heavy' || slot === 'ultimate',
  });

  // 1. Fern's Concealed Flight Step: instant conceal + lateral blink + angled bolt
  if (cfg.id === 'fern_concealed_step') {
    const lockFrames = cfg.concealLockFrames ?? 90;
    setManaStance(caster, 'conceal', state, events, false);
    caster.concealLockFrames = Math.max(caster.concealLockFrames, lockFrames);
    caster.concealFirstHitReady = true;

    const sideSign = state.tick % 2 === 0 ? 1 : -1;
    const horiz = normalizeXZ(forward.x, forward.z, { x: 1, z: 0 });
    const lateral = { x: -horiz.z * sideSign, z: horiz.x * sideSign };
    const dist = cfg.blinkDistance ?? 8.5;

    pushAfterimage(state, caster);
    caster.pos.x += lateral.x * dist;
    caster.pos.z += lateral.z * dist;
    caster.invulnFrames = Math.max(caster.invulnFrames, 8);
    resolvePillarCollisions(caster, getFighterConfig(caster.id).hurtboxRadius, state.pillars);
    resolveArenaBounds(caster, getFighterConfig(caster.id).hurtboxRadius, state, events);
    pushAfterimage(state, caster);

    const blinkOrigin = getFighterChestPos(caster);
    const angledDir = aimDir(blinkOrigin, targetChest, forward);
    const maxAge = computeMovingMaxAge(cfg.speed, cfg.range, cfg.activeFrames);
    state.spells.push({
      uid: allocUid(state),
      owner: caster.slot,
      spellId: cfg.id,
      slot,
      kind: 'bolt',
      origin: blinkOrigin,
      pos: addVec3(blinkOrigin, scaleVec3(angledDir, 0.8)),
      dir: angledDir,
      length: 1.5,
      radius: cfg.radius,
      width: cfg.width,
      age: 0,
      maxAge,
      active: true,
      colorHex: cfg.colorHex,
      accentColorHex: cfg.accentColorHex,
      damage: cfg.damage * totalMult,
      chipDamage: cfg.chipDamage * totalMult,
      guardDamage: cfg.guardDamage,
      clashEligible: false,
      clashPriority: cfg.clashPriority,
      speed: cfg.speed,
      maxRange: cfg.range,
      homingDegPerSec: cfg.homingDegPerSec ?? 4,
      knockback: cfg.knockback,
      hitstopFrames: cfg.hitstopFrames,
      hitstunFrames: cfg.hitstunFrames,
      comboStepKey,
      hitTargets: [],
      lastHitTickByTarget: [-999, -999],
      powerMult,
      concealBonus,
    });
    return;
  }

  // 2. Übel forward lunge moves (Spear-Staff Rend & Imagined Severance)
  if (cfg.lungeDistance && cfg.lungeDistance > 0) {
    const horiz = normalizeXZ(forward.x, forward.z, { x: 1, z: 0 });
    const distToTarget = distXZ(caster.pos, target.pos);
    const lunge = Math.min(cfg.lungeDistance, Math.max(0, distToTarget - 1.6));
    pushAfterimage(state, caster);
    caster.pos.x += horiz.x * lunge;
    caster.pos.z += horiz.z * lunge;
    resolvePillarCollisions(caster, getFighterConfig(caster.id).hurtboxRadius, state.pillars);
    resolveArenaBounds(caster, getFighterConfig(caster.id).hurtboxRadius, state, events);
    caster.yaw = yawFromDirXZ(horiz.x, horiz.z, caster.yaw);
    pushAfterimage(state, caster);
  }

  // 3. Frieren's Judradjim: 3 delayed sky-lock lightning strikes
  if (cfg.kind === 'sky_strike') {
    const count = cfg.projectileCount ?? 3;
    const baseDelay = cfg.delayFrames ?? 14;
    const interval = cfg.multiHitInterval ?? 8;
    const perDmg = (cfg.perHitDamage ?? cfg.damage / count) * totalMult;
    const offsets: Array<{ x: number; z: number }> = [
      { x: 0, z: 0 },
      { x: target.vel.x * 0.25 + 1.1, z: target.vel.z * 0.25 - 0.6 },
      { x: target.vel.x * 0.45 - 1.0, z: target.vel.z * 0.45 + 0.7 },
    ];
    for (let i = 0; i < count; i += 1) {
      const off = offsets[i] ?? { x: 0, z: 0 };
      const tx = target.pos.x + off.x;
      const tz = target.pos.z + off.z;
      const targetPos: Vec3 = { x: tx, y: Math.max(0, target.pos.y), z: tz };
      const delay = baseDelay + i * interval;
      state.pendingStrikes.push({
        uid: allocUid(state),
        owner: caster.slot,
        spellId: cfg.id,
        slot,
        kind: 'sky_strike',
        targetPos,
        radius: cfg.radius,
        delayFrames: delay,
        age: 0,
        active: true,
        damage: perDmg,
        chipDamage: (cfg.chipDamage / count) * totalMult,
        guardDamage: cfg.guardDamage / count,
        colorHex: cfg.colorHex,
        accentColorHex: cfg.accentColorHex,
        knockback: cfg.knockback,
        hitstopFrames: cfg.hitstopFrames,
        hitstunFrames: cfg.hitstunFrames,
        comboStepKey,
        powerMult,
        concealBonus,
        ignorePillars: true,
      });
      // Visual warning glyph SpellInstance for renderer
      state.spells.push({
        uid: allocUid(state),
        owner: caster.slot,
        spellId: cfg.id,
        slot,
        kind: 'sky_strike',
        origin: { x: tx, y: targetPos.y + 11, z: tz },
        pos: targetPos,
        dir: { x: 0, y: -1, z: 0 },
        length: 11,
        radius: cfg.radius,
        width: cfg.width,
        age: 0,
        maxAge: delay + 10,
        active: true,
        colorHex: cfg.colorHex,
        accentColorHex: cfg.accentColorHex,
        warnOnly: true,
        damage: 0,
        chipDamage: 0,
        guardDamage: 0,
        clashPriority: 0,
        speed: 0,
        maxRange: cfg.range,
        homingDegPerSec: 0,
        knockback: 0,
        hitstopFrames: 0,
        hitstunFrames: 0,
        comboStepKey,
        hitTargets: [],
        lastHitTickByTarget: [-999, -999],
        powerMult,
        concealBonus,
      });
    }
    return;
  }

  // 4. Serie's Mistilziela mirror dome
  if (cfg.kind === 'reflect_pulse') {
    caster.reflectFrames = cfg.activeFrames;
    state.spells.push({
      uid: allocUid(state),
      owner: caster.slot,
      spellId: cfg.id,
      slot,
      kind: 'reflect_pulse',
      origin,
      pos: origin,
      dir: forward,
      length: cfg.radius * 2,
      radius: cfg.radius,
      width: cfg.width,
      age: 0,
      maxAge: cfg.activeFrames,
      active: true,
      colorHex: cfg.colorHex,
      accentColorHex: cfg.accentColorHex,
      damage: 0,
      chipDamage: 0,
      guardDamage: 0,
      clashPriority: 0,
      speed: 0,
      maxRange: cfg.range,
      homingDegPerSec: 0,
      knockback: 0,
      hitstopFrames: 0,
      hitstunFrames: 0,
      comboStepKey,
      hitTargets: [],
      lastHitTickByTarget: [-999, -999],
      powerMult,
      concealBonus,
    });
    return;
  }

  // 5. Übel's Sorganeil (strict pillar LoS & angle <= 50° check)
  if (cfg.kind === 'bind_ray') {
    const distance = distVec3(origin, targetChest);
    const maxAngleDeg = cfg.coneAngleDeg ?? 50;
    const toTargetDir = aimDir(origin, targetChest, forward);
    const casterFwd: Vec3 = { x: Math.sin(caster.yaw), y: 0, z: Math.cos(caster.yaw) };
    const cosAngle = clamp(dotVec3(normalizeVec3(casterFwd), normalizeVec3({ x: toTargetDir.x, y: 0, z: toTargetDir.z })), -1, 1);
    const angleDeg = Math.acos(cosAngle) * RAD_TO_DEG;

    let blockedReason: 'range' | 'angle' | 'pillar' | null = null;
    let rayLen = Math.min(cfg.range, distance);
    if (distance > cfg.range + getFighterConfig(target.id).hurtboxRadius) {
      blockedReason = 'range';
    } else if (angleDeg > maxAngleDeg) {
      blockedReason = 'angle';
    } else {
      const pillarHit = raycastPillars(origin, targetChest, state.pillars);
      if (pillarHit) {
        blockedReason = 'pillar';
        rayLen = distVec3(origin, pillarHit.point);
      }
    }

    state.spells.push({
      uid: allocUid(state),
      owner: caster.slot,
      spellId: cfg.id,
      slot,
      kind: 'bind_ray',
      origin,
      pos: addVec3(origin, scaleVec3(toTargetDir, rayLen * 0.5)),
      dir: toTargetDir,
      length: Math.max(0.5, rayLen),
      radius: cfg.radius,
      width: cfg.width,
      age: 0,
      maxAge: cfg.activeFrames + 6,
      active: true,
      colorHex: cfg.colorHex,
      accentColorHex: cfg.accentColorHex,
      warnOnly: blockedReason !== null,
      damage: blockedReason ? 0 : cfg.damage * totalMult,
      chipDamage: 0,
      guardDamage: 0,
      bypassBarrier: true,
      clashPriority: 0,
      speed: 0,
      maxRange: cfg.range,
      homingDegPerSec: 0,
      knockback: 0,
      hitstopFrames: cfg.hitstopFrames,
      hitstunFrames: cfg.hitstunFrames,
      comboStepKey,
      hitTargets: [],
      lastHitTickByTarget: [-999, -999],
      powerMult,
      concealBonus,
      sorganeilChecked: true,
    });

    if (blockedReason) {
      events.push({
        type: 'sorganeilBlocked',
        attacker: caster.slot,
        target: target.slot,
        pos: targetChest,
        reason: blockedReason,
      });
      pushCallout(
        state,
        events,
        blockedReason === 'range' ? 'OUT OF RANGE' : 'OBSCURED!',
        caster.slot,
        '#94A3B8',
      );
      return;
    }

    // Evade via i-frames
    if (target.invulnFrames > 0) return;

    const bindFrames = cfg.bindDurationFrames ?? 75;
    // Mistilziela reflects Sorganeil right back onto Übel!
    if (target.reflectFrames > 0) {
      caster.bindFrames = bindFrames;
      caster.action = 'bound';
      caster.vel = { x: 0, y: 0, z: 0 };
      if (!state.training.infiniteHp) {
        caster.hp = Math.max(0, caster.hp - Math.round(cfg.damage * 1.25));
      }
      events.push({
        type: 'spellReflected',
        slot: target.slot,
        spellId: cfg.id,
        pos: targetChest,
        source: 'mistilziela',
      });
      events.push({
        type: 'sorganeilBind',
        attacker: target.slot,
        target: caster.slot,
        pos: origin,
        durationFrames: bindFrames,
      });
      pushCallout(state, events, 'MISTILZIELA!', target.slot, '#FFD966');
      return;
    }

    target.bindFrames = bindFrames;
    target.action = 'bound';
    target.guardActive = false;
    target.chargeFrames = 0;
    target.vel = { x: 0, y: 0, z: 0 };
    if (!state.training.infiniteHp) {
      target.hp = Math.max(0, target.hp - Math.round(cfg.damage * totalMult));
    }
    caster.roundDamageDealt += Math.round(cfg.damage * totalMult);
    caster.matchDamageDealt += Math.round(cfg.damage * totalMult);
    addResonance(caster, MANA_RULES.resonanceOnHit);
    addResonance(target, MANA_RULES.resonanceOnHurt);
    events.push({
      type: 'sorganeilBind',
      attacker: caster.slot,
      target: target.slot,
      pos: targetChest,
      durationFrames: bindFrames,
    });
    pushCallout(state, events, 'BOUND!', caster.slot, cfg.colorHex);
    return;
  }

  // 6. Aura's Auserlese & Weight of Mana — Scales of Obedience weighing spell
  if (cfg.kind === 'scales_judge') {
    const weighFrames = cfg.weighWindowFrames ?? 20;
    state.spells.push({
      uid: allocUid(state),
      owner: caster.slot,
      spellId: cfg.id,
      slot,
      kind: 'scales_judge',
      origin,
      pos: addVec3(targetChest, { x: 0, y: 2.2, z: 0 }),
      dir: forward,
      length: Math.min(cfg.range, distVec3(origin, targetChest)),
      radius: cfg.radius,
      width: cfg.width,
      age: 0,
      maxAge: weighFrames + 16,
      active: true,
      colorHex: cfg.colorHex,
      accentColorHex: cfg.accentColorHex,
      damage: cfg.damage * totalMult,
      chipDamage: cfg.chipDamage * totalMult,
      guardDamage: 0,
      bypassBarrier: true,
      clashPriority: cfg.clashPriority,
      speed: 0,
      maxRange: cfg.range,
      homingDegPerSec: 0,
      knockback: cfg.knockback,
      hitstopFrames: cfg.hitstopFrames,
      hitstunFrames: cfg.hitstunFrames,
      comboStepKey,
      hitTargets: [],
      lastHitTickByTarget: [-999, -999],
      powerMult,
      concealBonus,
      auserleseResolved: false,
      auserleseWeighing: true,
      auserleseIsUlt: slot === 'ultimate',
    });
    return;
  }

  // 7. Charged Beams (kind === 'beam')
  if (cfg.kind === 'beam') {
    const muzzle = addVec3(origin, scaleVec3(forward, 0.8));
    const maxEnd = addVec3(muzzle, scaleVec3(forward, cfg.range));
    const pHit = raycastPillars(muzzle, maxEnd, state.pillars);
    const beamLen = pHit ? Math.max(0.5, distVec3(muzzle, pHit.point)) : cfg.range;
    state.spells.push({
      uid: allocUid(state),
      owner: caster.slot,
      spellId: cfg.id,
      slot,
      kind: 'beam',
      origin: muzzle,
      pos: addVec3(muzzle, scaleVec3(forward, beamLen * 0.5)),
      dir: forward,
      length: Math.min(2.0, beamLen),
      radius: cfg.radius,
      width: cfg.width,
      age: 0,
      maxAge: cfg.activeFrames,
      active: true,
      colorHex: cfg.colorHex,
      accentColorHex: cfg.accentColorHex,
      damage: cfg.damage * totalMult,
      chipDamage: cfg.chipDamage * totalMult,
      guardDamage: cfg.guardDamage,
      clashEligible: cfg.clashEligible,
      clashPriority: cfg.clashPriority,
      speed: 0,
      maxRange: cfg.range,
      homingDegPerSec: 0,
      knockback: cfg.knockback,
      hitstopFrames: cfg.hitstopFrames,
      hitstunFrames: cfg.hitstunFrames,
      comboStepKey,
      hitTargets: [],
      lastHitTickByTarget: [-999, -999],
      powerMult,
      concealBonus,
    });
    return;
  }

  // 8. Frieren's Ultimate: The Height of Magic (instant sightline cone, 24m max, unblockable crush)
  if (cfg.id === 'frieren_height_of_magic') {
    const halfCone = (cfg.coneAngleDeg ?? 45) * 0.5;
    const targetRadius = getFighterConfig(target.id).hurtboxRadius;
    const coneCheck = isTargetInCone(origin, forward, targetChest, cfg.range, halfCone, targetRadius);
    const pillarBlock = raycastPillars(origin, targetChest, state.pillars);
    const length = Math.min(cfg.range, coneCheck.distance);
    state.spells.push({
      uid: allocUid(state),
      owner: caster.slot,
      spellId: cfg.id,
      slot,
      kind: 'ultimate',
      origin,
      pos: addVec3(origin, scaleVec3(forward, Math.max(2, length * 0.5))),
      dir: forward,
      length: Math.max(2, Math.min(cfg.range, coneCheck.inCone ? length : cfg.range)),
      radius: cfg.radius,
      width: cfg.width,
      age: 0,
      maxAge: cfg.activeFrames,
      active: true,
      colorHex: cfg.colorHex,
      accentColorHex: cfg.accentColorHex,
      damage: cfg.damage * totalMult,
      chipDamage: cfg.chipDamage * totalMult,
      guardDamage: cfg.guardDamage,
      guardBreak: true,
      unblockable: true,
      clashPriority: cfg.clashPriority,
      speed: 0,
      maxRange: cfg.range,
      homingDegPerSec: 0,
      knockback: cfg.knockback,
      hitstopFrames: cfg.hitstopFrames,
      hitstunFrames: cfg.hitstunFrames,
      coneAngleDeg: cfg.coneAngleDeg,
      comboStepKey,
      hitTargets: [],
      lastHitTickByTarget: [-999, -999],
      powerMult,
      concealBonus,
    });

    if (coneCheck.inCone && !pillarBlock) {
      applyHit(state, events, {
        attackerSlot: caster.slot,
        target,
        spellId: cfg.id,
        pos: targetChest,
        rawDamage: cfg.damage * totalMult,
        chipDamage: cfg.chipDamage * totalMult,
        guardDamage: cfg.guardDamage,
        knockbackDir: forward,
        knockbackSpeed: cfg.knockback,
        hitstopFrames: cfg.hitstopFrames,
        hitstunFrames: cfg.hitstunFrames,
        colorHex: cfg.colorHex,
        heavy: true,
        unblockable: true,
        guardBreak: true,
        comboStepKey,
        isUltimate: true,
      });
    } else {
      // Whiffs cleanly beyond 24m (or outside cone) — caster remains in full 30f recovery!
      pushCallout(state, events, 'WHIFF!', caster.slot, '#94A3B8');
    }
    return;
  }

  // 9. Serie's Ultimate: Era of War — Living Grimoire (sky pillar collapse)
  if (cfg.id === 'serie_era_of_war') {
    const delay = cfg.delayFrames ?? 18;
    const tPos = { x: target.pos.x, y: Math.max(0, target.pos.y), z: target.pos.z };
    state.pendingStrikes.push({
      uid: allocUid(state),
      owner: caster.slot,
      spellId: cfg.id,
      slot,
      kind: 'ultimate',
      targetPos: tPos,
      radius: cfg.radius,
      delayFrames: delay,
      age: 0,
      active: true,
      damage: cfg.damage * totalMult,
      chipDamage: cfg.chipDamage * totalMult,
      guardDamage: cfg.guardDamage,
      colorHex: cfg.colorHex,
      accentColorHex: cfg.accentColorHex,
      knockback: cfg.knockback,
      hitstopFrames: cfg.hitstopFrames,
      hitstunFrames: cfg.hitstunFrames,
      comboStepKey,
      powerMult,
      concealBonus,
      ignorePillars: true,
    });
    state.spells.push({
      uid: allocUid(state),
      owner: caster.slot,
      spellId: cfg.id,
      slot,
      kind: 'ultimate',
      origin: { x: tPos.x, y: 14, z: tPos.z },
      pos: tPos,
      dir: { x: 0, y: -1, z: 0 },
      length: 14,
      radius: cfg.radius,
      width: cfg.width,
      age: 0,
      maxAge: delay + 26,
      active: true,
      colorHex: cfg.colorHex,
      accentColorHex: cfg.accentColorHex,
      warnOnly: true,
      damage: 0,
      chipDamage: 0,
      guardDamage: 0,
      guardBreak: true,
      clashPriority: cfg.clashPriority,
      speed: 0,
      maxRange: cfg.range,
      homingDegPerSec: 0,
      knockback: 0,
      hitstopFrames: 0,
      hitstunFrames: 0,
      comboStepKey,
      hitTargets: [],
      lastHitTickByTarget: [-999, -999],
      powerMult,
      concealBonus,
    });
    return;
  }

  // 10. Fern's Ultimate: Hundred-Fold Barrage (12 converging halo beams/bolts)
  if (cfg.id === 'fern_hundred_fold_barrage') {
    state.spells.push({
      uid: allocUid(state),
      owner: caster.slot,
      spellId: cfg.id,
      slot,
      kind: 'ultimate',
      origin,
      pos: origin,
      dir: forward,
      length: 2,
      radius: 2.2,
      width: 2.2,
      age: 0,
      maxAge: (cfg.projectileCount ?? 12) * (cfg.multiHitInterval ?? 3) + 6,
      active: true,
      colorHex: cfg.colorHex,
      accentColorHex: cfg.accentColorHex,
      warnOnly: true,
      damage: (cfg.perHitDamage ?? 25) * totalMult,
      chipDamage: (cfg.chipDamage / (cfg.projectileCount ?? 12)) * totalMult,
      guardDamage: cfg.guardDamage / (cfg.projectileCount ?? 12),
      guardBreak: true,
      clashPriority: cfg.clashPriority,
      speed: cfg.speed,
      maxRange: cfg.range,
      homingDegPerSec: cfg.homingDegPerSec ?? 18,
      knockback: cfg.knockback,
      hitstopFrames: 2,
      hitstunFrames: 18,
      comboStepKey,
      multiHitCount: cfg.projectileCount ?? 12,
      multiHitInterval: cfg.multiHitInterval ?? 3,
      hitTargets: [],
      lastHitTickByTarget: [-999, -999],
      powerMult,
      concealBonus,
    });
    return;
  }

  // 11. Übel's Ultimate: Imagined Severance (5 intersecting razor planes; +15% if bound!)
  if (cfg.id === 'ubel_imagined_severance') {
    const boundMult = target.bindFrames > 0 ? (cfg.boundBonusMult ?? 1.15) : 1.0;
    const count = cfg.projectileCount ?? 5;
    const perDmg = (cfg.perHitDamage ?? 62) * totalMult * boundMult;
    const angles = [-8, -4, 0, 4, 8];
    const maxAge = computeMovingMaxAge(cfg.speed, cfg.range, cfg.activeFrames);
    for (let i = 0; i < count; i += 1) {
      const aRad = (angles[i] ?? 0) * DEG_TO_RAD;
      const d = rotateVecXZ(forward, aRad);
      state.spells.push({
        uid: allocUid(state),
        owner: caster.slot,
        spellId: cfg.id,
        slot,
        kind: 'slash',
        origin,
        pos: addVec3(origin, scaleVec3(d, 0.9)),
        dir: d,
        length: 2.2,
        radius: cfg.radius * 0.65,
        width: cfg.width,
        age: 0,
        maxAge,
        active: true,
        colorHex: cfg.colorHex,
        accentColorHex: cfg.accentColorHex,
        damage: perDmg,
        chipDamage: (cfg.chipDamage / count) * totalMult * boundMult,
        guardDamage: cfg.guardDamage / count,
        guardBreak: true,
        clashPriority: cfg.clashPriority,
        speed: cfg.speed,
        maxRange: cfg.range,
        homingDegPerSec: 18,
        knockback: cfg.knockback * 0.25,
        hitstopFrames: i === count - 1 ? cfg.hitstopFrames : 2,
        hitstunFrames: cfg.hitstunFrames,
        comboStepKey,
        hitTargets: [],
        lastHitTickByTarget: [-999, -999],
        powerMult,
        concealBonus,
      });
    }
    return;
  }

  // 12. Multi-projectile spreads (Fern Multicast Volley, Serie Grimoire Tempest)
  if (cfg.projectileCount && cfg.projectileCount > 1) {
    const count = cfg.projectileCount;
    const perDmg = (cfg.perHitDamage ?? cfg.damage / count) * totalMult;
    const spreadDeg = cfg.id === 'fern_multicast_volley' ? 56 : 40;
    const maxAge = computeMovingMaxAge(cfg.speed, cfg.range, cfg.activeFrames);
    for (let i = 0; i < count; i += 1) {
      const frac = count > 1 ? i / (count - 1) - 0.5 : 0;
      const d = rotateVecXZ(forward, frac * spreadDeg * DEG_TO_RAD);
      state.spells.push({
        uid: allocUid(state),
        owner: caster.slot,
        spellId: cfg.id,
        slot,
        kind: cfg.kind,
        origin,
        pos: addVec3(origin, scaleVec3(d, 0.9)),
        dir: d,
        length: cfg.kind === 'cone' ? 2.4 : 1.5,
        radius: cfg.kind === 'cone' ? cfg.radius * 0.65 : cfg.radius,
        width: cfg.width,
        age: 0,
        maxAge,
        active: true,
        colorHex: cfg.colorHex,
        accentColorHex: cfg.accentColorHex,
        damage: perDmg,
        chipDamage: (cfg.chipDamage / count) * totalMult,
        guardDamage: cfg.guardDamage / count,
        guardBreak: cfg.guardBreak,
        clashEligible: false,
        clashPriority: cfg.clashPriority,
        speed: cfg.speed,
        maxRange: cfg.range,
        homingDegPerSec: cfg.homingDegPerSec ?? 12,
        knockback: cfg.knockback * 0.6,
        hitstopFrames: cfg.hitstopFrames,
        hitstunFrames: cfg.hitstunFrames,
        coneAngleDeg: cfg.coneAngleDeg,
        comboStepKey,
        hitTargets: [],
        lastHitTickByTarget: [-999, -999],
        powerMult,
        concealBonus,
      });
    }
    return;
  }

  // 13. Standard single moving bolt / slash / cone (Zoltraak, Rapid, Dark, Lance, Reelseiden, Wide Severance, Vollzanbel, Exec Wave, Spear-Staff Rend)
  const maxAge = computeMovingMaxAge(cfg.speed, cfg.range, cfg.activeFrames);
  state.spells.push({
    uid: allocUid(state),
    owner: caster.slot,
    spellId: cfg.id,
    slot,
    kind: cfg.kind,
    origin,
    pos: addVec3(origin, scaleVec3(forward, 0.85)),
    dir: forward,
    length: cfg.kind === 'bolt' ? 1.6 : 2.6,
    radius: cfg.radius,
    width: cfg.width,
    age: 0,
    maxAge,
    active: true,
    colorHex: cfg.colorHex,
    accentColorHex: cfg.accentColorHex,
    damage: cfg.damage * totalMult,
    chipDamage: cfg.chipDamage * totalMult,
    guardDamage: cfg.guardDamage,
    guardBreak: cfg.guardBreak,
    unblockable: cfg.unblockable,
    bypassBarrier: cfg.bypassBarrier,
    clashEligible: cfg.clashEligible,
    clashPriority: cfg.clashPriority,
    speed: cfg.speed,
    maxRange: cfg.range,
    homingDegPerSec: cfg.homingDegPerSec ?? 0,
    knockback: cfg.knockback,
    hitstopFrames: cfg.hitstopFrames,
    hitstunFrames: cfg.hitstunFrames,
    coneAngleDeg: cfg.coneAngleDeg,
    comboStepKey,
    pillarSplashRadius: cfg.pillarSplashRadius,
    hitTargets: [],
    lastHitTickByTarget: [-999, -999],
    powerMult,
    concealBonus,
  });
}

function resolveAuserlese(
  spell: SpellInstance,
  state: SimState,
  events: SimEvent[],
): void {
  const caster = state.fighters[spell.owner];
  const target = state.fighters[spell.owner === 0 ? 1 : 0];
  const cfg = getSpellConfig(caster.id, spell.slot);
  const isUlt = Boolean(spell.auserleseIsUlt);
  const casterChest = getFighterChestPos(caster);
  const targetChest = getFighterChestPos(target);

  spell.auserleseResolved = true;
  spell.auserleseWeighing = false;

  // Out of range check
  if (distVec3(casterChest, targetChest) > spell.maxRange + getFighterConfig(target.id).hurtboxRadius) {
    pushCallout(state, events, 'OUT OF RANGE', caster.slot, '#94A3B8');
    return;
  }

  // Dash i-frames dodge
  if (target.invulnFrames > 0) return;

  // Serie's Mistilziela reflects Auserlese back onto Aura!
  if (target.reflectFrames > 0) {
    const revDmg = Math.round((cfg.reversalDamage ?? 110) * 1.25);
    if (!state.training.infiniteHp) {
      caster.hp = Math.max(0, caster.hp - revDmg);
    }
    caster.action = 'hitstun';
    caster.hitstunFrames = cfg.reversalStunFrames ?? 55;
    caster.actionTimer = caster.hitstunFrames;
    caster.actionDuration = caster.hitstunFrames;
    caster.scaleTilt = -1;
    target.scaleTilt = 1;
    events.push({
      type: 'spellReflected',
      slot: target.slot,
      spellId: cfg.id,
      pos: targetChest,
      source: 'mistilziela',
    });
    events.push({
      type: 'auserleseTrigger',
      caster: caster.slot,
      target: target.slot,
      winner: target.slot,
      reversal: true,
      pos: targetChest,
      isUltimate: isUlt,
      casterManaScore: getTrueManaScore(caster),
      targetManaScore: getTrueManaScore(target),
    });
    pushCallout(state, events, 'REVERSAL!', target.slot, '#FFD966');
    return;
  }

  const casterScore = getTrueManaScore(caster);
  const targetScore = getVisibleManaScore(target);

  // Mirror match (Aura vs Aura): mutual draw -> 120 dmg each + knockback
  const preCastCasterMana = Math.min(caster.maxMana, caster.mana + cfg.manaCost);
  const preCastCasterRatio = caster.maxMana > 0 ? preCastCasterMana / caster.maxMana : 0;
  const targetRatio = target.maxMana > 0 ? target.mana / target.maxMana : 0;
  if (
    caster.id === 'aura' &&
    target.id === 'aura' &&
    target.stance !== 'conceal' &&
    Math.abs(preCastCasterRatio - targetRatio) <= 0.15
  ) {
    const dir = normalizeXZ(target.pos.x - caster.pos.x, target.pos.z - caster.pos.z, { x: 1, z: 0 });
    for (const [f, sign] of [[caster, -1], [target, 1]] as const) {
      if (!state.training.infiniteHp) {
        f.hp = Math.max(0, f.hp - 120);
      }
      f.action = 'hitstun';
      f.hitstunFrames = 28;
      f.actionTimer = 28;
      f.actionDuration = 28;
      f.vel = { x: dir.x * 12 * sign, y: 0, z: dir.z * 12 * sign };
    }
    caster.scaleTilt = 0;
    target.scaleTilt = 0;
    state.hitstopFrames = Math.max(state.hitstopFrames, 9);
    events.push({
      type: 'auserleseTrigger',
      caster: caster.slot,
      target: target.slot,
      winner: 'draw',
      reversal: false,
      pos: targetChest,
      isUltimate: isUlt,
      casterManaScore: casterScore,
      targetManaScore: targetScore,
    });
    events.push({ type: 'hitstop', frames: 9, intensity: 0.9 });
    pushCallout(state, events, 'SCALES BALANCED!', null, '#FFD54F');
    return;
  }

  if (targetScore > casterScore) {
    // REVERSAL! ("Aura, drop your guard...")
    const revDmg = cfg.reversalDamage ?? (isUlt ? 180 : 110);
    const revStun = cfg.reversalStunFrames ?? 55;
    if (!state.training.infiniteHp) {
      caster.hp = Math.max(0, caster.hp - revDmg);
    }
    caster.action = 'hitstun';
    caster.hitstunFrames = revStun;
    caster.actionTimer = revStun;
    caster.actionDuration = revStun;
    caster.activeSpellSlot = null;
    caster.activeSpellId = null;
    caster.guardActive = false;
    caster.scaleTilt = -1;
    target.scaleTilt = 1;
    addResonance(target, MANA_RULES.resonanceOnParry);
    state.hitstopFrames = Math.max(state.hitstopFrames, 12);
    events.push({
      type: 'auserleseTrigger',
      caster: caster.slot,
      target: target.slot,
      winner: target.slot,
      reversal: true,
      pos: casterChest,
      isUltimate: isUlt,
      casterManaScore: casterScore,
      targetManaScore: targetScore,
    });
    events.push({
      type: 'spellHit',
      attacker: target.slot,
      target: caster.slot,
      spellId: cfg.id,
      pos: casterChest,
      damage: revDmg,
      chip: false,
      heavy: true,
      comboCount: 1,
      scaling: 1,
      colorHex: '#FFD54F',
    });
    events.push({ type: 'hitstop', frames: 12, intensity: 1.0 });
    pushCallout(state, events, 'REVERSAL!', target.slot, '#FFD54F');
  } else {
    // Aura wins the weighing gamble!
    const dmg = Math.round(spell.damage);
    const heal = cfg.healAmount ?? (isUlt ? 120 : 45);
    if (!state.training.infiniteHp) {
      target.hp = Math.max(0, target.hp - dmg);
    }
    caster.hp = Math.min(caster.maxHp, caster.hp + heal);
    caster.ghostHp = Math.max(caster.ghostHp, caster.hp);
    target.action = 'hitstun';
    target.hitstunFrames = cfg.hitstunFrames;
    target.actionTimer = cfg.hitstunFrames;
    target.actionDuration = cfg.hitstunFrames;
    target.guardActive = false;
    caster.scaleTilt = 1;
    target.scaleTilt = -1;
    caster.roundDamageDealt += dmg;
    caster.matchDamageDealt += dmg;
    addResonance(caster, MANA_RULES.resonanceOnHit);
    addResonance(target, MANA_RULES.resonanceOnHurt);
    state.hitstopFrames = Math.max(state.hitstopFrames, cfg.hitstopFrames);
    events.push({
      type: 'auserleseTrigger',
      caster: caster.slot,
      target: target.slot,
      winner: caster.slot,
      reversal: false,
      pos: targetChest,
      isUltimate: isUlt,
      casterManaScore: casterScore,
      targetManaScore: targetScore,
    });
    events.push({
      type: 'spellHit',
      attacker: caster.slot,
      target: target.slot,
      spellId: cfg.id,
      pos: targetChest,
      damage: dmg,
      chip: false,
      heavy: true,
      comboCount: 1,
      scaling: 1,
      colorHex: cfg.colorHex,
    });
    events.push({ type: 'hitstop', frames: cfg.hitstopFrames, intensity: 0.9 });
    pushCallout(state, events, 'AUSERLESE!', caster.slot, '#E040FB');
  }
}

/**
 * Advances all active SpellInstances, bolt-vs-bolt collisions, and PendingStrikes.
 */
export function stepSpells(state: SimState, events: SimEvent[]): void {
  const clash = state.beamClash;

  // 1. Step active spells
  for (let i = 0; i < state.spells.length; i += 1) {
    const spell = state.spells[i]!;
    if (!spell.active) continue;

    // Freeze clashing beams (beamClash.ts updates their positions/lengths)
    if (clash && (spell.uid === clash.spellA || spell.uid === clash.spellB)) {
      continue;
    }

    const owner = state.fighters[spell.owner];
    const target = state.fighters[spell.owner === 0 ? 1 : 0];
    const targetCfg = getFighterConfig(target.id);
    const ownerChest = getFighterChestPos(owner);
    const targetChest = getFighterChestPos(target);

    spell.age += 1;
    if (spell.age >= spell.maxAge) {
      spell.active = false;
      continue;
    }

    // Fern's Hundred-Fold Barrage halo spawner
    if (spell.spellId === 'fern_hundred_fold_barrage' && spell.warnOnly && spell.multiHitCount && spell.multiHitInterval) {
      if ((spell.age - 1) % spell.multiHitInterval === 0 && (spell.age - 1) / spell.multiHitInterval < spell.multiHitCount) {
        const idx = Math.floor((spell.age - 1) / spell.multiHitInterval);
        const haloAngle = (idx / spell.multiHitCount) * Math.PI * 2;
        const right = { x: -spell.dir.z, y: 0, z: spell.dir.x };
        const offset = addVec3(
          scaleVec3(right, Math.cos(haloAngle) * 2.4),
          { x: 0, y: 1.4 + Math.sin(haloAngle) * 1.4, z: 0 },
        );
        const boltOrigin = addVec3(ownerChest, offset);
        const boltDir = aimDir(boltOrigin, targetChest, spell.dir);
        state.spells.push({
          uid: allocUid(state),
          owner: spell.owner,
          spellId: spell.spellId,
          slot: spell.slot,
          kind: 'bolt',
          origin: boltOrigin,
          pos: boltOrigin,
          dir: boltDir,
          length: 2.2,
          radius: 0.55,
          width: 0.75,
          age: 0,
          maxAge: computeMovingMaxAge(spell.speed, spell.maxRange, 40),
          active: true,
          colorHex: spell.colorHex,
          accentColorHex: spell.accentColorHex,
          damage: spell.damage,
          chipDamage: spell.chipDamage,
          guardDamage: spell.guardDamage,
          guardBreak: true,
          clashPriority: 3,
          speed: spell.speed,
          maxRange: spell.maxRange,
          homingDegPerSec: spell.homingDegPerSec,
          knockback: spell.knockback * 0.35,
          hitstopFrames: 2,
          hitstunFrames: spell.hitstunFrames,
          comboStepKey: spell.comboStepKey,
          hitTargets: [],
          lastHitTickByTarget: [-999, -999],
          powerMult: spell.powerMult,
          concealBonus: spell.concealBonus,
        });
      }
      continue;
    }

    // Visual-only marker / warn spells
    if (spell.warnOnly) {
      if (spell.kind === 'sky_strike') {
        // Keep vertical streak grounded at pos
      }
      continue;
    }

    // Serie's Mistilziela dome tracks owner
    if (spell.kind === 'reflect_pulse') {
      spell.origin = ownerChest;
      spell.pos = ownerChest;
      continue;
    }

    // Aura's Scales of Obedience weighing resolution
    if (spell.kind === 'scales_judge') {
      spell.origin = ownerChest;
      spell.pos = addVec3(targetChest, { x: 0, y: 2.2, z: 0 });
      const cfg = getSpellConfig(owner.id, spell.slot);
      const weighFrames = cfg.weighWindowFrames ?? 20;
      if (!spell.auserleseResolved && spell.age >= weighFrames) {
        resolveAuserlese(spell, state, events);
      } else if (!spell.auserleseResolved) {
        // Subtle animated scale tilt while weighing
        const sway = Math.sin(spell.age * 0.55) * 0.25;
        owner.scaleTilt = sway;
        target.scaleTilt = -sway;
      }
      continue;
    }

    // Instant sustained beam
    if (spell.kind === 'beam') {
      if (!spell.reflected) {
        const muzzle = addVec3(ownerChest, scaleVec3(spell.dir, 0.8));
        spell.origin = muzzle;
      }
      const maxEnd = addVec3(spell.origin, scaleVec3(spell.dir, spell.maxRange));
      const pHit = raycastPillars(spell.origin, maxEnd, state.pillars);
      const maxEffLen = pHit ? Math.max(0.5, distVec3(spell.origin, pHit.point)) : spell.maxRange;
      // Fast plasma propagation over 5 ticks so opposing beams visibly meet in mid-air & clash!
      const propFrac = spell.reflected ? 1 : Math.min(1, spell.age / 5);
      const effLen = Math.max(1.0, maxEffLen * propFrac);
      spell.length = effLen;
      spell.pos = addVec3(spell.origin, scaleVec3(spell.dir, effLen * 0.5));

      if (pHit && spell.age === 1) {
        events.push({
          type: 'pillarHit',
          pos: pHit.point,
          normal: pHit.normal,
          spellId: spell.spellId,
          colorHex: spell.colorHex,
        });
      }

      // Check beam segment against target capsule (hit once per beam)
      if (!spell.hitTargets.includes(target.slot)) {
        const beamEnd = addVec3(spell.origin, scaleVec3(spell.dir, effLen));
        if (
          segmentIntersectsFighter(
            spell.origin,
            beamEnd,
            target.pos,
            targetCfg.hurtboxRadius + spell.radius * 0.6,
            FIGHTER_HEIGHT,
          )
        ) {
          spell.hitTargets.push(target.slot);
          const cp = pointToSegmentDistSq(targetChest, spell.origin, beamEnd);
          void cp;
          applyHit(state, events, {
            attackerSlot: spell.owner,
            target,
            spellId: spell.spellId,
            pos: targetChest,
            rawDamage: spell.damage,
            chipDamage: spell.chipDamage,
            guardDamage: spell.guardDamage,
            knockbackDir: spell.dir,
            knockbackSpeed: spell.knockback,
            hitstopFrames: spell.hitstopFrames,
            hitstunFrames: spell.hitstunFrames,
            colorHex: spell.colorHex,
            heavy: true,
            comboStepKey: spell.comboStepKey,
            isBeam: true,
            reflected: spell.reflected,
            spellInstance: spell,
          });
        }
      }
      continue;
    }

    // Moving projectiles (bolt / cone / slash / moving ultimate)
    if (spell.speed > 0) {
      if (spell.homingDegPerSec > 0) {
        const desired = aimDir(spell.pos, targetChest, spell.dir);
        spell.dir = rotateDirToward(spell.dir, desired, spell.homingDegPerSec * DEG_TO_RAD * FIXED_DT_SEC);
      }

      const prevPos = { x: spell.pos.x, y: spell.pos.y, z: spell.pos.z };
      const stepDist = spell.speed * FIXED_DT_SEC;
      const nextPos = addVec3(prevPos, scaleVec3(spell.dir, stepDist));

      // Pillar solid cover check
      const pHit = raycastPillars(prevPos, nextPos, state.pillars);
      if (pHit) {
        events.push({
          type: 'pillarHit',
          pos: pHit.point,
          normal: pHit.normal,
          spellId: spell.spellId,
          colorHex: spell.colorHex,
        });
        // Vollzanbel splashes around pillar edge (`pillarSplashRadius: 1.5m`)
        if (spell.pillarSplashRadius && distVec3(pHit.point, targetChest) <= spell.pillarSplashRadius + targetCfg.hurtboxRadius) {
          applyHit(state, events, {
            attackerSlot: spell.owner,
            target,
            spellId: spell.spellId,
            pos: targetChest,
            rawDamage: spell.damage * 0.5,
            chipDamage: spell.chipDamage * 0.5,
            guardDamage: spell.guardDamage * 0.6,
            knockbackDir: spell.dir,
            knockbackSpeed: spell.knockback * 0.6,
            hitstopFrames: spell.hitstopFrames,
            hitstunFrames: Math.round(spell.hitstunFrames * 0.7),
            colorHex: spell.colorHex,
            heavy: true,
            guardBreak: spell.guardBreak,
            comboStepKey: spell.comboStepKey,
            spellInstance: spell,
          });
        }
        spell.active = false;
        continue;
      }

      spell.pos = nextPos;

      // Range or outer boundary check
      if (
        distVec3(spell.origin, spell.pos) >= spell.maxRange ||
        lenVec3({ x: spell.pos.x, y: 0, z: spell.pos.z }) > state.arenaRadius + 1
      ) {
        spell.active = false;
        continue;
      }

      // Hit target capsule test
      if (!spell.hitTargets.includes(target.slot)) {
        const hitRadius = targetCfg.hurtboxRadius + spell.radius;
        if (segmentIntersectsFighter(prevPos, nextPos, target.pos, hitRadius, FIGHTER_HEIGHT)) {
          const wasReflected = spell.reflected;
          const prevOwner = spell.owner;
          spell.hitTargets.push(target.slot);
          const didApply = applyHit(state, events, {
            attackerSlot: spell.owner,
            target,
            spellId: spell.spellId,
            pos: spell.pos,
            rawDamage: spell.damage,
            chipDamage: spell.chipDamage,
            guardDamage: spell.guardDamage,
            knockbackDir: spell.dir,
            knockbackSpeed: spell.knockback,
            hitstopFrames: spell.hitstopFrames,
            hitstunFrames: spell.hitstunFrames,
            colorHex: spell.colorHex,
            heavy: spell.slot === 'heavy' || spell.slot === 'ultimate',
            unblockable: spell.unblockable,
            bypassBarrier: spell.bypassBarrier,
            guardBreak: spell.guardBreak,
            comboStepKey: spell.comboStepKey,
            isUltimate: spell.slot === 'ultimate',
            reflected: wasReflected,
            spellInstance: spell,
          });
          // Only deactivate if it wasn't reflected back at the attacker
          if (didApply && spell.owner === prevOwner && spell.kind !== 'cone') {
            spell.active = false;
          }
        }
      }
    }
  }

  // 2. Bolt-vs-Bolt / non-beam projectile cancellation (higher priority wins; equal cancels both)
  for (let i = 0; i < state.spells.length; i += 1) {
    const a = state.spells[i];
    if (!a || !a.active || a.warnOnly || a.speed <= 0) continue;
    for (let j = i + 1; j < state.spells.length; j += 1) {
      const b = state.spells[j];
      if (!b || !b.active || b.warnOnly || b.speed <= 0) continue;
      if (a.owner === b.owner) continue;

      const rSum = a.radius + b.radius;
      const dx = a.pos.x - b.pos.x;
      const dy = a.pos.y - b.pos.y;
      const dz = a.pos.z - b.pos.z;
      if (dx * dx + dy * dy + dz * dz <= rSum * rSum) {
        if (a.clashPriority > b.clashPriority || (a.clashPriority === b.clashPriority && a.damage > b.damage * 1.15)) {
          b.active = false;
        } else if (b.clashPriority > a.clashPriority || (b.clashPriority === a.clashPriority && b.damage > a.damage * 1.15)) {
          a.active = false;
          break;
        } else {
          a.active = false;
          b.active = false;
          break;
        }
      }
    }
  }

  // 3. Step PendingStrikes (Judradjim lightning bolts, Era of War sky pillar)
  for (let i = 0; i < state.pendingStrikes.length; i += 1) {
    const strike = state.pendingStrikes[i]!;
    if (!strike.active) continue;
    strike.age += 1;
    if (strike.age >= strike.delayFrames) {
      strike.active = false;
      const target = state.fighters[strike.owner === 0 ? 1 : 0];
      const targetCfg = getFighterConfig(target.id);
      const dist = distXZ(strike.targetPos, target.pos);
      if (dist <= strike.radius + targetCfg.hurtboxRadius) {
        const pushDir = normalizeXZ(target.pos.x - strike.targetPos.x, target.pos.z - strike.targetPos.z, { x: 1, z: 0 });
        applyHit(state, events, {
          attackerSlot: strike.owner,
          target,
          spellId: strike.spellId,
          pos: getFighterChestPos(target),
          rawDamage: strike.damage,
          chipDamage: strike.chipDamage,
          guardDamage: strike.guardDamage,
          knockbackDir: { x: pushDir.x, y: 0, z: pushDir.z },
          knockbackSpeed: strike.knockback,
          hitstopFrames: strike.hitstopFrames,
          hitstunFrames: strike.hitstunFrames,
          colorHex: strike.colorHex,
          heavy: strike.kind === 'ultimate',
          guardBreak: strike.kind === 'ultimate',
          comboStepKey: strike.comboStepKey,
          isSkyStrike: strike.kind === 'sky_strike',
          isUltimate: strike.kind === 'ultimate',
          reflected: strike.reflected,
          pendingStrike: strike,
        });
      }
    }
  }

  // Prune inactive spells and pending strikes
  state.spells = state.spells.filter((s) => s.active);
  state.pendingStrikes = state.pendingStrikes.filter((p) => p.active);

  // Decay afterimages
  for (let i = 0; i < state.afterimages.length; i += 1) {
    state.afterimages[i]!.age += 1;
  }
  state.afterimages = state.afterimages.filter((a) => a.age < a.maxAge);
}
