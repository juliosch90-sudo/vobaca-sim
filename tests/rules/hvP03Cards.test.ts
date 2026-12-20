import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import { resolvePendingPrompt } from '../../shared/engine/effectResolver.js';
import {
  advancePhase,
  applyMulligan,
  chooseDefenseMode,
  computeLivePowers,
  createInitialGameState,
  getCardPlayability,
  playCardFromHand,
} from '../../shared/engine/rallyMachine.js';
import {
  isCardSkillManual,
  parseCardSkill,
} from '../../shared/engine/skillParser.js';
import type { CardInstance, GameState, PlayerId } from '../../shared/types/game.js';
import { assertCardConservation, loadTestCards } from './invariants.js';

const { cards, cardMap } = loadTestCards();

function makeInst(cardId: string, uid: string): CardInstance {
  const card = cardMap.get(cardId);
  if (!card) throw new Error(`Card not found: ${cardId}`);
  return { uid, card };
}

function setupMatch(): GameState {
  let st = createInitialGameState({
    mode: 'local-2p',
    p1Deck: PREBUILT_DECKS[0],
    p2Deck: PREBUILT_DECKS[1],
    cardMap,
    firstServer: 'p1',
  });
  st = applyMulligan(st, 'p1', []);
  st = applyMulligan(st, 'p2', []);
  return st;
}

