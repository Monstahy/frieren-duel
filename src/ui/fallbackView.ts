export interface FallbackView {
  element: HTMLElement;
  show(reason: string, mode?: 'unavailable' | 'context-lost'): void;
  hide(): void;
  dispose(): void;
}

export function createFallbackView(onReload: () => void): FallbackView {
  const backdrop = document.createElement('div');
  backdrop.className = 'ui-modal-backdrop fallback-backdrop ui-hidden';

  const panel = document.createElement('div');
  panel.className = 'ui-panel ui-modal';
  panel.setAttribute('role', 'alertdialog');
  panel.setAttribute('aria-modal', 'true');

  const title = document.createElement('h2');
  title.className = 'ui-modal-title';
  title.textContent = 'WebGL Renderer Unavailable';

  const rule = document.createElement('div');
  rule.className = 'ui-hairline';

  const body = document.createElement('p');
  body.className = 'fallback-body';
  body.textContent =
    'Frieren — 3D Magic Duel requires WebGL to render the arena. Please enable hardware acceleration or reload the renderer.';

  const actions = document.createElement('div');
  actions.className = 'modal-footer-row';
  actions.style.justifyContent = 'center';

  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.className = 'ui-btn ui-btn-primary';
  reloadBtn.dataset.testid = 'btn-webgl-reload';
  reloadBtn.textContent = 'Reload Renderer';
  reloadBtn.addEventListener('click', onReload);

  actions.appendChild(reloadBtn);
  panel.appendChild(title);
  panel.appendChild(rule);
  panel.appendChild(body);
  panel.appendChild(actions);
  backdrop.appendChild(panel);

  return {
    element: backdrop,

    show(reason: string, mode?: 'unavailable' | 'context-lost'): void {
      const detectedContextLost =
        mode === 'context-lost' || /context[\s_-]*lost/i.test(reason);
      if (detectedContextLost) {
        backdrop.dataset.testid = 'webgl-context-lost';
        title.textContent = 'WebGL Context Lost';
        body.textContent =
          reason ||
          'The 3D graphics context was interrupted. The duel has been paused safely so you can reload the renderer.';
      } else {
        backdrop.dataset.testid = 'webgl-fallback';
        title.textContent = 'WebGL Renderer Unavailable';
        body.textContent =
          reason ||
          'Unable to initialize a WebGL context in this browser. Enable WebGL or hardware acceleration to enter the arena.';
      }
      backdrop.classList.remove('ui-hidden');
    },

    hide(): void {
      backdrop.classList.add('ui-hidden');
    },

    dispose(): void {
      reloadBtn.removeEventListener('click', onReload);
      backdrop.remove();
    },
  };
}
