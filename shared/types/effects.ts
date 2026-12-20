import type { Card } from './card.js';
import type { CardInstance, GutsZoneKey, PlayerId } from './game.js';

export type EffectTrigger =
  | 'ON_PLAY'
  | 'ON_SERVE'
  | 'ON_RECEIVE'
  | 'ON_TOSS'
  | 'ON_ATTACK'
  | 'ON_BLOCK';

export type PowerStatKey = 'serve' | 'receive' | 'toss' | 'attack' | 'block';

export interface CardFilterSpec {
  school?: string;
  anySchools?: string[];
  cardType?: 'Character' | 'Event';
  names?: string[];
  excludeNames?: string[];
  positions?: string[];
  years?: string[];
  eventPhaseTags?: string[];
  eventOnlyPhaseTag?: string;
  noAbility?: boolean;
  label: string;
}

export interface ChoiceOptionDef {
  id: string;
  label: string;
  description?: string;
  requiresGuts?: { count: number; zones?: GutsZoneKey[] };
  requiresMultiZoneGuts?: { zone: GutsZoneKey; count: number }[];
  requiresTotalCourtGuts?: number;
  requiresOwnEventCards?: { count: number; filter?: CardFilterSpec };
  requiresHandCards?: number;
  requiresHandFilter?: CardFilterSpec;
  /** Mandatory deck-top cost (official FAQ: cannot activate if deck has fewer than N cards). */
  requiresDeckCards?: number;
  /** Optional prerequisite checking cards in opponent's Event Area. */
  requiresOpponentEventCards?: { count: number; filter?: CardFilterSpec };
  actions: EffectAction[];
}

