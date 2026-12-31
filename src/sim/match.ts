import type { SimEvent } from '../contracts';
import { FIXED_DT_SEC } from '../core/fixedLoop';
import { ARCADE_LADDER, getArcadeStage } from '../data/aiProfiles';
import { getArenaConfig } from '../data/arenas';
import { MANA_RULES, getFighterConfig } from '../data/roster';
import { createFighterState, syncDisplayedMana } from './fighter';
import type { SimState, TrainingFlags } from './types';

function pushCallout(
  state: SimState,
  events: SimEvent[],
  text: string,
  slot: 0 | 1 | null,
  colorHex?: string,
): void {
  state.lastCallout = text;
  state.lastCalloutTimer = 75;
  events.push({ type: 'callout', text, slot, colorHex });
}

export function getRoundsToWin(state: SimState): number {
  return Math.max(1, Math.ceil(state.maxRounds / 2));
}

export function computeArcadeRank(state: SimState): 'C' | 'B' | 'A' | 'S' {
  const f0 = state.fighters[0];
  const score =
    state.arcadeScore +
    f0.perfectRounds * 300 +
    f0.parryCount * 100 +
    f0.clashWins * 150 +
    Math.round(f0.hp * 0.5);
  if (score >= 2200) return 'S';
  if (score >= 1500) return 'A';
  if (score >= 900) return 'B';
  return 'C';
}

export function applyTrainingFlags(state: SimState, patch: Partial<TrainingFlags>): void {
  if (patch.infiniteHp !== undefined) state.training.infiniteHp = Boolean(patch.infiniteHp);
  if (patch.infiniteMana !== undefined) state.training.infiniteMana = Boolean(patch.infiniteMana);
  if (patch.infiniteUlt !== undefined) state.training.infiniteUlt = Boolean(patch.infiniteUlt);
  if (patch.dummyBehavior !== undefined) state.training.dummyBehavior = patch.dummyBehavior;
  if (patch.showHitboxes !== undefined) state.training.showHitboxes = Boolean(patch.showHitboxes);

  if (state.training.infiniteHp) {
    for (const f of state.fighters) {
      f.hp = f.maxHp;
      f.ghostHp = f.maxHp;
    }
  }
  if (state.training.infiniteMana) {
    for (const f of state.fighters) {
      f.mana = f.maxMana;
      syncDisplayedMana(f);
    }
  }
  if (state.training.infiniteUlt) {
    for (const f of state.fighters) {
      f.resonance = f.maxResonance;
    }
  }
}

/**
 * Cleanly resets fighters, active spells, clashes, and round timer for the current round.
 * Preserves roundWins, matchDamageDealt, arcade progression, and training flags.
 */
export function resetRound(state: SimState): SimEvent[] {
  const events: SimEvent[] = [];
  const arena = getArenaConfig(state.arenaId);
  const [spawn0, spawn1] = arena.spawnPoints;

  state.arenaRadius = arena.radius;
  state.ceilingHeight = arena.ceilingHeight;
  state.pillars = arena.pillars.map((p) => ({ x: p.x, z: p.z, radius: p.radius, height: p.height }));

  state.spells = [];
  state.pendingStrikes = [];
  state.afterimages = [];
  state.beamClash = null;
  state.hitstopFrames = 0;
  state.slowmoFrames = 0;
  state.cutInOwner = null;
  state.cutInSpellName = '';
  state.cutInTimer = 0;
  state.cutInFrames = 0;
  state.roundWinner = null;

  const hpFrac = state.suddenDeath ? 0.5 : 1.0;
  state.roundTimer = state.suddenDeath
    ? MANA_RULES.suddenDeathDurationSec
    : MANA_RULES.roundDurationSec;

  const old0 = state.fighters[0];
  const old1 = state.fighters[1];

  const fresh0 = createFighterState(0, old0.id, spawn0, spawn1);
  const fresh1 = createFighterState(1, old1.id, spawn1, spawn0);

  for (const [fresh, old] of [[fresh0, old0], [fresh1, old1]] as const) {
    fresh.hp = Math.round(fresh.maxHp * hpFrac);
    fresh.ghostHp = fresh.hp;
    fresh.mana = fresh.maxMana;
    fresh.displayedMana = fresh.maxMana;
    fresh.resonance = state.training.infiniteUlt ? fresh.maxResonance : old.resonance;
    fresh.roundWins = old.roundWins;
    fresh.matchDamageDealt = old.matchDamageDealt;
    fresh.perfectRounds = old.perfectRounds;
    fresh.parryCount = old.parryCount;
    fresh.clashWins = old.clashWins;
  }

  state.fighters = [fresh0, fresh1];
  state.phase = 'INTRO';
  state.phaseTimer = MANA_RULES.introFrames;

  const banner = state.suddenDeath ? 'SUDDEN DEATH!' : `DUEL ${state.round}`;
  pushCallout(state, events, banner, null, state.suddenDeath ? '#FF6B6B' : '#F3D37A');
  events.push({
    type: 'roundStart',
    round: state.round,
    suddenDeath: state.suddenDeath,
  });
  return events;
}

