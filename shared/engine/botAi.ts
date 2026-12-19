import type { GameState } from '../types/game.js';
import {
  advancePhase,
  applyMulligan,
  chooseDefenseMode,
  computeLivePowers,
  concedePoint,
  getCardPlayability,
  playCardFromHand,
} from './rallyMachine.js';

export function executeBotStep(state: GameState): GameState {
  if (
    state.phase === 'GAME_OVER' ||
    state.phase === 'SETUP' ||
    state.pendingPrompt !== null
  ) {
    return state;
  }

  const botId = 'p2';
  const bot = state.players[botId];
  if (!bot.isBot) return state;

  if (state.phase === 'MULLIGAN') {
    if (bot.mulliganDone) return state;
    const events = bot.hand.filter((c) => c.card.cardType === 'Event');
    const toReturn: string[] = [];
    if (events.length > 1) {
      toReturn.push(...events.slice(1).map((c) => c.uid));
    }
    const hasReceiver = bot.hand.some(
      (c) => (c.card.stats.receive ?? 0) >= 4
    );
    if (!hasReceiver) {
      const weakChars = bot.hand
        .filter(
          (c) =>
            c.card.cardType === 'Character' &&
            (c.card.stats.receive ?? 0) <= 2 &&
            (c.card.stats.serve ?? 0) <= 2
        )
        .slice(0, 2);
      toReturn.push(...weakChars.map((c) => c.uid));
    }
    return applyMulligan(state, botId, Array.from(new Set(toReturn)));
  }

  if (state.activePlayer !== botId) return state;

  const powers = computeLivePowers(state);
  const playableHand = bot.hand
    .map((inst) => ({
      inst,
      info: getCardPlayability(state, botId, inst),
    }))
    .filter((x) => x.info.playable);

  const playableChars = playableHand.filter(
    (x) => x.inst.card.cardType === 'Character' && x.info.hint !== 'event'
  );
  const playableEvents = playableHand.filter(
    (x) => x.inst.card.cardType === 'Event' || x.info.hint === 'event'
  );
  const isEasy = state.botDifficulty === 'easy';

  if (state.phase === 'SERVE') {
    if (!state.playedCharacterThisPhase) {
      if (playableChars.length === 0) {
        return concedePoint(state, botId, 'não tinha Sacador disponível');
      }
      playableChars.sort(
        (a, b) =>
          (b.inst.card.stats.serve ?? 0) - (a.inst.card.stats.serve ?? 0)
      );
      const chosen =
        isEasy && playableChars.length > 1
          ? playableChars[Math.floor(Math.random() * playableChars.length)]
          : playableChars[0];
      return playCardFromHand(state, botId, chosen.inst.uid);
    }
    return advancePhase(state);
  }

  if (state.phase === 'RECEIVE') {
    if (!state.playedCharacterThisPhase) {
      if (playableChars.length === 0) {
        return concedePoint(
          state,
          botId,
          `não conseguiu Receber Poder ${state.incomingOffense}`
        );
      }
      const sufficient = playableChars
        .filter((x) => x.info.hint === 'sufficient')
        .sort(
          (a, b) =>
            (a.inst.card.stats.receive ?? 0) - (b.inst.card.stats.receive ?? 0)
        );
      if (sufficient.length > 0) {
        return playCardFromHand(state, botId, sufficient[0].inst.uid);
      }
      playableChars.sort(
        (a, b) =>
          (b.inst.card.stats.receive ?? 0) - (a.inst.card.stats.receive ?? 0)
      );
      const best = playableChars[0];
      const maxPotential =
        (best.inst.card.stats.receive ?? 0) +
        state.modifiers.receiveBuff +
        (playableEvents.length > 0 ? 2 : 0) +
        (best.inst.card.skillText.toLowerCase().includes('receive point')
          ? 3
          : 0);
      if (maxPotential < state.incomingOffense) {
        return concedePoint(
          state,
          botId,
          `não conseguiu igualar Ofensiva ${state.incomingOffense}`
        );
      }
      return playCardFromHand(state, botId, best.inst.uid);
    }

    if (powers.receivePower < state.incomingOffense) {
      if (playableEvents.length > 0) {
        return playCardFromHand(state, botId, playableEvents[0].inst.uid);
      }
      return concedePoint(
        state,
        botId,
        `Recepção ${powers.receivePower} ficou abaixo de ${state.incomingOffense}`
      );
    }

    return advancePhase(state);
  }

  if (state.phase === 'TOSS') {
    if (!state.playedCharacterThisPhase) {
      if (playableChars.length === 0) {
        return concedePoint(state, botId, 'não tinha Levantador legal');
      }
      playableChars.sort(
        (a, b) => (b.inst.card.stats.toss ?? 0) - (a.inst.card.stats.toss ?? 0)
      );
      const chosen =
        isEasy && playableChars.length > 1
          ? playableChars[Math.floor(Math.random() * playableChars.length)]
          : playableChars[0];
      return playCardFromHand(state, botId, chosen.inst.uid);
    }
    const drawEvent = playableEvents.find((e) =>
      e.inst.card.skillText.toLowerCase().includes('[draw]')
    );
    if (!isEasy && drawEvent && bot.hand.length <= 4) {
      return playCardFromHand(state, botId, drawEvent.inst.uid);
    }
    return advancePhase(state);
  }

  if (state.phase === 'ATTACK') {
    if (!state.playedCharacterThisPhase) {
      if (playableChars.length === 0) {
        return concedePoint(state, botId, 'não tinha Atacante legal');
      }
      playableChars.sort(
        (a, b) =>
          (b.inst.card.stats.attack ?? 0) - (a.inst.card.stats.attack ?? 0)
      );
      const chosen =
        isEasy && playableChars.length > 1
          ? playableChars[Math.floor(Math.random() * playableChars.length)]
          : playableChars[0];
      return playCardFromHand(state, botId, chosen.inst.uid);
    }
    if (!isEasy && playableEvents.length > 0) {
      return playCardFromHand(state, botId, playableEvents[0].inst.uid);
    }
    return advancePhase(state);
  }

  // Official Start Phase Defense Choice (vs Attack): Choose BLOCK (skip draw) or RECEIVE (draw 1)
  if (state.phase === 'DEFENSE_CHOICE') {
    if (isEasy) {
      return chooseDefenseMode(state, 'RECEIVE');
    }
    // Check if unique-name blockers in hand can meet incomingOffense cleanly!
    const maxBlockers = powers.maxBlockersAllowed;
    const seenNames = new Set<string>();
    const uniqueBlockers = bot.hand
      .filter((c) => c.card.cardType === 'Character' && c.card.stats.block !== null)
      .sort((a, b) => (b.card.stats.block ?? 0) - (a.card.stats.block ?? 0))
      .filter((c) => {
        if (seenNames.has(c.card.name)) return false;
        seenNames.add(c.card.name);
        return true;
      });
    const bestBlockSum = uniqueBlockers
      .slice(0, maxBlockers)
      .reduce((s, c) => s + (c.card.stats.block ?? 0), 0);

    const bestReceiver = Math.max(
      0,
      ...bot.hand
        .filter((c) => c.card.cardType === 'Character')
        .map((c) => c.card.stats.receive ?? 0)
    );

    const requiredBlock = Math.max(
      state.incomingOffense,
      state.pendingDebuffs[botId].minBlockRequired ?? 0
    );

    if (
      !state.pendingDebuffs[botId].cannotBlock &&
      bestBlockSum >= requiredBlock &&
      (bestReceiver < state.incomingOffense || uniqueBlockers.length <= 2)
    ) {
      return chooseDefenseMode(state, 'BLOCK');
    }
    return chooseDefenseMode(state, 'RECEIVE');
  }

  if (state.phase === 'BLOCK') {
    if (powers.isStuffBlock) {
      return advancePhase(state);
    }

    const sortedBlockers = [...playableChars].sort(
      (a, b) => (b.inst.card.stats.block ?? 0) - (a.inst.card.stats.block ?? 0)
    );

    if (sortedBlockers.length > 0 && powers.activeBlockerCount < powers.maxBlockersAllowed) {
      return playCardFromHand(state, botId, sortedBlockers[0].inst.uid);
    }

    if (playableEvents.length > 0) {
      return playCardFromHand(state, botId, playableEvents[0].inst.uid);
    }

    // Committed to Block and cannot reach incomingOffense -> declare LOST
    return concedePoint(
      state,
      botId,
      `Bloqueio ${powers.blockPower} ficou abaixo do Ataque ${state.incomingOffense}`
    );
  }

  return state;
}