export type EffectAction =
  | {
      type: 'MODIFY_POWER';
      stat: PowerStatKey;
      amount: number;
      conditionalExtra?: { maxCurrentPower: number; extraAmount: number };
      conditionalScoreCompare?: {
        mode: 'fewer_than_opp' | 'more_than_opp' | 'equal_opp';
        extraAmount: number;
      };
      requireActiveSchool?: string;
      note?: string;
    }
  | {
      type: 'DRAW_CARDS';
      count: number;
      /** Optional follow-up actions that only trigger if at least 1 card was actually drawn (FAQ: JP Q3 / HV-P02-EN). */
      onDrawnActions?: EffectAction[];
    }
  | {
      type: 'PAY_GUTS';
      count: number;
      zones?: GutsZoneKey[];
    }
  | {
      type: 'SET_STUFFED';
      power: number;
    }
  | {
      type: 'SET_OPPONENT_ATTACK_DEBUFF';
      penalty: number;
    }
  | {
      type: 'SET_OPPONENT_TOSS_DEBUFF';
      penalty: number;
    }
  | {
      type: 'MOVE_ATTACKER_TO_SIDE_BLOCKER';
      cardName: string;
    }
  | {
      type: 'SET_OPPONENT_MAX_BLOCKERS';
      maxBlockers: number;
      requireCombo?: { tossName: string; attackName: string };
    }
  | {
      type: 'SET_CARD_ALIAS';
      aliasName: string;
      zone: GutsZoneKey;
    }
  | {
      type: 'DEFLECTION';
      amount: number;
    }
  | {
      type: 'SET_FEINT';
      power: number;
    }
  | {
      type: 'SETTER_DUMP';
      power: number;
    }
  | {
      type: 'MILL_TOP_DECK';
      count: number;
      isCost?: boolean;
      matchAllFilter?: CardFilterSpec;
      onAllMatchedActions?: EffectAction[];
    }
  | {
      type: 'PAY_GUTS_CHECK_FILTER';
      count: number;
      zones?: GutsZoneKey[];
      filter: CardFilterSpec;
      requireBlockNames?: string[];
      onMatchedActions: EffectAction[];
    }
  | {
      type: 'SHUFFLE_OPPONENT_HAND_DRAW';
      drawCount: number;
    }
  | {
      type: 'OPPONENT_DISCARD_HAND';
      minOppHand: number;
      count: number;
    }
  | {
      type: 'DRAW_UNTIL_HAND';
      targetSize: number;
    }
  | {
      type: 'ZERO_CARD_STATS';
      zone?: GutsZoneKey;
    }
  | {
      type: 'SET_STAT_VALUE';
      stat: PowerStatKey;
      value: number;
      minCurrentPower?: number;
      requireSchool?: string;
      note?: string;
    }
  | {
      type: 'SET_OPPONENT_DEBUFF';
      receivePenalty?: number;
      silenceReceiveAndSet?: boolean;
      minBlockRequired?: number;
      millOnNonDrawAdd?: number;
      silenceOwnCharacterName?: string;
    }
  | {
      type: 'CONDITIONAL_OPP_EVENT_MODIFIER';
      phaseTags: string[];
      minCount: number;
      actions: EffectAction[];
    }
  | {
      type: 'SELECT_FROM_OPPONENT_EVENT_AREA';
      minPick: number;
      maxPick: number;
      destination: 'drop' | 'deck-bottom';
      filter?: CardFilterSpec;
      promptTitle: string;
      promptDescription?: string;
      onSelectedActions?: EffectAction[];
    }
  | {
      type: 'SWAP_SIDE_BLOCKER_FROM_DROP';
      cardName: string;
      setBlockValue: number;
    }
  | {
      type: 'PLAY_FROM_DROP_AS_SIDE_BLOCKER';
      filter: CardFilterSpec;
      promptTitle: string;
      promptDescription?: string;
    }
  | {
      type: 'ADD_GUTS_SAME_AFFILIATION_TO_HAND';
      count: number;
      maxHandSize: number;
    }
  | {
      type: 'ENTER_COURT_FROM_HAND';
      cardUid: string;
    }
  | {
      type: 'DISCARD_SELF_FROM_HAND';
      cardUid: string;
    }
  | {
      type: 'SEARCH_TOP_DECK';
      lookCount: number;
      minPick: number;
      maxPick: number;
      filter: CardFilterSpec;
      restDestination: 'bottom' | 'drop';
      promptTitle?: string;
    }
  | {
      type: 'SELECT_FROM_HAND';
      minPick: number;
      maxPick: number;
      destination: 'drop' | 'event-area' | 'deck-bottom' | GutsZoneKey;
      filter?: CardFilterSpec;
      promptTitle: string;
      promptDescription?: string;
    }
  | {
      type: 'SELECT_FROM_DROP';
      minPick: number;
      maxPick: number;
      destination: 'hand';
      filter?: CardFilterSpec;
      promptTitle: string;
      promptDescription?: string;
    }
  | {
      type: 'SELECT_FROM_EVENT_AREA';
      minPick: number;
      maxPick: number;
      destination: 'hand' | 'drop';
      filter?: CardFilterSpec;
      promptTitle: string;
      promptDescription?: string;
      onSelectedActions?: EffectAction[];
    }
  | {
      type: 'REVEAL_TOP_AND_ADD';
      count: number;
      addFilter: CardFilterSpec;
      restDestination: 'bottom' | 'drop';
      onRevealedMatchActions?: {
        filter: CardFilterSpec;
        actions: EffectAction[];
      };
      onAddedActions?: EffectAction[];
    }
  | {
      type: 'IF_PHASE_ACTIONS';
      phases: ('SERVE' | 'RECEIVE' | 'TOSS' | 'ATTACK' | 'BLOCK')[];
      actions: EffectAction[];
    }
  | {
      type: 'IF_EVENT_COUNT_ACTIONS';
      minCount?: number;
      maxCount?: number;
      actions: EffectAction[];
    }
  | {
      type: 'IF_OPP_HAND_ACTIONS';
      maxOppHand: number;
      actions: EffectAction[];
    }
  | {
      type: 'IF_OPP_ORIG_ATK_ACTIONS';
      maxOrigAtk: number;
      actions: EffectAction[];
    }
  | {
      type: 'IF_INCOMING_OFFENSE_ACTIONS';
      minOffense?: number;
      maxOffense?: number;
      actions: EffectAction[];
    }
  | {
      type: 'MOVE_SELF_HAND_TO_EVENT_AREA';
      cardUid?: string;
    }
  | {
      type: 'BACK_ATTACK';
      fromZone: 'receive' | 'serve' | 'block0' | 'hand';
      power?: number;
      attackBonus?: number;
      cardUid?: string;
    }
  | {
      type: 'PAY_GUTS_MULTI_ZONE';
      perZone: { zone: GutsZoneKey; count: number }[];
    }
  | {
      type: 'PAY_GUTS_TOTAL_COURT';
      totalCount: number;
    }
  | {
      type: 'DROP_OWN_EVENT_CARDS';
      count: number;
      filter?: CardFilterSpec;
      onDroppedActions?: EffectAction[];
    }
  | {
      type: 'DROP_ALL_OPP_EVENT_CARDS';
      filter: CardFilterSpec;
      minDroppedForBonus?: number;
      bonusActions?: EffectAction[];
    }
  | {
      type: 'REDUCE_INCOMING_OFFENSE';
      amount: number;
    }
  | {
      type: 'END_BLOCK_TO_RECEIVE';
      receiveBonus?: number;
    }
  | {
      type: 'BOUNCE_COURT_TO_HAND';
      zone: GutsZoneKey;
    }
  | {
      type: 'ENTER_GUTS_CHAR_TO_ZONE';
      zone: GutsZoneKey;
      name: string;
      fromAnyZone?: boolean;
      statOverride?: { stat: PowerStatKey; value: number };
      statBuff?: { stat: PowerStatKey; amount: number };
    }
  | {
      type: 'SWAP_GUTS_BETWEEN_ZONES';
      zoneA: GutsZoneKey;
      zoneB: GutsZoneKey;
      filter?: CardFilterSpec;
    }
  | {
      type: 'MOVE_SELF_EVENT';
      destination: 'hand' | 'deck-bottom';
    }
  | {
      type: 'SELECT_DISTINCT_GUTS_TO_HAND';
      count: number;
      filter?: CardFilterSpec;
      onAddedActions?: EffectAction[];
    }
  | {
      type: 'SELECT_DISTINCT_FROM_DROP';
      count: number;
      filter?: CardFilterSpec;
      destination: 'hand' | 'deck-bottom';
      onSelectedActions?: EffectAction[];
    }
  | {
      type: 'DROP_OWN_COURT_CHAR';
      zone: GutsZoneKey;
      filter?: CardFilterSpec;
      onDroppedActions?: EffectAction[];
    }
  | {
      type: 'ADD_NAMED_ATTACK_BUFF';
      name: string;
      amount: number;
    }
  | {
      type: 'SET_TURN_FLAGS';
      preventParamReduction?: boolean;
      receiveCharEnterBonus?: number;
      receiveCharEnterFilter?: { school?: string; years?: string[] };
      tossCharEnterBonus?: number;
      banReceiveCharName?: string;
      backAttackBonus?: number;
      drawOnOwnEventDropCardNo?: string;
      opponentNextBlockPenalty?: number;
      opponentNextHighRcvPenalty?: number;
      opponentNextCenterBlockerPenalty?: number;
      opponentNextSetterTossOverride?: number;
      opponentNextSetterTossPenalty?: number;
      opponentNextLiberoReceivePenalty?: number;
      opponentNextMaxOrigReceiveAllowed?: number;
      opponentNextSkipDrawPhase?: boolean;
      opponentNextSilenceAttackEvents?: boolean;
      opponentNextSilenceBlockers?: boolean;
      opponentNextSilenceCenterBlocker?: boolean;
      opponentNextSilenceHandReceive?: boolean;
      opponentNextNullifyStuffed?: boolean;
      opponentNextNullifyDeflection?: boolean;
      opponentNextOffenseProtected?: boolean;
      opponentNextBlockOutMaxOrigBlock?: number;
      opponentNextDrawOnHighBlocker?: boolean;
      opponentNextOnLostRecycle?: {
        gutsName: string;
        gutsZone: GutsZoneKey;
        handName: string;
      };
    }
  | {
      type: 'MILL_COUNT_EVENTS';
      count: number;
      tiers: { minEvents: number; exactEvents?: number; actions: EffectAction[] }[];
    }
  | {
      type: 'SYNCHRONIZED_ATTACK';
      school: string;
      excludeName: string;
      maxPay: number;
    }
  | {
      type: 'PAY_GUTS_DISTINCT_BONUS';
      count: number;
      zones?: GutsZoneKey[];
      filter: CardFilterSpec;
      mode: 'sum_block_to_receive' | 'fixed_if_distinct' | 'fixed_plus_no_ability_bonus';
      stat: PowerStatKey;
      baseAmount?: number;
      bonusAmount?: number;
      bonusFilter?: CardFilterSpec;
    }
  | {
      type: 'PLAY_CHAR_FROM_DROP_TO_ZONE';
      zone: GutsZoneKey | 'side-blocker';
      filter: CardFilterSpec;
      statOverride?: { stat: PowerStatKey; value: number };
      statBuff?: { stat: PowerStatKey; amount: number };
      secondFilter?: CardFilterSpec;
    }
  | {
      type: 'SHUFFLE_DECK';
    }
  | {
      type: 'RECYCLE_SCHOOL_TO_DECK';
      school: string;
    }
  | {
      type: 'BOTH_DRAW';
      count: number;
    }
  | {
      type: 'DROP_OPP_GUTS_BY_NAME';
      name: string;
      maxCount: number;
    }
  | {
      type: 'SWAP_HAND_AND_ZONE_GUTS';
      zone: GutsZoneKey;
      filter: CardFilterSpec;
    }
  | {
      type: 'BOUNCE_AND_PLAY_FROM_HAND';
      zone: GutsZoneKey;
      playName: string;
      setStatOverride?: { stat: PowerStatKey; value: number };
    }
  | {
      type: 'PUT_DROP_TO_EVENT_AREA';
      filter: CardFilterSpec;
    }
  | {
      type: 'IF_DROP_DISTINCT_CHARS';
      school: string;
      minDistinct: number;
      actions: EffectAction[];
    }
  | {
      type: 'IF_EVENT_NAME_COUNT';
      cardName: string;
      minCount: number;
      actions: EffectAction[];
    }
  | {
      type: 'IF_CURRENT_POWER_AT_LEAST';
      stat: PowerStatKey;
      minPower: number;
      actions: EffectAction[];
    }
  | {
      type: 'IF_RECEIVE_AND_TOSS_NAMES';
      receiveName: string;
      tossName: string;
      actions: EffectAction[];
    }
  | {
      type: 'IF_ATTACK_ENTERED_BY_SKILL';
      actions: EffectAction[];
    }
  | {
      type: 'IF_SELF_HAND_MAX';
      maxHand: number;
      actions: EffectAction[];
    }
  | {
      type: 'IF_ALL_CHARS_SCHOOL';
      school: string;
      actions: EffectAction[];
    }
  | {
      type: 'IF_ZONE_CHAR_NAME';
      zones: GutsZoneKey[];
      names: string[];
      actions: EffectAction[];
    }
  | {
      type: 'MILL_AND_ADD_ONE';
      count: number;
      filter: CardFilterSpec;
    }
  | {
      type: 'SEARCH_TOP_TWO_STEP';
      lookCount: number;
      firstFilter: CardFilterSpec;
      secondFilter: CardFilterSpec;
    }
  | {
      type: 'CHOOSE_OPTION';
      promptTitle: string;
      promptDescription: string;
      options: ChoiceOptionDef[];
    };

