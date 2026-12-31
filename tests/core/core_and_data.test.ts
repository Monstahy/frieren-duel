import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CONTROL_BINDINGS,
  DEFAULT_SETTINGS,
  type ReadOnlyDebugHandle,
} from '../../src/contracts';
import {
  ActionFlag,
  DEFAULT_MAX_BUFFER_ENTRIES,
  EMPTY_INPUT,
  FIXED_DT_SEC,
  InputBuffer,
  MAX_DT_SEC,
  PHASE_TRANSITIONS,
  assertTransitionPhase,
  canTransitionPhase,
  createEventQueue,
  createFixedLoop,
  createPhaseMachine,
  createRng,
  hasFlag,
  stepRngState,
} from '../../src/core';
import {
  AI_DIFFICULTY_IDS,
  AI_PROFILES,
  ARCADE_LADDER,
  ARENAS,
  ARENA_IDS,
  FIGHTER_IDS,
  MANA_RULES,
  ROSTER,
  SPELL_KITS,
  getAIProfile,
  getAllSpells,
  getArcadeStage,
  getArenaConfig,
  getFighterConfig,
  getSpellConfig,
} from '../../src/data';
import type { AIDifficulty, ArenaId, FighterId, GamePhase, SpellSlot } from '../../src/sim/types';

const PROJECT_ROOT = resolve(import.meta.dirname, '../..');

