import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ActionFlag, EMPTY_INPUT, type InputFrame } from '../../src/core/inputTypes';
import {
  computeAIInput,
  createAttractSim,
  createSim,
  stepSim,
  stepSimTick,
  toReadOnlySnapshot,
} from '../../src/sim/engine';
import type { RenderMeta } from '../../src/contracts';

const DEFAULT_META: RenderMeta = {
  fpsEstimate: 60,
  qualityTier: 'low',
  webglRenderer: 'test',
  audioUnlocked: false,
  muted: false,
};

function makeInput(
  tick: number,
  slot: 0 | 1,
): InputFrame {
  const actions =
    (tick % 40 === (slot === 0 ? 5 : 15) ? ActionFlag.Primary : 0) |
    (tick % 120 === 20 ? ActionFlag.Heavy : 0) |
    (tick % 90 === 10 ? ActionFlag.Dash : 0) |
    (tick % 180 >= 30 && tick % 180 < 60 ? ActionFlag.Ascend : 0);
  return {
    moveX: Math.sin((tick + slot * 31) * 0.08),
    moveZ: Math.cos((tick + slot * 17) * 0.06),
    actions,
    justPressed: actions,
    justReleased: 0,
    clashMash: false,
  };
}

describe('Simulation determinism & purity', () => {
  it('produces identical SimState and events across two runs with the same seed', () => {
    const s1 = createSim({
      mode: 'vs_cpu',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'hard',
      seed: 123456,
    });
    const s2 = createSim({
      mode: 'vs_cpu',
      fighters: ['frieren', 'aura'],
      arenaId: 'sanctuary',
      difficulty: 'hard',
      seed: 123456,
    });

    for (let t = 0; t < 400; t += 1) {
      const i0 = makeInput(t, 0);
      const i1 = makeInput(t, 1);
      const e1 = stepSimTick(s1, [i0, i1]);
      const e2 = stepSimTick(s2, [i0, i1]);
      expect(e1).toEqual(e2);
    }

    expect(s1).toEqual(s2);
  });

  it('produces identical AI-vs-AI attract mode trajectories for the same seed', () => {
    const a = createAttractSim(9999);
    const b = createAttractSim(9999);

    for (let t = 0; t < 240; t += 1) {
      const ia0 = computeAIInput(a, 0);
      const ia1 = computeAIInput(a, 1);
      const ib0 = computeAIInput(b, 0);
      const ib1 = computeAIInput(b, 1);
      expect(ia0).toEqual(ib0);
      expect(ia1).toEqual(ib1);
      stepSimTick(a, [ia0, ia1]);
      stepSimTick(b, [ib0, ib1]);
    }
    expect(a).toEqual(b);
  });

  it('clamps stepSim dtSec to MAX_DT_SEC (max 3 ticks per call) and respects paused', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'fern'],
      arenaId: 'sanctuary',
      difficulty: 'normal',
    });

    stepSim(sim, [EMPTY_INPUT, EMPTY_INPUT], 10.0);
    expect(sim.tick).toBe(3);

    sim.paused = true;
    stepSim(sim, [EMPTY_INPUT, EMPTY_INPUT], 0.05);
    expect(sim.tick).toBe(3);

    sim.paused = false;
    stepSim(sim, [EMPTY_INPUT, EMPTY_INPUT], NaN);
    expect(sim.tick).toBe(3);
  });

  it('returns deep-copied plain JSON snapshot from toReadOnlySnapshot with no mutators', () => {
    const sim = createSim({
      mode: 'practice',
      fighters: ['frieren', 'serie'],
      arenaId: 'dungeon',
      difficulty: 'normal',
    });
    const snap = toReadOnlySnapshot(sim, DEFAULT_META);
    snap.fighters[0].hp = 1;
    snap.training.infiniteHp = true;
    expect(sim.fighters[0].hp).toBe(1000);
    expect(sim.training.infiniteHp).toBe(false);
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
  });

  it('keeps src/sim/ strictly free of Three.js and browser globals', () => {
    const simDir = join(process.cwd(), 'src', 'sim');
    const files = readdirSync(simDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(8);
    const forbidden = [
      /from\s+['"]three/,
      /\bwindow\b/,
      /\bdocument\b/,
      /\blocalStorage\b/,
      /\bAudioContext\b/,
      /\bMath\.random\b/,
    ];
    for (const file of files) {
      const raw = readFileSync(join(simDir, file), 'utf8');
      const codeOnly = raw
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      for (const rx of forbidden) {
        expect(rx.test(codeOnly), `${file} matched forbidden pattern ${rx}`).toBe(false);
      }
    }
  });
});
