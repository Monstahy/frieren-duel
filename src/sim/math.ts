import type { Vec3 } from './types';

export const EPSILON = 1e-6;
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function cloneVec3(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

export function addVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function subVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scaleVec3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function dotVec3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function lenSqVec3(v: Vec3): number {
  return v.x * v.x + v.y * v.y + v.z * v.z;
}

export function lenVec3(v: Vec3): number {
  return Math.sqrt(lenSqVec3(v));
}

export function distVec3(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function distXZ(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

export function normalizeVec3(v: Vec3, fallback: Vec3 = { x: 1, y: 0, z: 0 }): Vec3 {
  const l = lenVec3(v);
  if (l <= EPSILON || !Number.isFinite(l)) {
    return cloneVec3(fallback);
  }
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function normalizeXZ(
  x: number,
  z: number,
  fallback: { x: number; z: number } = { x: 1, z: 0 },
): { x: number; z: number } {
  const l = Math.sqrt(x * x + z * z);
  if (l <= EPSILON || !Number.isFinite(l)) {
    return { x: fallback.x, z: fallback.z };
  }
  return { x: x / l, z: z / l };
}

export function clamp(val: number, min: number, max: number): number {
  if (val < min) return min;
  if (val > max) return max;
  return val;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Yaw where 0 faces +Z and +PI/2 faces +X (Three.js convention). */
export function yawFromDirXZ(dx: number, dz: number, fallbackYaw = 0): number {
  if (dx * dx + dz * dz <= EPSILON * EPSILON) return fallbackYaw;
  return Math.atan2(dx, dz);
}

export function rotateDirToward(current: Vec3, target: Vec3, maxRad: number): Vec3 {
  const cur = normalizeVec3(current);
  const tgt = normalizeVec3(target, cur);
  const d = clamp(dotVec3(cur, tgt), -1, 1);
  const angle = Math.acos(d);
  if (angle <= EPSILON || angle <= maxRad) {
    return tgt;
  }
  const t = maxRad / angle;
  return normalizeVec3({
    x: lerp(cur.x, tgt.x, t),
    y: lerp(cur.y, tgt.y, t),
    z: lerp(cur.z, tgt.z, t),
  }, cur);
}

export function rotateVecXZ(v: Vec3, angleRad: number): Vec3 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return {
    x: v.x * c + v.z * s,
    y: v.y,
    z: -v.x * s + v.z * c,
  };
}

export function closestPointOnSegment(p: Vec3, a: Vec3, b: Vec3): { point: Vec3; t: number } {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  if (abLenSq <= EPSILON) {
    return { point: cloneVec3(a), t: 0 };
  }
  const t = clamp(
    ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / abLenSq,
    0,
    1,
  );
  return {
    point: { x: a.x + abx * t, y: a.y + aby * t, z: a.z + abz * t },
    t,
  };
}

export function pointToSegmentDistSq(p: Vec3, a: Vec3, b: Vec3): number {
  const cp = closestPointOnSegment(p, a, b).point;
  const dx = p.x - cp.x;
  const dy = p.y - cp.y;
  const dz = p.z - cp.z;
  return dx * dx + dy * dy + dz * dz;
}

export interface SegmentHit {
  hit: boolean;
  t: number;
  point: Vec3;
  normal: Vec3;
}

/**
 * Tests segment a->b against an upright cylinder centered at (cx, cz), y in [0, height].
 */
export function segmentIntersectsCylinder(
  a: Vec3,
  b: Vec3,
  cx: number,
  cz: number,
  radius: number,
  height: number,
): SegmentHit | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const ox = a.x - cx;
  const oz = a.z - cz;

  // Quick reject: both endpoints completely above cylinder or below ground
  if ((a.y > height && b.y > height) || (a.y < 0 && b.y < 0)) {
    return null;
  }

  // Starting inside the cylinder
  if (a.y >= 0 && a.y <= height && ox * ox + oz * oz <= radius * radius) {
    const n = normalizeXZ(ox, oz, { x: 1, z: 0 });
    return {
      hit: true,
      t: 0,
      point: cloneVec3(a),
      normal: { x: n.x, y: 0, z: n.z },
    };
  }

  let bestT = Infinity;
  let bestNormal: Vec3 = { x: 0, y: 1, z: 0 };

  // Lateral cylinder wall quadratic: (ox + t*dx)^2 + (oz + t*dz)^2 = r^2
  const A = dx * dx + dz * dz;
  if (A > EPSILON) {
    const B = 2 * (ox * dx + oz * dz);
    const C = ox * ox + oz * oz - radius * radius;
    const disc = B * B - 4 * A * C;
    if (disc >= 0) {
      const sqrtDisc = Math.sqrt(disc);
      const t1 = (-B - sqrtDisc) / (2 * A);
      const t2 = (-B + sqrtDisc) / (2 * A);
      const candidates = [t1, t2];
      for (let i = 0; i < candidates.length; i += 1) {
        const t = candidates[i]!;
        if (t >= 0 && t <= 1 && t < bestT) {
          const hy = a.y + dy * t;
          if (hy >= 0 && hy <= height) {
            bestT = t;
            const n = normalizeXZ(ox + dx * t, oz + dz * t, { x: 1, z: 0 });
            bestNormal = { x: n.x, y: 0, z: n.z };
          }
        }
      }
    }
  }

  // Top cap y = height
  if (Math.abs(dy) > EPSILON) {
    const tTop = (height - a.y) / dy;
    if (tTop >= 0 && tTop <= 1 && tTop < bestT) {
      const px = ox + dx * tTop;
      const pz = oz + dz * tTop;
      if (px * px + pz * pz <= radius * radius) {
        bestT = tTop;
        bestNormal = { x: 0, y: 1, z: 0 };
      }
    }
  }

  if (bestT <= 1) {
    return {
      hit: true,
      t: bestT,
      point: { x: a.x + dx * bestT, y: a.y + dy * bestT, z: a.z + dz * bestT },
      normal: bestNormal,
    };
  }
  return null;
}

/**
 * Closest distance squared between two 3D line segments a1-a2 and b1-b2.
 * Based on Ericson, Real-Time Collision Detection §5.1.9.
 */
export function raySegmentDistanceSq(
  a1: Vec3,
  a2: Vec3,
  b1: Vec3,
  b2: Vec3,
): { distSq: number; s: number; t: number; pointA: Vec3; pointB: Vec3; midpoint: Vec3 } {
  const d1 = subVec3(a2, a1);
  const d2 = subVec3(b2, b1);
  const r = subVec3(a1, b1);
  const a = dotVec3(d1, d1);
  const e = dotVec3(d2, d2);
  const f = dotVec3(d2, r);

  let s = 0;
  let t = 0;

  if (a <= EPSILON && e <= EPSILON) {
    s = 0;
    t = 0;
  } else if (a <= EPSILON) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = dotVec3(d1, r);
    if (e <= EPSILON) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = dotVec3(d1, d2);
      const denom = a * e - b * b;
      if (denom !== 0) {
        s = clamp((b * f - c * e) / denom, 0, 1);
      } else {
        s = 0;
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }

  const pointA = addVec3(a1, scaleVec3(d1, s));
  const pointB = addVec3(b1, scaleVec3(d2, t));
  const diff = subVec3(pointA, pointB);
  const distSq = dotVec3(diff, diff);
  const midpoint = scaleVec3(addVec3(pointA, pointB), 0.5);
  return { distSq, s, t, pointA, pointB, midpoint };
}

/**
 * Tests segment a->b against a vertical fighter capsule/cylinder spanning [footY, footY + height].
 */
export function segmentIntersectsFighter(
  a: Vec3,
  b: Vec3,
  footPos: Vec3,
  radius: number,
  height: number,
): boolean {
  const minY = Math.min(a.y, b.y) - radius;
  const maxY = Math.max(a.y, b.y) + radius;
  if (maxY < footPos.y || minY > footPos.y + height) {
    return false;
  }
  const center: Vec3 = {
    x: footPos.x,
    y: clamp(
      closestPointOnSegment({ x: footPos.x, y: footPos.y + height * 0.5, z: footPos.z }, a, b).point.y,
      footPos.y,
      footPos.y + height,
    ),
    z: footPos.z,
  };
  return pointToSegmentDistSq(center, a, b) <= radius * radius;
}

export function isTargetInCone(
  origin: Vec3,
  forward: Vec3,
  target: Vec3,
  maxRange: number,
  halfAngleDeg: number,
  extraRadius = 0,
): { inCone: boolean; distance: number; angleDeg: number } {
  const toTarget = subVec3(target, origin);
  const distance = lenVec3(toTarget);
  if (distance > maxRange + extraRadius) {
    return { inCone: false, distance, angleDeg: 180 };
  }
  if (distance <= EPSILON) {
    return { inCone: true, distance: 0, angleDeg: 0 };
  }
  const f = normalizeVec3(forward);
  const dir = scaleVec3(toTarget, 1 / distance);
  const cosAngle = clamp(dotVec3(f, dir), -1, 1);
  const angleDeg = Math.acos(cosAngle) * RAD_TO_DEG;
  return { inCone: angleDeg <= halfAngleDeg, distance, angleDeg };
}
