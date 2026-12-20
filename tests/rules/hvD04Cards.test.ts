import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import { validateDeck } from '../../shared/engine/deckValidator.js';
import { resolvePendingPrompt } from '../../shared/engine/effectResolver.js';
import {
  advancePhase,
  applyMulligan,
  chooseDefenseMode,
  computeLivePowers,
  createInitialGameState,
  playCardFromHand,
} from '../../shared/engine/rallyMachine.js';
import { isCardSkillManual } from '../../shared/engine/skillParser.js';
import type { CardInstance, GameState, PlayerId } from '../../shared/types/game.js';
import { assertCardConservation, loadTestCards } from './invariants.js';

const { cards, cardMap } = loadTestCards();

function makeInst(cardId: string, uid: string): CardInstance {
  const card = cardMap.get(cardId);
  if (!card) throw new Error(`Card not found: ${cardId}`);
  return { uid, card };
}

function setupAobaMatch(): GameState {
  const d04 = PREBUILT_DECKS.find((d) => d.id === 'prebuilt-aobajohsai-d04');
  const d01 = PREBUILT_DECKS.find((d) => d.id === 'prebuilt-karasuno-d01');
  if (!d04 || !d01) throw new Error('Missing preset decks');
  let st = createInitialGameState({
    mode: 'local-2p',
    p1Deck: d04,
    p2Deck: d01,
    cardMap,
    firstServer: 'p1',
  });
  st = applyMulligan(st, 'p1', []);
  st = applyMulligan(st, 'p2', []);
  return st;
}

function setHandCards(state: GameState, pid: PlayerId, cardIds: string[]): GameState {
  const p = state.players[pid];
  const nextHand = p.hand.map((inst, i) =>
    i < cardIds.length ? makeInst(cardIds[i], inst.uid) : inst
  );
  return {
    ...state,
    players: { ...state.players, [pid]: { ...p, hand: nextHand } },
  };
}

