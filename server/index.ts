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
  createRoomSchema,
  gameActionSchema,
  joinRoomSchema,
  reconnectRoomSchema,
} from './schemas.js';

export interface CreateServerOptions {
  corsOrigin?: string;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  serveStatic?: boolean;
  quiet?: boolean;
}

export interface VobacaServerInstance {
  app: express.Express;
  httpServer: http.Server;
  io: SocketIOServer;
  roomManager: RoomManager;
  listen: (port: number) => Promise<number>;
  close: () => Promise<void>;
}

export function createVobacaServer(
  options: CreateServerOptions = {}
): VobacaServerInstance {
  const corsOrigin = options.corsOrigin ?? process.env.CORS_ORIGIN ?? '*';
  const { cards, cardMap } = loadServerCardDatabase();
  if (!options.quiet) {
    console.log(`[Vobaca Server] Loaded ${cards.length} cards from cards.json`);
  }

  const app = express();
  app.use(express.json({ limit: '256kb' }));
  app.use(
    cors({
      origin: corsOrigin === '*' ? true : corsOrigin.split(','),
      credentials: true,
    })
  );

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: corsOrigin === '*' ? true : corsOrigin.split(','),
      credentials: true,
    },
  });

  const rateLimiter = new SocketRateLimiter(
    options.rateLimitMax ?? 35,
    options.rateLimitWindowMs ?? 5000
  );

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

  const roomManager = new RoomManager(cardMap, broadcastRoomState);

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
      const parsed = createRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(
          socket.id,
          parsed.error.issues[0]?.message ?? 'Dados inválidos para criar sala.',
          'INVALID_PAYLOAD'
        );
        return;
      }

      const res = roomManager.createRoom(
        socket.id,
        parsed.data.nickname,
        parsed.data.deck
      );
      if (!res.ok) {
        emitActionError(socket.id, res.error, 'CREATE_ROOM_FAILED');
        return;
      }

      socket.join(res.roomCode);
      socket.emit('room_created', {
        roomCode: res.roomCode,
        sessionToken: res.sessionToken,
        seat: res.seat,
      });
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
    });

    socket.on('join_room', (rawPayload: unknown) => {
      if (!guardRate()) return;
      const parsed = joinRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitActionError(
          socket.id,
          parsed.error.issues[0]?.message ??
            'Dados inválidos para entrar na sala.',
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
      broadcastRoomState(res.room);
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
      if (res.waitingForOpponent) {
        socket.emit('room_created', {
          roomCode: res.room.roomCode,
          sessionToken: parsed.data.sessionToken,
          seat: res.seat,
        });
      } else {
        socket.emit('room_reconnected', {
          roomCode: res.room.roomCode,
          seat: res.seat,
        });
        broadcastRoomState(res.room);
      }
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
    });

    socket.on('disconnect', () => {
      rateLimiter.clear(socket.id);
      roomManager.handleDisconnect(socket.id);
    });
  });

  const listen = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, () => {
        httpServer.off('error', reject);
        const addr = httpServer.address();
        const actualPort =
          typeof addr === 'object' && addr !== null ? addr.port : port;
        if (!options.quiet) {
          console.log(
            `[Vobaca Server] Listening on http://localhost:${actualPort}`
          );
        }
        resolve(actualPort);
      });
    });

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      roomManager.destroy();
      io.close(() => {
        httpServer.close(() => resolve());
      });
    });

  return { app, httpServer, io, roomManager, listen, close };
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