function collectTsFiles(dirPath: string): string[] {
  const entries = readdirSync(dirPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

describe('Core — PRNG (Mulberry32)', () => {
  it('produces identical sequences for the same seed', () => {
    const a = createRng(133742);
    const b = createRng(133742);
    for (let i = 0; i < 50; i += 1) {
      expect(a.next()).toBe(b.next());
      expect(a.getState()).toBe(b.getState());
    }
  });

  it('produces distinct sequences for different seeds and matches stepRngState', () => {
    const a = createRng(1);
    const b = createRng(2);
    expect(a.next()).not.toBe(b.next());

    const rng = createRng(987654);
    let state = rng.getState();
    for (let i = 0; i < 20; i += 1) {
      const stepped = stepRngState(state);
      state = stepped.state;
      expect(stepped.value).toBe(rng.next());
      expect(state).toBe(rng.getState());
    }
  });

  it('stays within [0, 1), range(min, max), and int(min, max) bounds', () => {
    const rng = createRng(2026);
    for (let i = 0; i < 200; i += 1) {
      const n = rng.next();
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);

      const r = rng.range(-5.5, 12.25);
      expect(r).toBeGreaterThanOrEqual(-5.5);
      expect(r).toBeLessThan(12.25);

      const k = rng.int(3, 7);
      expect(Number.isInteger(k)).toBe(true);
      expect(k).toBeGreaterThanOrEqual(3);
      expect(k).toBeLessThanOrEqual(7);
    }
  });

  it('throws on inverted or non-finite range/int bounds', () => {
    const rng = createRng(42);
    expect(() => rng.range(5, 1)).toThrow(RangeError);
    expect(() => rng.int(10, 2)).toThrow(RangeError);
    expect(() => rng.range(Number.NaN, 5)).toThrow(RangeError);
    expect(() => rng.range(0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => rng.int(Number.NEGATIVE_INFINITY, 0)).toThrow(RangeError);
    expect(() => rng.int(0, Number.NaN)).toThrow(RangeError);
    expect(() => rng.int(0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(rng.range(4.5, 4.5)).toBe(4.5);
    expect(rng.int(7, 7)).toBe(7);
  });

  it('normalizes edge-case seeds identically across createRng and stepRngState', () => {
    const edgeSeeds = [0, -0, -1, 0xffffffff, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1.5];
    for (const seed of edgeSeeds) {
      const rng = createRng(seed);
      const stepped = stepRngState(seed);
      const nextVal = rng.next();
      expect(nextVal).toBeGreaterThanOrEqual(0);
      expect(nextVal).toBeLessThan(1);
      expect(Number.isFinite(nextVal)).toBe(true);
      expect(stepped.value).toBe(nextVal);
      expect(stepped.state).toBe(rng.getState());
    }
  });
});

describe('Core — EventQueue', () => {
  it('enqueues, peeks, drains in FIFO order, and clears cleanly', () => {
    const q = createEventQueue<{ id: number }>();
    q.push({ id: 1 });
    q.pushAll([{ id: 2 }, { id: 3 }]);
    expect(q.size()).toBe(3);
    expect(q.peek().map((e) => e.id)).toEqual([1, 2, 3]);

    const drained = q.drain();
    expect(drained.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(q.size()).toBe(0);
    expect(q.drain()).toEqual([]);

    q.push({ id: 9 });
    q.clear();
    expect(q.size()).toBe(0);
  });

  it('returns an immutable snapshot from peek() and keeps push/pushAll consistent on undefined', () => {
    const q = createEventQueue<number | undefined>();
    q.push(1);
    q.pushAll([2, undefined, 3]);
    q.push(undefined);

    const view = q.peek() as Array<number | undefined>;
    view.push(999);
    expect(q.size()).toBe(5);
    expect(q.drain()).toEqual([1, 2, undefined, 3, undefined]);
  });
});

describe('Core — Phase FSM', () => {
  it('allows valid combat transitions and blocks illegal ones', () => {
    const fsm = createPhaseMachine('TITLE');
    expect(fsm.getPhase()).toBe('TITLE');
    expect(canTransitionPhase('TITLE', 'KO')).toBe(false);
    expect(() => fsm.transition('KO')).toThrow(/Illegal phase transition/);

    expect(() => fsm.pause()).toThrow(/Cannot pause/);
    fsm.transition('SELECT');
    expect(() => fsm.pause()).toThrow(/Cannot pause/);
    fsm.transition('INTRO');
    fsm.transition('FIGHTING');
    expect(fsm.getPreviousPhase()).toBe('INTRO');

    fsm.pause();
    expect(fsm.getPhase()).toBe('PAUSED');
    expect(fsm.resume()).toBe('FIGHTING');

    fsm.transition('KO');
    fsm.transition('ROUND_END');
    fsm.transition('MATCH_END');
    expect(() => fsm.pause()).toThrow(/Cannot pause/);
    expect(canTransitionPhase('MATCH_END', 'KO')).toBe(false);
    expect(() => fsm.transition('FIGHTING')).toThrow(/Illegal phase transition/);
    expect(assertTransitionPhase('MATCH_END', 'SELECT')).toBe('SELECT');
    expect(() => assertTransitionPhase('MATCH_END', 'KO')).toThrow(/Illegal phase transition/);
    fsm.transition('SELECT');
    expect(fsm.getPhase()).toBe('SELECT');

    fsm.reset('TITLE');
    expect(fsm.getPhase()).toBe('TITLE');
    expect(fsm.getPreviousPhase()).toBeNull();
  });

  it('deep-freezes PHASE_TRANSITIONS and safely rejects prototype/unknown keys', () => {
    const phases: GamePhase[] = [
      'TITLE',
      'SELECT',
      'INTRO',
      'FIGHTING',
      'KO',
      'ROUND_END',
      'MATCH_END',
      'PAUSED',
    ];
    expect(Object.isFrozen(PHASE_TRANSITIONS)).toBe(true);
    for (const p of phases) {
      expect(Object.isFrozen(PHASE_TRANSITIONS[p])).toBe(true);
      expect(PHASE_TRANSITIONS[p].length).toBeGreaterThan(0);
    }

    const badKeys = ['toString', 'constructor', '__proto__', 'BOGUS'];
    for (const bad of badKeys) {
      expect(canTransitionPhase(bad as GamePhase, 'TITLE')).toBe(false);
      expect(canTransitionPhase('TITLE', bad as GamePhase)).toBe(false);
      expect(canTransitionPhase(bad as GamePhase, bad as GamePhase)).toBe(false);
    }
  });
});

describe('Core — InputBuffer', () => {
  it('buffers actions within 8 frames and expires them after 8 frames', () => {
    const buf = new InputBuffer(8);
    expect(hasFlag(EMPTY_INPUT.actions, ActionFlag.Primary)).toBe(false);

    buf.record(ActionFlag.Primary | ActionFlag.Dash, 100);
    expect(buf.has(ActionFlag.Primary, 105)).toBe(true);
    expect(buf.has(ActionFlag.Dash, 108)).toBe(true);
    expect(buf.consume(ActionFlag.Primary, 108)).toBe(true);
    expect(buf.has(ActionFlag.Primary, 108)).toBe(false);

    // At tick 109 (age 9 > 8), remaining buffered Dash expires
    expect(buf.has(ActionFlag.Dash, 109)).toBe(false);
    expect(buf.getSize()).toBe(0);
  });

  it('deduplicates repeated presses, removes ghost duplicates on consume, and enforces max cap', () => {
    const buf = new InputBuffer(8);
    buf.record(ActionFlag.Primary, 100);
    buf.record(ActionFlag.Primary, 104);
    expect(buf.getSize()).toBe(1);
    // Refreshed timestamp keeps tick-104 entry alive past tick 108 (up to tick 112)
    expect(buf.has(ActionFlag.Primary, 110)).toBe(true);
    expect(buf.consume(ActionFlag.Primary, 110)).toBe(true);
    expect(buf.has(ActionFlag.Primary, 110)).toBe(false);
    expect(buf.getSize()).toBe(0);

    // Spamming same flag on same tick stays deduplicated at size 1
    for (let i = 0; i < 100; i += 1) {
      buf.record(ActionFlag.Dash, 200);
    }
    expect(buf.getSize()).toBe(1);
    expect(buf.consume(ActionFlag.Dash, 200)).toBe(true);
    expect(buf.has(ActionFlag.Dash, 200)).toBe(false);

    // Explicit small cap drops oldest entries while preserving newest flags
    expect(DEFAULT_MAX_BUFFER_ENTRIES).toBe(16);
    const capped = new InputBuffer(8, 3);
    capped.record(
      ActionFlag.Primary | ActionFlag.Heavy | ActionFlag.Special | ActionFlag.Ultimate,
      10,
    );
    expect(capped.getSize()).toBe(3);
    expect(capped.has(ActionFlag.Primary, 10)).toBe(false);
    expect(capped.has(ActionFlag.Ultimate, 10)).toBe(true);
  });

  it('guards against negative/NaN maxAgeFrames and non-finite ticks', () => {
    const negBuf = new InputBuffer(-5);
    negBuf.record(ActionFlag.Primary, 10);
    expect(negBuf.has(ActionFlag.Primary, 18)).toBe(true);
    expect(negBuf.has(ActionFlag.Primary, 19)).toBe(false);

    const nanBuf = new InputBuffer(Number.NaN);
    nanBuf.record(ActionFlag.Heavy, 10);
    expect(nanBuf.has(ActionFlag.Heavy, 18)).toBe(true);
    expect(nanBuf.has(ActionFlag.Heavy, 19)).toBe(false);

    nanBuf.record(ActionFlag.Special, Number.NaN);
    nanBuf.record(ActionFlag.Dash, Number.POSITIVE_INFINITY);
    expect(nanBuf.getSize()).toBe(0);

    nanBuf.record(ActionFlag.Primary, 50);
    expect(nanBuf.has(ActionFlag.Primary, Number.NaN)).toBe(false);
    expect(nanBuf.consume(ActionFlag.Primary, Number.POSITIVE_INFINITY)).toBe(false);
    expect(nanBuf.getSize()).toBe(1);
  });

  it('prunes entries if tick moves backward on reset', () => {
    const buf = new InputBuffer(8);
    buf.record(ActionFlag.Heavy, 50);
    expect(buf.has(ActionFlag.Heavy, 10)).toBe(false);
  });
});

describe('Core — FixedLoop', () => {
  it('clamps a 2.0s frame hitch to MAX_DT_SEC (0.05s) = 3 fixed 60 Hz ticks', () => {
    const loop = createFixedLoop(FIXED_DT_SEC, MAX_DT_SEC);
    let ticks = 0;
    const result = loop.advance(2.0, false, () => {
      ticks += 1;
    });
    expect(result.clampedDt).toBeCloseTo(0.05, 8);
    expect(result.ticksRun).toBe(3);
    expect(ticks).toBe(3);
    expect(result.accumulator).toBeLessThan(FIXED_DT_SEC);
  });

  it('never exceeds 3 ticks per advance across consecutive hitches with near-threshold remainder', () => {
    const loop = createFixedLoop(FIXED_DT_SEC, MAX_DT_SEC);
    loop.advance(FIXED_DT_SEC - 1.00000001e-9, false, () => {});
    for (let i = 0; i < 10; i += 1) {
      let ran = 0;
      const res = loop.advance(10.0, false, () => {
        ran += 1;
      });
      expect(res.ticksRun).toBeLessThanOrEqual(3);
      expect(ran).toBeLessThanOrEqual(3);
      expect(res.alpha).toBeGreaterThanOrEqual(0);
      expect(res.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('rejects invalid fixedDtSec and maxDtSec constructor arguments', () => {
    expect(() => createFixedLoop(0, 0.05)).toThrow(RangeError);
    expect(() => createFixedLoop(-1 / 60, 0.05)).toThrow(RangeError);
    expect(() => createFixedLoop(Number.NaN, 0.05)).toThrow(RangeError);
    expect(() => createFixedLoop(Number.POSITIVE_INFINITY, 0.05)).toThrow(RangeError);
    expect(() => createFixedLoop(FIXED_DT_SEC, 0)).toThrow(RangeError);
    expect(() => createFixedLoop(FIXED_DT_SEC, -0.05)).toThrow(RangeError);
    expect(() => createFixedLoop(FIXED_DT_SEC, Number.NaN)).toThrow(RangeError);
    expect(() => createFixedLoop(FIXED_DT_SEC, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('accumulates small sub-frame deltas accurately and freezes while paused', () => {
    const loop = createFixedLoop();
    let ticks = 0;
    const r1 = loop.advance(0.01, false, () => {
      ticks += 1;
    });
    expect(r1.ticksRun).toBe(0);

    const paused = loop.advance(0.5, true, () => {
      ticks += 1;
    });
    expect(paused.ticksRun).toBe(0);
    expect(paused.clampedDt).toBe(0);
    expect(ticks).toBe(0);

    const r2 = loop.advance(0.01, false, () => {
      ticks += 1;
    });
    expect(r2.ticksRun).toBe(1);
    expect(ticks).toBe(1);

    // Negative / NaN / ±Infinity dt safely treated as 0
    for (const badDt of [-1, Number.NEGATIVE_INFINITY, Number.NaN, Number.POSITIVE_INFINITY]) {
      const res = loop.advance(badDt, false, () => {
        ticks += 1;
      });
      expect(res.ticksRun).toBe(0);
      expect(res.clampedDt).toBe(0);
    }
    expect(ticks).toBe(1);
  });
});

describe('Data — Roster, Spells, Arenas, AI & Contracts', () => {
  it('defines all 5 fighters with valid finite stats and lore palettes', () => {
    expect(FIGHTER_IDS).toEqual(['frieren', 'fern', 'aura', 'ubel', 'serie']);
    expect(ROSTER.frieren.effectiveManaOutput).toBe(1000);
    expect(ROSTER.aura.effectiveManaOutput).toBe(820);
    expect(ROSTER.serie.effectiveManaOutput).toBe(1400);

    for (const id of FIGHTER_IDS) {
      const f = ROSTER[id];
      expect(f.id).toBe(id);
      expect(f.maxHp).toBeGreaterThan(0);
      expect(f.maxMana).toBeGreaterThan(0);
      expect(f.effectiveManaOutput).toBeGreaterThan(0);
      expect(f.suppressedDisplayFactor).toBeCloseTo(0.2, 5);
      expect(f.walkSpeed).toBeGreaterThan(0);
      expect(f.flightSpeed).toBeGreaterThanOrEqual(f.walkSpeed);
      expect(f.dashDistance).toBeGreaterThan(0);
      expect(f.dashCooldownFrames).toBeGreaterThan(0);
      expect(f.barrierIntegrity).toBeGreaterThan(0);
      expect(f.barrierDrainMult).toBeGreaterThan(0);
      expect(f.hurtboxRadius).toBeGreaterThan(0);
      expect(f.palette.vfxPrimary).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(Number.isFinite(f.maxHp)).toBe(true);
    }

    expect(MANA_RULES.maxAltitude).toBe(7.5);
    expect(MANA_RULES.dashIFrames).toBe(10);
    expect(MANA_RULES.parryWindowFrames).toBe(8);
    expect(MANA_RULES.shatterStunFrames).toBe(70);
  });

  it('defines all 25 spells (5 fighters × 5 slots) with no NaN or negative values', () => {
    const slots: SpellSlot[] = [
      'primary',
      'primaryCharged',
      'heavy',
      'special',
      'ultimate',
    ];
    const all = getAllSpells();
    expect(all).toHaveLength(25);

    const seenIds = new Set<string>();
    for (const id of FIGHTER_IDS) {
      for (const slot of slots) {
        const s = SPELL_KITS[id][slot];
        expect(s.fighterId).toBe(id);
        expect(s.slot).toBe(slot);
        expect(seenIds.has(s.id)).toBe(false);
        seenIds.add(s.id);

        const nums = [
          s.startupFrames,
          s.activeFrames,
          s.recoveryFrames,
          s.damage,
          s.chipDamage,
          s.guardDamage,
          s.manaCost,
          s.cooldownFrames,
          s.speed,
          s.range,
          s.radius,
          s.width,
          s.knockback,
          s.hitstopFrames,
          s.hitstunFrames,
        ];
        for (const v of nums) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
        }
        expect(s.startupFrames + s.activeFrames + s.recoveryFrames).toBeGreaterThan(0);
        expect(s.colorHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      }
    }

    // Spot-check key spec invariants
    expect(SPELL_KITS.frieren.primary.guardDamage).toBe(18);
    expect(SPELL_KITS.frieren.heavy.guardDamage).toBe(72);
    expect(SPELL_KITS.frieren.ultimate.unblockable).toBe(true);
    expect(SPELL_KITS.aura.special.bypassBarrier).toBe(true);
    expect(SPELL_KITS.ubel.special.kind).toBe('bind_ray');
    expect(SPELL_KITS.serie.special.reflectMult).toBeCloseTo(1.25, 5);
  });

  it('defines all 3 arenas with valid pillar bounds and unobstructed (±10, 0, 0) spawns', () => {
    expect(ARENA_IDS).toEqual(['sanctuary', 'dungeon', 'citadel']);

    for (const id of ARENA_IDS) {
      const arena = ARENAS[id];
      expect(arena.radius).toBeGreaterThanOrEqual(26);
      expect(arena.ceilingHeight).toBeGreaterThanOrEqual(MANA_RULES.maxAltitude);
      expect(arena.pillars.length).toBeGreaterThanOrEqual(4);

      for (const pillar of arena.pillars) {
        expect(Number.isFinite(pillar.x)).toBe(true);
        expect(Number.isFinite(pillar.z)).toBe(true);
        expect(pillar.radius).toBeGreaterThan(0);
        expect(pillar.height).toBeGreaterThan(0);

        const distFromCenter = Math.hypot(pillar.x, pillar.z);
        expect(distFromCenter + pillar.radius).toBeLessThan(arena.radius - 1);

        // Ensure both spawn points (±10, 0, 0) have generous clearance (> 4m)
        for (const sp of arena.spawnPoints) {
          const distToSpawn = Math.hypot(pillar.x - sp.x, pillar.z - sp.z);
          expect(distToSpawn - pillar.radius).toBeGreaterThan(4.0);
        }

        // Ensure direct z=0 round-start line-of-sight is unobstructed
        expect(Math.abs(pillar.z) - pillar.radius).toBeGreaterThan(2.5);
      }
    }
  });

  it('defines 4 AI difficulties and 4-stage Arcade ladder', () => {
    expect(AI_DIFFICULTY_IDS).toEqual(['easy', 'normal', 'hard', 'archmage']);
    expect(AI_PROFILES.easy.clashMashPerSec).toBeLessThan(
      AI_PROFILES.archmage.clashMashPerSec,
    );
    expect(ARCADE_LADDER.map((s) => s.opponent)).toEqual([
      'fern',
      'ubel',
      'aura',
      'serie',
    ]);
    expect(ARCADE_LADDER.map((s) => s.arenaId)).toEqual([
      'sanctuary',
      'dungeon',
      'citadel',
      'dungeon',
    ]);
  });

  it('deep-freezes static data tables and protects nested objects/pillars from mutation', () => {
    expect(Object.isFrozen(FIGHTER_IDS)).toBe(true);
    expect(Object.isFrozen(ROSTER)).toBe(true);
    expect(Object.isFrozen(ROSTER.frieren)).toBe(true);
    expect(Object.isFrozen(ROSTER.frieren.palette)).toBe(true);
    expect(Object.isFrozen(ROSTER.frieren.rig)).toBe(true);
    expect(Object.isFrozen(MANA_RULES)).toBe(true);

    expect(Object.isFrozen(SPELL_KITS)).toBe(true);
    expect(Object.isFrozen(SPELL_KITS.frieren)).toBe(true);
    expect(Object.isFrozen(SPELL_KITS.frieren.primary)).toBe(true);

    expect(Object.isFrozen(ARENA_IDS)).toBe(true);
    expect(Object.isFrozen(ARENAS)).toBe(true);
    expect(Object.isFrozen(ARENAS.sanctuary)).toBe(true);
    expect(Object.isFrozen(ARENAS.sanctuary.spawnPoints)).toBe(true);
    expect(Object.isFrozen(ARENAS.sanctuary.spawnPoints[0])).toBe(true);
    expect(Object.isFrozen(ARENAS.sanctuary.pillars)).toBe(true);
    expect(Object.isFrozen(ARENAS.sanctuary.pillars[0])).toBe(true);
    expect(Object.isFrozen(ARENAS.sanctuary.palette)).toBe(true);

    expect(Object.isFrozen(AI_DIFFICULTY_IDS)).toBe(true);
    expect(Object.isFrozen(AI_PROFILES)).toBe(true);
    expect(Object.isFrozen(AI_PROFILES.easy)).toBe(true);
    expect(Object.isFrozen(ARCADE_LADDER)).toBe(true);
    expect(Object.isFrozen(ARCADE_LADDER[0])).toBe(true);
    expect(SPELL_KITS.aura.special.reversalStunFrames).toBe(55);
  });

  it('guards all data getters with Object.hasOwn and safe fallbacks', () => {
    const protoAndBad = ['invalid', '', 'toString', 'constructor', '__proto__'];
    for (const bad of protoAndBad) {
      expect(getFighterConfig(bad as FighterId)).toBe(ROSTER.frieren);
      expect(getArenaConfig(bad as ArenaId)).toBe(ARENAS.sanctuary);
      expect(getAIProfile(bad as AIDifficulty)).toBe(AI_PROFILES.normal);
      expect(getSpellConfig(bad as FighterId, 'primary')).toBe(SPELL_KITS.frieren.primary);
      expect(getSpellConfig('frieren', bad as SpellSlot)).toBe(SPELL_KITS.frieren.primary);
      expect(getSpellConfig(bad as FighterId, bad as SpellSlot)).toBe(SPELL_KITS.frieren.primary);
    }

    expect(getSpellConfig('aura', 'special')).toBe(SPELL_KITS.aura.special);
    expect(getArcadeStage(0)).toBe(ARCADE_LADDER[0]);
    expect(getArcadeStage(-5)).toBe(ARCADE_LADDER[0]);
    expect(getArcadeStage(99)).toBe(ARCADE_LADDER[3]);
    expect(getArcadeStage(Number.NaN)).toBe(ARCADE_LADDER[0]);
    expect(getArcadeStage(Number.POSITIVE_INFINITY)).toBe(ARCADE_LADDER[0]);
    expect(getArcadeStage(2.7)).toBe(ARCADE_LADDER[1]);
  });

  it('exposes valid defaults, canonical control bindings, and read-only handle shape', () => {
    expect(DEFAULT_SETTINGS.masterVolume).toBeGreaterThanOrEqual(0);
    expect(DEFAULT_SETTINGS.masterVolume).toBeLessThanOrEqual(1);
    expect(DEFAULT_SETTINGS.quality).toBe('auto');
    expect(CONTROL_BINDINGS.length).toBeGreaterThanOrEqual(12);

    // Exhaustive compile-time check for strictly read-only handle contract
    type ExtraDebugKeys = Exclude<keyof ReadOnlyDebugHandle, 'version' | 'getSnapshot'>;
    const onlyReadOnlyKeys: ExtraDebugKeys extends never ? true : false = true;
    expect(onlyReadOnlyKeys).toBe(true);
  });
});

function stripCommentsPreservingStrings(code: string): string {
  return code.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, strLiteral: string | undefined) => (strLiteral !== undefined ? match : ''),
  );
}

describe('Architecture — Pure Layer Import Hygiene', () => {
  it('preserves URL string literals when stripping comments for hygiene checks', () => {
    const sample = "const url = 'http://example.com'; // comment\n/* block */ const ok = 1;";
    const stripped = stripCommentsPreservingStrings(sample);
    expect(stripped).toContain('http://example.com');
    expect(stripped).not.toContain('comment');
    expect(stripped).not.toContain('block');
  });

  it('has ZERO imports from three, window, globalThis.window, self, document, fetch, localStorage, or AudioContext in pure layers', () => {
    const pureFiles = [
      join(PROJECT_ROOT, 'src/contracts.ts'),
      join(PROJECT_ROOT, 'src/sim/types.ts'),
      ...collectTsFiles(join(PROJECT_ROOT, 'src/core')),
      ...collectTsFiles(join(PROJECT_ROOT, 'src/data')),
    ];

    const forbiddenPatterns = [
      /from\s+['"]three/,
      /\bimport\s*\(\s*['"]three/,
      /\bwindow\./,
      /\bglobalThis\.window\b/,
      /\bself\./,
      /\bfetch\s*\(/,
      /\bdocument\./,
      /\blocalStorage\b/,
      /\bAudioContext\b/,
      /https?:\/\//,
    ];

    for (const file of pureFiles) {
      const source = stripCommentsPreservingStrings(readFileSync(file, 'utf8'));
      for (const pattern of forbiddenPatterns) {
        expect(source, `Forbidden pattern ${pattern} in ${file}`).not.toMatch(
          pattern,
        );
      }
    }
  });
});