describe('Lote 1 — HV-D04 (Starter Deck Aoba Johsai High School)', () => {
  it('valida catálogo HV-D04 (15 entradas / 13 baseIds), 100% automatizado e Preset Deck oficial de 40 cartas', () => {
    const d04Cards = cards.filter((c) => c.set === 'HV-D04');
    expect(d04Cards.length).toBe(15);
    expect(new Set(d04Cards.map((c) => c.baseId)).size).toBe(13);

    for (const c of d04Cards) {
      expect(c.language).toBe('jp');
      expect(c.translationSource).toBe('unofficial-en');
      expect(isCardSkillManual(c)).toBe(false);
    }

    const preset = PREBUILT_DECKS.find((d) => d.id === 'prebuilt-aobajohsai-d04');
    expect(preset).toBeDefined();
    const val = validateDeck(preset!.entries, cardMap);
    expect(val.isValid).toBe(true);
    expect(val.totalCards).toBe(40);
    expect(val.eventCount).toBe(6);
  });

  it('HV-D04-001 Toru Oikawa: paga 2 Guts Aoba Johsai -> +2 SRV; se algum Guts não for Aoba Johsai -> não dá bônus', () => {
    let st = setupAobaMatch();
    st = setHandCards(st, 'p1', ['HV-D04-001']);
    // Stack 2 Aoba Johsai cards in Serve Area so Oikawa gets 2 Guts upon entering
    const p1 = st.players.p1;
    const g1 = p1.deck[0];
    const g2 = p1.deck[1];
    st = {
      ...st,
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(2),
          court: { ...p1.court, serve: [g1, g2] },
        },
      },
    };

    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'pay_oikawa_d04',
    });
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'param_serve',
    });
    expect(computeLivePowers(st).servePower).toBe(6); // Base 4 + 2
    assertCardConservation(st);

    // Edge case: 1 non-Aoba Johsai Guts -> pays 2 Guts, receives +0 bonus!
    let st2 = setupAobaMatch();
    st2 = setHandCards(st2, 'p1', ['HV-D04-001']);
    const p1b = st2.players.p1;
    const nonAoba = makeInst('HV-D01-001-EN', p1b.deck[0].uid);
    const aoba = p1b.deck[1];
    st2 = {
      ...st2,
      players: {
        ...st2.players,
        p1: {
          ...p1b,
          deck: p1b.deck.slice(2),
          court: { ...p1b.court, serve: [nonAoba, aoba] },
        },
      },
    };
    st2 = playCardFromHand(st2, 'p1', st2.players.p1.hand[0].uid);
    st2 = resolvePendingPrompt(st2, {
      type: 'CHOOSE_OPTION',
      optionId: 'pay_oikawa_d04',
    });
    expect(st2.pendingPrompt).toBeNull();
    expect(computeLivePowers(st2).servePower).toBe(4);
    assertCardConservation(st2);
  });

  it('HV-D04-002 Hajime Iwaizumi: com Oikawa no Set + 2 Guts dá +3 ATK (+4 ATK quando Score Area menor que oponente)', () => {
    let st = setupAobaMatch();
    const p1 = st.players.p1;
    // Place Oikawa in Toss, 2 Guts in Attack, move to ATTACK phase, reduce P1 scoreArea to 1 (< P2's 2)
    const tossOikawa = makeInst('HV-D04-003', p1.deck[0].uid);
    const atkG1 = p1.deck[1];
    const atkG2 = p1.deck[2];
    const scoreCard = p1.scoreArea[0];
    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      volley: { receiveCharacterName: 'Akira Kunimi', tossCharacterName: 'Toru Oikawa', activeBlockSlots: [] },
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(3),
          scoreArea: p1.scoreArea.slice(1), // 1 card vs P2's 2 cards
          hand: [makeInst('HV-D04-002', p1.hand[0].uid), ...p1.hand.slice(1), scoreCard],
          court: { ...p1.court, toss: [tossOikawa], attack: [atkG1, atkG2] },
        },
      },
    };
    assertCardConservation(st);

    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'pay_iwaizumi_d04',
    });
    // Base ATK 1 + 3 + 1 (fewer Score cards) = 5; total offense = SET 2 + ATK 5 = 7
    expect(computeLivePowers(st).attackPower).toBe(5);
    assertCardConservation(st);

    // Edge case: equal Score Area (2 vs 2) -> only +3 ATK (total ATK 4)
    let stEq = setupAobaMatch();
    const p1e = stEq.players.p1;
    stEq = {
      ...stEq,
      phase: 'ATTACK',
      activePlayer: 'p1',
      volley: { receiveCharacterName: 'Akira Kunimi', tossCharacterName: 'Toru Oikawa', activeBlockSlots: [] },
      players: {
        ...stEq.players,
        p1: {
          ...p1e,
          deck: p1e.deck.slice(3),
          hand: [makeInst('HV-D04-002', p1e.hand[0].uid), ...p1e.hand.slice(1)],
          court: {
            ...p1e.court,
            toss: [makeInst('HV-D04-003', p1e.deck[0].uid)],
            attack: [p1e.deck[1], p1e.deck[2]],
          },
        },
      },
    };
    stEq = playCardFromHand(stEq, 'p1', stEq.players.p1.hand[0].uid);
    stEq = resolvePendingPrompt(stEq, {
      type: 'CHOOSE_OPTION',
      optionId: 'pay_iwaizumi_d04',
    });
    expect(computeLivePowers(stEq).attackPower).toBe(4);
    assertCardConservation(stEq);
  });

  it('HV-D04-005 Yutaro Kindaichi: ativa [Stuffed(6)] contra Ofensiva ≤ 2 e NÃO ativa contra Ofensiva ≥ 3', () => {
    let st = setupAobaMatch();
    st = setHandCards(st, 'p1', ['HV-D04-005']);
    st = { ...st, phase: 'DEFENSE_CHOICE', activePlayer: 'p1', incomingOffense: 2, incomingSource: 'ATTACK' };
    st = chooseDefenseMode(st, 'BLOCK');
    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid);
    expect(st.modifiers.stuffedOverride).toBe(6);
    st = advancePhase(st);
    expect(st.incomingOffense).toBe(6);
    assertCardConservation(st);

    // Edge case: Offense 3 -> no Stuffed(6)
    let st2 = setupAobaMatch();
    st2 = setHandCards(st2, 'p1', ['HV-D04-005']);
    st2 = { ...st2, phase: 'DEFENSE_CHOICE', activePlayer: 'p1', incomingOffense: 3, incomingSource: 'ATTACK' };
    st2 = chooseDefenseMode(st2, 'BLOCK');
    st2 = playCardFromHand(st2, 'p1', st2.players.p1.hand[0].uid);
    expect(st2.modifiers.stuffedOverride).toBeNull();
    assertCardConservation(st2);
  });

  it('HV-D04-008 Shinji Watari: paga 4 Guts -> compra 1 carta + +2 RCV; bloqueia opção se Guts < 4', () => {
    let st = setupAobaMatch();
    st = setHandCards(st, 'p1', ['HV-D04-008']);
    const p1 = st.players.p1;
    const guts4 = p1.deck.slice(0, 4);
    st = {
      ...st,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      incomingOffense: 6,
      players: {
        ...st.players,
        p1: { ...p1, deck: p1.deck.slice(4), court: { ...p1.court, receive: guts4 } },
      },
    };
    const handBefore = st.players.p1.hand.length;
    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'pay_watari_d04' });
    expect(computeLivePowers(st).receivePower).toBe(7); // 5 + 2
    expect(st.players.p1.hand.length).toBe(handBefore); // -1 played + 1 drawn
    assertCardConservation(st);

    // Edge case: only 2 Guts -> option disabled / skipped automatically
    let st2 = setupAobaMatch();
    st2 = setHandCards(st2, 'p1', ['HV-D04-008']);
    st2 = { ...st2, phase: 'RECEIVE', activePlayer: 'p1', incomingOffense: 5 };
    st2 = playCardFromHand(st2, 'p1', st2.players.p1.hand[0].uid);
    expect(st2.pendingPrompt).toBeNull();
    expect(computeLivePowers(st2).receivePower).toBe(5);
    assertCardConservation(st2);
  });

  it('HV-D04-012 Event: +1 SRV no Saque, +1 ATK + compra 1 no Ataque, respeitando limite 1x/turno', () => {
    let st = setupAobaMatch();
    st = setHandCards(st, 'p1', ['HV-D04-003', 'HV-D04-012', 'HV-D04-012']);
    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid); // Oikawa SRV 5
    const ev1Uid = st.players.p1.hand[0].uid;
    const ev2Uid = st.players.p1.hand[1].uid;

    st = playCardFromHand(st, 'p1', ev1Uid);
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'd04_012_srv' });
    expect(computeLivePowers(st).servePower).toBe(6); // 5 + 1

    // Edge case: 2nd copy in same turn MUST NOT trigger again
    st = playCardFromHand(st, 'p1', ev2Uid);
    expect(st.pendingPrompt).toBeNull();
    expect(computeLivePowers(st).servePower).toBe(6);
    assertCardConservation(st);
  });

  it('HV-D04-013 Event: +1 RCV + revela topo 1 (Aoba Event -> vai à mão + compra 1); seguro com baralho vazio', () => {
    let st = setupAobaMatch();
    const p1 = st.players.p1;
    // Put an Aoba Event on top of deck
    const topEvent = makeInst('HV-D04-012', p1.deck[0].uid);
    st = {
      ...st,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      incomingOffense: 5,
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: [topEvent, ...p1.deck.slice(1)],
          hand: [
            makeInst('HV-D04-010', p1.hand[0].uid), // Kunimi RCV 5
            makeInst('HV-D04-013', p1.hand[1].uid),
            ...p1.hand.slice(2),
          ],
        },
      },
    };
    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid);
    const handBeforeEv = st.players.p1.hand.length;
    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid);
    expect(computeLivePowers(st).receivePower).toBe(6); // 5 + 1
    // -1 played + 1 revealed Aoba Event added + 1 bonus draw for Event = +1 net!
    expect(st.players.p1.hand.length).toBe(handBeforeEv + 1);
    assertCardConservation(st);

    // Edge case: empty deck (Deck-Out) -> still applies +1 RCV without crashing
    let stEmpty = setupAobaMatch();
    const p1e = stEmpty.players.p1;
    stEmpty = {
      ...stEmpty,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      incomingOffense: 5,
      players: {
        ...stEmpty.players,
        p1: {
          ...p1e,
          dropArea: [...p1e.dropArea, ...p1e.deck],
          deck: [],
          hand: [
            makeInst('HV-D04-010', p1e.hand[0].uid),
            makeInst('HV-D04-013', p1e.hand[1].uid),
            ...p1e.hand.slice(2),
          ],
        },
      },
    };
    stEmpty = playCardFromHand(stEmpty, 'p1', stEmpty.players.p1.hand[0].uid);
    stEmpty = playCardFromHand(stEmpty, 'p1', stEmpty.players.p1.hand[0].uid);
    expect(computeLivePowers(stEmpty).receivePower).toBe(6);
    expect(stEmpty.players.p1.deck.length).toBe(0);
    assertCardConservation(stEmpty);
  });
});
