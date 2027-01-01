import type { SimEvent } from '../contracts';
import type { InputFrame } from '../core/inputTypes';
import type { OnlineStatePatch } from '../sim/engine';
import type { ArenaId, FighterId, MatchConfig } from '../sim/types';

export interface OnlineLobbyState {
  p1: FighterId;
  p2: FighterId;
  arenaId: ArenaId;
}

export interface NetClientCallbacks {
  onStatusChange?(status: NetConnectionStatus): void;
  onRoomCreated?(code: string, slot: 0 | 1, lobby: OnlineLobbyState): void;
  onRoomJoined?(code: string, slot: 0 | 1, lobby: OnlineLobbyState): void;
  onPeerJoined?(lobby: OnlineLobbyState): void;
  onPeerLeft?(): void;
  onLobbyState?(lobby: OnlineLobbyState): void;
  onGuestFighter?(fighterId: FighterId, lobby: OnlineLobbyState): void;
  onStartMatch?(config: MatchConfig): void;
  onReturnToLobby?(lobby: OnlineLobbyState): void;
  onRemoteInput?(slot: 0 | 1, tick: number, frame: InputFrame): void;
  onStateSync?(state: OnlineStatePatch, events: SimEvent[]): void;
  onPingMs?(pingMs: number): void;
  onError?(message: string): void;
}

