import { io as ioc, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createVobacaServer,
  type VobacaServerInstance,
} from '../../server/index.js';
import type { RoomChatMessage } from '../../server/schemas.js';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import type {
  ActionErrorPayload,
  OnlineDeckPayload,
  RoomStatePayload,
} from '../../shared/types/game.js';

function presetPayload(idx: number): OnlineDeckPayload {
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

describe('Chat Seguro por Sala (Online PvP)', () => {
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
      rateLimitMax: 500,
      chatMinIntervalMs: 120,
      chatRateLimitMax: 5,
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

  it('entrega chat_message apenas para os 2 jogadores da sala, bloqueia cross-room, sanitiza XSS/160 chars e preserva Fog of War', async () => {
    const sockA = track(await connectClient(baseUrl));
    const sockB = track(await connectClient(baseUrl));
    const sockOtherRoom = track(await connectClient(baseUrl));
    const sockLobby = track(await connectClient(baseUrl));

    const otherLeaks: RoomChatMessage[] = [];
    sockOtherRoom.on('chat_message', (m: RoomChatMessage) => otherLeaks.push(m));
    sockLobby.on('chat_message', (m: RoomChatMessage) => otherLeaks.push(m));

    // Create Room 1 (A & B)
    const created1P = waitForEvent<{ roomCode: string; sessionToken: string }>(
      sockA,
      'room_created'
    );
    sockA.emit('create_room', {
      nickname: 'HinataA',
      deck: presetPayload(0),
    });
    const created1 = await created1P;

    const stateAP = waitForEvent<RoomStatePayload>(sockA, 'room_state');
    const stateBP = waitForEvent<RoomStatePayload>(sockB, 'room_state');
    sockB.emit('join_room', {
      roomCode: created1.roomCode,
      nickname: 'KageyamaB',
      deck: presetPayload(1),
    });
    const [stateA, stateB] = await Promise.all([stateAP, stateBP]);

    // Create Room 2 (outsider)
    const created2P = waitForEvent<{ roomCode: string }>(
      sockOtherRoom,
      'room_created'
    );
    sockOtherRoom.emit('create_room', {
      nickname: 'OutsiderC',
      deck: presetPayload(2),
    });
    await created2P;

    // Send XSS + control chars + >160 chars message from A -> received sanitized by A and B only!
    const longText = `<script>alert(1)</script><b>Boa\r\npartida!</b> ${'X'.repeat(220)}`;
    const msgAP = waitForEvent<RoomChatMessage>(sockA, 'chat_message');
    const msgBP = waitForEvent<RoomChatMessage>(sockB, 'chat_message');
    sockA.emit('chat_message', { text: longText });

    const [msgA, msgB] = await Promise.all([msgAP, msgBP]);
    expect(msgA.id).toBe(msgB.id);
    expect(msgA.seat).toBe('p1');
    expect(msgA.senderName).toBe('HinataA');
    expect(msgA.text).not.toContain('<script>');
    expect(msgA.text).not.toContain('<b>');
    expect(msgA.text).not.toContain('\n');
    expect(msgA.text.length).toBeLessThanOrEqual(160);
    expect(msgA.text.startsWith('Boa partida!')).toBe(true);

    // Wait briefly to confirm zero cross-room or lobby leaks
    await new Promise((r) => setTimeout(r, 80));
    expect(otherLeaks.length).toBe(0);

    // Fog of War check: chat payload contains zero hand/deck UIDs
    const rawRoom = srv.roomManager.getRoom(created1.roomCode)!;
    const chatWire = JSON.stringify(msgB);
    for (const c of rawRoom.state!.players.p1.hand) {
      expect(chatWire).not.toContain(c.uid);
    }
    expect(stateA.state.players.p2.hand).toEqual([]);
    expect(stateB.state.players.p1.hand).toEqual([]);

    // Reconnect A (simulating F5) -> receives chat_history with previous message!
    const sockAReconnect = track(await connectClient(baseUrl));
    const historyP = waitForEvent<RoomChatMessage[]>(
      sockAReconnect,
      'chat_history'
    );
    sockAReconnect.emit('reconnect_room', {
      roomCode: created1.roomCode,
      sessionToken: created1.sessionToken,
    });
    const history = await historyP;
    expect(history.length).toBe(1);
    expect(history[0].id).toBe(msgA.id);
  });

  it('aplica rate limit (intervalo mínimo e máx 5 em 5s) e mantém histórico máximo de 50 mensagens', async () => {
    const sockHost = track(await connectClient(baseUrl));
    const createdP = waitForEvent<{ roomCode: string; sessionToken: string }>(
      sockHost,
      'room_created'
    );
    sockHost.emit('create_room', {
      nickname: 'RateHost',
      deck: presetPayload(0),
    });
    const created = await createdP;

    // 1. Immediate back-to-back burst triggers CHAT_RATE_LIMITED
    const firstMsgP = waitForEvent<RoomChatMessage>(sockHost, 'chat_message');
    const rateErrP = waitForEvent<ActionErrorPayload>(sockHost, 'action_error');
    sockHost.emit('chat_message', { text: 'Primeira' });
    sockHost.emit('chat_message', { text: 'Spam imediato' });
    const [firstMsg, rateErr] = await Promise.all([firstMsgP, rateErrP]);
    expect(firstMsg.text).toBe('Primeira');
    expect(rateErr.code).toBe('CHAT_RATE_LIMITED');

    // 2. Verify in-memory history caps strictly at 50 messages (FIFO)
    for (let i = 1; i <= 55; i++) {
      const res = srv.roomManager.addChatMessage(sockHost.id!, `Msg #${i}`);
      expect(res.ok).toBe(true);
    }
    const rawRoom = srv.roomManager.getRoom(created.roomCode)!;
    expect(rawRoom.chatHistory.length).toBe(50);
    expect(rawRoom.chatHistory[0].text).toBe('Msg #6');
    expect(rawRoom.chatHistory[49].text).toBe('Msg #55');
  });
});
