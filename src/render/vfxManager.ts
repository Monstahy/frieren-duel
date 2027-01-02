import * as THREE from 'three';
import type { SimEvent } from '../contracts';
import type { SimState, SpellInstance } from '../sim/types';
import { disposeObjectTree } from './materials';
import {
  createMistilzielaMaterial,
  createSlashWaveMaterial,
  createVollzanbelMaterial,
} from './shaders/spellShaders';
import {
  createMagicCircleMaterial,
  createZoltraakBeamMaterial,
} from './shaders/zoltraakShader';
import type { TextureBank } from './textures';

interface BurstParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
}

interface ScorchDecal {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  active: boolean;
}

interface SpellVisual {
  uid: number;
  kind: SpellInstance['kind'];
  group: THREE.Group;
  materials: THREE.ShaderMaterial[];
  coreMesh?: THREE.Mesh;
  circleMesh?: THREE.Mesh;
  tipGlow?: THREE.Sprite;
  lastSeenTick: number;
}

export interface VFXManager {
  group: THREE.Group;
  sync(
    state: SimState,
    events: readonly SimEvent[],
    time: number,
    dt: number,
    particleScale: number,
    showHitboxes: boolean,
  ): void;
  clearTransient(): void;
  dispose(): void;
}

const UP_VEC = new THREE.Vector3(0, 1, 0);
const TMP_DIR = new THREE.Vector3();
const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_REFLECT_GOLD = new THREE.Color('#FFF3B0');

