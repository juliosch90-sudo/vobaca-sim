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
  label: string;
}

export interface ChoiceOptionDef {
  id: string;
  label: string;
  description?: string;
  requiresGuts?: { count: number; zones?: GutsZoneKey[] };
  requiresHandCards?: number;
  requiresHandFilter?: CardFilterSpec;
  actions: EffectAction[];
}

export type EffectAction =
  | {
      type: 'MODIFY_POWER';
      stat: PowerStatKey;
      amount: number;
      conditionalExtra?: { maxCurrentPower: number; extraAmount: number };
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
      destination: 'hand';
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
      destination: 'hand' | 'drop';
      onSelectedActions?: EffectAction[];
    }
  | {
      promptId: string;
      type: 'CHOOSE_OPTION';
      playerId: PlayerId;
      sourceCard: Card;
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
  condition?: {
    maxOpponentOffense?: number;
    requireTossNames?: string[];
  };
  summary: string;
}
