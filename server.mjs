import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const DIST_DIR = resolve(__dirname, 'dist');
const PORT = Number(process.env.PORT || 8080);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
};

const server = createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
    return;
  }

  if (urlPath === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  let filePath = resolve(DIST_DIR, `.${urlPath}`);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(DIST_DIR, 'index.html');
  }

  const ext = extname(filePath).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  const cacheControl =
    ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  });
  createReadStream(filePath).pipe(res);
});

// ==================== ONLINE MULTIPLAYER WEBSOCKET RELAY ====================

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VALID_FIGHTERS = new Set(['frieren', 'fern', 'aura', 'ubel', 'serie']);
const VALID_ARENAS = new Set(['sanctuary', 'dungeon', 'citadel']);

/** @type {Map<string, { code: string, host: WebSocket | null, guest: WebSocket | null, lobby: { p1: string, p2: string, arenaId: string }, inMatch: boolean }>} */
const rooms = new Map();
/** @type {WeakMap<WebSocket, { roomCode: string | null, slot: 0 | 1 | null, isAlive: boolean }>} */
const socketMeta = new WeakMap();

function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    let code = '';
    for (let i = 0; i < 4; i += 1) {
      code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `F${Date.now().toString(36).slice(-3).toUpperCase()}`;
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send errors on closing sockets.
    }
  }
}

function leaveCurrentRoom(ws) {
  const meta = socketMeta.get(ws);
  if (!meta || !meta.roomCode) return;
  const code = meta.roomCode;
  const slot = meta.slot;
  meta.roomCode = null;
  meta.slot = null;

  const room = rooms.get(code);
  if (!room) return;

  if (slot === 0 && room.host === ws) {
    room.host = null;
  } else if (slot === 1 && room.guest === ws) {
    room.guest = null;
  }
  room.inMatch = false;

  const other = slot === 0 ? room.guest : room.host;
  if (other) {
    sendJson(other, { type: 'peer_left', slot });
  }
  if (!room.host && !room.guest) {
    rooms.delete(code);
  }
}

function sanitizeFighter(id, fallback) {
  return typeof id === 'string' && VALID_FIGHTERS.has(id) ? id : fallback;
}

function sanitizeArena(id, fallback) {
  return typeof id === 'string' && VALID_ARENAS.has(id) ? id : fallback;
}

function sanitizeConfig(raw, room) {
  const p1 = sanitizeFighter(raw?.fighters?.[0], room.lobby.p1);
  const p2 = sanitizeFighter(raw?.fighters?.[1], room.lobby.p2);
  const arenaId = sanitizeArena(raw?.arenaId, room.lobby.arenaId);
  const maxRounds =
    typeof raw?.maxRounds === 'number' && Number.isFinite(raw.maxRounds)
      ? Math.max(1, Math.min(5, Math.round(raw.maxRounds)))
      : 3;
  const seed = Math.floor(Math.random() * 0xffffffff) >>> 0;
  return {
    mode: 'online_2p',
    fighters: [p1, p2],
    arenaId,
    difficulty: 'normal',
    maxRounds,
    seed,
  };
}

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 64 * 1024,
});

