import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import { validateDeck } from '../../shared/engine/deckValidator.js';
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

describe('Lote 4 — HV-PR (JP Promos) & HVBP / HVBP2 (Donpisha Decks)', () => {
  it('confirma 100% das 91 entradas (64 HV-PR + 14 HVBP + 13 HVBP2) traduzidas, aliases configurados e 0 Skill Manual', () => {
    const prJp = cards.filter((c) => c.set === 'HV-PR');
    const hvbp = cards.filter((c) => c.set === 'HVBP');
    const hvbp2 = cards.filter((c) => c.set === 'HVBP2');

    expect(prJp.length).toBe(64);
    expect(hvbp.length).toBe(14);
    expect(hvbp2.length).toBe(13);
    expect(cards.length).toBe(745);

    for (const c of [...prJp, ...hvbp, ...hvbp2]) {
      expect(c.language).toBe('jp');
      expect(c.translationSource).toBe('unofficial-en');
      expect(isCardSkillManual(c)).toBe(false);
      if (c.skillText.trim()) {
        expect(parseCardSkill(c).hasUnmappedLogic).toBe(false);
      }
    }

    // Reprints reuse handlers via aliasOf
    expect(cardMap.get('HVBP-001')?.aliasOf).toBe('HV-PR-003-EN');
    expect(cardMap.get('HVBP2-001')?.aliasOf).toBe('HV-PR-003-EN');
    expect(cardMap.get('HVBP2-008')?.aliasOf).toBe('HVBP-009');
    expect(cardMap.get('HVBP2-012')?.aliasOf).toBe('HVBP-013');
    expect(cardMap.get('HVBP2-013')?.aliasOf).toBe('HVBP-014');
    expect(cardMap.get('HV-PR-102')?.aliasOf).toBe('HV-PR-012-EN');
    expect(cardMap.get('HV-PR-106')?.aliasOf).toBe('HV-PR-003-EN');
    expect(cardMap.get('HV-PR-101')?.cardType).toBe('Event');
  });

  it('HV-PR-057 Dual-Name (Smooth Landing Squad) abre escolha Shoyo Hinata / Yu Nishinoya e aplica aliasName', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const dual = makeInst('HV-PR-057', p1.hand[0].uid);
    st = {
      ...st,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      incomingOffense: 3,
      incomingSource: 'SERVE',
      players: {
        ...st.players,
        p1: { ...p1, hand: [dual, ...p1.hand.slice(1)] },
      },
    };
    st = playCardFromHand(st, 'p1', dual.uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'alias_2' });
    expect(st.players.p1.court.receive[0].aliasName).toBe('Yu Nishinoya');
    expect(st.volley.receiveCharacterName).toBe('Yu Nishinoya');
    assertCardConservation(st);
  });

  it('HV-PR-001 Shoyo Hinata (Asas São Paulo) ganha +1 Parâmetro sobre Hinata e não dispara sobre outro personagem', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const hinataBase = makeInst('HV-P04-001', p1.deck[0].uid);
    const hinataBrazil = makeInst('HV-PR-001', p1.hand[0].uid); // SRV 3
    st = {
      ...st,
      phase: 'SERVE',
      activePlayer: 'p1',
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(1),
          hand: [hinataBrazil, ...p1.hand.slice(1)],
          court: { ...p1.court, serve: [hinataBase] },
        },
      },
    };
    st = playCardFromHand(st, 'p1', hinataBrazil.uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'p_srv_1' });
    expect(computeLivePowers(st).servePower).toBe(4);
    assertCardConservation(st);

    // Edge case: entered on empty Serve Area -> does NOT fire
    let st2 = setupMatch();
    const p1b = st2.players.p1;
    const hb2 = makeInst('HV-PR-001', p1b.hand[0].uid);
    st2 = {
      ...st2,
      phase: 'SERVE',
      activePlayer: 'p1',
      players: {
        ...st2.players,
        p1: { ...p1b, hand: [hb2, ...p1b.hand.slice(1)] },
      },
    };
    st2 = playCardFromHand(st2, 'p1', hb2.uid);
    expect(st2.pendingPrompt).toBeNull();
    expect(computeLivePowers(st2).servePower).toBe(3);
    assertCardConservation(st2);
  });

  it('HV-PR-082 Taketora Yamamoto [Attack Phase][Hand] faz [Back Attack (5)] e HV-PR-084 dá +2 ATK', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const yamamotoHand = makeInst('HV-PR-082', p1.hand[0].uid);
    const evYamamoto = makeInst('HV-PR-084', p1.hand[1].uid);
    const nekomaAtk3 = makeInst('HV-D02-004-EN', p1.deck[0].uid); // Lev Haiba Nekoma ATK 3
    const g1 = makeInst('HV-D02-001-EN', p1.deck[1].uid);
    const g2 = makeInst('HV-D02-002-EN', p1.deck[2].uid);
    const g3 = makeInst('HV-D02-003-EN', p1.deck[3].uid);

    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      playedCharacterThisPhase: true,
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(4),
          hand: [yamamotoHand, evYamamoto, ...p1.hand.slice(2)],
          court: { ...p1.court, attack: [g1, g2, g3, nekomaAtk3] },
        },
      },
    };

    st = playCardFromHand(st, 'p1', yamamotoHand.uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'back_attack_hand',
    });
    expect(st.players.p1.court.attack[st.players.p1.court.attack.length - 1].card.name).toBe(
      'Taketora Yamamoto'
    );
    expect(st.modifiers.attackEnteredBySkill).toBe(true);
    expect(computeLivePowers(st).attackPower).toBe(5);

    // Play HV-PR-084 -> draw 1 + +1 ATK + +1 ATK (because entered by skill!)
    st = playCardFromHand(st, 'p1', evYamamoto.uid);
    expect(st.modifiers.attackBuff).toBe(2);
    assertCardConservation(st);
  });

  it('HV-PR-081 Kiyoomi Sakusa (2 Eventos Youth → Block Out 2) e HV-PR-085 Happy 1st Anniversary (9 Guts → Compra 3 / Deck-Out safe)', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const sakusa = makeInst('HV-PR-081', p1.hand[0].uid);
    const yEv1 = makeInst('HV-P03-084', p1.deck[0].uid);
    const yEv2 = makeInst('HV-P03-085', p1.deck[1].uid);

    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(2),
          hand: [sakusa, ...p1.hand.slice(1)],
          eventArea: [yEv1, yEv2],
        },
      },
    };
    st = playCardFromHand(st, 'p1', sakusa.uid);
    st = resolvePendingPrompt(st, {
      type: 'CHOOSE_OPTION',
      optionId: 'drop2_sakusa_pr',
    });
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'p_atk_2' });
    expect(st.modifiers.attackBuff).toBe(3); // +2 param + +1 ATK
    expect(st.modifiers.opponentNextBlockOutMaxOrigBlock).toBe(2);
    assertCardConservation(st);

    // HV-PR-085 with 9 court Guts and only 1 card left in deck -> draws 1 safely!
    let st2 = setupMatch();
    const p1b = st2.players.p1;
    const anniv = makeInst('HV-PR-085', p1b.hand[0].uid);
    const guts9 = p1b.deck.slice(0, 10); // 9 guts + 1 top
    const restToDrop = p1b.deck.slice(11); // leave exactly 1 card in deck!
    st2 = {
      ...st2,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      players: {
        ...st2.players,
        p1: {
          ...p1b,
          hand: [anniv, ...p1b.hand.slice(1)],
          deck: p1b.deck.slice(10, 11),
          dropArea: restToDrop,
          court: { ...p1b.court, receive: guts9 },
        },
      },
    };
    const handBefore = st2.players.p1.hand.length;
    st2 = playCardFromHand(st2, 'p1', anniv.uid);
    st2 = resolvePendingPrompt(st2, {
      type: 'CHOOSE_OPTION',
      optionId: 'pay9_anniv',
    });
    expect(st2.players.p1.deck.length).toBe(0);
    expect(st2.players.p1.hand.length).toBe(handBefore); // -1 event played + 1 drawn from 1-card deck
    assertCardConservation(st2);
  });

  it('HVBP / HVBP2: aliasOf reutiliza handler EN (HVBP2-001) e Donpisha Events (HVBP2-012 / HVBP2-013)', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const hvbp2Ev = makeInst('HVBP2-013', p1.hand[0].uid); // +1 RCV, if hand <= 3 draw 1
    // Put hand at 4 cards so after playing hvbp2Ev hand is 3 (<=3 -> draws 1!)
    const extraToDrop = p1.hand.slice(4);
    st = {
      ...st,
      phase: 'RECEIVE',
      activePlayer: 'p1',
      players: {
        ...st.players,
        p1: {
          ...p1,
          hand: [hvbp2Ev, ...p1.hand.slice(1, 4)],
          dropArea: [...p1.dropArea, ...extraToDrop],
        },
      },
    };
    st = playCardFromHand(st, 'p1', hvbp2Ev.uid);
    expect(st.modifiers.receiveBuff).toBe(1);
    expect(st.players.p1.hand.length).toBe(4); // 4 - 1 + 1 drawn
    assertCardConservation(st);

    // HVBP2-012 -> aliasOf HVBP-013 (Kageyama + Hinata -> max 2 blockers)
    let st2 = setupMatch();
    const p1b = st2.players.p1;
    const spotOn = makeInst('HVBP2-012', p1b.hand[0].uid);
    const kage = makeInst('HV-D01-002-EN', p1b.deck[0].uid);
    const hina = makeInst('HV-D01-001-EN', p1b.deck[1].uid);
    st2 = {
      ...st2,
      phase: 'ATTACK',
      activePlayer: 'p1',
      players: {
        ...st2.players,
        p1: {
          ...p1b,
          deck: p1b.deck.slice(2),
          hand: [spotOn, ...p1b.hand.slice(1)],
          court: { ...p1b.court, toss: [kage], attack: [hina] },
        },
      },
    };
    st2 = playCardFromHand(st2, 'p1', spotOn.uid);
    expect(st2.modifiers.attackBuff).toBe(1);
    expect(st2.modifiers.opponentNextMaxBlockers).toBe(2);
    assertCardConservation(st2);
  });

  it('HV-PR-097 (P & PR Tobio Kageyama): descarta 1 Karasuno + 2 Guts → +2 SET + até 1 FOUR SET da Event Area (positivo, sem FOUR SET, negativo)', () => {
    // 1) Positive with FOUR SET in Event Area (using PR variant!)
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const kagePr = makeInst('HV-PR-097-PR', p1.hand[0].uid);
      const karHand = makeInst('HV-D01-001-EN', p1.hand[1].uid);
      const g1 = makeInst('HV-D01-003-EN', p1.deck[0].uid);
      const g2 = makeInst('HV-D01-004-EN', p1.deck[1].uid);
      const fourSet = makeInst('HV-P01-078-EN', p1.deck[2].uid);
      st = {
        ...st,
        phase: 'TOSS',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(3),
            hand: [kagePr, karHand, ...p1.hand.slice(2)],
            eventArea: [fourSet],
            court: { ...p1.court, toss: [g1, g2] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', kagePr.uid);
      expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'pay_pr097_kageyama' });
      expect(st.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
      st = resolvePendingPrompt(st, { type: 'SELECT_CARDS', selectedUids: [karHand.uid] });
      expect(st.pendingPrompt?.type).toBe('SELECT_FROM_EVENT_AREA');
      st = resolvePendingPrompt(st, { type: 'SELECT_CARDS', selectedUids: [fourSet.uid] });
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.tossBuff).toBe(2);
      expect(st.players.p1.hand.some((c) => c.uid === fourSet.uid)).toBe(true);
      assertCardConservation(st);
    }

    // 2) Positive WITHOUT FOUR SET in Event Area -> +2 SET still applies, no empty prompt hang!
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const kageP = makeInst('HV-PR-097', p1.hand[0].uid);
      const karHand = makeInst('HV-D01-001-EN', p1.hand[1].uid);
      const g1 = makeInst('HV-D01-003-EN', p1.deck[0].uid);
      const g2 = makeInst('HV-D01-004-EN', p1.deck[1].uid);
      st = {
        ...st,
        phase: 'TOSS',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(2),
            hand: [kageP, karHand, ...p1.hand.slice(2)],
            eventArea: [],
            court: { ...p1.court, toss: [g1, g2] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', kageP.uid);
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'pay_pr097_kageyama' });
      st = resolvePendingPrompt(st, { type: 'SELECT_CARDS', selectedUids: [karHand.uid] });
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.tossBuff).toBe(2);
      assertCardConservation(st);
    }

    // 3) Negative: < 2 Guts -> skipped cleanly with clear log!
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const kageP = makeInst('HV-PR-097', p1.hand[0].uid);
      const karHand = makeInst('HV-D01-001-EN', p1.hand[1].uid);
      st = {
        ...st,
        phase: 'TOSS',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        logs: [],
        players: {
          ...st.players,
          p1: {
            ...p1,
            hand: [kageP, karHand, ...p1.hand.slice(2)],
            court: { ...p1.court, toss: [] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', kageP.uid);
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.tossBuff).toBe(0);
      expect(
        st.logs.some((l) => l.message.includes('custo obrigatório indisponível'))
      ).toBe(true);
      assertCardConservation(st);
    }
  });

  it('HV-PR-098 (Kei Tsukishima Reativo): dispara quando Tsutomu Goshiki entra no Ataque (+2 ATK + Topo 3 Evento Pseudo-Youth, seguro com deck=0 e negativo)', () => {
    // 1) Positive reactive trigger + Top 3 Pseudo-Youth Event search
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const tsuki = makeInst('HV-PR-098', p1.deck[0].uid);
      const g1 = makeInst('HV-P03-077', p1.deck[1].uid);
      const g2 = makeInst('HV-P03-077', p1.deck[2].uid);
      const pyEv = makeInst('HV-P03-081', p1.deck[3].uid);
      const nonPy1 = makeInst('HV-D01-001-EN', p1.deck[4].uid);
      const nonPy2 = makeInst('HV-D01-002-EN', p1.deck[5].uid);
      const goshiki = makeInst('HV-PR-099', p1.hand[0].uid);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: [pyEv, nonPy1, nonPy2, ...p1.deck.slice(6)],
            hand: [goshiki, ...p1.hand.slice(1)],
            court: { ...p1.court, toss: [g1, g2, tsuki], attack: [] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', goshiki.uid);
      expect(st.pendingPrompt?.sourceCard.cardNo).toBe('HV-PR-098');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_pr098_tsukishima' });
      expect(st.pendingPrompt?.type).toBe('SEARCH_TOP_DECK');
      st = resolvePendingPrompt(st, { type: 'SELECT_CARDS', selectedUids: [pyEv.uid] });
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.attackBuff).toBe(2);
      expect(st.players.p1.hand.some((c) => c.uid === pyEv.uid)).toBe(true);
      assertCardConservation(st);
    }

    // 2) Deck-Out safety (deck.length === 0): +2 ATK still applies, no crash!
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const tsuki = makeInst('HV-PR-098', p1.deck[0].uid);
      const g1 = makeInst('HV-P03-077', p1.deck[1].uid);
      const g2 = makeInst('HV-P03-077', p1.deck[2].uid);
      const goshiki = makeInst('HV-PR-099', p1.hand[0].uid);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: [],
            dropArea: [...p1.dropArea, ...p1.deck.slice(3)],
            hand: [goshiki, ...p1.hand.slice(1)],
            court: { ...p1.court, toss: [g1, g2, tsuki], attack: [] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', goshiki.uid);
      expect(st.pendingPrompt?.sourceCard.cardNo).toBe('HV-PR-098');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_pr098_tsukishima' });
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.attackBuff).toBe(2);
      expect(st.players.p1.deck.length).toBe(0);
      assertCardConservation(st);
    }

    // 3) Negative: non-Goshiki enters Attack -> HV-PR-098 MUST NOT trigger!
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const tsuki = makeInst('HV-PR-098', p1.deck[0].uid);
      const g1 = makeInst('HV-P03-077', p1.deck[1].uid);
      const g2 = makeInst('HV-P03-077', p1.deck[2].uid);
      const hinata = makeInst('HV-D01-001-EN', p1.hand[0].uid);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(3),
            hand: [hinata, ...p1.hand.slice(1)],
            court: { ...p1.court, toss: [g1, g2, tsuki], attack: [] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', hinata.uid);
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.attackBuff).toBe(0);
    }
  });

  it('HV-PR-099 (Tsutomu Goshiki): All Pseudo-Youth + 2 Guts → +1 ATK + floor(EventArea/3) + offenseProtected; bloqueado se houver não-Pseudo-Youth', () => {
    // 1) Positive: all Pseudo-Youth + 6 cards in Event Area -> +1 + 2 = +3 ATK + opponentNextOffenseProtected
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const goshiki = makeInst('HV-PR-099', p1.hand[0].uid);
      const g1 = makeInst('HV-P03-077', p1.deck[0].uid);
      const g2 = makeInst('HV-P03-077', p1.deck[1].uid);
      const pySet = makeInst('HV-PR-098', p1.deck[2].uid);
      const ev6 = p1.deck.slice(3, 9);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(9),
            hand: [goshiki, ...p1.hand.slice(1)],
            eventArea: ev6,
            court: { ...p1.court, toss: [pySet], attack: [g1, g2] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', goshiki.uid);
      expect(st.pendingPrompt?.sourceCard.cardNo).toBe('HV-PR-099');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'pay_pr099_goshiki' });
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.attackBuff).toBe(3);
      expect(st.modifiers.opponentNextOffenseProtected).toBe(true);
      const afterAdv = advancePhase(st);
      expect(afterAdv.pendingDebuffs.p2.offenseProtected).toBe(true);
      assertCardConservation(afterAdv);
    }

    // 2) Negative: non-Pseudo-Youth character in Receive -> does NOT prompt or pay Guts!
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const goshiki = makeInst('HV-PR-099', p1.hand[0].uid);
      const g1 = makeInst('HV-P03-077', p1.deck[0].uid);
      const g2 = makeInst('HV-P03-077', p1.deck[1].uid);
      const nonPy = makeInst('HV-D02-001-EN', p1.deck[2].uid);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(3),
            hand: [goshiki, ...p1.hand.slice(1)],
            court: { ...p1.court, receive: [nonPy], attack: [g1, g2] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', goshiki.uid);
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.attackBuff).toBe(0);
      expect(st.players.p1.court.attack.length).toBe(3);
      assertCardConservation(st);
    }
  });

  it('HV-PR-100 (Takeru Nakashima): descarta 1 Wakutani Minami → escolhe parâmetro +3; negativo sem Wakutani na mão', () => {
    const wakuCard = cards.find((c) => (c.school ?? '').includes('Wakutani Minami') && c.id !== 'HV-PR-100')!;
    expect(wakuCard).toBeDefined();

    // 1) Positive
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const naka = makeInst('HV-PR-100', p1.hand[0].uid);
      const wakuHand: CardInstance = { uid: p1.hand[1].uid, card: wakuCard };
      st = {
        ...st,
        phase: 'RECEIVE',
        activePlayer: 'p1',
        incomingOffense: 4,
        incomingSource: 'SERVE',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: { ...p1, hand: [naka, wakuHand, ...p1.hand.slice(2)] },
        },
      };
      st = playCardFromHand(st, 'p1', naka.uid);
      expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'pay_pr100_nakashima' });
      expect(st.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
      st = resolvePendingPrompt(st, { type: 'SELECT_CARDS', selectedUids: [wakuHand.uid] });
      expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'p_rcv_3' });
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.receiveBuff).toBe(3);
      assertCardConservation(st);
    }

    // 2) Negative: no Wakutani Minami card in hand -> clear log, no hang
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const naka = makeInst('HV-PR-100', p1.hand[0].uid);
      const kar = makeInst('HV-D01-001-EN', p1.hand[1].uid);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        logs: [],
        players: {
          ...st.players,
          p1: { ...p1, hand: [naka, kar] },
        },
      };
      st = playCardFromHand(st, 'p1', naka.uid);
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.attackBuff).toBe(0);
      expect(
        st.logs.some((l) => l.message.includes('Wakutani Minami'))
      ).toBe(true);
    }
  });

  it('HV-PR-101 (Event override): conta no limite de 8 Eventos, timing [Attack], compra 1 (seguro com deck=0), +1 ATK Goshiki e recupera Ball Boy se ≥8 Event Area', () => {
    const val9 = validateDeck(
      [
        { cardId: 'HV-PR-101', count: 9 },
        { cardId: 'HV-D01-001-EN', count: 31 },
      ],
      cardMap
    );
    expect(val9.isValid).toBe(false);
    expect(val9.eventCount).toBe(9);

    {
      const st = setupMatch();
      const ev101 = makeInst('HV-PR-101', st.players.p1.hand[0].uid);
      expect(getCardPlayability({ ...st, phase: 'RECEIVE', activePlayer: 'p1' }, 'p1', ev101).playable).toBe(false);
      expect(getCardPlayability({ ...st, phase: 'ATTACK', activePlayer: 'p1' }, 'p1', ev101).playable).toBe(true);
    }

    // Positive with deck=0 + Tsutomu Goshiki + 7 existing Event Area cards (8 on play) + Ball Boy
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const ev101 = makeInst('HV-PR-101', p1.hand[0].uid);
      const goshiki = makeInst('HV-PR-099', p1.deck[0].uid);
      const ballBoy = makeInst('HV-P04-072', p1.deck[1].uid);
      const otherEvs = p1.deck.slice(2, 8);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: true,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: [],
            dropArea: [...p1.dropArea, ...p1.deck.slice(8)],
            hand: [ev101, ...p1.hand.slice(1)],
            eventArea: [ballBoy, ...otherEvs],
            court: { ...p1.court, attack: [goshiki] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', ev101.uid);
      expect(st.modifiers.attackBuff).toBe(1);
      expect(st.pendingPrompt?.type).toBe('SELECT_FROM_EVENT_AREA');
      st = resolvePendingPrompt(st, { type: 'SELECT_CARDS', selectedUids: [ballBoy.uid] });
      expect(st.pendingPrompt).toBeNull();
      expect(st.players.p1.hand.some((c) => c.uid === ballBoy.uid)).toBe(true);
      assertCardConservation(st);
    }

    // Negative: only 6 existing cards in Event Area (7 after play < 8) -> NO Ball Boy prompt
    {
      let st = setupMatch();
      const p1 = st.players.p1;
      const ev101 = makeInst('HV-PR-101', p1.hand[0].uid);
      const goshiki = makeInst('HV-PR-099', p1.deck[0].uid);
      const ballBoy = makeInst('HV-P04-072', p1.deck[1].uid);
      const otherEvs = p1.deck.slice(2, 7);
      const handBefore = p1.hand.length;
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: true,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(7),
            hand: [ev101, ...p1.hand.slice(1)],
            eventArea: [ballBoy, ...otherEvs],
            court: { ...p1.court, attack: [goshiki] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', ev101.uid);
      expect(st.pendingPrompt).toBeNull();
      expect(st.modifiers.attackBuff).toBe(1);
      expect(st.players.p1.hand.length).toBe(handBefore);
      assertCardConservation(st);
    }
  });

  it('HV-PR-106 (Shoyo Hinata aliasOf HV-PR-003-EN): reutiliza handler de descarte 1 → +2 ATK', () => {
    let st = setupMatch();
    const p1 = st.players.p1;
    const h106 = makeInst('HV-PR-106', p1.hand[0].uid);
    const discardCard = p1.hand[1];
    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      playedCharacterThisPhase: false,
      players: {
        ...st.players,
        p1: { ...p1, hand: [h106, ...p1.hand.slice(1)] },
      },
    };
    st = playCardFromHand(st, 'p1', h106.uid);
    expect(st.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    const opt = st.pendingPrompt!.type === 'CHOOSE_OPTION'
      ? st.pendingPrompt!.options.find((o) => o.id !== 'skip')!
      : null;
    st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: opt!.id });
    if (st.pendingPrompt?.type === 'SELECT_FROM_HAND') {
      st = resolvePendingPrompt(st, { type: 'SELECT_CARDS', selectedUids: [discardCard.uid] });
    }
    expect(st.pendingPrompt).toBeNull();
    expect(st.modifiers.attackBuff).toBe(2);
    assertCardConservation(st);
  });
});
