import { describe, expect, it } from 'vitest';
import { EMPTY_INPUT } from '../../src/core/inputTypes';
import { MANA_RULES } from '../../src/data/roster';
import {
  advanceArcadeStage,
  applyTrainingFlags,
  createSim,
  resetRound,
  stepSimTick,
} from '../../src/sim/engine';

function advancePastPhase(sim: ReturnType<typeof createSim>, maxTicks = 250): void {
  const start = sim.phase;
  for (let i = 0; i < maxTicks && sim.phase === start; i += 1) {
    stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
  }
}

describe('Match rules, Bo3, Sudden Death, Arcade progression & Training flags', () => {
  it('runs full Bo3 flow INTRO -> FIGHTING -> KO -> ROUND_END -> MATCH_END', () => {
    const sim = createSim({
      mode: 'vs_cpu',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    expect(sim.phase).toBe('INTRO');
    advancePastPhase(sim);
    expect(sim.phase).toBe('FIGHTING');

    // Round 1 win for P0
    sim.fighters[1].hp = 0;
    stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(sim.phase).toBe('KO');
    advancePastPhase(sim, 300);
    expect(sim.phase).toBe('ROUND_END');
    expect(sim.fighters[0].roundWins).toBe(1);
    advancePastPhase(sim, 200);
    expect(sim.phase).toBe('INTRO');
    expect(sim.round).toBe(2);

    // Round 2 win for P0 -> MATCH_END
    advancePastPhase(sim, 200);
    expect(sim.phase).toBe('FIGHTING');
    sim.fighters[1].hp = 0;
    stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    advancePastPhase(sim, 300); // KO -> ROUND_END
    advancePastPhase(sim, 200); // ROUND_END -> MATCH_END
    expect(sim.phase).toBe('MATCH_END');
    expect(sim.winner).toBe(0);
    expect(sim.fighters[0].action).toBe('victory');
  });

  it('awards timeout win to higher HP% fighter', () => {
    const sim = createSim({
      mode: 'vs_cpu',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim.phase = 'FIGHTING';
    sim.roundTimer = 0.01;
    sim.fighters[0].hp = 900; // 90%
    sim.fighters[1].hp = 600; // 68%
    stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(sim.roundWinner).toBe(0);
    expect(sim.fighters[0].roundWins).toBe(1);
  });

  it('handles Double KO 2-2 tie by triggering Sudden Death (50% HP, 100% Mana, 60s) and resolves decisive winner cleanly', () => {
    const sim = createSim({
      mode: 'local_2p',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim.phase = 'FIGHTING';
    sim.fighters[0].roundWins = 1;
    sim.fighters[1].roundWins = 1;

    // Double KO pushes both to 2-2 -> triggers Sudden Death!
    sim.fighters[0].hp = 0;
    sim.fighters[1].hp = 0;
    stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(sim.suddenDeath).toBe(true);
    expect(sim.fighters[0].roundWins).toBe(2);
    expect(sim.fighters[1].roundWins).toBe(2);

    advancePastPhase(sim, 300); // KO -> ROUND_END
    advancePastPhase(sim, 200); // ROUND_END -> INTRO (Sudden Death!)
    expect(sim.phase).toBe('INTRO');
    expect(sim.fighters[0].hp).toBe(Math.round(sim.fighters[0].maxHp * 0.5));
    expect(sim.fighters[1].hp).toBe(Math.round(sim.fighters[1].maxHp * 0.5));
    expect(sim.fighters[0].mana).toBe(sim.fighters[0].maxMana);
    expect(sim.roundTimer).toBe(MANA_RULES.suddenDeathDurationSec);

    // P1 wins Sudden Death decisively -> matchEnd winner = 1 (NOT draw!)
    advancePastPhase(sim, 200);
    expect(sim.phase).toBe('FIGHTING');
    sim.fighters[0].hp = 0;
    stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    advancePastPhase(sim, 300);
    advancePastPhase(sim, 200);
    expect(sim.phase).toBe('MATCH_END');
    expect(sim.winner).toBe(1);
  });

  it('progresses through all 4 Arcade stages (fern -> ubel -> aura -> serie)', () => {
    const sim = createSim({
      mode: 'arcade',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    expect(sim.arcadeStage).toBe(1);
    expect(sim.fighters[1].id).toBe('fern');

    expect(advanceArcadeStage(sim)).toBe(true);
    expect(sim.arcadeStage).toBe(2);
    expect(sim.fighters[1].id).toBe('ubel');
    expect(sim.arenaId).toBe('dungeon');

    expect(advanceArcadeStage(sim)).toBe(true);
    expect(sim.arcadeStage).toBe(3);
    expect(sim.fighters[1].id).toBe('aura');
    expect(sim.arenaId).toBe('citadel');

    expect(advanceArcadeStage(sim)).toBe(true);
    expect(sim.arcadeStage).toBe(4);
    expect(sim.fighters[1].id).toBe('serie');
    expect(sim.difficulty).toBe('archmage');

    expect(advanceArcadeStage(sim)).toBe(false);
  });

  it('respects Training flags (infiniteHp, infiniteMana, infiniteUlt) and clean resetRound', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    applyTrainingFlags(sim, { infiniteHp: true, infiniteMana: true, infiniteUlt: true });
    sim.fighters[0].hp = 100;
    sim.fighters[0].mana = 10;
    sim.fighters[0].resonance = 0;
    stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(sim.fighters[0].hp).toBe(sim.fighters[0].maxHp);
    expect(sim.fighters[0].mana).toBe(sim.fighters[0].maxMana);
    expect(sim.fighters[0].resonance).toBe(sim.fighters[0].maxResonance);

    sim.fighters[0].pos.x = 12;
    sim.spells.length = 0;
    const ev = resetRound(sim);
    expect(ev.some((e) => e.type === 'roundStart')).toBe(true);
    expect(sim.fighters[0].pos.x).toBe(-10);
    expect(sim.spells.length).toBe(0);
  });
});