function buildLightningGeometry(
  top: THREE.Vector3,
  bottom: THREE.Vector3,
  seed: number,
  segments = 12,
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = new THREE.Vector3().lerpVectors(top, bottom, t);
    if (i > 0 && i < segments) {
      const env = Math.sin(t * Math.PI);
      const jitter = Math.sin(seed * 21.7 + i * 11.3) * (1.15 * env + 0.25);
      const jitterZ = Math.cos(seed * 17.9 + i * 8.9) * (1.15 * env + 0.25);
      p.x += jitter;
      p.z += jitterZ;
    }
    pts.push(p);
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

export function createVFXManager(textures: TextureBank): VFXManager {
  const group = new THREE.Group();
  group.name = 'vfx_root';

  const spellVisuals = new Map<number, SpellVisual>();
  const pendingVisuals = new Map<number, THREE.Mesh>();
  const afterimageMeshes: THREE.Mesh[] = [];
  const hitboxWires = new Map<number, THREE.Mesh>();

  // Shared geometries to minimize allocations & draw overhead
  const beamCylGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
  beamCylGeo.translate(0, 0.5, 0); // origin at base, extends along +Y
  const beamCoreGeo = new THREE.CylinderGeometry(0.45, 0.45, 1, 8, 1, true);
  beamCoreGeo.translate(0, 0.5, 0);
  const boltGeo = new THREE.CapsuleGeometry(1, 2.2, 4, 8);
  const sphereGeo = new THREE.SphereGeometry(1, 14, 10);
  const coneGeo = new THREE.ConeGeometry(1, 1, 16, 1, true);
  coneGeo.translate(0, -0.5, 0);
  coneGeo.rotateX(Math.PI); // apex at origin, widens along +Y
  const circleGeo = new THREE.PlaneGeometry(1, 1);
  const ringGeo = new THREE.RingGeometry(0.75, 1.0, 28);
  const slashGeo = new THREE.CylinderGeometry(1, 1, 0.35, 16, 1, true, -Math.PI * 0.38, Math.PI * 0.76);
  const afterimageGeo = new THREE.CapsuleGeometry(0.36, 1.0, 4, 8);

  // Beam Clash Central Sphere + Arcs
  const clashGroup = new THREE.Group();
  clashGroup.visible = false;
  const clashCore = new THREE.Mesh(
    sphereGeo,
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#FFFFFF') }),
  );
  const clashOuter = new THREE.Mesh(
    sphereGeo,
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#8CE6FF'),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  clashOuter.scale.setScalar(1.65);
  const clashSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glowSprite,
      color: new THREE.Color('#D8F7FF'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  clashSprite.scale.set(5.5, 5.5, 1);
  const clashRing = new THREE.Mesh(circleGeo, createMagicCircleMaterial(textures.magicCircleGrand, '#B8F2FF', 0.85));
  clashRing.scale.setScalar(3.6);
  clashGroup.add(clashCore, clashOuter, clashSprite, clashRing);
  group.add(clashGroup);

  // === POOLED BURST PARTICLES (single Points draw call!) ===
  const MAX_PARTICLES = 720;
  const pPool: BurstParticle[] = [];
  for (let i = 0; i < MAX_PARTICLES; i++) {
    pPool.push({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      maxAge: 0.5,
      r: 1,
      g: 1,
      b: 1,
      gravity: 0,
    });
  }
  const pPositions = new Float32Array(MAX_PARTICLES * 3);
  const pColors = new Float32Array(MAX_PARTICLES * 3);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    pPositions[i * 3 + 1] = -999;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.52,
    map: textures.glowSprite,
    vertexColors: true,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pPoints = new THREE.Points(pGeo, pMat);
  pPoints.frustumCulled = false;
  group.add(pPoints);
  let pCursor = 0;

  const spawnBurst = (
    x: number,
    y: number,
    z: number,
    colorHex: string,
    count: number,
    speed: number,
    maxAge = 0.48,
    gravity = 0,
  ) => {
    const col = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      const p = pPool[pCursor];
      pCursor = (pCursor + 1) % MAX_PARTICLES;
      if (!p) continue;
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI;
      const spd = speed * (0.4 + Math.random() * 0.8);
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(theta) * Math.cos(phi) * spd;
      p.vy = Math.sin(phi) * spd + (gravity > 0 ? 2.5 : 0.4);
      p.vz = Math.sin(theta) * Math.cos(phi) * spd;
      p.age = 0;
      p.maxAge = maxAge * (0.7 + Math.random() * 0.6);
      p.r = col.r;
      p.g = col.g;
      p.b = col.b;
      p.gravity = gravity;
    }
  };

  // === POOLED SCORCH DECALS ===
  const MAX_SCORCH = 18;
  const scorches: ScorchDecal[] = [];
  const scorchGeo = new THREE.PlaneGeometry(2.4, 2.4);
  for (let i = 0; i < MAX_SCORCH; i++) {
    const m = new THREE.Mesh(
      scorchGeo,
      new THREE.MeshBasicMaterial({
        map: textures.scorchDecal,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      }),
    );
    m.rotation.x = -Math.PI * 0.5;
    m.visible = false;
    group.add(m);
    scorches.push({ mesh: m, age: 0, maxAge: 14, active: false });
  }
  let scorchCursor = 0;

  const spawnScorch = (x: number, y: number, z: number, normalY: number, scale = 1) => {
    const d = scorches[scorchCursor];
    scorchCursor = (scorchCursor + 1) % MAX_SCORCH;
    if (!d) return;
    d.active = true;
    d.age = 0;
    d.mesh.visible = true;
    d.mesh.position.set(x, Math.max(0.025, y), z);
    d.mesh.scale.setScalar(scale);
    d.mesh.rotation.x = normalY > 0.5 ? -Math.PI * 0.5 : 0;
    d.mesh.rotation.z = Math.random() * Math.PI * 2;
    (d.mesh.material as THREE.MeshBasicMaterial).opacity = 0.78;
  };

  const buildSpellVisual = (sp: SpellInstance): SpellVisual => {
    const spGroup = new THREE.Group();
    const materials: THREE.ShaderMaterial[] = [];
    const primaryHex = sp.colorHex || '#B8F2FF';
    const accentHex = sp.accentColorHex || '#FFFFFF';
    let coreMesh: THREE.Mesh | undefined;
    let circleMesh: THREE.Mesh | undefined;
    let tipGlow: THREE.Sprite | undefined;

    if (sp.kind === 'beam' || (sp.kind === 'ultimate' && sp.spellId === 'serie_era_of_war')) {
      const beamMat = createZoltraakBeamMaterial(primaryHex, accentHex);
      materials.push(beamMat);
      const sheath = new THREE.Mesh(beamCylGeo, beamMat);
      sheath.name = 'beam_sheath';
      spGroup.add(sheath);

      const coreMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#FFFFFF'),
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      coreMesh = new THREE.Mesh(beamCoreGeo, coreMat);
      spGroup.add(coreMesh);

      const cMat = createMagicCircleMaterial(
        sp.kind === 'ultimate' ? textures.magicCircleGrand : textures.magicCircleZoltraak,
        primaryHex,
        0.92,
      );
      materials.push(cMat);
      circleMesh = new THREE.Mesh(circleGeo, cMat);
      spGroup.add(circleMesh);

      tipGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: textures.glowSprite,
          color: new THREE.Color(primaryHex),
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      spGroup.add(tipGlow);
    } else if (sp.kind === 'bolt') {
      const mat = createZoltraakBeamMaterial(primaryHex, accentHex);
      materials.push(mat);
      const bolt = new THREE.Mesh(boltGeo, mat);
      bolt.name = 'bolt_body';
      spGroup.add(bolt);

      coreMesh = new THREE.Mesh(
        sphereGeo,
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#FFFFFF') }),
      );
      coreMesh.scale.set(0.45, 0.85, 0.45);
      spGroup.add(coreMesh);

      tipGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: textures.glowSprite,
          color: new THREE.Color(primaryHex),
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      spGroup.add(tipGlow);
    } else if (sp.kind === 'cone' || sp.spellId === 'frieren_height_of_magic') {
      const mat =
        sp.spellId === 'frieren_height_of_magic'
          ? createZoltraakBeamMaterial('#E0F7FF', '#FFFFFF')
          : createVollzanbelMaterial(primaryHex, accentHex);
      materials.push(mat);
      const cone = new THREE.Mesh(coneGeo, mat);
      cone.name = 'cone_mesh';
      spGroup.add(cone);

      if (sp.spellId === 'frieren_height_of_magic') {
        const ringMat = createMistilzielaMaterial('#D6E8FF');
        materials.push(ringMat);
        circleMesh = new THREE.Mesh(ringGeo, ringMat);
        spGroup.add(circleMesh);
      }
    } else if (sp.kind === 'slash' || sp.spellId === 'ubel_imagined_severance') {
      const mat = createSlashWaveMaterial(primaryHex, accentHex);
      materials.push(mat);
      const slash = new THREE.Mesh(slashGeo, mat);
      slash.name = 'slash_mesh';
      spGroup.add(slash);

      if (sp.spellId === 'ubel_imagined_severance') {
        // Intersecting razor X-slash plane!
        const cross = new THREE.Mesh(slashGeo, mat);
        cross.rotation.z = Math.PI * 0.42;
        spGroup.add(cross);
      }
    } else if (sp.kind === 'sky_strike') {
      if (sp.warnOnly) {
        const cMat = createMagicCircleMaterial(textures.magicCircleGrand, primaryHex, 0.88);
        materials.push(cMat);
        circleMesh = new THREE.Mesh(circleGeo, cMat);
        circleMesh.rotation.x = -Math.PI * 0.5;
        spGroup.add(circleMesh);
      } else {
        const lGeo = buildLightningGeometry(
          new THREE.Vector3(0, 12.5, 0),
          new THREE.Vector3(0, 0, 0),
          sp.uid,
          9,
        );
        const lLine = new THREE.Line(
          lGeo,
          new THREE.LineBasicMaterial({ color: new THREE.Color('#FFFFFF') }),
        );
        spGroup.add(lLine);

        const sheathMat = createZoltraakBeamMaterial(primaryHex, '#FFFFFF');
        materials.push(sheathMat);
        const bolt = new THREE.Mesh(beamCylGeo, sheathMat);
        bolt.scale.set(Math.max(0.28, sp.radius * 0.32), 12.5, Math.max(0.28, sp.radius * 0.32));
        spGroup.add(bolt);

        const cMat = createMagicCircleMaterial(textures.magicCircleZoltraak, primaryHex, 0.9);
        materials.push(cMat);
        circleMesh = new THREE.Mesh(circleGeo, cMat);
        circleMesh.rotation.x = -Math.PI * 0.5;
        circleMesh.position.y = 0.06;
        spGroup.add(circleMesh);
      }
    } else if (sp.kind === 'bind_ray') {
      const mat = createZoltraakBeamMaterial(primaryHex, accentHex);
      materials.push(mat);
      const ray = new THREE.Mesh(beamCylGeo, mat);
      ray.name = 'bind_ray_mesh';
      spGroup.add(ray);

      const cMat = createMagicCircleMaterial(textures.magicCircleZoltraak, primaryHex, 0.85);
      materials.push(cMat);
      circleMesh = new THREE.Mesh(circleGeo, cMat);
      spGroup.add(circleMesh);
    } else if (sp.kind === 'scales_judge') {
      // Celestial towering golden Scales of Obedience hologram!
      const goldMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#FFD54F'),
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const cMat = createMagicCircleMaterial(textures.magicCircleGrand, '#FFD54F', 0.9);
      materials.push(cMat);
      circleMesh = new THREE.Mesh(circleGeo, cMat);
      circleMesh.rotation.x = -Math.PI * 0.5;
      circleMesh.position.y = 0.1;
      spGroup.add(circleMesh);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 6.2, 8), goldMat);
      pillar.position.y = 3.1;
      spGroup.add(pillar);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 5.4, 8), goldMat);
      bar.rotation.z = Math.PI * 0.5;
      bar.position.y = 5.4;
      spGroup.add(bar);
      for (const s of [-1, 1]) {
        const pan = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.09, 6, 18), goldMat);
        pan.rotation.x = Math.PI * 0.5;
        pan.position.set(s * 2.5, 4.1, 0);
        spGroup.add(pan);
      }
    } else if (sp.kind === 'reflect_pulse') {
      const mMat = createMistilzielaMaterial(primaryHex);
      materials.push(mMat);
      const dome = new THREE.Mesh(sphereGeo, mMat);
      dome.scale.setScalar(Math.max(1.2, sp.radius));
      spGroup.add(dome);
    } else if (sp.kind === 'shockwave') {
      const ringMat = createMistilzielaMaterial(primaryHex);
      materials.push(ringMat);
      circleMesh = new THREE.Mesh(ringGeo, ringMat);
      circleMesh.rotation.x = -Math.PI * 0.5;
      spGroup.add(circleMesh);
    } else {
      // Generic ultimate/barrage lance fallback
      const mat = createZoltraakBeamMaterial(primaryHex, accentHex);
      materials.push(mat);
      const lance = new THREE.Mesh(boltGeo, mat);
      lance.name = 'ult_lance';
      spGroup.add(lance);
      tipGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: textures.glowSprite,
          color: new THREE.Color(primaryHex),
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      spGroup.add(tipGlow);
    }

    group.add(spGroup);
    return {
      uid: sp.uid,
      kind: sp.kind,
      group: spGroup,
      materials,
      coreMesh,
      circleMesh,
      tipGlow,
      lastSeenTick: 0,
    };
  };

  return {
    group,
    sync(
      state: SimState,
      events: readonly SimEvent[],
      time: number,
      dt: number,
      particleScale: number,
      showHitboxes: boolean,
    ) {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

      // Process discrete events into pooled burst particles & scorch decals
      const scaleCount = (base: number) => Math.max(2, Math.round(base * particleScale));
      for (const ev of events) {
        switch (ev.type) {
          case 'spellCast':
            spawnBurst(ev.pos.x, ev.pos.y, ev.pos.z, ev.colorHex, scaleCount(ev.heavy ? 12 : 6), ev.heavy ? 5.5 : 3.2, 0.34);
            break;
          case 'spellHit':
            spawnBurst(ev.pos.x, ev.pos.y, ev.pos.z, ev.colorHex, scaleCount(ev.heavy ? 24 : 14), ev.heavy ? 8.5 : 5.5, 0.45);
            if (ev.heavy && ev.pos.y < 2.2) spawnScorch(ev.pos.x, 0.03, ev.pos.z, 1, 1.15);
            break;
          case 'shieldBlock':
            spawnBurst(ev.pos.x, ev.pos.y, ev.pos.z, '#8CE6FF', scaleCount(10), 4.5, 0.3);
            break;
          case 'perfectParry':
            spawnBurst(ev.pos.x, ev.pos.y, ev.pos.z, '#FFF3B0', scaleCount(22), 9.0, 0.48);
            break;
          case 'guardShatter':
            spawnBurst(ev.pos.x, ev.pos.y, ev.pos.z, '#66E0FF', scaleCount(32), 10.5, 0.72, 11.0);
            break;
          case 'pillarHit':
            spawnBurst(ev.pos.x, ev.pos.y, ev.pos.z, ev.colorHex, scaleCount(12), 5.0, 0.38, 6.0);
            spawnScorch(ev.pos.x, ev.pos.y, ev.pos.z, ev.normal.y, 0.75);
            break;
          case 'dash':
            spawnBurst(ev.pos.x, ev.pos.y + 0.8, ev.pos.z, ev.colorHex, scaleCount(8), 3.4, 0.32);
            break;
          case 'manaStanceChange':
            if (ev.to === 'unleash') {
              spawnBurst(ev.pos.x, ev.pos.y + 1.0, ev.pos.z, '#B8F2FF', scaleCount(26), 9.0, 0.58);
            }
            break;
          case 'beamClashEnd':
            spawnBurst(ev.pos.x, ev.pos.y, ev.pos.z, '#FFFFFF', scaleCount(42), 13.0, 0.75);
            spawnScorch(ev.pos.x, 0.03, ev.pos.z, 1, 1.65);
            break;
          case 'wallBounce':
            spawnBurst(ev.pos.x, ev.pos.y + 0.8, ev.pos.z, '#6EC6FF', scaleCount(18), 7.0, 0.42);
            break;
          case 'dryFizzle':
            spawnBurst(ev.pos.x, ev.pos.y + 1.0, ev.pos.z, '#8892A0', scaleCount(6), 2.2, 0.25);
            break;
          case 'auserleseTrigger':
            spawnBurst(ev.pos.x, ev.pos.y + 1.5, ev.pos.z, ev.reversal ? '#6EC6FF' : '#FFD54F', scaleCount(30), 9.0, 0.65);
            break;
          default:
            break;
        }
      }

      // === SYNC SPELL INSTANCES (Single Source of Truth!) ===
      const tick = state.tick;
      for (const sp of state.spells) {
        if (!sp.active) continue;
        let vis = spellVisuals.get(sp.uid);
        if (!vis) {
          vis = buildSpellVisual(sp);
          spellVisuals.set(sp.uid, vis);
        }
        vis.lastSeenTick = tick;

        for (const m of vis.materials) {
          if (m.uniforms?.uTime) m.uniforms.uTime.value = time;
          if (sp.reflected && m.uniforms?.uColor) {
            // Subtle white-gold shimmer tint on reflected spells
            m.uniforms.uColor.value.lerp(TMP_REFLECT_GOLD, 0.25);
          }
        }

        TMP_DIR.set(sp.dir.x, sp.dir.y, sp.dir.z);
        if (TMP_DIR.lengthSq() < 1e-6) TMP_DIR.set(0, 0, 1);
        TMP_DIR.normalize();
        TMP_QUAT.setFromUnitVectors(UP_VEC, TMP_DIR);

        if (sp.kind === 'beam') {
          const len = Math.max(0.5, sp.length);
          const rad = Math.max(0.22, sp.width * 0.42);
          vis.group.position.set(sp.origin.x, sp.origin.y, sp.origin.z);
          const sheath = vis.group.getObjectByName('beam_sheath');
          if (sheath) {
            sheath.quaternion.copy(TMP_QUAT);
            sheath.scale.set(rad, len, rad);
          }
          if (vis.coreMesh) {
            vis.coreMesh.quaternion.copy(TMP_QUAT);
            vis.coreMesh.scale.set(rad * 0.8, len, rad * 0.8);
          }
          if (vis.circleMesh) {
            vis.circleMesh.position.copy(TMP_DIR).multiplyScalar(0.35);
            vis.circleMesh.lookAt(
              sp.origin.x + TMP_DIR.x * 5,
              sp.origin.y + TMP_DIR.y * 5,
              sp.origin.z + TMP_DIR.z * 5,
            );
            vis.circleMesh.rotateZ(time * 3.0);
            const cs = Math.max(1.4, rad * 3.4);
            vis.circleMesh.scale.set(cs, cs, 1);
          }
          if (vis.tipGlow) {
            vis.tipGlow.position.copy(TMP_DIR).multiplyScalar(len);
            const gs = rad * 4.2;
            vis.tipGlow.scale.set(gs, gs, 1);
          }
        } else if (sp.kind === 'bolt') {
          vis.group.position.set(sp.pos.x, sp.pos.y, sp.pos.z);
          vis.group.quaternion.copy(TMP_QUAT);
          const rad = Math.max(0.22, sp.radius * 0.55);
          const body = vis.group.getObjectByName('bolt_body');
          if (body) body.scale.set(rad, rad * 1.15, rad);
          if (vis.coreMesh) vis.coreMesh.scale.set(rad * 0.65, rad * 1.35, rad * 0.65);
          if (vis.tipGlow) vis.tipGlow.scale.set(rad * 4.6, rad * 4.6, 1);
        } else if (sp.kind === 'cone' || sp.spellId === 'frieren_height_of_magic') {
          const len = Math.max(2, sp.length || sp.maxRange);
          const coneMesh = vis.group.getObjectByName('cone_mesh');
          vis.group.position.set(sp.origin.x, sp.origin.y, sp.origin.z);
          if (coneMesh) {
            coneMesh.quaternion.copy(TMP_QUAT);
            const r = Math.max(1.4, sp.width * 0.55);
            coneMesh.scale.set(r, len, r);
          }
          if (vis.circleMesh) {
            const p = Math.min(1, sp.age / Math.max(1, sp.maxAge));
            const s = 1.5 + p * 6.0;
            vis.circleMesh.position.copy(TMP_DIR).multiplyScalar(p * len * 0.8);
            vis.circleMesh.lookAt(
              sp.origin.x + TMP_DIR.x * 30,
              sp.origin.y + TMP_DIR.y * 30,
              sp.origin.z + TMP_DIR.z * 30,
            );
            vis.circleMesh.scale.set(s, s, 1);
          }
        } else if (sp.kind === 'slash' || sp.spellId === 'ubel_imagined_severance') {
          vis.group.position.set(sp.pos.x, sp.pos.y, sp.pos.z);
          vis.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), TMP_DIR);
          const s = Math.max(1.0, sp.width * 0.5);
          vis.group.scale.set(s, s * 0.6, s);
        } else if (sp.kind === 'sky_strike') {
          vis.group.position.set(sp.pos.x, 0.04, sp.pos.z);
          if (vis.circleMesh) {
            const s = Math.max(1.6, sp.radius * 2.1);
            vis.circleMesh.scale.set(s, s, 1);
            vis.circleMesh.rotation.z = time * 2.6;
          }
        } else if (sp.kind === 'bind_ray') {
          vis.group.position.set(sp.origin.x, sp.origin.y, sp.origin.z);
          const ray = vis.group.getObjectByName('bind_ray_mesh');
          const len = Math.max(1.0, sp.length);
          if (ray) {
            ray.quaternion.copy(TMP_QUAT);
            ray.scale.set(0.22, len, 0.22);
          }
          if (vis.circleMesh) {
            vis.circleMesh.position.copy(TMP_DIR).multiplyScalar(0.5);
            vis.circleMesh.lookAt(
              sp.origin.x + TMP_DIR.x * 10,
              sp.origin.y + TMP_DIR.y * 10,
              sp.origin.z + TMP_DIR.z * 10,
            );
            vis.circleMesh.scale.setScalar(1.8);
          }
        } else if (sp.kind === 'scales_judge') {
          vis.group.position.set(sp.pos.x, 0, sp.pos.z);
          const p = Math.min(1, sp.age / 18);
          vis.group.scale.setScalar((sp.auserleseIsUlt ? 1.5 : 0.95) * (0.4 + p * 0.6));
          if (vis.circleMesh) vis.circleMesh.rotation.z = time * 1.4;
        } else if (sp.kind === 'shockwave') {
          vis.group.position.set(sp.pos.x, Math.max(0.08, sp.pos.y), sp.pos.z);
          const p = sp.age / Math.max(1, sp.maxAge);
          const s = 0.8 + p * Math.max(3.5, sp.radius * 2.2);
          vis.group.scale.setScalar(s);
        } else if (sp.kind === 'ultimate' && sp.spellId === 'serie_era_of_war') {
          // Massive sky pillar collapsing onto target pos!
          vis.group.position.set(sp.pos.x, 0, sp.pos.z);
          const sheath = vis.group.getObjectByName('beam_sheath');
          const rad = Math.max(1.5, sp.radius * 0.72);
          if (sheath) sheath.scale.set(rad, 18, rad);
          if (vis.coreMesh) vis.coreMesh.scale.set(rad * 0.7, 18, rad * 0.7);
          if (vis.circleMesh) {
            vis.circleMesh.position.set(0, 12.2, 0);
            vis.circleMesh.rotation.x = Math.PI * 0.5;
            vis.circleMesh.rotation.z = time * 1.2;
            vis.circleMesh.scale.setScalar(rad * 3.4);
          }
          if (vis.tipGlow) {
            vis.tipGlow.position.set(0, 1.0, 0);
            vis.tipGlow.scale.set(rad * 5.0, rad * 5.0, 1);
          }
        } else {
          vis.group.position.set(sp.pos.x, sp.pos.y, sp.pos.z);
          vis.group.quaternion.copy(TMP_QUAT);
          const s = Math.max(0.32, sp.radius * 0.6);
          const lance = vis.group.getObjectByName('ult_lance');
          if (lance) lance.scale.set(s, s * 1.4, s);
          if (vis.tipGlow) vis.tipGlow.scale.set(s * 4.5, s * 4.5, 1);
        }

        // Optional Practice Hitbox Wireframe
        if (showHitboxes) {
          let hw = hitboxWires.get(sp.uid);
          if (!hw) {
            hw = new THREE.Mesh(
              sphereGeo,
              new THREE.MeshBasicMaterial({
                color: new THREE.Color('#FF4081'),
                wireframe: true,
                transparent: true,
                opacity: 0.55,
              }),
            );
            hitboxWires.set(sp.uid, hw);
            group.add(hw);
          }
          hw.visible = true;
          hw.position.set(sp.pos.x, sp.pos.y, sp.pos.z);
          hw.scale.setScalar(Math.max(0.25, sp.radius));
        }
      }

      // Prune stale spell visuals & hitboxes
      for (const [uid, vis] of spellVisuals.entries()) {
        if (vis.lastSeenTick !== tick) {
          group.remove(vis.group);
          disposeObjectTree(vis.group);
          spellVisuals.delete(uid);
        }
      }
      for (const [uid, hw] of hitboxWires.entries()) {
        if (!showHitboxes || !spellVisuals.has(uid)) {
          group.remove(hw);
          (hw.material as THREE.Material).dispose();
          hitboxWires.delete(uid);
        }
      }

      // === PENDING SKY-STRIKE WARNING RUNES ===
      const seenPending = new Set<number>();
      for (const ps of state.pendingStrikes) {
        if (!ps.active) continue;
        seenPending.add(ps.uid);
        let mesh = pendingVisuals.get(ps.uid);
        if (!mesh) {
          const mat = createMagicCircleMaterial(
            textures.magicCircleGrand,
            ps.colorHex || '#64D2FF',
            0.9,
          );
          mesh = new THREE.Mesh(circleGeo, mat);
          mesh.rotation.x = -Math.PI * 0.5;
          group.add(mesh);
          pendingVisuals.set(ps.uid, mesh);
        }
        mesh.position.set(ps.targetPos.x, 0.05, ps.targetPos.z);
        const progress = Math.min(1, ps.age / Math.max(1, ps.delayFrames));
        const s = ps.radius * (2.2 - progress * 0.4);
        mesh.scale.set(s, s, 1);
        mesh.rotation.z = time * (2.0 + progress * 5.0);
        const smat = mesh.material as THREE.ShaderMaterial;
        if (smat.uniforms?.uTime) smat.uniforms.uTime.value = time;
      }
      for (const [uid, mesh] of pendingVisuals.entries()) {
        if (!seenPending.has(uid)) {
          group.remove(mesh);
          (mesh.material as THREE.Material).dispose();
          pendingVisuals.delete(uid);
        }
      }

      // === BEAM CLASH CENTRAL SPHERE ===
      if (state.beamClash && state.beamClash.active) {
        clashGroup.visible = true;
        clashGroup.position.set(state.beamClash.pos.x, state.beamClash.pos.y, state.beamClash.pos.z);
        const pulse = 1.1 + Math.sin(time * 38) * 0.28;
        clashCore.scale.setScalar(pulse);
        clashOuter.scale.setScalar(pulse * 1.6);
        clashRing.rotation.z = time * 4.5;
        clashRing.rotation.y = Math.sin(time * 2.5) * 0.4;
      } else {
        clashGroup.visible = false;
      }

      // === AFTERIMAGE DASH GHOSTS ===
      const hints = state.afterimages;
      while (afterimageMeshes.length < hints.length) {
        const m = new THREE.Mesh(
          afterimageGeo,
          new THREE.MeshBasicMaterial({
            color: new THREE.Color('#B8F2FF'),
            transparent: true,
            opacity: 0.4,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        afterimageMeshes.push(m);
        group.add(m);
      }
      for (let i = 0; i < afterimageMeshes.length; i++) {
        const m = afterimageMeshes[i];
        const h = hints[i];
        if (!m) continue;
        if (!h) {
          m.visible = false;
          continue;
        }
        m.visible = true;
        m.position.set(h.pos.x, h.pos.y + 0.85, h.pos.z);
        m.rotation.y = h.yaw;
        const mat = m.material as THREE.MeshBasicMaterial;
        mat.color.set(h.colorHex);
        mat.opacity = Math.max(0, (1 - h.age / Math.max(1, h.maxAge)) * 0.48);
      }

      // === UPDATE POOLED BURST PARTICLES ===
      const posAttr = pGeo.getAttribute('position') as THREE.BufferAttribute;
      const colAttr = pGeo.getAttribute('color') as THREE.BufferAttribute;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = pPool[i];
        if (!p || !p.active) continue;
        p.age += safeDt;
        if (p.age >= p.maxAge) {
          p.active = false;
          posAttr.setXYZ(i, 0, -999, 0);
          continue;
        }
        p.vy -= p.gravity * safeDt;
        p.x += p.vx * safeDt;
        p.y += p.vy * safeDt;
        p.z += p.vz * safeDt;
        if (p.y < 0.04 && p.gravity > 0) {
          p.y = 0.04;
          p.vy *= -0.35;
        }
        const fade = 1 - p.age / p.maxAge;
        posAttr.setXYZ(i, p.x, p.y, p.z);
        colAttr.setXYZ(i, p.r * fade, p.g * fade, p.b * fade);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;

      // === UPDATE SCORCH DECALS ===
      for (const s of scorches) {
        if (!s.active) continue;
        s.age += safeDt;
        if (s.age >= s.maxAge) {
          s.active = false;
          s.mesh.visible = false;
        } else if (s.age > s.maxAge - 3) {
          (s.mesh.material as THREE.MeshBasicMaterial).opacity =
            0.78 * ((s.maxAge - s.age) / 3);
        }
      }

      // Suppress unused warning
      void TMP_POS;
    },
    clearTransient() {
      for (const [, vis] of spellVisuals) {
        group.remove(vis.group);
        disposeObjectTree(vis.group);
      }
      spellVisuals.clear();
      for (const [, m] of pendingVisuals) {
        group.remove(m);
        (m.material as THREE.Material).dispose();
      }
      pendingVisuals.clear();
      for (const p of pPool) p.active = false;
      const posAttr = pGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < MAX_PARTICLES; i++) posAttr.setXYZ(i, 0, -999, 0);
      posAttr.needsUpdate = true;
      for (const s of scorches) {
        s.active = false;
        s.mesh.visible = false;
      }
      clashGroup.visible = false;
    },
    dispose() {
      this.clearTransient();
      beamCylGeo.dispose();
      beamCoreGeo.dispose();
      boltGeo.dispose();
      sphereGeo.dispose();
      coneGeo.dispose();
      circleGeo.dispose();
      ringGeo.dispose();
      slashGeo.dispose();
      afterimageGeo.dispose();
      scorchGeo.dispose();
      pGeo.dispose();
      pMat.dispose();
      disposeObjectTree(group);
    },
  };
}
