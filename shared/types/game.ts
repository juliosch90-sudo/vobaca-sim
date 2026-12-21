import type { Card } from './card.js';
import type { PendingPrompt, QueuedEffectItem, PromptResponse } from './effects.js';

export type PlayerId = 'p1' | 'p2';

export type GameMode = 'vs-bot' | 'local-2p' | 'online';

export type BotDifficulty = 'easy' | 'normal';

/** Random integer generator returning an integer in [0, maxExclusive). */
export type RandomIntFn = (maxExclusive: number) => number;

export type RallyPhase =
  | 'SETUP'
  | 'MULLIGAN'
  | 'SERVE'
  | 'DEFENSE_CHOICE'
  | 'RECEIVE'
  | 'TOSS'
  | 'ATTACK'
  | 'BLOCK'
  | 'INTERVAL'
  | 'GAME_OVER';

export type CourtZoneKey = 'serve' | 'receive' | 'toss' | 'attack' | 'block';

export type GutsZoneKey =
  | 'serve'
  | 'receive'
  | 'toss'
  | 'attack'
  | 'block0'
  | 'block1'
  | 'block2';

export interface CardInstance {
  uid: string;
  card: Card;
  /** Temporary chosen card name for Dual-Name characters (active until End Phase). */
  aliasName?: string;
}

export interface DeckEntry {
  cardId: string;
  count: number;
}

export interface DeckList {
  id: string;
  name: string;
  school?: string;
  description?: string;
  isPrebuilt?: boolean;
  category?: 'starter' | 'meta' | 'custom';
  badge?: string;
  entries: DeckEntry[];
}

export interface DeckValidationResult {
  isValid: boolean;
  totalCards: number;
  characterCount: number;
  eventCount: number;
  errors: string[];
  warnings: string[];
}

export interface PlayerCourt {
  serve: CardInstance[];
  receive: CardInstance[];
  toss: CardInstance[];
  attack: CardInstance[];
  block: [CardInstance[], CardInstance[], CardInstance[]];
}

export interface PlayerState {
  id: PlayerId;
  name: string;
  deckName: string;
  isBot: boolean;
  deck: CardInstance[];
  hand: CardInstance[];
  scoreArea: CardInstance[];
  eventArea: CardInstance[];
  dropArea: CardInstance[];
  court: PlayerCourt;
  setsWon: number;
  mulliganDone: boolean;
  /** Optional Fog-of-War counts populated by sanitizeStateForPlayer in Online mode */
  deckCount?: number;
  handCount?: number;
  scoreCount?: number;
  /** Online connection status indicator */
  connected?: boolean;
}

export interface PhasePowerModifiers {
  serveBuff: number;
  receiveBuff: number;
  tossBuff: number;
  attackBuff: number;
  blockBuff: number;
  stuffedOverride: number | null;
  feintOverride: number | null;
  statOverrides: {
    serve?: number;
    receive?: number;
    toss?: number;
    attack?: number;
    block?: number;
  };
  zeroedCardUids: string[];
  silencedCharacterNames: string[];
  oncePerTurnUsed?: string[];
  preventParamReduction?: boolean;
  receiveCharEnterBonus?: number;
  receiveCharEnterFilter?: { school?: string; years?: string[] };
  tossCharEnterBonus?: number;
  banReceiveCharNames?: string[];
  backAttackBonus?: number;
  attackEnteredBySkill?: boolean;
  enteredBySkillCardName?: string | null;
  aobaEnterBonus?: boolean;
  namedAttackBuffs?: Record<string, number>;
  drawOnOwnEventDropCardNo?: string | null;
  opponentNextAttackPenalty: number;
  opponentNextTossPenalty: number;
  opponentNextReceivePenalty: number;
  opponentNextBlockPenalty?: number;
  opponentNextHighRcvPenalty?: number;
  opponentNextCenterBlockerPenalty?: number;
  opponentNextNoAbilityReceivePenalty?: number;
  opponentNextSetterTossOverride?: number | null;
  opponentNextSetterTossPenalty?: number;
  opponentNextLiberoReceivePenalty?: number;
  opponentNextMaxBlockers: number | null;
  opponentNextCannotBlock: boolean;
  opponentNextMinBlockRequired: number | null;
  opponentNextMaxOrigReceiveAllowed?: number | null;
  opponentNextSkipDrawPhase?: boolean;
  opponentNextSilenceReceiveAndSet: boolean;
  opponentNextSilenceReceiveOnly?: boolean;
  opponentNextSilenceAttackEvents?: boolean;
  opponentNextSilenceBlockEvents?: boolean;
  opponentNextSilenceBlockers?: boolean;
  opponentNextSilenceCenterBlocker?: boolean;
  opponentNextZeroCenterBlockerBlock?: boolean;
  opponentNextSilenceHandReceive?: boolean;
  opponentNextNullifyStuffed?: boolean;
  opponentNextNullifyDeflection?: boolean;
  opponentNextOffenseProtected?: boolean;
  opponentNextBlockOutMaxOrigBlock?: number | null;
  opponentNextDrawOnHighBlocker?: boolean;
  opponentNextBanAttackMBFromHand?: boolean;
  opponentNextBanBlockMBFromHand?: boolean;
  opponentNextBanSetterInSet?: boolean;
  opponentNextBanNonDrawHandAdd?: boolean;
  opponentNextDiscardOnNonDrawAdd?: boolean;
  opponentNextOppDrawOnNonDrawAdd?: boolean;
  opponentNextOppDrawOnAnyHandAdd?: boolean;
  opponentNextDropFirstSideBlocker?: boolean;
  opponentNextOnLostDrawTo7?: boolean;
  opponentNextOnLostPutKarasunoGuts?: boolean;
  opponentNextOnLostRecycle?: {
    gutsName: string;
    gutsZone: GutsZoneKey;
    handName: string;
  } | null;
  opponentNextMillOnNonDrawAdd: number;
}