export type NetConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export interface NetClient {
  getStatus(): NetConnectionStatus;
  getRoomCode(): string | null;
  getSlot(): 0 | 1 | null;
  getPingMs(): number;
  hasPeer(): boolean;
  createRoom(lobby: OnlineLobbyState): void;
  joinRoom(code: string): void;
  leaveRoom(): void;
  sendLobbyState(lobby: OnlineLobbyState): void;
  sendGuestFighter(fighterId: FighterId): void;
  sendStartMatch(config: MatchConfig): void;
  sendRematch(config: MatchConfig): void;
  sendReturnToLobby(): void;
  sendInput(tick: number, frame: InputFrame): void;
  sendStateSync(state: OnlineStatePatch, events: SimEvent[]): void;
  dispose(): void;
}

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function createNetClient(callbacks: NetClientCallbacks): NetClient {
  let ws: WebSocket | null = null;
  let status: NetConnectionStatus = 'disconnected';
  let roomCode: string | null = null;
  let slot: 0 | 1 | null = null;
  let peerConnected = false;
  let pingMs = 0;
  let pingTimer: number | null = null;
  let pendingQueue: Record<string, unknown>[] = [];
  let disposed = false;

  const setStatus = (next: NetConnectionStatus): void => {
    if (status === next) return;
    status = next;
    callbacks.onStatusChange?.(next);
  };

  const stopPing = (): void => {
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  const startPing = (): void => {
    stopPing();
    pingTimer = window.setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
        } catch {
          // Ignore send errors on closing socket.
        }
      }
    }, 3000);
  };

  const sendRaw = (payload: Record<string, unknown>): void => {
    if (disposed) return;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // Ignore transient send errors.
      }
      return;
    }
    pendingQueue.push(payload);
    ensureSocket();
  };

  const ensureSocket = (): void => {
    if (disposed) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    setStatus('connecting');
    try {
      const socket = new WebSocket(getWsUrl());
      ws = socket;

      socket.addEventListener('open', () => {
        if (ws !== socket || disposed) return;
        setStatus('connected');
        startPing();
        const flush = pendingQueue;
        pendingQueue = [];
        for (const msg of flush) {
          try {
            socket.send(JSON.stringify(msg));
          } catch {
            // Ignore transient error.
          }
        }
      });

      socket.addEventListener('message', (ev) => {
        if (ws !== socket || disposed) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = msg.type;
        if (typeof type !== 'string') return;

        switch (type) {
          case 'pong': {
            const t = typeof msg.t === 'number' ? msg.t : performance.now();
            pingMs = Math.max(1, Math.round(performance.now() - t));
            callbacks.onPingMs?.(pingMs);
            break;
          }
          case 'room_created': {
            roomCode = String(msg.code ?? '');
            slot = 0;
            peerConnected = false;
            callbacks.onRoomCreated?.(roomCode, 0, msg.lobby as OnlineLobbyState);
            break;
          }
          case 'room_joined': {
            roomCode = String(msg.code ?? '');
            slot = 1;
            peerConnected = true;
            callbacks.onRoomJoined?.(roomCode, 1, msg.lobby as OnlineLobbyState);
            break;
          }
          case 'peer_joined': {
            peerConnected = true;
            callbacks.onPeerJoined?.(msg.lobby as OnlineLobbyState);
            break;
          }
          case 'peer_left': {
            peerConnected = false;
            callbacks.onPeerLeft?.();
            break;
          }
          case 'lobby_state': {
            callbacks.onLobbyState?.(msg.lobby as OnlineLobbyState);
            break;
          }
          case 'guest_fighter': {
            callbacks.onGuestFighter?.(
              msg.fighterId as FighterId,
              msg.lobby as OnlineLobbyState,
            );
            break;
          }
          case 'start_match': {
            callbacks.onStartMatch?.(msg.config as MatchConfig);
            break;
          }
          case 'return_to_lobby': {
            callbacks.onReturnToLobby?.(msg.lobby as OnlineLobbyState);
            break;
          }
          case 'remote_input': {
            if (msg.frame && typeof msg.frame === 'object') {
              callbacks.onRemoteInput?.(
                (msg.slot === 0 ? 0 : 1) as 0 | 1,
                typeof msg.tick === 'number' ? msg.tick : 0,
                msg.frame as InputFrame,
              );
            }
            break;
          }
          case 'state_sync': {
            if (msg.state && typeof msg.state === 'object') {
              callbacks.onStateSync?.(
                msg.state as OnlineStatePatch,
                Array.isArray(msg.events) ? (msg.events as SimEvent[]) : [],
              );
            }
            break;
          }
          case 'error': {
            callbacks.onError?.(
              typeof msg.message === 'string' ? msg.message : 'Online connection error.',
            );
            break;
          }
          default:
            break;
        }
      });

      socket.addEventListener('close', () => {
        if (ws !== socket) return;
        stopPing();
        ws = null;
        const hadRoom = roomCode !== null;
        setStatus('disconnected');
        if (hadRoom && !disposed) {
          peerConnected = false;
          callbacks.onPeerLeft?.();
        }
      });

      socket.addEventListener('error', () => {
        if (ws !== socket || disposed) return;
        callbacks.onError?.('Unable to connect to multiplayer server.');
      });
    } catch {
      setStatus('disconnected');
      callbacks.onError?.('WebSocket is unavailable in this browser.');
    }
  };

  return {
    getStatus: () => status,
    getRoomCode: () => roomCode,
    getSlot: () => slot,
    getPingMs: () => pingMs,
    hasPeer: () => peerConnected,

    createRoom(lobby) {
      sendRaw({ type: 'create_room', ...lobby });
    },
    joinRoom(code) {
      sendRaw({ type: 'join_room', code: code.trim().toUpperCase() });
    },
    leaveRoom() {
      if (ws && ws.readyState === WebSocket.OPEN && roomCode) {
        try {
          ws.send(JSON.stringify({ type: 'leave_room' }));
        } catch {
          // Ignore send errors.
        }
      }
      roomCode = null;
      slot = null;
      peerConnected = false;
    },
    sendLobbyState(lobby) {
      sendRaw({ type: 'lobby_state', ...lobby });
    },
    sendGuestFighter(fighterId) {
      sendRaw({ type: 'guest_fighter', fighterId });
    },
    sendStartMatch(config) {
      sendRaw({ type: 'start_match', config });
    },
    sendRematch(config) {
      sendRaw({ type: 'rematch', config });
    },
    sendReturnToLobby() {
      sendRaw({ type: 'return_to_lobby' });
    },
    sendInput(tick, frame) {
      if (ws && ws.readyState === WebSocket.OPEN && roomCode) {
        try {
          ws.send(JSON.stringify({ type: 'input', tick, frame }));
        } catch {
          // Drop single input frame on transient error.
        }
      }
    },
    sendStateSync(state, events) {
      if (ws && ws.readyState === WebSocket.OPEN && roomCode && slot === 0) {
        try {
          ws.send(JSON.stringify({ type: 'state_sync', state, events }));
        } catch {
          // Drop single sync snapshot on transient error.
        }
      }
    },
    dispose() {
      disposed = true;
      stopPing();
      pendingQueue = [];
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore close error.
        }
        ws = null;
      }
      roomCode = null;
      slot = null;
      peerConnected = false;
      setStatus('disconnected');
    },
  };
}
