import * as THREE from 'three';
import type { FighterState } from '../../sim/types';
import type { MageRigHandle } from './mageRig';

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export interface AnimateOptions {
  showHitboxes: boolean;
  isTitleShowcase?: boolean;
  isVictoryPhase?: boolean;
}

export function animateMageRig(
  rig: MageRigHandle,
  fighter: FighterState,
  time: number,
  dt: number,
  opts: AnimateOptions,
): void {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

  // World position + yaw (+Z faces forward)
  rig.root.position.set(fighter.pos.x, fighter.pos.y, fighter.pos.z);
  rig.root.rotation.y = fighter.yaw;

  // Keep contact shadow & team ring pinned firmly to ground (y=0.02 / 0.035) even when flying!
  const altitude = Math.max(0, fighter.pos.y);
  rig.contactShadow.position.y = -altitude + 0.02;
  const shadowScale = THREE.MathUtils.clamp(1.0 - altitude * 0.065, 0.48, 1.0);
  rig.contactShadow.scale.setScalar(shadowScale);
  const shadowMat = rig.contactShadow.material as THREE.MeshBasicMaterial;
  shadowMat.opacity = THREE.MathUtils.clamp(0.72 - altitude * 0.075, 0.2, 0.72);

  rig.teamRing.position.y = -altitude + 0.035;
  rig.teamRing.scale.setScalar(1.0 + Math.sin(time * 3.0 + rig.slot * 2) * 0.025);

  // Foot levitation magic circle when airborne
  const airborne = altitude > 0.15;
  rig.flightRing.visible = airborne;
  if (airborne) {
    rig.flightRing.position.y = -0.04;
    rig.flightRing.rotation.z = time * (1.2 + (fighter.stance === 'unleash' ? 1.5 : 0));
    const uOp = rig.flightRingMat.uniforms?.uOpacity;
    const uTm = rig.flightRingMat.uniforms?.uTime;
    if (uOp) uOp.value = THREE.MathUtils.clamp((altitude - 0.15) * 1.4, 0, 0.85);
    if (uTm) uTm.value = time;
  }

  // Hitbox debug wireframe (Practice mode)
  rig.hitboxWire.visible = opts.showHitboxes;

  // Action-driven pose targets
  const action = fighter.action;
  let bodyBob = Math.sin(time * 2.8 + rig.slot * 1.4) * (airborne ? 0.06 : 0.022);
  let bodyTiltX = fighter.leanZ * 0.18;
  let bodyTiltZ = -fighter.leanX * 0.22;
  let torsoRotX = 0;
  let torsoRotY = 0;
  let rArmX = -0.15;
  let rArmZ = -0.18;
  let lArmX = 0.08;
  let lArmZ = 0.18;
  let lLegX = airborne ? 0.2 : 0.05;
  let rLegX = airborne ? -0.15 : -0.05;
  let headX = 0;
  let capeBaseX = 0.18;
  let showChargeCircle = false;
  let chargeScale = 1.0;

  const isCasting =
    action === 'charge' ||
    action === 'startup' ||
    action === 'active' ||
    action === 'clash' ||
    action === 'ult_cutin';

  switch (action) {
    case 'idle':
      if (opts.isTitleShowcase) {
        bodyBob = Math.sin(time * 1.9) * 0.09;
        rArmX = -0.45 + Math.sin(time * 1.6) * 0.08;
        lArmX = -0.2 + Math.cos(time * 1.4) * 0.06;
        capeBaseX = 0.34;
        showChargeCircle = true;
        chargeScale = 1.05 + Math.sin(time * 2.1) * 0.08;
      }
      break;
    case 'move':
    case 'fly':
      torsoRotX = 0.14;
      lLegX = 0.24 + Math.sin(time * 8) * (airborne ? 0.08 : 0.24);
      rLegX = -0.18 - Math.sin(time * 8) * (airborne ? 0.08 : 0.24);
      capeBaseX = 0.42;
      break;
    case 'dash':
      bodyTiltX = 0.42;
      lLegX = -0.55;
      rLegX = -0.35;
      rArmX = 0.6;
      lArmX = 0.55;
      capeBaseX = 0.85;
      break;
    case 'charge':
      rArmX = -1.25;
      rArmZ = -0.06;
      lArmX = -0.75;
      torsoRotY = -0.15;
      capeBaseX = 0.38;
      showChargeCircle = true;
      chargeScale = 0.65 + Math.min(1, fighter.chargeFrames / 18) * 0.7;
      break;
    case 'startup':
      rArmX = -1.42;
      lArmX = -0.95;
      torsoRotX = -0.08;
      capeBaseX = 0.42;
      showChargeCircle = true;
      chargeScale = 0.9;
      break;
    case 'active':
    case 'clash':
      rArmX = -1.52;
      rArmZ = 0.0;
      lArmX = -1.1;
      lArmZ = 0.06;
      torsoRotX = 0.12;
      capeBaseX = 0.62;
      showChargeCircle = action === 'clash' || fighter.activeSpellSlot === 'primaryCharged';
      chargeScale = action === 'clash' ? 1.45 : 1.15;
      break;
    case 'recovery':
      rArmX = -0.75;
      lArmX = -0.35;
      torsoRotX = 0.08;
      break;
    case 'guard':
    case 'parry':
      lArmX = -1.35;
      lArmZ = -0.25;
      rArmX = -0.75;
      torsoRotY = 0.22;
      capeBaseX = 0.32;
      break;
    case 'hitstun':
      torsoRotX = -0.32;
      bodyTiltX = -0.2;
      rArmX = 0.35;
      lArmX = 0.4;
      headX = -0.25;
      capeBaseX = 0.52;
      break;
    case 'shatter':
      torsoRotX = -0.18;
      bodyTiltZ = Math.sin(time * 14) * 0.16;
      rArmX = 0.2;
      lArmX = 0.25;
      headX = 0.28;
      break;
    case 'bound':
      // Sorganeil frozen bind posture!
      bodyBob = 0;
      rArmX = 0.05;
      lArmX = 0.05;
      headX = 0.08;
      bodyTiltZ = Math.sin(time * 40) * 0.015;
      break;
    case 'knockdown':
    case 'ko':
      bodyTiltX = -1.38;
      bodyBob = -0.52;
      rArmX = 0.4;
      lArmX = -0.35;
      lLegX = 0.1;
      rLegX = -0.1;
      break;
    case 'wakeup':
      bodyTiltX = -0.4;
      rArmX = -0.3;
      break;
    case 'ult_cutin':
      bodyBob = 0.16;
      rArmX = -1.62;
      lArmX = -1.45;
      lArmZ = 0.4;
      capeBaseX = 0.78;
      showChargeCircle = true;
      chargeScale = 1.65;
      break;
    case 'victory':
      bodyBob = Math.sin(time * 2.2) * 0.05;
      rArmX = -0.6;
      rArmZ = -0.32;
      lArmX = -0.25;
      headX = -0.06;
      capeBaseX = 0.28;
      break;
  }

  // Smooth procedural joint damping
  const spd = action === 'bound' ? 28 : action === 'dash' ? 22 : 12;
  rig.bodyPivot.position.y = damp(rig.bodyPivot.position.y, bodyBob, spd, safeDt);
  rig.bodyPivot.rotation.x = damp(rig.bodyPivot.rotation.x, bodyTiltX, spd, safeDt);
  rig.bodyPivot.rotation.z = damp(rig.bodyPivot.rotation.z, bodyTiltZ, spd, safeDt);
  rig.torso.rotation.x = damp(rig.torso.rotation.x, torsoRotX, spd, safeDt);
  rig.torso.rotation.y = damp(rig.torso.rotation.y, torsoRotY, spd, safeDt);
  rig.rightArmPivot.rotation.x = damp(rig.rightArmPivot.rotation.x, rArmX, spd, safeDt);
  rig.rightArmPivot.rotation.z = damp(rig.rightArmPivot.rotation.z, rArmZ, spd, safeDt);
  rig.leftArmPivot.rotation.x = damp(rig.leftArmPivot.rotation.x, lArmX, spd, safeDt);
  rig.leftArmPivot.rotation.z = damp(rig.leftArmPivot.rotation.z, lArmZ, spd, safeDt);
  rig.leftLegPivot.rotation.x = damp(rig.leftLegPivot.rotation.x, lLegX, spd, safeDt);
  rig.rightLegPivot.rotation.x = damp(rig.rightLegPivot.rotation.x, rLegX, spd, safeDt);
  rig.headPivot.rotation.x = damp(rig.headPivot.rotation.x, headX, spd, safeDt);

  // Spring sway for cape & hair (twin-tails, braids, side ponytail, long locks!)
  const horizSpeed = Math.hypot(fighter.vel.x, fighter.vel.z);
  const wind = 0.08 + Math.min(0.45, horizSpeed * 0.045);
  rig.capePivot.rotation.x = damp(
    rig.capePivot.rotation.x,
    capeBaseX + wind * 0.6 + Math.sin(time * 4.2 + rig.slot) * 0.08,
    10,
    safeDt,
  );
  for (let i = 0; i < rig.hairSwayPivots.length; i++) {
    const p = rig.hairSwayPivots[i];
    if (!p) continue;
    p.rotation.x = damp(
      p.rotation.x,
      wind + Math.sin(time * 3.8 + i * 1.1 + rig.slot) * 0.09,
      9,
      safeDt,
    );
    p.rotation.z = damp(
      p.rotation.z,
      fighter.leanX * 0.25 + Math.cos(time * 2.9 + i) * 0.06,
      9,
      safeDt,
    );
  }

  // Update signature weapon (ribbons, Scales tilt, Serie rune rings!)
  rig.weapon.update(time, safeDt, fighter.scaleTilt, isCasting);

  // Charge muzzle magic circle (Zoltraak flower circle!)
  rig.chargeCircle.visible = showChargeCircle && fighter.activeSpellId !== 'fern_rapid_zoltraak' && fighter.activeSpellId !== 'ubel_reelseiden';
  if (rig.chargeCircle.visible) {
    rig.chargeCircle.scale.setScalar(chargeScale);
    rig.chargeCircle.rotation.z = time * 2.8;
    const uOp = rig.chargeCircleMat.uniforms?.uOpacity;
    const uTm = rig.chargeCircleMat.uniforms?.uTime;
    if (uOp) uOp.value = 0.9;
    if (uTm) uTm.value = time;
  }

  // Mana Stance VFX: Unleash spire vs Conceal shimmer
  const isUnleashed = fighter.stance === 'unleash';
  const isConcealed = fighter.stance === 'conceal';
  const uSpireOp = rig.auraSpireMat.uniforms?.uOpacity;
  const uSpireTm = rig.auraSpireMat.uniforms?.uTime;
  if (uSpireOp && uSpireTm) {
    const targetOp = isUnleashed ? 0.85 : 0.0;
    uSpireOp.value = damp(uSpireOp.value as number, targetOp, 10, safeDt);
    uSpireTm.value = time;
    rig.auraSpire.visible = (uSpireOp.value as number) > 0.02;
    rig.auraSpire.rotation.y = time * 1.4;
  }

  const uConcOp = rig.concealShellMat.uniforms?.uOpacity;
  const uConcTm = rig.concealShellMat.uniforms?.uTime;
  if (uConcOp && uConcTm) {
    const targetOp = isConcealed ? 0.55 : 0.0;
    uConcOp.value = damp(uConcOp.value as number, targetOp, 10, safeDt);
    uConcTm.value = time;
    rig.concealShell.visible = (uConcOp.value as number) > 0.02;
  }

  // Hexagonal Defensive Magic Barrier
  const barrierOn = fighter.guardActive && !fighter.barrierBroken;
  const uBarOp = rig.hexBarrierMat.uniforms?.uOpacity;
  if (uBarOp) {
    const targetOp = barrierOn ? (action === 'parry' ? 1.0 : 0.86) : 0.0;
    uBarOp.value = damp(uBarOp.value as number, targetOp, 20, safeDt);
    rig.hexBarrier.visible = (uBarOp.value as number) > 0.02;
    if (rig.hexBarrier.visible) {
      if (rig.hexBarrierMat.uniforms?.uTime) {
        rig.hexBarrierMat.uniforms.uTime.value = time;
      }
      if (rig.hexBarrierMat.uniforms?.uIntegrity) {
        rig.hexBarrierMat.uniforms.uIntegrity.value =
          fighter.maxBarrier > 0 ? fighter.barrier / fighter.maxBarrier : 0;
      }
    }
  }
  if (rig.barrierHitTimer > 0) {
    rig.barrierHitTimer = Math.max(0, rig.barrierHitTimer - safeDt);
    if (rig.hexBarrierMat.uniforms?.uHitStrength) {
      rig.hexBarrierMat.uniforms.uHitStrength.value = rig.barrierHitTimer / 0.36;
    }
  }

  // Serie's Mistilziela golden reflect mirror ring
  const reflectOn = fighter.reflectFrames > 0;
  rig.mistilzielaRing.visible = reflectOn;
  if (reflectOn) {
    rig.mistilzielaRing.rotation.z = time * 4.5;
    rig.mistilzielaRing.rotation.x = Math.sin(time * 5.0) * 0.25;
    if (rig.mistilzielaMat.uniforms?.uTime) {
      rig.mistilzielaMat.uniforms.uTime.value = time;
    }
  }

  // Sorganeil bind rings
  rig.bindRings.visible = fighter.bindFrames > 0 || action === 'bound';
  if (rig.bindRings.visible) {
    rig.bindRings.rotation.y = time * 3.8;
    const pulse = 1.0 + Math.sin(time * 18) * 0.04;
    rig.bindRings.scale.setScalar(pulse);
  }

  // Hit flash white/cyan glow decay
  if (rig.hitFlashTimer > 0) {
    rig.hitFlashTimer = Math.max(0, rig.hitFlashTimer - safeDt);
    const f = rig.hitFlashTimer / 0.14;
    for (const mat of rig.flashMaterials) {
      mat.emissive.setHex(0xffffff);
      mat.emissiveIntensity = (rig.baseEmissive.get(mat) ?? 0) + f * 0.85;
    }
  } else {
    for (const mat of rig.flashMaterials) {
      const base = rig.baseEmissive.get(mat) ?? 0;
      if (mat.emissiveIntensity !== base) {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = base;
      }
    }
  }

  // Victory blue-moon weeds blooming ring around Frieren!
  const showFlowers =
    rig.fighterId === 'frieren' && (opts.isVictoryPhase || action === 'victory');
  rig.victoryFlowers.visible = showFlowers;
  if (showFlowers) {
    const s = damp(rig.victoryFlowers.scale.x, 1.0, 5, safeDt);
    rig.victoryFlowers.scale.set(s, s, s);
    rig.victoryFlowers.rotation.y = time * 0.16;
  } else {
    rig.victoryFlowers.scale.set(0.01, 0.01, 0.01);
  }
}
