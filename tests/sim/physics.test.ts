import { describe, expect, it } from 'vitest';
import { ActionFlag, EMPTY_INPUT, type InputFrame } from '../../src/core/inputTypes';
import { MANA_RULES } from '../../src/data/roster';
import { hasLineOfSight, raycastPillars, resolvePillarCollisions } from '../../src/sim/collision';
import { createSim, stepSimTick } from '../../src/sim/engine';

function moveInput(moveX: number, moveZ: number, extra = 0, just = 0): InputFrame {
  return {
    moveX,
    moveZ,
    actions: extra,
    justPressed: just,
    justReleased: 0,
    clashMash: false,
  };
}

describe('Physics, flight, dash, pillars & wall-bounce', () => {
  it('moves fighters in XZ and supports flight ascend/hover/descend within [0, 7.5]', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    const startX = sim.fighters[0].pos.x;

    // Move right in XZ for 30 ticks
    for (let i = 0; i < 30; i += 1) {
      stepSimTick(sim, [moveInput(1, 0), EMPTY_INPUT]);
    }
    expect(sim.fighters[0].pos.x).toBeGreaterThan(startX + 2.5);

    // Ascend above ceiling target and verify clamp at 7.5m
    for (let i = 0; i < 120; i += 1) {
      stepSimTick(sim, [moveInput(0, 0, ActionFlag.Ascend), EMPTY_INPUT]);
    }
    expect(sim.fighters[0].pos.y).toBeCloseTo(MANA_RULES.maxAltitude, 3);
    expect(sim.fighters[0].grounded).toBe(false);

    // Hover stays steady with zero vertical input
    const hoverY = sim.fighters[0].pos.y;
    for (let i = 0; i < 20; i += 1) {
      stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    }
    expect(sim.fighters[0].pos.y).toBeCloseTo(hoverY, 3);

    // Descend back to floor
    for (let i = 0; i < 120; i += 1) {
      stepSimTick(sim, [moveInput(0, 0, ActionFlag.Descend), EMPTY_INPUT]);
    }
    expect(sim.fighters[0].pos.y).toBe(0);
    expect(sim.fighters[0].grounded).toBe(true);
  });

  it('grants 10f dash i-frames, spawns afterimages, respects cooldown, and extends distance in Conceal', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });

    const startX = sim.fighters[0].pos.x;
    const events = stepSimTick(sim, [moveInput(1, 0, ActionFlag.Dash, ActionFlag.Dash), EMPTY_INPUT]);
    expect(events.some((e) => e.type === 'dash')).toBe(true);
    expect(sim.fighters[0].action).toBe('dash');
    expect(sim.fighters[0].invulnFrames).toBe(MANA_RULES.dashIFrames);
    expect(sim.fighters[0].cooldowns.dash).toBeGreaterThan(0);
    expect(sim.afterimages.length).toBeGreaterThan(0);

    for (let i = 0; i < 15; i += 1) {
      stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    }
    const normalDashDist = sim.fighters[0].pos.x - startX;
    expect(normalDashDist).toBeGreaterThan(5.0);

    // Conceal dash goes 15% further
    const sim2 = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    sim2.fighters[0].stance = 'conceal';
    const startX2 = sim2.fighters[0].pos.x;
    stepSimTick(sim2, [moveInput(1, 0, ActionFlag.Dash, ActionFlag.Dash), EMPTY_INPUT]);
    for (let i = 0; i < 15; i += 1) {
      stepSimTick(sim2, [EMPTY_INPUT, EMPTY_INPUT]);
    }
    const concealDashDist = sim2.fighters[0].pos.x - startX2;
    expect(concealDashDist).toBeGreaterThan(normalDashDist * 1.1);
  });

  it('slides cleanly around arena pillars and accurately raycasts LoS', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'ubel'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    const p = sim.pillars[0]!;
    // Place fighter overlapping pillar and resolve
    sim.fighters[0].pos = { x: p.x + 0.1, y: 0, z: p.z + 0.1 };
    sim.fighters[0].vel = { x: -5, y: 0, z: -5 };
    resolvePillarCollisions(sim.fighters[0], 0.55, sim.pillars);
    const dist = Math.hypot(sim.fighters[0].pos.x - p.x, sim.fighters[0].pos.z - p.z);
    expect(dist).toBeGreaterThanOrEqual(p.radius + 0.55 - 1e-3);

    // LoS blocked through pillar center
    const a = { x: p.x - 4, y: 1.0, z: p.z };
    const b = { x: p.x + 4, y: 1.0, z: p.z };
    expect(hasLineOfSight(a, b, sim.pillars)).toBe(false);
    const hit = raycastPillars(a, b, sim.pillars);
    expect(hit).not.toBeNull();
    expect(hit!.pillarIndex).toBe(0);

    // LoS clear above pillar height
    expect(hasLineOfSight({ x: p.x - 4, y: p.height + 2, z: p.z }, { x: p.x + 4, y: p.height + 2, z: p.z }, sim.pillars)).toBe(true);
  });

  it('triggers wallBounce when knocked into outer arena dome at speed > 16 m/s', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });
    const f = sim.fighters[0];
    f.pos = { x: sim.arenaRadius - 0.7, y: 0, z: 0 };
    f.vel = { x: 24, y: 0, z: 0 };
    f.action = 'hitstun';
    f.hitstunFrames = 20;

    const events = stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    const wb = events.find((e) => e.type === 'wallBounce');
    expect(wb).toBeDefined();
    expect(f.pos.x).toBeLessThanOrEqual(sim.arenaRadius - 0.55 + 1e-3);
    expect(f.vel.x).toBeLessThan(0); // Rebounded inward!
  });

  it('never produces NaNs when fighters overlap at the exact same position', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'dungeon',
      difficulty: 'normal',
    });
    sim.fighters[0].pos = { x: 0, y: 0, z: 0 };
    sim.fighters[1].pos = { x: 0, y: 0, z: 0 };
    stepSimTick(sim, [EMPTY_INPUT, EMPTY_INPUT]);
    expect(Number.isFinite(sim.fighters[0].pos.x)).toBe(true);
    expect(Number.isFinite(sim.fighters[1].pos.x)).toBe(true);
    expect(Number.isFinite(sim.fighters[0].yaw)).toBe(true);
    expect(Number.isFinite(sim.fighters[1].yaw)).toBe(true);
    expect(Math.hypot(sim.fighters[1].pos.x - sim.fighters[0].pos.x, sim.fighters[1].pos.z - sim.fighters[0].pos.z)).toBeGreaterThan(0.5);
  });
});
