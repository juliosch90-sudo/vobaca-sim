import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import type {
  ActionErrorPayload,
  RoomStatePayload,
} from '../shared/types/game.js';
import { loadServerCardDatabase } from './cardLoader.js';
import { SocketRateLimiter } from './rateLimit.js';
import { type OnlineRoom, RoomManager } from './roomManager.js';
import {
  cancelRoomSchema,
  chatMessageSchema,
  createRoomSchema,
  formatZodErrorPtBr,
  gameActionSchema,
  joinPublicRoomSchema,
  joinRoomSchema,
  leaveRoomSchema,
  reconnectRoomSchema,
  type PublicRoomSummary,
} from './schemas.js';

export interface PublicServerStats {
  connectedSockets: number;
  activeRooms: number;
  waitingRooms: number;
  publicWaitingRooms: number;
  playingRooms: number;
  playersInRooms: number;
  updatedAt: string;
}

export interface CreateServerOptions {
  allowedOrigins?: string[];
  host?: string;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  createRoomRateLimitMax?: number;
  httpRoomsRateLimitMax?: number;
  chatMinIntervalMs?: number;
  chatRateLimitMax?: number;
  statsThrottleMs?: number;
  roomsThrottleMs?: number;
  serveStatic?: boolean;
  quiet?: boolean;
}

export interface VobacaServerInstance {
  app: express.Express;
  httpServer: http.Server;
  io: SocketIOServer;
  roomManager: RoomManager;
  getPublicStats: () => PublicServerStats;
  getPublicRooms: () => PublicRoomSummary[];
  listen: (port: number, host?: string) => Promise<number>;
  close: () => Promise<void>;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'https://vobaca.gt.tc',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
];

function normalizeOrigin(origin: string): string {
  const cleaned = origin
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();
  if (!cleaned || cleaned === '*') return '';
  if (!/^https?:\/\//i.test(cleaned)) {
    return `https://${cleaned}`;
  }
  return cleaned;
}

function parseAllowedOrigins(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map(normalizeOrigin)
    .filter((o) => o.length > 0);
}