/**
 * Advances Arcade / Journey Duel to the next stage (1 -> 2 -> 3 -> 4).
 * Returns true if advanced, false if all stages are already cleared or not in arcade mode.
 */
export function advanceArcadeStage(state: SimState): boolean {
  if (state.mode !== 'arcade') return false;
  if (state.arcadeStage >= ARCADE_LADDER.length) return false;

  state.arcadeStage += 1;
  const stageCfg = getArcadeStage(state.arcadeStage);
  const arena = getArenaConfig(stageCfg.arenaId);
  const [spawn0, spawn1] = arena.spawnPoints;
  const p0Id = state.fighters[0].id;
  const p0MatchDamage = state.fighters[0].matchDamageDealt;
  const p0Perfect = state.fighters[0].perfectRounds;
  const p0Parry = state.fighters[0].parryCount;
  const p0Clash = state.fighters[0].clashWins;

  state.arenaId = arena.id;
  state.arenaRadius = arena.radius;
  state.ceilingHeight = arena.ceilingHeight;
  state.pillars = arena.pillars.map((p) => ({ x: p.x, z: p.z, radius: p.radius, height: p.height }));
  state.difficulty = stageCfg.difficulty;
  state.round = 1;
  state.suddenDeath = false;
  state.winner = null;
  state.roundWinner = null;

  const f0 = createFighterState(0, p0Id, spawn0, spawn1);
  f0.matchDamageDealt = p0MatchDamage;
  f0.perfectRounds = p0Perfect;
  f0.parryCount = p0Parry;
  f0.clashWins = p0Clash;
  const f1 = createFighterState(1, stageCfg.opponent, spawn1, spawn0);
  state.fighters = [f0, f1];

  resetRound(state);
  return true;
}

function finalizeRound(
  state: SimState,
  winner: 0 | 1 | 'draw',
  doubleKo: boolean,
  timeout: boolean,
  events: SimEvent[],
): void {
  const f0 = state.fighters[0];
  const f1 = state.fighters[1];
  const roundsToWin = getRoundsToWin(state);

  state.roundWinner = winner;
  state.beamClash = null;

  if (doubleKo || winner === 'draw') {
    f0.roundWins += 1;
    f1.roundWins += 1;
    f0.action = doubleKo ? 'ko' : 'idle';
    f1.action = doubleKo ? 'ko' : 'idle';
  } else {
    const winF = state.fighters[winner];
    const loseF = state.fighters[winner === 0 ? 1 : 0];
    winF.roundWins += 1;
    if (winF.hp >= winF.maxHp) {
      winF.perfectRounds += 1;
    }
    if (timeout) {
      winF.action = 'victory';
      loseF.action = 'idle';
    } else {
      loseF.action = 'ko';
      winF.action = 'idle';
    }
  }

  // Score calculation for Arcade mode
  if (state.mode === 'arcade' && winner === 0) {
    state.arcadeScore += Math.round(500 + f0.hp * 0.4 + state.roundTimer * 5);
    state.arcadeRank = computeArcadeRank(state);
  }

  // Check if Double KO pushed both to roundsToWin before sudden death
  const hitBothCap = f0.roundWins >= roundsToWin && f1.roundWins >= roundsToWin;
  if (hitBothCap && !state.suddenDeath) {
    // Next round will be Sudden Death!
    state.suddenDeath = true;
  }

  events.push({
    type: 'roundEnd',
    round: state.round,
    winner,
    doubleKo,
    timeout,
  });

  if (timeout) {
    pushCallout(state, events, winner === 'draw' ? 'DRAW!' : 'TIME OVER', winner === 'draw' ? null : winner, '#F3D37A');
    state.phase = 'ROUND_END';
    state.phaseTimer = MANA_RULES.roundEndFrames;
  } else {
    pushCallout(state, events, doubleKo ? 'DOUBLE K.O.!' : 'K.O.!', winner === 'draw' ? null : winner, '#FF6B6B');
    state.phase = 'KO';
    state.phaseTimer = MANA_RULES.koSlowmoFrames;
    state.slowmoFrames = MANA_RULES.koSlowmoFrames;
  }
}

/**
 * Advances match phase timers (INTRO -> FIGHTING -> KO -> ROUND_END -> MATCH_END).
 */
