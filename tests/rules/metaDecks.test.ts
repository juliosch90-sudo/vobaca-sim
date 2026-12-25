import { describe, expect, it } from 'vitest';
import { loadServerCardDatabase } from '../../server/cardLoader.js';
import { classifyDeckType } from '../../server/roomManager.js';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import { executeBotStep } from '../../shared/engine/botAi.js';
import { validateDeck } from '../../shared/engine/deckValidator.js';
import { resolvePendingPrompt } from '../../shared/engine/effectResolver.js';
import { createInitialGameState } from '../../shared/engine/rallyMachine.js';
import { isCardSkillManual } from '../../shared/engine/skillParser.js';
import type { DeckList, GameState, PlayerId } from '../../shared/types/game.js';
import { assertCardConservation } from './invariants.js';

const { cardMap } = loadServerCardDatabase();

const META_IDS = [
  'META-NEKOMA',
  'META-SEIJOH',
  'META-KARASUNO',
  'META-YOUTH',
  'META-FUKURODANI',
] as const;

/**
 * Runs a full Bot vs Bot match using executeBotStep for both sides by swapping
 * perspective or delegating p1/p2 cleanly (since executeBotStep acts on 'p2').
 */
function swapSides(state: GameState): GameState {
  const flipPid = (p: PlayerId): PlayerId => (p === 'p1' ? 'p2' : 'p1');
  const flipPendingPrompt = state.pendingPrompt
    ? { ...state.pendingPrompt, playerId: flipPid(state.pendingPrompt.playerId) }
    : null;
  const flipQueue = state.actionQueue.map((item) => ({
    ...item,
    playerId: flipPid(item.playerId),
  }));
  return {
    ...state,
    activePlayer: flipPid(state.activePlayer),
    servingPlayer: flipPid(state.servingPlayer),
    winner: state.winner ? flipPid(state.winner) : null,
    pendingPrompt: flipPendingPrompt,
    actionQueue: flipQueue,
    pendingDebuffs: {
      p1: state.pendingDebuffs.p2,
      p2: state.pendingDebuffs.p1,
    },
    players: {
      p1: { ...state.players.p2, id: 'p1', isBot: true },
      p2: { ...state.players.p1, id: 'p2', isBot: true },
    },
  };
}

function autoResolvePromptForBot(state: GameState): GameState {
  const pr = state.pendingPrompt;
  if (!pr) return state;
  if (pr.type === 'CHOOSE_OPTION') {
    const enabled = pr.options.filter((o) => !o.disabled);
    const nonSkip = enabled.find((o) => o.id !== 'skip');
    return resolvePendingPrompt(state, {
      type: 'CHOOSE_OPTION',
      optionId: (nonSkip ?? enabled[0]).id,
    });
  }
  const matching = pr.matchingUids ?? [];
  const pickCount = Math.min(
    pr.maxPick,
    Math.max(pr.minPick, Math.min(matching.length, pr.maxPick))
  );
  return resolvePendingPrompt(state, {
    type: 'SELECT_CARDS',
    selectedUids: matching.slice(0, pickCount),
  });
}

function makeSeededRng(seed: number): (maxExclusive: number) => number {
  let s = seed >>> 0;
  return (maxExclusive: number) => {
    if (maxExclusive <= 1) return 0;
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % maxExclusive;
  };
}

function simulateBotVsBot(
  deckA: DeckList,
  deckB: DeckList,
  firstServer: PlayerId,
  seed: number
): { winner: PlayerId; steps: number } {
  const rng = makeSeededRng(seed);
  let state = createInitialGameState({
    mode: 'vs-bot',
    botDifficulty: 'normal',
    p1Deck: deckA,
    p2Deck: deckB,
    cardMap,
    p1Name: deckA.name,
    p2Name: deckB.name,
    firstServer,
    rng,
  });
  // Mark both seats as Bot so both use normal Bot AI
  state = {
    ...state,
    players: {
      p1: { ...state.players.p1, isBot: true },
      p2: { ...state.players.p2, isBot: true },
    },
  };

  let steps = 0;
  let lastPromptId = '';
  let promptStreak = 0;

  while (state.phase !== 'GAME_OVER' && steps < 900) {
    steps++;
    const prev = state;

    if (state.pendingPrompt) {
      if (state.pendingPrompt.promptId === lastPromptId) {
        promptStreak++;
        if (promptStreak > 4) {
          throw new Error(
            `Loop de prompt detectado em ${deckA.id} vs ${deckB.id}: ${state.pendingPrompt.title}`
          );
        }
      } else {
        lastPromptId = state.pendingPrompt.promptId;
        promptStreak = 1;
      }
      state = autoResolvePromptForBot(state);
    } else if (state.phase === 'MULLIGAN') {
      if (!state.players.p1.mulliganDone) {
        state = swapSides(executeBotStep(swapSides(state)));
      } else if (!state.players.p2.mulliganDone) {
        state = executeBotStep(state);
      }
    } else if (state.activePlayer === 'p2') {
      state = executeBotStep(state);
    } else {
      state = swapSides(executeBotStep(swapSides(state)));
    }

    assertCardConservation(state);
    if (state === prev) {
      throw new Error(
        `Bot travado em ${deckA.id} vs ${deckB.id} na fase ${state.phase}`
      );
    }
  }

  expect(
    state.phase,
    `Partida ${deckA.id} vs ${deckB.id} não terminou em 900 passos`
  ).toBe('GAME_OVER');
  expect(state.winner).not.toBeNull();
  return { winner: state.winner!, steps };
}

