import type { Card } from '../types/card.js';
import type {
  CardFilterSpec,
  EffectAction,
  EffectTrigger,
  PendingPrompt,
  PowerStatKey,
  PromptResponse,
  QueuedEffectItem,
} from '../types/effects.js';
import type {
  CardInstance,
  GameState,
  GutsZoneKey,
  PhasePowerModifiers,
  PlayerCourt,
  PlayerId,
  PlayerState,
  RallyLogEntry,
  RallyPhase,
  RandomIntFn,
} from '../types/game.js';
import { matchesCardFilter, parseCardSkill } from './skillParser.js';

const defaultRandomInt: RandomIntFn = (maxExclusive) =>
  Math.floor(Math.random() * maxExclusive);

let effectUidCounter = 1;
function nextEffectId(prefix = 'fx'): string {
  effectUidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${effectUidCounter}`;
}

const ZONE_LABELS_PT: Record<GutsZoneKey, string> = {
  serve: 'Saque',
  receive: 'Recepção',
  toss: 'Levantamento',
  attack: 'Ataque',
  block0: 'Bloqueio Central',
  block1: 'Bloqueio Lateral 1',
  block2: 'Bloqueio Lateral 2',
};

function appendEffectLog(
  logs: RallyLogEntry[],
  setNumber: number,
  phase: RallyPhase,
  actor: PlayerId | 'system',
  message: string
): RallyLogEntry[] {
  const timestamp = new Date().toTimeString().slice(0, 8);
  const entry: RallyLogEntry = {
    id: nextEffectId('log'),
    timestamp,
    setNumber,
    phase,
    actor,
    message,
  };
  return [entry, ...logs].slice(0, 100);
}

function getStack(court: PlayerCourt, zone: GutsZoneKey): CardInstance[] {
  if (zone === 'block0') return court.block[0];
  if (zone === 'block1') return court.block[1];
  if (zone === 'block2') return court.block[2];
  return court[zone];
}

function setStack(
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

function countGutsInZones(
  court: PlayerCourt,
  zones: GutsZoneKey[]
): number {
  return zones.reduce((sum, z) => {
    const stack = getStack(court, z);
    return sum + Math.max(0, stack.length - 1);
  }, 0);
}

function payGutsFromZones(
  player: PlayerState,
  count: number,
  zones: GutsZoneKey[]
): { player: PlayerState; paidCount: number; fromLabels: string[] } {
  let remainingToPay = count;
  let court = { ...player.court };
  const paidCards: CardInstance[] = [];
  const fromLabels: string[] = [];

  for (const z of zones) {
    if (remainingToPay <= 0) break;
    const stack = getStack(court, z);
    if (stack.length <= 1) continue;

    const gutsBelow = stack.slice(0, -1);
    const activeTop = stack[stack.length - 1];
    const takeCount = Math.min(remainingToPay, gutsBelow.length);
    const taken = gutsBelow.slice(0, takeCount);
    const keptGuts = gutsBelow.slice(takeCount);

    paidCards.push(...taken);
    court = setStack(court, z, [...keptGuts, activeTop]);
    remainingToPay -= takeCount;
    fromLabels.push(`${ZONE_LABELS_PT[z]} (-${takeCount})`);
  }

  return {
    player: {
      ...player,
      court,
      dropArea: [...player.dropArea, ...paidCards],
    },
    paidCount: paidCards.length,
    fromLabels,
  };
}

function stackUnderZone(
  court: PlayerCourt,
  zone: GutsZoneKey,
  cardsToAdd: CardInstance[]
): PlayerCourt {
  const stack = getStack(court, zone);
  if (stack.length === 0) {
    return setStack(court, zone, [...cardsToAdd]);
  }
  const gutsBelow = stack.slice(0, -1);
  const top = stack[stack.length - 1];
  return setStack(court, zone, [...gutsBelow, ...cardsToAdd, top]);
}

/**
 * Official Vobaca BREAK Deck-Out Rule (Takara Tomy FAQ JP Q3 / HV-P02-EN Q9, Q30, Q81, Q104):
 * - NEVER reshuffle Drop Area into Deck when Deck reaches 0 cards.
 * - Draw as many cards as available (down to 0); remaining multi-part effects still resolve.
 */
function drawCardsForPlayer(
  player: PlayerState,
  count: number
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

function topCardOf(zone: CardInstance[]): CardInstance | null {
  return zone.length > 0 ? zone[zone.length - 1] : null;
}

function currentPhaseReceivePower(state: GameState, playerId: PlayerId): number {
  const top = topCardOf(state.players[playerId].court.receive);
  return top
    ? Math.max(0, (top.card.stats.receive ?? 0) + state.modifiers.receiveBuff)
    : 0;
}

function applyStatModifier(
  modifiers: PhasePowerModifiers,
  stat: PowerStatKey,
  delta: number
): PhasePowerModifiers {
  const next = { ...modifiers };
  if (stat === 'serve') next.serveBuff += delta;
  if (stat === 'receive') next.receiveBuff += delta;
  if (stat === 'toss') next.tossBuff += delta;
  if (stat === 'attack') next.attackBuff += delta;
  if (stat === 'block') next.blockBuff += delta;
  return next;
}

function resolveZonesForItem(
  explicitZones: GutsZoneKey[] | undefined,
  sourceZone: GutsZoneKey | undefined
): GutsZoneKey[] {
  if (explicitZones && explicitZones.length > 0) return explicitZones;
  if (sourceZone) return [sourceZone];
  return ['attack', 'receive', 'toss', 'serve', 'block0'];
}

export function enqueueTriggerEffects(
  state: GameState,
  playerId: PlayerId,
  card: Card,
  trigger: EffectTrigger,
  sourceZone?: GutsZoneKey,
  rng: RandomIntFn = defaultRandomInt
): GameState {
  if (!card.skillText.trim()) {
    return state;
  }

  const parsed = parseCardSkill(card);
  const triggerMatches =
    card.cardType === 'Event'
      ? parsed.triggers.includes('ON_PLAY') || parsed.triggers.includes(trigger)
      : parsed.triggers.includes(trigger);

  if (!triggerMatches) {
    return state;
  }

  if (parsed.condition?.maxOpponentOffense !== undefined) {
    if (state.incomingOffense > parsed.condition.maxOpponentOffense) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] Condição de ${card.name} não atendida (Ofensiva adversária ${state.incomingOffense} > ${parsed.condition.maxOpponentOffense}).`
      );
      return { ...state, logs };
    }
  }

  if (parsed.condition?.requireTossNames && parsed.condition.requireTossNames.length > 0) {
    const tossTop = topCardOf(state.players[playerId].court.toss);
    if (
      !tossTop ||
      !parsed.condition.requireTossNames.includes(tossTop.card.name)
    ) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] ${card.name} exige "${parsed.condition.requireTossNames.join('" ou "')}" no Levantamento.`
      );
      return { ...state, logs };
    }
  }

  let nextState: GameState = {
    ...state,
    lastUnmappedCard: parsed.hasUnmappedLogic ? card : state.lastUnmappedCard,
  };

  if (parsed.hasUnmappedLogic && parsed.actions.length === 0) {
    nextState = {
      ...nextState,
      logs: appendEffectLog(
        nextState.logs,
        nextState.setNumber,
        nextState.phase,
        playerId,
        `[Fallback Manual] ${card.name} possui efeito específico não mapeado.`
      ),
    };
    return nextState;
  }

  const newItems: QueuedEffectItem[] = parsed.actions.map((action) => ({
    id: nextEffectId('q'),
    playerId,
    sourceCard: card,
    sourceZone,
    trigger,
    action,
  }));

  nextState = {
    ...nextState,
    actionQueue: [...nextState.actionQueue, ...newItems],
  };

  return processActionQueue(nextState, rng);
}

export function enqueueDirectAction(
  state: GameState,
  playerId: PlayerId,
  sourceCard: Card,
  action: EffectAction,
  sourceZone?: GutsZoneKey,
  rng: RandomIntFn = defaultRandomInt
): GameState {
  const item: QueuedEffectItem = {
    id: nextEffectId('manual'),
    playerId,
    sourceCard,
    sourceZone,
    trigger: 'ON_PLAY',
    action,
  };
  return processActionQueue(
    {
      ...state,
      actionQueue: [...state.actionQueue, item],
    },
    rng
  );
}

export function processActionQueue(
  initialState: GameState,
  rng: RandomIntFn = defaultRandomInt
): GameState {
  let state = initialState;
  let safetyCounter = 0;

  while (
    state.pendingPrompt === null &&
    state.actionQueue.length > 0 &&
    safetyCounter < 50
  ) {
    safetyCounter += 1;
    const [head, ...restQueue] = state.actionQueue;
    state = { ...state, actionQueue: restQueue };

    const { playerId, sourceCard, sourceZone, action } = head;
    const player = state.players[playerId];

    if (action.type === 'DRAW_CARDS') {
      const res = drawCardsForPlayer(player, action.count);
      const shortNote =
        res.drawn.length < action.count
          ? ' (Baralho vazio — sem reembaralhar)'
          : '';
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: ${player.name} comprou ${res.drawn.length} carta(s)${shortNote}.`
      );
      const followUps: QueuedEffectItem[] =
        res.drawn.length > 0 && action.onDrawnActions?.length
          ? action.onDrawnActions.map((sub) => ({
              id: nextEffectId('q'),
              playerId,
              sourceCard,
              sourceZone,
              trigger: head.trigger,
              action: sub,
            }))
          : [];
      state = {
        ...state,
        players: { ...state.players, [playerId]: res.player },
        actionQueue: [...followUps, ...state.actionQueue],
        logs,
      };
      continue;
    }

    if (action.type === 'PAY_GUTS') {
      const targetZones = resolveZonesForItem(action.zones, sourceZone);
      const paid = payGutsFromZones(player, action.count, targetZones);
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Custo] ${sourceCard.name}: ${player.name} pagou ${paid.paidCount} Guts (${paid.fromLabels.join(', ') || '0'}) → Descarte.`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: paid.player },
        logs,
      };
      continue;
    }

    if (action.type === 'MODIFY_POWER') {
      let totalDelta = action.amount;
      if (action.conditionalExtra && action.stat === 'receive') {
        const curRcv = currentPhaseReceivePower(state, playerId);
        if (curRcv <= action.conditionalExtra.maxCurrentPower) {
          totalDelta += action.conditionalExtra.extraAmount;
        }
      }
      const nextModifiers = applyStatModifier(
        state.modifiers,
        action.stat,
        totalDelta
      );
      const sign = totalDelta >= 0 ? `+${totalDelta}` : `${totalDelta}`;
      const statLabel =
        action.stat === 'toss' ? 'SET/TOSS' : action.stat.toUpperCase();
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: ${player.name} recebe ${sign} ${statLabel}.`
      );
      state = {
        ...state,
        modifiers: nextModifiers,
        logs,
      };
      continue;
    }

    if (action.type === 'SET_STUFFED') {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: Se bloquear com sucesso, ativa [Stuffed(${action.power})]!`
      );
      state = {
        ...state,
        modifiers: { ...state.modifiers, stuffedOverride: action.power },
        logs,
      };
      continue;
    }

    if (action.type === 'SET_OPPONENT_ATTACK_DEBUFF') {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: Próximo Ataque adversário recebe -${action.penalty} ATK!`
      );
      state = {
        ...state,
        modifiers: {
          ...state.modifiers,
          opponentNextAttackPenalty:
            state.modifiers.opponentNextAttackPenalty + action.penalty,
        },
        logs,
      };
      continue;
    }

    if (action.type === 'SET_OPPONENT_TOSS_DEBUFF') {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: Próximo Levantamento adversário recebe -${action.penalty} SET!`
      );
      state = {
        ...state,
        modifiers: {
          ...state.modifiers,
          opponentNextTossPenalty:
            state.modifiers.opponentNextTossPenalty + action.penalty,
        },
        logs,
      };
      continue;
    }

    if (action.type === 'MOVE_ATTACKER_TO_SIDE_BLOCKER') {
      const atkStack = player.court.attack;
      const topAtk = atkStack.length > 0 ? atkStack[atkStack.length - 1] : null;
      const nextSideSlot = [1, 2].find(
        (idx) => !state.volley.activeBlockSlots.includes(idx)
      );
      const maxBlk = state.pendingDebuffs[playerId].maxBlockers ?? 3;
      const alreadyBlocking = state.volley.activeBlockSlots.some(
        (idx) => topCardOf(player.court.block[idx])?.card.name === action.cardName
      );

      if (
        topAtk &&
        topAtk.card.name === action.cardName &&
        nextSideSlot !== undefined &&
        state.volley.activeBlockSlots.length < maxBlk &&
        !alreadyBlocking
      ) {
        const remainingAttack = atkStack.slice(0, -1);
        const sideKey: GutsZoneKey = nextSideSlot === 1 ? 'block1' : 'block2';
        let nextCourt = setStack(player.court, 'attack', remainingAttack);
        nextCourt = setStack(nextCourt, sideKey, [
          ...getStack(nextCourt, sideKey),
          topAtk,
        ]);
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Entrou da Área de Ataque como Bloqueador Lateral (BLK ${topAtk.card.stats.block ?? 0})!`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: { ...player, court: nextCourt },
          },
          volley: {
            ...state.volley,
            activeBlockSlots: [...state.volley.activeBlockSlots, nextSideSlot],
          },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'SET_OPPONENT_MAX_BLOCKERS') {
      if (action.requireCombo) {
        const tossTop = topCardOf(player.court.toss);
        const atkTop = topCardOf(player.court.attack);
        if (
          tossTop?.card.name !== action.requireCombo.tossName ||
          atkTop?.card.name !== action.requireCombo.attackName
        ) {
          continue;
        }
      }
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: Oponente só poderá jogar no máximo ${action.maxBlockers} Bloqueador(es)!`
      );
      state = {
        ...state,
        modifiers: {
          ...state.modifiers,
          opponentNextMaxBlockers: action.maxBlockers,
        },
        logs,
      };
      continue;
    }

    if (action.type === 'SEARCH_TOP_DECK') {
      const deck = [...player.deck];
      const revealed = deck.slice(0, action.lookCount);
      const remainingDeck = deck.slice(revealed.length);

      if (revealed.length === 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Busca] ${sourceCard.name}: Baralho vazio — nenhuma carta revelada (Descarte não reembaralhado).`
        );
        state = { ...state, logs };
        continue;
      }

      const matchingUids = revealed
        .filter((inst) => matchesCardFilter(inst.card, action.filter))
        .map((inst) => inst.uid);

      const updatedPlayer: PlayerState = {
        ...player,
        deck: remainingDeck,
      };

      const prompt: PendingPrompt = {
        promptId: nextEffectId('prompt'),
        type: 'SEARCH_TOP_DECK',
        playerId,
        sourceCard,
        title:
          action.promptTitle ??
          `${sourceCard.name} — Ver Topo ${revealed.length} do Baralho`,
        description: `Escolha até ${action.maxPick} carta(s) compatível(is) para a mão. O restante vai para ${action.restDestination === 'drop' ? 'o Descarte' : 'o fundo do baralho'}.`,
        filterLabel: action.filter.label,
        revealedCards: revealed,
        matchingUids,
        minPick: action.minPick,
        maxPick: action.maxPick,
        restDestination: action.restDestination,
      };

      state = {
        ...state,
        players: { ...state.players, [playerId]: updatedPlayer },
        pendingPrompt: prompt,
      };

      if (player.isBot) {
        const pickedUids = matchingUids.slice(0, action.maxPick);
        return resolvePendingPrompt(
          state,
          { type: 'SELECT_CARDS', selectedUids: pickedUids },
          rng
        );
      }

      return state;
    }

    if (action.type === 'SELECT_FROM_HAND') {
      const candidates = [...player.hand];
      const matchingUids = candidates
        .filter((inst) => matchesCardFilter(inst.card, action.filter))
        .map((inst) => inst.uid);

      if (candidates.length === 0 || matchingUids.length === 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Nenhuma carta elegível na mão.`
        );
        state = { ...state, logs };
        continue;
      }

      const effectiveMin = Math.min(action.minPick, matchingUids.length);
      const effectiveMax = Math.min(action.maxPick, matchingUids.length);

      const prompt: PendingPrompt = {
        promptId: nextEffectId('prompt'),
        type: 'SELECT_FROM_HAND',
        playerId,
        sourceCard,
        title: action.promptTitle,
        description:
          action.promptDescription ??
          `Selecione ${effectiveMin === effectiveMax ? effectiveMax : `${effectiveMin}–${effectiveMax}`} carta(s) da sua mão.`,
        filterLabel: action.filter?.label,
        candidateCards: candidates,
        matchingUids,
        minPick: effectiveMin,
        maxPick: effectiveMax,
        destination: action.destination,
      };

      state = { ...state, pendingPrompt: prompt };

      if (player.isBot) {
        const sortedMatches = candidates
          .filter((c) => matchingUids.includes(c.uid))
          .sort((a, b) => {
            const score = (c: Card) =>
              (c.stats.receive ?? 0) +
              (c.stats.attack ?? 0) +
              (c.stats.block ?? 0);
            return score(a.card) - score(b.card);
          });
        const picked = sortedMatches
          .slice(0, effectiveMax)
          .map((c) => c.uid);
        return resolvePendingPrompt(
          state,
          { type: 'SELECT_CARDS', selectedUids: picked },
          rng
        );
      }

      return state;
    }

    if (action.type === 'SELECT_FROM_DROP') {
      const candidates = [...player.dropArea];
      const matchingUids = candidates
        .filter((inst) => matchesCardFilter(inst.card, action.filter))
        .map((inst) => inst.uid);

      if (candidates.length === 0 || matchingUids.length === 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Nenhuma carta compatível no Descarte.`
        );
        state = { ...state, logs };
        continue;
      }

      const effectiveMax = Math.min(action.maxPick, matchingUids.length);
      const effectiveMin = Math.min(action.minPick, matchingUids.length);

      const prompt: PendingPrompt = {
        promptId: nextEffectId('prompt'),
        type: 'SELECT_FROM_DROP',
        playerId,
        sourceCard,
        title: action.promptTitle,
        description:
          action.promptDescription ??
          `Selecione até ${effectiveMax} carta(s) do Descarte para a mão.`,
        filterLabel: action.filter?.label,
        candidateCards: candidates,
        matchingUids,
        minPick: effectiveMin,
        maxPick: effectiveMax,
        destination: action.destination,
      };

      state = { ...state, pendingPrompt: prompt };

      if (player.isBot) {
        const picked = matchingUids.slice(0, effectiveMax);
        return resolvePendingPrompt(
          state,
          { type: 'SELECT_CARDS', selectedUids: picked },
          rng
        );
      }

      return state;
    }

    if (action.type === 'SELECT_FROM_EVENT_AREA') {
      const candidates = [...player.eventArea];
      const matchingUids = candidates
        .filter((inst) => matchesCardFilter(inst.card, action.filter))
        .map((inst) => inst.uid);

      if (candidates.length === 0 || matchingUids.length === 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Nenhuma carta compatível na Área de Eventos.`
        );
        state = { ...state, logs };
        continue;
      }

      const effectiveMax = Math.min(action.maxPick, matchingUids.length);
      const effectiveMin = Math.min(action.minPick, matchingUids.length);

      const prompt: PendingPrompt = {
        promptId: nextEffectId('prompt'),
        type: 'SELECT_FROM_EVENT_AREA',
        playerId,
        sourceCard,
        title: action.promptTitle,
        description:
          action.promptDescription ??
          `Selecione até ${effectiveMax} carta(s) da Área de Eventos.`,
        filterLabel: action.filter?.label,
        candidateCards: candidates,
        matchingUids,
        minPick: effectiveMin,
        maxPick: effectiveMax,
        destination: action.destination,
        onSelectedActions: action.onSelectedActions,
      };

      state = { ...state, pendingPrompt: prompt };

      if (player.isBot) {
        const picked = matchingUids.slice(0, effectiveMax);
        return resolvePendingPrompt(
          state,
          { type: 'SELECT_CARDS', selectedUids: picked },
          rng
        );
      }

      return state;
    }

    if (action.type === 'CHOOSE_OPTION') {
      const evaluatedOptions = action.options.map((opt) => {
        if (opt.requiresGuts) {
          const zones = resolveZonesForItem(opt.requiresGuts.zones, sourceZone);
          const availableGuts = countGutsInZones(player.court, zones);
          if (availableGuts < opt.requiresGuts.count) {
            const areaText = zones.map((z) => ZONE_LABELS_PT[z]).join('+');
            return {
              ...opt,
              disabled: true,
              disabledReason: `Requer ${opt.requiresGuts.count} Guts em ${areaText} (atual: ${availableGuts})`,
            };
          }
        }
        if (opt.requiresHandCards) {
          const matchingHandCount = opt.requiresHandFilter
            ? player.hand.filter((inst) =>
                matchesCardFilter(inst.card, opt.requiresHandFilter)
              ).length
            : player.hand.length;
          if (matchingHandCount < opt.requiresHandCards) {
            const filterTxt = opt.requiresHandFilter
              ? ` (${opt.requiresHandFilter.label})`
              : '';
            return {
              ...opt,
              disabled: true,
              disabledReason: `Requer ${opt.requiresHandCards} carta(s)${filterTxt} na mão (atual: ${matchingHandCount})`,
            };
          }
        }
        return { ...opt, disabled: false, disabledReason: undefined };
      });

      const nonSkipOptions = evaluatedOptions.filter((o) => o.id !== 'skip');
      const anyAffordableNonSkip = nonSkipOptions.some((o) => !o.disabled);
      if (
        nonSkipOptions.length > 0 &&
        !anyAffordableNonSkip &&
        evaluatedOptions.some((o) => o.id === 'skip')
      ) {
        const reason = nonSkipOptions[0].disabledReason ?? 'custo insuficiente';
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Skill] ${sourceCard.name} pulada automaticamente (${reason}).`
        );
        state = { ...state, logs };
        continue;
      }

      const resolvedOptions = evaluatedOptions.map((opt) => ({
        ...opt,
        actions: opt.actions.map((a) =>
          a.type === 'PAY_GUTS' && !a.zones && sourceZone
            ? { ...a, zones: [sourceZone] }
            : a
        ),
      }));

      const prompt: PendingPrompt = {
        promptId: nextEffectId('prompt'),
        type: 'CHOOSE_OPTION',
        playerId,
        sourceCard,
        title: action.promptTitle,
        description: action.promptDescription,
        options: resolvedOptions,
      };

      state = {
        ...state,
        pendingPrompt: prompt,
      };

      if (player.isBot) {
        const affordable = resolvedOptions.filter((o) => !o.disabled);
        const phaseStat =
          state.phase === 'BLOCK'
            ? 'block'
            : state.phase === 'RECEIVE'
              ? 'receive'
              : state.phase === 'ATTACK'
                ? 'attack'
                : state.phase === 'TOSS'
                  ? 'toss'
                  : 'serve';

        const bestMatch =
          affordable.find((o) =>
            o.actions.some(
              (a) => a.type === 'MODIFY_POWER' && a.stat === phaseStat
            )
          ) ??
          affordable.find((o) => o.id !== 'skip') ??
          affordable[0];

        return resolvePendingPrompt(
          state,
          { type: 'CHOOSE_OPTION', optionId: bestMatch.id },
          rng
        );
      }

      return state;
    }
  }

  return state;
}

