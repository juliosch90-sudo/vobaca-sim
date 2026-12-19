import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import {
  DECK_SIZE,
  MAX_EVENTS_PER_DECK,
  validateDeck,
} from '../../shared/engine/deckValidator.js';
import {
  applyMulligan,
  createInitialGameState,
} from '../../shared/engine/rallyMachine.js';
import { assertCardConservation, loadTestCards } from './invariants.js';

describe('Fase 1.1 & 1.2 — Construção de Deck, Setup e Mulligan', () => {
  const { cardMap } = loadTestCards();

  it('valida todos os Starter Decks pré-montados (HV-D01, HV-D02, HV-D03)', () => {
    expect(PREBUILT_DECKS.length).toBeGreaterThanOrEqual(3);
    for (const deck of PREBUILT_DECKS) {
      const res = validateDeck(deck.entries, cardMap);
      expect(res.isValid, `${deck.name}: ${res.errors.join(', ')}`).toBe(true);
      expect(res.totalCards).toBe(DECK_SIZE);
      expect(res.eventCount).toBeLessThanOrEqual(MAX_EVENTS_PER_DECK);
    }
  });

  it('aceita exatamente 40 cartas, até 8 Eventos e cópias ilimitadas da mesma carta/nome', () => {
    const unlimitedDeck = [
      { cardId: 'HV-D01-001-EN', count: 32 }, // 32 Shoyo Hinata!
      { cardId: 'HV-D01-011-EN', count: 8 }, // 8 Events!
    ];
    const res = validateDeck(unlimitedDeck, cardMap);
    expect(res.isValid).toBe(true);
    expect(res.totalCards).toBe(40);
    expect(res.eventCount).toBe(8);
  });

  it('rejeita 39 cartas, 41 cartas, 9 Eventos e IDs inexistentes em cards.json', () => {
    expect(
      validateDeck([{ cardId: 'HV-D01-001-EN', count: 39 }], cardMap).isValid
    ).toBe(false);
    expect(
      validateDeck([{ cardId: 'HV-D01-001-EN', count: 41 }], cardMap).isValid
    ).toBe(false);
    expect(
      validateDeck(
        [
          { cardId: 'HV-D01-001-EN', count: 31 },
          { cardId: 'HV-D01-011-EN', count: 9 },
        ],
        cardMap
      ).isValid
    ).toBe(false);
    expect(
      validateDeck(
        [
          { cardId: 'HV-D01-001-EN', count: 39 },
          { cardId: 'HV-FAKE-999-EN', count: 1 },
        ],
        cardMap
      ).isValid
    ).toBe(false);
  });

  it.each([0, 3, 6])(
    'executa Setup + Mulligan de %i cartas uma única vez, coloca 2 Score Area e conserva 40 cartas',
    (mulliganCount) => {
      let state = createInitialGameState({
        mode: 'local-2p',
        p1Deck: PREBUILT_DECKS[0],
        p2Deck: PREBUILT_DECKS[1],
        cardMap,
        firstServer: 'p1',
      });

      expect(state.phase).toBe('MULLIGAN');
      expect(state.players.p1.hand.length).toBe(6);
      expect(state.players.p2.hand.length).toBe(6);
      expect(state.players.p1.scoreArea.length).toBe(0);
      assertCardConservation(state);

      // P1 mulligans `mulliganCount` cards
      const p1ToReturn = state.players.p1.hand
        .slice(0, mulliganCount)
        .map((c) => c.uid);
      state = applyMulligan(state, 'p1', p1ToReturn);
      expect(state.players.p1.hand.length).toBe(6);
      expect(state.players.p1.mulliganDone).toBe(true);
      assertCardConservation(state);

      // Trying to Mulligan P1 a second time must be a no-op!
      const snapshotHand = state.players.p1.hand.map((c) => c.uid);
      state = applyMulligan(state, 'p1', snapshotHand);
      expect(state.players.p1.hand.map((c) => c.uid)).toEqual(snapshotHand);

      // P2 mulligans 2 cards -> setup completes, 2 face-down Score cards placed, enters SERVE
      const p2ToReturn = state.players.p2.hand.slice(0, 2).map((c) => c.uid);
      state = applyMulligan(state, 'p2', p2ToReturn);
      expect(state.phase).toBe('SERVE');
      expect(state.activePlayer).toBe('p1');
      expect(state.players.p1.scoreArea.length).toBe(2);
      expect(state.players.p2.scoreArea.length).toBe(2);
      expect(state.players.p1.deck.length).toBe(32);
      expect(state.players.p2.deck.length).toBe(32);
      assertCardConservation(state);
    }
  );
});
