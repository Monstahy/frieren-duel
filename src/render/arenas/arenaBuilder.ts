import * as THREE from 'three';
import { getArenaConfig } from '../../data/arenas';
import type { ArenaId } from '../../sim/types';
import { disposeObjectTree, makeCelMat } from '../materials';
import {
  createArenaBoundaryMaterial,
  createSkyGradientMaterial,
} from '../shaders/spellShaders';
import type { TextureBank } from '../textures';

export interface ArenaHandle {
  arenaId: ArenaId;
  group: THREE.Group;
  skyMat: THREE.ShaderMaterial;
  boundaryMat: THREE.ShaderMaterial;
  sunLight: THREE.DirectionalLight;
  ambientLight: THREE.AmbientLight;
  hemiLight: THREE.HemisphereLight;
  fog: THREE.Fog;
  update(time: number, dt: number, skyDimTarget: number): void;
  updatePillarOcclusion(
    camPos: THREE.Vector3,
    targetA: THREE.Vector3,
    targetB: THREE.Vector3,
    dt: number,
  ): void;
  triggerWallBouncePulse(): void;
  dispose(): void;
}

interface DriftParticleData {
  mesh: THREE.Points;
  velocities: Float32Array;
  boundsRadius: number;
  maxY: number;
  swaySpeed: number;
}

function buildAmbientParticles(
  count: number,
  colorA: string,
  colorB: string,
  radius: number,
  maxY: number,
  size: number,
  texture: THREE.Texture,
  swaySpeed: number,
): DriftParticleData {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const cA = new THREE.Color(colorA);
  const cB = new THREE.Color(colorB);
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    positions[i * 3 + 0] = Math.cos(a) * r;
    positions[i * 3 + 1] = 0.4 + Math.random() * maxY;
    positions[i * 3 + 2] = Math.sin(a) * r;

    velocities[i * 3 + 0] = (Math.random() - 0.5) * 0.55;
    velocities[i * 3 + 1] = swaySpeed > 0.8 ? -0.35 - Math.random() * 0.45 : (Math.random() - 0.3) * 0.25;
    velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.55;

    tmp.copy(Math.random() > 0.45 ? cA : cB);
    colors[i * 3 + 0] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size,
    map: texture,
    vertexColors: true,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const mesh = new THREE.Points(geo, mat);
  return { mesh, velocities, boundsRadius: radius, maxY, swaySpeed };
}

function updateDriftParticles(data: DriftParticleData, time: number, dt: number): void {
  const posAttr = data.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const count = posAttr.count;
  for (let i = 0; i < count; i++) {
    let x = posAttr.getX(i) + (data.velocities[i * 3 + 0] ?? 0) * dt + Math.sin(time * data.swaySpeed + i) * 0.22 * dt;
    let y = posAttr.getY(i) + (data.velocities[i * 3 + 1] ?? 0) * dt;
    let z = posAttr.getZ(i) + (data.velocities[i * 3 + 2] ?? 0) * dt + Math.cos(time * data.swaySpeed + i * 0.7) * 0.22 * dt;

    if (y < 0.2) y = data.maxY;
    if (y > data.maxY + 1.0) y = 0.4;
    if (x * x + z * z > data.boundsRadius * data.boundsRadius) {
      x *= -0.9;
      z *= -0.9;
    }
    posAttr.setXYZ(i, x, y, z);
  }
  posAttr.needsUpdate = true;
}