export interface QueuedEffectItem {
  id: string;
  playerId: PlayerId;
  sourceCard: Card;
  sourceZone?: GutsZoneKey;
  trigger: EffectTrigger;
  action: EffectAction;
}

export type PendingPrompt =
  | {
      promptId: string;
      type: 'SEARCH_TOP_DECK';
      playerId: PlayerId;
      sourceCard: Card;
      title: string;
      description: string;
      filterLabel: string;
      revealedCards: CardInstance[];
      matchingUids: string[];
      minPick: number;
      maxPick: number;
      restDestination: 'bottom' | 'drop';
    }
  | {
      promptId: string;
      type: 'SELECT_FROM_HAND';
      playerId: PlayerId;
      sourceCard: Card;
      title: string;
      description: string;
      filterLabel?: string;
      candidateCards: CardInstance[];
      matchingUids: string[];
      minPick: number;
      maxPick: number;
      destination: 'drop' | 'event-area' | 'deck-bottom' | GutsZoneKey;
    }
  | {
      promptId: string;
      type: 'SELECT_FROM_DROP';
      playerId: PlayerId;
      sourceCard: Card;
      title: string;
      description: string;
      filterLabel?: string;
      candidateCards: CardInstance[];
      matchingUids: string[];
      minPick: number;
      maxPick: number;
      destination: 'hand' | 'side-blocker';
    }
  | {
      promptId: string;
      type: 'SELECT_FROM_EVENT_AREA';
      playerId: PlayerId;
      sourceCard: Card;
      title: string;
      description: string;
      filterLabel?: string;
      candidateCards: CardInstance[];
      matchingUids: string[];
      minPick: number;
      maxPick: number;
      destination: 'hand' | 'drop' | 'deck-bottom';
      targetOwner?: 'self' | 'opponent';
      onSelectedActions?: EffectAction[];
    }
  | {
      promptId: string;
      type: 'CHOOSE_OPTION';
      playerId: PlayerId;
      sourceCard: Card;
      sourceZone?: GutsZoneKey;
      title: string;
      description: string;
      options: (ChoiceOptionDef & {
        disabled?: boolean;
        disabledReason?: string;
      })[];
    };

