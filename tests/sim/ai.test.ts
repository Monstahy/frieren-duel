import { describe, expect, it } from 'vitest';
import { ActionFlag, EMPTY_INPUT } from '../../src/core/inputTypes';
import { AI_DIFFICULTY_IDS } from '../../src/data/aiProfiles';
import { computeAIInput, createAttractSim, createSim, stepSimTick } from '../../src/sim/engine';

describe('Tactical AI & Training dummy behaviors', () => {
  it('runs AI vs AI Attract sim cleanly for 600 ticks with spells cast and zero NaNs', () => {
    const sim = createAttractSim(42);
    let spellCasts = 0;
    for (let t = 0; t < 600; t += 1) {
      const i0 = computeAIInput(sim, 0);
      const i1 = computeAIInput(sim, 1);
      const ev = stepSimTick(sim, [i0, i1]);
      spellCasts += ev.filter((e) => e.type === 'spellCast').length;
      expect(Number.isFinite(sim.fighters[0].pos.x)).toBe(true);
      expect(Number.isFinite(sim.fighters[0].pos.y)).toBe(true);
      expect(Number.isFinite(sim.fighters[1].pos.z)).toBe(true);
    }
    expect(spellCasts).toBeGreaterThan(2);
  });

  it('scales Beam Clash mash rate monotonically across difficulties', () => {
    const counts: number[] = [];
    for (const diff of AI_DIFFICULTY_IDS) {
      const sim = createSim({
        mode: 'vs_cpu',
        fighters: ['frieren', 'aura'],
        arenaId: 'sanctuary',
        difficulty: diff,
        seed: 777,
      });
      sim.phase = 'FIGHTING';
      sim.beamClash = {
        active: true,
        pos: { x: 0, y: 1, z: 0 },
        spellA: 1,
        spellB: 2,
        balance: 50,
        timer: 180,
        maxTimer: 180,
        p0LastPressTick: -999,
        p1LastPressTick: -999,
        p0PressCount: 0,
        p1PressCount: 0,
      };
      let mashes = 0;
      for (let t = 0; t < 180; t += 1) {
        sim.tick = t;
        const inp = computeAIInput(sim, 1);
        if (inp.clashMash) mashes += 1;
      }
      counts.push(mashes);
    }
    // easy < normal < hard < archmage
    expect(counts[0]!).toBeLessThan(counts[1]!);
    expect(counts[1]!).toBeLessThan(counts[2]!);
    expect(counts[2]!).toBeLessThan(counts[3]!);
  });

  it('supports all 6 Practice dummy behaviors', () => {
    // stand
    const sStand = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
      training: { dummyBehavior: 'stand' },
    });
    expect(computeAIInput(sStand, 1)).toEqual(EMPTY_INPUT);

    // guard
    const sGuard = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
      training: { dummyBehavior: 'guard' },
    });
    expect((computeAIInput(sGuard, 1).actions & ActionFlag.Guard) !== 0).toBe(true);

    // conceal
    const sConc = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
      training: { dummyBehavior: 'conceal' },
    });
    for (let i = 0; i < 10; i += 1) {
      stepSimTick(sConc, [EMPTY_INPUT, computeAIInput(sConc, 1)]);
    }
    expect(sConc.fighters[1].stance).toBe('conceal');

    // unleash
    const sUnl = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
      training: { dummyBehavior: 'unleash' },
    });
    for (let i = 0; i < 30; i += 1) {
      stepSimTick(sUnl, [EMPTY_INPUT, computeAIInput(sUnl, 1)]);
    }
    expect(sUnl.fighters[1].stance).toBe('unleash');

    // evade
    const sEv = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
      training: { dummyBehavior: 'evade' },
    });
    const evInp = computeAIInput(sEv, 1);
    expect(Math.hypot(evInp.moveX, evInp.moveZ)).toBeGreaterThan(0.5);

    // counter
    const sCtr = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
      training: { dummyBehavior: 'counter' },
    });
    const ctrInp = computeAIInput(sCtr, 1);
    expect((ctrInp.actions & ActionFlag.Primary) !== 0).toBe(true);
  });
});
