import type { SimEvent } from '../contracts';
import { ActionFlag, hasFlag, type InputFrame } from '../core/inputTypes';
import { MANA_RULES, getFighterConfig } from '../data/roster';
import { FIGHTER_CHEST_OFFSET_Y, resolveArenaBounds, resolvePillarCollisions } from './collision';
import { addResonance, getFighterChestPos, syncDisplayedMana } from './fighter';
import {
  addVec3,
  clamp,
  distVec3,
  dotVec3,
  lerp,
  normalizeXZ,
  raySegmentDistanceSq,
  scaleVec3,
} from './math';
import type { SimState, SpellInstance } from './types';

const CLASH_TRIGGER_DIST = 1.2;
const MIN_CLASH_PRESS_INTERVAL = Math.max(1, Math.round(60 / MANA_RULES.clashMaxPressesPerSec));

function findSpellByUid(state: SimState, uid: number): SpellInstance | undefined {
  for (let i = 0; i < state.spells.length; i += 1) {
    const s = state.spells[i];
    if (s && s.uid === uid) return s;
  }
  return undefined;
}

/**
 * Checks for head-on beam intersections between opposing players.
 * STRICT RULE: Triggers Beam Clash ONLY when BOTH spells satisfy `kind === 'beam' && clashEligible`.
 */
export function detectBeamClash(state: SimState, events: SimEvent[]): boolean {
  if (state.beamClash) return false;

  for (let i = 0; i < state.spells.length; i += 1) {
    const a = state.spells[i];
    if (!a || !a.active || a.kind !== 'beam' || !a.clashEligible) continue;

    for (let j = i + 1; j < state.spells.length; j += 1) {
      const b = state.spells[j];
      if (!b || !b.active || b.kind !== 'beam' || !b.clashEligible) continue;
      if (a.owner === b.owner) continue;

      // Beams must oppose each other head-on (dot < -0.2)
      if (dotVec3(a.dir, b.dir) > -0.2) continue;

      const aEnd = addVec3(a.origin, scaleVec3(a.dir, Math.max(a.length, 0.5)));
      const bEnd = addVec3(b.origin, scaleVec3(b.dir, Math.max(b.length, 0.5)));
      const closest = raySegmentDistanceSq(a.origin, aEnd, b.origin, bEnd);
      if (closest.distSq <= CLASH_TRIGGER_DIST * CLASH_TRIGGER_DIST) {
        const p0Beam = a.owner === 0 ? a : b;
        const p1Beam = a.owner === 1 ? a : b;
        const f0 = state.fighters[0];
        const f1 = state.fighters[1];

        let initialBalance = 50;
        if (f0.stance === 'unleash') initialBalance += 8;
        if (f1.stance === 'unleash') initialBalance -= 8;
        initialBalance += (p0Beam.clashPriority - p1Beam.clashPriority) * 5;
        initialBalance = clamp(initialBalance, 15, 85);

        const clashPos = {
          x: closest.midpoint.x,
          y: closest.midpoint.y,
          z: closest.midpoint.z,
        };

        state.beamClash = {
          active: true,
          pos: clashPos,
          spellA: p0Beam.uid,
          spellB: p1Beam.uid,
          balance: initialBalance,
          timer: MANA_RULES.clashDurationFrames,
          maxTimer: MANA_RULES.clashDurationFrames,
          p0LastPressTick: -999,
          p1LastPressTick: -999,
          p0PressCount: 0,
          p1PressCount: 0,
        };

        // Keep both beams frozen in place pointing at clashPos
        p0Beam.length = Math.max(0.5, distVec3(p0Beam.origin, clashPos));
        p0Beam.pos = { x: clashPos.x, y: clashPos.y, z: clashPos.z };
        p1Beam.length = Math.max(0.5, distVec3(p1Beam.origin, clashPos));
        p1Beam.pos = { x: clashPos.x, y: clashPos.y, z: clashPos.z };

        f0.action = 'clash';
        f1.action = 'clash';
        f0.guardActive = false;
        f1.guardActive = false;
        f0.vel = { x: 0, y: 0, z: 0 };
        f1.vel = { x: 0, y: 0, z: 0 };

        state.hitstopFrames = Math.max(state.hitstopFrames, 6);
        state.lastCallout = 'SPELL CLASH!';
        state.lastCalloutTimer = 75;
        events.push({
          type: 'beamClashStart',
          pos: { x: clashPos.x, y: clashPos.y, z: clashPos.z },
          spellA: p0Beam.uid,
          spellB: p1Beam.uid,
        });
        events.push({
          type: 'hitstop',
          frames: 6,
          intensity: 0.75,
        });
        events.push({
          type: 'callout',
          text: 'SPELL CLASH!',
          slot: null,
          colorHex: '#FFD54F',
        });
        return true;
      }
    }
  }
  return false;
}