export type PromptResponse =
  | { type: 'SELECT_CARDS'; selectedUids: string[] }
  | { type: 'CHOOSE_OPTION'; optionId: string };

export interface ParsedSkillResult {
  triggers: EffectTrigger[];
  actions: EffectAction[];
  hasUnmappedLogic: boolean;
  oncePerTurnKey?: string;
  condition?: {
    maxOpponentOffense?: number;
    minOpponentOffense?: number;
    maxOpponentHand?: number;
    maxSelfHand?: number;
    minSelfHand?: number;
    requireAllCharactersSchool?: string;
    requireAllCharactersAnySchool?: string[];
    minSelfEventAreaCards?: number;
    minSelfEventAreaFilter?: { count: number; filter: CardFilterSpec };
    requireActiveCharSchool?: string;
    requireActiveCharNames?: string[];
    requireSelfScoreFewerThanOpp?: boolean;
    maxCombinedScoreCards?: number;
    requireEnteredOnSchool?: string;
    requireEnteredOnName?: string;
    requireEnteredOnSchoolPos?: { school: string; position: string };
    requireOpponentHasCourtYear?: string;
    maxSelfEventAreaCards?: number;
    requireNoSideBlockers?: boolean;
    requireIncomingSource?: 'SERVE' | 'ATTACK' | 'BLOCK_STUFF';
    requireEnteredBySkill?: boolean;
    requireOddGutsInZone?: GutsZoneKey;
    requireEnteredFromHand?: boolean;
    requireSideBlocker?: boolean;
    requireTossNames?: string[];
    requireTossSchoolPos?: { school: string; position: string };
  };
  summary: string;
}
