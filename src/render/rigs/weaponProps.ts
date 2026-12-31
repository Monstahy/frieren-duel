import * as THREE from 'three';
import type { FighterPalette, FighterRigConfig } from '../../data/types';
import {
  attachOutline,
  createGlowBasicMaterial,
  makeCelMat,
} from '../materials';
import { createMagicCircleMaterial } from '../shaders/zoltraakShader';
import type { TextureBank } from '../textures';

export interface WeaponPropHandle {
  group: THREE.Group;
  mode: 'hand' | 'shoulder_float' | 'back_halo';
  muzzleLocalOffset: THREE.Vector3;
  scaleBeam?: THREE.Group;
  scaleLeftPan?: THREE.Group;
  scaleRightPan?: THREE.Group;
  runeRings?: THREE.Mesh[];
  ribbon?: THREE.Mesh;
  tipGlow?: THREE.Sprite;
  update(time: number, dt: number, scaleTilt: number, casting: boolean): void;
}

export function buildWeaponProp(
  weaponKey: FighterRigConfig['weaponKey'],
  palette: FighterPalette,
  textures: TextureBank,
  outlineMat: THREE.MeshBasicMaterial,
): WeaponPropHandle {
  const group = new THREE.Group();
  let mode: WeaponPropHandle['mode'] = 'hand';
  const muzzleLocalOffset = new THREE.Vector3(0, 0.95, 0);
  let scaleBeam: THREE.Group | undefined;
  let scaleLeftPan: THREE.Group | undefined;
  let scaleRightPan: THREE.Group | undefined;
  const runeRings: THREE.Mesh[] = [];
  let ribbon: THREE.Mesh | undefined;
  let tipGlow: THREE.Sprite | undefined;

  if (weaponKey === 'crescent_staff') {
    // Frieren's iconic crimson staff with gold crescent/circular ring cradling a glowing red orb
    const shaftMat = makeCelMat(textures, palette.weaponShaft);
    const goldMat = makeCelMat(textures, palette.weaponAccent, {
      emissive: palette.weaponAccent,
      emissiveIntensity: 0.25,
    });
    const orbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#FF3344') });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 1.56, 8), shaftMat);
    shaft.position.y = 0.22;
    shaft.castShadow = true;
    attachOutline(shaft, outlineMat, 0.008);
    group.add(shaft);

    // End cap & neck collar
    const bottomCap = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.14, 8), goldMat);
    bottomCap.rotation.x = Math.PI;
    bottomCap.position.y = -0.6;
    group.add(bottomCap);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.032, 0.1, 8), goldMat);
    collar.position.y = 0.95;
    attachOutline(collar, outlineMat, 0.007);
    group.add(collar);

    // Gold circular crescent ring head
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.024, 8, 20), goldMat);
    outerRing.position.y = 1.15;
    attachOutline(outerRing, outlineMat, 0.007);
    group.add(outerRing);

    const innerArc = new THREE.Mesh(
      new THREE.TorusGeometry(0.115, 0.014, 6, 16, Math.PI * 1.45),
      goldMat,
    );
    innerArc.position.y = 1.15;
    innerArc.rotation.z = Math.PI * 0.78;
    group.add(innerArc);

    // Glowing red gemstone orb inside ring
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), orbMat);
    orb.position.y = 1.15;
    group.add(orb);

    // Soft additive halo sprite
    const glowMat = new THREE.SpriteMaterial({
      map: textures.glowSprite,
      color: new THREE.Color('#FF4B5C'),
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    tipGlow = new THREE.Sprite(glowMat);
    tipGlow.position.y = 1.15;
    tipGlow.scale.set(0.42, 0.42, 1);
    group.add(tipGlow);

    // Fluttering red ribbon tied beneath collar
    const ribbonMat = makeCelMat(textures, palette.accent, { side: THREE.DoubleSide });
    ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.065, 0.42, 1, 5), ribbonMat);
    ribbon.position.set(0.02, 0.72, -0.05);
    ribbon.rotation.z = -0.25;
    group.add(ribbon);

    muzzleLocalOffset.set(0, 1.16, 0);
  } else if (weaponKey === 'ribbon_staff') {
    // Fern's warm wooden staff wrapped in lilac ribbon
    const woodMat = makeCelMat(textures, palette.weaponShaft);
    const lilacMat = makeCelMat(textures, palette.weaponAccent, {
      emissive: palette.weaponAccent,
      emissiveIntensity: 0.18,
      side: THREE.DoubleSide,
    });
    const gemMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#E0B8FF') });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 1.62, 8), woodMat);
    shaft.position.y = 0.24;
    shaft.castShadow = true;
    attachOutline(shaft, outlineMat, 0.008);
    group.add(shaft);

    // Diagonal lilac ribbon wrap bands
    for (let i = 0; i < 4; i++) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.008, 6, 12), lilacMat);
      band.position.y = 0.72 + i * 0.095;
      band.rotation.x = Math.PI * 0.42 + (i % 2 === 0 ? 0.28 : -0.28);
      group.add(band);
    }

    // Finial cradle + purple crystal
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), gemMat);
    finial.scale.set(0.75, 1.3, 0.75);
    finial.position.y = 1.1;
    group.add(finial);

    const cradleRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.015, 6, 16),
      makeCelMat(textures, palette.trim),
    );
    cradleRing.position.y = 1.08;
    group.add(cradleRing);

    ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.055, 0.44, 1, 5), lilacMat);
    ribbon.position.set(0.03, 0.72, -0.05);
    group.add(ribbon);

    const glowMat = new THREE.SpriteMaterial({
      map: textures.glowSprite,
      color: new THREE.Color('#D7AEFF'),
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    tipGlow = new THREE.Sprite(glowMat);
    tipGlow.position.y = 1.1;
    tipGlow.scale.set(0.36, 0.36, 1);
    group.add(tipGlow);

    muzzleLocalOffset.set(0, 1.1, 0);
  } else if (weaponKey === 'golden_scales') {
    // Aura's iconic orbiting golden Scales of Obedience
    mode = 'shoulder_float';
    const goldMat = makeCelMat(textures, palette.weaponAccent, {
      emissive: palette.weaponAccent,
      emissiveIntensity: 0.35,
    });
    const darkGoldMat = makeCelMat(textures, '#A87D24');
    const soulOrbMat = createGlowBasicMaterial('#E040FB', 0.85, textures.glowSprite);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.032, 0.56, 8), goldMat);
    stem.position.y = 0;
    attachOutline(stem, outlineMat, 0.007);
    group.add(stem);

    const baseRing = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.016, 6, 14), goldMat);
    baseRing.rotation.x = Math.PI * 0.5;
    baseRing.position.y = -0.27;
    group.add(baseRing);

    const crownGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), goldMat);
    crownGem.position.y = 0.33;
    group.add(crownGem);

    // Tilting beam pivot
    scaleBeam = new THREE.Group();
    scaleBeam.position.y = 0.24;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.82, 8), goldMat);
    bar.rotation.z = Math.PI * 0.5;
    attachOutline(bar, outlineMat, 0.006);
    scaleBeam.add(bar);

    const makePan = (xPos: number): THREE.Group => {
      const panGroup = new THREE.Group();
      panGroup.position.set(xPos, 0, 0);
      // 2 delicate chains
      for (const s of [-1, 1]) {
        const chain = new THREE.Mesh(
          new THREE.CylinderGeometry(0.006, 0.006, 0.36, 4),
          darkGoldMat,
        );
        chain.position.set(s * 0.04, -0.18, 0);
        chain.rotation.z = s * 0.2;
        panGroup.add(chain);
      }
      // Hemispherical golden bowl
      const bowl = new THREE.Mesh(
        new THREE.SphereGeometry(0.145, 12, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
        goldMat,
      );
      bowl.material.side = THREE.DoubleSide;
      bowl.position.y = -0.32;
      panGroup.add(bowl);

      // Faint magenta/gold mana flame inside bowl
      const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), soulOrbMat);
      flame.position.y = -0.29;
      panGroup.add(flame);
      return panGroup;
    };

    scaleLeftPan = makePan(-0.39);
    scaleRightPan = makePan(0.39);
    scaleBeam.add(scaleLeftPan, scaleRightPan);
    group.add(scaleBeam);

    muzzleLocalOffset.set(0, 0.1, 0.25);
  } else if (weaponKey === 'spear_staff') {
    // Übel's distinctive curved-blade Spear-Staff with glowing emerald lightning-bolt tip
    const shaftMat = makeCelMat(textures, palette.weaponShaft);
    const bladeMat = makeCelMat(textures, palette.weaponAccent, {
      emissive: '#355A49',
      emissiveIntensity: 0.25,
      side: THREE.DoubleSide,
    });
    const boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#7AE582') });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 1.72, 8), shaftMat);
    shaft.position.y = 0.24;
    shaft.castShadow = true;
    attachOutline(shaft, outlineMat, 0.008);
    group.add(shaft);

    // Crossguard collar
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.06), shaftMat);
    guard.position.y = 0.96;
    attachOutline(guard, outlineMat, 0.007);
    group.add(guard);

    // Twin curved silver blades flanking tip
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, 0);
    bladeShape.quadraticCurveTo(0.18, 0.12, 0.09, 0.38);
    bladeShape.quadraticCurveTo(0.04, 0.2, 0, 0.14);
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.018,
      bevelEnabled: false,
    });
    bladeGeo.center();

    const bladeL = new THREE.Mesh(bladeGeo, bladeMat);
    bladeL.position.set(0.11, 1.12, 0);
    attachOutline(bladeL, outlineMat, 0.006);
    group.add(bladeL);

    const bladeR = new THREE.Mesh(bladeGeo, bladeMat);
    bladeR.position.set(-0.11, 1.12, 0);
    bladeR.rotation.y = Math.PI;
    attachOutline(bladeR, outlineMat, 0.006);
    group.add(bladeR);

    // Emerald lightning-bolt spearhead
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.34, 4), boltMat);
    tip.position.y = 1.24;
    group.add(tip);

    const glowMat = new THREE.SpriteMaterial({
      map: textures.glowSprite,
      color: new THREE.Color('#52FFB8'),
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    tipGlow = new THREE.Sprite(glowMat);
    tipGlow.position.y = 1.22;
    tipGlow.scale.set(0.38, 0.38, 1);
    group.add(tipGlow);

    muzzleLocalOffset.set(0, 1.26, 0);
  } else {
    // Serie: NO staff — concentric floating golden Living Grimoire rune rings orbiting her back
    mode = 'back_halo';
    const ringMatA = createMagicCircleMaterial(textures.magicCircleGrand, '#FFD966', 0.85);
    const ringMatB = createMagicCircleMaterial(textures.magicCircleZoltraak, '#FFF3B0', 0.72);
    const goldMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FFD966'),
      transparent: true,
      opacity: 0.9,
    });

    const outerCircle = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.18), ringMatA);
    outerCircle.position.set(0, 0.16, -0.32);
    group.add(outerCircle);
    runeRings.push(outerCircle);

    const innerCircle = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.76), ringMatB);
    innerCircle.position.set(0, 0.16, -0.28);
    group.add(innerCircle);
    runeRings.push(innerCircle);

    // Orbiting sculpted gold arc
    const torusHalo = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.015, 6, 32), goldMat);
    torusHalo.position.set(0, 0.16, -0.3);
    group.add(torusHalo);
    runeRings.push(torusHalo);

    // 2 small forearm sigil rings
    for (const s of [-1, 1]) {
      const mini = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), ringMatB);
      mini.position.set(s * 0.48, -0.04, 0.12);
      mini.rotation.y = s * 0.45;
      group.add(mini);
      runeRings.push(mini);
    }

    muzzleLocalOffset.set(0, 0.1, 0.45);
  }

  let currentTilt = 0;

  return {
    group,
    mode,
    muzzleLocalOffset,
    scaleBeam,
    scaleLeftPan,
    scaleRightPan,
    runeRings,
    ribbon,
    tipGlow,
    update(time: number, dt: number, scaleTilt: number, casting: boolean) {
      if (ribbon) {
        ribbon.rotation.z = -0.22 + Math.sin(time * 5.2) * 0.16;
        ribbon.rotation.x = 0.08 + Math.sin(time * 3.9 + 1.1) * 0.14;
      }
      if (tipGlow) {
        const base = casting ? 0.58 : 0.36;
        const s = base + Math.sin(time * (casting ? 18 : 5)) * 0.06;
        tipGlow.scale.set(s, s, 1);
      }
      if (scaleBeam && scaleLeftPan && scaleRightPan) {
        // Smoothly tilt Scales of Obedience and keep hanging bowls upright!
        const targetTilt = THREE.MathUtils.clamp(scaleTilt, -1, 1) * 0.42 + Math.sin(time * 2.1) * 0.03;
        currentTilt += (targetTilt - currentTilt) * Math.min(1, dt * 8);
        scaleBeam.rotation.z = currentTilt;
        scaleLeftPan.rotation.z = -currentTilt;
        scaleRightPan.rotation.z = -currentTilt;
        group.position.y = Math.sin(time * 2.5) * 0.045;
      }
      if (runeRings.length > 0) {
        const speedMult = casting ? 2.4 : 1.0;
        if (runeRings[0]) {
          runeRings[0].rotation.z = time * 0.48 * speedMult;
          const mat = runeRings[0].material as THREE.ShaderMaterial;
          if (mat.uniforms?.uTime) mat.uniforms.uTime.value = time;
        }
        if (runeRings[1]) {
          runeRings[1].rotation.z = -time * 0.85 * speedMult;
          const mat = runeRings[1].material as THREE.ShaderMaterial;
          if (mat.uniforms?.uTime) mat.uniforms.uTime.value = time;
        }
        if (runeRings[2]) {
          runeRings[2].rotation.x = Math.sin(time * 0.9) * 0.25;
          runeRings[2].rotation.y = time * 0.65 * speedMult;
        }
        if (runeRings[3]) runeRings[3].rotation.z = time * 1.4 * speedMult;
        if (runeRings[4]) runeRings[4].rotation.z = -time * 1.4 * speedMult;
      }
    },
  };
}
