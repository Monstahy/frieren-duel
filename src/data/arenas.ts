import type { ArenaId } from '../sim/types';
import { deepFreeze } from './freeze';
import type { ArenaConfig } from './types';

export const ARENA_IDS: readonly ArenaId[] = deepFreeze([
  'sanctuary',
  'dungeon',
  'citadel',
]);

function ringPillar(
  distance: number,
  angleDeg: number,
  radius: number,
  height: number,
): { x: number; z: number; radius: number; height: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: Number((Math.cos(rad) * distance).toFixed(3)),
    z: Number((Math.sin(rad) * distance).toFixed(3)),
    radius,
    height,
  };
}

export const ARENAS: Readonly<Record<ArenaId, ArenaConfig>> = deepFreeze({
  sanctuary: {
    id: 'sanctuary',
    name: 'Shattered Sanctuary Ruins',
    subtitle: 'Golden-Hour Meadow & Blue-Moon Weeds',
    radius: 28,
    ceilingHeight: 12,
    spawnPoints: [
      { x: -10, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
    ],
    // 6 pillars on a 15m ring rotated to 30/90/150/210/270/330 deg -> spawns (±10,0,0) and z=0 LoS are completely clear.
    pillars: Object.freeze([
      ringPillar(15, 30, 1.1, 7.2),
      ringPillar(15, 90, 1.1, 8.0),
      ringPillar(15, 150, 1.1, 6.8),
      ringPillar(15, 210, 1.1, 7.6),
      ringPillar(15, 270, 1.1, 6.5),
      ringPillar(15, 330, 1.1, 7.8),
    ]),
    palette: {
      skyTop: '#6C9BD2',
      skyHorizon: '#F6D8AE',
      ground: '#4C7549',
      groundAccent: '#6EC6FF',
      stone: '#CEC7B8',
      stoneDark: '#8F8778',
      fog: '#E5D2B5',
      fogNear: 26,
      fogFar: 92,
      accent: '#6EC6FF',
      secondaryAccent: '#F4F7FC',
      ambientLight: '#DCE6F2',
      sunLight: '#FFE6B8',
      sunIntensity: 1.65,
      ambientIntensity: 0.9,
    },
    vfxPreset: 'blue_moon_petals',
  },
  dungeon: {
    id: 'dungeon',
    name: 'First-Class Exam Dungeon',
    subtitle: "Ruins of the King's Tomb",
    radius: 26,
    ceilingHeight: 12,
    spawnPoints: [
      { x: -10, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
    ],
    // 4 rune-etched obelisks on 13m corners (45/135/225/315 deg).
    pillars: Object.freeze([
      ringPillar(13, 45, 1.2, 9.0),
      ringPillar(13, 135, 1.2, 9.0),
      ringPillar(13, 225, 1.2, 9.0),
      ringPillar(13, 315, 1.2, 9.0),
    ]),
    palette: {
      skyTop: '#0B0F1A',
      skyHorizon: '#1D2842',
      ground: '#1F2430',
      groundAccent: '#66E0FF',
      stone: '#D4D8DF',
      stoneDark: '#3A4254',
      fog: '#141B2D',
      fogNear: 22,
      fogFar: 78,
      accent: '#66E0FF',
      secondaryAccent: '#FFAB40',
      ambientLight: '#6F86B8',
      sunLight: '#CBE6FF',
      sunIntensity: 1.2,
      ambientIntensity: 0.85,
    },
    vfxPreset: 'dungeon_runes',
  },
  citadel: {
    id: 'citadel',
    name: "Aura's Battlefield",
    subtitle: 'Demon Citadel Plaza — Graf Granat Front',
    radius: 30,
    ceilingHeight: 12,
    spawnPoints: [
      { x: -10, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
    ],
    // 5 jagged gothic ruin pillars symmetrically rotated away from 0/180 deg.
    pillars: Object.freeze([
      ringPillar(16, 18, 1.3, 6.4),
      ringPillar(16, 90, 1.3, 7.5),
      ringPillar(16, 162, 1.3, 6.6),
      ringPillar(16, 234, 1.3, 7.1),
      ringPillar(16, 306, 1.3, 5.8),
    ]),
    palette: {
      skyTop: '#1E1535',
      skyHorizon: '#5D376E',
      ground: '#2A2533',
      groundAccent: '#D968A3',
      stone: '#51495E',
      stoneDark: '#2E2838',
      fog: '#3E2A54',
      fogNear: 24,
      fogFar: 88,
      accent: '#D968A3',
      secondaryAccent: '#FFC107',
      ambientLight: '#967BB6',
      sunLight: '#E8B8D8',
      sunIntensity: 1.15,
      ambientIntensity: 0.8,
    },
    vfxPreset: 'citadel_mist',
  },
});

export function getArenaConfig(id: ArenaId): ArenaConfig {
  return Object.hasOwn(ARENAS, id) ? ARENAS[id] : ARENAS.sanctuary;
}