function isLocalLoopbackOrigin(origin: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

export function createVobacaServer(
  options: CreateServerOptions = {}
): VobacaServerInstance {
  const envRawOrigins =
    process.env.ALLOWED_ORIGINS ?? process.env.CORS_ORIGIN ?? '';
  const explicitOrigins =
    options.allowedOrigins !== undefined
      ? options.allowedOrigins.map(normalizeOrigin).filter((o) => o && o !== '*')
      : parseAllowedOrigins(envRawOrigins);

  const hasExplicitConfig =
    options.allowedOrigins !== undefined || envRawOrigins.trim().length > 0;
  const allowedOriginList =
    explicitOrigins.length > 0 ? explicitOrigins : DEFAULT_ALLOWED_ORIGINS;
  const allowedOriginSet = new Set(allowedOriginList);
  const allowDevLoopback =
    !hasExplicitConfig && process.env.NODE_ENV !== 'production';

  const corsOriginChecker: cors.CorsOptions['origin'] = (
    requestOrigin,
    callback
  ) => {
    // Allow non-browser / same-origin health checks & curl (no Origin header)
    if (!requestOrigin) {
      callback(null, true);
      return;
    }
    const normalized = normalizeOrigin(requestOrigin);
    if (
      allowedOriginSet.has(normalized) ||
      (allowDevLoopback && isLocalLoopbackOrigin(normalized))
    ) {
      callback(null, true);
      return;
    }
    // Reject cleanly without 500 Internal Server Error (omits Access-Control-Allow-Origin)
    callback(null, false);
  };

  const { cards, cardMap } = loadServerCardDatabase();
  if (!options.quiet) {
    console.log(`[Vobaca Server] Loaded ${cards.length} cards from cards.json`);
    console.log(
      `[Vobaca Server] Allowed CORS origins: ${allowedOriginList.join(', ')}`
    );
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));
  app.use(
    cors({
      origin: corsOriginChecker,
      credentials: false,
    })
  );

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: corsOriginChecker,
      credentials: false,
    },
  });

  const rateLimiter = new SocketRateLimiter(
    options.rateLimitMax ?? 35,
    options.rateLimitWindowMs ?? 5000
  );
  const createRoomRateLimiter = new SocketRateLimiter(
    options.createRoomRateLimitMax ?? 15,
    60_000
  );
  const httpRoomsRateLimiter = new SocketRateLimiter(
    options.httpRoomsRateLimitMax ?? 120,
    10_000
  );
  const chatRateLimiter = new SocketRateLimiter(
    options.chatRateLimitMax ?? 5,
    5_000
  );
  const chatMinIntervalMs = options.chatMinIntervalMs ?? 700;
  const lastChatSentAt = new Map<string, number>();

  function broadcastRoomState(room: OnlineRoom): void {
    const seats = [room.seats.p1, room.seats.p2];
    for (const seatObj of seats) {
      if (!seatObj || !seatObj.socketId || !seatObj.connected) continue;
      const sanitized = roomManager.getSanitizedStateForSeat(room, seatObj.seat);
      if (!sanitized) continue;

      const payload: RoomStatePayload = {
        roomCode: room.roomCode,
        seat: seatObj.seat,
        state: sanitized,
        opponentDisconnectedUntil: roomManager.getOpponentDisconnectDeadline(
          room,
          seatObj.seat
        ),
      };
      io.to(seatObj.socketId).emit('room_state', payload);
    }
  }

  const statsThrottleMs = options.statsThrottleMs ?? 1000;
  let lastStatsBroadcastAt = 0;
  let statsBroadcastTimer: NodeJS.Timeout | null = null;

  const roomsThrottleMs = options.roomsThrottleMs ?? 250;
  let lastRoomsBroadcastAt = 0;
  let roomsBroadcastTimer: NodeJS.Timeout | null = null;

  const roomManager = new RoomManager(
    cardMap,
    broadcastRoomState,
    () => {
      scheduleStatsBroadcast();
    },
    () => {
      scheduleRoomsBroadcast();
    }
  );

  function getPublicStats(): PublicServerStats {
    const roomStats = roomManager.getRoomStatsSummary();
    return {
      connectedSockets: io.engine.clientsCount,
      activeRooms: roomStats.activeRooms,
      waitingRooms: roomStats.waitingRooms,
      publicWaitingRooms: roomStats.publicWaitingRooms,
      playingRooms: roomStats.playingRooms,
      playersInRooms: roomStats.playersInRooms,
      updatedAt: new Date().toISOString(),
    };
  }

  function getPublicRooms(): PublicRoomSummary[] {
    return roomManager.getPublicWaitingRooms();
  }

  function scheduleStatsBroadcast(): void {
    const now = Date.now();
    const elapsed = now - lastStatsBroadcastAt;
    if (elapsed >= statsThrottleMs) {
      if (statsBroadcastTimer) {
        clearTimeout(statsBroadcastTimer);
        statsBroadcastTimer = null;
      }
      lastStatsBroadcastAt = now;
      io.emit('stats:update', getPublicStats());
      return;
    }

    if (!statsBroadcastTimer) {
      const waitMs = Math.max(10, statsThrottleMs - elapsed);
      statsBroadcastTimer = setTimeout(() => {
        statsBroadcastTimer = null;
        lastStatsBroadcastAt = Date.now();
        io.emit('stats:update', getPublicStats());
      }, waitMs);
      statsBroadcastTimer.unref();
    }
  }

  function scheduleRoomsBroadcast(): void {
    const now = Date.now();
    const elapsed = now - lastRoomsBroadcastAt;
    if (elapsed >= roomsThrottleMs) {
      if (roomsBroadcastTimer) {
        clearTimeout(roomsBroadcastTimer);
        roomsBroadcastTimer = null;
      }
      lastRoomsBroadcastAt = now;
      io.emit('rooms_updated', getPublicRooms());
      return;
    }

    if (!roomsBroadcastTimer) {
      const waitMs = Math.max(10, roomsThrottleMs - elapsed);
      roomsBroadcastTimer = setTimeout(() => {
        roomsBroadcastTimer = null;
        lastRoomsBroadcastAt = Date.now();
        io.emit('rooms_updated', getPublicRooms());
      }, waitMs);
      roomsBroadcastTimer.unref();
    }
  }

  function emitActionError(
    socketId: string,
    message: string,
    code?: string
  ): void {
    const payload: ActionErrorPayload = { message, code };
    io.to(socketId).emit('action_error', payload);
  }

  // ==========================================================================
  // HTTP ROUTES (+ Static SPA serving in Production / Single Container)
  // ==========================================================================
  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      activeRooms: roomManager.getActiveRoomCount(),
    });
  });

  app.get('/api/stats', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(getPublicStats());
  });

  app.get('/api/rooms', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!httpRoomsRateLimiter.allow(clientIp)) {
      res.status(429).json({
        error: 'Muitas consultas de salas em sequência. Aguarde um instante.',
      });
      return;
    }
    res.status(200).json(getPublicRooms());
  });

  if (options.serveStatic !== false) {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      const staticCacheHeader = 'public, max-age=604800, immutable';
      app.use(
        '/cards',
        express.static(path.join(distDir, 'cards'), {
          setHeaders: (res) => {
            res.setHeader('Cache-Control', staticCacheHeader);
          },
        })
      );
      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          setHeaders: (res) => {
            res.setHeader('Cache-Control', staticCacheHeader);
          },
        })
      );
      app.use(
        '/data',
        express.static(path.join(distDir, 'data'), {
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('cards-manifest.json')) {
              res.setHeader('Cache-Control', 'no-cache');
            } else {
              res.setHeader('Cache-Control', 'public, max-age=86400');
            }
          },
        })
      );
      app.use(
        express.static(distDir, {
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        })
      );
      app.get('/{*splat}', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
          return next();
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // ==========================================================================
  // SOCKET.IO ZERO-TRUST MULTIPLAYER HANDLERS
  // ==========================================================================
  io.on('connection', (socket) => {
    // Send initial public stats & public rooms snapshot immediately to the newly connected client
    socket.emit('stats:update', getPublicStats());
    socket.emit('rooms_updated', getPublicRooms());
    scheduleStatsBroadcast();

    const guardRate = (): boolean => {
      if (!rateLimiter.allow(socket.id)) {
        emitActionError(
          socket.id,
          'Muitas requisições em sequência. Aguarde um instante.',
          'RATE_LIMITED'
        );
        return false;
      }
      return true;
    };

    socket.on('create_room', (rawPayload: unknown) => {
      if (!guardRate()) return;
      if (!createRoomRateLimiter.allow(socket.id)) {
        emitActionError(
          socket.id,
          'Você criou muitas salas em sequência. Aguarde alguns segundos.',
          'RATE_LIMITED'
        );
        return;
      }
      const parsed = createRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(
          socket.id,
          formatZodErrorPtBr(parsed.error, 'Dados inválidos para criar sala.'),
          'INVALID_PAYLOAD'
        );
        return;
      }

      const nickname = parsed.data.hostName ?? parsed.data.nickname ?? 'Jogador 1';
      const res = roomManager.createRoom(socket.id, nickname, parsed.data.deck, {
        isPublic: parsed.data.isPublic,
        roomName: parsed.data.roomName,
        hostName: parsed.data.hostName ?? parsed.data.nickname,
        tag: parsed.data.tag,
      });
      if (!res.ok) {
        emitActionError(socket.id, res.error, 'CREATE_ROOM_FAILED');
        return;
      }

      socket.join(res.roomCode);
      socket.emit('room_created', {
        roomCode: res.roomCode,
        sessionToken: res.sessionToken,
        seat: res.seat,
        isPublic: res.isPublic,
        publicId: res.isPublic ? res.publicId : undefined,
        roomName: res.roomName,
        hostName: res.hostName,
        tag: res.tag,
        deckType: res.deckType,
      });
      scheduleStatsBroadcast();
    });

    socket.on('cancel_room', (rawPayload: unknown) => {
      if (!guardRate()) return;
      const parsed = cancelRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(socket.id, 'Dados inválidos para cancelar sala.');
        return;
      }

      const res = roomManager.cancelWaitingRoom(
        socket.id,
        parsed.data.roomCode,
        parsed.data.sessionToken
      );
      if (!res.ok) {
        emitActionError(socket.id, res.error);
        return;
      }
      socket.leave(parsed.data.roomCode);
      socket.emit('room_cancelled', { roomCode: parsed.data.roomCode });
      scheduleStatsBroadcast();
    });

    socket.on('leave_room', (rawPayload: unknown) => {
      if (!guardRate()) return;
      const parsed = leaveRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(socket.id, 'Dados inválidos para sair da sala.');
        return;
      }

      const res = roomManager.leaveRoom(
        socket.id,
        parsed.data?.roomCode,
        parsed.data?.sessionToken
      );
      if (!res.ok) {
        emitActionError(socket.id, res.error);
        return;
      }
      if (res.roomCode) {
        socket.leave(res.roomCode);
        socket.emit('room_cancelled', { roomCode: res.roomCode });
      }
      scheduleStatsBroadcast();
    });

    socket.on('join_room', (rawPayload: unknown) => {
      if (!guardRate()) return;
      const parsed = joinRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(
          socket.id,
          formatZodErrorPtBr(
            parsed.error,
            'Dados inválidos para entrar na sala.'
          ),
          'INVALID_PAYLOAD'
        );
        return;
      }

      const res = roomManager.joinRoom(
        socket.id,
        parsed.data.roomCode,
        parsed.data.nickname,
        parsed.data.deck
      );
      if (!res.ok) {
        emitActionError(socket.id, res.error, 'JOIN_ROOM_FAILED');
        return;
      }

      socket.join(res.roomCode);
      socket.emit('room_joined', {
        roomCode: res.roomCode,
        sessionToken: res.sessionToken,
        seat: res.seat,
      });
      if (res.room.chatHistory.length > 0) {
        socket.emit('chat_history', res.room.chatHistory);
      }
      broadcastRoomState(res.room);
      scheduleStatsBroadcast();
    });

    socket.on('join_public_room', (rawPayload: unknown) => {
      if (!guardRate()) return;
      const parsed = joinPublicRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(
          socket.id,
          formatZodErrorPtBr(
            parsed.error,
            'Dados inválidos para entrar na mesa pública.'
          ),
          'INVALID_PAYLOAD'
        );
        return;
      }

      const playerName =
        parsed.data.playerName ?? parsed.data.nickname ?? 'Jogador 2';
      const res = roomManager.joinPublicRoom(
        socket.id,
        parsed.data.publicId,
        playerName,
        parsed.data.deck
      );
      if (!res.ok) {
        emitActionError(socket.id, res.error, 'JOIN_PUBLIC_ROOM_FAILED');
        return;
      }

      socket.join(res.roomCode);
      socket.emit('room_joined', {
        roomCode: res.roomCode,
        sessionToken: res.sessionToken,
        seat: res.seat,
      });
      if (res.room.chatHistory.length > 0) {
        socket.emit('chat_history', res.room.chatHistory);
      }
      broadcastRoomState(res.room);
      scheduleStatsBroadcast();
    });

    socket.on('reconnect_room', (rawPayload: unknown) => {
      if (!guardRate()) return;
      const parsed = reconnectRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(
          socket.id,
          'Sessão inválida para reconexão.',
          'RECONNECT_INVALID'
        );
        return;
      }

      const res = roomManager.reconnectRoom(
        socket.id,
        parsed.data.roomCode,
        parsed.data.sessionToken
      );
      if (!res.ok) {
        emitActionError(socket.id, res.error, 'RECONNECT_FAILED');
        return;
      }

      socket.join(res.room.roomCode);
      socket.emit('chat_history', res.room.chatHistory);
      if (res.waitingForOpponent) {
        socket.emit('room_created', {
          roomCode: res.room.roomCode,
          sessionToken: parsed.data.sessionToken,
          seat: res.seat,
          isPublic: res.room.isPublic,
          publicId: res.room.isPublic ? res.room.publicId : undefined,
          roomName: res.room.roomName,
          hostName: res.room.hostName,
          tag: res.room.tag,
          deckType: res.room.deckType,
        });
      } else {
        socket.emit('room_reconnected', {
          roomCode: res.room.roomCode,
          seat: res.seat,
        });
        broadcastRoomState(res.room);
      }
      scheduleStatsBroadcast();
    });

    socket.on('game_action', (rawPayload: unknown) => {
      if (!guardRate()) return;

      // Explicit rejection of forbidden MANUAL_ADJUST in Online mode!
      if (
        typeof rawPayload === 'object' &&
        rawPayload !== null &&
        'type' in rawPayload &&
        (rawPayload as { type: unknown }).type === 'MANUAL_ADJUST'
      ) {
        emitActionError(
          socket.id,
          'Ajustes manuais de poder ou cartas são proibidos em partidas Online.',
          'FORBIDDEN_ACTION'
        );
        return;
      }

      const parsed = gameActionSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(
          socket.id,
          'Ação malformada ou não permitida no modo Online.',
          'INVALID_ACTION'
        );
        return;
      }

      const res = roomManager.handleGameAction(socket.id, parsed.data);
      if (!res.ok) {
        emitActionError(socket.id, res.error, 'ACTION_REJECTED');
        return;
      }

      broadcastRoomState(res.room);
      if (res.room.state?.phase === 'GAME_OVER') {
        scheduleStatsBroadcast();
      }
    });

    socket.on('chat_message', (rawPayload: unknown) => {
      if (!guardRate()) return;
      const now = Date.now();
      const prevSent = lastChatSentAt.get(socket.id) ?? 0;
      if (chatMinIntervalMs > 0 && now - prevSent < chatMinIntervalMs) {
        emitActionError(
          socket.id,
          'Aguarde um instante antes de enviar outra mensagem.',
          'CHAT_RATE_LIMITED'
        );
        return;
      }
      if (!chatRateLimiter.allow(socket.id)) {
        emitActionError(
          socket.id,
          'Limite de mensagens atingido (máx. 5 em 5s). Aguarde um instante.',
          'CHAT_RATE_LIMITED'
        );
        return;
      }

      const parsed = chatMessageSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(socket.id, 'Mensagem inválida.', 'INVALID_CHAT');
        return;
      }

      const res = roomManager.addChatMessage(socket.id, parsed.data.text);
      if (!res.ok) {
        if (!res.ignore) {
          emitActionError(socket.id, res.error, 'CHAT_REJECTED');
        }
        return;
      }

      lastChatSentAt.set(socket.id, now);
      // Deliver STRICTLY to the 2 seats of this room (never global or cross-room)
      const seats = [res.room.seats.p1, res.room.seats.p2];
      for (const seatObj of seats) {
        if (seatObj && seatObj.socketId && seatObj.connected) {
          io.to(seatObj.socketId).emit('chat_message', res.message);
        }
      }
    });

    socket.on('disconnect', () => {
      rateLimiter.clear(socket.id);
      createRoomRateLimiter.clear(socket.id);
      chatRateLimiter.clear(socket.id);
      lastChatSentAt.delete(socket.id);
      roomManager.handleDisconnect(socket.id);
      scheduleStatsBroadcast();
    });
  });

  const listen = (
    port: number,
    host = options.host ?? '0.0.0.0'
  ): Promise<number> =>
    new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, host, () => {
        httpServer.off('error', reject);
        const addr = httpServer.address();
        const actualPort =
          typeof addr === 'object' && addr !== null ? addr.port : port;
        if (!options.quiet) {
          console.log(
            `[Vobaca Server] Listening on http://${host}:${actualPort}`
          );
        }
        resolve(actualPort);
      });
    });

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      if (statsBroadcastTimer) {
        clearTimeout(statsBroadcastTimer);
        statsBroadcastTimer = null;
      }
      if (roomsBroadcastTimer) {
        clearTimeout(roomsBroadcastTimer);
        roomsBroadcastTimer = null;
      }
      roomManager.destroy();
      io.close(() => {
        httpServer.close(() => resolve());
      });
    });

  return {
    app,
    httpServer,
    io,
    roomManager,
    getPublicStats,
    getPublicRooms,
    listen,
    close,
  };
}

// Direct entry point detection (works with `node dist-server/server/index.js` & `tsx watch server/index.ts`)
const isDirectEntry =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const PORT = Number(process.env.PORT ?? 3001);
  const instance = createVobacaServer();
  void instance.listen(PORT);
}
