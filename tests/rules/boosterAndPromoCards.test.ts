import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import {
  getEffectiveCardName,
  resolvePendingPrompt,
} from '../../shared/engine/effectResolver.js';
import {
  advancePhase,
  applyMulligan,
  chooseDefenseMode,
  computeLivePowers,
  concedePoint,
  createInitialGameState,
  getCardPlayability,
  playCardFromHand,
} from '../../shared/engine/rallyMachine.js';
import { isCardSkillManual } from '../../shared/engine/skillParser.js';
import type { CardInstance, GameState, PlayerId } from '../../shared/types/game.js';
import { assertCardConservation, loadTestCards } from './invariants.js';

const { cards, cardMap } = loadTestCards();

function startReady(): GameState {
  let s = createInitialGameState({
    mode: 'local-2p',
    p1Deck: PREBUILT_DECKS[0],
    p2Deck: PREBUILT_DECKS[1],
    cardMap,
    firstServer: 'p1',
  });
  s = applyMulligan(s, 'p1', []);
  s = applyMulligan(s, 'p2', []);
  return s;
}

/** Replaces first N cards in a player's hand with specified card IDs while conserving 40 UIDs. */
function setHandCards(state: GameState, pid: PlayerId, cardIds: string[]): GameState {
  const p = state.players[pid];
  const nextHand: CardInstance[] = p.hand.map((inst, idx) =>
    idx < cardIds.length ? { uid: inst.uid, card: cardMap.get(cardIds[idx])! } : inst
  );
  return {
    ...state,
    players: { ...state.players, [pid]: { ...p, hand: nextHand } },
  };
}

/** Moves N cards from player's deck into a specified target pile with specific card IDs (conserving 40 UIDs). */
function takeFromDeckAs(
  state: GameState,
  pid: PlayerId,
  cardIds: string[]
): { state: GameState; taken: CardInstance[] } {
  const p = state.players[pid];
  const raw = p.deck.slice(0, cardIds.length);
  const rest = p.deck.slice(cardIds.length);
  const taken: CardInstance[] = raw.map((inst, idx) => ({
    uid: inst.uid,
    card: cardMap.get(cardIds[idx])!,
  }));
  return {
    state: {
      ...state,
      players: { ...state.players, [pid]: { ...p, deck: rest } },
    },
    taken,
  };
}

