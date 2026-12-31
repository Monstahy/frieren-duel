import type { SimEvent } from '../contracts';
import { MANA_RULES } from '../data/roster';
import { normalizeXZ, segmentIntersectsCylinder } from './math';
import type { ArenaPillar, FighterState, SimState, Vec3 } from './types';

export const FIGHTER_HEIGHT = 1.65;
export const FIGHTER_CHEST_OFFSET_Y = 1.05;

export interface PillarRaycastResult {
  hit: true;
  t: number;
  point: Vec3;
  normal: Vec3;
  pillarIndex: number;
}

/**
 * Finds the closest solid pillar intersection along segment `from -> to`.
 */
export function raycastPillars(
  from: Vec3,
  to: Vec3,
  pillars: readonly ArenaPillar[],
): PillarRaycastResult | null {
  let closest: PillarRaycastResult | null = null;
  for (let i = 0; i < pillars.length; i += 1) {
    const p = pillars[i]!;
    const hit = segmentIntersectsCylinder(from, to, p.x, p.z, p.radius, p.height);
    if (hit && (!closest || hit.t < closest.t)) {
      closest = {
        hit: true,
        t: hit.t,
        point: hit.point,
        normal: hit.normal,
        pillarIndex: i,
      };
    }
  }
  return closest;
}

/**
 * Returns true if no arena pillar blocks the line segment between `from` and `to`.
 */
export function hasLineOfSight(
  from: Vec3,
  to: Vec3,
  pillars: readonly ArenaPillar[],
): boolean {
  return raycastPillars(from, to, pillars) === null;
}

/**
 * Pushes a fighter cleanly out of all arena pillars in XZ (sliding collision).
 */
export function resolvePillarCollisions(
  fighter: FighterState,
  radius: number,
  pillars: readonly ArenaPillar[],
): void {
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < pillars.length; i += 1) {
      const p = pillars[i]!;
      // Fighters hovering fully above a pillar clear its top cleanly.
      if (fighter.pos.y >= p.height) continue;

      const dx = fighter.pos.x - p.x;
      const dz = fighter.pos.z - p.z;
      const distSq = dx * dx + dz * dz;
      const minDist = p.radius + radius;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const normal =
          dist > 1e-5
            ? { x: dx / dist, z: dz / dist }
            : normalizeXZ(fighter.lastForwardXZ.x, fighter.lastForwardXZ.z, { x: 1, z: 0 });
        fighter.pos.x = p.x + normal.x * minDist;
        fighter.pos.z = p.z + normal.z * minDist;

        // Cancel inward velocity component so fighter slides smoothly along pillar wall.
        const vDotN = fighter.vel.x * normal.x + fighter.vel.z * normal.z;
        if (vDotN < 0) {
          fighter.vel.x -= normal.x * vDotN;
          fighter.vel.z -= normal.z * vDotN;
        }
      }
    }
  }
}

/**
 * Keeps fighter inside floor, ceiling, and outer rune boundary dome.
 * Emits `wallBounce` when knocked into the outer boundary above wallBounceMinSpeed.
 */
export function resolveArenaBounds(
  fighter: FighterState,
  radius: number,
  state: SimState,
  events: SimEvent[],
): void {
  // Floor clamp
  if (fighter.pos.y <= 0) {
    fighter.pos.y = 0;
    if (fighter.vel.y < 0) fighter.vel.y = 0;
    fighter.grounded = true;
  } else {
    fighter.grounded = fighter.pos.y <= 0.01;
  }

  // Ceiling / flight altitude clamp
  const maxY = Math.min(MANA_RULES.maxAltitude, state.ceilingHeight);
  if (fighter.pos.y > maxY) {
    fighter.pos.y = maxY;
    if (fighter.vel.y > 0) fighter.vel.y = 0;
  }

  // Outer circular rune boundary clamp + wall-bounce
  const maxR = Math.max(1, state.arenaRadius - radius);
  const rSq = fighter.pos.x * fighter.pos.x + fighter.pos.z * fighter.pos.z;
  if (rSq > maxR * maxR) {
    const r = Math.sqrt(rSq);
    const outX = fighter.pos.x / r;
    const outZ = fighter.pos.z / r;
    const inwardNormal: Vec3 = { x: -outX, y: 0, z: -outZ };

    fighter.pos.x = outX * maxR;
    fighter.pos.z = outZ * maxR;

    const outwardSpeed = fighter.vel.x * outX + fighter.vel.z * outZ;
    if (
      outwardSpeed > MANA_RULES.wallBounceMinSpeed &&
      !fighter.wallBouncedThisStun &&
      (fighter.action === 'hitstun' || fighter.action === 'knockdown' || fighter.hitstunFrames > 0)
    ) {
      fighter.vel.x -= outX * outwardSpeed * (1 + MANA_RULES.wallBounceRestitution);
      fighter.vel.z -= outZ * outwardSpeed * (1 + MANA_RULES.wallBounceRestitution);
      fighter.wallBouncedThisStun = true;
      events.push({
        type: 'wallBounce',
        slot: fighter.slot,
        pos: { x: fighter.pos.x, y: fighter.pos.y + FIGHTER_CHEST_OFFSET_Y, z: fighter.pos.z },
        normal: inwardNormal,
      });
    } else if (outwardSpeed > 0) {
      fighter.vel.x -= outX * outwardSpeed;
      fighter.vel.z -= outZ * outwardSpeed;
    }
  }
}

/**
 * Separates fighters gently in XZ if they overlap vertically and horizontally.
 */
export function separateFighters(
  f0: FighterState,
  f1: FighterState,
  r0: number,
  r1: number,
): void {
  if (Math.abs(f0.pos.y - f1.pos.y) > FIGHTER_HEIGHT) return;
  const dx = f1.pos.x - f0.pos.x;
  const dz = f1.pos.z - f0.pos.z;
  const minDist = r0 + r1;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) return;

  const dist = Math.sqrt(distSq);
  const nx = dist > 1e-4 ? dx / dist : 1;
  const nz = dist > 1e-4 ? dz / dist : 0;
  const overlap = (minDist - dist) * 0.5;
  f0.pos.x -= nx * overlap;
  f0.pos.z -= nz * overlap;
  f1.pos.x += nx * overlap;
  f1.pos.z += nz * overlap;
}
