import * as THREE from 'three';
import type { CameraBasisXZ, CameraMode } from '../contracts';
import type { SimState } from '../sim/types';

export interface FightingCameraHandle {
  camera: THREE.PerspectiveCamera;
  update(state: SimState, mode: CameraMode, time: number, dt: number, localSlot?: 0 | 1): void;
  addShake(intensity: number, duration?: number): void;
  addFovKick(deltaFov: number): void;
  getBasisXZ(): CameraBasisXZ;
  resize(width: number, height: number): void;
}

function dampVec3(
  current: THREE.Vector3,
  target: THREE.Vector3,
  lambda: number,
  dt: number,
): void {
  const f = 1 - Math.exp(-lambda * dt);
  current.lerp(target, f);
}

export function createFightingCamera(aspect = 16 / 9): FightingCameraHandle {
  const baseFov = 50;
  const camera = new THREE.PerspectiveCamera(baseFov, aspect, 0.25, 220);
  camera.position.set(0, 5.5, 19);

  const smoothPos = camera.position.clone();
  const smoothLook = new THREE.Vector3(0, 1.8, 0);
  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  const lastForwardXZ = new THREE.Vector2(1, 0);
  const tmpForward = new THREE.Vector3();

  let shakeIntensity = 0;
  let shakeTimer = 0;
  let fovKick = 0;

  return {
    camera,
    addShake(intensity: number, duration = 0.22) {
      shakeIntensity = Math.max(shakeIntensity, intensity);
      shakeTimer = Math.max(shakeTimer, duration);
    },
    addFovKick(deltaFov: number) {
      fovKick = THREE.MathUtils.clamp(fovKick + deltaFov, -6, 12);
    },
    resize(width: number, height: number) {
      if (height <= 0) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    getBasisXZ(): CameraBasisXZ {
      camera.getWorldDirection(tmpForward);
      let fx = tmpForward.x;
      let fz = tmpForward.z;
      const flen = Math.hypot(fx, fz);
      if (flen > 1e-4) {
        fx /= flen;
        fz /= flen;
      } else {
        fx = lastForwardXZ.x;
        fz = lastForwardXZ.y;
      }
      // Right vector = forward × up = (-fz, 0, fx)
      const rx = -fz;
      const rz = fx;
      return { rightX: rx, rightZ: rz, forwardX: fx, forwardZ: fz };
    },
    update(state: SimState, mode: CameraMode, time: number, dt: number, localSlot: 0 | 1 = 0) {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      const f0 = state.fighters[0];
      const f1 = state.fighters[1];

      const midX = (f0.pos.x + f1.pos.x) * 0.5;
      const midY = (f0.pos.y + f1.pos.y) * 0.5 + 1.4;
      const midZ = (f0.pos.z + f1.pos.z) * 0.5;

      const dx = f1.pos.x - f0.pos.x;
      const dz = f1.pos.z - f0.pos.z;
      const horizDist = Math.hypot(dx, dz);
      const totalDist = Math.hypot(dx, f1.pos.y - f0.pos.y, dz);

      // Update gimbal-safe forwardXZ vector from fighter axis
      if (horizDist > 0.5) {
        lastForwardXZ.set(dx / horizDist, dz / horizDist);
      }

      if (state.phase === 'TITLE' || state.phase === 'SELECT') {
        // Sweeping serene showcase orbiting Frieren (+ spinning magic circles & petals!)
        const orbitR = state.phase === 'TITLE' ? 7.2 : 6.4;
        const angle = time * 0.22 + 0.5;
        const targetF = f0;
        desiredLook.set(targetF.pos.x, targetF.pos.y + 1.35, targetF.pos.z);
        desiredPos.set(
          targetF.pos.x + Math.sin(angle) * orbitR,
          targetF.pos.y + 2.5 + Math.sin(time * 0.4) * 0.35,
          targetF.pos.z + Math.cos(angle) * orbitR,
        );
      } else if (state.phase === 'INTRO') {
        // Dramatic sweeping intro arc framing both duelists
        const p = Math.min(1, 1 - state.phaseTimer / 132);
        const angle = (1 - p) * Math.PI * 0.65 + Math.PI * 0.12;
        const rad = THREE.MathUtils.lerp(24, 15.5, p);
        desiredLook.set(midX, midY, midZ);
        desiredPos.set(
          midX + Math.sin(angle) * rad,
          midY + THREE.MathUtils.lerp(7.5, 3.4, p),
          midZ + Math.cos(angle) * rad,
        );
      } else if (state.phase === 'MATCH_END') {
        // Victory orbit framing winning fighter (and Frieren's blue-moon weeds!)
        const winnerSlot = state.winner === 1 ? 1 : 0;
        const wf = state.fighters[winnerSlot];
        const angle = time * 0.38;
        desiredLook.set(wf.pos.x, wf.pos.y + 1.25, wf.pos.z);
        desiredPos.set(
          wf.pos.x + Math.sin(angle) * 6.8,
          wf.pos.y + 2.25,
          wf.pos.z + Math.cos(angle) * 6.8,
        );
      } else if (state.beamClash && state.beamClash.active) {
        // Dramatic low side-angle Beam Clash zoom!
        const sideX = -lastForwardXZ.y;
        const sideZ = lastForwardXZ.x;
        const cp = state.beamClash.pos;
        const zoomDist = THREE.MathUtils.clamp(horizDist * 0.65 + 4.5, 9.5, 22);
        desiredLook.set(cp.x, Math.max(1.2, cp.y), cp.z);
        desiredPos.set(
          cp.x + sideX * zoomDist,
          Math.max(1.8, cp.y + 1.2),
          cp.z + sideZ * zoomDist,
        );
      } else {
        // Active fighting dual-framing camera across all 3 CameraModes
        const sideX = -lastForwardXZ.y;
        const sideZ = lastForwardXZ.x;

        if (mode === 'over_shoulder') {
          const self = state.fighters[localSlot];
          const foe = state.fighters[localSlot === 0 ? 1 : 0];
          const fwdSign = localSlot === 0 ? 1 : -1;
          const aimX = lastForwardXZ.x * fwdSign;
          const aimZ = lastForwardXZ.y * fwdSign;
          const rightX = -aimZ;
          const rightZ = aimX;
          const backDist = THREE.MathUtils.clamp(5.2 + totalDist * 0.16, 5.2, 12.0);
          desiredLook.set(foe.pos.x, foe.pos.y + 1.3, foe.pos.z);
          desiredPos.set(
            self.pos.x - aimX * backDist + rightX * 1.9,
            self.pos.y + 2.45 + Math.max(0, (foe.pos.y - self.pos.y) * 0.25),
            self.pos.z - aimZ * backDist + rightZ * 1.9,
          );
        } else if (mode === 'side_bias') {
          // Crisp 2.5D classic arena framing
          const dist = THREE.MathUtils.clamp(totalDist * 0.92 + 7.5, 11.5, 36.0);
          desiredLook.set(midX, midY, midZ);
          desiredPos.set(
            midX + sideX * dist,
            Math.max(3.0, midY + 2.6),
            midZ + sideZ * dist,
          );
        } else {
          // Dynamic duel camera: slightly angled side-chase framing both fighters cleanly!
          const dist = THREE.MathUtils.clamp(totalDist * 0.85 + 7.2, 10.5, 38.0);
          const angleBiasX = sideX * 0.88 - lastForwardXZ.x * 0.42;
          const angleBiasZ = sideZ * 0.88 - lastForwardXZ.y * 0.42;
          desiredLook.set(midX, midY, midZ);
          desiredPos.set(
            midX + angleBiasX * dist,
            THREE.MathUtils.clamp(midY + 2.8 + totalDist * 0.12, 3.0, 14.0),
            midZ + angleBiasZ * dist,
          );
        }
      }

      // Clamp camera softly inside reasonable ceiling & above floor
      desiredPos.y = Math.max(1.35, Math.min(18, desiredPos.y));

      // Smooth damping (columns fade to 40% opacity in arenaBuilder instead of pushing the camera)
      dampVec3(smoothPos, desiredPos, state.phase === 'TITLE' ? 4.0 : 6.8, safeDt);
      dampVec3(smoothLook, desiredLook, 8.5, safeDt);

      // Apply impact camera shake
      let sx = 0;
      let sy = 0;
      if (shakeTimer > 0) {
        shakeTimer = Math.max(0, shakeTimer - safeDt);
        const mag = shakeIntensity * (shakeTimer / 0.22);
        sx = (Math.random() - 0.5) * mag;
        sy = (Math.random() - 0.5) * mag;
      } else {
        shakeIntensity = 0;
      }

      camera.position.set(smoothPos.x + sx, smoothPos.y + sy, smoothPos.z);
      camera.lookAt(smoothLook);

      // Subtle dynamic FOV kick
      fovKick *= Math.exp(-8 * safeDt);
      const targetFov = baseFov + fovKick + (state.beamClash?.active ? -5 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, safeDt * 10));
        camera.updateProjectionMatrix();
      }
    },
  };
}
