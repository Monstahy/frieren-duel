import { describe, expect, it } from 'vitest';
import { ActionFlag, EMPTY_INPUT, type InputFrame } from '../../src/core/inputTypes';
import { MANA_RULES } from '../../src/data/roster';
import { createSim, stepSimTick } from '../../src/sim/engine';
import { getComboScaling } from '../../src/sim/spells';

function tapPrimary(): [InputFrame, InputFrame] {
  return [
    { moveX: 0, moveZ: 0, actions: ActionFlag.Primary, justPressed: ActionFlag.Primary, justReleased: 0, clashMash: false },
    { moveX: 0, moveZ: 0, actions: ActionFlag.Primary, justPressed: ActionFlag.Primary, justReleased: 0, clashMash: false },
  ];
}

function holdPrimary(): [InputFrame, InputFrame] {
  return [
    { moveX: 0, moveZ: 0, actions: ActionFlag.Primary, justPressed: 0, justReleased: 0, clashMash: false },
    { moveX: 0, moveZ: 0, actions: ActionFlag.Primary, justPressed: 0, justReleased: 0, clashMash: false },
  ];
}

function releasePrimary(): [InputFrame, InputFrame] {
  return [
    { moveX: 0, moveZ: 0, actions: 0, justPressed: 0, justReleased: ActionFlag.Primary, clashMash: false },
    { moveX: 0, moveZ: 0, actions: 0, justPressed: 0, justReleased: ActionFlag.Primary, clashMash: false },
  ];
}

