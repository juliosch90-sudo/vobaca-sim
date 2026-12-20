import { io as ioc, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import { createVobacaServer, type VobacaServerInstance } from '../../server/index.js';
import type { GameState, OnlineDeckPayload, PlayerId } from '../../shared/types/game.js';

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 6000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for ${event}`)),
      timeoutMs
    );
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function assertFogOfWar(seat: PlayerId, state: GameState) {
  const opp: PlayerId = seat === 'p1' ? 'p2' : 'p1';
  expect(state.players[opp].hand).toHaveLength(0);
  expect(state.players[opp].deck).toHaveLength(0);
  expect(state.players[seat].deck).toHaveLength(0);
  expect(state.players[opp].scoreArea).toHaveLength(0);
  expect(state.players[seat].scoreArea).toHaveLength(0);
}

describe('Etapa 3.2 — Online PvP Socket.IO com Prompts Interativos de Cartas JP + Fog of War', () => {
  let srv: VobacaServerInstance;
  let url = '';
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    srv = createVobacaServer({ serveStatic: false, quiet: true, rateLimitMax: 400 });
    const port = await srv.listen(0);
    url = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    for (const s of openSockets) s.disconnect();
    await srv.close();
  });

  function connectClient(): Promise<Socket> {
    const sock = ioc(url, { transports: ['websocket'], forceNew: true });
    openSockets.push(sock);
    return new Promise((resolve, reject) => {
      sock.once('connect', () => resolve(sock));
      sock.once('connect_error', reject);
    });
  }

  it('sincroniza prompts interativos JP (HV-D04-002 Guts, HV-P03-089 Drop, HV-P04-058/057 Blocker, HV-PR-057 Dual-Name, Search Top & skip opcional) sem travar e preservando Fog of War', async () => {
    const aobaDeck: OnlineDeckPayload = {
      name: PREBUILT_DECKS[3].name, // HV-D04 Aoba Johsai
      entries: PREBUILT_DECKS[3].entries,
    };
    const jpMixDeck: OnlineDeckPayload = {
      name: 'JP Interactive Mix',
      entries: [
        { cardId: 'HV-P04-058', count: 6 }, // Kaname Moniwa (Center Blocker -> Side Blockers from Drop)
        { cardId: 'HV-P04-057', count: 6 }, // Yasushi Kamasaki (Side Blocker -> Stuffed 8)
        { cardId: 'HV-P04-059', count: 6 }, // Takehito Sasaya
        { cardId: 'HV-PR-057', count: 6 },  // Dual-Name Smooth Landing Squad
        { cardId: 'HV-P04-085', count: 4 }, // Search Top 3 Aoba Johsai
        { cardId: 'HV-P03-089', count: 4 }, // SELECT_FROM_DROP Nekoma Character
        { cardId: 'HV-D02-001-EN', count: 8 }, // Nekoma Character target for HV-P03-089
      ],
    };

    const sockA = await connectClient();
    const sockB = await connectClient();

    const createdP = waitForEvent<{ roomCode: string; seat: PlayerId }>(sockA, 'room_created');
    sockA.emit('create_room', { nickname: 'OikawaSrv', deck: aobaDeck });
    const created = await createdP;

    const stateA1P = waitForEvent<{ seat: PlayerId; state: GameState }>(sockA, 'room_state');
    const stateB1P = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('join_room', { roomCode: created.roomCode, nickname: 'MoniwaSrv', deck: jpMixDeck });
    const [sA1, sB1] = await Promise.all([stateA1P, stateB1P]);
    assertFogOfWar('p1', sA1.state);
    assertFogOfWar('p2', sB1.state);

    // Complete Mulligan on both seats
    const afterMullAP = waitForEvent<{ seat: PlayerId; state: GameState }>(sockA, 'room_state');
    const afterMullBP = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockA.emit('game_action', { type: 'MULLIGAN_SUBMIT', cardUids: [] });
    await Promise.all([afterMullAP, afterMullBP]);

    const afterMullBothA = waitForEvent<{ seat: PlayerId; state: GameState }>(sockA, 'room_state');
    const afterMullBothB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('game_action', { type: 'MULLIGAN_SUBMIT', cardUids: [] });
    const [mA, mB] = await Promise.all([afterMullBothA, afterMullBothB]);
    assertFogOfWar('p1', mA.state);
    assertFogOfWar('p2', mB.state);

    // Manipulate authoritative room state to test each JP interactive prompt across live Socket.IO!
    const room = srv.roomManager.getRoom(created.roomCode)!;
    expect(room.state).not.toBeNull();
    const fullCards = new Map(
      [
        ...room.state!.players.p1.hand,
        ...room.state!.players.p1.deck,
        ...room.state!.players.p1.scoreArea,
        ...room.state!.players.p2.hand,
        ...room.state!.players.p2.deck,
        ...room.state!.players.p2.scoreArea,
      ].map((c) => [c.card.id, c.card])
    );

    // 1. Test HV-D04-002 (Hajime Iwaizumi: CHOOSE_OPTION Guts payment on p1) with Toru Oikawa in Set!
    const p1 = room.state!.players.p1;
    const iwaCard = fullCards.get('HV-D04-002')!;
    const oikawaCard = fullCards.get('HV-D04-003')!;
    const aobaFiller = fullCards.get('HV-D04-004')!;
    p1.hand[0] = { uid: p1.hand[0].uid, card: iwaCard };
    const [d0, d1, d2, d3, ...restD] = p1.deck;
    p1.deck = restD;
    p1.court.toss = [{ uid: d0.uid, card: oikawaCard }];
    p1.court.attack = [
      { uid: d1.uid, card: aobaFiller },
      { uid: d2.uid, card: aobaFiller },
      { uid: d3.uid, card: aobaFiller },
    ];
    room.state!.phase = 'ATTACK';
    room.state!.activePlayer = 'p1';
    room.state!.playedCharacterThisPhase = false;
    room.state!.volley = { receiveCharacterName: null, tossCharacterName: 'Toru Oikawa', activeBlockSlots: [] };

    const promptAP = waitForEvent<{ seat: PlayerId; state: GameState }>(sockA, 'room_state');
    const promptBP = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockA.emit('game_action', { type: 'PLAY_CARD', cardUid: p1.hand[0].uid });
    const [prA, prB] = await Promise.all([promptAP, promptBP]);
    expect(prA.state.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    // Opponent MUST NOT see p1's private prompt details, only opponentPendingPrompt=true!
    expect(prB.state.pendingPrompt).toBeNull();
    expect(prB.state.opponentPendingPrompt).toBe(true);
    assertFogOfWar('p1', prA.state);
    assertFogOfWar('p2', prB.state);

    // Resolve Guts payment -> +3 ATK (equal score 2 vs 2 -> base 1 + 3 = 4 ATK)
    const afterIwaAP = waitForEvent<{ seat: PlayerId; state: GameState }>(sockA, 'room_state');
    const afterIwaBP = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockA.emit('game_action', {
      type: 'RESOLVE_PROMPT',
      response: { type: 'CHOOSE_OPTION', optionId: 'pay_iwaizumi_d04' },
    });
    const [iwaResA, iwaResB] = await Promise.all([afterIwaAP, afterIwaBP]);
    expect(iwaResA.state.pendingPrompt).toBeNull();
    expect(iwaResA.state.modifiers.attackBuff).toBe(3);
    expect(iwaResB.state.modifiers.attackBuff).toBe(3);

    // Advance Attack -> DEFENSE_CHOICE on p2 -> p2 chooses BLOCK -> plays HV-P04-058 Moniwa (Center Blocker -> Side Blockers Kamasaki + Sasaya -> Kamasaki Stuffed 8 prompt -> skip!)
    const p2 = room.state!.players.p2;
    const moniwa = fullCards.get('HV-P04-058')!;
    const kamasaki = fullCards.get('HV-P04-057')!;
    const sasaya = fullCards.get('HV-P04-059')!;
    const [p2d0, p2d1, ...p2Rest] = p2.deck;
    p2.deck = p2Rest;
    p2.dropArea = [
      { uid: p2d0.uid, card: sasaya },
      { uid: p2d1.uid, card: kamasaki },
    ];
    p2.hand[0] = { uid: p2.hand[0].uid, card: moniwa };
    p2.hand[1] = { uid: p2.hand[1].uid, card: sasaya };
    p2.hand[2] = { uid: p2.hand[2].uid, card: kamasaki };

    const defChoiceB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockA.emit('game_action', { type: 'CONFIRM_PHASE' });
    const dcB = await defChoiceB;
    expect(dcB.state.phase).toBe('DEFENSE_CHOICE');

    const blkStartB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('game_action', { type: 'CHOOSE_DEFENSE_MODE', mode: 'BLOCK' });
    await blkStartB;

    const moniwaPromptB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('game_action', { type: 'PLAY_CARD', cardUid: p2.hand[0].uid });
    const mpB = await moniwaPromptB;
    expect(mpB.state.pendingPrompt?.type).toBe('CHOOSE_OPTION');

    // Choose drop2_moniwa -> opens SELECT_FROM_HAND -> discard 2 Date Tech -> enters Sasaya + Kamasaki!
    const selHandB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('game_action', {
      type: 'RESOLVE_PROMPT',
      response: { type: 'CHOOSE_OPTION', optionId: 'drop2_moniwa' },
    });
    const shB = await selHandB;
    expect(shB.state.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
    if (shB.state.pendingPrompt?.type === 'SELECT_FROM_HAND') {
      const picks = shB.state.pendingPrompt.matchingUids.slice(0, 2);
      const afterMoniwaA = waitForEvent<{ seat: PlayerId; state: GameState }>(sockA, 'room_state');
      const afterMoniwaB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
      sockB.emit('game_action', {
        type: 'RESOLVE_PROMPT',
        response: { type: 'SELECT_CARDS', selectedUids: picks },
      });
      const [amA, amB] = await Promise.all([afterMoniwaA, afterMoniwaB]);
      expect(amB.state.volley.activeBlockSlots).toEqual([0, 1, 2]);
      expect(amA.state.volley.activeBlockSlots).toEqual([0, 1, 2]);
      // Kamasaki triggered its optional prompt -> decline cleanly with 'skip'!
      if (amB.state.pendingPrompt?.type === 'CHOOSE_OPTION') {
        const afterSkipB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
        sockB.emit('game_action', {
          type: 'RESOLVE_PROMPT',
          response: { type: 'CHOOSE_OPTION', optionId: 'skip' },
        });
        const skB = await afterSkipB;
        expect(skB.state.pendingPrompt).toBeNull();
        assertFogOfWar('p2', skB.state);
      }
    }

    // 3. Test HV-P04-085 Search Top 3 + HV-P03-089 Drop Area + HV-PR-057 Dual-Name on p2 RECEIVE!
    const searchEv = fullCards.get('HV-P04-085')!;
    const dropEv = fullCards.get('HV-P03-089')!;
    const dualChar = fullCards.get('HV-PR-057')!;
    const nekomaChar = fullCards.get('HV-D02-001-EN')!;
    room.state!.phase = 'RECEIVE';
    room.state!.activePlayer = 'p2';
    room.state!.incomingOffense = 3;
    room.state!.playedCharacterThisPhase = false;
    room.state!.players.p2.hand[0] = { uid: room.state!.players.p2.hand[0].uid, card: searchEv };
    room.state!.players.p2.hand[1] = { uid: room.state!.players.p2.hand[1].uid, card: dropEv };
    room.state!.players.p2.hand[2] = { uid: room.state!.players.p2.hand[2].uid, card: dualChar };
    room.state!.players.p2.dropArea.push({ uid: room.state!.players.p2.deck.shift()!.uid, card: nekomaChar });

    // 3a. Search Top 3 (HV-P04-085): p2 sees revealedCards in prompt, p1 does NOT!
    const searchA = waitForEvent<{ seat: PlayerId; state: GameState }>(sockA, 'room_state');
    const searchB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('game_action', { type: 'PLAY_CARD', cardUid: room.state!.players.p2.hand[0].uid });
    const [srA, srB] = await Promise.all([searchA, searchB]);
    expect(srB.state.pendingPrompt?.type).toBe('SEARCH_TOP_DECK');
    expect(srA.state.pendingPrompt).toBeNull();
    assertFogOfWar('p1', srA.state);
    assertFogOfWar('p2', srB.state);
    const afterSearchB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('game_action', {
      type: 'RESOLVE_PROMPT',
      response: { type: 'SELECT_CARDS', selectedUids: [] },
    });
    expect((await afterSearchB).state.pendingPrompt).toBeNull();

    // 3b. Drop Area recovery (HV-P03-089)
    const dropPromptB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('game_action', { type: 'PLAY_CARD', cardUid: room.state!.players.p2.hand[0].uid });
    const dpB = await dropPromptB;
    expect(dpB.state.pendingPrompt?.type).toBe('SELECT_FROM_DROP');
    if (dpB.state.pendingPrompt?.type === 'SELECT_FROM_DROP') {
      const afterDropB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
      sockB.emit('game_action', {
        type: 'RESOLVE_PROMPT',
        response: { type: 'SELECT_CARDS', selectedUids: dpB.state.pendingPrompt.matchingUids.slice(0, 1) },
      });
      expect((await afterDropB).state.pendingPrompt).toBeNull();
    }

    // 3c. Dual-Name (HV-PR-057 Smooth Landing Squad -> Yu Nishinoya)
    const dualPromptB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('game_action', { type: 'PLAY_CARD', cardUid: room.state!.players.p2.hand[0].uid });
    const duB = await dualPromptB;
    expect(duB.state.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    const afterDualA = waitForEvent<{ seat: PlayerId; state: GameState }>(sockA, 'room_state');
    const afterDualB = waitForEvent<{ seat: PlayerId; state: GameState }>(sockB, 'room_state');
    sockB.emit('game_action', {
      type: 'RESOLVE_PROMPT',
      response: { type: 'CHOOSE_OPTION', optionId: 'alias_2' },
    });
    const [adA, adB] = await Promise.all([afterDualA, afterDualB]);
    expect(adB.state.volley.receiveCharacterName).toBe('Yu Nishinoya');
    expect(adA.state.volley.receiveCharacterName).toBe('Yu Nishinoya');
    assertFogOfWar('p1', adA.state);
    assertFogOfWar('p2', adB.state);
  });
});
