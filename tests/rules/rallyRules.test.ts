import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import {
  enqueueDirectAction,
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
  getZoneGutsCount,
  playCardFromHand,
} from '../../shared/engine/rallyMachine.js';
import { matchesCardFilter } from '../../shared/engine/skillParser.js';
import type { GameState } from '../../shared/types/game.js';
import { assertCardConservation, loadTestCards } from './invariants.js';

function startReadyMatch(p1Idx = 0, p2Idx = 1): GameState {
  const { cardMap } = loadTestCards();
  let state = createInitialGameState({
    mode: 'local-2p',
    p1Deck: PREBUILT_DECKS[p1Idx],
    p2Deck: PREBUILT_DECKS[p2Idx],
    cardMap,
    firstServer: 'p1',
  });
  state = applyMulligan(state, 'p1', []);
  state = applyMulligan(state, 'p2', []);
  return state;
}

describe('Fase 1.3–1.6 — Regras Oficiais de Rally, Guts por Zona, Event Area, Skills e Interval', () => {
  const { cards, cardMap } = loadTestCards();

  it('rejeita carta com "-" (null) na área correspondente (ex: Nishinoya SRV/BLK null)', () => {
    const state = startReadyMatch();
    const nishinoya = cardMap.get('HV-D01-005-EN')!; // Li: SRV null, BLK null, RCV 5
    expect(nishinoya.stats.serve).toBeNull();
    expect(nishinoya.stats.block).toBeNull();

    const serveCheck = getCardPlayability(state, 'p1', {
      uid: 'test_nishi',
      card: nishinoya,
    });
    expect(serveCheck.playable).toBe(false);

    const blockState: GameState = {
      ...state,
      phase: 'BLOCK',
      incomingOffense: 4,
      incomingSource: 'ATTACK',
    };
    const blockCheck = getCardPlayability(blockState, 'p1', {
      uid: 'test_nishi',
      card: nishinoya,
    });
    expect(blockCheck.playable).toBe(false);
  });

  it('envia Eventos para Event Area (separada da Drop Area), respeita ícone de fase e permite múltiplos Eventos', () => {
    let state = startReadyMatch(0, 1);
    const lookUp = cardMap.get('HV-D01-011-EN')!; // [Receive]
    const slideAtk = cardMap.get('HV-D01-012-EN')!; // [Attack]
    const daichi = cardMap.get('HV-D01-008-EN')!;

    // In SERVE phase, [Receive] and [Attack] events must NOT be playable
    expect(
      getCardPlayability(state, 'p1', { uid: 'ev1', card: lookUp }).playable
    ).toBe(false);
    expect(
      getCardPlayability(state, 'p1', { uid: 'ev2', card: slideAtk }).playable
    ).toBe(false);

    // Move P1 to RECEIVE facing 5, give P1 two copies of HV-D01-011-EN + Daichi (replacing 3 hand cards so conservation stays 40)
    const keptHand = state.players.p1.hand.slice(3);
    const removedToDrop = state.players.p1.hand.slice(0, 3);
    // Use actual deck cards' UIDs or adjust drop cleanly: put 3 cards from hand into drop, take 3 from deck to replace
    const baseDeck = state.players.p1.deck.slice(3);
    state = {
      ...state,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      incomingOffense: 6,
      incomingSource: 'SERVE',
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          hand: [
            ...keptHand,
            { uid: state.players.p1.deck[0].uid, card: daichi },
            { uid: state.players.p1.deck[1].uid, card: lookUp },
            { uid: state.players.p1.deck[2].uid, card: lookUp },
          ],
          deck: baseDeck,
          dropArea: removedToDrop,
        },
      },
    };
    assertCardConservation(state);

    const dropBefore = state.players.p1.dropArea.length;
    const ev1Uid = state.players.p1.hand[state.players.p1.hand.length - 2].uid;
    const ev2Uid = state.players.p1.hand[state.players.p1.hand.length - 1].uid;
    const charUid = state.players.p1.hand[state.players.p1.hand.length - 3].uid;

    state = playCardFromHand(state, 'p1', charUid);
    state = playCardFromHand(state, 'p1', ev1Uid);
    state = playCardFromHand(state, 'p1', ev2Uid);

    // Both events are in eventArea, Drop Area unchanged, and both buffs stacked!
    expect(state.players.p1.eventArea.length).toBe(2);
    expect(state.players.p1.dropArea.length).toBe(dropBefore);
    expect(computeLivePowers(state).receivePower).toBe(7); // Daichi 5 + 1 + 1
    assertCardConservation(state);
  });

  it('cumpre o fluxo completo SERVE -> DRAW(1)+RECEIVE -> SET -> ATTACK -> DEFENSE_CHOICE(BLOCK sem Draw) -> retorno 0 + Side Blockers na Drop', () => {
    let state = startReadyMatch(0, 1);

    // 1. SERVE: P1 serves with Yamaguchi (SRV 5)
    const yama = cardMap.get('HV-D01-004-EN')!;
    const p1ServeUid = state.players.p1.hand[0].uid;
    state = {
      ...state,
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          hand: [
            { uid: p1ServeUid, card: yama },
            ...state.players.p1.hand.slice(1),
          ],
        },
      },
    };
    state = playCardFromHand(state, 'p1', p1ServeUid);
    expect(computeLivePowers(state).servePower).toBe(5);
    assertCardConservation(state);

    const p2HandBeforeServe = state.players.p2.hand.length;
    state = advancePhase(state);

    // After SERVE: P2 MUST enter RECEIVE (cannot choose BLOCK against Serve!) and Draw exactly 1 card!
    expect(state.phase).toBe('RECEIVE');
    expect(state.activePlayer).toBe('p2');
    expect(state.incomingOffense).toBe(5);
    expect(state.incomingSource).toBe('SERVE');
    expect(state.players.p2.hand.length).toBe(p2HandBeforeServe + 1);
    assertCardConservation(state);

    // Choosing BLOCK against SERVE must be ignored/rejected
    const blockAttempt = chooseDefenseMode(state, 'BLOCK');
    expect(blockAttempt.phase).toBe('RECEIVE');

    // 2. RECEIVE -> SET -> ATTACK with same-name restrictions checked
    const kai = cardMap.get('HV-D02-005-EN')!; // RCV 5, TOS 0
    const kenma = cardMap.get('HV-D02-001-EN')!; // TOS 1, ATK 0
    const inuoka = cardMap.get('HV-D02-008-EN')!; // ATK 3, BLK 3
    const p2HandUids = state.players.p2.hand.slice(0, 4).map((c) => c.uid);
    state = {
      ...state,
      players: {
        ...state.players,
        p2: {
          ...state.players.p2,
          hand: [
            { uid: p2HandUids[0], card: kai },
            { uid: p2HandUids[1], card: kai }, // duplicate name for Set ban test
            { uid: p2HandUids[2], card: kenma },
            { uid: p2HandUids[3], card: inuoka },
            ...state.players.p2.hand.slice(4),
          ],
        },
      },
    };

    // P2 Receives with Kai (5 >= 5) -> Confirm -> TOSS
    state = playCardFromHand(state, 'p2', p2HandUids[0]);
    expect(computeLivePowers(state).canConfirmPhase).toBe(true);
    state = advancePhase(state);
    expect(state.phase).toBe('TOSS');

    // Same name "Nobuyuki Kai" must be forbidden in TOSS right after RECEIVE!
    expect(
      getCardPlayability(state, 'p2', { uid: p2HandUids[1], card: kai }).playable
    ).toBe(false);

    // Play Kenma (TOS 1) -> Confirm -> ATTACK
    state = playCardFromHand(state, 'p2', p2HandUids[2]);
    state = advancePhase(state);
    expect(state.phase).toBe('ATTACK');

    // Same name "Kenma Kozume" must be forbidden in ATTACK right after TOSS!
    expect(
      getCardPlayability(state, 'p2', { uid: 'dup_kenma', card: kenma })
        .playable
    ).toBe(false);

    // Play Inuoka (ATK 3) -> Total Offense = SET 1 + ATK 3 = 4!
    state = playCardFromHand(state, 'p2', p2HandUids[3]);
    expect(computeLivePowers(state).totalOffensePower).toBe(4);
    state = advancePhase(state);

    // 3. DEFENSE_CHOICE for P1: Choosing BLOCK skips Draw Phase (0 cards drawn!)
    expect(state.phase).toBe('DEFENSE_CHOICE');
    expect(state.activePlayer).toBe('p1');
    const p1HandBeforeBlockChoice = state.players.p1.hand.length;
    state = chooseDefenseMode(state, 'BLOCK');
    expect(state.phase).toBe('BLOCK');
    expect(state.players.p1.hand.length).toBe(p1HandBeforeBlockChoice); // 0 cards drawn!
    assertCardConservation(state);

    // Put Tsukishima (BLK 3), dup Tsukishima, and Hinata (BLK 2) in P1 hand
    const tsuki = cardMap.get('HV-D01-003-EN')!; // BLK 3
    const hinata = cardMap.get('HV-D01-001-EN')!; // BLK 2
    const p1Uids = state.players.p1.hand.slice(0, 3).map((c) => c.uid);
    state = {
      ...state,
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          hand: [
            { uid: p1Uids[0], card: tsuki },
            { uid: p1Uids[1], card: tsuki },
            { uid: p1Uids[2], card: hinata },
            ...state.players.p1.hand.slice(3),
          ],
        },
      },
    };

    // Play Center Blocker Tsukishima (BLK 3 < 4 -> cannot confirm yet!)
    state = playCardFromHand(state, 'p1', p1Uids[0]);
    expect(computeLivePowers(state).blockPower).toBe(3);
    expect(computeLivePowers(state).canConfirmPhase).toBe(false);

    // Duplicate Tsukishima MUST be forbidden in Block Area!
    expect(
      getCardPlayability(state, 'p1', { uid: p1Uids[1], card: tsuki }).playable
    ).toBe(false);

    // Play Side Blocker Hinata (BLK 2 -> Total 5 >= 4 -> Block succeeds!)
    state = playCardFromHand(state, 'p1', p1Uids[2]);
    expect(computeLivePowers(state).blockPower).toBe(5);
    expect(computeLivePowers(state).canConfirmPhase).toBe(true);

    const p2HandBeforeBlockReturn = state.players.p2.hand.length;
    state = advancePhase(state);

    // Official rules verified:
    // - Returns Offense Point = 0 directly to P2 RECEIVE (cannot Block!)
    // - P2 draws 1 card in Draw Phase
    // - Side blocker (Hinata) went to P1 Drop Area; Center blocker (Tsukishima) stayed on court!
    expect(state.phase).toBe('RECEIVE');
    expect(state.activePlayer).toBe('p2');
    expect(state.incomingOffense).toBe(0);
    expect(state.incomingSource).toBe('BLOCK_STUFF');
    expect(state.players.p2.hand.length).toBe(p2HandBeforeBlockReturn + 1);
    expect(state.players.p1.court.block[0].length).toBe(1);
    expect(state.players.p1.court.block[1].length).toBe(0);
    expect(state.players.p1.dropArea.some((c) => c.uid === p1Uids[2])).toBe(
      true
    );
    assertCardConservation(state);
  });

  it('empilha Guts por zona, paga Guts apenas da zona específica e dispara Lev Haiba (HV-D02-004-EN) do Ataque para Side Blocker', () => {
    let state = startReadyMatch(1, 0); // P1 = Nekoma
    const lev = cardMap.get('HV-D02-004-EN')!;
    const kuroo = cardMap.get('HV-D02-002-EN')!;
    const kai = cardMap.get('HV-D02-005-EN')!;

    // Place Lev on top of Attack Area with 2 Guts underneath (moving 3 cards from deck into attack stack)
    const [g1, g2, g3, ...restDeck] = state.players.p1.deck;
    const kurooUid = state.players.p1.hand[0].uid;
    state = {
      ...state,
      phase: 'BLOCK',
      activePlayer: 'p1',
      incomingOffense: 5,
      incomingSource: 'ATTACK',
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          deck: restDeck,
          hand: [
            { uid: kurooUid, card: kuroo },
            ...state.players.p1.hand.slice(1),
          ],
          court: {
            ...state.players.p1.court,
            attack: [
              { uid: g1.uid, card: kai },
              { uid: g2.uid, card: kai },
              { uid: g3.uid, card: lev },
            ],
          },
        },
      },
    };
    assertCardConservation(state);
    expect(getZoneGutsCount(state.players.p1.court, 'attack')).toBe(2);

    // P1 plays Kuroo (BLK 3) into Block Area -> Lev Haiba's reactive Attack-Area trigger opens CHOOSE_OPTION!
    state = playCardFromHand(state, 'p1', kurooUid);
    expect(state.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    expect(state.pendingPrompt?.sourceCard.cardNo).toBe('HV-D02-004-EN');

    state = resolvePendingPrompt(state, {
      type: 'CHOOSE_OPTION',
      optionId: 'activate',
    });

    // Lev paid 2 Guts strictly from Attack Area -> Drop Area, and entered Block Slot 1 as Side Blocker (total BLK 3+2=5)!
    expect(state.players.p1.dropArea.length).toBe(2);
    expect(state.players.p1.court.attack.length).toBe(0);
    expect(state.players.p1.court.block[1].length).toBe(1);
    expect(state.players.p1.court.block[1][0].card.name).toBe('Lev Haiba');
    expect(computeLivePowers(state).blockPower).toBe(5);
    assertCardConservation(state);
  });

  it('valida Atsumu Miya (HV-D03-001-EN & HV-D03-003-EN) e HV-D03-013-EN 100% automatizados', () => {
    let state = startReadyMatch(2, 0); // P1 = Inarizaki
    const atsumuServe = cardMap.get('HV-D03-003-EN')!;
    const evCard = cardMap.get('HV-D03-013-EN')!;
    const u0 = state.players.p1.hand[0].uid;
    const u1 = state.players.p1.hand[1].uid;

    state = {
      ...state,
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          hand: [
            { uid: u0, card: atsumuServe },
            { uid: u1, card: evCard },
            ...state.players.p1.hand.slice(2),
          ],
        },
      },
    };
    assertCardConservation(state);

    // Play Atsumu Serve -> Activate (send 1 Event to Event Area) -> Select Event -> Draw 1 -> Choose Option (Opp next Set -2!)
    state = playCardFromHand(state, 'p1', u0);
    expect(state.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    state = resolvePendingPrompt(state, {
      type: 'CHOOSE_OPTION',
      optionId: 'activate',
    });
    expect(state.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
    state = resolvePendingPrompt(state, {
      type: 'SELECT_CARDS',
      selectedUids: [u1],
    });
    expect(state.players.p1.eventArea.length).toBe(1);
    expect(state.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    state = resolvePendingPrompt(state, {
      type: 'CHOOSE_OPTION',
      optionId: 'opt_2', // Opponent next Set -2!
    });
    expect(state.modifiers.opponentNextTossPenalty).toBe(2);
    assertCardConservation(state);
  });

  it('valida cartas multi-afiliação e conservação em SEARCH_TOP_DECK (bottom e drop)', () => {
    const dualSchoolCard = cards.find(
      (c) => c.school && c.school.includes('/')
    )!;
    expect(dualSchoolCard).toBeDefined();
    const [schoolA, schoolB] = dualSchoolCard.school!
      .split('/')
      .map((s) => s.trim());
    expect(
      matchesCardFilter(dualSchoolCard, { school: schoolA, label: schoolA })
    ).toBe(true);
    expect(
      matchesCardFilter(dualSchoolCard, { school: schoolB, label: schoolB })
    ).toBe(true);

    let state = startReadyMatch(0, 1);
    const dummy = cardMap.get('HV-D02-012-EN')!;
    // Test restDestination = 'drop'
    state = enqueueDirectAction(state, 'p1', dummy, {
      type: 'SEARCH_TOP_DECK',
      lookCount: 3,
      minPick: 0,
      maxPick: 1,
      filter: { school: 'Karasuno', label: 'Escola: Karasuno' },
      restDestination: 'drop',
    });
    assertCardConservation(state);
    expect(state.pendingPrompt?.type).toBe('SEARCH_TOP_DECK');
    if (state.pendingPrompt?.type === 'SEARCH_TOP_DECK') {
      const pick = state.pendingPrompt.matchingUids.slice(0, 1);
      state = resolvePendingPrompt(state, {
        type: 'SELECT_CARDS',
        selectedUids: pick,
      });
      expect(state.players.p1.dropArea.length).toBe(3 - pick.length);
    }
    assertCardConservation(state);
  });

  it('executa LOST, Interval (compra até 6, quem tem >=6 não compra, perdedor pega Score, vencedor saca) e Vitória em 3 sets', () => {
    let state = startReadyMatch(0, 1);
    // Give P1 7 cards by moving 1 from deck -> P1 should NOT draw in Interval
    const extra = state.players.p1.deck[0];
    state = {
      ...state,
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          hand: [...state.players.p1.hand, extra],
          deck: state.players.p1.deck.slice(1),
        },
      },
    };
    assertCardConservation(state);

    // Set 1: P2 loses -> P1 wins (1-0), P2 takes 1 Score card (2->1), P1 stays at 7 hand, P1 serves Set 2
    state = concedePoint(state, 'p2', 'teste set 1');
    expect(state.players.p1.setsWon).toBe(1);
    expect(state.players.p2.scoreArea.length).toBe(1);
    expect(state.players.p1.hand.length).toBe(7); // >= 6 did not draw
    expect(state.servingPlayer).toBe('p1');
    expect(state.phase).toBe('SERVE');
    assertCardConservation(state);

    // Set 2: P2 loses -> P1 wins (2-0), P2 takes last Score card (1->0)
    state = concedePoint(state, 'p2', 'teste set 2');
    expect(state.players.p1.setsWon).toBe(2);
    expect(state.players.p2.scoreArea.length).toBe(0);
    assertCardConservation(state);

    // Set 3: P2 loses with empty Score Area -> Immediate Match Loss (GAME_OVER, P1 wins 3-0)!
    state = concedePoint(state, 'p2', 'teste set 3');
    expect(state.phase).toBe('GAME_OVER');
    expect(state.winner).toBe('p1');
    expect(state.players.p1.setsWon).toBe(3);
    assertCardConservation(state);
  });

  it('cumpre FAQ oficial de Deck-Out (0 cartas): nunca reembaralha Descarte, não declara LOST e continua em Draw, Interval, skills multi-parte, Search e retorno ao fundo', () => {
    let state = startReadyMatch(0, 1);
    const lookUp = cardMap.get('HV-D01-011-EN')!; // [Receive] Draw 1 card. +1/+2 Receive Point
    const daichi = cardMap.get('HV-D01-008-EN')!;
    const yama = cardMap.get('HV-D01-004-EN')!; // SRV 5

    // Empty BOTH players' decks into their Drop Areas (still conserving 40 cards!)
    const p1DropInitial = state.players.p1.deck.length;
    const p2DropInitial = state.players.p2.deck.length;
    state = {
      ...state,
      players: {
        p1: {
          ...state.players.p1,
          hand: [
            { uid: state.players.p1.hand[0].uid, card: yama },
            ...state.players.p1.hand.slice(1),
          ],
          dropArea: [...state.players.p1.dropArea, ...state.players.p1.deck],
          deck: [],
        },
        p2: {
          ...state.players.p2,
          hand: [
            { uid: state.players.p2.hand[0].uid, card: daichi },
            { uid: state.players.p2.hand[1].uid, card: lookUp },
            ...state.players.p2.hand.slice(2),
          ],
          dropArea: [...state.players.p2.dropArea, ...state.players.p2.deck],
          deck: [],
        },
      },
    };
    assertCardConservation(state);
    expect(state.players.p1.deck.length).toBe(0);
    expect(state.players.p2.deck.length).toBe(0);

    // 1. Draw Phase com deck = 0 (P1 saca -> P2 entra em RECEIVE e tenta comprar 1)
    const p2HandBeforeDraw = state.players.p2.hand.length;
    state = playCardFromHand(state, 'p1', state.players.p1.hand[0].uid);
    state = advancePhase(state);
    expect(state.phase).toBe('RECEIVE');
    expect(state.activePlayer).toBe('p2');
    // P2 NÃO comprou carta, NÃO reembaralhou Drop Area e NÃO perdeu o set!
    expect(state.players.p2.hand.length).toBe(p2HandBeforeDraw);
    expect(state.players.p2.deck.length).toBe(0);
    expect(state.players.p2.dropArea.length).toBe(p2DropInitial);
    assertCardConservation(state);

    // 2. Skill de compra multi-parte (HV-D01-011-EN: Draw 1 + Receive buff) com deck = 0:
    // Compra 0 (sem reembaralhar Drop), MAS continua resolvendo o buff +Receive!
    const daichiUid = state.players.p2.hand[0].uid;
    const lookUpUid = state.players.p2.hand[1].uid;
    state = playCardFromHand(state, 'p2', daichiUid);
    const handBeforeEvent = state.players.p2.hand.length;
    state = playCardFromHand(state, 'p2', lookUpUid);
    expect(state.players.p2.hand.length).toBe(handBeforeEvent - 1); // 0 compradas
    expect(state.players.p2.deck.length).toBe(0);
    expect(state.players.p2.dropArea.length).toBe(p2DropInitial);
    expect(computeLivePowers(state).receivePower).toBe(6); // Daichi 5 + 1 buff!
    assertCardConservation(state);

    // 3. Trigger condicional dependente de compra real (onDrawnActions) NÃO dispara com 0 cartas compradas!
    state = enqueueDirectAction(state, 'p2', lookUp, {
      type: 'DRAW_CARDS',
      count: 1,
      onDrawnActions: [{ type: 'MODIFY_POWER', stat: 'receive', amount: 5 }],
    });
    expect(computeLivePowers(state).receivePower).toBe(6); // +5 NÃO disparou!
    expect(state.players.p2.dropArea.length).toBe(p2DropInitial);
    assertCardConservation(state);

    // 4. SEARCH_TOP_DECK com deck = 0: NÃO reembaralha Drop Area, revela 0 e segue sem prompt travado!
    const searchCard = cardMap.get('HV-D02-012-EN')!;
    state = enqueueDirectAction(state, 'p1', searchCard, {
      type: 'SEARCH_TOP_DECK',
      lookCount: 3,
      minPick: 0,
      maxPick: 1,
      filter: { label: 'Qualquer' },
      restDestination: 'bottom',
    });
    expect(state.pendingPrompt).toBeNull();
    expect(state.players.p1.deck.length).toBe(0);
    expect(state.players.p1.dropArea.length).toBe(p1DropInitial);
    assertCardConservation(state);

    // 5. Devolver carta para o fundo de um deck vazio continua funcionando (deck 0 -> 1)
    const p1CardToBottom = state.players.p1.hand[0].uid;
    state = enqueueDirectAction(state, 'p1', searchCard, {
      type: 'SELECT_FROM_HAND',
      minPick: 1,
      maxPick: 1,
      destination: 'deck-bottom',
      promptTitle: 'Teste Fundo Vazio',
    });
    expect(state.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
    state = resolvePendingPrompt(state, {
      type: 'SELECT_CARDS',
      selectedUids: [p1CardToBottom],
    });
    expect(state.players.p1.deck.length).toBe(1);
    expect(state.players.p1.deck[0].uid).toBe(p1CardToBottom);

    // 6. SEARCH_TOP_DECK com deck menor que lookCount (1 carta < 3): revela apenas 1 e NÃO reembaralha Drop!
    state = enqueueDirectAction(state, 'p1', searchCard, {
      type: 'SEARCH_TOP_DECK',
      lookCount: 3,
      minPick: 0,
      maxPick: 1,
      filter: { label: 'Qualquer' },
      restDestination: 'bottom',
    });
    expect(state.pendingPrompt?.type).toBe('SEARCH_TOP_DECK');
    if (state.pendingPrompt?.type === 'SEARCH_TOP_DECK') {
      expect(state.pendingPrompt.revealedCards.length).toBe(1);
    }
    expect(state.players.p1.dropArea.length).toBe(p1DropInitial);
    state = resolvePendingPrompt(state, {
      type: 'SELECT_CARDS',
      selectedUids: [],
    });
    expect(state.players.p1.deck.length).toBe(1);
    assertCardConservation(state);

    // 7. Interval com deck = 0 (P2) e deck = 1 (P1): compra só o disponível, NÃO reembaralha Drop!
    const p1HandBeforeInt = state.players.p1.hand.length;
    const p2HandBeforeInt = state.players.p2.hand.length;
    state = concedePoint(state, 'p2', 'interval deck-out test');
    expect(state.phase).toBe('SERVE');
    expect(state.players.p1.deck.length).toBe(0);
    expect(state.players.p2.deck.length).toBe(0);
    expect(state.players.p1.dropArea.length).toBe(p1DropInitial);
    expect(state.players.p2.dropArea.length).toBe(p2DropInitial);
    expect(state.players.p1.hand.length).toBe(Math.min(6, p1HandBeforeInt + 1));
    expect(state.players.p2.hand.length).toBe(p2HandBeforeInt + 1); // +1 da Score Area apenas
    assertCardConservation(state);
  });

  it('isola Pay Guts por zona (nunca usa pool global) e expira buffs na End Phase', () => {
    let state = startReadyMatch(0, 1);
    const hinata = cardMap.get('HV-D01-001-EN')!; // [Enter][Attack Area] Pay 2 Guts -> +2 ATK
    const daichi = cardMap.get('HV-D01-008-EN')!;

    // Put 3 Guts in RECEIVE area, 0 Guts in ATTACK area!
    const [r1, r2, r3, r4, ...restDeck] = state.players.p1.deck;
    const hUid = state.players.p1.hand[0].uid;
    state = {
      ...state,
      phase: 'ATTACK',
      activePlayer: 'p1',
      modifiers: {
        ...state.modifiers,
        receiveBuff: 3, // simulate buff from earlier in turn
      },
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          deck: restDeck,
          hand: [{ uid: hUid, card: hinata }, ...state.players.p1.hand.slice(1)],
          court: {
            ...state.players.p1.court,
            receive: [
              { uid: r1.uid, card: daichi },
              { uid: r2.uid, card: daichi },
              { uid: r3.uid, card: daichi },
              { uid: r4.uid, card: daichi },
            ],
            toss: [],
            attack: [],
          },
        },
      },
    };
    assertCardConservation(state);
    expect(getZoneGutsCount(state.players.p1.court, 'receive')).toBe(3);
    expect(getZoneGutsCount(state.players.p1.court, 'attack')).toBe(0);

    // Playing Hinata into Attack Area MUST auto-skip Pay 2 Guts (must NOT steal Guts from Receive Area!)
    state = playCardFromHand(state, 'p1', hUid);
    expect(state.pendingPrompt).toBeNull();
    expect(getZoneGutsCount(state.players.p1.court, 'receive')).toBe(3);
    expect(state.players.p1.dropArea.length).toBe(0);
    expect(state.modifiers.attackBuff).toBe(0);

    // Advance Attack -> End Phase clears turn modifiers (receiveBuff returns to 0!)
    state = advancePhase(state);
    expect(state.phase).toBe('DEFENSE_CHOICE');
    expect(state.modifiers.receiveBuff).toBe(0);
    expect(state.modifiers.attackBuff).toBe(0);
    assertCardConservation(state);
  });

  it('Atsumu Miya (HV-D03-003-EN) pula automaticamente se não houver carta Event na mão', () => {
    let state = startReadyMatch(2, 0);
    const atsumu = cardMap.get('HV-D03-003-EN')!;
    const charCard = cardMap.get('HV-D03-004-EN')!; // Character
    // Replace entire P1 hand with Characters (0 Events)
    state = {
      ...state,
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          hand: state.players.p1.hand.map((inst, idx) => ({
            uid: inst.uid,
            card: idx === 0 ? atsumu : charCard,
          })),
        },
      },
    };
    assertCardConservation(state);

    const handBefore = state.players.p1.hand.length;
    state = playCardFromHand(state, 'p1', state.players.p1.hand[0].uid);
    // Must auto-skip without drawing or prompting!
    expect(state.pendingPrompt).toBeNull();
    expect(state.players.p1.hand.length).toBe(handBefore - 1);
    expect(state.modifiers.serveBuff).toBe(0);
    assertCardConservation(state);
  });
});