/**
 * Advances an active Beam Clash struggle. Returns true if clash is currently active (including on end tick).
 */
export function stepBeamClash(
  state: SimState,
  inputs: [InputFrame, InputFrame],
  events: SimEvent[],
): boolean {
  const clash = state.beamClash;
  if (!clash) return false;

  const f0 = state.fighters[0];
  const f1 = state.fighters[1];
  const beam0 = findSpellByUid(state, clash.spellA);
  const beam1 = findSpellByUid(state, clash.spellB);

  const isMash = (inp: InputFrame): boolean =>
    inp.clashMash ||
    hasFlag(inp.justPressed, ActionFlag.Primary) ||
    hasFlag(inp.justPressed, ActionFlag.Heavy) ||
    hasFlag(inp.justPressed, ActionFlag.Special);

  if (isMash(inputs[0]) && state.tick - clash.p0LastPressTick >= MIN_CLASH_PRESS_INTERVAL) {
    clash.p0LastPressTick = state.tick;
    clash.p0PressCount += 1;
    const mult = f0.stance === 'unleash' ? MANA_RULES.unleashClashMult : 1.0;
    clash.balance += MANA_RULES.clashPushPerPress * mult;
  }

  if (isMash(inputs[1]) && state.tick - clash.p1LastPressTick >= MIN_CLASH_PRESS_INTERVAL) {
    clash.p1LastPressTick = state.tick;
    clash.p1PressCount += 1;
    const mult = f1.stance === 'unleash' ? MANA_RULES.unleashClashMult : 1.0;
    clash.balance -= MANA_RULES.clashPushPerPress * mult;
  }

  // Passive priority edge (e.g., Serie's Sovereign Zoltraak clashPriority 3 > 2)
  const prio0 = beam0 ? beam0.clashPriority : 1;
  const prio1 = beam1 ? beam1.clashPriority : 1;
  if (prio0 !== prio1) {
    clash.balance += (prio0 - prio1) * 0.04;
  }
  // Subtle edge while Unleashed
  if (f0.stance === 'unleash' && f1.stance !== 'unleash') clash.balance += 0.03;
  if (f1.stance === 'unleash' && f0.stance !== 'unleash') clash.balance -= 0.03;

  clash.balance = clamp(clash.balance, 0, 100);
  clash.timer -= 1;

  // Position collision sphere along the axis between P0 and P1 origins
  const o0 = getFighterChestPos(f0);
  const o1 = getFighterChestPos(f1);
  const t = clamp(clash.balance / 100, 0.05, 0.95);
  clash.pos = {
    x: lerp(o0.x, o1.x, t),
    y: lerp(o0.y, o1.y, t),
    z: lerp(o0.z, o1.z, t),
  };

  if (beam0) {
    beam0.origin = o0;
    beam0.pos = { x: clash.pos.x, y: clash.pos.y, z: clash.pos.z };
    beam0.length = Math.max(0.5, distVec3(o0, clash.pos));
  }
  if (beam1) {
    beam1.origin = o1;
    beam1.pos = { x: clash.pos.x, y: clash.pos.y, z: clash.pos.z };
    beam1.length = Math.max(0.5, distVec3(o1, clash.pos));
  }

  events.push({
    type: 'beamClashTick',
    pos: { x: clash.pos.x, y: clash.pos.y, z: clash.pos.z },
    balance: clash.balance,
    remainingSec: Math.max(0, clash.timer / 60),
  });

  // Check end condition
  if (clash.balance >= 100 || clash.balance <= 0 || clash.timer <= 0) {
    let winner: 0 | 1 | 'draw' = 'draw';
    if (clash.balance >= 100) {
      winner = 0;
    } else if (clash.balance <= 0) {
      winner = 1;
    } else if (clash.balance > 60) {
      winner = 0;
    } else if (clash.balance < 40) {
      winner = 1;
    } else {
      winner = 'draw';
    }

    const endPos = { x: clash.pos.x, y: clash.pos.y, z: clash.pos.z };
    if (beam0) beam0.active = false;
    if (beam1) beam1.active = false;

    const dir0to1 = normalizeXZ(f1.pos.x - f0.pos.x, f1.pos.z - f0.pos.z, { x: 1, z: 0 });
    if (winner === 0 || winner === 1) {
      const winF = state.fighters[winner];
      const loseF = state.fighters[winner === 0 ? 1 : 0];
      const pushDir = winner === 0 ? dir0to1 : { x: -dir0to1.x, z: -dir0to1.z };

      winF.clashWins += 1;
      addResonance(winF, MANA_RULES.resonanceOnClashWin);
      winF.action = 'recovery';
      winF.actionTimer = 18;
      winF.actionDuration = 18;
      winF.activeSpellSlot = null;
      winF.activeSpellId = null;

      const dmg = MANA_RULES.clashWinDamage;
      if (!state.training.infiniteHp) {
        loseF.hp = Math.max(0, loseF.hp - dmg);
      }
      if (!state.training.infiniteMana) {
        loseF.mana = Math.max(0, loseF.mana - 50);
      }
      syncDisplayedMana(loseF);
      addResonance(loseF, MANA_RULES.resonanceOnHurt);
      winF.roundDamageDealt += dmg;
      winF.matchDamageDealt += dmg;
      winF.lastHitDamage = dmg;
      loseF.action = 'knockdown';
      loseF.hitstunFrames = 36;
      loseF.actionTimer = 36;
      loseF.actionDuration = 36;
      loseF.activeSpellSlot = null;
      loseF.activeSpellId = null;
      loseF.vel = {
        x: pushDir.x * MANA_RULES.clashWinKnockback,
        y: 3.5,
        z: pushDir.z * MANA_RULES.clashWinKnockback,
      };
      loseF.grounded = false;
      loseF.wallBouncedThisStun = false;

      events.push({
        type: 'spellHit',
        attacker: winner,
        target: loseF.slot,
        spellId: winner === 0 ? beam0?.spellId ?? 'beam_clash' : beam1?.spellId ?? 'beam_clash',
        pos: getFighterChestPos(loseF),
        damage: dmg,
        chip: false,
        heavy: true,
        comboCount: Math.max(1, winF.comboCount + 1),
        scaling: 1,
        colorHex: getFighterConfig(winF.id).palette.vfxPrimary,
      });
      state.hitstopFrames = Math.max(state.hitstopFrames, 9);
      state.lastCallout = 'CLASH WON!';
      state.lastCalloutTimer = 60;
      events.push({
        type: 'hitstop',
        frames: 9,
        intensity: 0.95,
      });
      events.push({
        type: 'callout',
        text: 'CLASH WON!',
        slot: winner,
        colorHex: '#FFD54F',
      });
    } else {
      // Timeout Tie: mutual shockwave dealing 40 dmg each and resetting spacing to ~12m
      for (const f of [f0, f1] as const) {
        if (!state.training.infiniteHp) {
          f.hp = Math.max(0, f.hp - MANA_RULES.clashTieDamage);
        }
        f.action = 'recovery';
        f.actionTimer = 20;
        f.actionDuration = 20;
        f.activeSpellSlot = null;
        f.activeSpellId = null;
        f.vel = { x: 0, y: 0, z: 0 };
      }
      const midX = (f0.pos.x + f1.pos.x) * 0.5;
      const midZ = (f0.pos.z + f1.pos.z) * 0.5;
      f0.pos.x = midX - dir0to1.x * 6;
      f0.pos.z = midZ - dir0to1.z * 6;
      f1.pos.x = midX + dir0to1.x * 6;
      f1.pos.z = midZ + dir0to1.z * 6;
      resolvePillarCollisions(f0, getFighterConfig(f0.id).hurtboxRadius, state.pillars);
      resolvePillarCollisions(f1, getFighterConfig(f1.id).hurtboxRadius, state.pillars);
      resolveArenaBounds(f0, getFighterConfig(f0.id).hurtboxRadius, state, events);
      resolveArenaBounds(f1, getFighterConfig(f1.id).hurtboxRadius, state, events);
      // Keep y above floor safely
      f0.pos.y = Math.max(0, f0.pos.y);
      f1.pos.y = Math.max(0, f1.pos.y);
      events.push({
        type: 'callout',
        text: 'DRAW!',
        slot: null,
        colorHex: '#E2E8F0',
      });
      state.lastCallout = 'DRAW!';
      state.lastCalloutTimer = 60;
    }

    // Ensure clash ends cleanly at chest height
    endPos.y = Math.max(FIGHTER_CHEST_OFFSET_Y, endPos.y);
    events.push({
      type: 'beamClashEnd',
      winner,
      pos: endPos,
    });
    state.beamClash = null;
  }

  return true;
}
