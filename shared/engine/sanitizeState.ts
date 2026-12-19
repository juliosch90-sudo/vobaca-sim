import type { GameState, PlayerId, PlayerState } from '../types/game.js';

/**
 * Strict Server-Authoritative Fog of War Sanitizer.
 *
 * Guarantees that a client at `seat` NEVER receives:
 * - Opponent's hand cards (only `handCount`)
 * - Self's or Opponent's deck card order (only `deckCount`)
 * - Self's or Opponent's face-down Score Area cards (only `scoreCount`)
 * - Opponent's private `pendingPrompt` (e.g. SEARCH_TOP_DECK revealed cards)
 * - Internal server `actionQueue`
 *
 * Public zones (court stacks + Guts underneath, Event Area, Drop Area, setsWon, phase, logs)
 * are sent normally.
 */
export function sanitizeStateForPlayer(
  state: GameState,
  seat: PlayerId,
  connectionStatus?: Record<PlayerId, boolean>
): GameState {
  const sanitizePlayer = (p: PlayerState): PlayerState => {
    const isSelf = p.id === seat;
    return {
      ...p,
      // Self sees own hand; opponent hand is NEVER leaked
      hand: isSelf ? p.hand : [],
      handCount: p.hand.length,
      // Deck order is NEVER leaked to either player
      deck: [],
      deckCount: p.deck.length,
      // Face-down Score Area cards are NEVER leaked to either player
      scoreArea: [],
      scoreCount: p.scoreArea.length,
      connected: connectionStatus ? connectionStatus[p.id] : true,
    };
  };

  const isOwnPrompt =
    state.pendingPrompt !== null && state.pendingPrompt.playerId === seat;
  const isOpponentPrompt =
    state.pendingPrompt !== null && state.pendingPrompt.playerId !== seat;

  return {
    ...state,
    players: {
      p1: sanitizePlayer(state.players.p1),
      p2: sanitizePlayer(state.players.p2),
    },
    actionQueue: [],
    pendingPrompt: isOwnPrompt ? state.pendingPrompt : null,
    opponentPendingPrompt: isOpponentPrompt,
  };
}

/** Helpers that work identically on both local full state and sanitized online state */
export function getVisibleHandCount(player: PlayerState): number {
  return player.handCount ?? player.hand.length;
}

export function getVisibleDeckCount(player: PlayerState): number {
  return player.deckCount ?? player.deck.length;
}

export function getVisibleScoreCount(player: PlayerState): number {
  return player.scoreCount ?? player.scoreArea.length;
}
