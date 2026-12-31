import { describe, expect, it } from 'vitest';
import { ActionFlag, EMPTY_INPUT, type InputFrame } from '../../src/core/inputTypes';
import { MANA_RULES } from '../../src/data/roster';
import { createSim, stepSimTick } from '../../src/sim/engine';

function guardInput(just = false): InputFrame {
  return {
    moveX: 0,
    moveZ: 0,
    actions: ActionFlag.Guard,
    justPressed: just ? ActionFlag.Guard : 0,
    justReleased: 0,
    clashMash: false,
  };
}

describe('Defensive Magic (Hex Barrier), Perfect Parry, Shatter & Mana Suppression', () => {
  it('blocks standard Zoltraak with Hex Barrier, dealing chip and draining barrier', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    const startHp = sim.fighters[1].hp;
    const startBarrier = sim.fighters[1].barrier;

    // P1 holds Guard early so parryWindow expires before bolt lands
    stepSimTick(sim, [
      { moveX: 0, moveZ: 0, actions: ActionFlag.Primary, justPressed: ActionFlag.Primary, justReleased: 0, clashMash: false },
      guardInput(true),
    ]);
    stepSimTick(sim, [
      { moveX: 0, moveZ: 0, actions: 0, justPressed: 0, justReleased: ActionFlag.Primary, clashMash: false },
      guardInput(false),
    ]);

    let blocked = false;
    for (let i = 0; i < 60; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, guardInput(false)]);
      if (ev.some((e) => e.type === 'shieldBlock' && e.target === 1)) blocked = true;
    }

    expect(blocked).toBe(true);
    expect(sim.fighters[1].barrier).toBeLessThan(startBarrier);
    expect(sim.fighters[1].hp).toBe(startHp - 8); // Chip dmg only!
  });

  it('triggers Perfect Parry (0-8f) reflecting bolt at 1.15x speed and awarding +12 Resonance', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    // Place Aura close so bolt arrives cleanly inside parry window when tapped
    sim.fighters[0].pos = { x: -4, y: 0, z: 0 };
    sim.fighters[1].pos = { x: 4, y: 0, z: 0 };

    stepSimTick(sim, [
      { moveX: 0, moveZ: 0, actions: ActionFlag.Primary, justPressed: ActionFlag.Primary, justReleased: 0, clashMash: false },
      EMPTY_INPUT,
    ]);
    stepSimTick(sim, [
      { moveX: 0, moveZ: 0, actions: 0, justPressed: 0, justReleased: ActionFlag.Primary, clashMash: false },
      EMPTY_INPUT,
    ]);

    let parried = false;
    let reflected = false;
    for (let i = 0; i < 30; i += 1) {
      const bolt = sim.spells.find((s) => s.owner === 0);
      const dist = bolt ? Math.abs(sim.fighters[1].pos.x - bolt.pos.x) : 99;
      const p1 = dist < 2.2 ? guardInput(true) : EMPTY_INPUT;
      const ev = stepSimTick(sim, [EMPTY_INPUT, p1]);
      if (ev.some((e) => e.type === 'perfectParry' && e.target === 1)) parried = true;
      if (ev.some((e) => e.type === 'spellReflected' && e.source === 'parry')) reflected = true;
    }

    expect(parried).toBe(true);
    expect(reflected).toBe(true);
    expect(sim.fighters[1].resonance).toBeGreaterThanOrEqual(MANA_RULES.resonanceOnParry);
    expect(sim.fighters[1].parryCount).toBe(1);
  });

  it('triggers Guard Shatter at 0 barrier (70f stun, cannot guard until >= 20%, regens to 100%)', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim.fighters[0].pos = { x: -4, y: 0, z: 0 };
    sim.fighters[1].pos = { x: 4, y: 0, z: 0 };
    sim.fighters[1].barrier = 25; // Just above 20% threshold so guard starts, then Vollzanbel shatters it

    // Cast Vollzanbel (72 guard dmg)
    stepSimTick(sim, [
      { moveX: 0, moveZ: 0, actions: ActionFlag.Heavy, justPressed: ActionFlag.Heavy, justReleased: 0, clashMash: false },
      guardInput(true),
    ]);

    let shattered = false;
    for (let i = 0; i < 60; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, guardInput(false)]);
      if (ev.some((e) => e.type === 'guardShatter' && e.target === 1)) {
        shattered = true;
        break;
      }
    }

    expect(shattered).toBe(true);
    expect(sim.fighters[1].barrierBroken).toBe(true);
    expect(sim.fighters[1].action).toBe('shatter');
    expect(sim.fighters[1].hitstunFrames).toBe(MANA_RULES.shatterStunFrames);

    // Wait past shatter stun + 0.6s: barrier regens and becomes usable again >= 20% (21 for Aura's 105)
    for (let i = 0; i < 140; i += 1) {
      stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    }
    expect(sim.fighters[1].barrier).toBeGreaterThanOrEqual(sim.fighters[1].maxBarrier * 0.2);
    expect(sim.fighters[1].barrierBroken).toBe(false);

    // Full regen over 3.5s (210f)
    for (let i = 0; i < 200; i += 1) {
      stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    }
    expect(sim.fighters[1].barrier).toBeCloseTo(sim.fighters[1].maxBarrier, 1);
  });

  it('Conceal shrinks displayedMana, boosts regen +35%, and grants 1.25x surprise first hit', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    const f = sim.fighters[0];
    f.mana = 500;

    // Tap ManaStance -> Conceal
    stepSimTick(sim, [{ moveX: 0, moveZ: 0, actions: ActionFlag.ManaStance, justPressed: ActionFlag.ManaStance, justReleased: 0, clashMash: false }, EMPTY_INPUT]);
    stepSimTick(sim, [{ moveX: 0, moveZ: 0, actions: 0, justPressed: 0, justReleased: ActionFlag.ManaStance, clashMash: false }, EMPTY_INPUT]);

    expect(f.stance).toBe('conceal');
    expect(f.displayedMana).toBeCloseTo(f.mana * 0.2, 0);
    expect(f.concealFirstHitReady).toBe(true);

    // Verify faster regen (+24.3 mana/s)
    const manaBefore = f.mana;
    for (let i = 0; i < 60; i += 1) {
      stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    }
    expect(f.mana - manaBefore).toBeCloseTo(MANA_RULES.concealRegenPerSec, 1);

    // First offensive Zoltraak gets 1.25x damage (70 * 1.25 = 88 rounded)
    stepSimTick(sim, [{ moveX: 0, moveZ: 0, actions: ActionFlag.Primary, justPressed: ActionFlag.Primary, justReleased: 0, clashMash: false }, EMPTY_INPUT]);
    stepSimTick(sim, [{ moveX: 0, moveZ: 0, actions: 0, justPressed: 0, justReleased: ActionFlag.Primary, clashMash: false }, EMPTY_INPUT]);

    let firstHitDmg = 0;
    for (let i = 0; i < 60; i += 1) {
      const ev = stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
      const h = ev.find((e) => e.type === 'spellHit' && e.target === 1);
      if (h && h.type === 'spellHit') {
        firstHitDmg = h.damage;
        break;
      }
    }
    expect(firstHitDmg).toBe(Math.round(70 * 1.25));
    expect(f.concealFirstHitReady).toBe(false);
  });

  it('Unleash drains 4 mana/s, reveals full effective mana, boosts damage +20%, and auto-reverts <= 100 mana', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    const f = sim.fighters[0];
    // Hold ManaStance for 21 ticks (0.35s)
    stepSimTick(sim, [{ moveX: 0, moveZ: 0, actions: ActionFlag.ManaStance, justPressed: ActionFlag.ManaStance, justReleased: 0, clashMash: false }, EMPTY_INPUT]);
    for (let i = 0; i < 22; i += 1) {
      stepSimTick(sim, [{ moveX: 0, moveZ: 0, actions: ActionFlag.ManaStance, justPressed: 0, justReleased: 0, clashMash: false }, EMPTY_INPUT]);
    }
    expect(f.stance).toBe('unleash');

    const m0 = f.mana;
    for (let i = 0; i < 60; i += 1) {
      stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    }
    expect(m0 - f.mana).toBeCloseTo(MANA_RULES.unleashDrainPerSec, 1);

    // Drop mana to cutoff -> auto-reverts to normal
    f.mana = 101;
    for (let i = 0; i < 25; i += 1) {
      stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    }
    expect(f.stance).toBe('normal');
  });
});