export function buildArena(
  arenaId: ArenaId,
  textures: TextureBank,
  ambientCount: number,
  castShadows: boolean,
  shadowMapSize: number,
): ArenaHandle {
  const cfg = getArenaConfig(arenaId);
  const pal = cfg.palette;
  const group = new THREE.Group();
  group.name = `arena_${arenaId}`;

  // Atmospheric Sky Dome
  const skyMat = createSkyGradientMaterial(pal.skyTop, pal.skyHorizon, pal.sunLight);
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(125, 24, 16), skyMat);
  group.add(skyDome);

  // Fog
  const fog = new THREE.Fog(pal.fog, pal.fogNear, pal.fogFar);

  // Lighting rig
  const ambientLight = new THREE.AmbientLight(pal.ambientLight, pal.ambientIntensity);
  group.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight(pal.skyTop, pal.ground, 0.48);
  group.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(pal.sunLight, pal.sunIntensity);
  sunLight.position.set(18, 28, -22);
  if (castShadows && shadowMapSize > 0) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 90;
    const d = cfg.radius + 6;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0008;
  }
  group.add(sunLight);

  // Subtle rim back-light for crisp anime separation
  const rimLight = new THREE.DirectionalLight(pal.accent, 0.55);
  rimLight.position.set(-16, 12, 20);
  group.add(rimLight);

  // Ground Plane (arena floor with outer extended skirt)
  const floorTex =
    arenaId === 'sanctuary'
      ? textures.grassFloor
      : arenaId === 'dungeon'
        ? textures.marbleFloor
        : textures.cobbleFloor;
  const floorMat = makeCelMat(textures, '#FFFFFF', { map: floorTex });
  const floorMesh = new THREE.Mesh(new THREE.CircleGeometry(cfg.radius + 36, 48), floorMat);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.receiveShadow = castShadows;
  group.add(floorMesh);

  // Central decorative arena rune ring inlay (helps visual spacing & depth!)
  const centerRing = new THREE.Mesh(
    new THREE.RingGeometry(cfg.radius * 0.42, cfg.radius * 0.445, 48),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(pal.accent),
      transparent: true,
      opacity: arenaId === 'sanctuary' ? 0.25 : 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  centerRing.rotation.x = -Math.PI * 0.5;
  centerRing.position.y = 0.015;
  group.add(centerRing);

  const outerRim = new THREE.Mesh(
    new THREE.RingGeometry(cfg.radius - 0.3, cfg.radius + 0.35, 64),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(pal.accent),
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  outerRim.rotation.x = -Math.PI * 0.5;
  outerRim.position.y = 0.018;
  group.add(outerRim);

  // Translucent outer rune boundary dome wall (visualizes wall-bounce radius!)
  const boundaryMat = createArenaBoundaryMaterial(pal.accent);
  const boundaryWall = new THREE.Mesh(
    new THREE.CylinderGeometry(cfg.radius, cfg.radius, cfg.ceilingHeight, 48, 1, true),
    boundaryMat,
  );
  boundaryWall.position.y = cfg.ceilingHeight * 0.5;
  group.add(boundaryWall);

  // === BUILD SOLID COLLISION PILLARS EXACTLY FROM ARENA_CONFIG.pillars ===
  interface PillarOccluder {
    group: THREE.Group;
    x: number;
    z: number;
    radius: number;
    height: number;
    materials: Array<{ mat: THREE.Material; baseOpacity: number }>;
    fade: number;
  }

  const pillarOccluders: PillarOccluder[] = [];
  const registerPillar = (
    pGroup: THREE.Group,
    x: number,
    z: number,
    radius: number,
    height: number,
  ): void => {
    const mats: Array<{ mat: THREE.Material; baseOpacity: number }> = [];
    const clonedMap = new Map<THREE.Material, THREE.Material>();
    pGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const orig = obj.material as THREE.Material;
      let cloned = clonedMap.get(orig);
      if (!cloned) {
        cloned = orig.clone();
        clonedMap.set(orig, cloned);
        mats.push({ mat: cloned, baseOpacity: cloned.opacity });
      }
      obj.material = cloned;
    });
    pillarOccluders.push({ group: pGroup, x, z, radius, height, materials: mats, fade: 1 });
  };

  const rotatingRings: THREE.Object3D[] = [];
  const flickeringFlames: THREE.Mesh[] = [];
  const mistCards: THREE.Mesh[] = [];
  let driftData: DriftParticleData | null = null;

  if (arenaId === 'sanctuary') {
    const pillarMat = makeCelMat(textures, pal.stone, { map: textures.stonePillar });
    const darkStoneMat = makeCelMat(textures, pal.stoneDark);

    for (const p of cfg.pillars) {
      const pGroup = new THREE.Group();
      pGroup.position.set(p.x, 0, p.z);

      // Base plinth
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius * 1.12, p.radius * 1.2, 0.65, 12),
        darkStoneMat,
      );
      plinth.position.y = 0.325;
      plinth.castShadow = castShadows;
      plinth.receiveShadow = castShadows;
      pGroup.add(plinth);

      // Fluted main shaft (matches exact collision radius & height!)
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius * 0.94, p.radius, p.height - 0.5, 16),
        pillarMat,
      );
      shaft.position.y = (p.height - 0.5) * 0.5 + 0.5;
      shaft.castShadow = castShadows;
      shaft.receiveShadow = castShadows;
      pGroup.add(shaft);

      // Broken top capital cap
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius * 1.1, p.radius * 0.96, 0.45, 10),
        pillarMat,
      );
      cap.position.y = p.height - 0.22;
      cap.rotation.z = (p.x > 0 ? 1 : -1) * 0.06;
      cap.castShadow = castShadows;
      pGroup.add(cap);

      registerPillar(pGroup, p.x, p.z, p.radius, p.height);
      group.add(pGroup);
    }

    // Broken classical archways outside boundary for iconic landmark silhouettes
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      const dist = cfg.radius + 7;
      const archX = Math.cos(a) * dist;
      const archZ = Math.sin(a) * dist;
      const arch = new THREE.Group();
      arch.position.set(archX, 0, archZ);
      arch.rotation.y = -a + Math.PI * 0.5;
      const colH = 10 + (i % 2) * 3;
      for (const s of [-1, 1]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(1.6, colH, 1.6), pillarMat);
        col.position.set(s * 3.2, colH * 0.5, 0);
        arch.add(col);
      }
      if (i % 2 === 0) {
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.5, 1.9), darkStoneMat);
        lintel.position.y = colH + 0.6;
        arch.add(lintel);
      }
      registerPillar(arch, archX, archZ, 4.2, colH + 1.5);
      group.add(arch);
    }

    // Clusters of pale blue-moon weed flowers scattered near edges
    const flowerStemMat = makeCelMat(textures, '#497A4E');
    const flowerPetalMat = makeCelMat(textures, '#7EC8FF', {
      emissive: '#58AEFF',
      emissiveIntensity: 0.2,
    });
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2 + (i % 3) * 0.14;
      const r = 17 + (i % 5) * 2.2;
      const tuft = new THREE.Group();
      tuft.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.45, 5), flowerStemMat);
      stem.position.y = 0.22;
      tuft.add(stem);
      const bloom = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), flowerPetalMat);
      bloom.position.y = 0.46;
      tuft.add(bloom);
      group.add(tuft);
    }

    // Angled golden sun-shaft planes
    const shaftMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FFF0C8'),
      transparent: true,
      opacity: 0.075,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 4; i++) {
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 28), shaftMat);
      beam.position.set(-14 + i * 9.5, 11, -8 + (i % 2) * 14);
      beam.rotation.z = -0.35;
      beam.rotation.y = 0.4;
      group.add(beam);
    }

    driftData = buildAmbientParticles(
      ambientCount,
      '#6EC6FF',
      '#FFFFFF',
      cfg.radius + 4,
      11,
      0.34,
      textures.petal,
      1.1,
    );
    group.add(driftData.mesh);
  } else if (arenaId === 'dungeon') {
    const obeliskMat = makeCelMat(textures, pal.stone, {
      map: textures.obsidianRune,
      emissive: '#12334D',
      emissiveIntensity: 0.35,
    });
    const darkStoneMat = makeCelMat(textures, pal.stoneDark);
    const goldMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(pal.accent),
      transparent: true,
      opacity: 0.85,
    });

    for (const p of cfg.pillars) {
      const oGroup = new THREE.Group();
      oGroup.position.set(p.x, 0, p.z);

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius * 1.15, p.radius * 1.25, 0.7, 4),
        darkStoneMat,
      );
      base.rotation.y = Math.PI * 0.25;
      base.position.y = 0.35;
      base.castShadow = castShadows;
      base.receiveShadow = castShadows;
      oGroup.add(base);

      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius * 0.88, p.radius, p.height - 1.2, 8),
        obeliskMat,
      );
      shaft.position.y = (p.height - 1.2) * 0.5 + 0.7;
      shaft.castShadow = castShadows;
      shaft.receiveShadow = castShadows;
      oGroup.add(shaft);

      const apex = new THREE.Mesh(new THREE.ConeGeometry(p.radius * 0.9, 1.1, 4), darkStoneMat);
      apex.rotation.y = Math.PI * 0.25;
      apex.position.y = p.height - 0.1;
      oGroup.add(apex);

      const runeBand = new THREE.Mesh(new THREE.TorusGeometry(p.radius * 0.98, 0.045, 6, 16), goldMat);
      runeBand.rotation.x = Math.PI * 0.5;
      runeBand.position.y = p.height * 0.55;
      oGroup.add(runeBand);

      registerPillar(oGroup, p.x, p.z, p.radius, p.height);
      group.add(oGroup);
    }

    // Colossal overhead rotating arcane rings (y=11m)
    const ringMatA = new THREE.MeshBasicMaterial({
      map: textures.magicCircleGrand,
      color: new THREE.Color('#66E0FF'),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const overRingA = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), ringMatA);
    overRingA.rotation.x = Math.PI * 0.5;
    overRingA.position.y = 11.2;
    group.add(overRingA);
    rotatingRings.push(overRingA);

    const torusArc = new THREE.Mesh(
      new THREE.TorusGeometry(13.5, 0.18, 8, 48),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#FFAB40'),
        transparent: true,
        opacity: 0.48,
      }),
    );
    torusArc.rotation.x = Math.PI * 0.5;
    torusArc.position.y = 12.2;
    group.add(torusArc);
    rotatingRings.push(torusArc);

    // Outer chamber colonnade + warm amber torch braziers
    const flameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FFAB40'),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const dist = cfg.radius + 4;
      const colX = Math.cos(a) * dist;
      const colZ = Math.sin(a) * dist;
      const colGroup = new THREE.Group();
      const col = new THREE.Mesh(new THREE.BoxGeometry(2.4, 15, 2.4), darkStoneMat);
      col.position.set(colX, 7.5, colZ);
      col.rotation.y = -a;
      colGroup.add(col);
      registerPillar(colGroup, colX, colZ, 1.8, 15);
      group.add(colGroup);

      const brazierX = Math.cos(a) * (cfg.radius - 1.2);
      const brazierZ = Math.sin(a) * (cfg.radius - 1.2);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.25, 1.5, 6), darkStoneMat);
      stand.position.set(brazierX, 0.75, brazierZ);
      group.add(stand);

      const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), flameMat);
      flame.position.set(brazierX, 1.85, brazierZ);
      group.add(flame);
      flickeringFlames.push(flame);
    }

    driftData = buildAmbientParticles(
      ambientCount,
      '#66E0FF',
      '#FFAB40',
      cfg.radius + 2,
      11.5,
      0.26,
      textures.glowSprite,
      0.45,
    );
    group.add(driftData.mesh);
  } else {
    // Citadel — Aura's Battlefield (twilight gothic plaza!)
    const stoneMat = makeCelMat(textures, pal.stone);
    const darkMat = makeCelMat(textures, pal.stoneDark);
    const lanternMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FFC107'),
      transparent: true,
      opacity: 0.9,
    });

    for (const p of cfg.pillars) {
      const rGroup = new THREE.Group();
      rGroup.position.set(p.x, 0, p.z);

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius * 1.12, p.radius * 1.2, 0.65, 8),
        darkMat,
      );
      base.position.y = 0.325;
      base.castShadow = castShadows;
      base.receiveShadow = castShadows;
      rGroup.add(base);

      const main = new THREE.Mesh(
        new THREE.CylinderGeometry(p.radius * 0.85, p.radius, p.height - 0.8, 8),
        stoneMat,
      );
      main.position.y = (p.height - 0.8) * 0.5 + 0.5;
      main.castShadow = castShadows;
      main.receiveShadow = castShadows;
      rGroup.add(main);

      // Jagged gothic crown spires
      for (let k = 0; k < 3; k++) {
        const ka = (k / 3) * Math.PI * 2;
        const shard = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.35 + k * 0.25, 4), stoneMat);
        shard.position.set(
          Math.cos(ka) * (p.radius * 0.5),
          p.height - 0.25,
          Math.sin(ka) * (p.radius * 0.5),
        );
        rGroup.add(shard);
      }
      registerPillar(rGroup, p.x, p.z, p.radius, p.height);
      group.add(rGroup);
    }

    // Distant gothic cathedral spires & silhouetted floating swords outside boundary
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.15;
      const dist = cfg.radius + 9 + (i % 2) * 5;
      const spireH = 14 + (i % 3) * 6;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(2.4, spireH, 4), darkMat);
      spire.position.set(Math.cos(a) * dist, spireH * 0.5, Math.sin(a) * dist);
      group.add(spire);
    }

    const swordMat = makeCelMat(textures, '#3D344A');
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const dist = cfg.radius + 3.2;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.8, 0.08), swordMat);
      blade.position.set(Math.cos(a) * dist, 1.5, Math.sin(a) * dist);
      blade.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.22;
      blade.rotation.y = -a;
      group.add(blade);

      if (i % 2 === 0) {
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), lanternMat);
        orb.position.set(
          Math.cos(a) * (cfg.radius - 0.6),
          2.6 + (i % 3) * 0.5,
          Math.sin(a) * (cfg.radius - 0.6),
        );
        group.add(orb);
        flickeringFlames.push(orb);
      }
    }

    // Low drifting violet mist cards
    const mistMat = new THREE.MeshBasicMaterial({
      map: textures.glowSprite,
      color: new THREE.Color('#8E52A8'),
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = 10 + (i % 3) * 7.5;
      const card = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), mistMat);
      card.rotation.x = -Math.PI * 0.5;
      card.position.set(Math.cos(a) * r, 0.25 + (i % 2) * 0.22, Math.sin(a) * r);
      group.add(card);
      mistCards.push(card);
    }

    driftData = buildAmbientParticles(
      ambientCount,
      '#D968A3',
      '#FFC107',
      cfg.radius + 3,
      11,
      0.3,
      textures.glowSprite,
      0.65,
    );
    group.add(driftData.mesh);
  }

  let wallBouncePulse = 0;
  let currentDim = 1.0;

  return {
    arenaId,
    group,
    skyMat,
    boundaryMat,
    sunLight,
    ambientLight,
    hemiLight,
    fog,
    update(time: number, dt: number, skyDimTarget: number) {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      currentDim += (skyDimTarget - currentDim) * Math.min(1, safeDt * 6);
      if (skyMat.uniforms?.uDim) skyMat.uniforms.uDim.value = currentDim;

      if (boundaryMat.uniforms?.uTime) boundaryMat.uniforms.uTime.value = time;
      if (wallBouncePulse > 0) {
        wallBouncePulse = Math.max(0, wallBouncePulse - safeDt * 2.2);
      }
      if (boundaryMat.uniforms?.uPulse) boundaryMat.uniforms.uPulse.value = wallBouncePulse;

      for (let i = 0; i < rotatingRings.length; i++) {
        const ring = rotatingRings[i];
        if (!ring) continue;
        ring.rotation.z = time * (i % 2 === 0 ? 0.14 : -0.2);
      }
      for (let i = 0; i < flickeringFlames.length; i++) {
        const f = flickeringFlames[i];
        if (!f) continue;
        const s = 0.88 + Math.sin(time * 9 + i * 2.3) * 0.18;
        f.scale.set(s, s * 1.15, s);
      }
      for (let i = 0; i < mistCards.length; i++) {
        const m = mistCards[i];
        if (!m) continue;
        m.rotation.z = time * (i % 2 === 0 ? 0.06 : -0.05);
      }
      if (driftData) updateDriftParticles(driftData, time, safeDt);
    },
    updatePillarOcclusion(
      camPos: THREE.Vector3,
      targetA: THREE.Vector3,
      targetB: THREE.Vector3,
      dt: number,
    ) {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      const midX = (targetA.x + targetB.x) * 0.5;
      const midZ = (targetA.z + targetB.z) * 0.5;

      const segmentHitsCircle = (
        ax: number,
        az: number,
        bx: number,
        bz: number,
        cx: number,
        cz: number,
        r: number,
      ): boolean => {
        const dx = bx - ax;
        const dz = bz - az;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1e-6) {
          const ex = cx - ax;
          const ez = cz - az;
          return ex * ex + ez * ez <= r * r;
        }
        let t = ((cx - ax) * dx + (cz - az) * dz) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const px = ax + dx * t;
        const pz = az + dz * t;
        const ex = cx - px;
        const ez = cz - pz;
        return ex * ex + ez * ez <= r * r;
      };

      const fadeStep = Math.min(1, safeDt * 12);

      for (let i = 0; i < pillarOccluders.length; i++) {
        const p = pillarOccluders[i]!;
        const dxCam = camPos.x - p.x;
        const dzCam = camPos.z - p.z;
        const nearCam = dxCam * dxCam + dzCam * dzCam < (p.radius + 3.2) * (p.radius + 3.2);
        const blocksRadius = p.radius + 1.15;

        const occluded =
          nearCam ||
          segmentHitsCircle(camPos.x, camPos.z, targetA.x, targetA.z, p.x, p.z, blocksRadius) ||
          segmentHitsCircle(camPos.x, camPos.z, targetB.x, targetB.z, p.x, p.z, blocksRadius) ||
          segmentHitsCircle(camPos.x, camPos.z, midX, midZ, p.x, p.z, blocksRadius);

        const targetFade = occluded ? 0 : 1;
        p.fade += (targetFade - p.fade) * fadeStep;
        if (Math.abs(targetFade - p.fade) < 0.01) {
          p.fade = targetFade;
        }

        const isVisible = p.fade > 0.04;
        p.group.visible = isVisible;
        if (isVisible) {
          const isOpaque = p.fade >= 0.99;
          for (let j = 0; j < p.materials.length; j++) {
            const entry = p.materials[j]!;
            const nextOpacity = entry.baseOpacity * p.fade;
            const wantTransparent = !isOpaque || entry.baseOpacity < 1;
            if (entry.mat.transparent !== wantTransparent) {
              entry.mat.transparent = wantTransparent;
              entry.mat.needsUpdate = true;
            }
            entry.mat.depthWrite = isOpaque && entry.baseOpacity >= 1;
            entry.mat.opacity = nextOpacity;
          }
        }
      }
    },
    triggerWallBouncePulse() {
      wallBouncePulse = 1.0;
    },
    dispose() {
      disposeObjectTree(group);
    },
  };
}