wss.on('connection', (ws) => {
  socketMeta.set(ws, { roomCode: null, slot: null, isAlive: true });

  ws.on('pong', () => {
    const meta = socketMeta.get(ws);
    if (meta) meta.isAlive = true;
  });

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(typeof data === 'string' ? data : data.toString('utf8'));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

    const meta = socketMeta.get(ws);
    if (!meta) return;

    switch (msg.type) {
      case 'ping': {
        sendJson(ws, { type: 'pong', t: typeof msg.t === 'number' ? msg.t : Date.now() });
        break;
      }

      case 'create_room': {
        leaveCurrentRoom(ws);
        const code = generateRoomCode();
        const lobby = {
          p1: sanitizeFighter(msg.p1, 'frieren'),
          p2: sanitizeFighter(msg.p2, 'fern'),
          arenaId: sanitizeArena(msg.arenaId, 'sanctuary'),
        };
        rooms.set(code, { code, host: ws, guest: null, lobby, inMatch: false });
        meta.roomCode = code;
        meta.slot = 0;
        sendJson(ws, { type: 'room_created', code, slot: 0, lobby });
        break;
      }

      case 'join_room': {
        const rawCode = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
        if (rawCode.length !== 4) {
          sendJson(ws, { type: 'error', message: 'Enter a valid 4-character room code.' });
          return;
        }
        const room = rooms.get(rawCode);
        if (!room || !room.host) {
          sendJson(ws, { type: 'error', message: `Room "${rawCode}" not found.` });
          return;
        }
        if (room.guest && room.guest !== ws) {
          sendJson(ws, { type: 'error', message: `Room "${rawCode}" is full.` });
          return;
        }
        leaveCurrentRoom(ws);
        room.guest = ws;
        meta.roomCode = rawCode;
        meta.slot = 1;
        sendJson(ws, { type: 'room_joined', code: rawCode, slot: 1, lobby: room.lobby });
        sendJson(room.host, { type: 'peer_joined', slot: 1, lobby: room.lobby });
        break;
      }

      case 'leave_room': {
        leaveCurrentRoom(ws);
        break;
      }

      case 'lobby_state': {
        if (!meta.roomCode || meta.slot !== 0) return;
        const room = rooms.get(meta.roomCode);
        if (!room) return;
        room.lobby = {
          p1: sanitizeFighter(msg.p1, room.lobby.p1),
          p2: sanitizeFighter(msg.p2, room.lobby.p2),
          arenaId: sanitizeArena(msg.arenaId, room.lobby.arenaId),
        };
        if (room.guest) {
          sendJson(room.guest, { type: 'lobby_state', lobby: room.lobby });
        }
        break;
      }

      case 'guest_fighter': {
        if (!meta.roomCode || meta.slot !== 1) return;
        const room = rooms.get(meta.roomCode);
        if (!room) return;
        const fighterId = sanitizeFighter(msg.fighterId, room.lobby.p2);
        room.lobby.p2 = fighterId;
        if (room.host) {
          sendJson(room.host, { type: 'guest_fighter', fighterId, lobby: room.lobby });
        }
        break;
      }

      case 'start_match':
      case 'rematch': {
        if (!meta.roomCode || meta.slot !== 0) return;
        const room = rooms.get(meta.roomCode);
        if (!room || !room.host || !room.guest) {
          sendJson(ws, { type: 'error', message: 'Waiting for an opponent to join first.' });
          return;
        }
        const config = sanitizeConfig(msg.config, room);
        room.lobby = {
          p1: config.fighters[0],
          p2: config.fighters[1],
          arenaId: config.arenaId,
        };
        room.inMatch = true;
        sendJson(room.host, { type: 'start_match', config });
        sendJson(room.guest, { type: 'start_match', config });
        break;
      }

      case 'return_to_lobby': {
        if (!meta.roomCode) return;
        const room = rooms.get(meta.roomCode);
        if (!room) return;
        room.inMatch = false;
        if (room.host) sendJson(room.host, { type: 'return_to_lobby', lobby: room.lobby });
        if (room.guest) sendJson(room.guest, { type: 'return_to_lobby', lobby: room.lobby });
        break;
      }

      case 'input': {
        if (!meta.roomCode || meta.slot === null) return;
        const room = rooms.get(meta.roomCode);
        if (!room) return;
        const other = meta.slot === 0 ? room.guest : room.host;
        if (other) {
          sendJson(other, {
            type: 'remote_input',
            slot: meta.slot,
            tick: typeof msg.tick === 'number' ? msg.tick : 0,
            frame: msg.frame,
          });
        }
        break;
      }

      case 'state_sync': {
        if (!meta.roomCode || meta.slot !== 0) return;
        const room = rooms.get(meta.roomCode);
        if (!room || !room.guest) return;
        sendJson(room.guest, {
          type: 'state_sync',
          state: msg.state,
          events: Array.isArray(msg.events) ? msg.events : [],
        });
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(ws);
  });

  ws.on('error', () => {
    leaveCurrentRoom(ws);
  });
});

// Keep WebSocket connections clean and reap stale sockets.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    const meta = socketMeta.get(ws);
    if (!meta) continue;
    if (!meta.isAlive) {
      leaveCurrentRoom(ws);
      ws.terminate();
      continue;
    }
    meta.isAlive = false;
    try {
      ws.ping();
    } catch {
      leaveCurrentRoom(ws);
      ws.terminate();
    }
  }
}, 25000);

wss.on('close', () => {
  clearInterval(heartbeat);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Frieren — 3D Magic Duel (HTTP + WS) listening on http://0.0.0.0:${PORT}`);
});
