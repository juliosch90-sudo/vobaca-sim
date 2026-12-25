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
  cardHasEventPhaseTag,
  getDualNameOptions,
  getHandSkillPhases,
  handSkillBackAttacks,
  handSkillPutsSelfInEventArea,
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
    preventParamReduction: false,
    receiveCharEnterBonus: 0,
    receiveCharEnterFilter: undefined,
    tossCharEnterBonus: 0,
    banReceiveCharNames: [],
    backAttackBonus: 0,
    attackEnteredBySkill: false,
    namedAttackBuffs: {},
    drawOnOwnEventDropCardNo: null,
    opponentNextAttackPenalty: 0,
    opponentNextTossPenalty: 0,
    opponentNextReceivePenalty: 0,
    opponentNextBlockPenalty: 0,
    opponentNextHighRcvPenalty: 0,
    opponentNextCenterBlockerPenalty: 0,
    opponentNextNoAbilityReceivePenalty: 0,
    opponentNextSetterTossOverride: null,
    opponentNextSetterTossPenalty: 0,
    opponentNextLiberoReceivePenalty: 0,
    opponentNextMaxBlockers: null,
    opponentNextCannotBlock: false,
    opponentNextMinBlockRequired: null,
    opponentNextMaxOrigReceiveAllowed: null,
    opponentNextSkipDrawPhase: false,
    opponentNextSilenceReceiveAndSet: false,
    opponentNextSilenceReceiveOnly: false,
    opponentNextSilenceAttackEvents: false,
    opponentNextSilenceBlockEvents: false,
    opponentNextSilenceBlockers: false,
    opponentNextSilenceCenterBlocker: false,
    opponentNextZeroCenterBlockerBlock: false,
    opponentNextSilenceHandReceive: false,
    opponentNextNullifyStuffed: false,
    opponentNextNullifyDeflection: false,
    opponentNextOffenseProtected: false,
    opponentNextBlockOutMaxOrigBlock: null,
    opponentNextDrawOnHighBlocker: false,
    opponentNextBanAttackMBFromHand: false,
    opponentNextBanBlockMBFromHand: false,
    opponentNextBanSetterInSet: false,
    opponentNextBanNonDrawHandAdd: false,
    opponentNextDiscardOnNonDrawAdd: false,
    opponentNextOppDrawOnNonDrawAdd: false,
    opponentNextOppDrawOnAnyHandAdd: false,
    opponentNextDropFirstSideBlocker: false,
    opponentNextOnLostDrawTo7: false,
    opponentNextOnLostPutKarasunoGuts: false,
    opponentNextOnLostRecycle: null,
    opponentNextMillOnNonDrawAdd: 0,
  };
}

export function emptyPendingDebuffs(): PlayerPendingDebuffs {
  return {
    attackPenalty: 0,
    tossPenalty: 0,
    receivePenalty: 0,
    blockPenalty: 0,
    highRcvPenalty: 0,
    centerBlockerPenalty: 0,
    noAbilityReceivePenalty: 0,
    setterTossOverride: null,
    setterTossPenalty: 0,
    liberoReceivePenalty: 0,
    maxBlockers: null,
    cannotBlock: false,
    minBlockRequired: null,
    maxOrigReceiveAllowed: null,
    skipDrawPhase: false,
    silenceReceiveAndSet: false,
    silenceReceiveOnly: false,
    silenceAttackEvents: false,
    silenceBlockEvents: false,
    silenceBlockers: false,
    silenceCenterBlocker: false,
    zeroCenterBlockerBlock: false,
    silenceHandReceive: false,
    nullifyStuffed: false,
    nullifyDeflection: false,
    offenseProtected: false,
    blockOutMaxOrigBlock: null,
    drawOnHighBlocker: false,
    banAttackMBFromHand: false,
    banBlockMBFromHand: false,
    banSetterInSet: false,
    banNonDrawHandAdd: false,
    discardOnNonDrawAdd: false,
    oppDrawOnNonDrawAdd: false,
    oppDrawOnAnyHandAdd: false,
    dropFirstSideBlocker: false,
    onLostDrawTo7: false,
    onLostPutKarasunoGuts: false,
    onLostRecycle: null,
    millOnNonDrawAdd: 0,
  };
}

