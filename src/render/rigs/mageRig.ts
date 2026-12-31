import * as THREE from 'three';
import { getFighterConfig } from '../../data/roster';
import type { FighterPalette } from '../../data/types';
import type { FighterId } from '../../sim/types';
import {
  attachOutline,
  createOutlineMaterial,
  makeCelMat,
  tintForMirror,
} from '../materials';
import {
  createAuraSpireMaterial,
  createConcealShimmerMaterial,
} from '../shaders/auraShader';
import { createHexBarrierMaterial } from '../shaders/barrierShader';
import { createMistilzielaMaterial } from '../shaders/spellShaders';
import { createMagicCircleMaterial } from '../shaders/zoltraakShader';
import type { TextureBank } from '../textures';
import { buildWeaponProp, type WeaponPropHandle } from './weaponProps';

export interface MageRigHandle {
  fighterId: FighterId;
  slot: 0 | 1;
  isMirror: boolean;
  palette: FighterPalette;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  torso: THREE.Group;
  headPivot: THREE.Group;
  capePivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  hairSwayPivots: THREE.Group[];
  weapon: WeaponPropHandle;
  contactShadow: THREE.Mesh;
  teamRing: THREE.Mesh;
  flightRing: THREE.Mesh;
  flightRingMat: THREE.ShaderMaterial;
  auraSpire: THREE.Mesh;
  auraSpireMat: THREE.ShaderMaterial;
  concealShell: THREE.Mesh;
  concealShellMat: THREE.ShaderMaterial;
  hexBarrier: THREE.Mesh;
  hexBarrierMat: THREE.ShaderMaterial;
  mistilzielaRing: THREE.Mesh;
  mistilzielaMat: THREE.ShaderMaterial;
  bindRings: THREE.Group;
  chargeCircle: THREE.Mesh;
  chargeCircleMat: THREE.ShaderMaterial;
  victoryFlowers: THREE.Group;
  hitboxWire: THREE.Mesh;
  flashMaterials: THREE.MeshToonMaterial[];
  baseEmissive: Map<THREE.MeshToonMaterial, number>;
  outlineMaterial: THREE.MeshBasicMaterial;
  height: number;
  hitFlashTimer: number;
  barrierHitTimer: number;
  triggerHitFlash(): void;
  triggerBarrierRipple(uvX?: number, uvY?: number): void;
  getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3;
}

function makeMirrorPalette(base: FighterPalette): FighterPalette {
  return {
    ...base,
    primary: tintForMirror(base.primary, 0.34),
    secondary: tintForMirror(base.secondary, 0.28),
    accent: tintForMirror(base.accent, 0.32),
    hair: tintForMirror(base.hair, 0.22),
    auraColor: tintForMirror(base.auraColor, 0.2),
  };
}

function buildBlueMoonWeedCluster(textures: TextureBank): THREE.Group {
  const group = new THREE.Group();
  const stemMat = makeCelMat(textures, '#4E8255');
  const petalMat = makeCelMat(textures, '#7EC8FF', {
    emissive: '#4FA8FF',
    emissiveIntensity: 0.35,
    side: THREE.DoubleSide,
  });
  const centerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#FFF8DC') });

  const count = 14;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const rad = 1.15 + (i % 3) * 0.35;
    const flower = new THREE.Group();
    flower.position.set(Math.cos(a) * rad, 0, Math.sin(a) * rad);
    const h = 0.26 + (i % 2) * 0.12;

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, h, 5), stemMat);
    stem.position.y = h * 0.5;
    flower.add(stem);

    const head = new THREE.Group();
    head.position.y = h;
    for (let p = 0; p < 5; p++) {
      const pa = (p / 5) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.16), petalMat);
      petal.rotation.x = -Math.PI * 0.38;
      petal.rotation.z = pa;
      petal.position.set(Math.cos(pa) * 0.06, 0.01, Math.sin(pa) * 0.06);
      head.add(petal);
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), centerMat);
    head.add(core);
    flower.add(head);
    group.add(flower);
  }
  group.visible = false;
  return group;
}

