import './styles.css';
import type { UIAdapter, UICallbacks, UIStateSnapshot, UserSettings } from '../contracts';
import type { GamePhase } from '../sim/types';
import { createFallbackView, type FallbackView } from './fallbackView';
import { createHudView, type HudView } from './hudView';
import { createMenuViews, type MenuViews } from './menuViews';

export interface ExtendedUIAdapter extends UIAdapter {
  showWebGLContextLost(reason?: string): void;
  hideWebGLFallback(): void;
  closeTopModal(): boolean;
}

export function createUIAdapter(): ExtendedUIAdapter {
  let shell: HTMLElement | null = null;
  let onlineBadgeRef: HTMLElement | null = null;
  let hudView: HudView | null = null;
  let menuViews: MenuViews | null = null;
  let fallbackView: FallbackView | null = null;
  let callbacksRef: UICallbacks | null = null;

  let lastPhase: GamePhase | null = null;
  let lastPaused: boolean | null = null;
  let lastSettingsKey = '';
  let gestureListener: (() => void) | null = null;

  const settingsKey = (s: UserSettings): string =>
    `${s.masterVolume}|${s.sfxVolume}|${s.musicVolume}|${s.muted}|${s.quality}|${s.bloomEnabled}|${s.cameraMode}|${s.showDamageNumbers}|${s.showHitboxes}|${s.fettyWapMode}`;

  return {
    mount(root: HTMLElement, callbacks: UICallbacks): void {
      this.dispose();
      callbacksRef = callbacks;

      shell = document.createElement('div');
      shell.className = 'ui-root-shell';

      const onlineBadge = document.createElement('div');
      onlineBadge.className = 'online-hud-badge ui-hidden tabular';
      onlineBadge.dataset.testid = 'online-hud-badge';
      onlineBadgeRef = onlineBadge;

      hudView = createHudView(callbacks);
      menuViews = createMenuViews(callbacks);
      fallbackView = createFallbackView(() => {
        if (callbacksRef?.onReloadRenderer) {
          callbacksRef.onReloadRenderer();
        } else if (typeof window !== 'undefined') {
          window.location.reload();
        }
      });

      shell.appendChild(hudView.element);
      shell.appendChild(onlineBadge);
      shell.appendChild(menuViews.titleEl);
      shell.appendChild(menuViews.selectEl);
      shell.appendChild(menuViews.pauseEl);
      shell.appendChild(menuViews.resultsEl);
      shell.appendChild(menuViews.controlsModalEl);
      shell.appendChild(menuViews.settingsModalEl);
      shell.appendChild(fallbackView.element);

      root.innerHTML = '';
      root.appendChild(shell);

      gestureListener = () => {
        callbacksRef?.onUnlockAudio();
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('pointerdown', gestureListener, { once: true, passive: true });
        window.addEventListener('keydown', gestureListener, { once: true, passive: true });
      }
    },

    render(snapshot: UIStateSnapshot, settings: UserSettings): void {
      if (!hudView || !menuViews) return;

      if (onlineBadgeRef) {
        const o = snapshot.online;
        const showBadge = Boolean(o && o.active && snapshot.phase !== 'TITLE' && snapshot.phase !== 'SELECT');
        onlineBadgeRef.classList.toggle('ui-hidden', !showBadge);
        if (showBadge && o) {
          const pingStr = o.pingMs > 0 ? `${o.pingMs} ms` : '-- ms';
          const role = o.slot === 0 ? 'HOST' : 'GUEST';
          onlineBadgeRef.textContent = `ROOM ${o.roomCode} · ${role} · ${pingStr}`;
        }
      }

      const phase = snapshot.phase;
      const paused = snapshot.paused || phase === 'PAUSED';
      const inMatchHud =
        phase === 'INTRO' ||
        phase === 'FIGHTING' ||
        phase === 'KO' ||
        phase === 'ROUND_END' ||
        phase === 'PAUSED' ||
        (paused && phase !== 'TITLE' && phase !== 'SELECT');
      const showResults = phase === 'MATCH_END';

      if (phase !== lastPhase || paused !== lastPaused) {
        lastPhase = phase;
        lastPaused = paused;

        const screen =
          phase === 'TITLE' ? 'TITLE' : phase === 'SELECT' ? 'SELECT' : 'NONE';
        menuViews.setVisibleScreen(screen, paused, showResults);
        hudView.setVisible(inMatchHud && !showResults);

        if (phase === 'SELECT') {
          menuViews.syncSelection();
        } else if (showResults) {
          menuViews.syncResults(snapshot);
        } else if (paused) {
          menuViews.syncPause(snapshot);
        }
      }

      if (inMatchHud && !showResults) {
        hudView.update(snapshot, settings);
      }

      const nextKey = settingsKey(settings);
      if (nextKey !== lastSettingsKey) {
        lastSettingsKey = nextKey;
        menuViews.syncSettings(settings);
      }
    },

    showWebGLFallback(reason: string): void {
      fallbackView?.show(reason);
    },

    showWebGLContextLost(reason = ''): void {
      fallbackView?.show(reason, 'context-lost');
    },

    hideWebGLFallback(): void {
      fallbackView?.hide();
    },

    closeTopModal(): boolean {
      return menuViews ? menuViews.closeTopModal() : false;
    },

    dispose(): void {
      if (gestureListener && typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', gestureListener);
        window.removeEventListener('keydown', gestureListener);
      }
      gestureListener = null;

      hudView?.dispose();
      menuViews?.dispose();
      fallbackView?.dispose();
      shell?.remove();

      hudView = null;
      menuViews = null;
      fallbackView = null;
      shell = null;
      onlineBadgeRef = null;
      callbacksRef = null;
      lastPhase = null;
      lastPaused = null;
      lastSettingsKey = '';
    },
  };
}