function mergeNextTurnDebuffs(
  existing: PlayerPendingDebuffs,
  mods: PhasePowerModifiers
): PlayerPendingDebuffs {
  return {
    attackPenalty: existing.attackPenalty + mods.opponentNextAttackPenalty,
    tossPenalty: existing.tossPenalty + mods.opponentNextTossPenalty,
    receivePenalty: existing.receivePenalty + mods.opponentNextReceivePenalty,
    blockPenalty:
      (existing.blockPenalty ?? 0) + (mods.opponentNextBlockPenalty ?? 0),
    highRcvPenalty:
      (existing.highRcvPenalty ?? 0) + (mods.opponentNextHighRcvPenalty ?? 0),
    centerBlockerPenalty:
      (existing.centerBlockerPenalty ?? 0) +
      (mods.opponentNextCenterBlockerPenalty ?? 0),
    setterTossOverride:
      mods.opponentNextSetterTossOverride ?? existing.setterTossOverride ?? null,
    setterTossPenalty:
      (existing.setterTossPenalty ?? 0) +
      (mods.opponentNextSetterTossPenalty ?? 0),
    liberoReceivePenalty:
      (existing.liberoReceivePenalty ?? 0) +
      (mods.opponentNextLiberoReceivePenalty ?? 0),
    maxBlockers: mods.opponentNextMaxBlockers ?? existing.maxBlockers,
    cannotBlock: mods.opponentNextCannotBlock || existing.cannotBlock,
    minBlockRequired:
      mods.opponentNextMinBlockRequired ?? existing.minBlockRequired,
    maxOrigReceiveAllowed:
      mods.opponentNextMaxOrigReceiveAllowed ??
      existing.maxOrigReceiveAllowed ??
      null,
    skipDrawPhase:
      Boolean(mods.opponentNextSkipDrawPhase) || Boolean(existing.skipDrawPhase),
    silenceReceiveAndSet:
      mods.opponentNextSilenceReceiveAndSet || existing.silenceReceiveAndSet,
    silenceAttackEvents:
      Boolean(mods.opponentNextSilenceAttackEvents) ||
      Boolean(existing.silenceAttackEvents),
    silenceBlockers:
      Boolean(mods.opponentNextSilenceBlockers) ||
      Boolean(existing.silenceBlockers),
    silenceCenterBlocker:
      Boolean(mods.opponentNextSilenceCenterBlocker) ||
      Boolean(existing.silenceCenterBlocker),
    silenceHandReceive:
      Boolean(mods.opponentNextSilenceHandReceive) ||
      Boolean(existing.silenceHandReceive),
    nullifyStuffed:
      Boolean(mods.opponentNextNullifyStuffed) ||
      Boolean(existing.nullifyStuffed),
    nullifyDeflection:
      Boolean(mods.opponentNextNullifyDeflection) ||
      Boolean(existing.nullifyDeflection),
    offenseProtected:
      Boolean(mods.opponentNextOffenseProtected) ||
      Boolean(existing.offenseProtected),
    blockOutMaxOrigBlock:
      mods.opponentNextBlockOutMaxOrigBlock ??
      existing.blockOutMaxOrigBlock ??
      null,
    drawOnHighBlocker:
      Boolean(mods.opponentNextDrawOnHighBlocker) ||
      Boolean(existing.drawOnHighBlocker),
    onLostRecycle:
      mods.opponentNextOnLostRecycle ?? existing.onLostRecycle ?? null,
    noAbilityReceivePenalty:
      (existing.noAbilityReceivePenalty ?? 0) +
      (mods.opponentNextNoAbilityReceivePenalty ?? 0),
    silenceReceiveOnly:
      Boolean(mods.opponentNextSilenceReceiveOnly) ||
      Boolean(existing.silenceReceiveOnly),
    silenceBlockEvents:
      Boolean(mods.opponentNextSilenceBlockEvents) ||
      Boolean(existing.silenceBlockEvents),
    zeroCenterBlockerBlock:
      Boolean(mods.opponentNextZeroCenterBlockerBlock) ||
      Boolean(existing.zeroCenterBlockerBlock),
    banAttackMBFromHand:
      Boolean(mods.opponentNextBanAttackMBFromHand) ||
      Boolean(existing.banAttackMBFromHand),
    banBlockMBFromHand:
      Boolean(mods.opponentNextBanBlockMBFromHand) ||
      Boolean(existing.banBlockMBFromHand),
    banSetterInSet:
      Boolean(mods.opponentNextBanSetterInSet) ||
      Boolean(existing.banSetterInSet),
    banNonDrawHandAdd:
      Boolean(mods.opponentNextBanNonDrawHandAdd) ||
      Boolean(existing.banNonDrawHandAdd),
    discardOnNonDrawAdd:
      Boolean(mods.opponentNextDiscardOnNonDrawAdd) ||
      Boolean(existing.discardOnNonDrawAdd),
    oppDrawOnNonDrawAdd:
      Boolean(mods.opponentNextOppDrawOnNonDrawAdd) ||
      Boolean(existing.oppDrawOnNonDrawAdd),
    oppDrawOnAnyHandAdd:
      Boolean(mods.opponentNextOppDrawOnAnyHandAdd) ||
      Boolean(existing.oppDrawOnAnyHandAdd),
    dropFirstSideBlocker:
      Boolean(mods.opponentNextDropFirstSideBlocker) ||
      Boolean(existing.dropFirstSideBlocker),
    onLostDrawTo7:
      Boolean(mods.opponentNextOnLostDrawTo7) ||
      Boolean(existing.onLostDrawTo7),
    onLostPutKarasunoGuts:
      Boolean(mods.opponentNextOnLostPutKarasunoGuts) ||
      Boolean(existing.onLostPutKarasunoGuts),
    millOnNonDrawAdd: Math.max(
      existing.millOnNonDrawAdd,
      mods.opponentNextMillOnNonDrawAdd
    ),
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

  const protect = Boolean(state.modifiers.preventParamReduction);

  const rawServeBase =
    serveTop && !isZeroed(serveTop) ? (serveTop.card.stats.serve ?? 0) : 0;
  const serveDelta = protect
    ? Math.max(0, state.modifiers.serveBuff)
    : state.modifiers.serveBuff;
  const servePower = serveTop
    ? state.modifiers.statOverrides.serve !== undefined
      ? state.modifiers.statOverrides.serve
      : rawServeBase + serveDelta
    : 0;

  const rawReceiveBase =
    receiveTop && !isZeroed(receiveTop) ? (receiveTop.card.stats.receive ?? 0) : 0;
  const isReceiveLi =
    receiveTop !== null &&
    (receiveTop.card.position ?? '').toLowerCase().includes('li');
  const isHighOrigReceive =
    receiveTop !== null && (receiveTop.card.stats.receive ?? 0) >= 5;
  const rawRcvPen =
    debuff.receivePenalty +
    (isReceiveLi ? (debuff.liberoReceivePenalty ?? 0) : 0) +
    (isHighOrigReceive ? (debuff.highRcvPenalty ?? 0) : 0);
  const effectiveRcvPen = protect ? 0 : rawRcvPen;
  const receiveDelta = protect
    ? Math.max(0, state.modifiers.receiveBuff)
    : state.modifiers.receiveBuff;
  const receivePower = receiveTop
    ? state.modifiers.statOverrides.receive !== undefined
      ? state.modifiers.statOverrides.receive
      : rawReceiveBase + receiveDelta - effectiveRcvPen
    : 0;

  const rawTossBase =
    tossTop && !isZeroed(tossTop) ? (tossTop.card.stats.toss ?? 0) : 0;
  const isTossSetter =
    tossTop !== null &&
    (tossTop.card.position ?? '')
      .split(/[\s,/]+/)
      .some((p) => p.trim().toLowerCase() === 's');
  const tossBaseEffective =
    isTossSetter &&
    debuff.setterTossOverride !== undefined &&
    debuff.setterTossOverride !== null
      ? debuff.setterTossOverride
      : rawTossBase;
  const rawTossPen =
    debuff.tossPenalty + (isTossSetter ? (debuff.setterTossPenalty ?? 0) : 0);
  const effectiveTossPen = protect ? 0 : rawTossPen;
  const tossDelta = protect
    ? Math.max(0, state.modifiers.tossBuff)
    : state.modifiers.tossBuff;
  const tossPower = tossTop
    ? state.modifiers.statOverrides.toss !== undefined
      ? state.modifiers.statOverrides.toss
      : tossBaseEffective + tossDelta - effectiveTossPen
    : 0;

  const rawAttackBase =
    attackTop && !isZeroed(attackTop) ? (attackTop.card.stats.attack ?? 0) : 0;
  const effectiveAtkPen = protect ? 0 : debuff.attackPenalty;
  const attackDelta = protect
    ? Math.max(0, state.modifiers.attackBuff)
    : state.modifiers.attackBuff;
  const attackPower = attackTop
    ? state.modifiers.statOverrides.attack !== undefined
      ? state.modifiers.statOverrides.attack
      : rawAttackBase + attackDelta - effectiveAtkPen
    : 0;

  const activeBlockCards = state.volley.activeBlockSlots
    .map((idx) => topCard(active.court.block[idx]))
    .filter((c): c is CardInstance => c !== null);

  const hasCenterBlockerActive = state.volley.activeBlockSlots.includes(0);
  const centerPen =
    hasCenterBlockerActive && !protect ? (debuff.centerBlockerPenalty ?? 0) : 0;
  const allBlockerPen =
    !protect && (debuff.blockPenalty ?? 0) > 0
      ? (debuff.blockPenalty ?? 0) * activeBlockCards.length
      : 0;

  const baseBlockSum = state.volley.activeBlockSlots.reduce((sum, idx) => {
    const inst = topCard(active.court.block[idx]);
    if (!inst || isZeroed(inst)) return sum;
    if (idx === 0 && debuff.zeroCenterBlockerBlock && !protect) return sum;
    return sum + (inst.card.stats.block ?? 0);
  }, 0);
  const blockDelta = protect
    ? Math.max(0, state.modifiers.blockBuff)
    : state.modifiers.blockBuff;
  const blockPower =
    activeBlockCards.length > 0
      ? state.modifiers.statOverrides.block !== undefined
        ? state.modifiers.statOverrides.block
        : baseBlockSum + blockDelta - centerPen - allBlockerPen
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
  // Only leading timing tags at the start of skillText define playable phase windows
  // (avoids matching in-body references like "playable only with [Attack]" on HV-P03-086)
  const leadingHeader = card.skillText.match(/^(?:\s*\[[^\]]+\])+/)?.[0] ?? '';
  const tags = leadingHeader.match(/\[[^\]]+\]/g) ?? [];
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

    if (
      state.pendingDebuffs[playerId].silenceBlockEvents &&
      timings.includes('block')
    ) {
      return {
        playable: false,
        reason: 'Efeito adversário impede Eventos [Block] neste turno',
      };
    }

    if (
      state.pendingDebuffs[playerId].silenceAttackEvents &&
      (timings.includes('set') || timings.includes('toss') || timings.includes('attack'))
    ) {
      return {
        playable: false,
        reason: 'Efeito adversário impede Eventos [Set]/[Attack] neste turno',
      };
    }

    return {
      playable: true,
      hint: 'event',
      reason: 'Carta Event jogável nesta fase',
    };
  }

  const handPhases = getHandSkillPhases(card);
  const parsedForHandCheck = handPhases.length > 0 ? parseCardSkill(card) : null;
  const handOnceUsed = Boolean(
    parsedForHandCheck?.oncePerTurnKey &&
      (state.modifiers.oncePerTurnUsed ?? []).includes(
        parsedForHandCheck.oncePerTurnKey
      )
  );
  const backAttackHandLegal = (() => {
    if (!handSkillBackAttacks(card)) return true;
    const curAtk = topCard(player.court.attack);
    const curAtkSchool = `${curAtk?.card.school ?? ''} ${curAtk?.card.affiliation ?? ''}`.toLowerCase();
    return (
      curAtk !== null &&
      curAtkSchool.includes('nekoma') &&
      curAtk.card.stats.attack === 3 &&
      getZoneGutsCount(player.court, 'attack') >= 3
    );
  })();
  const canUseHandSkillNow =
    !handOnceUsed &&
    ((state.phase === 'RECEIVE' &&
      handPhases.includes('RECEIVE') &&
      !state.pendingDebuffs[playerId].silenceHandReceive) ||
      (state.phase === 'ATTACK' &&
        handPhases.includes('ATTACK') &&
        backAttackHandLegal) ||
      (state.phase === 'BLOCK' &&
        state.incomingSource === 'ATTACK' &&
        handPhases.includes('BLOCK')));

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
    if (
      state.pendingDebuffs[playerId].maxOrigReceiveAllowed !== undefined &&
      state.pendingDebuffs[playerId].maxOrigReceiveAllowed !== null &&
      card.stats.receive > state.pendingDebuffs[playerId].maxOrigReceiveAllowed!
    ) {
      if (canUseHandSkillNow) {
        return {
          playable: true,
          hint: 'event',
          reason: `Habilidade [Receive Phase][Hand] disponível`,
        };
      }
      return {
        playable: false,
        reason: `Efeito adversário impede Recebedor com RCV original > ${state.pendingDebuffs[playerId].maxOrigReceiveAllowed}`,
      };
    }
    if (
      (state.modifiers.banReceiveCharNames ?? []).some(
        (n) => n.toLowerCase() === card.name.toLowerCase()
      )
    ) {
      return {
        playable: false,
        reason: `Efeito ativo impede "${card.name}" na Área de Recepção neste turno`,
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
    if (
      state.pendingDebuffs[playerId].banSetterInSet &&
      (card.position ?? '').split(/[\s,/]+/).some((p) => p.trim().toLowerCase() === 's')
    ) {
      return {
        playable: false,
        reason: 'Efeito adversário impede jogar personagem S no Levantamento neste turno',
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
    if (state.playedCharacterThisPhase || card.stats.attack === null) {
      if (canUseHandSkillNow) {
        return {
          playable: true,
          hint: 'event',
          reason: 'Habilidade [Attack Phase][Hand] disponível',
        };
      }
      return {
        playable: false,
        reason: state.playedCharacterThisPhase
          ? 'Atacante já posicionado nesta fase'
          : 'Sem atributo de Ataque (ATK)',
      };
    }
    if (isNameBlocked([state.volley.tossCharacterName])) {
      if (canUseHandSkillNow) {
        return {
          playable: true,
          hint: 'event',
          reason: 'Habilidade [Attack Phase][Hand] disponível',
        };
      }
      return {
        playable: false,
        reason: `Regra oficial: não pode repetir "${card.name}" de Levantamento → Ataque`,
      };
    }
    if (
      state.pendingDebuffs[playerId].banAttackMBFromHand &&
      (card.position ?? '').split(/[\s,/]+/).some((p) => p.trim().toLowerCase() === 'mb')
    ) {
      return {
        playable: false,
        reason: 'Efeito adversário impede jogar personagem MB da mão no Ataque neste turno',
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
      isNameBlocked(activeBlockerNames) ||
      Boolean(
        state.pendingDebuffs[playerId].banBlockMBFromHand &&
          (card.position ?? '')
            .split(/[\s,/]+/)
            .some((p) => p.trim().toLowerCase() === 'mb')
      );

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

    let afterEvent = stateAfterPlay;
    if (
      state.pendingDebuffs[playerId].silenceAttackEvents &&
      cardHasEventPhaseTag(instance.card, 'attack')
    ) {
      afterEvent = {
        ...afterEvent,
        logs: appendLog(
          afterEvent.logs,
          createLog(
            state.setNumber,
            state.phase,
            playerId,
            `[Skill] Habilidade de ${instance.card.name} anulada (efeito adversário contra Eventos [Attack]).`
          )
        ),
      };
    } else {
      afterEvent = enqueueTriggerEffects(
        afterEvent,
        playerId,
        instance.card,
        phaseTrigger,
        fallbackZone,
        rng
      );
    }

    // Reactive court triggers on Event played from hand:
    if (state.phase === 'SERVE') {
      const srvTop = topCard(afterEvent.players[playerId].court.serve);
      const evSchool = (instance.card.school ?? '').toLowerCase();
      if (
        srvTop &&
        (srvTop.card.baseId ?? srvTop.card.cardNo) === 'HV-P03-039' &&
        evSchool.includes('inarizaki')
      ) {
        afterEvent = enqueueTriggerEffects(
          afterEvent,
          playerId,
          srvTop.card,
          'ON_SERVE',
          'serve',
          rng
        );
      }
    }
    if (state.phase === 'ATTACK') {
      const tossTop = topCard(afterEvent.players[playerId].court.toss);
      if (
        tossTop &&
        (tossTop.card.baseId ?? tossTop.card.cardNo) === 'HV-P03-047'
      ) {
        const currentToss = computeLivePowers(afterEvent).tossPower;
        if (currentToss < 3) {
          afterEvent = {
            ...afterEvent,
            modifiers: {
              ...afterEvent.modifiers,
              tossBuff: afterEvent.modifiers.tossBuff + 1,
            },
            logs: appendLog(
              afterEvent.logs,
              createLog(
                afterEvent.setNumber,
                afterEvent.phase,
                playerId,
                `[Efeito] ${tossTop.card.name} (HV-P03-047): +1 SET ao jogar Evento na Fase de Ataque (teto < 4).`
              )
            ),
          };
        }
      }
      // Reactive EN trigger: HV-P02-007-EN Ryunosuke Tanaka when ULTRA-SHARP CUT SHOT! is played while in Attack Area
      if (instance.card.name.toUpperCase() === 'ULTRA-SHARP CUT SHOT!') {
        const atkTopEv = topCard(afterEvent.players[playerId].court.attack);
        if (atkTopEv && atkTopEv.card.cardNo === 'HV-P02-007-EN') {
          afterEvent = enqueueTriggerEffects(
            afterEvent,
            playerId,
            atkTopEv.card,
            'ON_ATTACK',
            'attack',
            rng
          );
        }
      }
    }
    return afterEvent;
  }

  // Handle [Receive Phase][Hand] / [Draw Phase][Hand] / [Attack Phase][Hand] / [Block Phase][Hand] character abilities!
  const handPhases = getHandSkillPhases(instance.card);
  const handSkillApplies =
    (state.phase === 'RECEIVE' &&
      handPhases.includes('RECEIVE') &&
      !state.pendingDebuffs[playerId].silenceHandReceive) ||
    (state.phase === 'ATTACK' && handPhases.includes('ATTACK')) ||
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
      (state.phase === 'ATTACK' &&
        !state.playedCharacterThisPhase &&
        instance.card.stats.attack !== null &&
        instance.card.name !== state.volley.tossCharacterName) ||
      (state.phase === 'BLOCK' &&
        powersNow.activeBlockerCount < powersNow.maxBlockersAllowed &&
        instance.card.stats.block !== null &&
        !activeBlkNames.includes(instance.card.name));

    const parsedHand = parseCardSkill(instance.card);
    const goesToEventArea = handSkillPutsSelfInEventArea(instance.card);
    const isBackAttackHand = handSkillBackAttacks(instance.card);
    const handFallbackZone: GutsZoneKey =
      state.phase === 'BLOCK'
        ? 'block0'
        : state.phase === 'ATTACK'
          ? 'attack'
          : 'receive';

    if (isBackAttackHand) {
      // HV-PR-082 Taketora Yamamoto: [Attack Phase][Hand] pays 3 Guts from Attack Area (does NOT discard self!) and enters Attack via [Back Attack (5)]
      const curAtkTop = topCard(player.court.attack);
      const curAtkSchool = `${curAtkTop?.card.school ?? ''} ${curAtkTop?.card.affiliation ?? ''}`.toLowerCase();
      const canBackAttack =
        curAtkTop !== null &&
        curAtkSchool.includes('nekoma') &&
        curAtkTop.card.stats.attack === 3 &&
        getZoneGutsCount(player.court, 'attack') >= 3;
      if (canBackAttack) {
        if (!canAlsoEnterCourt) {
          return enqueueDirectAction(
            state,
            playerId,
            instance.card,
            {
              type: 'CHOOSE_OPTION',
              promptTitle: `${instance.card.name} — [Back Attack (5)] da Mão?`,
              promptDescription:
                'Pague 3 Guts da Área de Ataque para entrar Taketora Yamamoto como [Back Attack (5)].',
              options: [
                {
                  id: 'back_attack_hand',
                  label: 'Pagar 3 Guts do Ataque → [Back Attack (5)]',
                  requiresGuts: { count: 3, zones: ['attack'] },
                  actions: [
                    { type: 'PAY_GUTS', count: 3, zones: ['attack'] },
                    {
                      type: 'BACK_ATTACK',
                      fromZone: 'hand',
                      power: 5,
                      cardUid: instance.uid,
                    },
                  ],
                },
                { id: 'skip', label: 'Não ativar', actions: [] },
              ],
            },
            'attack',
            rng
          );
        }
        return enqueueDirectAction(
          state,
          playerId,
          instance.card,
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${instance.card.name} — Como jogar esta carta?`,
            promptDescription:
              'Jogue normalmente na Área de Ataque OU use [Attack Phase][Hand] pagando 3 Guts do Ataque.',
            options: [
              {
                id: 'back_attack_hand',
                label: 'Usar [Hand] (3 Guts ATK → Back Attack 5)',
                description: 'Paga 3 Guts do Ataque e entra com ATK 5.',
                requiresGuts: { count: 3, zones: ['attack'] },
                actions: [
                  { type: 'PAY_GUTS', count: 3, zones: ['attack'] },
                  {
                    type: 'BACK_ATTACK',
                    fromZone: 'hand',
                    power: 5,
                    cardUid: instance.uid,
                  },
                ],
              },
              {
                id: 'enter_court',
                label: `Jogar em Quadra (ATK ${instance.card.stats.attack})`,
                description: 'Posiciona este personagem na Área de Ataque.',
                actions: [{ type: 'ENTER_COURT_FROM_HAND', cardUid: instance.uid }],
              },
            ],
          },
          'attack',
          rng
        );
      }
      if (!canAlsoEnterCourt) return state;
      // Otherwise (!canBackAttack && canAlsoEnterCourt): fall through to normal Attack court entry!
    } else if (!canAlsoEnterCourt) {
      if (
        parsedHand.oncePerTurnKey &&
        (state.modifiers.oncePerTurnUsed ?? []).includes(
          parsedHand.oncePerTurnKey
        )
      ) {
        return state;
      }
      const nextPlayerAfterHand: PlayerState = goesToEventArea
        ? {
            ...updatedPlayer,
            eventArea: [...updatedPlayer.eventArea, instance],
          }
        : {
            ...updatedPlayer,
            dropArea: [...updatedPlayer.dropArea, instance],
          };
      const handLogs = appendLog(
        logs,
        createLog(
          state.setNumber,
          state.phase,
          playerId,
          goesToEventArea
            ? `[Hand] ${player.name} colocou ${instance.card.name} da mão na Área de Eventos para ativar sua habilidade.`
            : `[Hand] ${player.name} descartou ${instance.card.name} da mão para ativar sua habilidade.`
        )
      );
      return enqueueTriggerEffects(
        {
          ...state,
          players: { ...state.players, [playerId]: nextPlayerAfterHand },
          logs: handLogs,
        },
        playerId,
        instance.card,
        'ON_PLAY',
        handFallbackZone,
        rng
      );
    } else if (!isBackAttackHand) {
      const costAction = goesToEventArea
        ? ({ type: 'MOVE_SELF_HAND_TO_EVENT_AREA', cardUid: instance.uid } as const)
        : ({ type: 'DISCARD_SELF_FROM_HAND', cardUid: instance.uid } as const);
      return enqueueDirectAction(
        state,
        playerId,
        instance.card,
        {
          type: 'CHOOSE_OPTION',
          promptTitle: `${instance.card.name} — Como jogar esta carta?`,
          promptDescription: goesToEventArea
            ? 'Você pode posicionar este personagem em quadra OU colocá-lo da mão na Área de Eventos para usar sua habilidade [Hand].'
            : 'Você pode posicionar este personagem em quadra OU descartá-lo da mão para usar sua habilidade [Hand].',
          options: [
            {
              id: 'use_hand_skill',
              label: goesToEventArea
                ? 'Usar Habilidade [Hand] (Colocar na Área de Eventos)'
                : 'Usar Habilidade [Hand] (Descartar da mão)',
              description: parsedHand.summary,
              actions: [costAction, ...parsedHand.actions],
            },
            {
              id: 'enter_court',
              label: `Jogar em Quadra (${
                state.phase === 'BLOCK'
                  ? `BLK ${instance.card.stats.block}`
                  : state.phase === 'ATTACK'
                    ? `ATK ${instance.card.stats.attack}`
                    : `RCV ${instance.card.stats.receive}`
              })`,
              description: 'Posiciona este personagem na área da quadra.',
              actions: [{ type: 'ENTER_COURT_FROM_HAND', cardUid: instance.uid }],
            },
          ],
        },
        handFallbackZone,
        rng
      );
    }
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

  const previousInZone =
    state.phase === 'SERVE'
      ? topCard(updatedPlayer.court.serve)
      : state.phase === 'RECEIVE'
        ? topCard(updatedPlayer.court.receive)
        : state.phase === 'TOSS'
          ? topCard(updatedPlayer.court.toss)
          : state.phase === 'ATTACK'
            ? topCard(updatedPlayer.court.attack)
            : null;

  updatedPlayer = { ...updatedPlayer, court };

  let nextModsAfterPlace = state.modifiers;
  if (
    trigger === 'ON_RECEIVE' &&
    (nextModsAfterPlace.receiveCharEnterBonus ?? 0) > 0
  ) {
    const flt = nextModsAfterPlace.receiveCharEnterFilter;
    const matchFlt =
      !flt ||
      ((!flt.school ||
        (instance.card.school ?? '').toLowerCase().includes(flt.school.toLowerCase()) ||
        (instance.card.affiliation ?? '').toLowerCase().includes(flt.school.toLowerCase())) &&
        (!flt.years ||
          flt.years.some((y) =>
            (instance.card.affiliation ?? '').toLowerCase().includes(y.toLowerCase())
          )));
    if (matchFlt) {
      nextModsAfterPlace = {
        ...nextModsAfterPlace,
        receiveBuff:
          nextModsAfterPlace.receiveBuff +
          (nextModsAfterPlace.receiveCharEnterBonus ?? 0),
      };
    }
  }
  if (
    trigger === 'ON_TOSS' &&
    (nextModsAfterPlace.tossCharEnterBonus ?? 0) > 0
  ) {
    nextModsAfterPlace = {
      ...nextModsAfterPlace,
      tossBuff:
        nextModsAfterPlace.tossBuff +
        (nextModsAfterPlace.tossCharEnterBonus ?? 0),
    };
  }
  if (trigger === 'ON_ATTACK' && nextModsAfterPlace.namedAttackBuffs) {
    const namedBonus = nextModsAfterPlace.namedAttackBuffs[instance.card.name] ?? 0;
    if (namedBonus !== 0) {
      nextModsAfterPlace = {
        ...nextModsAfterPlace,
        attackBuff: nextModsAfterPlace.attackBuff + namedBonus,
      };
    }
  }

  const stateAfterPlacement: GameState = {
    ...state,
    players: { ...state.players, [playerId]: updatedPlayer },
    playedCharacterThisPhase: playedChar,
    volley,
    modifiers: nextModsAfterPlace,
    logs,
  };

  const isSideBlocker = sourceZone === 'block1' || sourceZone === 'block2';
  let afterEffects = stateAfterPlacement;

  // HV-P04-046 [Block Out (N)]: entering a Blocker with original Block Point <= N causes immediate Lost!
  if (
    trigger === 'ON_BLOCK' &&
    state.pendingDebuffs[playerId].blockOutMaxOrigBlock !== undefined &&
    state.pendingDebuffs[playerId].blockOutMaxOrigBlock !== null &&
    (instance.card.stats.block ?? 99) <=
      state.pendingDebuffs[playerId].blockOutMaxOrigBlock!
  ) {
    return concedePoint(
      stateAfterPlacement,
      playerId,
      `sofreu [Block Out (${state.pendingDebuffs[playerId].blockOutMaxOrigBlock})] ao bloquear com ${instance.card.name} (BLK ${instance.card.stats.block})`,
      rng
    );
  }

  // HV-P04-048 Shunki Kawatabi: opponent draws 1 whenever a Blocker with original BLK >= 3 enters
  if (
    trigger === 'ON_BLOCK' &&
    state.pendingDebuffs[playerId].drawOnHighBlocker &&
    (instance.card.stats.block ?? 0) >= 3
  ) {
    const oppId = getOpponent(playerId);
    const oppDraw = drawFromDeck(afterEffects.players[oppId], 1, rng);
    afterEffects = {
      ...afterEffects,
      players: { ...afterEffects.players, [oppId]: oppDraw.player },
      logs: appendLog(
        afterEffects.logs,
        createLog(
          afterEffects.setNumber,
          afterEffects.phase,
          oppId,
          `[Efeito] Shunki Kawatabi: ${oppDraw.player.name} comprou ${oppDraw.drawn.length} carta ao ver Bloqueador com BLK original ≥ 3.`
        )
      ),
    };
  }

  // HV-P04-021 Hajime Iwaizumi & HV-P04-048 Shunki Kawatabi: triggered when entered on top of in Attack Area
  if (trigger === 'ON_ATTACK' && previousInZone) {
    const prevBase = previousInZone.card.baseId ?? previousInZone.card.cardNo;
    const enteredSchool = `${instance.card.school ?? ''} ${instance.card.affiliation ?? ''}`.toLowerCase();
    if (prevBase === 'HV-P04-021' && enteredSchool.includes('aoba johsai')) {
      afterEffects = {
        ...afterEffects,
        modifiers: { ...afterEffects.modifiers, preventParamReduction: true },
        logs: appendLog(
          afterEffects.logs,
          createLog(
            afterEffects.setNumber,
            afterEffects.phase,
            playerId,
            `[Efeito] Hajime Iwaizumi (HV-P04-021): parâmetros de ${instance.card.name} protegidos contra redução!`
          )
        ),
      };
    } else if (
      prevBase === 'HV-P04-048' &&
      enteredSchool.includes('wakutani') &&
      instance.card.name !== 'Shunki Kawatabi'
    ) {
      afterEffects = {
        ...afterEffects,
        modifiers: {
          ...afterEffects.modifiers,
          opponentNextDrawOnHighBlocker: true,
        },
        logs: appendLog(
          afterEffects.logs,
          createLog(
            afterEffects.setNumber,
            afterEffects.phase,
            playerId,
            `[Efeito] Shunki Kawatabi (HV-P04-048): no próximo turno adversário, você comprará 1 carta sempre que entrar Bloqueador com BLK original ≥ 3.`
          )
        ),
      };
    }
  }

  if (
    trigger === 'ON_BLOCK' &&
    (state.pendingDebuffs[playerId].silenceBlockers ||
      (sourceZone === 'block0' &&
        state.pendingDebuffs[playerId].silenceCenterBlocker))
  ) {
    afterEffects = {
      ...afterEffects,
      logs: appendLog(
        afterEffects.logs,
        createLog(
          state.setNumber,
          state.phase,
          playerId,
          `[Skill] Habilidade de bloqueio de ${instance.card.name} anulada neste turno.`
        )
      ),
    };
  } else {
    afterEffects = enqueueTriggerEffects(
      afterEffects,
      playerId,
      instance.card,
      trigger,
      sourceZone,
      rng,
      {
        enteredFromHand: true,
        isSideBlocker,
        enteredOnSchool:
          previousInZone?.card.school ?? previousInZone?.card.affiliation ?? undefined,
        enteredOnName: previousInZone
          ? getEffectiveCardName(previousInZone)
          : undefined,
        enteredOnPosition: previousInZone?.card.position ?? undefined,
      }
    );
  }

  // EN debuff: HV-P02-086-EN no-ability receive penalty + HV-P01-085-EN Aoba Johsai enter bonus
  if (
    trigger === 'ON_RECEIVE' &&
    !instance.card.skillText.trim() &&
    (afterEffects.pendingDebuffs[playerId].noAbilityReceivePenalty ?? 0) > 0
  ) {
    const pen = afterEffects.pendingDebuffs[playerId].noAbilityReceivePenalty ?? 0;
    afterEffects = {
      ...afterEffects,
      modifiers: {
        ...afterEffects.modifiers,
        receiveBuff: afterEffects.modifiers.receiveBuff - pen,
      },
    };
  }
  if (
    afterEffects.modifiers.aobaEnterBonus &&
    `${instance.card.school ?? ''} ${instance.card.affiliation ?? ''}`
      .toLowerCase()
      .includes('aoba johsai')
  ) {
    const k =
      trigger === 'ON_SERVE'
        ? 'serveBuff'
        : trigger === 'ON_RECEIVE'
          ? 'receiveBuff'
          : trigger === 'ON_TOSS'
            ? 'tossBuff'
            : trigger === 'ON_ATTACK'
              ? 'attackBuff'
              : 'blockBuff';
    afterEffects = {
      ...afterEffects,
      modifiers: { ...afterEffects.modifiers, [k]: afterEffects.modifiers[k] + 1 },
    };
  }
  // EN debuff: HV-P02-082-EN ULTRA-SHARP CUT SHOT! sends 1st Side Blocker to Drop Area
  if (
    trigger === 'ON_BLOCK' &&
    isSideBlocker &&
    afterEffects.pendingDebuffs[playerId].dropFirstSideBlocker
  ) {
    const slotIdx = sourceZone === 'block1' ? 1 : 2;
    const pCur = afterEffects.players[playerId];
    const blkStack = pCur.court.block[slotIdx];
    const popped = blkStack[blkStack.length - 1];
    if (popped && popped.uid === instance.uid) {
      const nextBlock: [CardInstance[], CardInstance[], CardInstance[]] = [
        pCur.court.block[0],
        pCur.court.block[1],
        pCur.court.block[2],
      ];
      nextBlock[slotIdx] = blkStack.slice(0, -1);
      afterEffects = {
        ...afterEffects,
        volley: {
          ...afterEffects.volley,
          activeBlockSlots: afterEffects.volley.activeBlockSlots.filter(
            (s) => s !== slotIdx
          ),
        },
        players: {
          ...afterEffects.players,
          [playerId]: {
            ...pCur,
            court: { ...pCur.court, block: nextBlock },
            dropArea: [...pCur.dropArea, popped],
          },
        },
        pendingDebuffs: {
          ...afterEffects.pendingDebuffs,
          [playerId]: {
            ...afterEffects.pendingDebuffs[playerId],
            dropFirstSideBlocker: false,
          },
        },
        logs: appendLog(
          afterEffects.logs,
          createLog(
            afterEffects.setNumber,
            afterEffects.phase,
            playerId,
            `[Debuff] ULTRA-SHARP CUT SHOT!: ${popped.card.name} (1º Side Blocker) foi enviado ao Descarte!`
          )
        ),
      };
      return afterEffects;
    }
  }

  // Reactive EN triggers on RECEIVE enter: HV-P01-023-EN Morisuke Yaku & HV-P02-010-EN Hisashi Kinoshita
  if (trigger === 'ON_RECEIVE') {
    const entName = getEffectiveCardName(instance);
    const entSchool = `${instance.card.school ?? ''} ${instance.card.affiliation ?? ''}`.toLowerCase();
    if (
      previousInZone &&
      previousInZone.card.cardNo === 'HV-P01-023-EN' &&
      entSchool.includes('nekoma') &&
      entName !== 'Morisuke Yaku'
    ) {
      afterEffects = enqueueTriggerEffects(
        afterEffects,
        playerId,
        previousInZone.card,
        'ON_RECEIVE',
        'receive',
        rng
      );
    }
    const srvTopRcv = topCard(afterEffects.players[playerId].court.serve);
    if (
      srvTopRcv &&
      srvTopRcv.card.cardNo === 'HV-P02-010-EN' &&
      entName === 'Yu Nishinoya'
    ) {
      afterEffects = enqueueTriggerEffects(
        afterEffects,
        playerId,
        srvTopRcv.card,
        'ON_RECEIVE',
        'serve',
        rng
      );
    }
  }

  // Reactive court triggers on TOSS enter (HV-P03-016 Hyakuzawa, HV-P03-028 Komori)
  if (trigger === 'ON_TOSS') {
    const rcvTop = topCard(afterEffects.players[playerId].court.receive);
    if (rcvTop) {
      const rcvBase = rcvTop.card.baseId ?? rcvTop.card.cardNo;
      if (rcvBase === 'HV-P03-016') {
        afterEffects = enqueueTriggerEffects(
          afterEffects,
          playerId,
          rcvTop.card,
          'ON_TOSS',
          'receive',
          rng
        );
      } else if (
        rcvBase === 'HV-P03-028' &&
        ((instance.card.school ?? '').toLowerCase().includes('youth') ||
          (instance.card.affiliation ?? '').toLowerCase().includes('youth'))
      ) {
        afterEffects = enqueueTriggerEffects(
          afterEffects,
          playerId,
          rcvTop.card,
          'ON_TOSS',
          'receive',
          rng
        );
      }
    }
  }

  // Reactive court triggers on ATTACK enter (HV-P03-020 Kageyama, HV-P03-033 Kuroo)
  if (trigger === 'ON_ATTACK') {
    const rcvTop = topCard(afterEffects.players[playerId].court.receive);
    if (
      rcvTop &&
      (rcvTop.card.baseId ?? rcvTop.card.cardNo) === 'HV-P03-020' &&
      instance.card.stats.attack === 3
    ) {
      afterEffects = enqueueTriggerEffects(
        afterEffects,
        playerId,
        rcvTop.card,
        'ON_ATTACK',
        'receive',
        rng
      );
    }
    const srvTop = topCard(afterEffects.players[playerId].court.serve);
    if (
      srvTop &&
      (srvTop.card.baseId ?? srvTop.card.cardNo) === 'HV-P03-033' &&
      ((instance.card.school ?? '').toLowerCase().includes('nekoma') ||
        (instance.card.affiliation ?? '').toLowerCase().includes('nekoma'))
    ) {
      afterEffects = enqueueTriggerEffects(
        afterEffects,
        playerId,
        srvTop.card,
        'ON_ATTACK',
        'serve',
        rng
      );
    }

    // HV-P04 & EN reactive court triggers on ATTACK enter:
    const enteredName = getEffectiveCardName(instance);
    const enteredSchool = `${instance.card.school ?? ''} ${instance.card.affiliation ?? ''}`.toLowerCase();
    const enteredPos = (instance.card.position ?? '').toLowerCase();

    // EN reactive entered-on Attack triggers: HV-P01-028-EN Taketora Yamamoto & HV-P01-047-EN Akinori Konoha
    if (
      previousInZone &&
      previousInZone.card.cardNo === 'HV-P01-028-EN' &&
      enteredName === 'Lev Haiba'
    ) {
      afterEffects = enqueueTriggerEffects(
        afterEffects,
        playerId,
        previousInZone.card,
        'ON_ATTACK',
        'attack',
        rng
      );
    }
    if (
      previousInZone &&
      previousInZone.card.cardNo === 'HV-P01-047-EN' &&
      enteredSchool.includes('fukurodani')
    ) {
      afterEffects = enqueueTriggerEffects(
        afterEffects,
        playerId,
        previousInZone.card,
        'ON_ATTACK',
        'attack',
        rng
      );
    }
    // EN reactive Receive-Area trigger: HV-PR-023-EN Yuki Shibayama when Lev Haiba enters Attack Area
    const rcvTopForShib = topCard(afterEffects.players[playerId].court.receive);
    if (
      rcvTopForShib &&
      rcvTopForShib.card.cardNo === 'HV-PR-023-EN' &&
      enteredName === 'Lev Haiba'
    ) {
      afterEffects = enqueueTriggerEffects(
        afterEffects,
        playerId,
        rcvTopForShib.card,
        'ON_ATTACK',
        'receive',
        rng
      );
    }

    const tossTopAtk = topCard(afterEffects.players[playerId].court.toss);
    if (tossTopAtk) {
      const tossBase = tossTopAtk.card.baseId ?? tossTopAtk.card.cardNo;
      if (
        (tossBase === 'HV-P04-002' && enteredName === 'Shoyo Hinata') ||
        (tossBase === 'HV-P04-011' &&
          enteredSchool.includes('karasuno') &&
          !enteredPos.includes('li') &&
          afterEffects.players[playerId].eventArea.length <= 5) ||
        (tossBase === 'HV-P04-016' && instance.card.stats.attack === 3) ||
        (tossBase === 'HV-P04-028' && enteredName === 'Kentaro Kyotani') ||
        (tossBase === 'HV-P04-034' && enteredName === 'Yudai Hyakuzawa') ||
        (tossBase === 'HV-P04-056' && enteredName === 'Tetsuro Kuroo') ||
        (tossBase === 'HV-PR-098' && enteredName === 'Tsutomu Goshiki') ||
        (tossTopAtk.card.cardNo === 'HV-P01-019-EN' &&
          instance.card.stats.attack === 3) ||
        (tossTopAtk.card.cardNo === 'HV-P02-060-EN' &&
          instance.card.stats.attack === 3)
      ) {
        afterEffects = enqueueTriggerEffects(
          afterEffects,
          playerId,
          tossTopAtk.card,
          'ON_ATTACK',
          'toss',
          rng
        );
      }
    }
    const blk0TopAtk = topCard(afterEffects.players[playerId].court.block[0]);
    if (
      blk0TopAtk &&
      (blk0TopAtk.card.baseId ?? blk0TopAtk.card.cardNo) === 'HV-P04-022' &&
      instance.card.stats.attack === 3
    ) {
      afterEffects = enqueueTriggerEffects(
        afterEffects,
        playerId,
        blk0TopAtk.card,
        'ON_ATTACK',
        'block0',
        rng
      );
    }
  }

  // Reactive court triggers on BLOCK enter: Lev Haiba (HV-D02-004-EN) & Rintaro Suna (HV-P03-044)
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
    const sunaAlreadyBlocking = afterEffects.volley.activeBlockSlots.some(
      (idx) =>
        topCard(afterEffects.players[playerId].court.block[idx])?.card.name ===
        'Rintaro Suna'
    );
    if (
      atkTop &&
      (atkTop.card.baseId ?? atkTop.card.cardNo) === 'HV-P03-044' &&
      ((instance.card.school ?? '').toLowerCase().includes('inarizaki') ||
        (instance.card.affiliation ?? '').toLowerCase().includes('inarizaki')) &&
      afterEffects.players[playerId].hand.length >= 1 &&
      afterEffects.volley.activeBlockSlots.length < maxBlk &&
      afterEffects.volley.activeBlockSlots.length < 3 &&
      !sunaAlreadyBlocking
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

    // HV-P04 reactive court triggers on BLOCK enter: Komaki (HV-P04-034) & Nurukawa (HV-P04-038)
    if (getEffectiveCardName(instance) === 'Yudai Hyakuzawa') {
      const tossTopBlk = topCard(afterEffects.players[playerId].court.toss);
      if (
        tossTopBlk &&
        (tossTopBlk.card.baseId ?? tossTopBlk.card.cardNo) === 'HV-P04-034'
      ) {
        afterEffects = enqueueTriggerEffects(
          afterEffects,
          playerId,
          tossTopBlk.card,
          'ON_BLOCK',
          'toss',
          rng
        );
      }
      const rcvTopBlk = topCard(afterEffects.players[playerId].court.receive);
      const nurukawaAlreadyBlocking = afterEffects.volley.activeBlockSlots.some(
        (idx) =>
          topCard(afterEffects.players[playerId].court.block[idx])?.card.name ===
          'Yoshiaki Nurukawa'
      );
      if (
        rcvTopBlk &&
        (rcvTopBlk.card.baseId ?? rcvTopBlk.card.cardNo) === 'HV-P04-038' &&
        !nurukawaAlreadyBlocking &&
        afterEffects.volley.activeBlockSlots.length < maxBlk &&
        afterEffects.volley.activeBlockSlots.length < 3
      ) {
        afterEffects = enqueueTriggerEffects(
          afterEffects,
          playerId,
          rcvTopBlk.card,
          'ON_BLOCK',
          'receive',
          rng
        );
      }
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

  // mode === 'RECEIVE' -> Draw 1 card (Draw Phase, unless skipDrawPhase debuff active) then enter RECEIVE
  const skipDraw = Boolean(state.pendingDebuffs[activeId].skipDrawPhase);
  const drawnRes = skipDraw
    ? { player: activePlayer, drawn: [] as CardInstance[] }
    : drawFromDeck(activePlayer, TURN_DRAW_COUNT, rng);
  const logs = appendLog(
    state.logs,
    createLog(
      state.setNumber,
      'RECEIVE',
      activeId,
      skipDraw
        ? `${activePlayer.name} escolheu RECEBER (Draw Phase bloqueada por efeito adversário) e entra em RECEPÇÃO (precisa ≥ ${state.incomingOffense}).`
        : `${activePlayer.name} escolheu RECEBER, comprou ${drawnRes.drawn.length} carta na Draw Phase e entra em RECEPÇÃO (precisa ≥ ${state.incomingOffense}).`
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

    const clearedSelf: PlayerState = {
      ...activePlayer,
      court: clearAliasesOnCourt(activePlayer.court),
    };
    const nextPendingDebuffs = {
      ...state.pendingDebuffs,
      [activeId]: emptyPendingDebuffs(),
      [oppId]: mergeNextTurnDebuffs(state.pendingDebuffs[oppId], state.modifiers),
    };
    const oppSkipDraw = Boolean(nextPendingDebuffs[oppId].skipDrawPhase);
    const oppDraw = oppSkipDraw
      ? { player: oppPlayer, drawn: [] as CardInstance[] }
      : drawFromDeck(oppPlayer, TURN_DRAW_COUNT, rng);
    const logs = appendLog(
      state.logs,
      createLog(
        state.setNumber,
        'SERVE',
        activeId,
        oppSkipDraw
          ? `${activePlayer.name} sacou com Poder ${powers.servePower}! ${oppPlayer.name} não pôde comprar na Draw Phase e entra em RECEPÇÃO (precisa ≥ ${powers.servePower}).`
          : `${activePlayer.name} sacou com Poder ${powers.servePower}! ${oppPlayer.name} comprou ${oppDraw.drawn.length} carta na Draw Phase e entra em RECEPÇÃO (precisa ≥ ${powers.servePower}).`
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
        oncePerTurnUsed: state.modifiers.oncePerTurnUsed,
        preventParamReduction: state.modifiers.preventParamReduction,
        tossCharEnterBonus: state.modifiers.tossCharEnterBonus,
        banReceiveCharNames: state.modifiers.banReceiveCharNames,
        backAttackBonus: state.modifiers.backAttackBonus,
        namedAttackBuffs: state.modifiers.namedAttackBuffs,
        opponentNextAttackPenalty: state.modifiers.opponentNextAttackPenalty,
        opponentNextTossPenalty: state.modifiers.opponentNextTossPenalty,
        opponentNextReceivePenalty: state.modifiers.opponentNextReceivePenalty,
        opponentNextBlockPenalty: state.modifiers.opponentNextBlockPenalty,
        opponentNextHighRcvPenalty: state.modifiers.opponentNextHighRcvPenalty,
        opponentNextCenterBlockerPenalty:
          state.modifiers.opponentNextCenterBlockerPenalty,
        opponentNextSetterTossOverride:
          state.modifiers.opponentNextSetterTossOverride,
        opponentNextSetterTossPenalty:
          state.modifiers.opponentNextSetterTossPenalty,
        opponentNextLiberoReceivePenalty:
          state.modifiers.opponentNextLiberoReceivePenalty,
        opponentNextMaxBlockers: state.modifiers.opponentNextMaxBlockers,
        opponentNextCannotBlock: state.modifiers.opponentNextCannotBlock,
        opponentNextMinBlockRequired: state.modifiers.opponentNextMinBlockRequired,
        opponentNextMaxOrigReceiveAllowed:
          state.modifiers.opponentNextMaxOrigReceiveAllowed,
        opponentNextSkipDrawPhase: state.modifiers.opponentNextSkipDrawPhase,
        opponentNextSilenceReceiveAndSet:
          state.modifiers.opponentNextSilenceReceiveAndSet,
        opponentNextSilenceAttackEvents:
          state.modifiers.opponentNextSilenceAttackEvents,
        opponentNextSilenceBlockers: state.modifiers.opponentNextSilenceBlockers,
        opponentNextSilenceCenterBlocker:
          state.modifiers.opponentNextSilenceCenterBlocker,
        opponentNextSilenceHandReceive:
          state.modifiers.opponentNextSilenceHandReceive,
        opponentNextNullifyStuffed: state.modifiers.opponentNextNullifyStuffed,
        opponentNextNullifyDeflection:
          state.modifiers.opponentNextNullifyDeflection,
        opponentNextOffenseProtected:
          state.modifiers.opponentNextOffenseProtected,
        opponentNextBlockOutMaxOrigBlock:
          state.modifiers.opponentNextBlockOutMaxOrigBlock,
        opponentNextDrawOnHighBlocker:
          state.modifiers.opponentNextDrawOnHighBlocker,
        opponentNextOnLostRecycle: state.modifiers.opponentNextOnLostRecycle,
        aobaEnterBonus: state.modifiers.aobaEnterBonus,
        opponentNextNoAbilityReceivePenalty:
          state.modifiers.opponentNextNoAbilityReceivePenalty,
        opponentNextSilenceReceiveOnly:
          state.modifiers.opponentNextSilenceReceiveOnly,
        opponentNextSilenceBlockEvents:
          state.modifiers.opponentNextSilenceBlockEvents,
        opponentNextZeroCenterBlockerBlock:
          state.modifiers.opponentNextZeroCenterBlockerBlock,
        opponentNextBanAttackMBFromHand:
          state.modifiers.opponentNextBanAttackMBFromHand,
        opponentNextBanBlockMBFromHand:
          state.modifiers.opponentNextBanBlockMBFromHand,
        opponentNextBanSetterInSet: state.modifiers.opponentNextBanSetterInSet,
        opponentNextBanNonDrawHandAdd:
          state.modifiers.opponentNextBanNonDrawHandAdd,
        opponentNextDiscardOnNonDrawAdd:
          state.modifiers.opponentNextDiscardOnNonDrawAdd,
        opponentNextOppDrawOnNonDrawAdd:
          state.modifiers.opponentNextOppDrawOnNonDrawAdd,
        opponentNextOppDrawOnAnyHandAdd:
          state.modifiers.opponentNextOppDrawOnAnyHandAdd,
        opponentNextDropFirstSideBlocker:
          state.modifiers.opponentNextDropFirstSideBlocker,
        opponentNextOnLostDrawTo7: state.modifiers.opponentNextOnLostDrawTo7,
        opponentNextOnLostPutKarasunoGuts:
          state.modifiers.opponentNextOnLostPutKarasunoGuts,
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
        oncePerTurnUsed: state.modifiers.oncePerTurnUsed,
        preventParamReduction: state.modifiers.preventParamReduction,
        backAttackBonus: state.modifiers.backAttackBonus,
        namedAttackBuffs: state.modifiers.namedAttackBuffs,
        opponentNextCannotBlock: state.modifiers.opponentNextCannotBlock,
        opponentNextMinBlockRequired: state.modifiers.opponentNextMinBlockRequired,
        opponentNextMaxOrigReceiveAllowed:
          state.modifiers.opponentNextMaxOrigReceiveAllowed,
        opponentNextSkipDrawPhase: state.modifiers.opponentNextSkipDrawPhase,
        opponentNextBlockPenalty: state.modifiers.opponentNextBlockPenalty,
        opponentNextHighRcvPenalty: state.modifiers.opponentNextHighRcvPenalty,
        opponentNextSilenceReceiveAndSet:
          state.modifiers.opponentNextSilenceReceiveAndSet,
        opponentNextCenterBlockerPenalty:
          state.modifiers.opponentNextCenterBlockerPenalty,
        opponentNextSilenceCenterBlocker:
          state.modifiers.opponentNextSilenceCenterBlocker,
        opponentNextSilenceHandReceive:
          state.modifiers.opponentNextSilenceHandReceive,
        opponentNextNullifyStuffed: state.modifiers.opponentNextNullifyStuffed,
        opponentNextNullifyDeflection:
          state.modifiers.opponentNextNullifyDeflection,
        opponentNextSilenceBlockers: state.modifiers.opponentNextSilenceBlockers,
        opponentNextOffenseProtected:
          state.modifiers.opponentNextOffenseProtected,
        opponentNextBlockOutMaxOrigBlock:
          state.modifiers.opponentNextBlockOutMaxOrigBlock,
        opponentNextDrawOnHighBlocker:
          state.modifiers.opponentNextDrawOnHighBlocker,
        opponentNextOnLostRecycle: state.modifiers.opponentNextOnLostRecycle,
        aobaEnterBonus: state.modifiers.aobaEnterBonus,
        opponentNextNoAbilityReceivePenalty:
          state.modifiers.opponentNextNoAbilityReceivePenalty,
        opponentNextSilenceReceiveOnly:
          state.modifiers.opponentNextSilenceReceiveOnly,
        opponentNextSilenceBlockEvents:
          state.modifiers.opponentNextSilenceBlockEvents,
        opponentNextZeroCenterBlockerBlock:
          state.modifiers.opponentNextZeroCenterBlockerBlock,
        opponentNextBanAttackMBFromHand:
          state.modifiers.opponentNextBanAttackMBFromHand,
        opponentNextBanBlockMBFromHand:
          state.modifiers.opponentNextBanBlockMBFromHand,
        opponentNextBanSetterInSet: state.modifiers.opponentNextBanSetterInSet,
        opponentNextBanNonDrawHandAdd:
          state.modifiers.opponentNextBanNonDrawHandAdd,
        opponentNextDiscardOnNonDrawAdd:
          state.modifiers.opponentNextDiscardOnNonDrawAdd,
        opponentNextOppDrawOnNonDrawAdd:
          state.modifiers.opponentNextOppDrawOnNonDrawAdd,
        opponentNextOppDrawOnAnyHandAdd:
          state.modifiers.opponentNextOppDrawOnAnyHandAdd,
        opponentNextDropFirstSideBlocker:
          state.modifiers.opponentNextDropFirstSideBlocker,
        opponentNextOnLostDrawTo7: state.modifiers.opponentNextOnLostDrawTo7,
        opponentNextOnLostPutKarasunoGuts:
          state.modifiers.opponentNextOnLostPutKarasunoGuts,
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
      [oppId]: mergeNextTurnDebuffs(state.pendingDebuffs[oppId], state.modifiers),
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
      [oppId]: mergeNextTurnDebuffs(state.pendingDebuffs[oppId], state.modifiers),
    };

    const counterPower = state.pendingDebuffs[activeId].nullifyStuffed
      ? 0
      : (state.modifiers.stuffedOverride ?? 0);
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
  let winner = state.players[winnerId];

  // HV-P04-082 "...Now We're at the Starting Line...!!": when opponent declares Lost next turn, recycle Kageyama->Toss Guts & Hinata->Hand
  const lostRecycle = state.pendingDebuffs[loserId].onLostRecycle;
  if (lostRecycle) {
    let nextWinnerDrop = [...winner.dropArea];
    let nextWinnerCourt = { ...winner.court };
    let nextWinnerHand = [...winner.hand];
    const gutsIdx = nextWinnerDrop.findIndex(
      (c) => c.card.name.toLowerCase() === lostRecycle.gutsName.toLowerCase()
    );
    if (gutsIdx >= 0) {
      const [gCard] = nextWinnerDrop.splice(gutsIdx, 1);
      const zStack = getZoneStack(nextWinnerCourt, lostRecycle.gutsZone);
      const nextStack =
        zStack.length > 0
          ? [...zStack.slice(0, -1), gCard, zStack[zStack.length - 1]]
          : [gCard];
      nextWinnerCourt = setZoneStack(
        nextWinnerCourt,
        lostRecycle.gutsZone,
        nextStack
      );
    }
    const handIdx = nextWinnerDrop.findIndex(
      (c) => c.card.name.toLowerCase() === lostRecycle.handName.toLowerCase()
    );
    if (handIdx >= 0) {
      const [hCard] = nextWinnerDrop.splice(handIdx, 1);
      nextWinnerHand = [...nextWinnerHand, hCard];
    }
    winner = {
      ...winner,
      dropArea: nextWinnerDrop,
      court: nextWinnerCourt,
      hand: nextWinnerHand,
    };
  }

  // HV-P02-079-EN Hitoka Yachi: when opp declares Lost, put up to 1 Karasuno char from winner's hand into Guts
  if (state.pendingDebuffs[loserId].onLostPutKarasunoGuts) {
    const kIdx = winner.hand.findIndex(
      (c) =>
        c.card.cardType === 'Character' &&
        `${c.card.school ?? ''} ${c.card.affiliation ?? ''}`
          .toLowerCase()
          .includes('karasuno')
    );
    if (kIdx >= 0) {
      const kCard = winner.hand[kIdx];
      const remHand = [...winner.hand.slice(0, kIdx), ...winner.hand.slice(kIdx + 1)];
      const atkSt = winner.court.attack;
      const nextAtk =
        atkSt.length > 0
          ? [...atkSt.slice(0, -1), kCard, atkSt[atkSt.length - 1]]
          : [kCard];
      winner = {
        ...winner,
        hand: remHand,
        court: { ...winner.court, attack: nextAtk },
      };
    }
  }
  // HV-P01-090-EN Fukurodani: when opp declares Lost, winner draws until 7 cards in hand!
  if (state.pendingDebuffs[loserId].onLostDrawTo7 && winner.hand.length < 7) {
    const need = 7 - winner.hand.length;
    const drawRes = drawFromDeck(winner, need);
    winner = drawRes.player;
  }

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
