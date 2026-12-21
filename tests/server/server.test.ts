import { io as ioc, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createVobacaServer,
  type PublicServerStats,
  type VobacaServerInstance,
} from '../../server/index.js';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import type {
  ActionErrorPayload,
  GameState,
  OnlineDeckPayload,
  PlayerId,
  RoomStatePayload,
} from '../../shared/types/game.js';

function toPayload(idx: number): OnlineDeckPayload {
  return {
    name: PREBUILT_DECKS[idx].name,
    entries: PREBUILT_DECKS[idx].entries,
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

/**
 * Strict Fog-of-War assertion comparing what the client received over the wire
 * against the server's authoritative GameState.
 */
function assertStrictFogOfWar(
  received: RoomStatePayload,
  rawServerState: GameState
): void {
  const seat: PlayerId = received.seat;
  const oppSeat: PlayerId = seat === 'p1' ? 'p2' : 'p1';
  const st = received.state;
  const rawSelf = rawServerState.players[seat];
  const rawOpp = rawServerState.players[oppSeat];

  // Structural guarantees
  expect(st.players[oppSeat].hand).toEqual([]);
  expect(st.players[oppSeat].handCount).toBe(rawOpp.hand.length);
  expect(st.players[seat].hand.length).toBe(rawSelf.hand.length);

  expect(st.players[seat].deck).toEqual([]);
  expect(st.players[seat].deckCount).toBe(rawSelf.deck.length);
  expect(st.players[oppSeat].deck).toEqual([]);
  expect(st.players[oppSeat].deckCount).toBe(rawOpp.deck.length);

  expect(st.players[seat].scoreArea).toEqual([]);
  expect(st.players[seat].scoreCount).toBe(rawSelf.scoreArea.length);
  expect(st.players[oppSeat].scoreArea).toEqual([]);
  expect(st.players[oppSeat].scoreCount).toBe(rawOpp.scoreArea.length);

  expect(st.actionQueue).toEqual([]);

  // Deep wire-level leakage check: NONE of opponent's hand UIDs, neither player's
  // hidden deck UIDs, nor neither player's face-down score UIDs may appear in raw JSON!
  const wireJson = JSON.stringify(received);

  for (const c of rawOpp.hand) {
    expect(wireJson).not.toContain(c.uid);
  }
  for (const c of rawSelf.scoreArea) {
    expect(wireJson).not.toContain(c.uid);
  }
  for (const c of rawOpp.scoreArea) {
    expect(wireJson).not.toContain(c.uid);
  }
  for (const c of rawOpp.deck) {
    expect(wireJson).not.toContain(c.uid);
  }
  for (const c of rawSelf.deck) {
    expect(wireJson).not.toContain(c.uid);
  }

  // If opponent owns a pendingPrompt, client MUST NOT receive it!
  if (rawServerState.pendingPrompt && rawServerState.pendingPrompt.playerId === oppSeat) {
    expect(st.pendingPrompt).toBeNull();
    expect(st.opponentPendingPrompt).toBe(true);
    if (rawServerState.pendingPrompt.type === 'SEARCH_TOP_DECK') {
      for (const rev of rawServerState.pendingPrompt.revealedCards) {
        expect(wireJson).not.toContain(rev.uid);
      }
    }
  }
}

describe('Fase 2 — Servidor Online Autorizado, Fog of War, Zero Trust e Reconexão', () => {
  let srv: VobacaServerInstance;
  let port: number;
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
      rateLimitMax: 500,
    });
    port = await srv.listen(0);
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    for (const s of openSockets) {
      if (s.connected) s.disconnect();
    }
    await srv.close();
  });

  it('responde 200 OK em GET /api/health com activeRooms', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; activeRooms: number };
    expect(body.status).toBe('ok');
    expect(typeof body.activeRooms).toBe('number');
  });

  it('configura Cache-Control immutable (7d) em /cards/ e /assets/ e no-cache em index.html', async () => {
    const staticSrv = createVobacaServer({
      serveStatic: true,
      quiet: true,
    });
    const staticPort = await staticSrv.listen(0);
    const staticBase = `http://127.0.0.1:${staticPort}`;
    try {
      const cardRes = await fetch(`${staticBase}/cards/HV-D01-001-EN.webp`);
      expect(cardRes.status).toBe(200);
      expect(cardRes.headers.get('cache-control')).toBe(
        'public, max-age=604800, immutable'
      );

      const indexRes = await fetch(`${staticBase}/`);
      expect(indexRes.status).toBe(200);
      expect(indexRes.headers.get('cache-control')).toBe('no-cache');

      const spaRes = await fetch(`${staticBase}/alguma-rota-spa`);
      expect(spaRes.status).toBe(200);
      expect(spaRes.headers.get('cache-control')).toBe('no-cache');
    } finally {
      await staticSrv.close();
    }
  });

  it('restringe CORS estritamente às origens em ALLOWED_ORIGINS (sem wildcard "*")', async () => {
    const corsSrv = createVobacaServer({
      serveStatic: false,
      quiet: true,
      allowedOrigins: ['https://vobaca.gt.tc'],
    });
    const corsPort = await corsSrv.listen(0);
    const corsBase = `http://127.0.0.1:${corsPort}`;
    try {
      const okRes = await fetch(`${corsBase}/api/health`, {
        headers: { Origin: 'https://vobaca.gt.tc' },
      });
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get('access-control-allow-origin')).toBe(
        'https://vobaca.gt.tc'
      );

      const blockedRes = await fetch(`${corsBase}/api/health`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(blockedRes.headers.get('access-control-allow-origin')).toBeNull();
    } finally {
      await corsSrv.close();
    }
  });

  it('rejeita decks inválidos (39 cartas, 9 Eventos, ID falso) e payloads malformados sem derrubar o servidor', async () => {
    const c = track(await connectClient(baseUrl));

    // 1. 39 cards
    const err39P = waitForEvent<ActionErrorPayload>(c, 'action_error');
    c.emit('create_room', {
      nickname: 'Hacker39',
      deck: {
        name: '39',
        entries: [{ cardId: 'HV-D01-001-EN', count: 39 }],
      },
    });
    const err39 = await err39P;
    expect(err39.code).toBe('CREATE_ROOM_FAILED');

    // 2. 9 Events + 31 Characters
    const err9EvP = waitForEvent<ActionErrorPayload>(c, 'action_error');
    c.emit('create_room', {
      nickname: 'Hacker9Ev',
      deck: {
        name: '9Ev',
        entries: [
          { cardId: 'HV-D01-011-EN', count: 9 },
          { cardId: 'HV-D01-001-EN', count: 31 },
        ],
      },
    });
    const err9Ev = await err9EvP;
    expect(err9Ev.code).toBe('CREATE_ROOM_FAILED');

    // 3. Fake card ID
    const errFakeP = waitForEvent<ActionErrorPayload>(c, 'action_error');
    c.emit('create_room', {
      nickname: 'HackerFake',
      deck: {
        name: 'Fake',
        entries: [{ cardId: 'HV-FAKE-999-EN', count: 40 }],
      },
    });
    const errFake = await errFakeP;
    expect(errFake.code).toBe('CREATE_ROOM_FAILED');

    // 3b. join_room with invalid deck (9 Events) MUST also be rejected!
    const host = track(await connectClient(baseUrl));
    const hostCreatedP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
      seat: PlayerId;
    }>(host, 'room_created');
    host.emit('create_room', { nickname: 'ValidHost', deck: toPayload(0) });
    const hostCreated = await hostCreatedP;

    const joinBadP = waitForEvent<ActionErrorPayload>(c, 'action_error');
    c.emit('join_room', {
      roomCode: hostCreated.roomCode,
      nickname: 'BadJoiner',
      deck: {
        name: 'Bad9Ev',
        entries: [
          { cardId: 'HV-D01-011-EN', count: 9 },
          { cardId: 'HV-D01-001-EN', count: 31 },
        ],
      },
    });
    const joinBad = await joinBadP;
    expect(joinBad.code).toBe('JOIN_ROOM_FAILED');

    const cancelHostP = waitForEvent<{ roomCode: string }>(host, 'room_cancelled');
    host.emit('cancel_room', {
      roomCode: hostCreated.roomCode,
      sessionToken: hostCreated.sessionToken,
    });
    await cancelHostP;
    host.disconnect();

    // 4. Malformed payloads (null, missing fields, wrong types) MUST return clean PT-BR messages (never English Zod defaults)
    const englishZodRe = /^(Invalid input|Too big|Too small|Expected |Required|Unrecognized)/i;
    for (const bad of [
      null,
      undefined,
      12345,
      {},
      { nickname: '' },
      { nickname: 12345, deck: toPayload(0) },
      { nickname: 'Host', roomName: 'A'.repeat(200), deck: toPayload(0) },
      {
        nickname: 'Host41',
        deck: { name: '41', entries: [{ cardId: 'HV-D01-001-EN', count: 41 }] },
      },
    ]) {
      const errP = waitForEvent<ActionErrorPayload>(c, 'action_error');
      c.emit('create_room', bad);
      const err = await errP;
      expect(err.code).toBe('INVALID_PAYLOAD');
      expect(err.message).not.toMatch(englishZodRe);
    }

    const badPublicP = waitForEvent<ActionErrorPayload>(c, 'action_error');
    c.emit('join_public_room', {
      publicId: '../../etc/passwd',
      nickname: 'Guest',
      deck: toPayload(0),
    });
    const badPublic = await badPublicP;
    expect(badPublic.code).toBe('INVALID_PAYLOAD');
    expect(badPublic.message).toContain('Identificador de mesa inválido');
    expect(badPublic.message).not.toMatch(englishZodRe);

    // 5. Malformed game_action must NOT crash server
    const badActP = waitForEvent<ActionErrorPayload>(c, 'action_error');
    c.emit('game_action', { type: 'EXPLODE_SERVER', foo: [1, 2, 3] });
    const badAct = await badActP;
    expect(badAct.code).toBe('INVALID_ACTION');

    // Server still healthy!
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    c.disconnect();
  });

  it('cria e cancela sala de espera limpando activeRooms corretamente', async () => {
    const before = srv.roomManager.getActiveRoomCount();
    const c = track(await connectClient(baseUrl));

    const createdP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
      seat: PlayerId;
    }>(c, 'room_created');
    c.emit('create_room', { nickname: 'Host', deck: toPayload(0) });
    const created = await createdP;

    expect(created.roomCode).toHaveLength(6);
    expect(srv.roomManager.getActiveRoomCount()).toBe(before + 1);

    const cancelledP = waitForEvent<{ roomCode: string }>(c, 'room_cancelled');
    c.emit('cancel_room', {
      roomCode: created.roomCode,
      sessionToken: created.sessionToken,
    });
    const cancelled = await cancelledP;
    expect(cancelled.roomCode).toBe(created.roomCode);
    expect(srv.roomManager.getActiveRoomCount()).toBe(before);
    c.disconnect();
  });

  it('valida Fog of War em todas as fases (Mulligan, Serve, Receive, Set, Attack, Defense Choice, Block, Search Prompt, Interval), Zero Trust e Reconexão', async () => {
    const p1Sock = track(await connectClient(baseUrl));
    const p2Sock = track(await connectClient(baseUrl));

    // Create room (P1 = Karasuno)
    const createdP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
      seat: PlayerId;
    }>(p1Sock, 'room_created');
    p1Sock.emit('create_room', { nickname: 'Alice', deck: toPayload(0) });
    const p1Session = await createdP;

    // Join room (P2 = Nekoma)
    const p1State0P = waitForEvent<RoomStatePayload>(p1Sock, 'room_state');
    const p2State0P = waitForEvent<RoomStatePayload>(p2Sock, 'room_state');
    const joinedP = waitForEvent<{
      roomCode: string;
      sessionToken: string;
      seat: PlayerId;
    }>(p2Sock, 'room_joined');

    p2Sock.emit('join_room', {
      roomCode: p1Session.roomCode,
      nickname: 'Bob',
      deck: toPayload(1),
    });
    const [p2Session, p1State0, p2State0] = await Promise.all([
      joinedP,
      p1State0P,
      p2State0P,
    ]);

    const room = srv.roomManager.getRoom(p1Session.roomCode)!;
    expect(room.state).not.toBeNull();
    expect(p1State0.state.phase).toBe('MULLIGAN');
    assertStrictFogOfWar(p1State0, room.state!);
    assertStrictFogOfWar(p2State0, room.state!);

    // Zero Trust: MANUAL_ADJUST MUST be strictly forbidden!
    const manualErrP = waitForEvent<ActionErrorPayload>(p1Sock, 'action_error');
    p1Sock.emit('game_action', { type: 'MANUAL_ADJUST', stat: 'attack', delta: 99 });
    const manualErr = await manualErrP;
    expect(manualErr.code).toBe('FORBIDDEN_ACTION');

    // Complete Mulligan for both (await BOTH sockets on every broadcast!)
    await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        p1Sock.emit('game_action', { type: 'MULLIGAN_SUBMIT', cardUids: [] })
      ),
    ]);

    const [p1Serve, p2Serve] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        p2Sock.emit('game_action', { type: 'MULLIGAN_SUBMIT', cardUids: [] })
      ),
    ]);

    expect(p1Serve.state.phase).toBe('SERVE');
    assertStrictFogOfWar(p1Serve, room.state!);
    assertStrictFogOfWar(p2Serve, room.state!);

    // Identify active server & defender sockets dynamically (since firstServer uses crypto.randomInt!)
    const serverSeat: PlayerId = room.state!.activePlayer;
    const defSeat: PlayerId = serverSeat === 'p1' ? 'p2' : 'p1';
    const sockOf = (s: PlayerId) => (s === 'p1' ? p1Sock : p2Sock);
    const sessionOf = (s: PlayerId) => (s === 'p1' ? p1Session : p2Session);

    // Zero Trust: out-of-turn action by defender MUST be rejected without mutating state!
    const stateBeforeOutOfTurn = JSON.stringify(room.state);
    const outOfTurnErrP = waitForEvent<ActionErrorPayload>(
      sockOf(defSeat),
      'action_error'
    );
    sockOf(defSeat).emit('game_action', { type: 'PASS_OR_LOST' });
    const outOfTurnErr = await outOfTurnErrP;
    expect(outOfTurnErr.code).toBe('ACTION_REJECTED');
    expect(JSON.stringify(room.state)).toBe(stateBeforeOutOfTurn);

    // Zero Trust: PLAY_CARD with cardUid not in hand MUST be rejected!
    const fakeCardErrP = waitForEvent<ActionErrorPayload>(
      sockOf(serverSeat),
      'action_error'
    );
    sockOf(serverSeat).emit('game_action', {
      type: 'PLAY_CARD',
      cardUid: 'forged_card_uid_999',
    });
    const fakeCardErr = await fakeCardErrP;
    expect(fakeCardErr.code).toBe('ACTION_REJECTED');

    // Helper to inject deterministic valid cards into a player's hand while conserving 40 cards on server
    const cardsById = new Map<string, typeof room.state.players.p1.hand[0]['card']>();
    for (const p of [room.state!.players.p1, room.state!.players.p2]) {
      for (const c of [...p.hand, ...p.deck, ...p.scoreArea]) {
        cardsById.set(c.card.id, c.card);
      }
    }
    const setHandTopCards = (seat: PlayerId, cardIds: string[]) => {
      const p = room.state!.players[seat];
      cardIds.forEach((id, i) => {
        const card = cardsById.get(id)!;
        expect(card).toBeDefined();
        p.hand[i] = { uid: p.hand[i].uid, card };
      });
    };

    // --- SERVE -> RECEIVE (and verify BLOCK vs SERVE is rejected!) ---
    setHandTopCards(serverSeat, ['HV-D01-004-EN']); // Yamaguchi SRV 5 (no skill prompt)
    const serveUid = room.state!.players[serverSeat].hand[0].uid;

    let [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(serverSeat).emit('game_action', {
          type: 'PLAY_CARD',
          cardUid: serveUid,
        })
      ),
    ]);
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);

    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(serverSeat).emit('game_action', { type: 'SEND_SERVE' })
      ),
    ]);
    expect(room.state!.phase).toBe('RECEIVE');
    expect(room.state!.activePlayer).toBe(defSeat);
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);

    // Zero Trust: CHOOSE_DEFENSE_MODE BLOCK against SERVE MUST be rejected!
    const blockVsServeErrP = waitForEvent<ActionErrorPayload>(
      sockOf(defSeat),
      'action_error'
    );
    sockOf(defSeat).emit('game_action', {
      type: 'CHOOSE_DEFENSE_MODE',
      mode: 'BLOCK',
    });
    const blockVsServeErr = await blockVsServeErrP;
    expect(blockVsServeErr.code).toBe('ACTION_REJECTED');

    // --- SEARCH_TOP_DECK Fog of War test (play HV-D02-012-EN [Draw] in RECEIVE!) ---
    setHandTopCards(defSeat, [
      'HV-D02-012-EN', // [Draw] Search top 3!
      'HV-D02-005-EN', // Nobuyuki Kai RCV 5, TOS 0
      'HV-D02-005-EN', // duplicate Kai (for Receive->Set duplicate ban test)
      'HV-D02-001-EN', // Kenma Kozume TOS 1, ATK 0
      'HV-D02-001-EN', // duplicate Kenma (for Set->Attack duplicate ban test)
      'HV-D02-008-EN', // So Inuoka ATK 3
    ]);
    const searchEventUid = room.state!.players[defSeat].hand[0].uid;

    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(defSeat).emit('game_action', {
          type: 'PLAY_CARD',
          cardUid: searchEventUid,
        })
      ),
    ]);
    expect(room.state!.pendingPrompt?.type).toBe('SEARCH_TOP_DECK');
    // Fog of War during Search Prompt: owner gets revealedCards; opponent gets NULL and zero revealed UIDs!
    const defPayload = defSeat === 'p1' ? s1 : s2;
    const srvPayload = serverSeat === 'p1' ? s1 : s2;
    expect(defPayload.state.pendingPrompt?.type).toBe('SEARCH_TOP_DECK');
    expect(srvPayload.state.pendingPrompt).toBeNull();
    expect(srvPayload.state.opponentPendingPrompt).toBe(true);
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);

    // Resolve Search prompt (pick 0)
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(defSeat).emit('game_action', {
          type: 'RESOLVE_PROMPT',
          response: { type: 'SELECT_CARDS', selectedUids: [] },
        })
      ),
    ]);
    expect(room.state!.pendingPrompt).toBeNull();
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);

    // --- RECEIVE -> SET (test duplicate name ban!) -> ATTACK (test duplicate name ban!) ---
    const kai1Uid = room.state!.players[defSeat].hand[0].uid;
    const kai2Uid = room.state!.players[defSeat].hand[1].uid;
    const kenma1Uid = room.state!.players[defSeat].hand[2].uid;
    const kenma2Uid = room.state!.players[defSeat].hand[3].uid;
    const inuokaUid = room.state!.players[defSeat].hand[4].uid;

    // Play Kai 1 in Receive + Confirm -> TOSS
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(defSeat).emit('game_action', {
          type: 'PLAY_CARD',
          cardUid: kai1Uid,
        })
      ),
    ]);
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(defSeat).emit('game_action', { type: 'CONFIRM_PHASE' })
      ),
    ]);
    expect(room.state!.phase).toBe('TOSS');
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);

    // Zero Trust: Duplicate name Kai in TOSS right after RECEIVE MUST be rejected!
    const dupSetErrP = waitForEvent<ActionErrorPayload>(
      sockOf(defSeat),
      'action_error'
    );
    sockOf(defSeat).emit('game_action', {
      type: 'PLAY_CARD',
      cardUid: kai2Uid,
    });
    expect((await dupSetErrP).code).toBe('ACTION_REJECTED');

    // Play Kenma 1 in TOSS + Confirm -> ATTACK
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(defSeat).emit('game_action', {
          type: 'PLAY_CARD',
          cardUid: kenma1Uid,
        })
      ),
    ]);
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(defSeat).emit('game_action', { type: 'CONFIRM_PHASE' })
      ),
    ]);
    expect(room.state!.phase).toBe('ATTACK');

    // Zero Trust: Duplicate name Kenma in ATTACK right after TOSS MUST be rejected!
    const dupAtkErrP = waitForEvent<ActionErrorPayload>(
      sockOf(defSeat),
      'action_error'
    );
    sockOf(defSeat).emit('game_action', {
      type: 'PLAY_CARD',
      cardUid: kenma2Uid,
    });
    expect((await dupAtkErrP).code).toBe('ACTION_REJECTED');

    // Play Inuoka in ATTACK + Confirm -> DEFENSE_CHOICE (Offense = 1 + 3 = 4)
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(defSeat).emit('game_action', {
          type: 'PLAY_CARD',
          cardUid: inuokaUid,
        })
      ),
    ]);
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(p1Sock, 'room_state'),
      waitForEvent<RoomStatePayload>(p2Sock, 'room_state'),
      Promise.resolve(
        sockOf(defSeat).emit('game_action', { type: 'CONFIRM_PHASE' })
      ),
    ]);
    expect(room.state!.phase).toBe('DEFENSE_CHOICE');
    expect(room.state!.activePlayer).toBe(serverSeat);
    expect(room.state!.incomingOffense).toBe(4);
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);

    // --- RECONNECTION MID-RALLY TEST ---
    const serverHandSnapshot = room.state!.players[serverSeat].hand.map((c) => c.uid);
    const oldServerSock = sockOf(serverSeat);
    const oppNotifiedP = waitForEvent<RoomStatePayload>(
      sockOf(defSeat),
      'room_state'
    );
    oldServerSock.disconnect();
    const oppNotified = await oppNotifiedP;
    expect(oppNotified.opponentDisconnectedUntil).not.toBeNull();

    // Reconnect with brand-new socket using { roomCode, sessionToken }
    const newServerSock = track(await connectClient(baseUrl));
    const reconnectedP = waitForEvent<{ roomCode: string; seat: PlayerId }>(
      newServerSock,
      'room_reconnected'
    );
    const restoredStateP = waitForEvent<RoomStatePayload>(
      newServerSock,
      'room_state'
    );
    newServerSock.emit('reconnect_room', {
      roomCode: p1Session.roomCode,
      sessionToken: sessionOf(serverSeat).sessionToken,
    });
    const [reconn, restored] = await Promise.all([reconnectedP, restoredStateP]);
    expect(reconn.seat).toBe(serverSeat);
    expect(restored.state.phase).toBe('DEFENSE_CHOICE');
    expect(restored.state.activePlayer).toBe(serverSeat);
    expect(restored.state.players[serverSeat].hand.map((c) => c.uid)).toEqual(
      serverHandSnapshot
    );
    assertStrictFogOfWar(restored, room.state!);

    // --- CHOOSE BLOCK -> Duplicate Blocker Rejection -> Confirm Block -> Return 0 (BLOCK_STUFF) ---
    const activeSrvSock = newServerSock;
    const activeDefSock = sockOf(defSeat);

    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(activeSrvSock, 'room_state'),
      waitForEvent<RoomStatePayload>(activeDefSock, 'room_state'),
      Promise.resolve(
        activeSrvSock.emit('game_action', {
          type: 'CHOOSE_DEFENSE_MODE',
          mode: 'BLOCK',
        })
      ),
    ]);
    expect(room.state!.phase).toBe('BLOCK');
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);

    setHandTopCards(serverSeat, [
      'HV-D01-003-EN', // Tsukishima BLK 3
      'HV-D01-003-EN', // duplicate Tsukishima (must be rejected in Block!)
      'HV-D01-001-EN', // Hinata BLK 2 -> total 5 >= 4
    ]);
    const b1Uid = room.state!.players[serverSeat].hand[0].uid;
    const bDupUid = room.state!.players[serverSeat].hand[1].uid;
    const b2Uid = room.state!.players[serverSeat].hand[2].uid;

    // Play Center Blocker Tsukishima (auto-skips skill because 0 Guts in block0)
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(activeSrvSock, 'room_state'),
      waitForEvent<RoomStatePayload>(activeDefSock, 'room_state'),
      Promise.resolve(
        activeSrvSock.emit('game_action', {
          type: 'PLAY_CARD',
          cardUid: b1Uid,
        })
      ),
    ]);

    // Zero Trust: duplicate blocker name MUST be rejected!
    const dupBlkErrP = waitForEvent<ActionErrorPayload>(
      activeSrvSock,
      'action_error'
    );
    activeSrvSock.emit('game_action', {
      type: 'PLAY_CARD',
      cardUid: bDupUid,
    });
    expect((await dupBlkErrP).code).toBe('ACTION_REJECTED');

    // Play Side Blocker Hinata + CONFIRM_BLOCK -> Offense 0, BLOCK_STUFF!
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(activeSrvSock, 'room_state'),
      waitForEvent<RoomStatePayload>(activeDefSock, 'room_state'),
      Promise.resolve(
        activeSrvSock.emit('game_action', {
          type: 'PLAY_CARD',
          cardUid: b2Uid,
        })
      ),
    ]);
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(activeSrvSock, 'room_state'),
      waitForEvent<RoomStatePayload>(activeDefSock, 'room_state'),
      Promise.resolve(
        activeSrvSock.emit('game_action', { type: 'CONFIRM_BLOCK' })
      ),
    ]);
    expect(room.state!.phase).toBe('RECEIVE');
    expect(room.state!.incomingOffense).toBe(0);
    expect(room.state!.incomingSource).toBe('BLOCK_STUFF');
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);

    // Zero Trust: BLOCK against BLOCK_STUFF return MUST be rejected!
    const blockVsBlockErrP = waitForEvent<ActionErrorPayload>(
      activeDefSock,
      'action_error'
    );
    activeDefSock.emit('game_action', {
      type: 'CHOOSE_DEFENSE_MODE',
      mode: 'BLOCK',
    });
    expect((await blockVsBlockErrP).code).toBe('ACTION_REJECTED');

    // --- INTERVAL Fog of War check via PASS_OR_LOST ---
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(activeSrvSock, 'room_state'),
      waitForEvent<RoomStatePayload>(activeDefSock, 'room_state'),
      Promise.resolve(
        activeDefSock.emit('game_action', { type: 'PASS_OR_LOST' })
      ),
    ]);
    expect(room.state!.setNumber).toBe(2);
    expect(room.state!.players[defSeat].scoreArea.length).toBe(1);
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);

    // --- CONCEDE ends match cleanly ---
    [s1, s2] = await Promise.all([
      waitForEvent<RoomStatePayload>(activeSrvSock, 'room_state'),
      waitForEvent<RoomStatePayload>(activeDefSock, 'room_state'),
      Promise.resolve(activeDefSock.emit('game_action', { type: 'CONCEDE' })),
    ]);
    expect(room.state!.phase).toBe('GAME_OVER');
    expect(room.state!.winner).toBe(serverSeat);
    assertStrictFogOfWar(s1, room.state!);
    assertStrictFogOfWar(s2, room.state!);
  });

  it('expõe GET /api/stats e stats:update (Socket.IO) com contagens precisas, CORS estrito e zero vazamento de dados privados', async () => {
    const statsSrv = createVobacaServer({
      serveStatic: false,
      quiet: true,
      allowedOrigins: ['https://vobaca.gt.tc'],
      statsThrottleMs: 50,
    });
    const statsPort = await statsSrv.listen(0);
    const statsBase = `http://127.0.0.1:${statsPort}`;
    const ALLOWED_KEYS = [
      'activeRooms',
      'connectedSockets',
      'playersInRooms',
      'playingRooms',
      'publicWaitingRooms',
      'updatedAt',
      'waitingRooms',
    ];

    const fetchStats = async (origin = 'https://vobaca.gt.tc') => {
      const res = await fetch(`${statsBase}/api/stats`, {
        headers: { Origin: origin },
      });
      const text = await res.text();
      return { res, text, json: JSON.parse(text) as PublicServerStats };
    };

    const assertPrivacyAndShape = (
      body: PublicServerStats,
      rawText: string,
      forbiddenStrings: string[] = []
    ) => {
      expect(Object.keys(body).sort()).toEqual(ALLOWED_KEYS);
      expect(typeof body.connectedSockets).toBe('number');
      expect(typeof body.activeRooms).toBe('number');
      expect(typeof body.waitingRooms).toBe('number');
      expect(typeof body.publicWaitingRooms).toBe('number');
      expect(typeof body.playingRooms).toBe('number');
      expect(typeof body.playersInRooms).toBe('number');
      expect(Number.isNaN(Date.parse(body.updatedAt))).toBe(false);
      for (const secret of forbiddenStrings) {
        expect(rawText).not.toContain(secret);
      }
    };

    const waitForMatchingStats = (
      socket: Socket,
      predicate: (s: PublicServerStats) => boolean,
      timeoutMs = 3000
    ): Promise<PublicServerStats> =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          socket.off('stats:update', onStats);
          reject(new Error('Timeout aguardando stats:update esperado'));
        }, timeoutMs);
        const onStats = (data: PublicServerStats) => {
          if (predicate(data)) {
            clearTimeout(timer);
            socket.off('stats:update', onStats);
            resolve(data);
          }
        };
        socket.on('stats:update', onStats);
      });

    try {
      // 1. Valores zerados + Cache-Control: no-store + CORS estrito
      const s0 = await fetchStats('https://vobaca.gt.tc');
      expect(s0.res.status).toBe(200);
      expect(s0.res.headers.get('cache-control')).toBe('no-store');
      expect(s0.res.headers.get('access-control-allow-origin')).toBe(
        'https://vobaca.gt.tc'
      );
      assertPrivacyAndShape(s0.json, s0.text);
      expect(s0.json).toMatchObject({
        connectedSockets: 0,
        activeRooms: 0,
        waitingRooms: 0,
        playingRooms: 0,
        playersInRooms: 0,
      });

      const blocked = await fetchStats('https://evil.example.com');
      expect(blocked.res.headers.get('access-control-allow-origin')).toBeNull();

      // 2. Cliente A conecta -> recebe snapshot inicial via stats:update
      const sockA = ioc(statsBase, {
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
      });
      const initialStatsP = waitForEvent<PublicServerStats>(
        sockA,
        'stats:update'
      );
      await waitForEvent<void>(sockA, 'connect');
      const initialStats = await initialStatsP;
      expect(initialStats.connectedSockets).toBe(1);
      expect(initialStats.activeRooms).toBe(0);

      // 3. Cliente A cria sala -> waitingRooms = 1, playersInRooms = 1, sem vazar código/apelido/deck
      const waitingStatsP = waitForMatchingStats(
        sockA,
        (st) => st.waitingRooms === 1 && st.activeRooms === 1
      );
      const createdP = waitForEvent<{
        roomCode: string;
        sessionToken: string;
        seat: PlayerId;
      }>(sockA, 'room_created');
      sockA.emit('create_room', {
        nickname: 'SecretHinata99',
        deck: toPayload(0),
      });
      const [created, waitingStats] = await Promise.all([
        createdP,
        waitingStatsP,
      ]);
      expect(waitingStats).toMatchObject({
        connectedSockets: 1,
        activeRooms: 1,
        waitingRooms: 1,
        playingRooms: 0,
        playersInRooms: 1,
      });

      const sWaiting = await fetchStats();
      assertPrivacyAndShape(sWaiting.json, sWaiting.text, [
        created.roomCode,
        'SecretHinata99',
        'Karasuno',
        '127.0.0.1',
      ]);
      expect(sWaiting.json).toMatchObject({
        connectedSockets: 1,
        activeRooms: 1,
        waitingRooms: 1,
        playingRooms: 0,
        playersInRooms: 1,
      });

      // 4. Cliente B conecta e entra na sala -> playingRooms = 1, waitingRooms = 0, playersInRooms = 2
      const sockB = await connectClient(statsBase);
      const playingStatsP = waitForMatchingStats(
        sockA,
        (st) => st.playingRooms === 1 && st.waitingRooms === 0
      );
      sockB.emit('join_room', {
        roomCode: created.roomCode,
        nickname: 'SecretKenma88',
        deck: toPayload(1),
      });
      const playingStats = await playingStatsP;
      expect(playingStats).toMatchObject({
        connectedSockets: 2,
        activeRooms: 1,
        waitingRooms: 0,
        playingRooms: 1,
        playersInRooms: 2,
      });

      const sPlaying = await fetchStats();
      assertPrivacyAndShape(sPlaying.json, sPlaying.text, [
        created.roomCode,
        'SecretHinata99',
        'SecretKenma88',
        'Nekoma',
      ]);
      expect(sPlaying.json).toMatchObject({
        connectedSockets: 2,
        activeRooms: 1,
        waitingRooms: 0,
        playingRooms: 1,
        playersInRooms: 2,
      });

      // 5. Desistência encerra partida -> playingRooms = 0, activeRooms = 0, playersInRooms = 0
      const endedStatsP = waitForMatchingStats(
        sockA,
        (st) => st.playingRooms === 0 && st.activeRooms === 0
      );
      sockB.emit('game_action', { type: 'CONCEDE' });
      const endedStats = await endedStatsP;
      expect(endedStats).toMatchObject({
        connectedSockets: 2,
        activeRooms: 0,
        waitingRooms: 0,
        playingRooms: 0,
        playersInRooms: 0,
      });

      // 6. Desconexão dos clientes -> tudo volta a 0
      sockA.disconnect();
      sockB.disconnect();
      await new Promise((r) => setTimeout(r, 120));

      const sAfterDisconnect = await fetchStats();
      expect(sAfterDisconnect.json).toMatchObject({
        connectedSockets: 0,
        activeRooms: 0,
        waitingRooms: 0,
        playingRooms: 0,
        playersInRooms: 0,
      });

      // 7. Host cria sala e desconecta sem cancelar -> waitingRooms volta para 0 (sem sala fantasma)
      const sockGhost = await connectClient(statsBase);
      const ghostCreatedP = waitForEvent<{ roomCode: string }>(
        sockGhost,
        'room_created'
      );
      sockGhost.emit('create_room', { nickname: 'GhostHost', deck: toPayload(0) });
      await ghostCreatedP;
      expect((await fetchStats()).json.waitingRooms).toBe(1);

      sockGhost.disconnect();
      await new Promise((r) => setTimeout(r, 120));
      const sGhostAfter = await fetchStats();
      expect(sGhostAfter.json).toMatchObject({
        connectedSockets: 0,
        activeRooms: 0,
        waitingRooms: 0,
        playingRooms: 0,
        playersInRooms: 0,
      });
    } finally {
      await statsSrv.close();
    }
  });
});