export interface RallyLogEntry {
  id: string;
  timestamp: string;
  setNumber: number;
  phase: RallyPhase;
  actor: PlayerId | 'system';
  message: string;
}

export interface LastIntervalSummary {
  setNumber: number;
  winner: PlayerId;
  loser: PlayerId;
  reason: string;
  scoreCardTaken: boolean;
  p1SetsWon: number;
  p2SetsWon: number;
}

export interface PlayabilityInfo {
  playable: boolean;
  reason?: string;
  hint?: 'sufficient' | 'needs-boost' | 'offense' | 'event';
  statValue?: number | null;
}

export interface CurrentVolleyTracker {
  receiveCharacterName: string | null;
  tossCharacterName: string | null;
  activeBlockSlots: number[];
}

export interface PlayerPendingDebuffs {
  attackPenalty: number;
  tossPenalty: number;
  receivePenalty: number;
  blockPenalty?: number;
  highRcvPenalty?: number;
  centerBlockerPenalty?: number;
  noAbilityReceivePenalty?: number;
  setterTossOverride?: number | null;
  setterTossPenalty?: number;
  liberoReceivePenalty?: number;
  maxBlockers: number | null;
  cannotBlock: boolean;
  minBlockRequired: number | null;
  maxOrigReceiveAllowed?: number | null;
  skipDrawPhase?: boolean;
  silenceReceiveAndSet: boolean;
  silenceReceiveOnly?: boolean;
  silenceAttackEvents?: boolean;
  silenceBlockEvents?: boolean;
  silenceBlockers?: boolean;
  silenceCenterBlocker?: boolean;
  zeroCenterBlockerBlock?: boolean;
  silenceHandReceive?: boolean;
  nullifyStuffed?: boolean;
  nullifyDeflection?: boolean;
  offenseProtected?: boolean;
  blockOutMaxOrigBlock?: number | null;
  drawOnHighBlocker?: boolean;
  banAttackMBFromHand?: boolean;
  banBlockMBFromHand?: boolean;
  banSetterInSet?: boolean;
  banNonDrawHandAdd?: boolean;
  discardOnNonDrawAdd?: boolean;
  oppDrawOnNonDrawAdd?: boolean;
  oppDrawOnAnyHandAdd?: boolean;
  dropFirstSideBlocker?: boolean;
  onLostDrawTo7?: boolean;
  onLostPutKarasunoGuts?: boolean;
  onLostRecycle?: {
    gutsName: string;
    gutsZone: GutsZoneKey;
    handName: string;
  } | null;
  millOnNonDrawAdd: number;
}

export interface GameState {
  mode: GameMode;
  botDifficulty: BotDifficulty;
  phase: RallyPhase;
  setNumber: number;
  rallyCount: number;
  activePlayer: PlayerId;
  servingPlayer: PlayerId;
  incomingOffense: number;
  incomingSource: 'SERVE' | 'ATTACK' | 'BLOCK_STUFF' | null;
  playedCharacterThisPhase: boolean;
  volley: CurrentVolleyTracker;
  modifiers: PhasePowerModifiers;
  pendingDebuffs: Record<PlayerId, PlayerPendingDebuffs>;
  players: Record<PlayerId, PlayerState>;
  actionQueue: QueuedEffectItem[];
  pendingPrompt: PendingPrompt | null;
  /** Set in Online mode when the OPPONENT has a private pending prompt open */
  opponentPendingPrompt?: boolean;
  lastUnmappedCard: Card | null;
  winner: PlayerId | null;
  lastInterval: LastIntervalSummary | null;
  logs: RallyLogEntry[];
}

// ============================================================================
// ONLINE MULTIPLAYER ZERO-TRUST PROTOCOL TYPES
// ============================================================================

export type OnlineGameAction =
  | { type: 'MULLIGAN_SUBMIT'; cardUids: string[] }
  | { type: 'PLAY_CARD'; cardUid: string }
  | { type: 'SEND_SERVE' }
  | { type: 'CHOOSE_DEFENSE_MODE'; mode: 'RECEIVE' | 'BLOCK' }
  | { type: 'CONFIRM_PHASE' }
  | { type: 'CONFIRM_BLOCK' }
  | { type: 'PAY_GUTS_AND_ACTIVATE'; optionId: string }
  | { type: 'RESOLVE_PROMPT'; response: PromptResponse }
  | { type: 'PASS_OR_LOST' }
  | { type: 'CONCEDE' };

export interface OnlineDeckPayload {
  name: string;
  entries: DeckEntry[];
}

export interface RoomCreatedPayload {
  roomCode: string;
  sessionToken: string;
  seat: PlayerId;
}

export interface RoomJoinedPayload {
  roomCode: string;
  sessionToken: string;
  seat: PlayerId;
}

export interface RoomStatePayload {
  roomCode: string;
  seat: PlayerId;
  state: GameState;
  opponentDisconnectedUntil?: number | null;
}

export interface ActionErrorPayload {
  message: string;
  code?: string;
}
