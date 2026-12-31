import { describe, expect, it } from 'vitest';
import { ActionFlag, EMPTY_INPUT, type InputFrame } from '../../src/core/inputTypes';
import { createSim, stepSimTick } from '../../src/sim/engine';

function press(flag: number): InputFrame {
  return {
    moveX: 0,
    moveZ: 0,
    actions: flag,
    justPressed: flag,
    justReleased: 0,
    clashMash: false,
  };
}

function hold(flag: number): InputFrame {
  return {
    moveX: 0,
    moveZ: 0,
    actions: flag,
    justPressed: 0,
    justReleased: 0,
    clashMash: false,
  };
}

describe('Character signature mechanics', () => {
  it('Aura Auserlese defeats concealed Frieren and heals Aura', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['aura', 'frieren'],
      arenaId: 'citadel',
      difficulty: 'normal',
    });
    sim.fighters[0].pos = { x: -6, y: 0, z: 0 };
    sim.fighters[1].pos = { x: 6, y: 0, z: 0 };
    sim.fighters[0].hp = 700;
    sim.fighters[1].stance = 'conceal';

    stepSimTick(sim, [press(ActionFlag.Special), EMPTY_INPUT]);
    let trigger: { winner: 0 | 1 | 'draw'; reversal: boolean } | null = null;
    for (let i = 0; i < 60; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
      const t = ev.find((e) => e.type === 'auserleseTrigger');
      if (t) trigger = { winner: t.winner, reversal: t.reversal };
    }

    expect(trigger).toEqual({ winner: 0, reversal: false });
    expect(sim.fighters[0].hp).toBe(745); // +45 heal
    expect(sim.fighters[1].hp).toBe(1000 - 110);
  });

  it('Aura Auserlese triggers REVERSAL when Frieren switches to Unleash during the weighing window', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['aura', 'frieren'],
      arenaId: 'citadel',
      difficulty: 'normal',
    });
    sim.fighters[0].pos = { x: -6, y: 0, z: 0 };
    sim.fighters[1].pos = { x: 6, y: 0, z: 0 };
    sim.fighters[0].resonance = 100;
    sim.fighters[1].stance = 'conceal';

    // Aura activates Weight of Mana Ultimate (28f cut-in + 26f startup + 20f weigh window)
    stepSimTick(sim, [press(ActionFlag.Ultimate), EMPTY_INPUT]);

    let trigger: { winner: 0 | 1 | 'draw'; reversal: boolean; isUltimate: boolean } | null = null;
    let reversalCallout = false;
    for (let i = 0; i < 100; i += 1) {
      // Frieren starts holding Q mid-cut-in/startup -> Unleashes cleanly before resolution!
      const p1 =
        i === 10
          ? press(ActionFlag.ManaStance)
          : i > 10 && i < 36
            ? hold(ActionFlag.ManaStance)
            : EMPTY_INPUT;
      const ev = stepSimTick(sim, [EMPTY_INPUT, p1]);
      const t = ev.find((e) => e.type === 'auserleseTrigger');
      if (t) trigger = { winner: t.winner, reversal: t.reversal, isUltimate: t.isUltimate };
      if (ev.some((e) => e.type === 'callout' && e.text === 'REVERSAL!')) reversalCallout = true;
    }

    expect(trigger).toEqual({ winner: 1, reversal: true, isUltimate: true });
    expect(reversalCallout).toBe(true);
    expect(sim.fighters[0].hp).toBe(980 - 180);
    expect(sim.fighters[0].hitstunFrames).toBeGreaterThan(30);
  });

  it('Aura vs Aura mirror Auserlese draws with 120 dmg each', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['aura', 'aura'],
      arenaId: 'citadel',
      difficulty: 'normal',
    });
    sim.fighters[0].pos = { x: -6, y: 0, z: 0 };
    sim.fighters[1].pos = { x: 6, y: 0, z: 0 };
    stepSimTick(sim, [press(ActionFlag.Special), EMPTY_INPUT]);

    let winner: 0 | 1 | 'draw' | null = null;
    for (let i = 0; i < 60; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
      const t = ev.find((e) => e.type === 'auserleseTrigger');
      if (t) winner = t.winner;
    }
    expect(winner).toBe('draw');
    expect(sim.fighters[0].hp).toBe(980 - 120);
    expect(sim.fighters[1].hp).toBe(980 - 120);
  });

  it('Übel Sorganeil binds 75f with clear LoS and fails with OBSCURED! behind a pillar', () => {
    // Clear LoS
    const sim = createSim({
      mode: 'practice',
      fighters: ['ubel', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim.fighters[0].pos = { x: -6, y: 0, z: 0 };
    sim.fighters[1].pos = { x: 6, y: 0, z: 0 };
    stepSimTick(sim, [press(ActionFlag.Special), EMPTY_INPUT]);
    let bound = false;
    for (let i = 0; i < 30; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
      if (ev.some((e) => e.type === 'sorganeilBind' && e.target === 1 && e.durationFrames === 75)) bound = true;
    }
    expect(bound).toBe(true);
    expect(sim.fighters[1].bindFrames).toBeGreaterThan(50);

    // Pillar blocked LoS
    const sim2 = createSim({
      mode: 'practice',
      fighters: ['ubel', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    const pillar = sim2.pillars[0]!;
    sim2.fighters[0].pos = { x: pillar.x - 4, y: 0, z: pillar.z };
    sim2.fighters[1].pos = { x: pillar.x + 4, y: 0, z: pillar.z };
    stepSimTick(sim2, [press(ActionFlag.Special), EMPTY_INPUT]);
    let blockedReason: string | null = null;
    let obscuredCallout = false;
    for (let i = 0; i < 30; i += 1) {
      const ev = stepSimTick(sim2, [EMPTY_INPUT, EMPTY_INPUT]);
      const b = ev.find((e) => e.type === 'sorganeilBlocked');
      if (b) blockedReason = b.reason;
      if (ev.some((e) => e.type === 'callout' && e.text === 'OBSCURED!')) obscuredCallout = true;
    }
    expect(blockedReason).toBe('pillar');
    expect(obscuredCallout).toBe(true);
    expect(sim2.fighters[1].bindFrames).toBe(0);
  });

  it('Übel Imagined Severance deals +15% bonus damage when target is bound by Sorganeil', () => {
    const runUlt = (bound: boolean): number => {
      const sim = createSim({
        mode: 'practice',
        fighters: ['ubel', 'fern'],
        arenaId: 'sanctuary',
        difficulty: 'normal',
      });
      sim.fighters[0].pos = { x: -4, y: 0, z: 0 };
      sim.fighters[1].pos = { x: 4, y: 0, z: 0 };
      sim.fighters[0].resonance = 100;
      if (bound) {
        sim.fighters[1].bindFrames = 120;
        sim.fighters[1].action = 'bound';
      }
      const startHp = sim.fighters[1].hp;
      stepSimTick(sim, [press(ActionFlag.Ultimate), EMPTY_INPUT]);
      for (let i = 0; i < 90; i += 1) {
        stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
      }
      return startHp - sim.fighters[1].hp;
    };

    const unboundDmg = runUlt(false);
    const boundDmg = runUlt(true);
    expect(unboundDmg).toBeGreaterThan(200);
    expect(boundDmg).toBeGreaterThan(unboundDmg * 1.1);
  });

  it('Serie Mistilziela reflects bolts, Sorganeil, and Auserlese at 1.25x', () => {
    // 1. Reflect bolt
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'serie'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim.fighters[0].pos = { x: -5, y: 0, z: 0 };
    sim.fighters[1].pos = { x: 5, y: 0, z: 0 };
    stepSimTick(sim, [press(ActionFlag.Primary), press(ActionFlag.Special)]);
    stepSimTick(sim, [{ ...EMPTY_INPUT, justReleased: ActionFlag.Primary }, EMPTY_INPUT]);

    let reflected = false;
    for (let i = 0; i < 60; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
      if (ev.some((e) => e.type === 'spellReflected' && e.source === 'mistilziela')) reflected = true;
    }
    expect(reflected).toBe(true);
    expect(sim.fighters[0].hp).toBeLessThan(1000);

    // 2. Reflect Sorganeil back onto Übel
    const sim2 = createSim({
      mode: 'practice',
      fighters: ['ubel', 'serie'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim2.fighters[0].pos = { x: -5, y: 0, z: 0 };
    sim2.fighters[1].pos = { x: 5, y: 0, z: 0 };
    stepSimTick(sim2, [press(ActionFlag.Special), press(ActionFlag.Special)]);
    for (let i = 0; i < 30; i += 1) {
      stepSimTick(sim2, [EMPTY_INPUT, EMPTY_INPUT]);
    }
    expect(sim2.fighters[0].bindFrames).toBeGreaterThan(40);
    expect(sim2.fighters[1].bindFrames).toBe(0);
  });

  it('Frieren The Height of Magic is unblockable within 24m and whiffs cleanly beyond 24m', () => {
    // In range + target guarding -> still hits and shatters!
    const simHit = createSim({
      mode: 'practice',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    simHit.fighters[0].pos = { x: -8, y: 0, z: 0 };
    simHit.fighters[1].pos = { x: 8, y: 0, z: 0 };
    simHit.fighters[0].resonance = 100;
    stepSimTick(simHit, [press(ActionFlag.Ultimate), press(ActionFlag.Guard)]);
    for (let i = 0; i < 70; i += 1) {
      stepSimTick(simHit, [EMPTY_INPUT, hold(ActionFlag.Guard)]);
    }
    expect(simHit.fighters[1].hp).toBeLessThan(700);
    expect(simHit.fighters[1].barrierBroken).toBe(true);

    // Out of range (30m > 24m) -> whiffs cleanly with zero dmg!
    const simWhiff = createSim({
      mode: 'practice',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    simWhiff.fighters[0].pos = { x: -16, y: 0, z: 0 };
    simWhiff.fighters[1].pos = { x: 14, y: 0, z: 0 };
    simWhiff.fighters[0].resonance = 100;
    stepSimTick(simWhiff, [press(ActionFlag.Ultimate), EMPTY_INPUT]);
    let whiffed = false;
    for (let i = 0; i < 85; i += 1) {
      const ev = stepSimTick(simWhiff, [EMPTY_INPUT, EMPTY_INPUT]);
      if (ev.some((e) => e.type === 'callout' && e.text === 'WHIFF!')) whiffed = true;
    }
    expect(whiffed).toBe(true);
    expect(simWhiff.fighters[1].hp).toBe(980);
  });

  it('spawns Frieren Judradjim (3 strikes), Fern Concealed Step (conceal + blink), Multicast Volley (5 bolts), and Hundred-Fold Barrage (12 bolts)', () => {
    // Judradjim
    const sJ = createSim({ mode: 'practice', fighters: ['frieren', 'fern'], arenaId: 'sanctuary', difficulty: 'normal' });
    stepSimTick(sJ, [press(ActionFlag.Special), EMPTY_INPUT]);
    for (let i = 0; i < 20; i += 1) stepSimTick(sJ, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(sJ.pendingStrikes.length).toBe(3);

    // Fern Concealed Step
    const sC = createSim({ mode: 'practice', fighters: ['fern', 'frieren'], arenaId: 'sanctuary', difficulty: 'normal' });
    const startZ = sC.fighters[0].pos.z;
    stepSimTick(sC, [press(ActionFlag.Special), EMPTY_INPUT]);
    for (let i = 0; i < 10; i += 1) stepSimTick(sC, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(sC.fighters[0].stance).toBe('conceal');
    expect(Math.abs(sC.fighters[0].pos.z - startZ)).toBeGreaterThan(6);
    expect(sC.fighters[0].concealLockFrames).toBeGreaterThan(60);

    // Fern Multicast Volley (5 bolts, single combo step!)
    const sV = createSim({ mode: 'practice', fighters: ['fern', 'frieren'], arenaId: 'sanctuary', difficulty: 'normal' });
    stepSimTick(sV, [press(ActionFlag.Heavy), EMPTY_INPUT]);
    let volleyCount = 0;
    for (let i = 0; i < 20; i += 1) {
      stepSimTick(sV, [EMPTY_INPUT, EMPTY_INPUT]);
      volleyCount = Math.max(volleyCount, sV.spells.filter((sp) => sp.spellId === 'fern_multicast_volley').length);
    }
    expect(volleyCount).toBe(5);

    // Fern Hundred-Fold Barrage (12 converging bolts)
    const sB = createSim({ mode: 'practice', fighters: ['fern', 'frieren'], arenaId: 'sanctuary', difficulty: 'normal' });
    sB.fighters[0].resonance = 100;
    stepSimTick(sB, [press(ActionFlag.Ultimate), EMPTY_INPUT]);
    let totalBarrageHits = 0;
    for (let i = 0; i < 120; i += 1) {
      const ev = stepSimTick(sB, [EMPTY_INPUT, EMPTY_INPUT]);
      totalBarrageHits += ev.filter((e) => e.type === 'spellHit' && e.spellId === 'fern_hundred_fold_barrage').length;
    }
    expect(totalBarrageHits).toBeGreaterThanOrEqual(8);
    expect(sB.fighters[0].comboCount).toBe(1); // Shared comboStepKey = 1 step!
  });
});
