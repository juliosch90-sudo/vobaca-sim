import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import { executeBotStep } from '../../shared/engine/botAi.js';
import { resolvePendingPrompt } from '../../shared/engine/effectResolver.js';
import {
  applyMulligan,
  createInitialGameState,
} from '../../shared/engine/rallyMachine.js';
import type { Card } from '../../shared/types/card.js';
import type { DeckList, GameState } from '../../shared/types/game.js';
import { assertCardConservation, loadTestCards } from './invariants.js';

function buildRandomMixedDeck(
  allCards: Card[],
  seed: number
): DeckList {
  let s = (seed * 2654435761) >>> 0;
  const rand = (max: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % max;
  };
  const chars = allCards.filter((c) => c.cardType === 'Character');
  const events = allCards.filter((c) => c.cardType === 'Event');
  const eventTotal = rand(9); // 0..8 Events (official legal limit)
  const charTotal = 40 - eventTotal;
  const counts = new Map<string, number>();

  for (let i = 0; i < charTotal; i++) {
    const picked = chars[rand(chars.length)];
    counts.set(picked.id, (counts.get(picked.id) ?? 0) + 1);
  }
  for (let i = 0; i < eventTotal; i++) {
    const picked = events[rand(events.length)];
    counts.set(picked.id, (counts.get(picked.id) ?? 0) + 1);
  }

  return {
    id: `fuzz-mixed-${seed}`,
    name: `Mixed Fuzz #${seed}`,
    entries: Array.from(counts.entries()).map(([cardId, count]) => ({
      cardId,
      count,
    })),
  };
}

function stepBothBots(state: GameState): GameState {
  if (state.pendingPrompt !== null) {
    const p = state.pendingPrompt;
    if (p.type === 'CHOOSE_OPTION') {
      const opt = p.options.find((o) => !o.disabled) ?? p.options[0];
      return resolvePendingPrompt(state, {
        type: 'CHOOSE_OPTION',
        optionId: opt.id,
      });
    }
    return resolvePendingPrompt(state, {
      type: 'SELECT_CARDS',
      selectedUids: p.matchingUids.slice(0, p.maxPick),
    });
  }

  if (state.phase === 'MULLIGAN') {
    if (!state.players.p1.mulliganDone) {
      return applyMulligan(
        state,
        'p1',
        state.players.p1.hand.slice(0, 2).map((c) => c.uid)
      );
    }
    return executeBotStep(state);
  }

  if (state.activePlayer === 'p2') {
    return executeBotStep(state);
  }

  // Mirror p1 into p2 slot so executeBotStep plays both sides identically
  const mirrored: GameState = {
    ...state,
    activePlayer: 'p2',
    servingPlayer: state.servingPlayer === 'p1' ? 'p2' : 'p1',
    players: {
      p1: { ...state.players.p2, id: 'p1', isBot: false },
      p2: { ...state.players.p1, id: 'p2', isBot: true },
    },
    pendingDebuffs: {
      p1: state.pendingDebuffs.p2,
      p2: state.pendingDebuffs.p1,
    },
  };
  const nextMirrored = executeBotStep(mirrored);
  return {
    ...nextMirrored,
    activePlayer: nextMirrored.activePlayer === 'p2' ? 'p1' : 'p2',
    servingPlayer: nextMirrored.servingPlayer === 'p2' ? 'p1' : 'p2',
    winner: nextMirrored.winner
      ? nextMirrored.winner === 'p2'
        ? 'p1'
        : 'p2'
      : null,
    players: {
      p1: { ...nextMirrored.players.p2, id: 'p1', isBot: false },
      p2: { ...nextMirrored.players.p1, id: 'p2', isBot: true },
    },
    pendingDebuffs: {
      p1: nextMirrored.pendingDebuffs.p2,
      p2: nextMirrored.pendingDebuffs.p1,
    },
  };
}