describe('Etapa 3 & 4 — 100% Cobertura Booster/Promo + Deck-Out Avançado', () => {
  it('confirma 100% (344/344) das cartas em cards.json automatizadas (0 Skill Manual)', () => {
    const manualCards = cards.filter((c) => isCardSkillManual(c));
    expect(manualCards).toEqual([]);
  });

  it('Deck-Out: derrota ocorre SOMENTE ao perder set com Score Area vazia (nunca ao zerar o baralho)', () => {
    let state = startReady();
    // Empty P1 deck completely (0 cards in deck, 2 cards in Score Area)
    state = {
      ...state,
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          dropArea: [...state.players.p1.dropArea, ...state.players.p1.deck],
          deck: [],
        },
      },
    };
    assertCardConservation(state);
    expect(state.phase).toBe('SERVE');
    expect(state.winner).toBeNull();

    // Lose Set 1 (Score Area 2 -> 1): NOT game over!
    state = concedePoint(state, 'p1', 'set 1');
    expect(state.phase).toBe('SERVE');
    expect(state.players.p1.scoreArea.length).toBe(1);
    expect(state.winner).toBeNull();

    // Lose Set 2 (Score Area 1 -> 0): STILL not game over!
    state = concedePoint(state, 'p1', 'set 2');
    expect(state.phase).toBe('SERVE');
    expect(state.players.p1.scoreArea.length).toBe(0);
    expect(state.winner).toBeNull();

    // Lose Set 3 with Score Area === 0 -> immediate GAME_OVER!
    state = concedePoint(state, 'p1', 'set 3');
    expect(state.phase).toBe('GAME_OVER');
    expect(state.winner).toBe('p2');
    assertCardConservation(state);
  });

  it('valida todas as 14 cartas de Nome Duplo (escolha de alias, auto-seleção com nome proibido e limpeza na End Phase)', () => {
    const dualIds = [
      'HV-P01-072-EN',
      'HV-P01-073-EN',
      'HV-P02-077-EN',
      'HV-P02-078-EN',
      'HV-PR-012-EN',
      'HV-PR-016-EN',
      'HV-PR-017-EN',
      'HV-PR-018-EN',
      'HV-PR-036-EN',
      'HV-PR-038-EN',
      'HV-PR-039-EN',
      'HV-PR-040-EN',
      'HV-PR-041-EN',
      'HV-PR-042-EN',
    ];

    for (const id of dualIds) {
      let state = startReady();
      const card = cardMap.get(id)!;
      // Pick a phase where this dual card has a non-null stat
      const phase = card.stats.serve !== null ? 'SERVE' : 'RECEIVE';
      state = {
        ...state,
        phase,
        incomingOffense: 0,
        incomingSource: phase === 'RECEIVE' ? 'SERVE' : null,
      };
      state = setHandCards(state, 'p1', [id]);
      const uid = state.players.p1.hand[0].uid;

      state = playCardFromHand(state, 'p1', uid);
      expect(state.pendingPrompt?.type).toBe('CHOOSE_OPTION');
      if (state.pendingPrompt?.type === 'CHOOSE_OPTION') {
        expect(state.pendingPrompt.options.length).toBe(2);
        const pickedName = state.pendingPrompt.options[0].label;
        state = resolvePendingPrompt(state, {
          type: 'CHOOSE_OPTION',
          optionId: state.pendingPrompt.options[0].id,
        });
        const stack =
          phase === 'SERVE'
            ? state.players.p1.court.serve
            : state.players.p1.court.receive;
        expect(getEffectiveCardName(stack[stack.length - 1])).toBe(pickedName);
      }
      assertCardConservation(state);
    }

    // Edge case: if "Shoyo Hinata" was Receiver, playing Hinata · Kozume (HV-P01-072-EN) in TOSS
    // is LEGAL and auto-assigns "Kenma Kozume" without prompting, then clears alias after End Phase!
    let state = startReady();
    state = {
      ...state,
      phase: 'TOSS',
      volley: { ...state.volley, receiveCharacterName: 'Shoyo Hinata' },
    };
    state = setHandCards(state, 'p1', ['HV-P01-072-EN']);
    const uid = state.players.p1.hand[0].uid;
    expect(getCardPlayability(state, 'p1', state.players.p1.hand[0]).playable).toBe(
      true
    );
    state = playCardFromHand(state, 'p1', uid);
    expect(state.pendingPrompt).toBeNull();
    expect(
      getEffectiveCardName(state.players.p1.court.toss[0])
    ).toBe('Kenma Kozume');
    expect(state.volley.tossCharacterName).toBe('Kenma Kozume');

    // Advance TOSS -> ATTACK -> End Phase -> alias cleared!
    state = advancePhase(state);
    state = setHandCards(state, 'p1', ['HV-D01-001-EN']); // Shoyo Hinata allowed since Toss is Kenma Kozume!
    state = playCardFromHand(state, 'p1', state.players.p1.hand[0].uid);
    state = advancePhase(state);
    expect(state.players.p1.court.toss[0].aliasName).toBeUndefined();
    assertCardConservation(state);
  });

  it('HV-P01-032-EN (Tamahiko Teshiro): silencia habilidades de Receive e Set no próximo turno do oponente', () => {
    let state = startReady();
    state = setHandCards(state, 'p1', ['HV-P01-032-EN']);
    state = playCardFromHand(state, 'p1', state.players.p1.hand[0].uid);
    state = advancePhase(state); // SERVE -> P2 RECEIVE (silenced!)
    expect(state.pendingDebuffs.p2.silenceReceiveAndSet).toBe(true);

    // P2 plays Chikara Ennoshita (HV-D01-007-EN, [Enter][Receive Area] discard 1 -> +3 RCV): must be silenced!
    state = setHandCards(state, 'p2', ['HV-D01-007-EN']);
    state = playCardFromHand(state, 'p2', state.players.p2.hand[0].uid);
    expect(state.pendingPrompt).toBeNull(); // Silenced!
    assertCardConservation(state);
  });

  it('HV-P01-033-EN (Toru Oikawa): descarta 1 Aoba Johsai, escolhe +1 parâmetro e força oponente (≥4 cartas) a descartar 1', () => {
    let state = startReady();
    state = setHandCards(state, 'p1', ['HV-P01-033-EN', 'HV-P01-041-EN']);
    const [oikawaUid, ajUid] = [
      state.players.p1.hand[0].uid,
      state.players.p1.hand[1].uid,
    ];
    state = playCardFromHand(state, 'p1', oikawaUid);
    expect(state.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    state = resolvePendingPrompt(state, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    expect(state.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
    state = resolvePendingPrompt(state, { type: 'SELECT_CARDS', selectedUids: [ajUid] });
    expect(state.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    state = resolvePendingPrompt(state, { type: 'CHOOSE_OPTION', optionId: 'param_serve' });
    expect(computeLivePowers(state).servePower).toBe(6); // 5 + 1

    // Opponent has 6 cards (>=4) -> opponent gets SELECT_FROM_HAND prompt!
    expect(state.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
    expect(state.pendingPrompt?.playerId).toBe('p2');
    const p2DiscUid = state.players.p2.hand[0].uid;
    state = resolvePendingPrompt(state, { type: 'SELECT_CARDS', selectedUids: [p2DiscUid] });
    expect(state.players.p2.hand.length).toBe(5);
    expect(state.players.p2.dropArea.some((c) => c.uid === p2DiscUid)).toBe(true);
    assertCardConservation(state);
  });

  it('HV-P01-034-EN & HV-PR-024-EN (Toru Oikawa): embaralha mão do oponente no deck e compra 6 / 4 (respeitando Deck-Out)', () => {
    // HV-P01-034-EN with Aoba Johsai Guts in Serve Area
    let state = startReady();
    const t = takeFromDeckAs(state, 'p1', ['HV-P01-041-EN']); // Aoba Johsai
    state = t.state;
    state = {
      ...state,
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          court: { ...state.players.p1.court, serve: t.taken },
        },
      },
    };
    state = setHandCards(state, 'p1', ['HV-P01-034-EN']);
    state = playCardFromHand(state, 'p1', state.players.p1.hand[0].uid);
    state = resolvePendingPrompt(state, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    expect(state.players.p2.hand.length).toBe(6);
    expect(state.players.p1.dropArea.length).toBe(1);
    assertCardConservation(state);

    // HV-PR-024-EN with 3 Guts in Set Area -> +2 Set and opp shuffles hand & draws 4
    let s2 = startReady();
    const g = takeFromDeckAs(s2, 'p1', ['HV-D01-001-EN', 'HV-D01-002-EN', 'HV-D01-003-EN']);
    s2 = {
      ...g.state,
      phase: 'TOSS',
      players: {
        ...g.state.players,
        p1: {
          ...g.state.players.p1,
          court: { ...g.state.players.p1.court, toss: g.taken },
        },
      },
    };
    s2 = setHandCards(s2, 'p1', ['HV-PR-024-EN']);
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid);
    s2 = resolvePendingPrompt(s2, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    expect(s2.players.p2.hand.length).toBe(4);
    expect(s2.modifiers.tossBuff).toBe(2);
    assertCardConservation(s2);
  });

  it('HV-P01-041-EN (Akira Kunimi [Feint 4]) e HV-P01-043-EN (Kotaro Bokuto Guts ímpar)', () => {
    // Kunimi [Feint (4)]
    let state = startReady();
    const g = takeFromDeckAs(state, 'p1', ['HV-P01-033-EN']); // Aoba Johsai Guts
    state = g.state;
    // Trim P2 hand to 3 cards by moving 3 to drop
    const p2Moved = state.players.p2.hand.slice(3);
    state = {
      ...state,
      phase: 'ATTACK',
      players: {
        p1: {
          ...state.players.p1,
          court: { ...state.players.p1.court, attack: g.taken },
        },
        p2: {
          ...state.players.p2,
          hand: state.players.p2.hand.slice(0, 3),
          dropArea: [...state.players.p2.dropArea, ...p2Moved],
        },
      },
    };
    state = setHandCards(state, 'p1', ['HV-P01-041-EN']);
    state = playCardFromHand(state, 'p1', state.players.p1.hand[0].uid);
    state = resolvePendingPrompt(state, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    expect(computeLivePowers(state).totalOffensePower).toBe(4);
    state = advancePhase(state);
    // Feint skips DEFENSE_CHOICE -> P2 goes directly to RECEIVE (cannot Block!)
    expect(state.phase).toBe('RECEIVE');
    expect(state.incomingOffense).toBe(4);
    expect(state.pendingDebuffs.p2.cannotBlock).toBe(true);
    assertCardConservation(state);

    // Bokuto HV-P01-043-EN: odd Guts (1) -> +5 ATK; even Guts (2) -> +0 ATK
    let b1 = startReady();
    const bg1 = takeFromDeckAs(b1, 'p1', ['HV-P01-051-EN']); // 1 Fukurodani Guts (odd!)
    b1 = {
      ...bg1.state,
      phase: 'ATTACK',
      players: {
        ...bg1.state.players,
        p1: {
          ...bg1.state.players.p1,
          court: { ...bg1.state.players.p1.court, attack: bg1.taken },
        },
      },
    };
    b1 = setHandCards(b1, 'p1', ['HV-P01-043-EN']);
    b1 = playCardFromHand(b1, 'p1', b1.players.p1.hand[0].uid);
    expect(computeLivePowers(b1).attackPower).toBe(5); // 0 + 5

    // Even Guts (2) -> condition fails -> 0 ATK
    let b2 = startReady();
    const bg2 = takeFromDeckAs(b2, 'p1', ['HV-P01-051-EN', 'HV-P01-051-EN']); // 2 Guts (even)
    b2 = {
      ...bg2.state,
      phase: 'ATTACK',
      players: {
        ...bg2.state.players,
        p1: {
          ...bg2.state.players.p1,
          court: { ...bg2.state.players.p1.court, attack: bg2.taken },
        },
      },
    };
    b2 = setHandCards(b2, 'p1', ['HV-P01-043-EN']);
    b2 = playCardFromHand(b2, 'p1', b2.players.p1.hand[0].uid);
    expect(computeLivePowers(b2).attackPower).toBe(0);
    assertCardConservation(b1);
    assertCardConservation(b2);
  });

  it('HV-P01-051-EN (Washio), HV-P01-060-EN (Hyakuzawa) e HV-P02-049-EN (Tendo): [Deflection] + custo obrigatório de baralho com deck vazio', () => {
    // 1. Washio with 0 cards in deck -> mandatory deck-top cost CANNOT activate (auto-skips!)
    let wEmpty = startReady();
    wEmpty = {
      ...wEmpty,
      phase: 'BLOCK',
      incomingOffense: 5,
      incomingSource: 'ATTACK',
      players: {
        ...wEmpty.players,
        p1: {
          ...wEmpty.players.p1,
          dropArea: [...wEmpty.players.p1.dropArea, ...wEmpty.players.p1.deck],
          deck: [],
        },
      },
    };
    wEmpty = setHandCards(wEmpty, 'p1', ['HV-P01-051-EN']);
    wEmpty = playCardFromHand(wEmpty, 'p1', wEmpty.players.p1.hand[0].uid);
    expect(wEmpty.pendingPrompt).toBeNull();
    expect(wEmpty.phase).toBe('BLOCK'); // Did NOT deflect!
    assertCardConservation(wEmpty);

    // 2. Washio with Fukurodani card on top of deck -> Deflection(3): Offense 5->2, ends Block, Draw 1, enters RECEIVE!
    let wOk = startReady();
    const topFuku = { uid: wOk.players.p1.deck[0].uid, card: cardMap.get('HV-P01-043-EN')! };
    wOk = {
      ...wOk,
      phase: 'BLOCK',
      incomingOffense: 5,
      incomingSource: 'ATTACK',
      players: {
        ...wOk.players,
        p1: {
          ...wOk.players.p1,
          deck: [topFuku, ...wOk.players.p1.deck.slice(1)],
        },
      },
    };
    wOk = setHandCards(wOk, 'p1', ['HV-P01-051-EN']);
    const handBefore = wOk.players.p1.hand.length;
    wOk = playCardFromHand(wOk, 'p1', wOk.players.p1.hand[0].uid);
    wOk = resolvePendingPrompt(wOk, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    expect(wOk.phase).toBe('RECEIVE');
    expect(wOk.incomingOffense).toBe(2); // 5 - 3
    expect(wOk.players.p1.hand.length).toBe(handBefore); // -1 played +1 Draw Phase
    assertCardConservation(wOk);

    // 3. Hyakuzawa (HV-P01-060-EN) & Tendo (HV-P02-049-EN): Deflection(2) vs Offense 4
    for (const id of ['HV-P01-060-EN', 'HV-P02-049-EN']) {
      let s = startReady();
      s = { ...s, phase: 'BLOCK', incomingOffense: 4, incomingSource: 'ATTACK' };
      s = setHandCards(s, 'p1', [id]);
      s = playCardFromHand(s, 'p1', s.players.p1.hand[0].uid);
      s = resolvePendingPrompt(s, { type: 'CHOOSE_OPTION', optionId: 'activate' });
      expect(s.phase).toBe('RECEIVE');
      expect(s.incomingOffense).toBe(2);
      assertCardConservation(s);
    }
  });

  it('valida todas as 6 cartas de contagem da Event Area adversária (HV-P01-065/074/080, HV-P02-006/042/091) + resolução parcial com deck vazio', () => {
    // Helper to seed P2 Event Area with N copies of an Event card (conserving 40 UIDs)
    const withOppEvents = (base: GameState, eventCardId: string, count: number): GameState => {
      const t = takeFromDeckAs(base, 'p2', Array(count).fill(eventCardId));
      return {
        ...t.state,
        players: {
          ...t.state.players,
          p2: { ...t.state.players.p2, eventArea: t.taken },
        },
      };
    };

    // HV-P01-065-EN Shinsuke Kita: >=5 [Set]/[Attack] -> +6 RCV (2+6=8)
    let s1 = withOppEvents(startReady(), 'HV-D01-012-EN', 5); // [Attack]
    s1 = { ...s1, phase: 'RECEIVE', incomingOffense: 7, incomingSource: 'SERVE' };
    s1 = setHandCards(s1, 'p1', ['HV-P01-065-EN']);
    s1 = playCardFromHand(s1, 'p1', s1.players.p1.hand[0].uid);
    expect(computeLivePowers(s1).receivePower).toBe(8);
    assertCardConservation(s1);

    // HV-P01-074-EN Ikkei Ukai with EMPTY DECK (Deck-Out partial resolution!): skips Draw, still applies +1 +2 = +3 ATK!
    let s2 = withOppEvents(startReady(), 'HV-D01-011-EN', 5); // [Receive]
    s2 = {
      ...s2,
      phase: 'ATTACK',
      players: {
        ...s2.players,
        p1: {
          ...s2.players.p1,
          dropArea: [...s2.players.p1.dropArea, ...s2.players.p1.deck],
          deck: [],
        },
      },
    };
    s2 = setHandCards(s2, 'p1', ['HV-D01-001-EN', 'HV-P01-074-EN']);
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid);
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid);
    expect(s2.players.p1.deck.length).toBe(0);
    expect(s2.modifiers.attackBuff).toBe(3); // +1 +2!
    assertCardConservation(s2);

    // HV-P01-080-EN Yasufumi Nekomata: >=5 [Set]/[Attack] -> +1 +2 = +3 RCV
    let s3 = withOppEvents(startReady(), 'HV-D01-012-EN', 5);
    s3 = { ...s3, phase: 'RECEIVE', incomingOffense: 5, incomingSource: 'SERVE' };
    s3 = setHandCards(s3, 'p1', ['HV-D01-008-EN', 'HV-P01-080-EN']);
    s3 = playCardFromHand(s3, 'p1', s3.players.p1.hand[0].uid);
    s3 = playCardFromHand(s3, 'p1', s3.players.p1.hand[0].uid);
    expect(s3.modifiers.receiveBuff).toBe(3);
    assertCardConservation(s3);

    // HV-P02-006-EN Yu Nishinoya: >=3 [Serve] Events -> Draw 1 + +3 RCV (4+3=7), even with empty deck!
    let s4 = withOppEvents(startReady(), 'HV-PR-050-EN', 3); // [Serve][Draw]
    s4 = { ...s4, phase: 'RECEIVE', incomingOffense: 6, incomingSource: 'SERVE' };
    s4 = setHandCards(s4, 'p1', ['HV-P02-006-EN']);
    const hBefore = s4.players.p1.hand.length;
    s4 = playCardFromHand(s4, 'p1', s4.players.p1.hand[0].uid);
    expect(s4.players.p1.hand.length).toBe(hBefore); // -1 played +1 drawn
    expect(computeLivePowers(s4).receivePower).toBe(7);
    assertCardConservation(s4);

    // HV-P02-042-EN Yasushi Kamasaki (>=4 -> +5 BLK) & HV-P02-091-EN (+1+6 BLK + Stuffed 7)
    let s5 = withOppEvents(startReady(), 'HV-D01-012-EN', 4);
    s5 = { ...s5, phase: 'BLOCK', incomingOffense: 6, incomingSource: 'ATTACK' };
    s5 = setHandCards(s5, 'p1', ['HV-P02-042-EN', 'HV-P02-091-EN']);
    s5 = playCardFromHand(s5, 'p1', s5.players.p1.hand[0].uid);
    expect(computeLivePowers(s5).blockPower).toBe(8); // 3 + 5
    s5 = playCardFromHand(s5, 'p1', s5.players.p1.hand[0].uid);
    expect(computeLivePowers(s5).blockPower).toBe(15); // 8 + 1 + 6
    expect(s5.modifiers.stuffedOverride).toBe(7);
    assertCardConservation(s5);
  });

  it('HV-P01-076-EN (GOOD LUCK.) e HV-P01-082-EN (Receive -> 7)', () => {
    // GOOD LUCK.: hand <=4 recovers 2 same-affiliation Guts to hand
    let s1 = startReady();
    const g = takeFromDeckAs(s1, 'p1', ['HV-D01-001-EN', 'HV-D01-002-EN', 'HV-D01-008-EN']); // 2 Karasuno Guts + 1 top
    const moved = s1.players.p1.hand.slice(4); // leave 4 in hand (after playing GOOD LUCK -> 3 <= 4)
    s1 = {
      ...g.state,
      phase: 'RECEIVE',
      incomingOffense: 3,
      incomingSource: 'SERVE',
      players: {
        ...g.state.players,
        p1: {
          ...g.state.players.p1,
          hand: [
            { uid: g.state.players.p1.hand[0].uid, card: cardMap.get('HV-P01-076-EN')! },
            ...g.state.players.p1.hand.slice(1, 4),
          ],
          dropArea: [...g.state.players.p1.dropArea, ...moved],
          court: { ...g.state.players.p1.court, attack: g.taken },
        },
      },
    };
    assertCardConservation(s1);
    s1 = playCardFromHand(s1, 'p1', s1.players.p1.hand[0].uid);
    expect(s1.players.p1.hand.length).toBe(5); // 4 - 1 + 2 recovered!
    expect(s1.players.p1.court.attack.length).toBe(1); // top character stays!
    assertCardConservation(s1);

    // HV-P01-082-EN: Nekoma with RCV >=5 -> Option 2 sets Receive to 7!
    let s2 = startReady();
    s2 = { ...s2, phase: 'RECEIVE', incomingOffense: 7, incomingSource: 'SERVE' };
    s2 = setHandCards(s2, 'p1', ['HV-D02-005-EN', 'HV-P01-082-EN']); // Kai (Nekoma, RCV 5)
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid);
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid);
    s2 = resolvePendingPrompt(s2, { type: 'CHOOSE_OPTION', optionId: 'opt_2' });
    expect(computeLivePowers(s2).receivePower).toBe(7);
    assertCardConservation(s2);
  });

  it('cartas [Hand]: HV-P02-011-EN (Narita), HV-P02-041-EN (Sakunami) e HV-PR-045-EN (Moniwa)', () => {
    // 1. Narita [Block Phase][Receive Phase][Hand]
    let s1 = startReady();
    s1 = { ...s1, phase: 'RECEIVE', incomingOffense: 6, incomingSource: 'SERVE' };
    s1 = setHandCards(s1, 'p1', ['HV-D01-008-EN', 'HV-P02-011-EN']); // Daichi RCV 5 + Narita
    s1 = playCardFromHand(s1, 'p1', s1.players.p1.hand[0].uid); // Daichi enters Receive
    // Now playedCharacterThisPhase === true -> Narita activates [Hand] directly!
    s1 = playCardFromHand(s1, 'p1', s1.players.p1.hand[0].uid);
    expect(s1.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    s1 = resolvePendingPrompt(s1, { type: 'CHOOSE_OPTION', optionId: 'param_receive' });
    expect(computeLivePowers(s1).receivePower).toBe(6); // 5 + 1
    assertCardConservation(s1);

    // 2. Sakunami HV-P02-041-EN [Block Phase][Hand]: mill 3 Date Tech -> play vanilla Date Tech Side Blocker from Drop!
    let s2 = startReady();
    const dtVanilla = cards.find(
      (c) =>
        c.school === 'Date Tech' &&
        c.cardType === 'Character' &&
        !c.skillText.trim() &&
        c.stats.block !== null
    )!;
    const dropRes = takeFromDeckAs(s2, 'p1', [dtVanilla.id]);
    s2 = dropRes.state;
    // Set top 3 of P1 deck to Date Tech cards
    const dtTop3 = s2.players.p1.deck.slice(0, 3).map((inst) => ({
      uid: inst.uid,
      card: dtVanilla,
    }));
    s2 = {
      ...s2,
      phase: 'BLOCK',
      incomingOffense: 5,
      incomingSource: 'ATTACK',
      players: {
        ...s2.players,
        p1: {
          ...s2.players.p1,
          deck: [...dtTop3, ...s2.players.p1.deck.slice(3)],
          dropArea: dropRes.taken,
        },
      },
    };
    s2 = setHandCards(s2, 'p1', ['HV-D01-003-EN', 'HV-P02-041-EN']); // Center Blocker Tsuki + Sakunami
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid); // Tsuki center
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid); // Sakunami [Hand]
    expect(s2.pendingPrompt?.type).toBe('SELECT_FROM_DROP');
    if (s2.pendingPrompt?.type === 'SELECT_FROM_DROP') {
      s2 = resolvePendingPrompt(s2, {
        type: 'SELECT_CARDS',
        selectedUids: [dropRes.taken[0].uid],
      });
    }
    expect(s2.players.p1.court.block[1].length).toBe(1);
    expect(s2.players.p1.court.block[1][0].card.id).toBe(dtVanilla.id);
    assertCardConservation(s2);

    // 3. Moniwa HV-PR-045-EN [Block Phase][Hand]
    let s3 = startReady();
    const dtTop2 = s3.players.p1.deck.slice(0, 2).map((inst) => ({
      uid: inst.uid,
      card: dtVanilla,
    }));
    s3 = {
      ...s3,
      phase: 'BLOCK',
      incomingOffense: 4,
      incomingSource: 'ATTACK',
      players: {
        ...s3.players,
        p1: {
          ...s3.players.p1,
          deck: [...dtTop2, ...s3.players.p1.deck.slice(2)],
        },
      },
    };
    s3 = setHandCards(s3, 'p1', ['HV-D01-003-EN', 'HV-PR-045-EN']);
    s3 = playCardFromHand(s3, 'p1', s3.players.p1.hand[0].uid); // Tsuki BLK 3
    s3 = playCardFromHand(s3, 'p1', s3.players.p1.hand[0].uid); // Moniwa choice -> use_hand_skill
    if (s3.pendingPrompt?.type === 'CHOOSE_OPTION') {
      s3 = resolvePendingPrompt(s3, {
        type: 'CHOOSE_OPTION',
        optionId: 'use_hand_skill',
      });
    }
    expect(computeLivePowers(s3).blockPower).toBe(5); // 3 + 2
    assertCardConservation(s3);
  });

  it('HV-P02-037-EN (Aone Side Blocker swap), HV-P02-039-EN (Futakuchi Block<=6 falha) e HV-P02-058-EN (Kunimi compra até 3)', () => {
    // 1. Aone swap from Drop -> BLK 3 (even with empty deck!)
    let s1 = startReady();
    const aDrop = takeFromDeckAs(s1, 'p1', ['HV-P02-037-EN']);
    s1 = {
      ...aDrop.state,
      phase: 'BLOCK',
      incomingOffense: 6,
      incomingSource: 'ATTACK',
      players: {
        ...aDrop.state.players,
        p1: {
          ...aDrop.state.players.p1,
          dropArea: [...aDrop.state.players.p1.dropArea, ...aDrop.taken, ...aDrop.state.players.p1.deck],
          deck: [],
        },
      },
    };
    s1 = setHandCards(s1, 'p1', ['HV-D01-003-EN', 'HV-P02-037-EN']); // Center Tsuki (3) + Side Aone (2->3)
    s1 = playCardFromHand(s1, 'p1', s1.players.p1.hand[0].uid);
    s1 = playCardFromHand(s1, 'p1', s1.players.p1.hand[0].uid);
    s1 = resolvePendingPrompt(s1, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    expect(computeLivePowers(s1).blockPower).toBe(6); // 3 + 3!
    expect(s1.players.p1.deck.length).toBe(1); // Original Aone put on bottom of empty deck!
    assertCardConservation(s1);

    // 2. Futakuchi HV-P02-039-EN (Date Tech S in Set -> Block <= 6 fails even if Offense is 4!)
    const dtSetter = cards.find(
      (c) => c.school === 'Date Tech' && (c.position ?? '').split(/\s+/).includes('S')
    )!;
    let s2 = startReady();
    const ts = takeFromDeckAs(s2, 'p1', [dtSetter.id]);
    s2 = {
      ...ts.state,
      phase: 'ATTACK',
      players: {
        ...ts.state.players,
        p1: {
          ...ts.state.players.p1,
          court: { ...ts.state.players.p1.court, toss: ts.taken },
        },
      },
    };
    s2 = setHandCards(s2, 'p1', ['HV-P02-039-EN']);
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid);
    s2 = advancePhase(s2); // -> DEFENSE_CHOICE for P2 with minBlockRequired = 7
    expect(s2.pendingDebuffs.p2.minBlockRequired).toBe(7);
    s2 = chooseDefenseMode(s2, 'BLOCK');
    s2 = setHandCards(s2, 'p2', ['HV-D01-003-EN', 'HV-D02-002-EN']); // 3 + 3 = 6 <= 6!
    s2 = playCardFromHand(s2, 'p2', s2.players.p2.hand[0].uid);
    s2 = playCardFromHand(s2, 'p2', s2.players.p2.hand[0].uid);
    expect(computeLivePowers(s2).blockPower).toBe(6);
    expect(computeLivePowers(s2).canConfirmPhase).toBe(false); // Fails because <= 6!
    assertCardConservation(s2);

    // 3. Kunimi HV-P02-058-EN: Pay 2 Guts -> Draw until 3 in hand
    let s3 = startReady();
    const kg = takeFromDeckAs(s3, 'p1', ['HV-D01-001-EN', 'HV-D01-002-EN']);
    const moved = kg.state.players.p1.hand.slice(1); // Leave only 1 card (Kunimi) in hand!
    s3 = {
      ...kg.state,
      phase: 'RECEIVE',
      incomingOffense: 4,
      incomingSource: 'SERVE',
      players: {
        ...kg.state.players,
        p1: {
          ...kg.state.players.p1,
          hand: [{ uid: kg.state.players.p1.hand[0].uid, card: cardMap.get('HV-P02-058-EN')! }],
          dropArea: [...kg.state.players.p1.dropArea, ...moved],
          court: { ...kg.state.players.p1.court, receive: kg.taken },
        },
      },
    };
    s3 = playCardFromHand(s3, 'p1', s3.players.p1.hand[0].uid);
    s3 = resolvePendingPrompt(s3, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    expect(s3.players.p1.hand.length).toBe(3);
    assertCardConservation(s3);
  });

  it('HV-P02-064-EN (Bokuto zera atributos ou descarta 2), HV-P02-066-EN (Akaashi custo topo 3 + silencia Bokuto) e HV-P02-067-EN (Akaashi Setter Dump 3)', () => {
    // 1. Bokuto choosing not to discard -> all params become 0!
    let s1 = startReady();
    s1 = setHandCards(s1, 'p1', ['HV-P02-064-EN']);
    s1 = playCardFromHand(s1, 'p1', s1.players.p1.hand[0].uid);
    s1 = resolvePendingPrompt(s1, { type: 'CHOOSE_OPTION', optionId: 'zero_stats' });
    expect(computeLivePowers(s1).servePower).toBe(0); // 5 -> 0!
    assertCardConservation(s1);

    // 2. Akaashi HV-P02-066-EN with <3 deck cards -> mandatory deck-top cost blocks activation!
    let s2 = startReady();
    const ag = takeFromDeckAs(s2, 'p1', ['HV-D01-001-EN', 'HV-D01-002-EN']);
    const excessDeck = ag.state.players.p1.deck.slice(2); // leave only 2 cards in deck (<3)
    s2 = {
      ...ag.state,
      phase: 'TOSS',
      players: {
        ...ag.state.players,
        p1: {
          ...ag.state.players.p1,
          deck: ag.state.players.p1.deck.slice(0, 2),
          dropArea: [...ag.state.players.p1.dropArea, ...excessDeck],
          court: { ...ag.state.players.p1.court, toss: ag.taken },
        },
      },
    };
    s2 = setHandCards(s2, 'p1', ['HV-P02-066-EN']);
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid);
    expect(s2.pendingPrompt).toBeNull(); // Auto-skipped because deck < 3!
    expect(s2.players.p1.deck.length).toBe(2); // Never paid partially!
    assertCardConservation(s2);

    // 3. Akaashi HV-P02-066-EN with >=3 deck + 2 Guts silences Bokuto HV-P02-064-EN in ATTACK (keeps ATK 4 without discarding 2!)
    let s3 = startReady();
    const ag3 = takeFromDeckAs(s3, 'p1', ['HV-D01-001-EN', 'HV-D01-002-EN']);
    s3 = {
      ...ag3.state,
      phase: 'TOSS',
      players: {
        ...ag3.state.players,
        p1: {
          ...ag3.state.players.p1,
          court: { ...ag3.state.players.p1.court, toss: ag3.taken },
        },
      },
    };
    s3 = setHandCards(s3, 'p1', ['HV-P02-066-EN', 'HV-P02-064-EN']);
    s3 = playCardFromHand(s3, 'p1', s3.players.p1.hand[0].uid);
    s3 = resolvePendingPrompt(s3, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    s3 = advancePhase(s3); // TOSS -> ATTACK (silencedCharacterNames carries over!)
    s3 = playCardFromHand(s3, 'p1', s3.players.p1.hand[0].uid); // Bokuto silenced -> NO discard prompt, keeps ATK 4!
    expect(s3.pendingPrompt).toBeNull();
    expect(computeLivePowers(s3).attackPower).toBe(4);
    assertCardConservation(s3);

    // 4. Akaashi HV-P02-067-EN [Setter Dump(3)]
    let s4 = startReady();
    const fukuChar = { uid: s4.players.p1.deck[0].uid, card: cardMap.get('HV-P01-043-EN')! };
    s4 = {
      ...s4,
      phase: 'TOSS',
      players: {
        ...s4.players,
        p1: {
          ...s4.players.p1,
          deck: [fukuChar, ...s4.players.p1.deck.slice(1)],
        },
      },
    };
    s4 = setHandCards(s4, 'p1', ['HV-P02-067-EN']);
    s4 = playCardFromHand(s4, 'p1', s4.players.p1.hand[0].uid);
    s4 = resolvePendingPrompt(s4, { type: 'CHOOSE_OPTION', optionId: 'mill_one' });
    s4 = resolvePendingPrompt(s4, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    s4 = resolvePendingPrompt(s4, {
      type: 'SELECT_CARDS',
      selectedUids: [s4.players.p1.hand[0].uid],
    });
    // Skipped Attack Phase completely -> P2 directly in RECEIVE facing Offense 3!
    expect(s4.phase).toBe('RECEIVE');
    expect(s4.activePlayer).toBe('p2');
    expect(s4.incomingOffense).toBe(3);
    expect(s4.pendingDebuffs.p2.cannotBlock).toBe(true);
    assertCardConservation(s4);
  });

  it('HV-P02-080-EN (Ittetsu Takeda), HV-PR-027-EN (Futakuchi mill 3) e HV-PR-028-EN (Shirabu remove Evento adv + -2 Receive)', () => {
    // 1. Ittetsu Takeda returns opponent Head Coach (HV-P01-080-EN) to bottom of opp deck -> opens top 3 search
    let s1 = startReady();
    const oppCoach = takeFromDeckAs(s1, 'p2', ['HV-P01-080-EN']); // Head Coach
    s1 = {
      ...oppCoach.state,
      phase: 'RECEIVE',
      incomingOffense: 3,
      incomingSource: 'SERVE',
      players: {
        ...oppCoach.state.players,
        p2: { ...oppCoach.state.players.p2, eventArea: oppCoach.taken },
      },
    };
    s1 = setHandCards(s1, 'p1', ['HV-P02-080-EN']);
    s1 = playCardFromHand(s1, 'p1', s1.players.p1.hand[0].uid);
    expect(s1.pendingPrompt?.type).toBe('SELECT_FROM_EVENT_AREA');
    s1 = resolvePendingPrompt(s1, {
      type: 'SELECT_CARDS',
      selectedUids: [oppCoach.taken[0].uid],
    });
    expect(s1.players.p2.eventArea.length).toBe(0);
    expect(
      s1.players.p2.deck[s1.players.p2.deck.length - 1].uid
    ).toBe(oppCoach.taken[0].uid);
    expect(s1.pendingPrompt?.type).toBe('SEARCH_TOP_DECK');
    s1 = resolvePendingPrompt(s1, { type: 'SELECT_CARDS', selectedUids: [] });
    assertCardConservation(s1);

    // 2. Futakuchi HV-PR-027-EN -> opponent adds card to hand via SEARCH_TOP_DECK -> mills 3 from top of opp deck!
    let s2 = startReady();
    s2 = setHandCards(s2, 'p1', ['HV-PR-027-EN']);
    s2 = playCardFromHand(s2, 'p1', s2.players.p1.hand[0].uid);
    s2 = advancePhase(s2); // SERVE -> P2 RECEIVE with millOnNonDrawAdd = 3!
    expect(s2.pendingDebuffs.p2.millOnNonDrawAdd).toBe(3);

    // P2 plays HV-D02-012-EN (Draw 1 + Search top 3 for Lev Haiba / So Inuoka): put Lev at deck[1] (after Draw 1!)
    const levAt1 = { uid: s2.players.p2.deck[1].uid, card: cardMap.get('HV-D02-004-EN')! };
    s2 = {
      ...s2,
      players: {
        ...s2.players,
        p2: {
          ...s2.players.p2,
          deck: [s2.players.p2.deck[0], levAt1, ...s2.players.p2.deck.slice(2)],
        },
      },
    };
    s2 = setHandCards(s2, 'p2', ['HV-D02-012-EN']);
    s2 = playCardFromHand(s2, 'p2', s2.players.p2.hand[0].uid);
    expect(s2.pendingPrompt?.type).toBe('SEARCH_TOP_DECK');
    if (s2.pendingPrompt?.type === 'SEARCH_TOP_DECK') {
      const dropBefore = s2.players.p2.dropArea.length;
      s2 = resolvePendingPrompt(s2, {
        type: 'SELECT_CARDS',
        selectedUids: [s2.pendingPrompt.matchingUids[0]],
      });
      expect(s2.players.p2.dropArea.length).toBe(dropBefore + 3); // Milled 3!
    }
    assertCardConservation(s2);

    // 3. Shirabu HV-PR-028-EN: Pay 2 Guts -> remove 1 opp Event -> -2 Receive on opp's next turn
    let s3 = startReady();
    const sg = takeFromDeckAs(s3, 'p1', ['HV-D01-001-EN', 'HV-D01-002-EN']);
    const oe = takeFromDeckAs(sg.state, 'p2', ['HV-D01-011-EN']);
    s3 = {
      ...oe.state,
      phase: 'TOSS',
      players: {
        p1: {
          ...oe.state.players.p1,
          court: { ...oe.state.players.p1.court, toss: sg.taken },
        },
        p2: {
          ...oe.state.players.p2,
          eventArea: oe.taken,
        },
      },
    };
    s3 = setHandCards(s3, 'p1', ['HV-PR-028-EN']);
    s3 = playCardFromHand(s3, 'p1', s3.players.p1.hand[0].uid);
    s3 = resolvePendingPrompt(s3, { type: 'CHOOSE_OPTION', optionId: 'activate' });
    s3 = resolvePendingPrompt(s3, {
      type: 'SELECT_CARDS',
      selectedUids: [oe.taken[0].uid],
    });
    expect(s3.players.p2.eventArea.length).toBe(0);
    expect(s3.players.p2.dropArea.some((c) => c.uid === oe.taken[0].uid)).toBe(true);
    s3 = advancePhase(s3); // TOSS -> ATTACK (debuff pending on p2!)
    expect(s3.pendingDebuffs.p2.receivePenalty).toBe(2);
    assertCardConservation(s3);
  });
});