export function stepMatchFlow(state: SimState, events: SimEvent[]): void {
  if (state.lastCalloutTimer > 0) {
    state.lastCalloutTimer -= 1;
    if (state.lastCalloutTimer === 0) {
      state.lastCallout = null;
    }
  }

  if (state.phase === 'INTRO') {
    state.phaseTimer -= 1;
    if (state.phaseTimer <= 0) {
      state.phase = 'FIGHTING';
      state.phaseTimer = 0;
      pushCallout(state, events, 'CAST!', null, '#B8F2FF');
      events.push({
        type: 'roundStart',
        round: state.round,
        suddenDeath: state.suddenDeath,
      });
    }
    return;
  }

  if (state.phase === 'FIGHTING') {
    // Round timer pauses during active Beam Clash!
    if (!state.beamClash && state.mode !== 'practice') {
      state.roundTimer = Math.max(0, state.roundTimer - FIXED_DT_SEC);
    }

    const f0 = state.fighters[0];
    const f1 = state.fighters[1];
    const f0Dead = f0.hp <= 0;
    const f1Dead = f1.hp <= 0;

    if (f0Dead && f1Dead) {
      finalizeRound(state, 'draw', true, false, events);
      return;
    }
    if (f0Dead) {
      finalizeRound(state, 1, false, false, events);
      return;
    }
    if (f1Dead) {
      finalizeRound(state, 0, false, false, events);
      return;
    }
    if (!state.beamClash && state.mode !== 'practice' && state.roundTimer <= 0) {
      const pct0 = f0.hp / f0.maxHp;
      const pct1 = f1.hp / f1.maxHp;
      if (Math.abs(pct0 - pct1) < 1e-4) {
        finalizeRound(state, 'draw', false, true, events);
      } else {
        finalizeRound(state, pct0 > pct1 ? 0 : 1, false, true, events);
      }
      return;
    }
    return;
  }

  if (state.phase === 'KO') {
    state.phaseTimer -= 1;
    if (state.slowmoFrames > 0) state.slowmoFrames -= 1;
    if (state.phaseTimer <= 0) {
      state.phase = 'ROUND_END';
      state.phaseTimer = MANA_RULES.roundEndFrames;
    }
    return;
  }

  if (state.phase === 'ROUND_END') {
    state.phaseTimer -= 1;
    if (state.phaseTimer <= 0) {
      const f0 = state.fighters[0];
      const f1 = state.fighters[1];
      const roundsToWin = getRoundsToWin(state);

      const p0Won = f0.roundWins >= roundsToWin;
      const p1Won = f1.roundWins >= roundsToWin;

      // Resolve match end or next round (Sudden Death continues one decisive round!)
      if (p0Won && p1Won && state.suddenDeath) {
        if (f0.roundWins !== f1.roundWins) {
          const winner: 0 | 1 = f0.roundWins > f1.roundWins ? 0 : 1;
          state.winner = winner;
          state.phase = 'MATCH_END';
          state.phaseTimer = 0;
          state.fighters[winner].action = 'victory';
          const arcadeCleared =
            state.mode === 'arcade' &&
            winner === 0 &&
            state.arcadeStage >= ARCADE_LADDER.length;
          if (state.mode === 'arcade') {
            state.arcadeRank = computeArcadeRank(state);
          }
          pushCallout(
            state,
            events,
            `${getFighterConfig(state.fighters[winner].id).name.toUpperCase()} WINS!`,
            winner,
            '#F3D37A',
          );
          events.push({
            type: 'matchEnd',
            winner,
            mode: state.mode,
            arcadeStage: state.arcadeStage,
            arcadeCleared,
          });
          return;
        }
        // Enter the Sudden Death round on initial 2-2 tie
        if (state.roundWinner === 'draw' && f0.roundWins === roundsToWin && f1.roundWins === roundsToWin) {
          state.round += 1;
          events.push(...resetRound(state));
          return;
        }
        // Sudden Death itself ended in a draw -> Match Draw
        state.winner = 'draw';
        state.phase = 'MATCH_END';
        state.phaseTimer = 0;
        events.push({
          type: 'matchEnd',
          winner: 'draw',
          mode: state.mode,
          arcadeStage: state.arcadeStage,
          arcadeCleared: false,
        });
        return;
      }

      if (p0Won || p1Won) {
        const winner: 0 | 1 = p0Won ? 0 : 1;
        state.winner = winner;
        state.phase = 'MATCH_END';
        state.phaseTimer = 0;
        state.fighters[winner].action = 'victory';
        const arcadeCleared =
          state.mode === 'arcade' &&
          winner === 0 &&
          state.arcadeStage >= ARCADE_LADDER.length;
        if (state.mode === 'arcade') {
          state.arcadeRank = computeArcadeRank(state);
        }
        pushCallout(
          state,
          events,
          `${getFighterConfig(state.fighters[winner].id).name.toUpperCase()} WINS!`,
          winner,
          '#F3D37A',
        );
        events.push({
          type: 'matchEnd',
          winner,
          mode: state.mode,
          arcadeStage: state.arcadeStage,
          arcadeCleared,
        });
        return;
      }

      // Advance to next round
      state.round += 1;
      events.push(...resetRound(state));
    }
  }
}