export function resolvePendingPrompt(
  state: GameState,
  response: PromptResponse,
  rng: RandomIntFn = defaultRandomInt
): GameState {
  const prompt = state.pendingPrompt;
  if (!prompt) return state;

  const player = state.players[prompt.playerId];

  if (prompt.type === 'SEARCH_TOP_DECK' && response.type === 'SELECT_CARDS') {
    const allowedSet = new Set(prompt.matchingUids);
    const chosenSet = new Set(
      response.selectedUids
        .filter((uid) => allowedSet.has(uid))
        .slice(0, prompt.maxPick)
    );

    const chosenCards = prompt.revealedCards.filter((c) => chosenSet.has(c.uid));
    const restCards = prompt.revealedCards.filter((c) => !chosenSet.has(c.uid));

    const updatedPlayer: PlayerState = {
      ...player,
      hand: [...player.hand, ...chosenCards],
      deck:
        prompt.restDestination === 'bottom'
          ? [...player.deck, ...restCards]
          : player.deck,
      dropArea:
        prompt.restDestination === 'drop'
          ? [...player.dropArea, ...restCards]
          : player.dropArea,
    };

    const chosenNames =
      chosenCards.length > 0
        ? chosenCards.map((c) => c.card.name).join(', ')
        : 'nenhuma';
    const destLabel =
      prompt.restDestination === 'drop' ? 'Descarte' : 'fundo do baralho';

    const logs = appendEffectLog(
      state.logs,
      state.setNumber,
      state.phase,
      prompt.playerId,
      `[Busca] ${prompt.sourceCard.name}: Revelou ${prompt.revealedCards.length} do topo → adicionou [${chosenNames}] à mão e enviou ${restCards.length} para ${destLabel}.`
    );

    return processActionQueue(
      {
        ...state,
        players: { ...state.players, [prompt.playerId]: updatedPlayer },
        pendingPrompt: null,
        logs,
      },
      rng
    );
  }

  if (prompt.type === 'SELECT_FROM_HAND' && response.type === 'SELECT_CARDS') {
    const allowedSet = new Set(prompt.matchingUids);
    const chosenSet = new Set(
      response.selectedUids
        .filter((uid) => allowedSet.has(uid))
        .slice(0, prompt.maxPick)
    );

    const chosenCards = player.hand.filter((c) => chosenSet.has(c.uid));
    const remainingHand = player.hand.filter((c) => !chosenSet.has(c.uid));

    let updatedPlayer: PlayerState = { ...player, hand: remainingHand };
    let destText = 'Descarte';

    if (prompt.destination === 'drop') {
      updatedPlayer = {
        ...updatedPlayer,
        dropArea: [...updatedPlayer.dropArea, ...chosenCards],
      };
      destText = 'Descarte';
    } else if (prompt.destination === 'event-area') {
      updatedPlayer = {
        ...updatedPlayer,
        eventArea: [...updatedPlayer.eventArea, ...chosenCards],
      };
      destText = 'Área de Eventos';
    } else if (prompt.destination === 'deck-bottom') {
      updatedPlayer = {
        ...updatedPlayer,
        deck: [...updatedPlayer.deck, ...chosenCards],
      };
      destText = 'fundo do baralho';
    } else {
      updatedPlayer = {
        ...updatedPlayer,
        court: stackUnderZone(
          updatedPlayer.court,
          prompt.destination,
          chosenCards
        ),
      };
      destText = `Guts de ${ZONE_LABELS_PT[prompt.destination]}`;
    }

    const logs = appendEffectLog(
      state.logs,
      state.setNumber,
      state.phase,
      prompt.playerId,
      `[Mão] ${prompt.sourceCard.name}: Moveu ${chosenCards.map((c) => c.card.name).join(', ') || '0 cartas'} da mão → ${destText}.`
    );

    return processActionQueue(
      {
        ...state,
        players: { ...state.players, [prompt.playerId]: updatedPlayer },
        pendingPrompt: null,
        logs,
      },
      rng
    );
  }

  if (prompt.type === 'SELECT_FROM_DROP' && response.type === 'SELECT_CARDS') {
    const allowedSet = new Set(prompt.matchingUids);
    const chosenSet = new Set(
      response.selectedUids
        .filter((uid) => allowedSet.has(uid))
        .slice(0, prompt.maxPick)
    );

    const chosenCards = player.dropArea.filter((c) => chosenSet.has(c.uid));
    const remainingDrop = player.dropArea.filter((c) => !chosenSet.has(c.uid));

    const updatedPlayer: PlayerState = {
      ...player,
      dropArea: remainingDrop,
      hand: [...player.hand, ...chosenCards],
    };

    const logs = appendEffectLog(
      state.logs,
      state.setNumber,
      state.phase,
      prompt.playerId,
      `[Descarte] ${prompt.sourceCard.name}: Recuperou ${chosenCards.map((c) => c.card.name).join(', ') || '0 cartas'} → Mão.`
    );

    return processActionQueue(
      {
        ...state,
        players: { ...state.players, [prompt.playerId]: updatedPlayer },
        pendingPrompt: null,
        logs,
      },
      rng
    );
  }

  if (
    prompt.type === 'SELECT_FROM_EVENT_AREA' &&
    response.type === 'SELECT_CARDS'
  ) {
    const allowedSet = new Set(prompt.matchingUids);
    const chosenSet = new Set(
      response.selectedUids
        .filter((uid) => allowedSet.has(uid))
        .slice(0, prompt.maxPick)
    );

    const chosenCards = player.eventArea.filter((c) => chosenSet.has(c.uid));
    const remainingEvents = player.eventArea.filter(
      (c) => !chosenSet.has(c.uid)
    );

    const updatedPlayer: PlayerState = {
      ...player,
      eventArea: remainingEvents,
      hand:
        prompt.destination === 'hand'
          ? [...player.hand, ...chosenCards]
          : player.hand,
      dropArea:
        prompt.destination === 'drop'
          ? [...player.dropArea, ...chosenCards]
          : player.dropArea,
    };

    const followUpItems: QueuedEffectItem[] =
      chosenCards.length > 0 && prompt.onSelectedActions
        ? prompt.onSelectedActions.map((act) => ({
            id: nextEffectId('followup'),
            playerId: prompt.playerId,
            sourceCard: prompt.sourceCard,
            trigger: 'ON_PLAY',
            action: act,
          }))
        : [];

    const destText = prompt.destination === 'drop' ? 'Descarte' : 'Mão';
    const logs = appendEffectLog(
      state.logs,
      state.setNumber,
      state.phase,
      prompt.playerId,
      `[Eventos] ${prompt.sourceCard.name}: Moveu ${chosenCards.map((c) => c.card.name).join(', ') || '0 cartas'} da Área de Eventos → ${destText}.`
    );

    return processActionQueue(
      {
        ...state,
        players: { ...state.players, [prompt.playerId]: updatedPlayer },
        pendingPrompt: null,
        actionQueue: [...followUpItems, ...state.actionQueue],
        logs,
      },
      rng
    );
  }

  if (prompt.type === 'CHOOSE_OPTION' && response.type === 'CHOOSE_OPTION') {
    const option = prompt.options.find(
      (o) => o.id === response.optionId && !o.disabled
    );
    if (!option) return state;

    const branchItems: QueuedEffectItem[] = option.actions.map((action) => ({
      id: nextEffectId('branch'),
      playerId: prompt.playerId,
      sourceCard: prompt.sourceCard,
      trigger: 'ON_PLAY',
      action,
    }));

    const logs = appendEffectLog(
      state.logs,
      state.setNumber,
      state.phase,
      prompt.playerId,
      `[Escolha] ${prompt.sourceCard.name}: ${player.name} escolheu "${option.label}".`
    );

    return processActionQueue(
      {
        ...state,
        pendingPrompt: null,
        actionQueue: [...branchItems, ...state.actionQueue],
        logs,
      },
      rng
    );
  }

  return state;
}

