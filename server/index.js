import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { GameEngine } from './gameEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const PORT = Number(process.env.PORT) || 3000;
const ROOM_IDLE_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours

function getLanIp() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push({ name, address: net.address });
      }
    }
  }
  const preferred =
    candidates.find((c) => c.name.startsWith('en')) ||
    candidates.find((c) => c.address.startsWith('192.168.')) ||
    candidates[0];
  return preferred ? preferred.address : '127.0.0.1';
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function normalizeRoomCode(raw) {
  const clean = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return clean || null;
}

function resolvePublicOrigin(req) {
  const forwardedHost = req.headers['x-forwarded-host'];
  const hostHeader = String(forwardedHost || req.headers.host || '').split(',')[0].trim();
  const isLocal =
    !hostHeader ||
    hostHeader.startsWith('localhost') ||
    hostHeader.startsWith('127.0.0.1');

  if (!isLocal) {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || (req.socket?.encrypted ? 'https' : 'http');
    return `${proto}://${hostHeader}`;
  }

  const lanIp = getLanIp();
  return `http://${lanIp}:${PORT}`;
}

const rooms = new Map(); // code -> { code, engine, hostSockets: Set, playerSockets: Map, lastActive }

function getOrCreateRoom(rawCode) {
  let code = normalizeRoomCode(rawCode);
  if (!code) {
    do {
      code = generateRoomCode();
    } while (rooms.has(code));
  }
  if (!rooms.has(code)) {
    rooms.set(code, {
      code,
      engine: new GameEngine(),
      hostSockets: new Set(),
      playerSockets: new Map(), // ws -> playerId
      lastActive: Date.now(),
    });
  }
  const room = rooms.get(code);
  room.lastActive = Date.now();
  return room;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.static(PUBLIC_DIR, { dotfiles: 'allow' }));

app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, rooms: rooms.size });
});

app.get('/', (_req, res) => {
  res.sendFile('host.html', { root: PUBLIC_DIR, dotfiles: 'allow' });
});

app.get('/play', (_req, res) => {
  res.sendFile('play.html', { root: PUBLIC_DIR, dotfiles: 'allow' });
});

app.get('/api/info', async (req, res) => {
  try {
    const roomCode = normalizeRoomCode(req.query.room) || generateRoomCode();
    const origin = resolvePublicOrigin(req);
    const playUrl = `${origin}/play?room=${encodeURIComponent(roomCode)}`;
    const qrDataUrl = await QRCode.toDataURL(playUrl, {
      width: 340,
      margin: 2,
      color: {
        dark: '#4c230d',
        light: '#ffffff',
      },
    });
    res.json({ roomCode, origin, playUrl, qrDataUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

function safeSend(ws, data) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(data));
  }
}

function broadcastRoom(room) {
  room.lastActive = Date.now();
  const hostState = { ...room.engine.getHostState(), roomCode: room.code };
  for (const ws of room.hostSockets) {
    safeSend(ws, { type: 'state', state: hostState });
  }
  for (const [ws, playerId] of room.playerSockets.entries()) {
    safeSend(ws, {
      type: 'state',
      state: { ...room.engine.getPlayerState(playerId), roomCode: room.code },
    });
  }
}

// 1-second server timer tick across all active rooms + idle cleanup
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.engine.tickSecond()) {
      broadcastRoom(room);
    }
    if (
      room.hostSockets.size === 0 &&
      room.playerSockets.size === 0 &&
      now - room.lastActive > ROOM_IDLE_TTL_MS
    ) {
      rooms.delete(code);
    }
  }
}, 1000);

