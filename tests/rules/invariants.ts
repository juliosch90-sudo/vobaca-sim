import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { buildCardMap } from '../../shared/engine/deckValidator.js';
import { computeLivePowers } from '../../shared/engine/rallyMachine.js';
import type { Card } from '../../shared/types/card.js';
import type { GameState, PlayerId } from '../../shared/types/game.js';

let cached: { cards: Card[]; cardMap: Map<string, Card> } | null = null;

export function loadTestCards(): { cards: Card[]; cardMap: Map<string, Card> } {
  if (cached) return cached;
  const raw = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'data', 'cards.json'),
    'utf-8'
  );
  const cards = JSON.parse(raw) as Card[];
  cached = { cards, cardMap: buildCardMap(cards) };
  return cached;
}

/**
 * Strict 40-card conservation invariant across EVERY zone for both players.
 * Verifies exact count === 40, zero duplicated UIDs, and zero NaN/undefined powers.
 */
export function assertCardConservation(
  state: GameState,
  expectedPerPlayer = 40
): void {
  const players: PlayerId[] = ['p1', 'p2'];

  for (const pid of players) {
    const p = state.players[pid];
    const promptRevealed =
      state.pendingPrompt?.type === 'SEARCH_TOP_DECK' &&
      state.pendingPrompt.playerId === pid
        ? state.pendingPrompt.revealedCards
        : [];

    const allInstances = [
      ...p.deck,
      ...p.hand,
      ...p.scoreArea,
      ...p.eventArea,
      ...p.dropArea,
      ...p.court.serve,
      ...p.court.receive,
      ...p.court.toss,
      ...p.court.attack,
      ...p.court.block[0],
      ...p.court.block[1],
      ...p.court.block[2],
      ...promptRevealed,
    ];

    expect(
      allInstances.length,
      `Card conservation violated for ${pid} in phase ${state.phase}: got ${allInstances.length}, expected ${expectedPerPlayer}`
    ).toBe(expectedPerPlayer);

    const uids = new Set(allInstances.map((c) => c.uid));
    expect(
      uids.size,
      `Duplicate card UIDs detected for ${pid} in phase ${state.phase}`
    ).toBe(expectedPerPlayer);
  }

  const powers = computeLivePowers(state);
  for (const val of [
    powers.servePower,
    powers.receivePower,
    powers.tossPower,
    powers.attackPower,
    powers.totalOffensePower,
    powers.blockPower,
    powers.incomingOffense,
  ]) {
    expect(Number.isFinite(val)).toBe(true);
    expect(Number.isNaN(val)).toBe(false);
  }
}
