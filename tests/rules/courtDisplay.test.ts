import { describe, expect, it } from 'vitest';
import { loadServerCardDatabase } from '../../server/cardLoader.js';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import {
  advancePhase,
  applyMulligan,
  chooseDefenseMode,
  computeLivePowers,
  createInitialGameState,
  playCardFromHand,
} from '../../shared/engine/rallyMachine.js';
import {
  getActiveBallZoneForGame,
  getNetClashDisplay,
} from '../../src/utils/courtDisplay.js';

describe('Court HUD Display — Blocos ATK/DEF, Bola Ativa por Fase e RALLY ANT.', () => {
  const { cardMap } = loadServerCardDatabase();

  it('mantém ATK/DEF coerentes com computeLivePowers e move a bola ativa ao longo do rally', () => {
    let state = createInitialGameState({
      mode: 'vs-bot',
      p1Deck: PREBUILT_DECKS[0],
      p2Deck: PREBUILT_DECKS[1],
      cardMap,
      p1Name: 'Karasuno',
      p2Name: 'Nekoma',
      firstServer: 'p1',
    });

    // During MULLIGAN: no active ball yet
    expect(getActiveBallZoneForGame(state)).toEqual({ owner: null, zone: null });

    state = applyMulligan(state, 'p1', []);
    state = applyMulligan(state, 'p2', []);
    expect(state.phase).toBe('SERVE');
    expect(state.activePlayer).toBe('p1');

    // SERVE phase: ball on p1 serve slot, ATK = 0 before playing card
    let display = getNetClashDisplay(state, computeLivePowers(state));
    expect(display.activeBallOwner).toBe('p1');
    expect(display.activeBallZone).toBe('serve');
    expect(display.atkValue).toBe(0);
    expect(display.defValue).toBe(0);

    // Play a Serve character -> ATK reflects servePower
    const srvCard = state.players.p1.hand.find(
      (c) => c.card.cardType === 'Character' && c.card.stats.serve !== null
    )!;
    state = playCardFromHand(state, 'p1', srvCard.uid);
    const srvPowers = computeLivePowers(state);
    display = getNetClashDisplay(state, srvPowers);
    expect(display.atkValue).toBe(srvPowers.servePower);
    expect(display.atkSub).toBe('SAQUE');

    // Advance SERVE -> RECEIVE on p2
    state = advancePhase(state);
    expect(state.phase).toBe('RECEIVE');
    expect(state.activePlayer).toBe('p2');
    display = getNetClashDisplay(state, computeLivePowers(state));
    expect(display.activeBallOwner).toBe('p2');
    expect(display.activeBallZone).toBe('receive');
    expect(display.atkValue).toBe(srvPowers.servePower);
    expect(display.defValue).toBe(0);

    // Simulate ATTACK with a residual card from a previous rally (playedCharacterThisPhase = false)
    const residualCard = state.players.p1.hand[0];
    const residualState = {
      ...state,
      phase: 'ATTACK' as const,
      activePlayer: 'p1' as const,
      playedCharacterThisPhase: false,
      players: {
        ...state.players,
        p1: {
          ...state.players.p1,
          court: {
            ...state.players.p1.court,
            attack: [residualCard],
          },
        },
      },
    };
    const resPowers = computeLivePowers(residualState);
    const resDisplay = getNetClashDisplay(residualState, resPowers);
    expect(resPowers.attackPower).toBe(0);
    expect(resDisplay.atkValue).toBe(resPowers.totalOffensePower);
    expect(resDisplay.activeBallOwner).toBe('p1');
    expect(resDisplay.activeBallZone).toBe('attack');

    // Simulate DEFENSE_CHOICE -> BLOCK: ball moves to block0 on defending player
    const defChoiceState = {
      ...state,
      phase: 'DEFENSE_CHOICE' as const,
      activePlayer: 'p2' as const,
      incomingSource: 'ATTACK' as const,
      incomingOffense: 5,
    };
    expect(getActiveBallZoneForGame(defChoiceState)).toEqual({
      owner: 'p2',
      zone: 'receive',
    });
    const blockState = chooseDefenseMode(defChoiceState, 'BLOCK');
    expect(blockState.phase).toBe('BLOCK');
    const blockDisplay = getNetClashDisplay(
      blockState,
      computeLivePowers(blockState)
    );
    expect(blockDisplay.activeBallOwner).toBe('p2');
    expect(blockDisplay.activeBallZone).toBe('block0');
    expect(blockDisplay.atkValue).toBe(5);
    expect(blockDisplay.defValue).toBe(0);
  });
});
