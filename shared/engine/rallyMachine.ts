import type { Card } from '../types/card.js';
import type { EffectTrigger } from '../types/effects.js';
import type {
  BotDifficulty,
  CardInstance,
  CurrentVolleyTracker,
  DeckList,
  GameMode,
  GameState,
  GutsZoneKey,
  PhasePowerModifiers,
  PlayabilityInfo,
  PlayerCourt,
  PlayerId,
  PlayerPendingDebuffs,
  PlayerState,
  RallyLogEntry,
  RallyPhase,
  RandomIntFn,
} from '../types/game.js';
import {
  enqueueDirectAction,
  enqueueTriggerEffects,
  getEffectiveCardName,
} from './effectResolver.js';
import {
  getDualNameOptions,
  getHandSkillPhases,
  parseCardSkill,
} from './skillParser.js';

const STARTING_HAND_SIZE = 6;
const SCORE_AREA_SETUP_COUNT = 2;
const SETS_TO_WIN = 3;
/** Official Vobaca!! BREAK rule: Draw Phase draws 1 card when choosing Receive */
const TURN_DRAW_COUNT = 1;

const defaultRandomInt: RandomIntFn = (maxExclusive) =>
  Math.floor(Math.random() * maxExclusive);

let uidCounter = 1;
function nextUid(prefix = 'c'): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter}`;
}

export function getOpponent(playerId: PlayerId): PlayerId {
  return playerId === 'p1' ? 'p2' : 'p1';
}

export function emptyModifiers(): PhasePowerModifiers {
  return {
    serveBuff: 0,
    receiveBuff: 0,
    tossBuff: 0,
    attackBuff: 0,
    blockBuff: 0,
    stuffedOverride: null,
    feintOverride: null,
    statOverrides: {},
    zeroedCardUids: [],
    silencedCharacterNames: [],
    oncePerTurnUsed: [],
    opponentNextAttackPenalty: 0,
    opponentNextTossPenalty: 0,
    opponentNextReceivePenalty: 0,
    opponentNextMaxBlockers: null,
    opponentNextCannotBlock: false,
    opponentNextMinBlockRequired: null,
    opponentNextSilenceReceiveAndSet: false,
    opponentNextMillOnNonDrawAdd: 0,
  };
}

export function emptyPendingDebuffs(): PlayerPendingDebuffs {
  return {
    attackPenalty: 0,
    tossPenalty: 0,
    receivePenalty: 0,
    maxBlockers: null,
    cannotBlock: false,
    minBlockRequired: null,
    silenceReceiveAndSet: false,
    millOnNonDrawAdd: 0,
  };
}

function clearAliasesOnCourt(court: PlayerCourt): PlayerCourt {
  const clean = (s: CardInstance[]) =>
    s.map((c) => (c.aliasName ? { ...c, aliasName: undefined } : c));
  return {
    serve: clean(court.serve),
    receive: clean(court.receive),
    toss: clean(court.toss),
    attack: clean(court.attack),
    block: [clean(court.block[0]), clean(court.block[1]), clean(court.block[2])],
  };
}

export function emptyVolley(): CurrentVolleyTracker {
  return {
    receiveCharacterName: null,
    tossCharacterName: null,
    activeBlockSlots: [],
  };
}

export function emptyCourt(): PlayerCourt {
  return {
    serve: [],
    receive: [],
    toss: [],
    attack: [],
    block: [[], [], []],
  };
}

export function getZoneStack(
  court: PlayerCourt,
  zone: GutsZoneKey
): CardInstance[] {
  if (zone === 'block0') return court.block[0];
  if (zone === 'block1') return court.block[1];
  if (zone === 'block2') return court.block[2];
  return court[zone];
}

export function setZoneStack(
  court: PlayerCourt,
  zone: GutsZoneKey,
  stack: CardInstance[]
): PlayerCourt {
  if (zone === 'block0') {
    return { ...court, block: [stack, court.block[1], court.block[2]] };
  }
  if (zone === 'block1') {
    return { ...court, block: [court.block[0], stack, court.block[2]] };
  }
  if (zone === 'block2') {
    return { ...court, block: [court.block[0], court.block[1], stack] };
  }
  return { ...court, [zone]: stack };
}

export function getZoneGutsCards(
  court: PlayerCourt,
  zone: GutsZoneKey
): CardInstance[] {
  const stack = getZoneStack(court, zone);
  return stack.length > 1 ? stack.slice(0, -1) : [];
}

export function getZoneGutsCount(
  court: PlayerCourt,
  zone: GutsZoneKey
): number {
  return getZoneGutsCards(court, zone).length;
}

/** Fisher-Yates shuffle supporting injectable CSPRNG (e.g. crypto.randomInt on server) */
export function shuffleCards<T>(
  items: T[],
  rng: RandomIntFn = defaultRandomInt
): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createLog(
  setNumber: number,
  phase: RallyPhase,
  actor: PlayerId | 'system',
  message: string
): RallyLogEntry {
  const now = new Date();
  const timestamp = now.toTimeString().slice(0, 8);
  return {
    id: nextUid('log'),
    timestamp,
    setNumber,
    phase,
    actor,
    message,
  };
}

function appendLog(
  logs: RallyLogEntry[],
  entry: RallyLogEntry
): RallyLogEntry[] {
  return [entry, ...logs].slice(0, 100);
}

function buildDeckInstances(
  deckList: DeckList,
  cardMap: Map<string, Card>,
  owner: PlayerId,
  rng: RandomIntFn
): CardInstance[] {
  const instances: CardInstance[] = [];
  for (const entry of deckList.entries) {
    const card = cardMap.get(entry.cardId);
    if (!card) continue;
    for (let i = 0; i < entry.count; i++) {
      instances.push({
        uid: nextUid(`${owner}_${card.id}`),
        card,
      });
    }
  }
  return shuffleCards(instances, rng);
}

/**
 * Official Vobaca BREAK Deck-Out Rule (Takara Tomy FAQ JP Q3 / HV-P02-EN Q9, Q30, Q81, Q104):
 * - NEVER reshuffle Drop Area into Deck when Deck reaches 0 cards.
 * - NEVER declare LOST on empty deck.
 * - Draw as many cards as available (down to 0) and continue the match normally.
 */
function drawFromDeck(
  player: PlayerState,
  count: number,
  _rng: RandomIntFn = defaultRandomInt
): { player: PlayerState; drawn: CardInstance[] } {
  const deck = [...player.deck];
  const hand = [...player.hand];
  const drawn: CardInstance[] = [];

  for (let i = 0; i < count; i++) {
    if (deck.length === 0) break;
    const next = deck.shift();
    if (next) {
      hand.push(next);
      drawn.push(next);
    }
  }

  return {
    player: { ...player, deck, hand },
    drawn,
  };
}

function topCard(zone: CardInstance[]): CardInstance | null {
  return zone.length > 0 ? zone[zone.length - 1] : null;
}

export function createInitialGameState(params: {
  mode: GameMode;
  botDifficulty?: BotDifficulty;
  p1Deck: DeckList;
  p2Deck: DeckList;
  cardMap: Map<string, Card>;
  p1Name?: string;
  p2Name?: string;
  firstServer?: PlayerId;
  rng?: RandomIntFn;
}): GameState {
  const { mode, p1Deck, p2Deck, cardMap } = params;
  const rng = params.rng ?? defaultRandomInt;
  const botDifficulty: BotDifficulty = params.botDifficulty ?? 'normal';
  const firstServer = params.firstServer ?? 'p1';

  const makePlayer = (
    id: PlayerId,
    name: string,
    deckList: DeckList,
    isBot: boolean
  ): PlayerState => {
    const fullDeck = buildDeckInstances(deckList, cardMap, id, rng);
    const hand = fullDeck.slice(0, STARTING_HAND_SIZE);
    const remainingDeck = fullDeck.slice(STARTING_HAND_SIZE);
    return {
      id,
      name,
      deckName: deckList.name,
      isBot,
      deck: remainingDeck,
      hand,
      scoreArea: [],
      eventArea: [],
      dropArea: [],
      court: emptyCourt(),
      setsWon: 0,
      mulliganDone: false,
      connected: true,
    };
  };

  const p1 = makePlayer('p1', params.p1Name ?? 'Jogador 1', p1Deck, false);
  const p2 = makePlayer(
    'p2',
    params.p2Name ?? (mode === 'vs-bot' ? 'Bot Vobaca' : 'Jogador 2'),
    p2Deck,
    mode === 'vs-bot'
  );

  const modeLabel =
    mode === 'vs-bot'
      ? 'Solo vs Bot'
      : mode === 'online'
        ? 'Online PvP'
        : 'Local 2P';

  return {
    mode,
    botDifficulty,
    phase: 'MULLIGAN',
    setNumber: 1,
    rallyCount: 1,
    activePlayer: 'p1',
    servingPlayer: firstServer,
    incomingOffense: 0,
    incomingSource: null,
    playedCharacterThisPhase: false,
    volley: emptyVolley(),
    modifiers: emptyModifiers(),
    pendingDebuffs: {
      p1: emptyPendingDebuffs(),
      p2: emptyPendingDebuffs(),
    },
    players: { p1, p2 },
    actionQueue: [],
    pendingPrompt: null,
    lastUnmappedCard: null,
    winner: null,
    lastInterval: null,
    logs: [
      createLog(
        1,
        'MULLIGAN',
        'system',
        `Partida iniciada (${modeLabel}): ${p1.name} (${p1.deckName}) vs ${p2.name} (${p2.deckName}). Ambos compraram 6 cartas.`
      ),
    ],
  };
}

export function applyMulligan(
  state: GameState,
  playerId: PlayerId,
  cardUidsToReturn: string[],
  rng: RandomIntFn = defaultRandomInt
): GameState {
  if (state.phase !== 'MULLIGAN') return state;

  const target = state.players[playerId];
  if (target.mulliganDone) return state;

  const returnSet = new Set(cardUidsToReturn);
  const kept = target.hand.filter((c) => !returnSet.has(c.uid));
  const returned = target.hand.filter((c) => returnSet.has(c.uid));

  let nextDeck = shuffleCards([...target.deck, ...returned], rng);
  const redrawn = nextDeck.slice(0, returned.length);
  nextDeck = nextDeck.slice(returned.length);

  const updatedPlayer: PlayerState = {
    ...target,
    hand: [...kept, ...redrawn],
    deck: nextDeck,
    mulliganDone: true,
  };

  let logs = appendLog(
    state.logs,
    createLog(
      state.setNumber,
      'MULLIGAN',
      playerId,
      returned.length > 0
        ? `${target.name} fez Mulligan de ${returned.length} carta(s) e comprou ${redrawn.length}.`
        : `${target.name} manteve a mão inicial.`
    )
  );

  const players: Record<PlayerId, PlayerState> = {
    ...state.players,
    [playerId]: updatedPlayer,
  };

  if (players.p1.mulliganDone && players.p2.mulliganDone) {
    const setupScoreArea = (p: PlayerState): PlayerState => {
      const scoreCards = p.deck.slice(0, SCORE_AREA_SETUP_COUNT);
      const restDeck = p.deck.slice(SCORE_AREA_SETUP_COUNT);
      return {
        ...p,
        deck: restDeck,
        scoreArea: scoreCards,
      };
    };

    const p1Ready = setupScoreArea(players.p1);
    const p2Ready = setupScoreArea(players.p2);

    logs = appendLog(
      logs,
      createLog(
        state.setNumber,
        'SERVE',
        'system',
        `Setup concluído! 2 cartas colocadas viradas para baixo na Área de Placar. Set 1 começa — ${players[state.servingPlayer].name} saca!`
      )
    );

    return {
      ...state,
      phase: 'SERVE',
      activePlayer: state.servingPlayer,
      players: { p1: p1Ready, p2: p2Ready },
      playedCharacterThisPhase: false,
      volley: emptyVolley(),
      modifiers: emptyModifiers(),
      logs,
    };
  }

  const other = getOpponent(playerId);
  return {
    ...state,
    activePlayer: other,
    players,
    logs,
  };
}

export interface LivePowerSnapshot {
  servePower: number;
  receivePower: number;
  tossPower: number;
  attackPower: number;
  totalOffensePower: number;
  blockPower: number;
  incomingOffense: number;
  canConfirmPhase: boolean;
  isStuffBlock: boolean;
  oneTouchRemaining: number | null;
  maxBlockersAllowed: number;
  activeBlockerCount: number;
}

export function computeLivePowers(state: GameState): LivePowerSnapshot {
  const active = state.players[state.activePlayer];
  const debuff = state.pendingDebuffs[state.activePlayer];

  const serveTop =
    state.phase === 'SERVE' && state.playedCharacterThisPhase
      ? topCard(active.court.serve)
      : null;
  const receiveTop =
    state.phase === 'RECEIVE' && state.playedCharacterThisPhase
      ? topCard(active.court.receive)
      : null;
  const tossTop =
    (state.phase === 'TOSS' && state.playedCharacterThisPhase) ||
    state.phase === 'ATTACK'
      ? topCard(active.court.toss)
      : null;
  const attackTop =
    state.phase === 'ATTACK' && state.playedCharacterThisPhase
      ? topCard(active.court.attack)
      : null;

  const isZeroed = (inst: CardInstance | null): boolean =>
    inst !== null && state.modifiers.zeroedCardUids.includes(inst.uid);

  const rawServeBase =
    serveTop && !isZeroed(serveTop) ? (serveTop.card.stats.serve ?? 0) : 0;
  const servePower = serveTop
    ? state.modifiers.statOverrides.serve !== undefined
      ? Math.max(0, state.modifiers.statOverrides.serve)
      : Math.max(0, rawServeBase + state.modifiers.serveBuff)
    : 0;

  const rawReceiveBase =
    receiveTop && !isZeroed(receiveTop) ? (receiveTop.card.stats.receive ?? 0) : 0;
  const receivePower = receiveTop
    ? state.modifiers.statOverrides.receive !== undefined
      ? Math.max(0, state.modifiers.statOverrides.receive)
      : Math.max(
          0,
          rawReceiveBase + state.modifiers.receiveBuff - debuff.receivePenalty
        )
    : 0;

  const rawTossBase =
    tossTop && !isZeroed(tossTop) ? (tossTop.card.stats.toss ?? 0) : 0;
  const tossPower = tossTop
    ? state.modifiers.statOverrides.toss !== undefined
      ? Math.max(0, state.modifiers.statOverrides.toss)
      : Math.max(0, rawTossBase + state.modifiers.tossBuff - debuff.tossPenalty)
    : 0;

  const rawAttackBase =
    attackTop && !isZeroed(attackTop) ? (attackTop.card.stats.attack ?? 0) : 0;
  const attackPower = attackTop
    ? state.modifiers.statOverrides.attack !== undefined
      ? Math.max(0, state.modifiers.statOverrides.attack)
      : Math.max(
          0,
          rawAttackBase + state.modifiers.attackBuff - debuff.attackPenalty
        )
    : 0;

  const activeBlockCards = state.volley.activeBlockSlots
    .map((idx) => topCard(active.court.block[idx]))
    .filter((c): c is CardInstance => c !== null);

  const baseBlockSum = activeBlockCards.reduce(
    (sum, inst) =>
      sum + (isZeroed(inst) ? 0 : (inst.card.stats.block ?? 0)),
    0
  );
  const blockPower =
    activeBlockCards.length > 0
      ? state.modifiers.statOverrides.block !== undefined
        ? Math.max(0, state.modifiers.statOverrides.block)
        : Math.max(0, baseBlockSum + state.modifiers.blockBuff)
      : 0;

  let totalOffensePower = 0;
  if (state.phase === 'SERVE') {
    totalOffensePower = servePower;
  } else if (state.phase === 'TOSS') {
    totalOffensePower = tossPower;
  } else if (state.phase === 'ATTACK') {
    totalOffensePower =
      state.modifiers.feintOverride !== null
        ? state.modifiers.feintOverride
        : tossPower + attackPower;
  } else {
    totalOffensePower = state.incomingOffense;
  }

  const maxBlockersAllowed = debuff.maxBlockers ?? 3;
  const requiredBlockDefense = Math.max(
    state.incomingOffense,
    debuff.minBlockRequired ?? 0
  );
  const isStuffBlock =
    state.phase === 'BLOCK' &&
    activeBlockCards.length > 0 &&
    blockPower >= requiredBlockDefense;
  const oneTouchRemaining: number | null = null;

  let canConfirmPhase = false;
  if (state.pendingPrompt !== null || state.opponentPendingPrompt) {
    canConfirmPhase = false;
  } else if (state.phase === 'SERVE') {
    canConfirmPhase = state.playedCharacterThisPhase;
  } else if (state.phase === 'RECEIVE') {
    canConfirmPhase =
      state.playedCharacterThisPhase && receivePower >= state.incomingOffense;
  } else if (state.phase === 'TOSS') {
    canConfirmPhase = state.playedCharacterThisPhase;
  } else if (state.phase === 'ATTACK') {
    canConfirmPhase = state.playedCharacterThisPhase;
  } else if (state.phase === 'BLOCK') {
    // Official rule: Block only succeeds when Defense Point >= Offense Point
    canConfirmPhase = isStuffBlock;
  }

  return {
    servePower,
    receivePower,
    tossPower,
    attackPower,
    totalOffensePower,
    blockPower,
    incomingOffense: state.incomingOffense,
    canConfirmPhase,
    isStuffBlock,
    oneTouchRemaining,
    maxBlockersAllowed,
    activeBlockerCount: activeBlockCards.length,
  };
}

function getEventTimings(card: Card): string[] {
  const tags = card.skillText.match(/\[[^\]]+\]/g) ?? [];
  return tags.map((t) => t.slice(1, -1).trim().toLowerCase());
}

export function getCardPlayability(
  state: GameState,
  playerId: PlayerId,
  instance: CardInstance
): PlayabilityInfo {
  if (state.pendingPrompt !== null || state.opponentPendingPrompt) {
    return {
      playable: false,
      reason: 'Resolva o modal de efeito pendente primeiro',
    };
  }
  if (
    state.activePlayer !== playerId ||
    state.phase === 'MULLIGAN' ||
    state.phase === 'SETUP' ||
    state.phase === 'DEFENSE_CHOICE' ||
    state.phase === 'INTERVAL' ||
    state.phase === 'GAME_OVER'
  ) {
    return { playable: false, reason: 'Fora da sua fase ativa' };
  }

  const player = state.players[playerId];
  const card = instance.card;
  const powers = computeLivePowers(state);

  if (card.cardType === 'Event') {
    const timings = getEventTimings(card);
    // Official rule: [Draw] events can be played after Draw Phase (in RECEIVE), and phase events in their matching phase
    const phaseMatch =
      (state.phase === 'SERVE' && timings.includes('serve')) ||
      (state.phase === 'RECEIVE' &&
        (timings.includes('receive') || timings.includes('draw'))) ||
      (state.phase === 'TOSS' &&
        (timings.includes('set') || timings.includes('toss'))) ||
      (state.phase === 'ATTACK' && timings.includes('attack')) ||
      (state.phase === 'BLOCK' && timings.includes('block'));

    if (!phaseMatch) {
      return {
        playable: false,
        reason: `Timing do Evento (${timings.map((t) => `[${t}]`).join(' ') || 'outro'}) não corresponde à fase atual`,
      };
    }

    return {
      playable: true,
      hint: 'event',
      reason: 'Carta Event jogável nesta fase',
    };
  }

  const handPhases = getHandSkillPhases(card);
  const canUseHandSkillNow =
    (state.phase === 'RECEIVE' && handPhases.includes('RECEIVE')) ||
    (state.phase === 'BLOCK' &&
      state.incomingSource === 'ATTACK' &&
      handPhases.includes('BLOCK'));

  const isNameBlocked = (forbiddenNames: (string | null | undefined)[]): boolean => {
    const blocked = new Set(forbiddenNames.filter((n): n is string => Boolean(n)));
    const dual = getDualNameOptions(card);
    if (dual) {
      // Playable as long as at least one selectable name is not forbidden
      return dual.every((n) => blocked.has(n));
    }
    return blocked.has(card.name);
  };

  if (state.phase === 'SERVE') {
    if (state.playedCharacterThisPhase) {
      return { playable: false, reason: 'Sacador já posicionado nesta fase' };
    }
    if (card.stats.serve === null) {
      return { playable: false, reason: 'Sem atributo de Saque (SRV)' };
    }
    return {
      playable: true,
      hint: 'offense',
      statValue: card.stats.serve,
      reason: `Poder de Saque: ${card.stats.serve}`,
    };
  }

  if (state.phase === 'RECEIVE') {
    if (state.playedCharacterThisPhase || card.stats.receive === null) {
      if (canUseHandSkillNow) {
        return {
          playable: true,
          hint: 'event',
          reason: `Habilidade [Receive Phase][Hand] disponível (descarte da mão)`,
        };
      }
      return {
        playable: false,
        reason: state.playedCharacterThisPhase
          ? 'Recebedor já posicionado nesta fase'
          : 'Sem atributo de Recepção (RCV)',
      };
    }
    const debuffRcv = state.pendingDebuffs[playerId].receivePenalty;
    const effective = Math.max(
      0,
      card.stats.receive + state.modifiers.receiveBuff - debuffRcv
    );
    return {
      playable: true,
      hint: effective >= state.incomingOffense ? 'sufficient' : 'needs-boost',
      statValue: card.stats.receive,
      reason:
        effective >= state.incomingOffense
          ? `Recepção ${effective} ≥ Ataque/Saque ${state.incomingOffense}`
          : `Recepção ${effective} < ${state.incomingOffense} (precisa de boost/Evento)`,
    };
  }

  if (state.phase === 'TOSS') {
    if (state.playedCharacterThisPhase) {
      return {
        playable: false,
        reason: 'Levantador já posicionado nesta fase',
      };
    }
    if (card.stats.toss === null) {
      return { playable: false, reason: 'Sem atributo de Levantamento (SET)' };
    }
    if (isNameBlocked([state.volley.receiveCharacterName])) {
      return {
        playable: false,
        reason: `Regra oficial: não pode repetir "${card.name}" de Recepção → Levantamento`,
      };
    }
    return {
      playable: true,
      hint: 'offense',
      statValue: card.stats.toss,
      reason: `Poder de Levantamento: ${card.stats.toss}`,
    };
  }

  if (state.phase === 'ATTACK') {
    if (state.playedCharacterThisPhase) {
      return { playable: false, reason: 'Atacante já posicionado nesta fase' };
    }
    if (card.stats.attack === null) {
      return { playable: false, reason: 'Sem atributo de Ataque (ATK)' };
    }
    if (isNameBlocked([state.volley.tossCharacterName])) {
      return {
        playable: false,
        reason: `Regra oficial: não pode repetir "${card.name}" de Levantamento → Ataque`,
      };
    }
    return {
      playable: true,
      hint: 'offense',
      statValue: card.stats.attack,
      reason: `Poder de Ataque: ${card.stats.attack}`,
    };
  }

  if (state.phase === 'BLOCK') {
    if (state.incomingSource !== 'ATTACK') {
      return {
        playable: false,
        reason: 'Não é permitido bloquear contra Saque ou retorno de Bloqueio',
      };
    }
    const activeBlockerNames = state.volley.activeBlockSlots
      .map((idx) => {
        const t = topCard(player.court.block[idx]);
        return t ? getEffectiveCardName(t) : null;
      })
      .filter((n): n is string => Boolean(n));

    const cannotEnterBlockCourt =
      powers.activeBlockerCount >= powers.maxBlockersAllowed ||
      card.stats.block === null ||
      isNameBlocked(activeBlockerNames);

    if (cannotEnterBlockCourt) {
      if (canUseHandSkillNow) {
        return {
          playable: true,
          hint: 'event',
          reason: `Habilidade [Block Phase][Hand] disponível (descarte da mão)`,
        };
      }
      if (powers.activeBlockerCount >= powers.maxBlockersAllowed) {
        return {
          playable: false,
          reason: `Limite de ${powers.maxBlockersAllowed} bloqueador(es) atingido`,
        };
      }
      if (card.stats.block === null) {
        return { playable: false, reason: 'Sem atributo de Bloqueio (BLK)' };
      }
      return {
        playable: false,
        reason: `Regra oficial: "${card.name}" já está bloqueando nesta fase`,
      };
    }

    const nextBlock = powers.blockPower + (card.stats.block ?? 0);
    return {
      playable: true,
      hint: nextBlock >= state.incomingOffense ? 'sufficient' : 'needs-boost',
      statValue: card.stats.block,
      reason:
        nextBlock >= state.incomingOffense
          ? `Bloqueio Fechado! Total ${nextBlock} ≥ ${state.incomingOffense}`
          : `Bloqueio +${card.stats.block} (Total ${nextBlock}/${state.incomingOffense})`,
    };
  }

  return { playable: false };
}

export function playCardFromHand(
  state: GameState,
  playerId: PlayerId,
  cardUid: string,
  rng: RandomIntFn = defaultRandomInt
): GameState {
  if (state.pendingPrompt !== null) return state;

  const player = state.players[playerId];
  const cardIndex = player.hand.findIndex((c) => c.uid === cardUid);
  if (cardIndex === -1) return state;

  const instance = player.hand[cardIndex];
  const check = getCardPlayability(state, playerId, instance);
  if (!check.playable) return state;

  const nextHand = player.hand.filter((c) => c.uid !== cardUid);
  let updatedPlayer: PlayerState = { ...player, hand: nextHand };
  let logs = state.logs;

  if (instance.card.cardType === 'Event') {
    updatedPlayer = {
      ...updatedPlayer,
      eventArea: [...updatedPlayer.eventArea, instance],
    };

    logs = appendLog(
      logs,
      createLog(
        state.setNumber,
        state.phase,
        playerId,
        `${player.name} jogou o Evento "${instance.card.name}" na Área de Eventos.`
      )
    );

    const stateAfterPlay: GameState = {
      ...state,
      players: { ...state.players, [playerId]: updatedPlayer },
      logs,
    };

    const phaseTrigger: EffectTrigger =
      state.phase === 'SERVE'
        ? 'ON_SERVE'
        : state.phase === 'RECEIVE'
          ? 'ON_RECEIVE'
          : state.phase === 'TOSS'
            ? 'ON_TOSS'
            : state.phase === 'ATTACK'
              ? 'ON_ATTACK'
              : state.phase === 'BLOCK'
                ? 'ON_BLOCK'
                : 'ON_PLAY';

    const fallbackZone: GutsZoneKey | undefined =
      state.phase === 'SERVE'
        ? 'serve'
        : state.phase === 'RECEIVE'
          ? 'receive'
          : state.phase === 'TOSS'
            ? 'toss'
            : state.phase === 'ATTACK'
              ? 'attack'
              : state.phase === 'BLOCK'
                ? 'block0'
                : undefined;

    return enqueueTriggerEffects(
      stateAfterPlay,
      playerId,
      instance.card,
      phaseTrigger,
      fallbackZone,
      rng
    );
  }

  // Handle [Receive Phase][Hand] / [Block Phase][Hand] character abilities!
  const handPhases = getHandSkillPhases(instance.card);
  const handSkillApplies =
    (state.phase === 'RECEIVE' && handPhases.includes('RECEIVE')) ||
    (state.phase === 'BLOCK' &&
      state.incomingSource === 'ATTACK' &&
      handPhases.includes('BLOCK'));

  if (handSkillApplies) {
    const powersNow = computeLivePowers(state);
    const activeBlkNames = state.volley.activeBlockSlots
      .map((idx) => {
        const t = topCard(player.court.block[idx]);
        return t ? getEffectiveCardName(t) : null;
      })
      .filter((n): n is string => Boolean(n));
    const canAlsoEnterCourt =
      (state.phase === 'RECEIVE' &&
        !state.playedCharacterThisPhase &&
        instance.card.stats.receive !== null) ||
      (state.phase === 'BLOCK' &&
        powersNow.activeBlockerCount < powersNow.maxBlockersAllowed &&
        instance.card.stats.block !== null &&
        !activeBlkNames.includes(instance.card.name));

    const parsedHand = parseCardSkill(instance.card);

    if (!canAlsoEnterCourt) {
      // Only [Hand] activation is legal -> discard self and resolve hand skill immediately!
      const discardedPlayer: PlayerState = {
        ...updatedPlayer,
        dropArea: [...updatedPlayer.dropArea, instance],
      };
      const handLogs = appendLog(
        logs,
        createLog(
          state.setNumber,
          state.phase,
          playerId,
          `[Hand] ${player.name} descartou ${instance.card.name} da mão para ativar sua habilidade.`
        )
      );
      return enqueueTriggerEffects(
        {
          ...state,
          players: { ...state.players, [playerId]: discardedPlayer },
          logs: handLogs,
        },
        playerId,
        instance.card,
        'ON_PLAY',
        state.phase === 'BLOCK' ? 'block0' : 'receive',
        rng
      );
    }

    // Both playing onto court and activating [Hand] skill are legal -> prompt player!
    return enqueueDirectAction(
      state,
      playerId,
      instance.card,
      {
        type: 'CHOOSE_OPTION',
        promptTitle: `${instance.card.name} — Como jogar esta carta?`,
        promptDescription:
          'Você pode posicionar este personagem em quadra OU descartá-lo da mão para usar sua habilidade [Hand].',
        options: [
          {
            id: 'use_hand_skill',
            label: `Usar Habilidade [Hand] (Descartar da mão)`,
            description: parsedHand.summary,
            actions: [
              { type: 'DISCARD_SELF_FROM_HAND', cardUid: instance.uid },
              ...parsedHand.actions,
            ],
          },
          {
            id: 'enter_court',
            label: `Jogar em Quadra (${state.phase === 'BLOCK' ? `BLK ${instance.card.stats.block}` : `RCV ${instance.card.stats.receive}`})`,
            description: 'Posiciona este personagem na área da quadra.',
            actions: [{ type: 'ENTER_COURT_FROM_HAND', cardUid: instance.uid }],
          },
        ],
      },
      state.phase === 'BLOCK' ? 'block0' : 'receive',
      rng
    );
  }

  let court = { ...updatedPlayer.court };
  let playedChar = state.playedCharacterThisPhase;
  let volley = { ...state.volley };
  let trigger: EffectTrigger = 'ON_PLAY';
  let sourceZone: GutsZoneKey = 'serve';

  if (state.phase === 'SERVE') {
    court.serve = [...court.serve, instance];
    playedChar = true;
    trigger = 'ON_SERVE';
    sourceZone = 'serve';
    const guts = court.serve.length - 1;
    logs = appendLog(
      logs,
      createLog(
        state.setNumber,
        'SERVE',
        playerId,
        `${player.name} colocou ${instance.card.name} no Saque (SRV ${instance.card.stats.serve}${guts > 0 ? `, Guts: ${guts}` : ''}).`
      )
    );
  } else if (state.phase === 'RECEIVE') {
    court.receive = [...court.receive, instance];
    playedChar = true;
    volley.receiveCharacterName = instance.card.name;
    trigger = 'ON_RECEIVE';
    sourceZone = 'receive';
    const guts = court.receive.length - 1;
    logs = appendLog(
      logs,
      createLog(
        state.setNumber,
        'RECEIVE',
        playerId,
        `${player.name} colocou ${instance.card.name} na Recepção (RCV ${instance.card.stats.receive}${guts > 0 ? `, Guts: ${guts}` : ''}).`
      )
    );
  } else if (state.phase === 'TOSS') {
    court.toss = [...court.toss, instance];
    playedChar = true;
    volley.tossCharacterName = instance.card.name;
    trigger = 'ON_TOSS';
    sourceZone = 'toss';
    const guts = court.toss.length - 1;
    logs = appendLog(
      logs,
      createLog(
        state.setNumber,
        'TOSS',
        playerId,
        `${player.name} colocou ${instance.card.name} no Levantamento (SET ${instance.card.stats.toss}${guts > 0 ? `, Guts: ${guts}` : ''}).`
      )
    );
  } else if (state.phase === 'ATTACK') {
    court.attack = [...court.attack, instance];
    playedChar = true;
    trigger = 'ON_ATTACK';
    sourceZone = 'attack';
    const guts = court.attack.length - 1;
    logs = appendLog(
      logs,
      createLog(
        state.setNumber,
        'ATTACK',
        playerId,
        `${player.name} colocou ${instance.card.name} no Ataque (ATK ${instance.card.stats.attack}${guts > 0 ? `, Guts: ${guts}` : ''}).`
      )
    );
  } else if (state.phase === 'BLOCK') {
    const nextSlotIdx = [0, 1, 2].find(
      (i) => !volley.activeBlockSlots.includes(i)
    );
    if (nextSlotIdx === undefined) return state;

    const slotKey: GutsZoneKey =
      nextSlotIdx === 0 ? 'block0' : nextSlotIdx === 1 ? 'block1' : 'block2';
    const nextSlotStack = [...court.block[nextSlotIdx], instance];
    court = setZoneStack(court, slotKey, nextSlotStack);
    volley.activeBlockSlots = [...volley.activeBlockSlots, nextSlotIdx];
    trigger = 'ON_BLOCK';
    sourceZone = slotKey;

    const slotLabel =
      nextSlotIdx === 0
        ? 'Central'
        : nextSlotIdx === 1
          ? 'Lateral 1'
          : 'Lateral 2';
    const guts = nextSlotStack.length - 1;
    logs = appendLog(
      logs,
      createLog(
        state.setNumber,
        'BLOCK',
        playerId,
        `${player.name} adicionou ${instance.card.name} ao Bloqueio ${slotLabel} (BLK ${instance.card.stats.block}${guts > 0 ? `, Guts: ${guts}` : ''}).`
      )
    );
  }

  updatedPlayer = { ...updatedPlayer, court };

  const stateAfterPlacement: GameState = {
    ...state,
    players: { ...state.players, [playerId]: updatedPlayer },
    playedCharacterThisPhase: playedChar,
    volley,
    logs,
  };

  const isSideBlocker = sourceZone === 'block1' || sourceZone === 'block2';
  let afterEffects = enqueueTriggerEffects(
    stateAfterPlacement,
    playerId,
    instance.card,
    trigger,
    sourceZone,
    rng,
    { enteredFromHand: true, isSideBlocker }
  );

  // Reactive court trigger: Lev Haiba (HV-D02-004-EN) in Attack Area triggers when a character enters Block Area!
  if (trigger === 'ON_BLOCK') {
    const atkTop = topCard(afterEffects.players[playerId].court.attack);
    const atkGuts = getZoneGutsCount(
      afterEffects.players[playerId].court,
      'attack'
    );
    const maxBlk = afterEffects.pendingDebuffs[playerId].maxBlockers ?? 3;
    const levAlreadyBlocking = afterEffects.volley.activeBlockSlots.some(
      (idx) =>
        topCard(afterEffects.players[playerId].court.block[idx])?.card.name ===
        'Lev Haiba'
    );
    if (
      atkTop &&
      atkTop.card.cardNo === 'HV-D02-004-EN' &&
      atkGuts >= 2 &&
      afterEffects.volley.activeBlockSlots.length < maxBlk &&
      afterEffects.volley.activeBlockSlots.length < 3 &&
      !levAlreadyBlocking
    ) {
      afterEffects = enqueueTriggerEffects(
        afterEffects,
        playerId,
        atkTop.card,
        'ON_BLOCK',
        'attack',
        rng
      );
    }
  }

  return afterEffects;
}

/**
 * Official Start Phase choice when facing an opponent's Attack:
 * - RECEIVE: executes Draw Phase (draws 1 card) and enters RECEIVE.
 * - BLOCK: skips Draw Phase (0 cards drawn) and enters BLOCK (ONLY allowed against ATTACK).
 */
export function chooseDefenseMode(
  state: GameState,
  mode: 'RECEIVE' | 'BLOCK',
  rng: RandomIntFn = defaultRandomInt
): GameState {
  if (state.pendingPrompt !== null) return state;
  if (state.phase !== 'DEFENSE_CHOICE') return state;

  const activeId = state.activePlayer;
  const activePlayer = state.players[activeId];

  if (mode === 'BLOCK') {
    if (
      state.incomingSource !== 'ATTACK' ||
      state.pendingDebuffs[activeId].cannotBlock
    ) {
      return state;
    }
    const logs = appendLog(
      state.logs,
      createLog(
        state.setNumber,
        'BLOCK',
        activeId,
        `${activePlayer.name} escolheu BLOQUEAR (pula a compra) contra Ataque ${state.incomingOffense}.`
      )
    );
    return {
      ...state,
      phase: 'BLOCK',
      playedCharacterThisPhase: false,
      volley: emptyVolley(),
      modifiers: emptyModifiers(),
      logs,
    };
  }

  // mode === 'RECEIVE' -> Draw 1 card (Draw Phase) then enter RECEIVE
  const drawnRes = drawFromDeck(activePlayer, TURN_DRAW_COUNT, rng);
  const logs = appendLog(
    state.logs,
    createLog(
      state.setNumber,
      'RECEIVE',
      activeId,
      `${activePlayer.name} escolheu RECEBER, comprou ${drawnRes.drawn.length} carta na Draw Phase e entra em RECEPÇÃO (precisa ≥ ${state.incomingOffense}).`
    )
  );
  return {
    ...state,
    phase: 'RECEIVE',
    playedCharacterThisPhase: false,
    volley: emptyVolley(),
    modifiers: emptyModifiers(),
    players: {
      ...state.players,
      [activeId]: drawnRes.player,
    },
    logs,
  };
}

export function advancePhase(
  state: GameState,
  rng: RandomIntFn = defaultRandomInt
): GameState {
  if (state.pendingPrompt !== null) return state;

  const powers = computeLivePowers(state);
  const activeId = state.activePlayer;
  const oppId = getOpponent(activeId);
  const activePlayer = state.players[activeId];
  const oppPlayer = state.players[oppId];

  if (state.phase === 'SERVE') {
    if (!powers.canConfirmPhase) return state;

    const oppDraw = drawFromDeck(oppPlayer, TURN_DRAW_COUNT, rng);
    const clearedSelf: PlayerState = {
      ...activePlayer,
      court: clearAliasesOnCourt(activePlayer.court),
    };
    const nextPendingDebuffs = {
      ...state.pendingDebuffs,
      [activeId]: emptyPendingDebuffs(),
      [oppId]: {
        attackPenalty:
          state.pendingDebuffs[oppId].attackPenalty +
          state.modifiers.opponentNextAttackPenalty,
        tossPenalty:
          state.pendingDebuffs[oppId].tossPenalty +
          state.modifiers.opponentNextTossPenalty,
        receivePenalty:
          state.pendingDebuffs[oppId].receivePenalty +
          state.modifiers.opponentNextReceivePenalty,
        maxBlockers:
          state.modifiers.opponentNextMaxBlockers ??
          state.pendingDebuffs[oppId].maxBlockers,
        cannotBlock:
          state.modifiers.opponentNextCannotBlock ||
          state.pendingDebuffs[oppId].cannotBlock,
        minBlockRequired:
          state.modifiers.opponentNextMinBlockRequired ??
          state.pendingDebuffs[oppId].minBlockRequired,
        silenceReceiveAndSet:
          state.modifiers.opponentNextSilenceReceiveAndSet ||
          state.pendingDebuffs[oppId].silenceReceiveAndSet,
        millOnNonDrawAdd: Math.max(
          state.pendingDebuffs[oppId].millOnNonDrawAdd,
          state.modifiers.opponentNextMillOnNonDrawAdd
        ),
      },
    };
    const logs = appendLog(
      state.logs,
      createLog(
        state.setNumber,
        'SERVE',
        activeId,
        `${activePlayer.name} sacou com Poder ${powers.servePower}! ${oppPlayer.name} comprou ${oppDraw.drawn.length} carta na Draw Phase e entra em RECEPÇÃO (precisa ≥ ${powers.servePower}).`
      )
    );

    return {
      ...state,
      phase: 'RECEIVE',
      activePlayer: oppId,
      incomingOffense: powers.servePower,
      incomingSource: 'SERVE',
      playedCharacterThisPhase: false,
      volley: emptyVolley(),
      modifiers: emptyModifiers(),
      pendingDebuffs: nextPendingDebuffs,
      players: {
        ...state.players,
        [activeId]: clearedSelf,
        [oppId]: oppDraw.player,
      },
      logs,
    };
  }

  if (state.phase === 'RECEIVE') {
    if (!powers.canConfirmPhase) return state;

    const logs = appendLog(
      state.logs,
      createLog(
        state.setNumber,
        'RECEIVE',
        activeId,
        `${activePlayer.name} recebeu (${powers.receivePower} vs ${state.incomingOffense})! Avançando para LEVANTAMENTO.`
      )
    );

    return {
      ...state,
      phase: 'TOSS',
      playedCharacterThisPhase: false,
      modifiers: {
        ...emptyModifiers(),
        silencedCharacterNames: state.modifiers.silencedCharacterNames,
        opponentNextAttackPenalty: state.modifiers.opponentNextAttackPenalty,
        opponentNextTossPenalty: state.modifiers.opponentNextTossPenalty,
        opponentNextReceivePenalty: state.modifiers.opponentNextReceivePenalty,
        opponentNextMaxBlockers: state.modifiers.opponentNextMaxBlockers,
        opponentNextCannotBlock: state.modifiers.opponentNextCannotBlock,
        opponentNextMinBlockRequired: state.modifiers.opponentNextMinBlockRequired,
        opponentNextSilenceReceiveAndSet:
          state.modifiers.opponentNextSilenceReceiveAndSet,
        opponentNextMillOnNonDrawAdd: state.modifiers.opponentNextMillOnNonDrawAdd,
      },
      logs,
    };
  }

  if (state.phase === 'TOSS') {
    if (!powers.canConfirmPhase) return state;

    const nextPendingDebuffs = {
      ...state.pendingDebuffs,
      [oppId]: {
        ...state.pendingDebuffs[oppId],
        attackPenalty:
          state.pendingDebuffs[oppId].attackPenalty +
          state.modifiers.opponentNextAttackPenalty,
        tossPenalty:
          state.pendingDebuffs[oppId].tossPenalty +
          state.modifiers.opponentNextTossPenalty,
        receivePenalty:
          state.pendingDebuffs[oppId].receivePenalty +
          state.modifiers.opponentNextReceivePenalty,
        millOnNonDrawAdd: Math.max(
          state.pendingDebuffs[oppId].millOnNonDrawAdd,
          state.modifiers.opponentNextMillOnNonDrawAdd
        ),
      },
    };

    const logs = appendLog(
      state.logs,
      createLog(
        state.setNumber,
        'TOSS',
        activeId,
        `${activePlayer.name} levantou a bola (SET ${powers.tossPower})! Avançando para ATAQUE.`
      )
    );

    return {
      ...state,
      phase: 'ATTACK',
      playedCharacterThisPhase: false,
      modifiers: {
        ...emptyModifiers(),
        tossBuff: state.modifiers.tossBuff,
        silencedCharacterNames: state.modifiers.silencedCharacterNames,
        opponentNextCannotBlock: state.modifiers.opponentNextCannotBlock,
        opponentNextMinBlockRequired: state.modifiers.opponentNextMinBlockRequired,
        opponentNextSilenceReceiveAndSet:
          state.modifiers.opponentNextSilenceReceiveAndSet,
        opponentNextMillOnNonDrawAdd: state.modifiers.opponentNextMillOnNonDrawAdd,
      },
      pendingDebuffs: nextPendingDebuffs,
      logs,
    };
  }

  if (state.phase === 'ATTACK') {
    if (!powers.canConfirmPhase) return state;

    const totalAttack = powers.totalOffensePower;
    const oppCannotBlock = state.modifiers.opponentNextCannotBlock;
    const clearedSelf: PlayerState = {
      ...activePlayer,
      court: clearAliasesOnCourt(activePlayer.court),
    };

    // End Phase: clear active player's turn debuffs and apply next-turn debuffs to opponent
    const nextPendingDebuffs = {
      ...state.pendingDebuffs,
      [activeId]: emptyPendingDebuffs(),
      [oppId]: {
        attackPenalty:
          state.pendingDebuffs[oppId].attackPenalty +
          state.modifiers.opponentNextAttackPenalty,
        tossPenalty:
          state.pendingDebuffs[oppId].tossPenalty +
          state.modifiers.opponentNextTossPenalty,
        receivePenalty:
          state.pendingDebuffs[oppId].receivePenalty +
          state.modifiers.opponentNextReceivePenalty,
        maxBlockers: state.modifiers.opponentNextMaxBlockers,
        cannotBlock: oppCannotBlock,
        minBlockRequired: state.modifiers.opponentNextMinBlockRequired,
        silenceReceiveAndSet: state.modifiers.opponentNextSilenceReceiveAndSet,
        millOnNonDrawAdd: Math.max(
          state.pendingDebuffs[oppId].millOnNonDrawAdd,
          state.modifiers.opponentNextMillOnNonDrawAdd
        ),
      },
    };

    if (oppCannotBlock) {
      // [Feint (N)]: opponent cannot play characters into Block Area -> enters Draw Phase + RECEIVE directly!
      const oppDraw = drawFromDeck(oppPlayer, TURN_DRAW_COUNT, rng);
      const logs = appendLog(
        state.logs,
        createLog(
          state.setNumber,
          'ATTACK',
          activeId,
          `${activePlayer.name} atacou com [Feint] Poder ${totalAttack} (Bloqueio adversário bloqueado)! ${oppPlayer.name} comprou ${oppDraw.drawn.length} carta e entra diretamente em RECEPÇÃO.`
        )
      );
      return {
        ...state,
        phase: 'RECEIVE',
        activePlayer: oppId,
        rallyCount: state.rallyCount + 1,
        incomingOffense: totalAttack,
        incomingSource: 'ATTACK',
        playedCharacterThisPhase: false,
        volley: emptyVolley(),
        modifiers: emptyModifiers(),
        pendingDebuffs: nextPendingDebuffs,
        players: {
          ...state.players,
          [activeId]: clearedSelf,
          [oppId]: oppDraw.player,
        },
        logs,
      };
    }

    const logs = appendLog(
      state.logs,
      createLog(
        state.setNumber,
        'ATTACK',
        activeId,
        `${activePlayer.name} atacou com Poder Total ${totalAttack} (SET ${powers.tossPower} + ATK ${powers.attackPower})! ${oppPlayer.name} escolhe RECEBER ou BLOQUEAR.`
      )
    );

    return {
      ...state,
      phase: 'DEFENSE_CHOICE',
      activePlayer: oppId,
      rallyCount: state.rallyCount + 1,
      incomingOffense: totalAttack,
      incomingSource: 'ATTACK',
      playedCharacterThisPhase: false,
      volley: emptyVolley(),
      modifiers: emptyModifiers(),
      pendingDebuffs: nextPendingDebuffs,
      players: {
        ...state.players,
        [activeId]: clearedSelf,
      },
      logs,
    };
  }

  if (state.phase === 'BLOCK') {
    // Official rule: Block only confirms on success (Defense Point >= Offense Point); otherwise declare LOST!
    if (!powers.isStuffBlock) return state;

    const sideCards = [
      ...activePlayer.court.block[1],
      ...activePlayer.court.block[2],
    ];
    const updatedBlocker: PlayerState = {
      ...activePlayer,
      court: clearAliasesOnCourt({
        ...activePlayer.court,
        block: [activePlayer.court.block[0], [], []],
      }),
      dropArea: [...activePlayer.dropArea, ...sideCards],
    };

    const nextPendingDebuffs = {
      ...state.pendingDebuffs,
      [activeId]: emptyPendingDebuffs(),
      [oppId]: {
        ...state.pendingDebuffs[oppId],
        millOnNonDrawAdd: Math.max(
          state.pendingDebuffs[oppId].millOnNonDrawAdd,
          state.modifiers.opponentNextMillOnNonDrawAdd
        ),
      },
    };

    const counterPower = state.modifiers.stuffedOverride ?? 0;
    const oppDraw = drawFromDeck(oppPlayer, TURN_DRAW_COUNT, rng);

    const logs = appendLog(
      state.logs,
      createLog(
        state.setNumber,
        'BLOCK',
        activeId,
        `BLOQUEIO BEM-SUCEDIDO! ${activePlayer.name} parou o ataque (${powers.blockPower} vs ${state.incomingOffense})${sideCards.length > 0 ? ` — ${sideCards.length} lateral(is) enviado(s) ao Descarte` : ''}. Poder devolvido = ${counterPower}! ${oppPlayer.name} comprou ${oppDraw.drawn.length} na Draw Phase e entra em RECEPÇÃO.`
      )
    );

    return {
      ...state,
      phase: 'RECEIVE',
      activePlayer: oppId,
      rallyCount: state.rallyCount + 1,
      incomingOffense: counterPower,
      incomingSource: 'BLOCK_STUFF',
      playedCharacterThisPhase: false,
      volley: emptyVolley(),
      modifiers: emptyModifiers(),
      pendingDebuffs: nextPendingDebuffs,
      players: {
        ...state.players,
        [activeId]: updatedBlocker,
        [oppId]: oppDraw.player,
      },
      logs,
    };
  }

  return state;
}

export function concedePoint(
  state: GameState,
  loserId: PlayerId,
  reason = 'não conseguiu devolver a bola',
  rng: RandomIntFn = defaultRandomInt
): GameState {
  if (
    state.phase === 'MULLIGAN' ||
    state.phase === 'SETUP' ||
    state.phase === 'GAME_OVER'
  ) {
    return state;
  }

  const winnerId = getOpponent(loserId);
  const loser = state.players[loserId];
  const winner = state.players[winnerId];

  const newWinnerSets = winner.setsWon + 1;

  const loserHadEmptyScoreArea = loser.scoreArea.length === 0;
  let scoreCardTaken = false;
  let nextLoserScoreArea = [...loser.scoreArea];
  let nextLoserHand = [...loser.hand];
  if (nextLoserScoreArea.length > 0) {
    const taken = nextLoserScoreArea.shift()!;
    nextLoserHand = [...nextLoserHand, taken];
    scoreCardTaken = true;
  }

  const prepareForNextSet = (
    p: PlayerState,
    customHand?: CardInstance[],
    customScore?: CardInstance[],
    setsWonOverride?: number
  ): PlayerState => {
    const sideBlockers = [...p.court.block[1], ...p.court.block[2]];
    const prepared: PlayerState = {
      ...p,
      hand: customHand ?? p.hand,
      scoreArea: customScore ?? p.scoreArea,
      setsWon: setsWonOverride ?? p.setsWon,
      dropArea: [...p.dropArea, ...sideBlockers],
      court: clearAliasesOnCourt({
        ...p.court,
        block: [p.court.block[0], [], []],
      }),
    };
    const needDraw = Math.max(0, STARTING_HAND_SIZE - prepared.hand.length);
    return needDraw > 0
      ? drawFromDeck(prepared, needDraw, rng).player
      : prepared;
  };

  // Official Vobaca BREAK defeat rule: ONLY losing a set with 0 cards in Score Area ends the match!
  if (loserHadEmptyScoreArea || newWinnerSets >= SETS_TO_WIN) {
    const finalWinner: PlayerState = {
      ...winner,
      setsWon: newWinnerSets,
    };
    const finalLoser: PlayerState = {
      ...loser,
      hand: nextLoserHand,
      scoreArea: nextLoserScoreArea,
    };

    const logs = appendLog(
      state.logs,
      createLog(
        state.setNumber,
        'GAME_OVER',
        winnerId,
        `FIM DE JOGO! ${loser.name} ${reason}. ${winner.name} vence a partida por ${newWinnerSets}–${loser.setsWon}!`
      )
    );

    return {
      ...state,
      phase: 'GAME_OVER',
      winner: winnerId,
      actionQueue: [],
      pendingPrompt: null,
      lastUnmappedCard: null,
      players: {
        ...state.players,
        [winnerId]: finalWinner,
        [loserId]: finalLoser,
      },
      lastInterval: {
        setNumber: state.setNumber,
        winner: winnerId,
        loser: loserId,
        reason,
        scoreCardTaken,
        p1SetsWon: winnerId === 'p1' ? newWinnerSets : loser.setsWon,
        p2SetsWon: winnerId === 'p2' ? newWinnerSets : loser.setsWon,
      },
      logs,
    };
  }

  const nextWinner = prepareForNextSet(
    winner,
    undefined,
    undefined,
    newWinnerSets
  );
  const nextLoser = prepareForNextSet(
    loser,
    nextLoserHand,
    nextLoserScoreArea,
    loser.setsWon
  );

  const nextSetNumber = state.setNumber + 1;
  const logs = appendLog(
    state.logs,
    createLog(
      state.setNumber,
      'INTERVAL',
      winnerId,
      `SET ${state.setNumber} PERDIDO por ${loser.name} (${reason}). ${winner.name} lidera ${newWinnerSets}–${loser.setsWon}! Intervalo: ${loser.name} pegou 1 carta do Placar, ambos compraram até 6. ${winner.name} saca no Set ${nextSetNumber}!`
    )
  );

  return {
    ...state,
    phase: 'SERVE',
    setNumber: nextSetNumber,
    rallyCount: 1,
    activePlayer: winnerId,
    servingPlayer: winnerId,
    incomingOffense: 0,
    incomingSource: null,
    playedCharacterThisPhase: false,
    volley: emptyVolley(),
    modifiers: emptyModifiers(),
    pendingDebuffs: {
      p1: emptyPendingDebuffs(),
      p2: emptyPendingDebuffs(),
    },
    players: {
      ...state.players,
      [winnerId]: nextWinner,
      [loserId]: nextLoser,
    },
    actionQueue: [],
    pendingPrompt: null,
    lastUnmappedCard: null,
    lastInterval: {
      setNumber: state.setNumber,
      winner: winnerId,
      loser: loserId,
      reason,
      scoreCardTaken,
      p1SetsWon: winnerId === 'p1' ? newWinnerSets : loser.setsWon,
      p2SetsWon: winnerId === 'p2' ? newWinnerSets : loser.setsWon,
    },
    logs,
  };
}

/** Immediate match forfeit (Online "Desistir" or W.O. after disconnect grace timeout) */
export function forfeitMatch(
  state: GameState,
  loserId: PlayerId,
  reason = 'desistiu da partida'
): GameState {
  if (state.phase === 'GAME_OVER') return state;
  const winnerId = getOpponent(loserId);
  const loser = state.players[loserId];
  const winner = state.players[winnerId];
  const finalWinnerSets = Math.max(SETS_TO_WIN, winner.setsWon);

  const logs = appendLog(
    state.logs,
    createLog(
      state.setNumber,
      'GAME_OVER',
      winnerId,
      `VITÓRIA POR W.O.! ${loser.name} ${reason}. ${winner.name} vence a partida!`
    )
  );

  return {
    ...state,
    phase: 'GAME_OVER',
    winner: winnerId,
    actionQueue: [],
    pendingPrompt: null,
    lastUnmappedCard: null,
    players: {
      ...state.players,
      [winnerId]: { ...winner, setsWon: finalWinnerSets },
    },
    lastInterval: {
      setNumber: state.setNumber,
      winner: winnerId,
      loser: loserId,
      reason,
      scoreCardTaken: false,
      p1SetsWon: winnerId === 'p1' ? finalWinnerSets : loser.setsWon,
      p2SetsWon: winnerId === 'p2' ? finalWinnerSets : loser.setsWon,
    },
    logs,
  };
}

export function hasAnyLegalPlay(state: GameState, playerId: PlayerId): boolean {
  if (state.activePlayer !== playerId) return false;
  if (state.pendingPrompt !== null || state.opponentPendingPrompt) return true;
  if (state.phase === 'DEFENSE_CHOICE') return true;
  const player = state.players[playerId];
  const powers = computeLivePowers(state);
  if (powers.canConfirmPhase) return true;
  return player.hand.some(
    (inst) => getCardPlayability(state, playerId, inst).playable
  );
}