describe('Spells, projectile TTL, Beam Clash & combo scaling', () => {
  it('derives moving bolt maxAge from range/speed so Zoltraak reaches across the 20m arena', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    const startHp = sim.fighters[1].hp;

    // P0 taps Primary -> releases immediately next tick
    stepSimTick(sim, [tapPrimary()[0], EMPTY_INPUT]);
    stepSimTick(sim, [releasePrimary()[0], EMPTY_INPUT]);

    let boltSawLongMaxAge = false;
    let hitEvent = false;
    for (let i = 0; i < 80; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
      for (const s of sim.spells) {
        if (s.spellId === 'frieren_zoltraak' && s.maxAge > 50) {
          boltSawLongMaxAge = true;
        }
      }
      if (ev.some((e) => e.type === 'spellHit' && e.target === 1)) {
        hitEvent = true;
      }
    }

    expect(boltSawLongMaxAge).toBe(true);
    expect(hitEvent).toBe(true);
    expect(sim.fighters[1].hp).toBeLessThan(startHp);
  });

  it('does NOT trigger Beam Clash on opposing standard bolts (cancels them cleanly)', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    stepSimTick(sim, tapPrimary());
    stepSimTick(sim, releasePrimary());

    let clashStarted = false;
    for (let i = 0; i < 60; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
      if (ev.some((e) => e.type === 'beamClashStart')) clashStarted = true;
    }
    expect(clashStarted).toBe(false);
    expect(sim.beamClash).toBeNull();
  });

  it('triggers Beam Clash on head-on charged beams, pauses roundTimer, and awards winner burst', () => {
    const sim = createSim({
      mode: 'vs_cpu',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim.phase = 'FIGHTING';
    sim.phaseTimer = 0;

    // Both hold Primary to fire Focused Beam vs Curse Beam
    stepSimTick(sim, tapPrimary());
    let clashStarted = false;
    for (let i = 0; i < 60; i += 1) {
      const ev = stepSimTick(sim, holdPrimary());
      if (ev.some((e) => e.type === 'beamClashStart')) {
        clashStarted = true;
        break;
      }
    }

    expect(clashStarted).toBe(true);
    expect(sim.beamClash).not.toBeNull();

    const timerAtStart = sim.roundTimer;
    const p1HpBefore = sim.fighters[1].hp;
    let clashEndedWinner: 0 | 1 | 'draw' | null = null;

    // P0 mashes vigorously every 6 ticks (10/s rate limit) to win
    for (let i = 0; i < 200 && sim.beamClash !== null; i += 1) {
      const p0: InputFrame = {
        moveX: 0,
        moveZ: 0,
        actions: 0,
        justPressed: 0,
        justReleased: 0,
        clashMash: true,
      };
      const ev = stepSimTick(sim, [p0, EMPTY_INPUT]);
      expect(sim.roundTimer).toBe(timerAtStart); // Paused during Beam Clash!
      const end = ev.find((e) => e.type === 'beamClashEnd');
      if (end) clashEndedWinner = end.winner;
    }

    expect(clashEndedWinner).toBe(0);
    expect(sim.fighters[1].hp).toBe(p1HpBefore - MANA_RULES.clashWinDamage);
    expect(sim.fighters[0].resonance).toBeGreaterThanOrEqual(MANA_RULES.resonanceOnClashWin);
    expect(sim.fighters[0].clashWins).toBe(1);
  });

  it('resolves Beam Clash timeout tie with 40 dmg each and ~12m spacing', () => {
    const sim = createSim({
      mode: 'vs_cpu',
      fighters: ['frieren', 'frieren'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim.phase = 'FIGHTING';
    sim.phaseTimer = 0;

    stepSimTick(sim, tapPrimary());
    for (let i = 0; i < 60 && !sim.beamClash; i += 1) {
      stepSimTick(sim, holdPrimary());
    }
    expect(sim.beamClash).not.toBeNull();

    const hp0Before = sim.fighters[0].hp;
    const hp1Before = sim.fighters[1].hp;
    let endEventWinner: 0 | 1 | 'draw' | null = null;

    // Neither player mashes -> timeout at 180f -> tie (balance === 50)
    for (let i = 0; i < 200 && sim.beamClash !== null; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
      const end = ev.find((e) => e.type === 'beamClashEnd');
      if (end) endEventWinner = end.winner;
    }

    expect(endEventWinner).toBe('draw');
    expect(sim.fighters[0].hp).toBe(hp0Before - MANA_RULES.clashTieDamage);
    expect(sim.fighters[1].hp).toBe(hp1Before - MANA_RULES.clashTieDamage);
    const sep = Math.hypot(
      sim.fighters[1].pos.x - sim.fighters[0].pos.x,
      sim.fighters[1].pos.z - sim.fighters[0].pos.z,
    );
    expect(sep).toBeCloseTo(12, 1);
  });

  it('gives Serie Sovereign Zoltraak starting clash advantage over Frieren', () => {
    const sim = createSim({
      mode: 'vs_cpu',
      fighters: ['serie', 'frieren'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim.phase = 'FIGHTING';
    sim.phaseTimer = 0;

    stepSimTick(sim, tapPrimary());
    for (let i = 0; i < 60 && !sim.beamClash; i += 1) {
      stepSimTick(sim, holdPrimary());
    }
    expect(sim.beamClash).not.toBeNull();
    // Serie clashPriority 3 > Frieren 2 -> starting balance > 50!
    expect(sim.beamClash!.balance).toBeGreaterThan(50);
  });

  it('emits dryFizzle when casting without enough mana', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim.fighters[0].mana = 5;
    const ev = stepSimTick(sim, [tapPrimary()[0], EMPTY_INPUT]);
    expect(ev.some((e) => e.type === 'dryFizzle')).toBe(true);
    expect(sim.fighters[0].dryFizzleFrames).toBeGreaterThan(0);
  });

  it('applies exact combo proration curve 100/90/80/70/60%', () => {
    expect(getComboScaling(1)).toBe(1.0);
    expect(getComboScaling(2)).toBe(0.9);
    expect(getComboScaling(3)).toBe(0.8);
    expect(getComboScaling(4)).toBe(0.7);
    expect(getComboScaling(5)).toBe(0.6);
    expect(getComboScaling(12)).toBe(0.6);
  });
});
