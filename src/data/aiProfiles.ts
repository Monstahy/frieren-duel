import type { AIDifficulty } from '../sim/types';
import { deepFreeze } from './freeze';
import type { AIProfile, ArcadeStage } from './types';

export const AI_DIFFICULTY_IDS: readonly AIDifficulty[] = deepFreeze([
  'easy',
  'normal',
  'hard',
  'archmage',
]);

export const AI_PROFILES: Readonly<Record<AIDifficulty, AIProfile>> = deepFreeze({
  easy: {
    id: 'easy',
    name: 'Easy',
    // 380–550ms @ 60 Hz ≈ 23–33 frames
    reactionDelayMinFrames: 23,
    reactionDelayMaxFrames: 33,
    parryChance: 0.05,
    evadeChance: 0.15,
    suppressionUsage: 0.0,
    unleashCounterChance: 0.05,
    clashMashPerSec: 2.5,
    aggression: 0.35,
    heavyVsGuardChance: 0.2,
  },
  normal: {
    id: 'normal',
    name: 'Normal',
    // 240–360ms @ 60 Hz ≈ 14–22 frames
    reactionDelayMinFrames: 14,
    reactionDelayMaxFrames: 22,
    parryChance: 0.18,
    evadeChance: 0.35,
    suppressionUsage: 0.25,
    unleashCounterChance: 0.3,
    clashMashPerSec: 4.5,
    aggression: 0.55,
    heavyVsGuardChance: 0.45,
  },
  hard: {
    id: 'hard',
    name: 'Hard',
    // 130–220ms @ 60 Hz ≈ 8–13 frames
    reactionDelayMinFrames: 8,
    reactionDelayMaxFrames: 13,
    parryChance: 0.38,
    evadeChance: 0.6,
    suppressionUsage: 0.55,
    unleashCounterChance: 0.65,
    clashMashPerSec: 6.5,
    aggression: 0.72,
    heavyVsGuardChance: 0.7,
  },
  archmage: {
    id: 'archmage',
    name: 'Archmage',
    // 70–130ms @ 60 Hz ≈ 4–8 frames
    reactionDelayMinFrames: 4,
    reactionDelayMaxFrames: 8,
    parryChance: 0.55,
    evadeChance: 0.75,
    suppressionUsage: 0.8,
    unleashCounterChance: 0.9,
    clashMashPerSec: 8.5,
    aggression: 0.86,
    heavyVsGuardChance: 0.88,
  },
});

export const ARCADE_LADDER: readonly ArcadeStage[] = deepFreeze([
  {
    stage: 1,
    opponent: 'fern',
    arenaId: 'sanctuary',
    difficulty: 'easy',
    title: 'Apprentice Spar — Sanctuary Ruins',
  },
  {
    stage: 2,
    opponent: 'ubel',
    arenaId: 'dungeon',
    difficulty: 'normal',
    title: 'Exam Labyrinth — First-Class Trial',
  },
  {
    stage: 3,
    opponent: 'aura',
    arenaId: 'citadel',
    difficulty: 'hard',
    title: 'Seven Sages — Scales of Obedience',
  },
  {
    stage: 4,
    opponent: 'serie',
    arenaId: 'dungeon',
    difficulty: 'archmage',
    title: 'Living Grimoire — Final Judgment',
  },
]);

export function getAIProfile(difficulty: AIDifficulty): AIProfile {
  return Object.hasOwn(AI_PROFILES, difficulty) ? AI_PROFILES[difficulty] : AI_PROFILES.normal;
}

export function getArcadeStage(stageNumber: number): ArcadeStage {
  if (!Number.isFinite(stageNumber)) {
    return ARCADE_LADDER[0]!;
  }
  const normalized = Number.isInteger(stageNumber) ? stageNumber : Math.floor(stageNumber);
  const index = Math.max(0, Math.min(ARCADE_LADDER.length - 1, normalized - 1));
  return ARCADE_LADDER[index] ?? ARCADE_LADDER[0]!;
}
