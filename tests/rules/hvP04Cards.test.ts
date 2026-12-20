import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import { resolvePendingPrompt } from '../../shared/engine/effectResolver.js';
import {
  advancePhase,
  applyMulligan,
  computeLivePowers,
  createInitialGameState,
  getCardPlayability,
  playCardFromHand,
} from '../../shared/engine/rallyMachine.js';
import {
  isCardSkillManual,
  parseCardSkill,
} from '../../shared/engine/skillParser.js';
import type { CardInstance, GameState } from '../../shared/types/game.js';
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

describe('Lote 3 — HV-P04 (Talent and Sense — 148 entradas / 101 baseIds)', () => {
  it('confirma 100% das 148 entradas (78 skills únicas) de HV-P04 traduzidas e automatizadas (0 Skill Manual)', () => {
    const p04 = cards.filter((c) => c.set === 'HV-P04');
    expect(p04.length).toBe(148);
    expect(new Set(p04.map((c) => c.baseId)).size).toBe(101);

    for (const c of p04) {
      expect(c.language).toBe('jp');
      expect(c.translationSource).toBe('unofficial-en');
      expect(isCardSkillManual(c)).toBe(false);
      if (c.skillText.trim()) {
        const parsed = parseCardSkill(c);
        expect(parsed.hasUnmappedLogic).toBe(false);
      }
    }
  });

  it('HV-P04-054 [A-Pass (1)] carrega +1 SET da Recepção para o Levantador que entrar em seguida', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const yaku = makeInst('HV-P04-054', p1.hand[0].uid); // RCV 5, A-Pass(1) if opp offense <= 3
    const kai = makeInst('HV-P04-056', p1.hand[1].uid); // SET 1
    st = {
      ...st,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      incomingOffense: 3,
      incomingSource: 'SERVE',
      players: {
        ...st.players,
        p1: { ...p1, hand: [yaku, kai, ...p1.hand.slice(2)] },
      },
    };
    st = playCardFromHand(st, 'p1', yaku.uid);
    expect(st.modifiers.tossCharEnterBonus).toBe(1);
    st = advancePhase(st);
    expect(st.phase).toBe('TOSS');
    expect(st.modifiers.tossCharEnterBonus).toBe(1);
    st = playCardFromHand(st, 'p1', kai.uid);
    expect(computeLivePowers(st).tossPower).toBe(2); // 1 base + 1 A-Pass
    assertCardConservation(st);
  });

  it('HV-P04-011 Koshi Sugawara [Synchronized Attack <Karasuno> (3)] paga até 3 Guts distintos (≠ Sugawara) e dá +X ATK', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const suga = makeInst('HV-P04-011', p1.deck[0].uid);
    const g1 = makeInst('HV-P04-001', p1.deck[1].uid); // Hinata
    const g2 = makeInst('HV-P04-006', p1.deck[2].uid); // Tanaka
    const g3 = makeInst('HV-P04-011', p1.deck[3].uid); // Sugawara (excluded!)
    const g4 = makeInst('HV-P04-013', p1.deck[4].uid); // Asahi
    const atkChar = makeInst('HV-P04-006', p1.hand[0].uid); // Tanaka ATK 2 (non-Li Karasuno)

    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(5),
          hand: [atkChar, ...p1.hand.slice(1)],
          court: {
            ...p1.court,
            toss: [g1, g2, g3, g4, suga],
          },
        },
      },
    };
    st = playCardFromHand(st, 'p1', atkChar.uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'sync_atk_karasuno',
    });
    // Should pay 3 distinct non-Sugawara Karasuno Guts -> +3 ATK (base 2 + 3 = 5)
    expect(computeLivePowers(st).attackPower).toBe(5);
    expect(st.players.p1.dropArea.length).toBe(3);
    expect(
      st.players.p1.dropArea.some((c) => c.card.name === 'Koshi Sugawara')
    ).toBe(false);
    assertCardConservation(st);
  });

  it('HV-P04-046 Takeru Nakashima [Block Out (2)] força Lost imediato ao entrar Bloqueador com BLK original ≤ 2', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const p2 = st.players.p2;
    const nakashima = makeInst('HV-P04-046', p1.hand[0].uid);
    const g1 = makeInst('HV-P04-049', p1.deck[0].uid);
    const g2 = makeInst('HV-P04-050', p1.deck[1].uid);
    const g3 = makeInst('HV-P04-051', p1.deck[2].uid);
    const oppWeakBlk = makeInst('HV-P04-058', p2.hand[0].uid); // BLK 2 <= 2

    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      players: {
        p1: {
          ...p1,
          deck: p1.deck.slice(3),
          hand: [nakashima, ...p1.hand.slice(1)],
          court: { ...p1.court, attack: [g1, g2, g3, makeInst('HV-P04-049', p1.deck[3].uid)] },
        },
        p2: {
          ...p2,
          hand: [oppWeakBlk, ...p2.hand.slice(1)],
        },
      },
    };
    // Keep 40-card conservation by adjusting p1 deck slice
    st = {
      ...st,
      players: {
        ...st.players,
        p1: { ...st.players.p1, deck: p1.deck.slice(4) },
      },
    };
    st = playCardFromHand(st, 'p1', nakashima.uid);
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'pay3_nakashima',
    });
    expect(st.modifiers.opponentNextBlockOutMaxOrigBlock).toBe(2);
    st = advancePhase(st);
    expect(st.phase).toBe('DEFENSE_CHOICE');
    expect(st.pendingDebuffs.p2.blockOutMaxOrigBlock).toBe(2);

    // Move p2 into BLOCK and play BLK 2 -> immediate Lost (p1 wins set 1!)
    st = { ...st, phase: 'BLOCK', activePlayer: 'p2', incomingSource: 'ATTACK' };
    const setsBefore = st.players.p1.setsWon;
    st = playCardFromHand(st, 'p2', oppWeakBlk.uid);
    expect(st.players.p1.setsWon).toBe(setsBefore + 1);
    assertCardConservation(st);
  });

  it('HV-P04-039 Yuji Terushima (Mill 3 tiers: 2 Eventos = +4 ATK) e edge case Deck-Out com 0 cartas', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const terushima = makeInst('HV-P04-039', p1.hand[0].uid); // ATK 2
    const ev1 = makeInst('HV-P04-093', p1.deck[0].uid);
    const ev2 = makeInst('HV-P04-094', p1.deck[1].uid);
    const ch1 = makeInst('HV-P04-041', p1.deck[2].uid);

    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      players: {
        ...st.players,
        p1: {
          ...p1,
          hand: [terushima, ...p1.hand.slice(1)],
          deck: [ev1, ev2, ch1, ...p1.deck.slice(3)],
        },
      },
    };
    st = playCardFromHand(st, 'p1', terushima.uid);
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'mill3_terushima',
    });
    // 2 events -> +2 + +2 = +4 ATK => 2 + 4 = 6
    expect(computeLivePowers(st).attackPower).toBe(6);
    assertCardConservation(st);

    // Edge case: Deck-Out (0 cards in deck) -> no crash, +0 ATK
    let stEmpty = setupMatch();
    const p1e = stEmpty.players.p1;
    const teru2 = makeInst('HV-P04-039', p1e.hand[0].uid);
    stEmpty = {
      ...stEmpty,
      phase: 'ATTACK',
      activePlayer: 'p1',
      players: {
        ...stEmpty.players,
        p1: {
          ...p1e,
          hand: [teru2, ...p1e.hand.slice(1)],
          dropArea: [...p1e.dropArea, ...p1e.deck],
          deck: [],
        },
      },
    };
    stEmpty = playCardFromHand(stEmpty, 'p1', teru2.uid);
    stEmpty = resolvePendingPrompt(stEmpty, {
      type: 'CHOOSE_OPTION',
      optionId: 'mill3_terushima',
    });
    expect(computeLivePowers(stEmpty).attackPower).toBe(2);
    assertCardConservation(stEmpty);
  });

  it('HV-P04-093 Hana Misaki recicla Eventos + Descarte Johzenji ao baralho e conserva todas as 40 cartas', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const hana = makeInst('HV-P04-093', p1.hand[0].uid);
    const johCourt = makeInst('HV-P04-039', p1.deck[0].uid);
    const johDrop1 = makeInst('HV-P04-041', p1.deck[1].uid);
    const johDrop2 = makeInst('HV-P04-043', p1.deck[2].uid);
    st = {
      ...st,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(3),
          hand: [hana, ...p1.hand.slice(1)],
          dropArea: [johDrop1, johDrop2],
          court: { ...p1.court, receive: [johCourt] },
        },
      },
    };
    const deckBefore = st.players.p1.deck.length;
    st = playCardFromHand(st, 'p1', hana.uid);
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'recycle_johzenji',
    });
    // Drew 1, then recycled hana (Event Area) + 2 Johzenji Drop cards -> deck = deckBefore - 1 + 3
    expect(st.players.p1.dropArea.length).toBe(0);
    expect(st.players.p1.eventArea.length).toBe(0);
    expect(st.players.p1.deck.length).toBe(deckBefore + 2);
    assertCardConservation(st);
  });

  it('HV-P04-063 Kotaro Bokuto (+7 ATK se 3 Fukurodani distintos ≠ Bokuto) e HV-P04-083 Two-Setter (Kageyama→Sugawara SET 3)', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const bokuto = makeInst('HV-P04-063', p1.hand[0].uid); // ATK 0
    const f1 = makeInst('HV-P04-064', p1.deck[0].uid); // Konoha
    const f2 = makeInst('HV-P04-065', p1.deck[1].uid); // Sarukui
    const f3 = makeInst('HV-P04-066', p1.deck[2].uid); // Komi
    const topPrev = makeInst('HV-P04-067', p1.deck[3].uid); // Washio
    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(4),
          hand: [bokuto, ...p1.hand.slice(1)],
          court: { ...p1.court, attack: [f1, f2, f3, topPrev] },
        },
      },
    };
    st = playCardFromHand(st, 'p1', bokuto.uid);
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'pay3_bokuto7',
    });
    expect(computeLivePowers(st).attackPower).toBe(7);
    assertCardConservation(st);

    // HV-P04-083 Two-Setter
    let st2 = setupMatch();
    const p1b = st2.players.p1;
    const twoSetter = makeInst('HV-P04-083', p1b.hand[0].uid);
    const sugaHand = makeInst('HV-P04-011', p1b.hand[1].uid);
    const kageToss = makeInst('HV-P04-002', p1b.deck[0].uid);
    st2 = {
      ...st2,
      phase: 'TOSS',
      activePlayer: 'p1',
      playedCharacterThisPhase: true,
      volley: { ...st2.volley, tossCharacterName: 'Tobio Kageyama' },
      players: {
        ...st2.players,
        p1: {
          ...p1b,
          deck: p1b.deck.slice(1),
          hand: [twoSetter, sugaHand, ...p1b.hand.slice(2)],
          court: { ...p1b.court, toss: [kageToss] },
        },
      },
    };
    st2 = playCardFromHand(st2, 'p1', twoSetter.uid);
    expect(st2.players.p1.court.toss[0].card.name).toBe('Koshi Sugawara');
    expect(
      st2.players.p1.hand.some((c) => c.card.name === 'Tobio Kageyama')
    ).toBe(true);
    expect(computeLivePowers(st2).tossPower).toBe(3);
    assertCardConservation(st2);
  });

  it('HV-P04-058 Kaname Moniwa entra Sasaya + Kamasaki (HV-P04-057) do Descarte como Side Blockers e encadeia Stuffed(8)', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const moniwa = makeInst('HV-P04-058', p1.hand[0].uid);
    const dtHand1 = makeInst('HV-P04-057', p1.hand[1].uid);
    const dtHand2 = makeInst('HV-P04-058', p1.hand[2].uid);
    const sasayaDrop = makeInst('HV-P04-059', p1.deck[0].uid);
    const kamasakiDrop = makeInst('HV-P04-057', p1.deck[1].uid);
    const dtG1 = makeInst('HV-P04-059', p1.deck[2].uid);
    const dtG2 = makeInst('HV-P04-058', p1.deck[3].uid);
    const dtG3 = makeInst('HV-P04-059', p1.deck[4].uid);

    st = {
      ...st,
      phase: 'BLOCK',
      activePlayer: 'p1',
      incomingOffense: 5,
      incomingSource: 'ATTACK',
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(5),
          hand: [moniwa, dtHand1, dtHand2, ...p1.hand.slice(3)],
          dropArea: [sasayaDrop, kamasakiDrop],
          court: { ...p1.court, block: [[dtG1, dtG2, dtG3], [], []] },
        },
      },
    };
    st = playCardFromHand(st, 'p1', moniwa.uid);
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'drop2_moniwa',
    });
    expect(st.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
    st = resolvePendingPrompt(st, {
      type: 'SELECT_CARDS',
      selectedUids: [dtHand1.uid, dtHand2.uid],
    });
    // Both Sasaya and Kamasaki entered as Side Blockers, and Kamasaki triggered its [On Enter][Block Area] prompt!
    expect(st.volley.activeBlockSlots).toEqual([0, 1, 2]);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'pay3_kamasaki',
    });
    expect(st.modifiers.stuffedOverride).toBe(8);
    assertCardConservation(st);
  });

  it('HV-P04-078 Makoto Shimada (≥4 Eventos Neighborhood) bloqueia Recebedor com RCV original ≥ 4 no próximo turno', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const p2 = st.players.p2;
    const shimada = makeInst('HV-P04-078', p1.hand[0].uid);
    const evs = [0, 1, 2, 3].map((i) => makeInst('HV-P04-101', p1.deck[i].uid));
    const oppRcv5 = makeInst('HV-P04-054', p2.hand[0].uid); // orig RCV 5 -> blocked!
    const oppRcv3 = makeInst('HV-P04-046', p2.hand[1].uid); // orig RCV 3 -> allowed!

    st = {
      ...st,
      phase: 'SERVE',
      activePlayer: 'p1',
      players: {
        p1: {
          ...p1,
          deck: p1.deck.slice(4),
          hand: [shimada, ...p1.hand.slice(1)],
          eventArea: evs,
        },
        p2: {
          ...p2,
          hand: [oppRcv5, oppRcv3, ...p2.hand.slice(2)],
        },
      },
    };
    st = playCardFromHand(st, 'p1', shimada.uid);
    expect(st.modifiers.opponentNextMaxOrigReceiveAllowed).toBe(3);
    st = advancePhase(st);
    expect(st.phase).toBe('RECEIVE');
    expect(st.activePlayer).toBe('p2');
    expect(getCardPlayability(st, 'p2', oppRcv5).playable).toBe(false);
    expect(getCardPlayability(st, 'p2', oppRcv3).playable).toBe(true);
    assertCardConservation(st);
  });
});