wss.on('connection', (ws) => {
  let boundRoom = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    const { type, payload = {} } = msg;

    try {
      if (type === 'register_host') {
        const room = getOrCreateRoom(payload.roomCode);
        boundRoom = room;
        room.hostSockets.add(ws);
        safeSend(ws, { type: 'room_assigned', roomCode: room.code });
        safeSend(ws, {
          type: 'state',
          state: { ...room.engine.getHostState(), roomCode: room.code },
        });
        return;
      }

      if (type === 'join') {
        const room = getOrCreateRoom(payload.roomCode || 'MAIN');
        boundRoom = room;
        const player = room.engine.joinPlayer({
          playerId: payload.playerId,
          name: payload.name,
          avatar: payload.avatar,
        });
        room.playerSockets.set(ws, player.id);
        safeSend(ws, { type: 'joined', playerId: player.id, roomCode: room.code });
        broadcastRoom(room);
        return;
      }

      if (!boundRoom) return;
      const { engine } = boundRoom;
      const isHost = boundRoom.hostSockets.has(ws);
      const playerId = boundRoom.playerSockets.get(ws) || null;

      switch (type) {
        case 'add_local_player':
          if (isHost) engine.addLocalPlayer(payload);
          break;
        case 'remove_player':
          if (isHost) engine.removePlayer(payload.playerId);
          break;
        case 'update_settings':
          if (isHost) engine.updateSettings(payload);
          break;
        case 'return_to_lobby':
          if (isHost) engine.returnToLobby();
          break;

        // Race actions
        case 'start_race':
          if (isHost) engine.startRace(payload);
          break;
        case 'roll_dice':
          engine.rollDice(playerId, isHost);
          break;
        case 'toggle_host_crocodile_reveal':
          if (isHost) engine.toggleHostCrocodileReveal();
          break;
        case 'start_crocodile_timer':
          engine.startCrocodileTimer();
          break;
        case 'resolve_crocodile':
          if (isHost) engine.resolveCrocodile(Boolean(payload.guessed));
          break;
        case 'cast_fant_vote':
          if (playerId) engine.castFantVote(playerId, Boolean(payload.approved));
          break;
        case 'finalize_fant':
          if (isHost) {
            engine.finalizeFant(
              payload.overrideApproved === undefined ? null : Boolean(payload.overrideApproved)
            );
          }
          break;
        case 'cast_penalty_vote':
          if (playerId) engine.castPenaltyVote(playerId, payload.optionId);
          break;
        case 'finalize_penalty':
          if (isHost) engine.finalizePenalty(payload.optionId || null);
          break;
        case 'resolve_sabotage_target':
          engine.resolveSabotageTarget(payload.targetId);
          break;
        case 'cast_blitz_vote':
          if (playerId) engine.castBlitzVote(playerId, payload.targetId);
          break;
        case 'finalize_blitz':
          if (isHost) engine.finalizeBlitz();
          break;
        case 'continue_result':
          if (isHost) engine.continueFromResult();
          break;
        case 'skip_turn':
          if (isHost) engine.skipTurn();
          break;

        // Grinch actions
        case 'start_grinch':
          if (isHost) engine.startGrinch(payload);
          break;
        case 'toggle_grinch_pause':
          if (isHost) engine.toggleGrinchPause();
          break;
        case 'start_grinch_voting':
          if (isHost) engine.startGrinchVoting();
          break;
        case 'cast_grinch_vote':
          if (playerId) engine.castGrinchVote(playerId, payload.suspectId);
          break;
        case 'finalize_grinch_voting':
          if (isHost) engine.finalizeGrinchVoting();
          break;
        case 'resolve_grinch_tie':
          if (isHost) engine.resolveGrinchTie(payload.action);
          break;
        case 'resolve_grinch_last_chance':
          if (isHost) engine.resolveGrinchLastChance(Boolean(payload.guessedWord));
          break;

        default:
          return;
      }

      broadcastRoom(boundRoom);
    } catch (err) {
      safeSend(ws, { type: 'error', message: err.message });
    }
  });

  ws.on('close', () => {
    if (!boundRoom) return;
    boundRoom.hostSockets.delete(ws);
    const pid = boundRoom.playerSockets.get(ws);
    if (pid) {
      boundRoom.playerSockets.delete(ws);
      const stillOpen = [...boundRoom.playerSockets.values()].includes(pid);
      if (!stillOpen) {
        boundRoom.engine.setPlayerConnected(pid, false);
        broadcastRoom(boundRoom);
      }
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLanIp();
  console.log('');
  console.log('Новогодний сборник игр запущен!');
  console.log(`Экран ноутбука:  http://localhost:${PORT}`);
  console.log(`Для телефонов:   http://${lanIp}:${PORT}/play`);
  console.log('');
});