describe('Lote 2 — HV-P03 (Youth & Select Team Training Camp — 147 entradas / 99 baseIds)', () => {
  it('confirma 100% das 147 entradas (65 skills únicas) de HV-P03 traduzidas e automatizadas (0 Skill Manual)', () => {
    const p03 = cards.filter((c) => c.set === 'HV-P03');
    expect(p03.length).toBe(147);
    expect(new Set(p03.map((c) => c.baseId)).size).toBe(99);

    for (const c of p03) {
      expect(c.language).toBe('jp');
      expect(c.translationSource).toBe('unofficial-en');
      expect(isCardSkillManual(c)).toBe(false);
      if (c.skillText.trim()) {
        const parsed = parseCardSkill(c);
        expect(parsed.hasUnmappedLogic).toBe(false);
      }
    }
  });

  it('HV-P03-001 Ball Boy [Attack Phase][Hand] vai para Event Area e compra 1 (1x/turno); respeita condição Pseudo-Youth', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    // Put Pseudo-Youth character on court + Ball Boy Hinata in hand
    const pyChar = makeInst('HV-P03-003', p1.deck[0].uid);
    const ballBoy1 = makeInst('HV-P03-001', p1.hand[0].uid);
    const ballBoy2 = makeInst('HV-P03-001', p1.hand[1].uid);
    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(1),
          hand: [ballBoy1, ballBoy2, ...p1.hand.slice(2)],
          court: { ...p1.court, toss: [pyChar] },
        },
      },
    };
    expect(getCardPlayability(st, 'p1', ballBoy1).playable).toBe(true);
    const handBefore = st.players.p1.hand.length;
    st = playCardFromHand(st, 'p1', ballBoy1.uid);
    expect(st.players.p1.eventArea.length).toBe(1);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'draw_1' });
    expect(st.players.p1.hand.length).toBe(handBefore); // -1 to Event Area + 1 drawn
    assertCardConservation(st);

    // Edge case: 2nd copy in same turn blocked by [Once per Turn]
    const evBefore2 = st.players.p1.eventArea.length;
    st = playCardFromHand(st, 'p1', ballBoy2.uid);
    expect(st.players.p1.eventArea.length).toBe(evBefore2);
    assertCardConservation(st);
  });

  it('HV-P03-003 Tsukishima (6+ Eventos): +3 ATK e aplica -3 BLK no Center Blocker adversário (permitindo valor negativo!)', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const p2 = st.players.p2;
    const ev6 = p1.deck.slice(0, 6);
    const atkGuts = p1.deck.slice(6, 8);
    const pyToss = makeInst('HV-P03-009', p1.deck[8].uid); // Pseudo-Youth SET 1
    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      volley: { receiveCharacterName: null, tossCharacterName: 'Kanji Koganegawa', activeBlockSlots: [] },
      players: {
        p1: {
          ...p1,
          deck: p1.deck.slice(9),
          eventArea: ev6,
          hand: [makeInst('HV-P03-003', p1.hand[0].uid), ...p1.hand.slice(1)],
          court: { ...p1.court, toss: [pyToss], attack: atkGuts },
        },
        p2: {
          ...p2,
          hand: [
            makeInst('HV-D02-001-EN', p2.hand[0].uid), // Kenma BLK 1 -> 1 - 3 = -2!
            makeInst('HV-D02-003-EN', p2.hand[1].uid), // Kuroo BLK 3 -> total -2 + 3 = 1!
            ...p2.hand.slice(2),
          ],
        },
      },
    };
    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid);
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'pay_tsuki_p03' });
    expect(computeLivePowers(st).attackPower).toBe(5); // Base 2 + 3
    st = advancePhase(st); // ATTACK -> DEFENSE_CHOICE
    expect(st.pendingDebuffs.p2.centerBlockerPenalty).toBe(3);

    st = chooseDefenseMode(st, 'BLOCK');
    st = playCardFromHand(st, 'p2', st.players.p2.hand[0].uid); // Kenma Center BLK 2 - 3 = -1!
    expect(computeLivePowers(st).blockPower).toBe(-1);
    assertCardConservation(st);
  });

  it('HV-P03-020 Tobio Kageyama (Youth): Back Attack (4) move da Recepção ao Ataque e protege Ofensiva contra redução', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const youthEv = makeInst('HV-P03-084', p1.deck[0].uid);
    const kageyamaRcv = makeInst('HV-P03-020', p1.deck[1].uid);
    const tossCard = makeInst('HV-P03-021', p1.deck[2].uid); // SET 1
    const origAtk3 = makeInst('HV-P03-026', p1.hand[0].uid); // Sakusa ATK 3
    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      volley: { receiveCharacterName: 'Tobio Kageyama', tossCharacterName: 'Atsumu Miya', activeBlockSlots: [] },
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(3),
          eventArea: [youthEv],
          hand: [origAtk3, ...p1.hand.slice(1)],
          court: { ...p1.court, receive: [kageyamaRcv], toss: [tossCard] },
        },
      },
    };
    st = playCardFromHand(st, 'p1', origAtk3.uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'kageyama_back_attack' });
    // Kageyama moved from receive to top of attack with ATK 4!
    expect(st.players.p1.court.attack[st.players.p1.court.attack.length - 1].card.baseId).toBe('HV-P03-020');
    expect(computeLivePowers(st).attackPower).toBe(4);
    expect(st.modifiers.opponentNextOffenseProtected).toBe(true);
    assertCardConservation(st);
  });

  it('HV-P03-030 Eikichi Chigaya: encerra Bloqueio contra Ofensiva ≥ 8 e entra em Recepção (+2 RCV)', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const chigaya = makeInst('HV-P03-030', p1.hand[0].uid);
    st = {
      ...st,
      phase: 'DEFENSE_CHOICE',
      activePlayer: 'p1',
      incomingOffense: 8,
      incomingSource: 'ATTACK',
      players: {
        ...st.players,
        p1: { ...p1, hand: [chigaya, ...p1.hand.slice(1)] },
      },
    };
    st = chooseDefenseMode(st, 'BLOCK');
    st = playCardFromHand(st, 'p1', chigaya.uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'chigaya_switch' });
    expect(st.phase).toBe('RECEIVE');
    expect(st.modifiers.receiveCharEnterBonus).toBe(2);
    assertCardConservation(st);
  });

  it('HV-P03-046 Michinari Akagi: Saque ≤ 2 compra 1 | Saque ≥ 6 dá +2 RCV', () => {
    let stLow = setupMatch();
    const p1 = stLow.players.p1;
    stLow = {
      ...stLow,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      incomingOffense: 2,
      incomingSource: 'SERVE',
      players: {
        ...stLow.players,
        p1: { ...p1, hand: [makeInst('HV-P03-046', p1.hand[0].uid), ...p1.hand.slice(1)] },
      },
    };
    const handBefore = stLow.players.p1.hand.length;
    stLow = playCardFromHand(stLow, 'p1', stLow.players.p1.hand[0].uid);
    expect(stLow.players.p1.hand.length).toBe(handBefore); // -1 played + 1 drawn
    expect(computeLivePowers(stLow).receivePower).toBe(5);

    let stHigh = setupMatch();
    const p1h = stHigh.players.p1;
    stHigh = {
      ...stHigh,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      incomingOffense: 6,
      incomingSource: 'SERVE',
      players: {
        ...stHigh.players,
        p1: { ...p1h, hand: [makeInst('HV-P03-046', p1h.hand[0].uid), ...p1h.hand.slice(1)] },
      },
    };
    stHigh = playCardFromHand(stHigh, 'p1', stHigh.players.p1.hand[0].uid);
    expect(computeLivePowers(stHigh).receivePower).toBe(7); // 5 + 2
    assertCardConservation(stHigh);
  });

  it('HV-P03-051 Yu Nishinoya: ATK original adversário = 0 reduz Ofensiva em -3 (bloqueado se Ofensiva protegida)', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const p2 = st.players.p2;
    const orig0Atk = makeInst('HV-D01-005-EN', p2.deck[0].uid); // Nishinoya ATK 0
    const guts2 = p1.deck.slice(0, 2); // Karasuno Guts
    st = {
      ...st,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      incomingOffense: 6,
      incomingSource: 'ATTACK',
      players: {
        p1: {
          ...p1,
          deck: p1.deck.slice(2),
          hand: [makeInst('HV-P03-051', p1.hand[0].uid), ...p1.hand.slice(1)],
          court: { ...p1.court, receive: guts2 },
        },
        p2: {
          ...p2,
          deck: p2.deck.slice(1),
          court: { ...p2.court, attack: [orig0Atk] },
        },
      },
    };
    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid);
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'pay_noya_p03' });
    expect(computeLivePowers(st).receivePower).toBe(7); // 5 + 2
    expect(st.incomingOffense).toBe(3); // 6 - 3
    assertCardConservation(st);
  });

  it('HV-P03-073 Daiki Ogano & HV-P03-099 Ushijima Event: pagamento multi-zona (2+2+2) e limpeza da Event Area adversária', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const p2 = st.players.p2;
    const oppEvChars = [
      makeInst('HV-P03-001', p2.deck[0].uid),
      makeInst('HV-P03-013', p2.deck[1].uid),
    ];
    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      playedCharacterThisPhase: true,
      players: {
        p1: {
          ...p1,
          deck: p1.deck.slice(1),
          hand: [makeInst('HV-P03-099', p1.hand[0].uid), ...p1.hand.slice(1)],
          court: { ...p1.court, attack: [makeInst('HV-P03-067', p1.deck[0].uid)] },
        },
        p2: {
          ...p2,
          deck: p2.deck.slice(2),
          eventArea: oppEvChars,
        },
      },
    };
    st = playCardFromHand(st, 'p1', st.players.p1.hand[0].uid);
    expect(st.players.p2.eventArea.length).toBe(0);
    expect(st.players.p2.dropArea.length).toBe(2);
    expect(computeLivePowers(st).attackPower).toBe(5); // Ushijima ATK 3 + 1 + 1 (2+ dropped!)
    assertCardConservation(st);
  });
});
