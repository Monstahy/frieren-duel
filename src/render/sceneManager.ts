import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { createFightingCamera, type FightingCameraHandle } from '../camera/fightingCamera';
import type {
  CameraBasisXZ,
  QualityPreference,
  QualityTier,
  SceneAdapter,
  SceneInitResult,
  SimEvent,
  UserSettings,
} from '../contracts';
import type { ArenaId, FighterId, SimState } from '../sim/types';
import { buildArena, type ArenaHandle } from './arenas/arenaBuilder';
import { disposeObjectTree, setOutlinesVisible } from './materials';
import {
  getQualityConfig,
  probeWebGL,
  resolveQualityTier,
  type QualityConfig,
} from './quality';
import { animateMageRig } from './rigs/animator';
import { buildMageRig, type MageRigHandle } from './rigs/mageRig';
import { createTextureBank, type TextureBank } from './textures';
import { createVFXManager, type VFXManager } from './vfxManager';

export interface SceneManagerOptions {
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export function createSceneAdapter(options?: SceneManagerOptions): SceneAdapter {
  let canvas: HTMLCanvasElement | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let textures: TextureBank | null = null;
  let camHandle: FightingCameraHandle | null = null;
  let arena: ArenaHandle | null = null;
  let vfx: VFXManager | null = null;
  let rigs: [MageRigHandle | null, MageRigHandle | null] = [null, null];
  let clashPointLight: THREE.PointLight | null = null;
  let auraLights: [THREE.PointLight | null, THREE.PointLight | null] = [null, null];

  let isSoftware = false;
  let currentPref: QualityPreference = 'auto';
  let currentBloom = true;
  let qualityConfig: QualityConfig = getQualityConfig('low', false);
  let activeArenaId: ArenaId = 'sanctuary';
  let activeFighters: [FighterId, FighterId] = ['frieren', 'fern'];
  let contextLost = false;
  let elapsed = 0;
  let width = 1280;
  let height = 720;
  const targetPosA = new THREE.Vector3();
  const targetPosB = new THREE.Vector3();

  let handleContextLost: ((e: Event) => void) | null = null;
  let handleContextRestored: (() => void) | null = null;

  const rebuildComposer = () => {
    if (!renderer || !scene || !camHandle) return;
    if (composer) {
      composer.dispose();
      composer = null;
      bloomPass = null;
    }
    if (!qualityConfig.useComposer) return;

    composer = new EffectComposer(renderer);
    composer.setSize(width, height);
    composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityConfig.dprCap));
    composer.addPass(new RenderPass(scene, camHandle.camera));

