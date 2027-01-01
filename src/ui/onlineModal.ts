import { ARENAS, ARENA_IDS } from '../data/arenas';
import { FIGHTER_IDS, ROSTER } from '../data/roster';
import type { OnlineLobbyState } from '../platform/netClient';
import type { ArenaId, FighterId } from '../sim/types';

export interface OnlineModalCallbacks {
  onCreateRoom(lobby: OnlineLobbyState): void;
  onJoinRoom(code: string): void;
  onLeaveRoom(): void;
  onHostLobbyChange(lobby: OnlineLobbyState): void;
  onGuestFighterChange(fighterId: FighterId): void;
  onStartOnlineMatch(lobby: OnlineLobbyState): void;
  onClose(): void;
}

export interface OnlineModalState {
  inRoom: boolean;
  roomCode: string;
  slot: 0 | 1 | null;
  peerConnected: boolean;
  pingMs: number;
  statusText: string;
  errorText: string | null;
  lobby: OnlineLobbyState;
}

export interface OnlineModalHandle {
  element: HTMLElement;
  open(): void;
  close(): void;
  isOpen(): boolean;
  sync(state: OnlineModalState): void;
  dispose(): void;
}

export function createOnlineModal(callbacks: OnlineModalCallbacks): OnlineModalHandle {
  const backdrop = document.createElement('div');
  backdrop.className = 'ui-modal-backdrop ui-hidden';
  backdrop.dataset.testid = 'online-modal';

  const panel = document.createElement('div');
  panel.className = 'ui-panel ui-modal online-modal-panel';

  const title = document.createElement('h2');
  title.className = 'ui-modal-title';
  title.textContent = 'Online Versus';
  const hairline = document.createElement('div');
  hairline.className = 'ui-hairline';
  panel.appendChild(title);
  panel.appendChild(hairline);

  // Error banner
  const errorEl = document.createElement('div');
  errorEl.className = 'online-error ui-hidden';
  errorEl.setAttribute('role', 'alert');
  panel.appendChild(errorEl);

  // ---- VIEW 1: ENTRY (Create / Join) ----
  const entryView = document.createElement('div');
  entryView.className = 'online-entry-view';

  const createBtn = document.createElement('button');
  createBtn.type = 'button';
  createBtn.className = 'ui-btn ui-btn-primary online-wide-btn';
  createBtn.dataset.testid = 'btn-online-create';
  createBtn.textContent = 'Create Room (Host)';

  const orDivider = document.createElement('div');
  orDivider.className = 'online-or-divider';
  orDivider.textContent = 'OR JOIN WITH CODE';

  const joinRow = document.createElement('div');
  joinRow.className = 'online-join-row';

  const codeInput = document.createElement('input');
  codeInput.type = 'text';
  codeInput.maxLength = 4;
  codeInput.placeholder = 'ABCD';
  codeInput.autocomplete = 'off';
  codeInput.spellcheck = false;
  codeInput.className = 'online-code-input';
  codeInput.dataset.testid = 'online-code-input';
  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 4);
  });

  const joinBtn = document.createElement('button');
  joinBtn.type = 'button';
  joinBtn.className = 'ui-btn ui-btn-primary';
  joinBtn.dataset.testid = 'btn-online-join';
  joinBtn.textContent = 'Join';

  joinRow.appendChild(codeInput);
  joinRow.appendChild(joinBtn);

  const entryFooter = document.createElement('div');
  entryFooter.className = 'modal-footer-row';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'ui-btn ui-btn-ghost';
  closeBtn.textContent = 'Close';
  entryFooter.appendChild(closeBtn);

  entryView.appendChild(createBtn);
  entryView.appendChild(orDivider);
  entryView.appendChild(joinRow);
  entryView.appendChild(entryFooter);

  // ---- VIEW 2: ROOM LOBBY ----
  const roomView = document.createElement('div');
  roomView.className = 'online-room-view ui-hidden';

  const codeBanner = document.createElement('div');
  codeBanner.className = 'online-code-banner';
  const codeLabel = document.createElement('span');
  codeLabel.className = 'online-code-label';
  codeLabel.textContent = 'ROOM CODE';
  const codeValue = document.createElement('strong');
  codeValue.className = 'online-code-value tabular';
  codeValue.dataset.testid = 'online-room-code';
  codeValue.textContent = '----';
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'ui-btn ui-btn-ghost';
  copyBtn.textContent = 'Copy';
  const pingBadge = document.createElement('span');
  pingBadge.className = 'online-ping-badge tabular';
  pingBadge.textContent = '-- ms';
  codeBanner.appendChild(codeLabel);
  codeBanner.appendChild(codeValue);
  codeBanner.appendChild(copyBtn);
  codeBanner.appendChild(pingBadge);

  const statusPill = document.createElement('div');
  statusPill.className = 'online-status-pill';
  statusPill.textContent = 'Waiting for opponent…';

  // Fighter & Arena selectors
  const selectors = document.createElement('div');
  selectors.className = 'online-selectors';

  const makeSelectRow = <T extends string>(
    labelText: string,
    items: readonly { value: T; label: string }[],
    onChange: (v: T) => void,
  ) => {
    const row = document.createElement('div');
    row.className = 'setting-row';
    const lab = document.createElement('span');
    lab.textContent = labelText;
    const sel = document.createElement('select');
    sel.className = 'setting-select';
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item.value;
      opt.textContent = item.label;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => onChange(sel.value as T));
    row.appendChild(lab);
    row.appendChild(sel);
    return { row, sel };
  };

  let currentState: OnlineModalState = {
    inRoom: false,
    roomCode: '',
    slot: null,
    peerConnected: false,
    pingMs: 0,
    statusText: '',
    errorText: null,
    lobby: { p1: 'frieren', p2: 'fern', arenaId: 'sanctuary' },
  };

  const fighterOpts = FIGHTER_IDS.map((id) => ({ value: id, label: ROSTER[id].name }));
  const arenaOpts = ARENA_IDS.map((id) => ({ value: id, label: ARENAS[id].name }));

  const p1Row = makeSelectRow<FighterId>('Host (P1)', fighterOpts, (val) => {
    if (currentState.slot !== 0) return;
    callbacks.onHostLobbyChange({ ...currentState.lobby, p1: val });
  });
  const p2Row = makeSelectRow<FighterId>('Guest (P2)', fighterOpts, (val) => {
    if (currentState.slot === 1) {
      callbacks.onGuestFighterChange(val);
    } else if (currentState.slot === 0) {
      callbacks.onHostLobbyChange({ ...currentState.lobby, p2: val });
    }
  });
  const arenaRow = makeSelectRow<ArenaId>('Arena', arenaOpts, (val) => {
    if (currentState.slot !== 0) return;
    callbacks.onHostLobbyChange({ ...currentState.lobby, arenaId: val });
  });

  selectors.appendChild(p1Row.row);
  selectors.appendChild(p2Row.row);
  selectors.appendChild(arenaRow.row);

  const roomFooter = document.createElement('div');
  roomFooter.className = 'modal-footer-row';
  const leaveBtn = document.createElement('button');
  leaveBtn.type = 'button';
  leaveBtn.className = 'ui-btn ui-btn-ghost';
  leaveBtn.textContent = 'Leave Room';
  const startBtn = document.createElement('button');
  startBtn.type = 'button';
  startBtn.className = 'ui-btn ui-btn-primary';
  startBtn.dataset.testid = 'btn-online-start';
  startBtn.textContent = 'Begin Online Duel';
  roomFooter.appendChild(leaveBtn);
  roomFooter.appendChild(startBtn);

  roomView.appendChild(codeBanner);
  roomView.appendChild(statusPill);
  roomView.appendChild(selectors);
  roomView.appendChild(roomFooter);

  panel.appendChild(entryView);
  panel.appendChild(roomView);
  backdrop.appendChild(panel);

  // Listeners
  createBtn.addEventListener('click', () => {
    callbacks.onCreateRoom({ ...currentState.lobby });
  });
  joinBtn.addEventListener('click', () => {
    callbacks.onJoinRoom(codeInput.value.trim().toUpperCase());
  });
  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      callbacks.onJoinRoom(codeInput.value.trim().toUpperCase());
    }
  });
  closeBtn.addEventListener('click', () => {
    backdrop.classList.add('ui-hidden');
    callbacks.onClose();
  });
  copyBtn.addEventListener('click', () => {
    if (!currentState.roomCode) return;
    void navigator.clipboard?.writeText(currentState.roomCode).catch(() => {});
    const prev = copyBtn.textContent;
    copyBtn.textContent = 'Copied!';
    window.setTimeout(() => {
      copyBtn.textContent = prev || 'Copy';
    }, 1200);
  });
  leaveBtn.addEventListener('click', () => {
    callbacks.onLeaveRoom();
  });
  startBtn.addEventListener('click', () => {
    if (currentState.slot === 0 && currentState.peerConnected) {
      callbacks.onStartOnlineMatch({ ...currentState.lobby });
    }
  });

  const sync = (next: OnlineModalState): void => {
    currentState = { ...next, lobby: { ...next.lobby } };
    if (next.errorText) {
      errorEl.textContent = next.errorText;
      errorEl.classList.remove('ui-hidden');
    } else {
      errorEl.classList.add('ui-hidden');
    }

    entryView.classList.toggle('ui-hidden', next.inRoom);
    roomView.classList.toggle('ui-hidden', !next.inRoom);

    if (next.inRoom) {
      codeValue.textContent = next.roomCode || '----';
      pingBadge.textContent = next.pingMs > 0 ? `${next.pingMs} ms` : '-- ms';
      statusPill.textContent =
        next.statusText ||
        (next.peerConnected ? 'Opponent Connected — Ready!' : 'Waiting for opponent to join…');
      statusPill.classList.toggle('ready', next.peerConnected);

      p1Row.sel.value = next.lobby.p1;
      p2Row.sel.value = next.lobby.p2;
      arenaRow.sel.value = next.lobby.arenaId;

      const isHost = next.slot === 0;
      p1Row.sel.disabled = !isHost;
      arenaRow.sel.disabled = !isHost;
      p2Row.sel.disabled = false;

      if (isHost) {
        startBtn.disabled = !next.peerConnected;
        startBtn.textContent = next.peerConnected ? 'Begin Online Duel' : 'Waiting for Player 2…';
      } else {
        startBtn.disabled = true;
        startBtn.textContent = 'Waiting for Host…';
      }
    }
  };

  return {
    element: backdrop,
    open() {
      backdrop.classList.remove('ui-hidden');
    },
    close() {
      backdrop.classList.add('ui-hidden');
    },
    isOpen() {
      return !backdrop.classList.contains('ui-hidden');
    },
    sync,
    dispose() {
      backdrop.remove();
    },
  };
}