export function applyManualPowerAdjustment(
  state: GameState,
  playerId: PlayerId,
  stat: PowerStatKey,
  delta: number
): GameState {
  if (state.mode === 'online') return state;
  const player = state.players[playerId];
  const nextModifiers = applyStatModifier(state.modifiers, stat, delta);
  const sign = delta >= 0 ? `+${delta}` : `${delta}`;
  const statLabel = stat === 'toss' ? 'SET/TOSS' : stat.toUpperCase();
  const logs = appendEffectLog(
    state.logs,
    state.setNumber,
    state.phase,
    playerId,
    `[Ajuste Manual] ${player.name} ajustou ${statLabel} em ${sign}.`
  );
  return {
    ...state,
    modifiers: nextModifiers,
    logs,
  };
}

export function applyManualDraw(
  state: GameState,
  playerId: PlayerId,
  count = 1
): GameState {
  if (state.mode === 'online') return state;
  const player = state.players[playerId];
  const res = drawCardsForPlayer(player, count);
  const logs = appendEffectLog(
    state.logs,
    state.setNumber,
    state.phase,
    playerId,
    `[Ajuste Manual] ${player.name} comprou ${res.drawn.length} carta(s).`
  );
  return {
    ...state,
    players: { ...state.players, [playerId]: res.player },
    logs,
  };
}