describe('Meta 4弾 Preset Decks (Vobaca-1 GP 2026)', () => {
  it('Os 5 presets Meta são 100% válidos (40 cartas, ≤ 8 Eventos, 100% IDs reais e automatizados, deckType preset)', () => {
    const starters = PREBUILT_DECKS.filter((d) => d.category !== 'meta');
    expect(starters.length).toBe(4);

    const metas = PREBUILT_DECKS.filter((d) => d.category === 'meta');
    expect(metas.map((d) => d.id)).toEqual([...META_IDS]);

    for (const deck of metas) {
      expect(deck.isPrebuilt).toBe(true);
      expect(deck.badge).toBe('META 4弾');
      expect(deck.school).toBeTruthy();
      expect(deck.description).toBeTruthy();

      const val = validateDeck(deck.entries, cardMap);
      expect(val.isValid, `${deck.id} inválido: ${val.errors.join(', ')}`).toBe(
        true
      );
      expect(val.totalCards, `${deck.id} total != 40`).toBe(40);
      expect(val.eventCount, `${deck.id} eventos > 8`).toBeLessThanOrEqual(8);

      for (const entry of deck.entries) {
        const card = cardMap.get(entry.cardId);
        expect(card, `ID inexistente ${entry.cardId} em ${deck.id}`).toBeDefined();
        expect(
          isCardSkillManual(card!),
          `${entry.cardId} em ${deck.id} não está automatizada`
        ).toBe(false);
      }

      // Online server must classify all 5 Meta decks as 'preset'
      expect(
        classifyDeckType({ name: deck.name, entries: deck.entries })
      ).toBe('preset');
    }

    // Specific archetype invariant: META-NEKOMA >= 13 Lev + Inuoka cards
    const nekoma = metas.find((d) => d.id === 'META-NEKOMA')!;
    const levInuokaCount = nekoma.entries.reduce((sum, e) => {
      const nm = cardMap.get(e.cardId)?.name ?? '';
      return nm === 'Lev Haiba' || nm === 'So Inuoka' ? sum + e.count : sum;
    }, 0);
    expect(levInuokaCount).toBeGreaterThanOrEqual(13);
  });

  it('Simulação Bot vs Bot (100 partidas: 80 Meta vs Starters e 20 Meta vs Meta) — 0 travamentos, 0 exceções e desempenho competitivo', () => {
    const starters = PREBUILT_DECKS.filter((d) => d.category !== 'meta');
    const metas = PREBUILT_DECKS.filter((d) => d.category === 'meta');

    let totalMetaVsStarterWins = 0;
    let totalMetaVsStarterGames = 0;
    const statsByMeta: Record<
      string,
      { vsStarterW: number; vsStarterG: number; vsMetaW: number; vsMetaG: number }
    > = {};

    let seedCounter = 20260401;
    // 16 matches per Meta preset against all 4 Starters (80 matches = 4 cycles × 4 Starters, alternating first server)
    for (const meta of metas) {
      statsByMeta[meta.id] = {
        vsStarterW: 0,
        vsStarterG: 0,
        vsMetaW: 0,
        vsMetaG: 0,
      };
      for (let i = 0; i < 16; i++) {
        const starter = starters[i % starters.length];
        const firstServer: PlayerId = i % 2 === 0 ? 'p1' : 'p2';
        const res = simulateBotVsBot(meta, starter, firstServer, seedCounter++);
        statsByMeta[meta.id].vsStarterG++;
        totalMetaVsStarterGames++;
        if (res.winner === 'p1') {
          statsByMeta[meta.id].vsStarterW++;
          totalMetaVsStarterWins++;
        }
      }
    }

    // Round-robin Meta vs Meta (20 matches: every pair played twice alternating first server)
    for (let i = 0; i < metas.length; i++) {
      for (let j = i + 1; j < metas.length; j++) {
        for (let k = 0; k < 2; k++) {
          const res = simulateBotVsBot(
            metas[i],
            metas[j],
            k === 0 ? 'p1' : 'p2',
            seedCounter++
          );
          statsByMeta[metas[i].id].vsMetaG++;
          statsByMeta[metas[j].id].vsMetaG++;
          if (res.winner === 'p1') statsByMeta[metas[i].id].vsMetaW++;
          else statsByMeta[metas[j].id].vsMetaW++;
        }
      }
    }

    console.log(
      '[META BOT-VS-BOT SUMMARY]',
      JSON.stringify({
        totalMetaVsStarterGames,
        totalMetaVsStarterWins,
        metaWinRatePct: Math.round(
          (totalMetaVsStarterWins / totalMetaVsStarterGames) * 100
        ),
        statsByMeta,
      })
    );

    expect(totalMetaVsStarterGames).toBe(80);
    // Every Meta preset must compete viably against Starters even under greedy Bot AI (0 crashes/stuck)
    for (const meta of metas) {
      expect(statsByMeta[meta.id].vsStarterW).toBeGreaterThanOrEqual(2);
    }
    expect(totalMetaVsStarterWins).toBeGreaterThanOrEqual(30);
  });
});