describe('Fase 1.7 — Fuzz Test / Stress Test (350+ Partidas Completas Starter + Booster + Promo + Deck-Out)', () => {
  const { cards, cardMap } = loadTestCards();

  it('simula 200 partidas completas com todas as combinações de decks mantendo invariante de 40 cartas e zero loops infinitos', () => {
    const TOTAL_MATCHES = 200;
    const MAX_STEPS_PER_MATCH = 600;
    let totalStepsExecuted = 0;

    for (let match = 0; match < TOTAL_MATCHES; match++) {
      const p1Deck = PREBUILT_DECKS[match % PREBUILT_DECKS.length];
      const p2Deck = PREBUILT_DECKS[(match + 1 + Math.floor(match / 3)) % PREBUILT_DECKS.length];
      const firstServer = match % 2 === 0 ? 'p1' : 'p2';

      let state = createInitialGameState({
        mode: 'vs-bot',
        botDifficulty: match % 3 === 0 ? 'easy' : 'normal',
        p1Deck,
        p2Deck,
        cardMap,
        firstServer,
      });

      assertCardConservation(state);

      let steps = 0;
      while (state.phase !== 'GAME_OVER' && steps < MAX_STEPS_PER_MATCH) {
        steps++;
        totalStepsExecuted++;
        state = stepBothBots(state);
        assertCardConservation(state);
      }

      expect(
        state.phase,
        `Match #${match + 1} (${p1Deck.name} vs ${p2Deck.name}) exceeded ${MAX_STEPS_PER_MATCH} steps!`
      ).toBe('GAME_OVER');
      expect(state.winner).not.toBeNull();
      const winnerSets = state.players[state.winner!].setsWon;
      expect(winnerSets).toBe(3);
    }

    expect(totalStepsExecuted).toBeGreaterThan(2000);
  });

  it('nunca trava quando ambos os jogadores ficam com 0 cartas no baralho (FAQ Deck-Out sem reembaralhar)', () => {
    const MAX_STEPS = 700;
    for (let match = 0; match < 25; match++) {
      const p1Deck = PREBUILT_DECKS[match % PREBUILT_DECKS.length];
      const p2Deck = PREBUILT_DECKS[(match + 1) % PREBUILT_DECKS.length];
      let state = createInitialGameState({
        mode: 'vs-bot',
        botDifficulty: 'normal',
        p1Deck,
        p2Deck,
        cardMap,
        firstServer: match % 2 === 0 ? 'p1' : 'p2',
      });
      // Complete Mulligan so Score Area gets its 2 face-down cards, then empty both decks into Drop Area!
      state = stepBothBots(state);
      state = stepBothBots(state);
      state = {
        ...state,
        players: {
          p1: {
            ...state.players.p1,
            dropArea: [...state.players.p1.dropArea, ...state.players.p1.deck],
            deck: [],
          },
          p2: {
            ...state.players.p2,
            dropArea: [...state.players.p2.dropArea, ...state.players.p2.deck],
            deck: [],
          },
        },
      };
      assertCardConservation(state);

      let steps = 0;
      while (state.phase !== 'GAME_OVER' && steps < MAX_STEPS) {
        steps++;
        state = stepBothBots(state);
        assertCardConservation(state);
      }

      expect(state.phase).toBe('GAME_OVER');
      expect(state.winner).not.toBeNull();
    }
  });

  it('simula 300 partidas completas com decks aleatórios mistos de TODAS as coleções (EN + HV-D04 + HV-P03 + HV-P04 + HV-PR + HVBP/HVBP2)', () => {
    expect(cards.length).toBe(745);
    const setsPresent = new Set(cards.map((c) => c.set));
    for (const reqSet of ['HV-D01-EN', 'HV-D04', 'HV-P03', 'HV-P04', 'HV-PR', 'HVBP', 'HVBP2']) {
      expect(setsPresent.has(reqSet)).toBe(true);
    }

    const TOTAL_MIXED = 300;
    const MAX_STEPS = 700;

    for (let match = 0; match < TOTAL_MIXED; match++) {
      const p1Deck = buildRandomMixedDeck(cards, match * 2 + 11);
      const p2Deck = buildRandomMixedDeck(cards, match * 2 + 12);
      const firstServer = match % 2 === 0 ? 'p1' : 'p2';

      let state = createInitialGameState({
        mode: 'vs-bot',
        botDifficulty: match % 3 === 0 ? 'easy' : 'normal',
        p1Deck,
        p2Deck,
        cardMap,
        firstServer,
      });
      assertCardConservation(state);

      // Force short/empty deck on every 5th match to stress Deck-Out with Booster/Promo skills!
      if (match % 5 === 0) {
        state = stepBothBots(state);
        state = stepBothBots(state);
        const keep = match % 10 === 0 ? 0 : 2;
        state = {
          ...state,
          players: {
            p1: {
              ...state.players.p1,
              dropArea: [...state.players.p1.dropArea, ...state.players.p1.deck.slice(keep)],
              deck: state.players.p1.deck.slice(0, keep),
            },
            p2: {
              ...state.players.p2,
              dropArea: [...state.players.p2.dropArea, ...state.players.p2.deck.slice(keep)],
              deck: state.players.p2.deck.slice(0, keep),
            },
          },
        };
        assertCardConservation(state);
      }

      let steps = 0;
      while (state.phase !== 'GAME_OVER' && steps < MAX_STEPS) {
        steps++;
        state = stepBothBots(state);
        assertCardConservation(state);
      }

      expect(
        state.phase,
        `Mixed Match #${match + 1} exceeded ${MAX_STEPS} steps (phase=${state.phase}, prompt=${state.pendingPrompt?.type ?? 'none'})`
      ).toBe('GAME_OVER');
      expect(state.winner).not.toBeNull();
    }
  });
});
