import { createAudioAdapter } from './audio/audioEngine';
import type {
  MusicContext,
  QualityTier,
  ReadOnlyDebugHandle,
  RenderMeta,
  SimEvent,
  UICallbacks,
  UserSettings,
} from './contracts';
import { createFixedLoop } from './core/fixedLoop';
import { cloneInputFrame, EMPTY_INPUT, type InputFrame } from './core/inputTypes';
import { createBrowserInput } from './platform/browserInput';
import {
  loadSettings,
  resetSettings as resetStoredSettings,
  saveSettings,
} from './platform/settingsStore';
import { createSceneAdapter } from './render/sceneManager';
import {
  advanceArcadeStage,
  applyTrainingFlags,
  computeAIInput,
  createAttractSim,
  createSim,
  resetRound,
  stepSimTick,
  toReadOnlySnapshot,
  toUIStateSnapshot,
} from './sim/engine';
import type {
  GamePhase,
  MatchConfig,
  SimState,
  TrainingDummyBehavior,
  TrainingFlags,
} from './sim/types';
import { createUIAdapter } from './ui/uiManager';

const APP_VERSION = '1.0.0';

function musicContextForPhase(phase: GamePhase): MusicContext {
  if (phase === 'TITLE' || phase === 'SELECT') return 'title';
  if (phase === 'MATCH_END') return 'victory';
  return 'battle';
}

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');
  if (!canvas || !uiRoot) {
    return;
  }

  let settings: UserSettings = loadSettings();
  let screenMode: 'TITLE' | 'SELECT' | 'MATCH' = 'TITLE';
  let lastMatchConfig: MatchConfig = {
    mode: 'vs_cpu',
    fighters: ['frieren', 'fern'],
    arenaId: 'sanctuary',
    difficulty: 'normal',
    maxRounds: 3,
  };

  let attractSim: SimState = createAttractSim(0x5a4f4c54);
  let matchSim: SimState | null = null;
  let lastMusicContext: MusicContext | null = null;

  let webglAvailable = false;
  let webglContextLost = false;
  let qualityTier: QualityTier = 'low';
  let webglRenderer = 'unavailable';
  let fpsEstimate = 60;
  let lastFrameMs = performance.now();
  let rafId: number | null = null;
  let disposed = false;

  const fixedLoop = createFixedLoop();
  const audio = createAudioAdapter();
  const input = createBrowserInput();
  const ui = createUIAdapter();
  const scene = createSceneAdapter({
    onContextLost: () => {
      webglContextLost = true;
      if (matchSim && !matchSim.paused && matchSim.phase !== 'MATCH_END') {
        matchSim.previousPhase = matchSim.phase;
        matchSim.paused = true;
        matchSim.phase = 'PAUSED';
        audio.setPaused(true);
      }
      ui.showWebGLContextLost('WebGL graphics context was interrupted.');
    },
    onContextRestored: () => {
      webglContextLost = false;
      ui.hideWebGLFallback();
      const active = currentDisplaySim();
      scene.setArena(active.arenaId);
      scene.setFighters(active.fighters[0].id, active.fighters[1].id);
      scene.resize(window.innerWidth, window.innerHeight);
    },
  });

  const currentDisplaySim = (): SimState =>
    screenMode === 'MATCH' && matchSim ? matchSim : attractSim;

  const getRenderMeta = (): RenderMeta => ({
    fpsEstimate,
    qualityTier,
    webglRenderer,
    audioUnlocked: audio.isUnlocked(),
    muted: settings.muted,
  });

  const syncMusicContext = (phase: GamePhase): void => {
    const next = musicContextForPhase(phase);
    if (next !== lastMusicContext) {
      lastMusicContext = next;
      audio.setMusicContext(next);
    }
  };

  const syncSceneToSim = (sim: SimState): void => {
    if (!webglAvailable || webglContextLost) return;
    scene.setArena(sim.arenaId);
    scene.setFighters(sim.fighters[0].id, sim.fighters[1].id);
  };

  const getEffectivePhase = (): GamePhase => {
    if (screenMode === 'TITLE') return 'TITLE';
    if (screenMode === 'SELECT') return 'SELECT';
    return matchSim ? matchSim.phase : 'TITLE';
  };

  const renderUI = (): void => {
    const sim = currentDisplaySim();
    const snapshot = toUIStateSnapshot(sim, getRenderMeta());
    if (screenMode === 'TITLE' || screenMode === 'SELECT') {
      snapshot.phase = screenMode;
      snapshot.paused = false;
    }
    ui.render(snapshot, settings);
  };

  const setPaused = (nextPaused: boolean): void => {
    if (screenMode !== 'MATCH' || !matchSim) return;
    if (
      matchSim.phase === 'MATCH_END' ||
      matchSim.phase === 'TITLE' ||
      matchSim.phase === 'SELECT'
    ) {
      return;
    }
    if (nextPaused && !matchSim.paused) {
      matchSim.previousPhase = matchSim.phase;
      matchSim.paused = true;
      matchSim.phase = 'PAUSED';
      input.clearAll();
      audio.setPaused(true);
    } else if (!nextPaused && matchSim.paused) {
      matchSim.paused = false;
      matchSim.phase = matchSim.previousPhase ?? 'FIGHTING';
      matchSim.previousPhase = null;
      fixedLoop.reset();
      audio.setPaused(false);
    }
    renderUI();
  };

  const startMatch = (config: MatchConfig): void => {
    lastMatchConfig = {
      ...config,
      fighters: [config.fighters[0], config.fighters[1]],
      training: config.training ? { ...config.training } : undefined,
    };
    const nextSim = createSim(lastMatchConfig);
    if (settings.showHitboxes && nextSim.mode === 'practice') {
      applyTrainingFlags(nextSim, { showHitboxes: true });
    }
    matchSim = nextSim;
    screenMode = 'MATCH';
    fixedLoop.reset();
    input.clearAll();
    input.setMode(nextSim.mode);
    input.setPhase(nextSim.phase);
    audio.setPaused(false);
    syncSceneToSim(nextSim);
    syncMusicContext(nextSim.phase);
    renderUI();
  };

  const returnToScreen = (screen: 'TITLE' | 'SELECT'): void => {
    screenMode = screen;
    matchSim = null;
    fixedLoop.reset();
    input.clearAll();
    input.setPhase(screen);
    audio.setPaused(false);
    syncSceneToSim(attractSim);
    syncMusicContext(screen);
    renderUI();
  };

  const applySettingsPatch = (patch: Partial<UserSettings>): void => {
    settings = { ...settings, ...patch };
    saveSettings(settings);
    audio.applySettings(settings);
    if (patch.showHitboxes !== undefined && matchSim && matchSim.mode === 'practice') {
      applyTrainingFlags(matchSim, { showHitboxes: patch.showHitboxes });
    }
    renderUI();
  };

  const initRenderer = (): void => {
    const result = scene.init(canvas, settings);
    if (result.ok) {
      webglAvailable = true;
      webglContextLost = false;
      qualityTier = result.tier;
      webglRenderer = result.rendererInfo;
      ui.hideWebGLFallback();
      const active = currentDisplaySim();
      scene.setArena(active.arenaId);
      scene.setFighters(active.fighters[0].id, active.fighters[1].id);
      scene.resize(window.innerWidth, window.innerHeight);
    } else {
      webglAvailable = false;
      webglRenderer = 'unavailable';
      ui.showWebGLFallback(result.reason);
    }
  };

  const callbacks: UICallbacks = {
    onNavigate(screen) {
      audio.unlock();
      returnToScreen(screen);
    },
    onStartMatch(config) {
      audio.unlock();
      startMatch(config);
    },
    onNextArcadeStage() {
      audio.unlock();
      if (!matchSim) return;
      const advanced = advanceArcadeStage(matchSim);
      if (advanced) {
        matchSim.paused = false;
        fixedLoop.reset();
        input.clearAll();
        audio.setPaused(false);
        syncSceneToSim(matchSim);
        syncMusicContext(matchSim.phase);
        renderUI();
      } else {
        returnToScreen('SELECT');
      }
    },
    onRetryStage() {
      audio.unlock();
      if (!matchSim) {
        startMatch(lastMatchConfig);
        return;
      }
      if (matchSim.mode === 'arcade') {
        matchSim.winner = null;
        matchSim.round = 1;
        matchSim.suddenDeath = false;
        matchSim.fighters[0].roundWins = 0;
        matchSim.fighters[1].roundWins = 0;
        matchSim.paused = false;
        resetRound(matchSim);
        fixedLoop.reset();
        input.clearAll();
        audio.setPaused(false);
        syncMusicContext(matchSim.phase);
        renderUI();
      } else {
        startMatch(lastMatchConfig);
      }
    },
    onRematch() {
      audio.unlock();
      startMatch(lastMatchConfig);
    },
    onRestartRound() {
      audio.unlock();
      if (!matchSim) return;
      matchSim.paused = false;
      resetRound(matchSim);
      fixedLoop.reset();
      input.clearAll();
      audio.setPaused(false);
      syncMusicContext(matchSim.phase);
      renderUI();
    },
    onTogglePause() {
      if (!matchSim) return;
      setPaused(!matchSim.paused);
    },
    onReturnToSelect() {
      audio.unlock();
      returnToScreen('SELECT');
    },
    onReturnToTitle() {
      audio.unlock();
      returnToScreen('TITLE');
    },
    onUpdateSettings(patch) {
      applySettingsPatch(patch);
    },
    onResetSettings() {
      settings = resetStoredSettings();
      audio.applySettings(settings);
      renderUI();
    },
    onUpdateTraining(patch: Partial<TrainingFlags>) {
      if (!matchSim) return;
      applyTrainingFlags(matchSim, patch);
      if (patch.showHitboxes !== undefined) {
        settings = { ...settings, showHitboxes: Boolean(patch.showHitboxes) };
        saveSettings(settings);
      }
      renderUI();
    },
    onPracticeReset() {
      if (!matchSim || matchSim.mode !== 'practice') return;
      resetRound(matchSim);
      matchSim.phase = 'FIGHTING';
      matchSim.phaseTimer = 0;
      matchSim.lastCallout = 'RESET';
      matchSim.lastCalloutTimer = 45;
      fixedLoop.reset();
      input.clearAll();
      renderUI();
    },
    onSetDummyBehavior(behavior: TrainingDummyBehavior) {
      if (!matchSim) return;
      applyTrainingFlags(matchSim, { dummyBehavior: behavior });
      renderUI();
    },
    onUnlockAudio() {
      audio.unlock();
      audio.applySettings(settings);
      syncMusicContext(getEffectivePhase());
    },
    onReloadRenderer() {
      scene.dispose();
      initRenderer();
    },
  };

  ui.mount(uiRoot, callbacks);
  audio.applySettings(settings);
  initRenderer();
  syncMusicContext('TITLE');
  input.setPhase('TITLE');
  renderUI();

  // Strictly read-only telemetry handle
  const debugHandle: ReadOnlyDebugHandle = Object.freeze({
    version: APP_VERSION,
    getSnapshot() {
      const sim = currentDisplaySim();
      const snap = toReadOnlySnapshot(sim, getRenderMeta());
      if (screenMode === 'TITLE' || screenMode === 'SELECT') {
        snap.phase = screenMode;
        snap.paused = false;
      }
      return snap;
    },
  });
  Object.defineProperty(window, '__FRIEREN_GAME__', {
    value: debugHandle,
    writable: false,
    configurable: false,
    enumerable: true,
  });

  const onResize = (): void => {
    if (webglAvailable && !webglContextLost) {
      scene.resize(window.innerWidth, window.innerHeight);
    }
  };
  window.addEventListener('resize', onResize);

  const pollInputsForSim = (sim: SimState): [InputFrame, InputFrame] => {
    if (screenMode === 'TITLE' || screenMode === 'SELECT') {
      return [
        computeAIInput(sim, 0),
        computeAIInput(sim, 1),
      ];
    }

    const basis =
      webglAvailable && !webglContextLost
        ? scene.getCameraBasisXZ()
        : { rightX: 1, rightZ: 0, forwardX: 0, forwardZ: -1 };
    const [p1Frame, p2Frame] = input.pollFrames(basis, sim.mode);

    if (sim.mode === 'local_2p') {
      return [p1Frame, p2Frame];
    }

    if (sim.mode === 'practice') {
      return [
        p1Frame,
        sim.training.dummyBehavior === 'stand'
          ? cloneInputFrame(EMPTY_INPUT)
          : computeAIInput(sim, 1),
      ];
    }

    // vs_cpu or arcade
    return [p1Frame, computeAIInput(sim, 1)];
  };

  const frame = (nowMs: number): void => {
    if (disposed) return;

    const rawDt = Math.min(0.1, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    if (rawDt > 0.0001) {
      const instFps = Math.min(240, 1 / rawDt);
      fpsEstimate = fpsEstimate * 0.9 + instFps * 0.1;
    }

    if (input.isPausePressed()) {
      const closedModal = ui.closeTopModal();
      if (!closedModal && screenMode === 'MATCH' && matchSim) {
        setPaused(!matchSim.paused);
      }
    }

    if (input.isPracticeResetPressed() && screenMode === 'MATCH' && matchSim?.mode === 'practice') {
      callbacks.onPracticeReset();
    }

    const activeSim = currentDisplaySim();
    const isPaused = screenMode === 'MATCH' && activeSim.paused;
    const frameEvents: SimEvent[] = [];

    fixedLoop.advance(rawDt, isPaused, () => {
      const inputs = pollInputsForSim(activeSim);
      const tickEvents = stepSimTick(activeSim, inputs);
      for (let i = 0; i < tickEvents.length; i += 1) {
        frameEvents.push(tickEvents[i]!);
      }
    });

    // Keep attract mode running smoothly forever on title/select
    if ((screenMode === 'TITLE' || screenMode === 'SELECT') && attractSim.tick > 18000) {
      attractSim = createAttractSim((attractSim.seed + 1) >>> 0);
      syncSceneToSim(attractSim);
    }

    input.setPhase(getEffectivePhase());
    syncMusicContext(getEffectivePhase());

    if (screenMode === 'MATCH' && frameEvents.length > 0) {
      audio.handleEvents(frameEvents, activeSim);
    }

    if (webglAvailable && !webglContextLost) {
      scene.sync(activeSim, frameEvents, rawDt, settings);
    }

    renderUI();
    rafId = window.requestAnimationFrame(frame);
  };

  rafId = window.requestAnimationFrame(frame);

  window.addEventListener(
    'beforeunload',
    () => {
      disposed = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      input.dispose();
      audio.dispose();
      scene.dispose();
      ui.dispose();
    },
    { once: true },
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
