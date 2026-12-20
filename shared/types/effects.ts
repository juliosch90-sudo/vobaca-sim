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
  cardType?: 'Character' | 'Event';
  names?: string[];
  positions?: string[];
  noAbility?: boolean;
  label: string;
}

export interface ChoiceOptionDef {
  id: string;
  label: string;
  description?: string;
  requiresGuts?: { count: number; zones?: GutsZoneKey[] };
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
    requireOddGutsInZone?: GutsZoneKey;
    requireEnteredFromHand?: boolean;
    requireSideBlocker?: boolean;
    requireTossNames?: string[];
    requireTossSchoolPos?: { school: string; position: string };
  };
  summary: string;
}
