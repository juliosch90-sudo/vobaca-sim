import { io as ioc, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createVobacaServer,
  type PublicServerStats,
  type VobacaServerInstance,
} from '../../server/index.js';
import type { PublicRoomSummary } from '../../server/schemas.js';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import type {
  ActionErrorPayload,
  GameState,
  OnlineDeckPayload,
  PlayerId,
  RoomStatePayload,
} from '../../shared/types/game.js';

function presetPayload(idx: number): OnlineDeckPayload {
  return {
    name: PREBUILT_DECKS[idx].name,
    entries: PREBUILT_DECKS[idx].entries,
  };
}

function customPayload(): OnlineDeckPayload {
  // Valid 40-card custom deck (0 Events, 40 copies of HV-D01-001-EN)
  return {
    name: 'MySecretCustomComboDeck',
    entries: [{ cardId: 'HV-D01-001-EN', count: 40 }],
  };
}

function waitForEvent<T>(
  socket: Socket,
  event: string,
  timeoutMs = 5000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timeout aguardando evento "${event}"`));
    }, timeoutMs);
    const handler = (data: T) => {
      clearTimeout(timer);
      resolve(data);
    };
    socket.once(event, handler);
  });
}

function connectClient(baseUrl: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const sock = ioc(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    const timer = setTimeout(() => {
      sock.disconnect();
      reject(new Error('Timeout conectando socket.io-client'));
    }, 5000);
    sock.once('connect', () => {
      clearTimeout(timer);
      resolve(sock);
    });
    sock.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function assertStrictFogOfWar(
  received: RoomStatePayload,
  rawServerState: GameState
): void {
  const seat: PlayerId = received.seat;
  const oppSeat: PlayerId = seat === 'p1' ? 'p2' : 'p1';
  const st = received.state;
  const rawSelf = rawServerState.players[seat];
  const rawOpp = rawServerState.players[oppSeat];

  expect(st.players[oppSeat].hand).toEqual([]);
  expect(st.players[oppSeat].handCount).toBe(rawOpp.hand.length);
  expect(st.players[seat].hand.length).toBe(rawSelf.hand.length);
  expect(st.players[seat].deck).toEqual([]);
  expect(st.players[oppSeat].deck).toEqual([]);
  expect(st.players[seat].scoreArea).toEqual([]);
  expect(st.players[oppSeat].scoreArea).toEqual([]);

  const wireJson = JSON.stringify(received);
  for (const c of rawOpp.hand) expect(wireJson).not.toContain(c.uid);
  for (const c of rawOpp.deck) expect(wireJson).not.toContain(c.uid);
  for (const c of rawSelf.deck) expect(wireJson).not.toContain(c.uid);
  for (const c of rawSelf.scoreArea) expect(wireJson).not.toContain(c.uid);
  for (const c of rawOpp.scoreArea) expect(wireJson).not.toContain(c.uid);
}

describe('Lista de Salas Pública / Privada, Sanitização, Concorrência e Privacidade', () => {
  let srv: VobacaServerInstance;
  let baseUrl: string;
  const openSockets: Socket[] = [];

  const track = (s: Socket): Socket => {
    openSockets.push(s);
    return s;
  };

  beforeAll(async () => {
    srv = createVobacaServer({
      serveStatic: false,
      quiet: true,
      allowedOrigins: ['https://vobaca.gt.tc'],
      rateLimitMax: 500,
      createRoomRateLimitMax: 100,
      statsThrottleMs: 30,
      roomsThrottleMs: 30,
    });
    const port = await srv.listen(0);
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    for (const s of openSockets) {
      if (s.connected) s.disconnect();
    }
    await srv.close();
  });

  const fetchRooms = async (origin = 'https://vobaca.gt.tc') => {
    const res = await fetch(`${baseUrl}/api/rooms`, {
      headers: { Origin: origin },
    });
    const text = await res.text();
    return { res, text, json: JSON.parse(text) as PublicRoomSummary[] };
  };

  const fetchStats = async (origin = 'https://vobaca.gt.tc') => {
    const res = await fetch(`${baseUrl}/api/stats`, {
      headers: { Origin: origin },
    });
    const text = await res.text();
    return { res, text, json: JSON.parse(text) as PublicServerStats };
  };

  it('GET /api/rooms aplica CORS estrito, Cache-Control: no-store, oculta salas privadas e nunca vaza roomCode, deck ou IP', async () => {
    const sockPriv = track(await connectClient(baseUrl));
    const sockPub = track(await connectClient(baseUrl));

    // Legacy create_room omitting isPublic -> MUST default to private!
    const privCreatedP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
      isPublic: boolean;
      publicId?: string;
    }>(sockPriv, 'room_created');
    sockPriv.emit('create_room', {
      nickname: 'SecretPrivHost',
      deck: customPayload(),
    });
    const privCreated = await privCreatedP;
    expect(privCreated.isPublic).toBe(false);
    expect(privCreated.publicId).toBeUndefined();

    // Public room with custom deck
    const pubCreatedP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
      isPublic: boolean;
      publicId: string;
      deckType: string;
    }>(sockPub, 'room_created');
    sockPub.emit('create_room', {
      isPublic: true,
      hostName: 'OikawaHost',
      roomName: 'Mesa Aberta Oficial',
      tag: 'EN + JP',
      deck: customPayload(),
    });
    const pubCreated = await pubCreatedP;
    expect(pubCreated.isPublic).toBe(true);
    expect(pubCreated.publicId).toBeTruthy();
    expect(pubCreated.deckType).toBe('custom');

    // Allowed origin check
    const ok = await fetchRooms('https://vobaca.gt.tc');
    expect(ok.res.status).toBe(200);
    expect(ok.res.headers.get('cache-control')).toBe('no-store');
    expect(ok.res.headers.get('access-control-allow-origin')).toBe(
      'https://vobaca.gt.tc'
    );

    // Blocked origin check
    const blocked = await fetchRooms('https://evil.example.com');
    expect(blocked.res.status).toBe(200);
    expect(blocked.res.headers.get('access-control-allow-origin')).toBeNull();

    // Only the 1 public room appears, with strictly allowed fields
    expect(ok.json.length).toBe(1);
    const item = ok.json[0];
    expect(Object.keys(item).sort()).toEqual([
      'createdAt',
      'deckType',
      'hostName',
      'publicId',
      'roomName',
      'tag',
    ]);
    expect(item.publicId).toBe(pubCreated.publicId);
    expect(item.roomName).toBe('Mesa Aberta Oficial');
    expect(item.hostName).toBe('OikawaHost');
    expect(item.tag).toBe('EN + JP');
    expect(item.deckType).toBe('custom');

    // Zero leakage of private codes, deck names/IDs, session tokens, private hosts or IPs
    for (const secret of [
      privCreated.roomCode,
      pubCreated.roomCode,
      privCreated.sessionToken,
      pubCreated.sessionToken,
      'SecretPrivHost',
      'MySecretCustomComboDeck',
      'HV-D01-001-EN',
      '127.0.0.1',
    ]) {
      expect(ok.text).not.toContain(secret);
    }

    // GET /api/stats reports waitingRooms=2, publicWaitingRooms=1 and numeric-only keys + updatedAt
    const stats = await fetchStats();
    expect(Object.keys(stats.json).sort()).toEqual([
      'activeRooms',
      'connectedSockets',
      'playersInRooms',
      'playingRooms',
      'publicWaitingRooms',
      'updatedAt',
      'waitingRooms',
    ]);
    expect(stats.json.waitingRooms).toBe(2);
    expect(stats.json.publicWaitingRooms).toBe(1);
    expect(stats.text).not.toContain(privCreated.roomCode);
    expect(stats.text).not.toContain(pubCreated.roomCode);

    // Cleanup both rooms
    sockPriv.emit('cancel_room', {
      roomCode: privCreated.roomCode,
      sessionToken: privCreated.sessionToken,
    });
    sockPub.emit('cancel_room', {
      roomCode: pubCreated.roomCode,
      sessionToken: pubCreated.sessionToken,
    });
    await new Promise((r) => setTimeout(r, 80));
    expect((await fetchRooms()).json.length).toBe(0);
  });

  it('sanitiza roomName e hostName (<script>, quebras de linha, >32 chars) e aplica fallback de tag inválida para Casual', async () => {
    const sock = track(await connectClient(baseUrl));
    const createdP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
      roomName: string;
      hostName: string;
      tag: string;
      deckType: string;
    }>(sock, 'room_created');

    sock.emit('create_room', {
      isPublic: true,
      hostName: '<script>alert(1)</script>Kageyama\r\nTobio_Muito_Longo_1234567890',
      roomName:
        '<b><script>xss()</script></b>Torneio\nNacional\tDe\rVolei_Super_Extenso_123456789',
      tag: 'TAG_INVALIDA_HACK',
      deck: presetPayload(0),
    });

    const created = await createdP;
    expect(created.roomName).not.toContain('<script>');
    expect(created.roomName).not.toContain('alert');
    expect(created.roomName).not.toContain('\n');
    expect(created.roomName).not.toContain('\r');
    expect(created.roomName.length).toBeLessThanOrEqual(32);

    expect(created.hostName).not.toContain('<script>');
    expect(created.hostName).not.toContain('\n');
    expect(created.hostName.length).toBeLessThanOrEqual(24);

    expect(created.tag).toBe('Casual');
    expect(created.deckType).toBe('preset');

    // Empty/script-only roomName falls back to "Mesa aberta"
    const createdFallbackP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
      roomName: string;
    }>(sock, 'room_created');
    sock.emit('create_room', {
      isPublic: true,
      hostName: 'Hinata',
      roomName: '<script>evil()</script>',
      tag: 'Teste',
      deck: presetPayload(1),
    });
    const createdFallback = await createdFallbackP;
    expect(createdFallback.roomName).toBe('Mesa aberta');

    // Cancel and verify immediate removal
    const cancelledP = waitForEvent<{ roomCode: string }>(sock, 'room_cancelled');
    sock.emit('cancel_room', {
      roomCode: createdFallback.roomCode,
      sessionToken: createdFallback.sessionToken,
    });
    await cancelledP;
    expect((await fetchRooms()).json.length).toBe(0);
  });

  it('rejeita join_public_room em sala privada sem confirmar existência do código privado', async () => {
    const sockHost = track(await connectClient(baseUrl));
    const sockIntruder = track(await connectClient(baseUrl));

    const createdP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
    }>(sockHost, 'room_created');
    sockHost.emit('create_room', {
      isPublic: false,
      hostName: 'PrivHost',
      deck: presetPayload(0),
    });
    const created = await createdP;
    const rawRoom = srv.roomManager.getRoom(created.roomCode)!;
    expect(rawRoom.isPublic).toBe(false);

    // Intruder tries to join using the internal publicId of a private room
    const errP = waitForEvent<ActionErrorPayload>(sockIntruder, 'action_error');
    sockIntruder.emit('join_public_room', {
      publicId: rawRoom.publicId,
      playerName: 'Intruder',
      deck: presetPayload(1),
    });
    const err = await errP;
    expect(err.message).toBe('Esta mesa não está mais disponível.');
    expect(err.message).not.toContain(created.roomCode);

    // Room must remain untouched and waiting
    expect(rawRoom.seats.p2).toBeNull();
    expect(rawRoom.state).toBeNull();

    sockHost.emit('cancel_room', {
      roomCode: created.roomCode,
      sessionToken: created.sessionToken,
    });
    await new Promise((r) => setTimeout(r, 60));
  });

  it('resolve concorrência atomicamente (2 cliques simultâneos em join_public_room -> só 1 entra), remove da lista e preserva Fog of War', async () => {
    const sockHost = track(await connectClient(baseUrl));
    const sockJoiner1 = track(await connectClient(baseUrl));
    const sockJoiner2 = track(await connectClient(baseUrl));

    const createdP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
      publicId: string;
    }>(sockHost, 'room_created');
    sockHost.emit('create_room', {
      isPublic: true,
      hostName: 'AtsumuHost',
      roomName: 'Corrida Simultânea',
      tag: 'Casual',
      deck: presetPayload(2),
    });
    const created = await createdP;
    expect((await fetchRooms()).json.length).toBe(1);

    // Race both joiners simultaneously on the exact same publicId!
    const hostStateP = waitForEvent<RoomStatePayload>(sockHost, 'room_state');

    const raceOutcome = (sock: Socket) =>
      new Promise<
        | { kind: 'joined'; state: RoomStatePayload }
        | { kind: 'error'; err: ActionErrorPayload }
      >((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Race timeout')), 4000);
        const onState = (st: RoomStatePayload) => {
          clearTimeout(timer);
          sock.off('action_error', onErr);
          resolve({ kind: 'joined', state: st });
        };
        const onErr = (err: ActionErrorPayload) => {
          clearTimeout(timer);
          sock.off('room_state', onState);
          resolve({ kind: 'error', err });
        };
        sock.once('room_state', onState);
        sock.once('action_error', onErr);
      });

    const p1 = raceOutcome(sockJoiner1);
    const p2 = raceOutcome(sockJoiner2);

    sockJoiner1.emit('join_public_room', {
      publicId: created.publicId,
      playerName: 'JoinerUm',
      deck: presetPayload(0),
    });
    sockJoiner2.emit('join_public_room', {
      publicId: created.publicId,
      playerName: 'JoinerDois',
      deck: presetPayload(1),
    });

    const [res1, res2, hostState] = await Promise.all([p1, p2, hostStateP]);
    const joinedList = [res1, res2].filter((r) => r.kind === 'joined');
    const errList = [res1, res2].filter((r) => r.kind === 'error');

    expect(joinedList.length).toBe(1);
    expect(errList.length).toBe(1);
    if (errList[0].kind === 'error') {
      expect(errList[0].err.message).toBe('Esta mesa não está mais disponível.');
    }

    // Room must disappear IMMEDIATELY from GET /api/rooms
    const roomsAfterJoin = await fetchRooms();
    expect(roomsAfterJoin.json.length).toBe(0);
    const statsAfterJoin = await fetchStats();
    expect(statsAfterJoin.json.publicWaitingRooms).toBe(0);
    expect(statsAfterJoin.json.playingRooms).toBe(1);

    // Strict Fog of War check for BOTH host and winning joiner
    const serverRoom = srv.roomManager.getRoom(created.roomCode)!;
    expect(serverRoom.state).not.toBeNull();
    assertStrictFogOfWar(hostState, serverRoom.state!);
    if (joinedList[0].kind === 'joined') {
      assertStrictFogOfWar(joinedList[0].state, serverRoom.state!);
    }
  });
});
