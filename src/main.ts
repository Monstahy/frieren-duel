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
import { createNetClient, type OnlineLobbyState } from './platform/netClient';
import {
  loadSettings,
  resetSettings as resetStoredSettings,
  saveSettings,
} from './platform/settingsStore';
import { createSceneAdapter } from './render/sceneManager';
import {
  advanceArcadeStage,
  applyOnlineState,
  applyTrainingFlags,
  computeAIInput,
  createAttractSim,
  createSim,
  extractOnlineState,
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
import { createOnlineModal } from './ui/onlineModal';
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

  // Online multiplayer state
  let onlineLobby: OnlineLobbyState = {
    p1: 'frieren',
    p2: 'fern',
    arenaId: 'sanctuary',
  };
  let onlineError: string | null = null;
  let onlineStatusText = '';
  let remoteLatestInput: InputFrame = cloneInputFrame(EMPTY_INPUT);
  let remotePendingPressed = 0;
  let remotePendingReleased = 0;
  let remotePendingClashMash = false;
  let pendingOnlineEvents: SimEvent[] = [];
  let hostSyncTickCounter = 0;
  let lastSyncedPhase: GamePhase | null = null;
  let onlineLocalPaused = false;

  const fixedLoop = createFixedLoop();
  const audio = createAudioAdapter();
  const input = createBrowserInput();
  const ui = createUIAdapter();

  const net = createNetClient({
    onRoomCreated(code, _slot, lobby) {
      onlineLobby = { ...lobby };
      onlineError = null;
      onlineStatusText = `Share code ${code} with your opponent…`;
      syncOnlineModal();
    },
    onRoomJoined(_code, _slot, lobby) {
      onlineLobby = { ...lobby };
      onlineError = null;
      onlineStatusText = 'Connected! Pick your mage and wait for Host.';
      syncOnlineModal();
    },
    onPeerJoined(lobby) {
      onlineLobby = { ...lobby };
      onlineError = null;
      onlineStatusText = 'Opponent connected! Ready to duel.';
      syncOnlineModal();
    },
    onPeerLeft() {
      onlineError = 'Opponent disconnected.';
      onlineStatusText = 'Waiting for opponent to join…';
      if (matchSim && matchSim.mode === 'online_2p') {
        returnToScreen('TITLE');
        onlineModal.open();
      }
      syncOnlineModal();
    },
    onLobbyState(lobby) {
      onlineLobby = { ...lobby };
      syncOnlineModal();
    },
    onGuestFighter(fighterId, lobby) {
      onlineLobby = { ...lobby, p2: fighterId };
      syncOnlineModal();
    },
    onStartMatch(config) {
      onlineError = null;
      onlineModal.close();
      resetRemoteInputBuffer();
      startMatch({ ...config, mode: 'online_2p' });
    },
    onReturnToLobby(lobby) {
      onlineLobby = { ...lobby };
      returnToScreen('TITLE');
      onlineModal.open();
      syncOnlineModal();
    },
    onRemoteInput(_slot, _tick, frame) {
      remoteLatestInput = {
        moveX: typeof frame.moveX === 'number' ? frame.moveX : 0,
        moveZ: typeof frame.moveZ === 'number' ? frame.moveZ : 0,
        actions: typeof frame.actions === 'number' ? frame.actions : 0,
        justPressed: 0,
        justReleased: 0,
        clashMash: false,
      };
      remotePendingPressed |= typeof frame.justPressed === 'number' ? frame.justPressed : 0;
      remotePendingReleased |= typeof frame.justReleased === 'number' ? frame.justReleased : 0;
      if (frame.clashMash) remotePendingClashMash = true;
    },
    onStateSync(statePatch, events) {
      if (!matchSim || matchSim.mode !== 'online_2p') return;
      if (net.getSlot() !== 1) return;
      applyOnlineState(matchSim, statePatch);
      if (events.length > 0) {
        for (let i = 0; i < events.length; i += 1) {
          pendingOnlineEvents.push(events[i]!);
        }
        audio.handleEvents(events, matchSim);
      }
    },
    onPingMs() {
      syncOnlineModal();
    },
    onError(message) {
      onlineError = message;
      syncOnlineModal();
    },
  });

  const onlineModal = createOnlineModal({
    onCreateRoom(lobby) {
      onlineError = null;
      onlineLobby = { ...lobby };
      net.createRoom(onlineLobby);
    },
    onJoinRoom(code) {
      if (code.length !== 4) {
        onlineError = 'Enter a valid 4-character room code.';
        syncOnlineModal();
        return;
      }
      onlineError = null;
      net.joinRoom(code);
    },
    onLeaveRoom() {
      net.leaveRoom();
      onlineError = null;
      onlineStatusText = '';
      syncOnlineModal();
    },
    onHostLobbyChange(lobby) {
      onlineLobby = { ...lobby };
      net.sendLobbyState(onlineLobby);
      syncOnlineModal();
    },
    onGuestFighterChange(fighterId) {
      onlineLobby = { ...onlineLobby, p2: fighterId };
      net.sendGuestFighter(fighterId);
      syncOnlineModal();
    },
    onStartOnlineMatch(lobby) {
      onlineLobby = { ...lobby };
      net.sendStartMatch({
        mode: 'online_2p',
        fighters: [lobby.p1, lobby.p2],
        arenaId: lobby.arenaId,
        difficulty: 'normal',
        maxRounds: 3,
      });
    },
    onClose() {
      if (screenMode !== 'MATCH') {
        net.leaveRoom();
      }
      onlineError = null;
      onlineStatusText = '';
    },
  });

  function resetRemoteInputBuffer(): void {
    remoteLatestInput = cloneInputFrame(EMPTY_INPUT);
    remotePendingPressed = 0;
    remotePendingReleased = 0;
    remotePendingClashMash = false;
    pendingOnlineEvents = [];
    hostSyncTickCounter = 0;
    lastSyncedPhase = null;
  }

  function consumeRemoteInput(): InputFrame {
    const frame: InputFrame = {
      moveX: remoteLatestInput.moveX,
      moveZ: remoteLatestInput.moveZ,
      actions: remoteLatestInput.actions,
      justPressed: remotePendingPressed,
      justReleased: remotePendingReleased,
      clashMash: remotePendingClashMash,
    };
    remotePendingPressed = 0;
    remotePendingReleased = 0;
    remotePendingClashMash = false;
    return frame;
  }

  function syncOnlineModal(): void {
    const code = net.getRoomCode();
    onlineModal.sync({
      inRoom: code !== null,
      roomCode: code ?? '',
      slot: net.getSlot(),
      peerConnected: net.hasPeer(),
      pingMs: net.getPingMs(),
      statusText: onlineStatusText,
      errorText: onlineError,
      lobby: onlineLobby,
    });
  }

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
    const roomCode = net.getRoomCode();
    const netSlot = net.getSlot();
    if (screenMode === 'MATCH' && matchSim?.mode === 'online_2p' && roomCode && netSlot !== null) {
      snapshot.paused = onlineLocalPaused;
      if (onlineLocalPaused && snapshot.phase !== 'MATCH_END') {
        snapshot.phase = 'PAUSED';
      }
      snapshot.online = {
        active: true,
        roomCode,
        slot: netSlot,
        pingMs: net.getPingMs(),
        peerConnected: net.hasPeer(),
      };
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
    if (matchSim.mode === 'online_2p') {
      onlineLocalPaused = nextPaused;
      if (nextPaused) input.clearAll();
      renderUI();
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
    onlineLocalPaused = false;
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
    onlineLocalPaused = false;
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
      if (net.getRoomCode()) net.leaveRoom();
      returnToScreen(screen);
    },
    onStartMatch(config) {
      audio.unlock();
      if (net.getRoomCode()) net.leaveRoom();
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
      if (matchSim?.mode === 'online_2p' && net.getRoomCode()) {
        if (net.getSlot() === 0) {
          net.sendRematch(lastMatchConfig);
        } else {
          onlineError = 'Waiting for Host to start rematch…';
        }
        return;
      }
      startMatch(lastMatchConfig);
    },
    onRestartRound() {
      audio.unlock();
      if (!matchSim) return;
      if (matchSim.mode === 'online_2p' && net.getSlot() === 0 && net.getRoomCode()) {
        net.sendRematch(lastMatchConfig);
        return;
      }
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
      if (matchSim?.mode === 'online_2p' && net.getRoomCode()) {
        net.leaveRoom();
      }
      returnToScreen('SELECT');
    },
    onReturnToTitle() {
      audio.unlock();
      if (matchSim?.mode === 'online_2p' && net.getRoomCode()) {
        net.leaveRoom();
      }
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
    onOpenOnlineLobby() {
      onlineError = null;
      onlineStatusText = '';
      syncOnlineModal();
      onlineModal.open();
    },
  };

  ui.mount(uiRoot, callbacks);
  document.body.appendChild(onlineModal.element);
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
      return [computeAIInput(sim, 0), computeAIInput(sim, 1)];
    }

    const basis =
      webglAvailable && !webglContextLost
        ? scene.getCameraBasisXZ()
        : { rightX: 1, rightZ: 0, forwardX: 0, forwardZ: -1 };
    const [p1Frame, p2Frame] = input.pollFrames(basis, sim.mode);

    if (sim.mode === 'online_2p') {
      const localFrame = onlineLocalPaused ? cloneInputFrame(EMPTY_INPUT) : p1Frame;
      net.sendInput(sim.tick, localFrame);
      const remoteFrame = consumeRemoteInput();
      return net.getSlot() === 0
        ? [localFrame, remoteFrame]
        : [remoteFrame, localFrame];
    }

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
      if (onlineModal.isOpen()) {
        onlineModal.close();
        if (screenMode !== 'MATCH') net.leaveRoom();
      } else {
        const closedModal = ui.closeTopModal();
        if (!closedModal && screenMode === 'MATCH' && matchSim) {
          setPaused(matchSim.mode === 'online_2p' ? !onlineLocalPaused : !matchSim.paused);
        }
      }
    }

    if (input.isPracticeResetPressed() && screenMode === 'MATCH' && matchSim?.mode === 'practice') {
      callbacks.onPracticeReset();
    }

    const activeSim = currentDisplaySim();
    const isOnline = screenMode === 'MATCH' && activeSim.mode === 'online_2p';
    // In online mode, keep sim running even if local pause menu is open so opponent never freezes.
    const isPaused = screenMode === 'MATCH' && !isOnline && activeSim.paused;
    const frameEvents: SimEvent[] = [];

    if (isOnline && pendingOnlineEvents.length > 0) {
      for (let i = 0; i < pendingOnlineEvents.length; i += 1) {
        frameEvents.push(pendingOnlineEvents[i]!);
      }
      pendingOnlineEvents = [];
    }

    fixedLoop.advance(rawDt, isPaused, () => {
      const inputs = pollInputsForSim(activeSim);
      const tickEvents = stepSimTick(activeSim, inputs);
      for (let i = 0; i < tickEvents.length; i += 1) {
        frameEvents.push(tickEvents[i]!);
      }

      // Host broadcasts authoritative state snapshot at ~20 Hz (and on phase transitions).
      if (isOnline && net.getSlot() === 0) {
        hostSyncTickCounter += 1;
        const phaseChanged = activeSim.phase !== lastSyncedPhase;
        const importantEvent = tickEvents.some(
          (e) =>
            e.type === 'roundStart' ||
            e.type === 'roundEnd' ||
            e.type === 'matchEnd' ||
            e.type === 'beamClashStart' ||
            e.type === 'beamClashEnd' ||
            e.type === 'ultimateCutIn',
        );
        if (hostSyncTickCounter >= 3 || phaseChanged || importantEvent) {
          hostSyncTickCounter = 0;
          lastSyncedPhase = activeSim.phase;
          net.sendStateSync(extractOnlineState(activeSim), tickEvents);
        }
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
      const localSlot: 0 | 1 =
        screenMode === 'MATCH' && activeSim.mode === 'online_2p' && net.getSlot() === 1 ? 1 : 0;
      scene.sync(activeSim, frameEvents, rawDt, settings, localSlot);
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
      net.dispose();
      onlineModal.dispose();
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