export function buildMageRig(
  fighterId: FighterId,
  slot: 0 | 1,
  isMirror: boolean,
  textures: TextureBank,
): MageRigHandle {
  const cfg = getFighterConfig(fighterId);
  const palette = isMirror ? makeMirrorPalette(cfg.palette) : cfg.palette;
  const rigCfg = cfg.rig;
  const heightScale = rigCfg.height / 1.68;

  const outlineMaterial = createOutlineMaterial(palette.outline);
  const flashMaterials: THREE.MeshToonMaterial[] = [];
  const baseEmissive = new Map<THREE.MeshToonMaterial, number>();

  const registerMat = (mat: THREE.MeshToonMaterial): THREE.MeshToonMaterial => {
    flashMaterials.push(mat);
    baseEmissive.set(mat, mat.emissiveIntensity);
    return mat;
  };

  const skinMat = registerMat(makeCelMat(textures, palette.skin));
  const hairMat = registerMat(makeCelMat(textures, palette.hair));
  const primaryMat = registerMat(makeCelMat(textures, palette.primary));
  const secondaryMat = registerMat(makeCelMat(textures, palette.secondary));
  const accentMat = registerMat(makeCelMat(textures, palette.accent));
  const trimMat = registerMat(makeCelMat(textures, palette.trim));
  const darkMat = registerMat(makeCelMat(textures, '#24242C'));
  const bootMat = registerMat(
    makeCelMat(textures, fighterId === 'frieren' ? '#6B4730' : '#22202B'),
  );

  const root = new THREE.Group();
  root.name = `fighter_slot_${slot}_${fighterId}`;

  // Ground contact shadow (always pinned to y=0.02 in animator)
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.5),
    new THREE.MeshBasicMaterial({
      map: textures.blobShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    }),
  );
  contactShadow.rotation.x = -Math.PI * 0.5;
  contactShadow.position.y = 0.02;
  root.add(contactShadow);

  // Team ring (P1 cyan #38bdf8, P2 coral-amber #fb923c) — crisp silhouette read!
  const teamColor = slot === 0 ? '#38bdf8' : '#fb923c';
  const teamRing = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.74, 32),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(teamColor),
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  teamRing.rotation.x = -Math.PI * 0.5;
  teamRing.position.y = 0.035;
  root.add(teamRing);

  // Airborne foot levitation magic circle
  const flightRingMat = createMagicCircleMaterial(
    textures.magicCircleZoltraak,
    palette.vfxPrimary,
    0.0,
  );
  const flightRing = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 1.65), flightRingMat);
  flightRing.rotation.x = -Math.PI * 0.5;
  flightRing.position.y = -0.05;
  flightRing.visible = false;
  root.add(flightRing);

  // Unleash Fresnel mana spire
  const auraSpireMat = createAuraSpireMaterial(palette.auraColor);
  const auraSpire = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 0.72, 3.8, 24, 1, true),
    auraSpireMat,
  );
  auraSpire.position.y = 1.65;
  auraSpire.visible = false;
  root.add(auraSpire);

  // Conceal subtle shimmer shell
  const concealShellMat = createConcealShimmerMaterial(palette.auraColor);
  const concealShell = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.5, 1.0, 6, 12),
    concealShellMat,
  );
  concealShell.position.y = 0.9;
  concealShell.visible = false;
  root.add(concealShell);

  // Defensive Magic Hex Barrier dome/panel in front of fighter (+Z)
  const hexBarrierMat = createHexBarrierMaterial(textures.hexGrid, palette.vfxPrimary);
  const hexBarrier = new THREE.Mesh(
    new THREE.SphereGeometry(1.22, 20, 14, -Math.PI * 0.36, Math.PI * 0.72, Math.PI * 0.16, Math.PI * 0.68),
    hexBarrierMat,
  );
  hexBarrier.rotation.y = Math.PI * 0.5; // curve opens facing +Z
  hexBarrier.position.set(0, 0.98, 0.25);
  hexBarrier.visible = false;
  root.add(hexBarrier);

  // Serie Mistilziela golden mirror ring
  const mistilzielaMat = createMistilzielaMaterial('#FFD966');
  const mistilzielaRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.18, 0.085, 10, 32),
    mistilzielaMat,
  );
  mistilzielaRing.position.set(0, 1.02, 0.1);
  mistilzielaRing.visible = false;
  root.add(mistilzielaRing);

  // Sorganeil emerald bind rings
  const bindRings = new THREE.Group();
  bindRings.position.y = 0.92;
  const bindMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#52FFB8'),
    transparent: true,
    opacity: 0.9,
  });
  for (let i = 0; i < 3; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.62 + i * 0.08, 0.024, 6, 28), bindMat);
    r.rotation.x = Math.PI * 0.5 + (i - 1) * 0.25;
    r.position.y = (i - 1) * 0.28;
    bindRings.add(r);
  }
  bindRings.visible = false;
  root.add(bindRings);

  // Charge / cast muzzle magic circle
  const chargeCircleMat = createMagicCircleMaterial(
    textures.magicCircleZoltraak,
    palette.vfxPrimary,
    0.0,
  );
  const chargeCircle = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), chargeCircleMat);
  chargeCircle.position.set(0, 1.15, 1.05);
  chargeCircle.visible = false;
  root.add(chargeCircle);

  // Victory blue-moon weeds (for Frieren)
  const victoryFlowers = buildBlueMoonWeedCluster(textures);
  root.add(victoryFlowers);

  // Practice mode hurtbox debug wireframe
  const hitboxWire = new THREE.Mesh(
    new THREE.CylinderGeometry(cfg.hurtboxRadius, cfg.hurtboxRadius, rigCfg.height, 12),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(slot === 0 ? '#38bdf8' : '#fb923c'),
      wireframe: true,
      transparent: true,
      opacity: 0.55,
    }),
  );
  hitboxWire.position.y = rigCfg.height * 0.5;
  hitboxWire.visible = false;
  root.add(hitboxWire);

  // === ARTICULATED BODY HIERARCHY ===
  const bodyPivot = new THREE.Group();
  bodyPivot.scale.setScalar(heightScale);
  root.add(bodyPivot);

  const hipsY = 0.86;
  const torso = new THREE.Group();
  torso.position.y = hipsY;
  bodyPivot.add(torso);

  // Upper torso / bodice
  const torsoMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.145, 0.125, 0.38, 10),
    fighterId === 'frieren' ? primaryMat : primaryMat,
  );
  torsoMesh.position.y = 0.22;
  torsoMesh.castShadow = true;
  attachOutline(torsoMesh, outlineMaterial, 0.011);
  torso.add(torsoMesh);

  // Outfit-specific waist / shirt / brooch accents
  if (fighterId === 'frieren') {
    const stripeMat = registerMat(
      makeCelMat(textures, '#FFFFFF', { map: textures.stripeShirt }),
    );
    const shirtFront = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.132, 0.18, 10, 1, false, -0.7, 1.4), stripeMat);
    shirtFront.position.y = 0.24;
    torso.add(shirtFront);

    // Belt + gold buckle
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.02, 6, 16), darkMat);
    belt.rotation.x = Math.PI * 0.5;
    belt.position.y = 0.05;
    torso.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.03), trimMat);
    buckle.position.set(0, 0.05, 0.135);
    torso.add(buckle);

    // Flared white & gold coat skirt
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.42, 12, 1, true), primaryMat);
    skirt.material.side = THREE.DoubleSide;
    skirt.position.y = -0.14;
    skirt.castShadow = true;
    attachOutline(skirt, outlineMaterial, 0.01);
    torso.add(skirt);

    const goldHem = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.014, 6, 20), trimMat);
    goldHem.rotation.x = Math.PI * 0.5;
    goldHem.position.y = -0.34;
    torso.add(goldHem);
  } else if (fighterId === 'fern') {
    // White high-collar dress inner front
    const dressFront = new THREE.Mesh(
      new THREE.CylinderGeometry(0.149, 0.132, 0.34, 10, 1, false, -0.8, 1.6),
      secondaryMat,
    );
    dressFront.position.y = 0.22;
    torso.add(dressFront);

    // Long sleek black coat skirt
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.72, 12, 1, true), primaryMat);
    skirt.material.side = THREE.DoubleSide;
    skirt.position.y = -0.26;
    skirt.castShadow = true;
    attachOutline(skirt, outlineMaterial, 0.01);
    torso.add(skirt);

    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.045, 0.03), accentMat);
    bow.position.set(0, 0.35, 0.14);
    torso.add(bow);
  } else if (fighterId === 'aura') {
    // White short skirt + frilly rose waist cape
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.34, 12, 1, true), secondaryMat);
    skirt.material.side = THREE.DoubleSide;
    skirt.position.y = -0.1;
    attachOutline(skirt, outlineMaterial, 0.01);
    torso.add(skirt);

    const frill = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.042, 6, 14), accentMat);
    frill.rotation.x = Math.PI * 0.5;
    frill.position.y = 0.02;
    torso.add(frill);

    const clasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.038, 0), trimMat);
    clasp.position.set(0, 0.33, 0.148);
    torso.add(clasp);
  } else if (fighterId === 'ubel') {
    // Black choker + white trim straps + pleated skirt
    const choker = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.014, 6, 12), darkMat);
    choker.rotation.x = Math.PI * 0.5;
    choker.position.y = 0.42;
    torso.add(choker);

    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.032, 0.03), trimMat);
    strap.position.set(0, 0.31, 0.13);
    torso.add(strap);

    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.34, 10, 1, true), secondaryMat);
    skirt.material.side = THREE.DoubleSide;
    skirt.position.y = -0.1;
    attachOutline(skirt, outlineMaterial, 0.01);
    torso.add(skirt);
  } else {
    // Serie: loose white tunic w/ emerald brooch + white shorts
    const brooch = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), accentMat);
    brooch.position.set(0, 0.32, 0.148);
    torso.add(brooch);

    const tunicHem = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.28, 12, 1, true), primaryMat);
    tunicHem.material.side = THREE.DoubleSide;
    tunicHem.position.y = -0.05;
    attachOutline(tunicHem, outlineMaterial, 0.009);
    torso.add(tunicHem);
  }

  // Flowing shoulder cape / cloak pivot
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 0.4, -0.09);
  torso.add(capePivot);

  const capeLen = rigCfg.capeLength;
  const capeColorMat =
    fighterId === 'serie'
      ? secondaryMat
      : fighterId === 'aura'
        ? accentMat
        : primaryMat;
  const capeShape = new THREE.PlaneGeometry(fighterId === 'fern' ? 0.58 : 0.48, capeLen, 2, 4);
  capeShape.translate(0, -capeLen * 0.5, 0);
  // Subtle curve backward
  const capeMesh = new THREE.Mesh(capeShape, capeColorMat);
  capeMesh.material.side = THREE.DoubleSide;
  capeMesh.rotation.x = 0.2;
  capeMesh.castShadow = true;
  attachOutline(capeMesh, outlineMaterial, 0.008);
  capePivot.add(capeMesh);

  if (fighterId === 'frieren' || fighterId === 'serie') {
    // Shoulder clasps & crimson/emerald gems or fur collar
    const collarRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.18, fighterId === 'serie' ? 0.048 : 0.025, 8, 16, Math.PI * 1.45),
      fighterId === 'serie' ? primaryMat : trimMat,
    );
    collarRing.rotation.x = Math.PI * 0.5;
    collarRing.rotation.z = Math.PI * 0.78;
    collarRing.position.set(0, 0.01, 0.05);
    capePivot.add(collarRing);

    if (fighterId === 'frieren') {
      const gemMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#B92A38') });
      for (const s of [-1, 1]) {
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.026, 0), gemMat);
        gem.position.set(s * 0.17, 0.01, 0.16);
        capePivot.add(gem);
      }
    }
  }

  // Legs (articulated hip pivots)
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.095, 0.02, 0);
    const thighMat =
      fighterId === 'frieren'
        ? darkMat
        : rigCfg.barefoot
          ? skinMat
          : fighterId === 'aura' || fighterId === 'ubel'
            ? skinMat
            : darkMat;
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.44, 8), thighMat);
    thigh.position.y = -0.22;
    thigh.castShadow = true;
    attachOutline(thigh, outlineMaterial, 0.008);
    legPivot.add(thigh);

    const shinMat = rigCfg.barefoot ? skinMat : bootMat;
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.04, 0.4, 8), shinMat);
    shin.position.y = -0.6;
    shin.castShadow = true;
    attachOutline(shin, outlineMaterial, 0.008);
    legPivot.add(shin);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.075, 0.165), rigCfg.barefoot ? skinMat : bootMat);
    foot.position.set(0, -0.81, 0.035);
    attachOutline(foot, outlineMaterial, 0.006);
    legPivot.add(foot);

    if (rigCfg.barefoot) {
      // Serie's golden ankle bangles
      const bangle = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.009, 6, 12), trimMat);
      bangle.rotation.x = Math.PI * 0.5;
      bangle.position.y = -0.75;
      legPivot.add(bangle);
    }
    torso.add(legPivot);
    return legPivot;
  };
  const leftLegPivot = makeLeg(-1);
  const rightLegPivot = makeLeg(1);

  // Arms
  const makeArm = (side: -1 | 1): THREE.Group => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * (rigCfg.shoulderWidth * 0.56), 0.36, 0);
    const sleeveMat =
      fighterId === 'aura'
        ? darkMat
        : fighterId === 'ubel'
          ? skinMat
          : primaryMat;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.038, 0.28, 8), sleeveMat);
    upper.position.y = -0.14;
    upper.castShadow = true;
    attachOutline(upper, outlineMaterial, 0.007);
    armPivot.add(upper);

    const handMat = fighterId === 'aura' ? darkMat : skinMat;
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.26, 8), handMat);
    lower.position.y = -0.37;
    attachOutline(lower, outlineMaterial, 0.006);
    armPivot.add(lower);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), handMat);
    hand.position.y = -0.5;
    armPivot.add(hand);

    torso.add(armPivot);
    return armPivot;
  };
  const leftArmPivot = makeArm(-1);
  const rightArmPivot = makeArm(1);

  // === HEAD, ANIME FACE, EARS/HORNS & DISTINCT HAIRSTYLES ===
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.45, 0);
  headPivot.scale.setScalar(rigCfg.headScale);
  torso.add(headPivot);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.08, 8), skinMat);
  neck.position.y = 0.03;
  headPivot.add(neck);

  const faceSharp = fighterId === 'ubel' || fighterId === 'aura';
  const faceMat = registerMat(
    makeCelMat(textures, '#FFFFFF', {
      map: textures.getFaceTexture(palette.eyes, palette.skin, faceSharp),
    }),
  );
  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 14), faceMat);
  headMesh.position.y = 0.19;
  // Rotate so UV u=0.5 faces +Z directly toward camera/opponent
  headMesh.rotation.y = -Math.PI * 0.5;
  headMesh.castShadow = true;
  attachOutline(headMesh, outlineMaterial, 0.01);
  headPivot.add(headMesh);

  // Hair crown cap
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.178, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat,
  );
  hairCap.position.set(0, 0.2, -0.01);
  hairCap.rotation.x = -0.18;
  attachOutline(hairCap, outlineMaterial, 0.009);
  headPivot.add(hairCap);

  // Soft front bangs
  const bangMat = hairMat;
  for (let i = -2; i <= 2; i++) {
    const bang = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.16, 5), bangMat);
    bang.rotation.x = Math.PI + 0.15;
    bang.rotation.z = i * 0.12;
    bang.position.set(i * 0.055, 0.275, 0.135 - Math.abs(i) * 0.02);
    headPivot.add(bang);
  }

  // Ears / Demon Horns
  if (rigCfg.earStyle === 'elf') {
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.18, 5), skinMat);
      ear.position.set(s * 0.185, 0.195, -0.01);
      ear.rotation.z = -s * (Math.PI * 0.48);
      ear.rotation.y = -s * 0.28;
      attachOutline(ear, outlineMaterial, 0.006);
      headPivot.add(ear);
    }
  } else if (rigCfg.earStyle === 'demon_horns') {
    // Aura's curving dark/ivory demon horns
    const hornMat = registerMat(makeCelMat(textures, '#3A2A3B'));
    for (const s of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.1, 0.31, 0.02),
        new THREE.Vector3(s * 0.22, 0.44, -0.02),
        new THREE.Vector3(s * 0.26, 0.62, -0.09),
        new THREE.Vector3(s * 0.18, 0.72, -0.14),
      ]);
      const horn = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.028, 6, false), hornMat);
      attachOutline(horn, outlineMaterial, 0.006);
      headPivot.add(horn);
    }
  }

  // Signature Hairstyles (spring-swayed pivots!)
  const hairSwayPivots: THREE.Group[] = [];
  if (rigCfg.hairStyle === 'twin_tails') {
    // Frieren's iconic high silver twin-tails
    for (const s of [-1, 1]) {
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.012, 6, 10), trimMat);
      tie.position.set(s * 0.18, 0.28, -0.04);
      tie.rotation.y = Math.PI * 0.5;
      headPivot.add(tie);

      const tailPivot = new THREE.Group();
      tailPivot.position.set(s * 0.19, 0.28, -0.05);
      const tailMain = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.72, 7), hairMat);
      tailMain.rotation.x = Math.PI - 0.18;
      tailMain.rotation.z = s * 0.22;
      tailMain.position.set(s * 0.09, -0.32, -0.06);
      attachOutline(tailMain, outlineMaterial, 0.009);
      tailPivot.add(tailMain);
      headPivot.add(tailPivot);
      hairSwayPivots.push(tailPivot);
    }
  } else if (rigCfg.hairStyle === 'long_straight') {
    // Fern's long flowing violet hair + silver butterfly hair clip
    const backPivot = new THREE.Group();
    backPivot.position.set(0, 0.24, -0.12);
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.78, 0.11), hairMat);
    sheet.position.y = -0.38;
    attachOutline(sheet, outlineMaterial, 0.009);
    backPivot.add(sheet);
    headPivot.add(backPivot);
    hairSwayPivots.push(backPivot);

    // Silver butterfly clip!
    const clipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#DCE4F0') });
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.CircleGeometry(0.03, 6), clipMat);
      wing.position.set(-0.145 + s * 0.022, 0.26, 0.125);
      wing.rotation.z = s * 0.4;
      headPivot.add(wing);
    }
  } else if (rigCfg.hairStyle === 'triple_braids') {
    // Aura's 3 shoulder braids
    for (const bx of [-0.14, 0, 0.14]) {
      const bPivot = new THREE.Group();
      bPivot.position.set(bx, 0.22, bx === 0 ? -0.14 : -0.06);
      const braid = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.56, 7), hairMat);
      braid.rotation.x = Math.PI;
      braid.position.y = -0.26;
      attachOutline(braid, outlineMaterial, 0.007);
      bPivot.add(braid);
      headPivot.add(bPivot);
      hairSwayPivots.push(bPivot);
    }
  } else if (rigCfg.hairStyle === 'side_ponytail') {
    // Übel's thick dark green side ponytail
    const pPivot = new THREE.Group();
    pPivot.position.set(0.16, 0.24, -0.08);
    const pony = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.62, 7), hairMat);
    pony.rotation.x = Math.PI - 0.15;
    pony.rotation.z = 0.28;
    pony.position.set(0.09, -0.28, -0.04);
    attachOutline(pony, outlineMaterial, 0.008);
    pPivot.add(pony);
    headPivot.add(pPivot);
    hairSwayPivots.push(pPivot);
  } else {
    // Serie's flowing golden locks
    const backPivot = new THREE.Group();
    backPivot.position.set(0, 0.22, -0.12);
    for (const lx of [-0.12, -0.04, 0.04, 0.12]) {
      const lock = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.72, 6), hairMat);
      lock.rotation.x = Math.PI;
      lock.position.set(lx, -0.34, lx === -0.12 || lx === 0.12 ? 0.04 : 0);
      attachOutline(lock, outlineMaterial, 0.007);
      backPivot.add(lock);
    }
    headPivot.add(backPivot);
    hairSwayPivots.push(backPivot);
  }

  // === SIGNATURE WEAPON / ARTIFACT PROP ===
  const weapon = buildWeaponProp(rigCfg.weaponKey, palette, textures, outlineMaterial);
  if (weapon.mode === 'hand') {
    // Attach to right hand oriented slightly forward
    weapon.group.position.set(0, -0.46, 0.05);
    weapon.group.rotation.x = Math.PI * 0.36;
    rightArmPivot.add(weapon.group);
  } else if (weapon.mode === 'shoulder_float') {
    // Orbiting above left shoulder (Aura's Scales of Obedience)
    weapon.group.position.set(-0.56, 0.72, 0.14);
    torso.add(weapon.group);
  } else {
    // Serie's Living Grimoire Rune Rings behind torso
    weapon.group.position.set(0, 0.28, 0);
    torso.add(weapon.group);
  }

  const tmpMuzzle = new THREE.Vector3();

  const handle: MageRigHandle = {
    fighterId,
    slot,
    isMirror,
    palette,
    root,
    bodyPivot,
    torso,
    headPivot,
    capePivot,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    hairSwayPivots,
    weapon,
    contactShadow,
    teamRing,
    flightRing,
    flightRingMat,
    auraSpire,
    auraSpireMat,
    concealShell,
    concealShellMat,
    hexBarrier,
    hexBarrierMat,
    mistilzielaRing,
    mistilzielaMat,
    bindRings,
    chargeCircle,
    chargeCircleMat,
    victoryFlowers,
    hitboxWire,
    flashMaterials,
    baseEmissive,
    outlineMaterial,
    height: rigCfg.height,
    hitFlashTimer: 0,
    barrierHitTimer: 0,
    triggerHitFlash() {
      handle.hitFlashTimer = 0.14;
    },
    triggerBarrierRipple(uvX = 0.5, uvY = 0.5) {
      handle.barrierHitTimer = 0.36;
      const hitUv = handle.hexBarrierMat.uniforms?.uHitUv?.value as THREE.Vector2 | undefined;
      if (hitUv) hitUv.set(uvX, uvY);
    },
    getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
      tmpMuzzle.copy(weapon.muzzleLocalOffset);
      weapon.group.updateWorldMatrix(true, false);
      return out.copy(tmpMuzzle).applyMatrix4(weapon.group.matrixWorld);
    },
  };

  return handle;
}