    if (qualityConfig.useBloom) {
      const halfW = Math.max(1, Math.floor(width * 0.5));
      const halfH = Math.max(1, Math.floor(height * 0.5));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(halfW, halfH),
        0.22, // strength (subtle, glare-free selective glow)
        0.28, // radius (tight halo)
        0.94, // threshold (only blinding spell cores bloom)
      );
      composer.addPass(bloomPass);
    }

    composer.addPass(new OutputPass());
  };

  const applyQualitySettings = (pref: QualityPreference, bloomEnabled: boolean) => {
    const resolved: QualityTier = resolveQualityTier(pref, isSoftware);
    const nextCfg = getQualityConfig(resolved, bloomEnabled);
    const needsComposerRebuild =
      nextCfg.useComposer !== qualityConfig.useComposer ||
      nextCfg.useBloom !== qualityConfig.useBloom;
    const needsShadowChange =
      nextCfg.shadowMapSize !== qualityConfig.shadowMapSize ||
      nextCfg.shadowMapType !== qualityConfig.shadowMapType;

    currentPref = pref;
    currentBloom = bloomEnabled;
    qualityConfig = nextCfg;

    if (renderer) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityConfig.dprCap));
      renderer.shadowMap.enabled = qualityConfig.shadowMapType !== null;
      if (qualityConfig.shadowMapType !== null) {
        renderer.shadowMap.type = qualityConfig.shadowMapType;
      }
      renderer.setSize(width, height, false);
    }

    for (const r of rigs) {
      if (r) setOutlinesVisible(r.root, qualityConfig.useOutlines);
    }

    if (needsShadowChange && arena) {
      // Rebuild arena cleanly when shadow mode switches
      setArenaInternal(activeArenaId);
    }
    if (needsComposerRebuild || (qualityConfig.useComposer && !composer)) {
      rebuildComposer();
    }
  };

  const setArenaInternal = (arenaId: ArenaId) => {
    if (!scene || !textures) return;
    if (arena) {
      scene.remove(arena.group);
      arena.dispose();
      arena = null;
    }
    activeArenaId = arenaId;
    arena = buildArena(
      arenaId,
      textures,
      qualityConfig.ambientParticleCount,
      qualityConfig.shadowMapType !== null,
      qualityConfig.shadowMapSize,
    );
    scene.add(arena.group);
    scene.fog = arena.fog;
    if (vfx) vfx.clearTransient();
  };

  const setFightersInternal = (f0: FighterId, f1: FighterId) => {
    if (!scene || !textures) return;
    const isMirror = f0 === f1;
    for (let i = 0; i < 2; i++) {
      const old = rigs[i];
      if (old) {
        scene.remove(old.root);
        disposeObjectTree(old.root);
        rigs[i] = null;
      }
    }
    activeFighters = [f0, f1];
    const rig0 = buildMageRig(f0, 0, false, textures);
    const rig1 = buildMageRig(f1, 1, isMirror, textures);
    setOutlinesVisible(rig0.root, qualityConfig.useOutlines);
    setOutlinesVisible(rig1.root, qualityConfig.useOutlines);
    rigs = [rig0, rig1];
    scene.add(rig0.root, rig1.root);
  };

  return {
    init(targetCanvas: HTMLCanvasElement, settings: UserSettings): SceneInitResult {
      canvas = targetCanvas;
      const probe = probeWebGL(canvas);
      if (!probe.ok) {
        return { ok: false, reason: probe.reason };
      }

      isSoftware = probe.isSoftware;
      const initialTier = resolveQualityTier(settings.quality, isSoftware);
      currentPref = settings.quality;
      currentBloom = settings.bloomEnabled;
      qualityConfig = getQualityConfig(initialTier, settings.bloomEnabled);

      width = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
      height = Math.max(1, canvas.clientHeight || window.innerHeight || 720);

      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          context: probe.gl,
          antialias: qualityConfig.antialias,
          powerPreference: 'high-performance',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, reason: `WebGLRenderer failed to initialize: ${msg}` };
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityConfig.dprCap));
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = qualityConfig.shadowMapType !== null;
      if (qualityConfig.shadowMapType !== null) {
        renderer.shadowMap.type = qualityConfig.shadowMapType;
      }

      // Context-loss safety handlers
      handleContextLost = (e: Event) => {
        e.preventDefault();
        contextLost = true;
        options?.onContextLost?.();
      };
      handleContextRestored = () => {
        contextLost = false;
        rebuildComposer();
        options?.onContextRestored?.();
      };
      canvas.addEventListener('webglcontextlost', handleContextLost, false);
      canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

      scene = new THREE.Scene();
      textures = createTextureBank();
      camHandle = createFightingCamera(width / height);
      vfx = createVFXManager(textures);
      scene.add(vfx.group);

      // Dynamic accent point lights (disabled automatically on low tier!)
      clashPointLight = new THREE.PointLight(0xdcf7ff, 0, 22);
      clashPointLight.position.set(0, 2, 0);
      scene.add(clashPointLight);

      auraLights = [
        new THREE.PointLight(0x8ce6ff, 0, 14),
        new THREE.PointLight(0xd7aeff, 0, 14),
      ];
      if (auraLights[0]) scene.add(auraLights[0]);
      if (auraLights[1]) scene.add(auraLights[1]);

      setArenaInternal(activeArenaId);
      setFightersInternal(activeFighters[0], activeFighters[1]);
      rebuildComposer();

      return {
        ok: true,
        tier: initialTier,
        rendererInfo: probe.rendererInfo,
      };
    },

    setArena(arenaId: ArenaId): void {
      if (arena && activeArenaId === arenaId) return;
      setArenaInternal(arenaId);
    },

    setFighters(f0: FighterId, f1: FighterId): void {
      if (
        rigs[0] &&
        rigs[1] &&
        activeFighters[0] === f0 &&
        activeFighters[1] === f1
      ) {
        return;
      }
      setFightersInternal(f0, f1);
    },

    sync(
      state: SimState,
      events: readonly SimEvent[],
      rawDt: number,
      settings: UserSettings,
      localSlot: 0 | 1 = 0,
    ): void {
      if (contextLost || !renderer || !scene || !camHandle || !vfx) return;

      const safeDt = Math.min(Math.max(rawDt, 0.001), 0.05);
      if (!state.paused) {
        elapsed += safeDt;
      }

      // Live quality/bloom preference switch
      if (
        settings.quality !== currentPref ||
        settings.bloomEnabled !== currentBloom
      ) {
        applyQualitySettings(settings.quality, settings.bloomEnabled);
      }

      // Auto-sync arena & fighters if SimState changed them (e.g. Arcade next stage)
      if (activeArenaId !== state.arenaId) {
        setArenaInternal(state.arenaId);
      }
      if (
        activeFighters[0] !== state.fighters[0].id ||
        activeFighters[1] !== state.fighters[1].id
      ) {
        setFightersInternal(state.fighters[0].id, state.fighters[1].id);
      }

      // React to discrete combat events
      for (const ev of events) {
        switch (ev.type) {
          case 'roundStart':
            vfx.clearTransient();
            break;
          case 'spellHit':
            rigs[ev.target]?.triggerHitFlash();
            camHandle.addShake(ev.heavy ? 0.34 : 0.14, ev.heavy ? 0.24 : 0.14);
            break;
          case 'shieldBlock':
            rigs[ev.target]?.triggerBarrierRipple(0.5, 0.5);
            camHandle.addShake(0.09, 0.1);
            break;
          case 'perfectParry':
            rigs[ev.target]?.triggerBarrierRipple(0.5, 0.5);
            camHandle.addShake(0.24, 0.18);
            camHandle.addFovKick(-2.5);
            break;
          case 'guardShatter':
            rigs[ev.target]?.triggerHitFlash();
            camHandle.addShake(0.45, 0.32);
            camHandle.addFovKick(4.5);
            break;
          case 'beamClashStart':
            camHandle.addShake(0.32, 0.26);
            camHandle.addFovKick(-3.5);
            break;
          case 'beamClashEnd':
            camHandle.addShake(0.58, 0.36);
            camHandle.addFovKick(6.0);
            break;
          case 'dash':
            if (ev.slot === 0) camHandle.addFovKick(2.2);
            break;
          case 'ultimateCutIn':
            camHandle.addShake(0.28, 0.28);
            camHandle.addFovKick(-4.0);
            break;
          case 'wallBounce':
            arena?.triggerWallBouncePulse();
            camHandle.addShake(0.3, 0.22);
            break;
          case 'hitstop':
            camHandle.addShake(Math.min(0.42, ev.intensity * 0.25), 0.16);
            break;
          default:
            break;
        }
      }

      // Dim sky slightly during ultimate cut-in for dramatic anime contrast
      const skyDim =
        state.cutInTimer > 0
          ? 0.42
          : state.phase === 'KO'
            ? 0.72
            : 1.0;
      arena?.update(elapsed, safeDt, skyDim);

      // Animate both articulated mage rigs
      const isTitle = state.phase === 'TITLE' || state.phase === 'SELECT';
      const isVictory = state.phase === 'MATCH_END';
      const showHitboxes = settings.showHitboxes || state.training.showHitboxes;

      if (rigs[0]) {
        animateMageRig(rigs[0], state.fighters[0], elapsed, safeDt, {
          showHitboxes,
          isTitleShowcase: isTitle,
          isVictoryPhase: isVictory && state.winner === 0,
        });
      }
      if (rigs[1]) {
        animateMageRig(rigs[1], state.fighters[1], elapsed, safeDt, {
          showHitboxes,
          isTitleShowcase: false,
          isVictoryPhase: isVictory && state.winner === 1,
        });
      }

      // Dynamic aura & clash lights (hardware GPU tiers only)
      if (qualityConfig.enableDynamicPointLights) {
        if (clashPointLight) {
          if (state.beamClash && state.beamClash.active) {
            clashPointLight.position.set(
              state.beamClash.pos.x,
              state.beamClash.pos.y,
              state.beamClash.pos.z,
            );
            clashPointLight.intensity = 4.2 + Math.sin(elapsed * 30) * 1.1;
          } else {
            clashPointLight.intensity = 0;
          }
        }
        for (let i = 0; i < 2; i++) {
          const light = auraLights[i];
          const fighter = state.fighters[i];
          const rig = rigs[i];
          if (!light || !fighter || !rig) continue;
          if (fighter.stance === 'unleash') {
            light.color.set(rig.palette.auraColor);
            light.position.set(fighter.pos.x, fighter.pos.y + 1.8, fighter.pos.z);
            light.intensity = 2.8 + Math.sin(elapsed * 12) * 0.5;
          } else {
            light.intensity = 0;
          }
        }
      } else {
        if (clashPointLight) clashPointLight.intensity = 0;
        if (auraLights[0]) auraLights[0].intensity = 0;
        if (auraLights[1]) auraLights[1].intensity = 0;
      }

      // Sync single-source-of-truth spell VFX + particles + scorches
      vfx.sync(
        state,
        events,
        elapsed,
        safeDt,
        qualityConfig.particleScale,
        showHitboxes,
      );

      // Update fighting camera
      camHandle.update(state, settings.cameraMode, elapsed, safeDt, localSlot);

      // Hide/fade columns that sit between the camera and the fighters
      targetPosA.set(state.fighters[0].pos.x, state.fighters[0].pos.y + 1.2, state.fighters[0].pos.z);
      targetPosB.set(state.fighters[1].pos.x, state.fighters[1].pos.y + 1.2, state.fighters[1].pos.z);
      arena?.updatePillarOcclusion(camHandle.camera.position, targetPosA, targetPosB, safeDt);

      // Render via Composer (medium/high with bloom) OR direct renderer (low / SwiftShader!)
      if (qualityConfig.useComposer && composer) {
        composer.render();
      } else {
        renderer.render(scene, camHandle.camera);
      }
    },

    getCameraBasisXZ(): CameraBasisXZ {
      if (!camHandle) {
        return { rightX: 1, rightZ: 0, forwardX: 0, forwardZ: -1 };
      }
      return camHandle.getBasisXZ();
    },

    resize(w: number, h: number): void {
      width = Math.max(1, Math.floor(w));
      height = Math.max(1, Math.floor(h));
      camHandle?.resize(width, height);
      if (renderer) {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityConfig.dprCap));
        renderer.setSize(width, height, false);
      }
      if (composer) {
        composer.setSize(width, height);
        composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityConfig.dprCap));
      }
      if (bloomPass) {
        bloomPass.setSize(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
      }
    },

    dispose(): void {
      if (canvas) {
        if (handleContextLost) canvas.removeEventListener('webglcontextlost', handleContextLost);
        if (handleContextRestored) canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      }
      handleContextLost = null;
      handleContextRestored = null;

      if (arena) {
        arena.dispose();
        arena = null;
      }
      for (let i = 0; i < 2; i++) {
        const r = rigs[i];
        if (r) {
          disposeObjectTree(r.root);
          rigs[i] = null;
        }
      }
      if (vfx) {
        vfx.dispose();
        vfx = null;
      }
      if (textures) {
        textures.dispose();
        textures = null;
      }
      if (composer) {
        composer.dispose();
        composer = null;
        bloomPass = null;
      }
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
      scene = null;
      camHandle = null;
      canvas = null;
    },
  };
}