export function applyManualAddGutsToZone(
  state: GameState,
  playerId: PlayerId,
  zone: GutsZoneKey
): GameState {
  if (state.mode === 'online') return state;
  const player = state.players[playerId];
  if (player.deck.length === 0) return state;
  const [top, ...rest] = player.deck;
  const nextCourt = stackUnderZone(player.court, zone, [top]);
  const updated: PlayerState = {
    ...player,
    deck: rest,
    court: nextCourt,
  };
  const gutsCount = Math.max(0, getStack(nextCourt, zone).length - 1);
  const logs = appendEffectLog(
    state.logs,
    state.setNumber,
    state.phase,
    playerId,
    `[Ajuste Manual] ${player.name} empilhou +1 Guts do Baralho em ${ZONE_LABELS_PT[zone]} (Guts: ${gutsCount}).`
  );
  return {
    ...state,
    players: { ...state.players, [playerId]: updated },
    logs,
  };
}

export function openManualPrompt(
  state: GameState,
  playerId: PlayerId,
  kind:
    | 'search-top'
    | 'hand-to-drop'
    | 'hand-to-guts'
    | 'drop-to-hand'
    | 'event-to-hand',
  opts?: { filterSchool?: string; targetZone?: GutsZoneKey }
): GameState {
  if (state.mode === 'online') return state;
  const dummyCard: Card = state.lastUnmappedCard ?? {
    id: 'MANUAL',
    cardNo: 'MANUAL',
    name: 'Ação Manual',
    set: 'SIM',
    setName: 'Fallback Manual',
    rarity: 'P',
    isParallel: false,
    cardType: 'Event',
    school: null,
    affiliation: null,
    position: null,
    stats: { serve: null, receive: null, toss: null, attack: null, block: null },
    skillText: 'Ação manual acionada pelo jogador.',
    annotation: null,
    illustrator: null,
    imageUrl: '',
    localImage: '/cards/HV-D01-001-EN.webp',
  };

  if (kind === 'search-top') {
    const filter: CardFilterSpec = opts?.filterSchool
      ? { school: opts.filterSchool, label: `Escola: ${opts.filterSchool}` }
      : { label: 'Qualquer carta' };
    return enqueueDirectAction(state, playerId, dummyCard, {
      type: 'SEARCH_TOP_DECK',
      lookCount: 3,
      minPick: 0,
      maxPick: 1,
      filter,
      restDestination: 'bottom',
      promptTitle: 'Busca Manual — Topo 3 do Baralho',
    });
  }

  if (kind === 'hand-to-drop') {
    return enqueueDirectAction(state, playerId, dummyCard, {
      type: 'SELECT_FROM_HAND',
      minPick: 0,
      maxPick: 2,
      destination: 'drop',
      promptTitle: 'Descarte Manual — Mão → Descarte',
      promptDescription: 'Selecione carta(s) da sua mão para descartar.',
    });
  }

  if (kind === 'hand-to-guts') {
    const zone = opts?.targetZone ?? 'attack';
    return enqueueDirectAction(state, playerId, dummyCard, {
      type: 'SELECT_FROM_HAND',
      minPick: 0,
      maxPick: 2,
      destination: zone,
      promptTitle: `Empilhar Guts Manual — Mão → ${ZONE_LABELS_PT[zone]}`,
      promptDescription: `Selecione carta(s) da mão para empilhar embaixo da área ${ZONE_LABELS_PT[zone]}.`,
    });
  }

  if (kind === 'event-to-hand') {
    return enqueueDirectAction(state, playerId, dummyCard, {
      type: 'SELECT_FROM_EVENT_AREA',
      minPick: 0,
      maxPick: 1,
      destination: 'hand',
      promptTitle: 'Recuperar da Área de Eventos → Mão',
      promptDescription:
        'Selecione uma carta da Área de Eventos para retornar à mão.',
    });
  }

  return enqueueDirectAction(state, playerId, dummyCard, {
    type: 'SELECT_FROM_DROP',
    minPick: 0,
    maxPick: 1,
    destination: 'hand',
    promptTitle: 'Recuperar Manual — Descarte → Mão',
    promptDescription: 'Selecione uma carta do Descarte para voltar à mão.',
  });
}
