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
import {
  cardHasEventPhaseTag,
  getDualNameOptions,
  matchesCardFilter,
  parseCardSkill,
} from './skillParser.js';

export function getEffectiveCardName(inst: CardInstance): string {
  return inst.aliasName ?? inst.card.name;
}

function getOpponentId(id: PlayerId): PlayerId {
  return id === 'p1' ? 'p2' : 'p1';
}

function shuffleWithRng<T>(items: T[], rng: RandomIntFn): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function emptyModifiersLocal(): PhasePowerModifiers {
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

function clearCourtAliases(court: PlayerCourt): PlayerCourt {
  const clearStack = (stack: CardInstance[]) =>
    stack.map((c) => (c.aliasName ? { ...c, aliasName: undefined } : c));
  return {
    serve: clearStack(court.serve),
    receive: clearStack(court.receive),
    toss: clearStack(court.toss),
    attack: clearStack(court.attack),
    block: [
      clearStack(court.block[0]),
      clearStack(court.block[1]),
      clearStack(court.block[2]),
    ],
  };
}

function allCourtCharactersMatchSchool(
  court: PlayerCourt,
  school: string
): boolean {
  const target = school.toLowerCase();
  const tops = [
    topCardOf(court.serve),
    topCardOf(court.receive),
    topCardOf(court.toss),
    topCardOf(court.attack),
    topCardOf(court.block[0]),
    topCardOf(court.block[1]),
    topCardOf(court.block[2]),
  ].filter((c): c is CardInstance => c !== null);
  if (tops.length === 0) return false;
  return tops.every((inst) => {
    const s = (inst.card.school ?? '').toLowerCase();
    const a = (inst.card.affiliation ?? '').toLowerCase();
    return s.includes(target) || a.includes(target);
  });
}

function countDistinctCourtAffiliations(court: PlayerCourt): number {
  const tops = [
    topCardOf(court.serve),
    topCardOf(court.receive),
    topCardOf(court.toss),
    topCardOf(court.attack),
    topCardOf(court.block[0]),
    topCardOf(court.block[1]),
    topCardOf(court.block[2]),
  ].filter((c): c is CardInstance => c !== null);
  const affs = new Set<string>();
  for (const c of tops) {
    const raw = (c.card.school ?? c.card.affiliation ?? '').trim().toLowerCase();
    if (raw) affs.add(raw);
  }
  return affs.size;
}

function applyMillOnNonDrawAdd(
  state: GameState,
  playerId: PlayerId,
  addedCount: number
): GameState {
  if (addedCount <= 0) return state;
  const deb = state.pendingDebuffs[playerId];
  let cur = state;

  if (deb.millOnNonDrawAdd && deb.millOnNonDrawAdd > 0) {
    const p = cur.players[playerId];
    const milled = p.deck.slice(0, deb.millOnNonDrawAdd);
    const restDeck = p.deck.slice(milled.length);
    const logs = appendEffectLog(
      cur.logs,
      cur.setNumber,
      cur.phase,
      playerId,
      `[Debuff] Adicionou carta à mão sem comprar → enviou ${milled.length} carta(s) do topo do baralho ao Descarte.`
    );
    cur = {
      ...cur,
      players: {
        ...cur.players,
        [playerId]: { ...p, deck: restDeck, dropArea: [...p.dropArea, ...milled] },
      },
      logs,
    };
  }

  if (deb.discardOnNonDrawAdd) {
    const p = cur.players[playerId];
    if (p.hand.length > 0) {
      const discarded = p.hand[p.hand.length - 1];
      const logs = appendEffectLog(
        cur.logs,
        cur.setNumber,
        cur.phase,
        playerId,
        `[Debuff] Adicionou carta sem comprar → descartou ${discarded.card.name}.`
      );
      cur = {
        ...cur,
        players: {
          ...cur.players,
          [playerId]: {
            ...p,
            hand: p.hand.slice(0, -1),
            dropArea: [...p.dropArea, discarded],
          },
        },
        logs,
      };
    }
  }

  if (deb.oppDrawOnNonDrawAdd || deb.oppDrawOnAnyHandAdd) {
    const oppId = getOpponentId(playerId);
    const opp = cur.players[oppId];
    const res = drawCardsForPlayer(opp, 1);
    const logs = appendEffectLog(
      cur.logs,
      cur.setNumber,
      cur.phase,
      oppId,
      `[Debuff] Oponente adicionou carta à mão → ${opp.name} comprou ${res.drawn.length} carta(s).`
    );
    cur = {
      ...cur,
      players: { ...cur.players, [oppId]: res.player },
      logs,
    };
  }

  return cur;
}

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
): {
  player: PlayerState;
  paidCount: number;
  paidCards: CardInstance[];
  fromLabels: string[];
} {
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
    paidCards,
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
  rng: RandomIntFn = defaultRandomInt,
  context?: {
    enteredFromHand?: boolean;
    isSideBlocker?: boolean;
    enteredOnSchool?: string;
    enteredOnName?: string;
    enteredOnPosition?: string;
    enteredBySkill?: boolean;
    enteredBySkillName?: string;
  }
): GameState {
  if (!card.skillText.trim()) {
    return state;
  }

  // Silence debuffs: Tamahiko Teshiro (HV-P01-032-EN), Aran Ojiro (HV-P02-029-EN) & Keiji Akaashi (HV-P02-066-EN)
  if (card.cardType === 'Character') {
    if (
      (state.pendingDebuffs[playerId].silenceReceiveAndSet &&
        (trigger === 'ON_RECEIVE' || trigger === 'ON_TOSS')) ||
      (state.pendingDebuffs[playerId].silenceReceiveOnly &&
        trigger === 'ON_RECEIVE')
    ) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] Habilidade de ${card.name} silenciada neste turno (efeito adversário em Recepção/Levantamento).`
      );
      return { ...state, logs };
    }
    if (state.modifiers.silencedCharacterNames.includes(card.name)) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] Habilidade de ${card.name} não pode ser usada neste turno.`
      );
      return { ...state, logs };
    }
  }

  // Special handling for Dual-Name cards: auto-pick if only 1 name is legal, else prompt!
  const dualNames = getDualNameOptions(card);
  if (dualNames && sourceZone) {
    const [nameA, nameB] = dualNames;
    const player = state.players[playerId];
    const forbiddenNames = new Set<string>();
    if (state.phase === 'TOSS' && state.volley.receiveCharacterName) {
      forbiddenNames.add(state.volley.receiveCharacterName);
    }
    if (state.phase === 'ATTACK' && state.volley.tossCharacterName) {
      forbiddenNames.add(state.volley.tossCharacterName);
    }
    if (state.phase === 'BLOCK') {
      const currentSlotIdx =
        sourceZone === 'block0' ? 0 : sourceZone === 'block1' ? 1 : 2;
      for (const sIdx of state.volley.activeBlockSlots) {
        if (sIdx === currentSlotIdx) continue;
        const blkTop = topCardOf(player.court.block[sIdx]);
        if (blkTop) forbiddenNames.add(getEffectiveCardName(blkTop));
      }
    }

    const legalNames = [nameA, nameB].filter((n) => !forbiddenNames.has(n));
    const aliasActions: EffectAction[] =
      legalNames.length === 1
        ? [{ type: 'SET_CARD_ALIAS', aliasName: legalNames[0], zone: sourceZone }]
        : [
            {
              type: 'CHOOSE_OPTION',
              promptTitle: `${card.name} — Escolher Nome do Personagem`,
              promptDescription: `Escolha qual nome este personagem assumirá até a End Phase:`,
              options: legalNames.map((n, idx) => ({
                id: `alias_${idx + 1}`,
                label: n,
                description: `Tratar como "${n}" até o fim do turno.`,
                actions: [
                  { type: 'SET_CARD_ALIAS', aliasName: n, zone: sourceZone },
                ],
              })),
            },
          ];

    const newItems: QueuedEffectItem[] = aliasActions.map((action) => ({
      id: nextEffectId('q'),
      playerId,
      sourceCard: card,
      sourceZone,
      trigger,
      action,
    }));
    return processActionQueue(
      { ...state, actionQueue: [...state.actionQueue, ...newItems] },
      rng
    );
  }

  const parsed = parseCardSkill(card);
  const triggerMatches =
    card.cardType === 'Event'
      ? parsed.triggers.includes('ON_PLAY') || parsed.triggers.includes(trigger)
      : parsed.triggers.includes(trigger);

  if (!triggerMatches) {
    return state;
  }

  // [Once per Turn] / "cannot use the skill of X again this turn"
  if (parsed.oncePerTurnKey) {
    const used = state.modifiers.oncePerTurnUsed ?? [];
    if (used.includes(parsed.oncePerTurnKey)) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] ${card.name} já foi usada neste turno ([Once per Turn]).`
      );
      return { ...state, logs };
    }
  }

  const cond = parsed.condition;
  if (cond) {
    const player = state.players[playerId];
    const opp = state.players[getOpponentId(playerId)];

    if (
      cond.maxOpponentOffense !== undefined &&
      state.incomingOffense > cond.maxOpponentOffense
    ) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] Condição de ${card.name} não atendida (Ofensiva adversária ${state.incomingOffense} > ${cond.maxOpponentOffense}).`
      );
      return { ...state, logs };
    }

    if (
      cond.minOpponentOffense !== undefined &&
      state.incomingOffense < cond.minOpponentOffense
    ) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] Condição de ${card.name} não atendida (Ofensiva adversária ${state.incomingOffense} < ${cond.minOpponentOffense}).`
      );
      return { ...state, logs };
    }

    if (cond.maxOpponentHand !== undefined && opp.hand.length > cond.maxOpponentHand) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] Condição de ${card.name} não atendida (mão adversária ${opp.hand.length} > ${cond.maxOpponentHand}).`
      );
      return { ...state, logs };
    }

    if (cond.maxSelfHand !== undefined && player.hand.length > cond.maxSelfHand) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] Condição de ${card.name} não atendida (sua mão ${player.hand.length} > ${cond.maxSelfHand}).`
      );
      return { ...state, logs };
    }

    if (
      cond.requireAllCharactersSchool &&
      !allCourtCharactersMatchSchool(player.court, cond.requireAllCharactersSchool) &&
      !(
        cond.orMinDistinctAffiliations !== undefined &&
        countDistinctCourtAffiliations(player.court) >= cond.orMinDistinctAffiliations
      )
    ) {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Skill] Condição de ${card.name} não atendida (exige todos os personagens em quadra de ${cond.requireAllCharactersSchool}).`
      );
      return { ...state, logs };
    }

    if (
      cond.minDistinctAffiliations !== undefined &&
      countDistinctCourtAffiliations(player.court) < cond.minDistinctAffiliations
    ) {
      return state;
    }

    if (
      cond.minOppEventAreaCards !== undefined &&
      opp.eventArea.length < cond.minOppEventAreaCards
    ) {
      return state;
    }

    if (cond.minBlockSchoolCount) {
      const target = cond.minBlockSchoolCount.school.toLowerCase();
      const blkCount = [0, 1, 2]
        .map((i) => topCardOf(player.court.block[i]))
        .filter(
          (c): c is CardInstance =>
            c !== null &&
            `${c.card.school ?? ''} ${c.card.affiliation ?? ''}`
              .toLowerCase()
              .includes(target)
        ).length;
      if (blkCount < cond.minBlockSchoolCount.count) return state;
    }

    if (cond.minDistinctDropSchoolChars) {
      const target = cond.minDistinctDropSchoolChars.school.toLowerCase();
      const distinctNames = new Set(
        player.dropArea
          .filter(
            (c) =>
              c.card.cardType === 'Character' &&
              `${c.card.school ?? ''} ${c.card.affiliation ?? ''}`
                .toLowerCase()
                .includes(target)
          )
          .map((c) => c.card.name.toLowerCase())
      );
      if (distinctNames.size < cond.minDistinctDropSchoolChars.count) return state;
    }

    if (cond.requireServeOrTossNames && cond.requireServeOrTossNames.length > 0) {
      const srvTop = topCardOf(player.court.serve);
      const tossTop = topCardOf(player.court.toss);
      const ok =
        (srvTop !== null &&
          cond.requireServeOrTossNames.includes(getEffectiveCardName(srvTop))) ||
        (tossTop !== null &&
          cond.requireServeOrTossNames.includes(getEffectiveCardName(tossTop)));
      if (!ok) return state;
    }

    if (cond.requireAttackNames && cond.requireAttackNames.length > 0) {
      const atkTop = topCardOf(player.court.attack);
      if (
        !atkTop ||
        !cond.requireAttackNames.includes(getEffectiveCardName(atkTop))
      ) {
        return state;
      }
    }

    if (cond.requireEnteredBySkillName) {
      const actualName =
        context?.enteredBySkillName ?? state.modifiers.enteredBySkillCardName ?? '';
      if (
        actualName.toLowerCase() !== cond.requireEnteredBySkillName.toLowerCase()
      ) {
        return state;
      }
    }

    if (cond.requireOddGutsInZone) {
      const gCount = Math.max(0, getStack(player.court, cond.requireOddGutsInZone).length - 1);
      if (gCount % 2 === 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Skill] Condição de ${card.name} não atendida (Guts em ${ZONE_LABELS_PT[cond.requireOddGutsInZone]} = ${gCount}, exige número ímpar).`
        );
        return { ...state, logs };
      }
    }

    if (cond.requireEnteredFromHand && context?.enteredFromHand === false) {
      return state;
    }

    if (cond.requireSideBlocker && !context?.isSideBlocker) {
      return state;
    }

    if (cond.requireTossNames && cond.requireTossNames.length > 0) {
      const tossTop = topCardOf(player.court.toss);
      if (
        !tossTop ||
        !cond.requireTossNames.includes(getEffectiveCardName(tossTop))
      ) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Skill] ${card.name} exige "${cond.requireTossNames.join('" ou "')}" no Levantamento.`
        );
        return { ...state, logs };
      }
    }

    if (cond.requireTossSchoolPos) {
      const tossTop = topCardOf(player.court.toss);
      const ok =
        tossTop !== null &&
        matchesCardFilter(tossTop.card, {
          school: cond.requireTossSchoolPos.school,
          positions: [cond.requireTossSchoolPos.position],
          label: `${cond.requireTossSchoolPos.school} ${cond.requireTossSchoolPos.position}`,
        });
      if (!ok) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Skill] ${card.name} exige ${cond.requireTossSchoolPos.school} (${cond.requireTossSchoolPos.position}) no Levantamento.`
        );
        return { ...state, logs };
      }
    }

    if (
      cond.minSelfHand !== undefined &&
      player.hand.length < cond.minSelfHand
    ) {
      return state;
    }

    if (
      cond.requireAllCharactersAnySchool &&
      cond.requireAllCharactersAnySchool.length > 0
    ) {
      const ok = cond.requireAllCharactersAnySchool.some((sc) =>
        allCourtCharactersMatchSchool(player.court, sc)
      );
      if (!ok) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Skill] ${card.name} exige todos os seus personagens de ${cond.requireAllCharactersAnySchool.join(' ou ')}.`
        );
        return { ...state, logs };
      }
    }

    if (
      cond.minSelfEventAreaCards !== undefined &&
      player.eventArea.length < cond.minSelfEventAreaCards
    ) {
      return state;
    }

    if (cond.minSelfEventAreaFilter) {
      const matchCount = player.eventArea.filter((c) =>
        matchesCardFilter(c.card, cond.minSelfEventAreaFilter!.filter)
      ).length;
      if (matchCount < cond.minSelfEventAreaFilter.count) {
        return state;
      }
    }

    if (cond.requireSelfScoreFewerThanOpp) {
      if (player.scoreArea.length >= opp.scoreArea.length) {
        return state;
      }
    }

    if (
      cond.maxCombinedScoreCards !== undefined &&
      player.scoreArea.length + opp.scoreArea.length > cond.maxCombinedScoreCards
    ) {
      return state;
    }

    if (cond.requireEnteredOnSchool) {
      const prevSc = (context?.enteredOnSchool ?? '').toLowerCase();
      if (!prevSc.includes(cond.requireEnteredOnSchool.toLowerCase())) {
        return state;
      }
    }

    if (cond.requireEnteredOnName) {
      const prevN = (context?.enteredOnName ?? '').toLowerCase();
      if (prevN !== cond.requireEnteredOnName.toLowerCase()) {
        return state;
      }
    }

    if (cond.requireEnteredOnSchoolPos) {
      const prevSc = (context?.enteredOnSchool ?? '').toLowerCase();
      const prevPos = (context?.enteredOnPosition ?? '').toLowerCase();
      const targetPos = cond.requireEnteredOnSchoolPos.position.toLowerCase();
      const posOk = prevPos
        .split(/[\s,/]+/)
        .some((p) => p.trim() === targetPos);
      if (
        !prevSc.includes(cond.requireEnteredOnSchoolPos.school.toLowerCase()) ||
        !posOk
      ) {
        return state;
      }
    }

    if (cond.requireOpponentHasCourtYear) {
      const yTarget = cond.requireOpponentHasCourtYear.toLowerCase();
      const oppTops = [
        topCardOf(opp.court.serve),
        topCardOf(opp.court.receive),
        topCardOf(opp.court.toss),
        topCardOf(opp.court.attack),
        topCardOf(opp.court.block[0]),
        topCardOf(opp.court.block[1]),
        topCardOf(opp.court.block[2]),
      ].filter((c): c is CardInstance => c !== null);
      const hasYear = oppTops.some(
        (c) =>
          (c.card.year ?? '').toLowerCase().includes(yTarget) ||
          (c.card.affiliation ?? '').toLowerCase().includes(yTarget)
      );
      if (!hasYear) return state;
    }

    if (
      cond.maxSelfEventAreaCards !== undefined &&
      player.eventArea.length > cond.maxSelfEventAreaCards
    ) {
      return state;
    }

    if (cond.requireNoSideBlockers) {
      const hasSide =
        state.volley.activeBlockSlots.includes(1) ||
        state.volley.activeBlockSlots.includes(2);
      if (hasSide) return state;
    }

    if (
      cond.requireIncomingSource &&
      state.incomingSource !== cond.requireIncomingSource
    ) {
      return state;
    }

    if (cond.requireEnteredBySkill && !context?.enteredBySkill) {
      return state;
    }

    if (cond.requireActiveCharSchool || cond.requireActiveCharNames) {
      const activeZoneTop = (() => {
        if (state.phase === 'SERVE') return topCardOf(player.court.serve);
        if (state.phase === 'RECEIVE') return topCardOf(player.court.receive);
        if (state.phase === 'TOSS') return topCardOf(player.court.toss);
        if (state.phase === 'ATTACK') return topCardOf(player.court.attack);
        if (state.phase === 'BLOCK') return topCardOf(player.court.block[0]);
        return null;
      })();
      if (cond.requireActiveCharSchool && activeZoneTop) {
        const target = cond.requireActiveCharSchool.toLowerCase();
        const sc = (activeZoneTop.card.school ?? '').toLowerCase();
        const af = (activeZoneTop.card.affiliation ?? '').toLowerCase();
        if (!sc.includes(target) && !af.includes(target)) {
          return state;
        }
      }
      if (cond.requireActiveCharNames && cond.requireActiveCharNames.length > 0) {
        const effName = activeZoneTop
          ? getEffectiveCardName(activeZoneTop).toLowerCase()
          : '';
        const matched = cond.requireActiveCharNames.some((n) =>
          effName.includes(n.toLowerCase())
        );
        if (!matched) return state;
      }
    }
  }

  let nextState: GameState = {
    ...state,
    lastUnmappedCard: parsed.hasUnmappedLogic ? card : state.lastUnmappedCard,
    modifiers: parsed.oncePerTurnKey
      ? {
          ...state.modifiers,
          oncePerTurnUsed: [
            ...(state.modifiers.oncePerTurnUsed ?? []),
            parsed.oncePerTurnKey,
          ],
        }
      : state.modifiers,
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
      if (action.requireActiveSchool) {
        const target = action.requireActiveSchool.toLowerCase();
        const activeTop = (() => {
          if (state.phase === 'SERVE') return topCardOf(player.court.serve);
          if (state.phase === 'RECEIVE') return topCardOf(player.court.receive);
          if (state.phase === 'TOSS') return topCardOf(player.court.toss);
          if (state.phase === 'ATTACK') return topCardOf(player.court.attack);
          if (state.phase === 'BLOCK') return topCardOf(player.court.block[0]);
          return null;
        })();
        if (activeTop) {
          const sc = (activeTop.card.school ?? '').toLowerCase();
          const af = (activeTop.card.affiliation ?? '').toLowerCase();
          if (!sc.includes(target) && !af.includes(target)) {
            continue;
          }
        }
      }

      let totalDelta = action.amount;
      if (action.conditionalExtra && action.stat === 'receive') {
        const curRcv = currentPhaseReceivePower(state, playerId);
        if (curRcv <= action.conditionalExtra.maxCurrentPower) {
          totalDelta += action.conditionalExtra.extraAmount;
        }
      }
      if (action.conditionalScoreCompare) {
        const opp = state.players[getOpponentId(playerId)];
        const myScore = player.scoreArea.length;
        const oppScore = opp.scoreArea.length;
        const mode = action.conditionalScoreCompare.mode;
        const matched =
          (mode === 'fewer_than_opp' && myScore < oppScore) ||
          (mode === 'more_than_opp' && myScore > oppScore) ||
          (mode === 'equal_opp' && myScore === oppScore);
        if (matched) {
          totalDelta += action.conditionalScoreCompare.extraAmount;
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

    if (action.type === 'IF_PHASE_ACTIONS') {
      if (
        action.phases.includes(
          state.phase as 'SERVE' | 'RECEIVE' | 'TOSS' | 'ATTACK' | 'BLOCK'
        )
      ) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('q'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = {
          ...state,
          actionQueue: [...followUps, ...state.actionQueue],
        };
      }
      continue;
    }

    if (action.type === 'REVEAL_TOP_AND_ADD') {
      const revealed = player.deck.slice(0, action.count);
      const restDeck = player.deck.slice(revealed.length);
      if (revealed.length === 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: baralho vazio — revelação pulada.`
        );
        state = { ...state, logs };
        continue;
      }

      const added: CardInstance[] = [];
      const notAdded: CardInstance[] = [];
      for (const c of revealed) {
        if (matchesCardFilter(c.card, action.addFilter)) {
          added.push(c);
        } else {
          notAdded.push(c);
        }
      }

      const nextDeck =
        action.restDestination === 'bottom'
          ? [...restDeck, ...notAdded]
          : restDeck;
      const nextDrop =
        action.restDestination === 'drop'
          ? [...player.dropArea, ...notAdded]
          : player.dropArea;

      const updatedPlayer: PlayerState = {
        ...player,
        deck: nextDeck,
        hand: [...player.hand, ...added],
        dropArea: nextDrop,
      };

      const revealedDesc = revealed.map((c) => c.card.name).join(', ');
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Busca] ${sourceCard.name}: revelou ${revealedDesc} — adicionou ${added.length} à mão.`
      );

      state = {
        ...state,
        players: { ...state.players, [playerId]: updatedPlayer },
        logs,
      };

      if (added.length > 0) {
        state = applyMillOnNonDrawAdd(state, playerId, added.length);
      }

      const followUpActions: EffectAction[] = [];
      if (
        action.onRevealedMatchActions &&
        revealed.some((c) =>
          matchesCardFilter(c.card, action.onRevealedMatchActions!.filter)
        )
      ) {
        followUpActions.push(...action.onRevealedMatchActions.actions);
      }
      if (action.onAddedActions && added.length > 0) {
        followUpActions.push(...action.onAddedActions);
      }
      if (followUpActions.length > 0) {
        const followUps: QueuedEffectItem[] = followUpActions.map((sub) => ({
          id: nextEffectId('q'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = {
          ...state,
          actionQueue: [...followUps, ...state.actionQueue],
        };
      }
      continue;
    }

    if (action.type === 'IF_EVENT_COUNT_ACTIONS') {
      const evCount = player.eventArea.length;
      const okMin = action.minCount === undefined || evCount >= action.minCount;
      const okMax = action.maxCount === undefined || evCount <= action.maxCount;
      const okSchool =
        !action.requireAllCharactersSchool ||
        allCourtCharactersMatchSchool(
          player.court,
          action.requireAllCharactersSchool
        );
      if (okMin && okMax && okSchool) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('q'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'MODIFY_POWER_PER_EVENT_DIV') {
      const steps =
        action.divisor > 0
          ? Math.floor(player.eventArea.length / action.divisor)
          : 0;
      const delta = steps * action.amountPerStep;
      if (delta !== 0) {
        const buffKey =
          action.stat === 'serve'
            ? 'serveBuff'
            : action.stat === 'receive'
              ? 'receiveBuff'
              : action.stat === 'toss'
                ? 'tossBuff'
                : action.stat === 'attack'
                  ? 'attackBuff'
                  : 'blockBuff';
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${action.note ?? sourceCard.name}: +${delta} ${action.stat.toUpperCase()} (${player.eventArea.length} carta(s) na Event Area ÷ ${action.divisor}).`
        );
        state = {
          ...state,
          modifiers: {
            ...state.modifiers,
            [buffKey]: state.modifiers[buffKey] + delta,
          },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'IF_OPP_HAND_ACTIONS') {
      const opp = state.players[getOpponentId(playerId)];
      if (opp.hand.length <= action.maxOppHand) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('q'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_OPP_ORIG_ATK_ACTIONS') {
      const opp = state.players[getOpponentId(playerId)];
      const oppAtk = topCardOf(opp.court.attack);
      const origAtk = oppAtk?.card.stats.attack;
      if (origAtk !== null && origAtk !== undefined && origAtk <= action.maxOrigAtk) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('q'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_INCOMING_OFFENSE_ACTIONS') {
      const okMin =
        action.minOffense === undefined ||
        state.incomingOffense >= action.minOffense;
      const okMax =
        action.maxOffense === undefined ||
        state.incomingOffense <= action.maxOffense;
      if (okMin && okMax) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('q'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'MOVE_SELF_HAND_TO_EVENT_AREA') {
      const targetUid = action.cardUid;
      const inst = targetUid
        ? player.hand.find((c) => c.uid === targetUid)
        : player.hand.find((c) => c.card.id === sourceCard.id);
      if (inst) {
        const updatedPlayer: PlayerState = {
          ...player,
          hand: player.hand.filter((c) => c.uid !== inst.uid),
          eventArea: [...player.eventArea, inst],
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Hand] ${player.name} colocou ${inst.card.name} da mão na Área de Eventos.`
        );
        state = {
          ...state,
          players: { ...state.players, [playerId]: updatedPlayer },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'BACK_ATTACK') {
      let movingCard: CardInstance | null = null;
      let nextCourt = player.court;
      let nextHand = player.hand;
      if (action.fromZone === 'hand') {
        const idx = action.cardUid
          ? player.hand.findIndex((c) => c.uid === action.cardUid)
          : player.hand.findIndex((c) => c.card.id === sourceCard.id);
        if (idx >= 0) {
          movingCard = player.hand[idx];
          nextHand = player.hand.filter((_, i) => i !== idx);
        }
      } else {
        const srcStack = getStack(player.court, action.fromZone);
        if (srcStack.length > 0) {
          movingCard = srcStack[srcStack.length - 1];
          nextCourt = setStack(
            player.court,
            action.fromZone,
            srcStack.slice(0, -1)
          );
        }
      }
      if (movingCard) {
        nextCourt = setStack(nextCourt, 'attack', [
          ...nextCourt.attack,
          movingCard,
        ]);
        const nextMods: PhasePowerModifiers = {
          ...state.modifiers,
          attackEnteredBySkill: true,
        };
        let label = '';
        if (action.power !== undefined) {
          const extra = state.modifiers.backAttackBonus ?? 0;
          const finalAtk = action.power + extra;
          nextMods.statOverrides = {
            ...state.modifiers.statOverrides,
            attack: finalAtk,
          };
          label = `[Back Attack (${action.power})] ${movingCard.card.name} moveu-se para a Área de Ataque com ATK ${finalAtk}!`;
        } else {
          const bonus = action.attackBonus ?? 0;
          nextMods.attackBuff = state.modifiers.attackBuff + bonus;
          label = `[Efeito] ${movingCard.card.name} moveu-se para a Área de Ataque${bonus ? ` (+${bonus} ATK)` : ''}!`;
        }
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          label
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: { ...player, hand: nextHand, court: nextCourt },
          },
          playedCharacterThisPhase:
            state.phase === 'ATTACK' ? true : state.playedCharacterThisPhase,
          modifiers: nextMods,
          logs,
        };
      }
      continue;
    }

    if (action.type === 'PAY_GUTS_MULTI_ZONE') {
      const allEnough = action.perZone.every(
        (req) => countGutsInZones(player.court, [req.zone]) >= req.count
      );
      if (allEnough) {
        let nextCourt = player.court;
        const paidAll: CardInstance[] = [];
        for (const req of action.perZone) {
          const stack = getStack(nextCourt, req.zone);
          const guts = stack.slice(0, -1);
          const top = stack[stack.length - 1];
          const paid = guts.slice(-req.count);
          const kept = guts.slice(0, guts.length - paid.length);
          nextCourt = setStack(nextCourt, req.zone, [...kept, top]);
          paidAll.push(...paid);
        }
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Custo] ${sourceCard.name}: pagou ${paidAll.length} Guts de múltiplas áreas → Descarte.`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: {
              ...player,
              court: nextCourt,
              dropArea: [...player.dropArea, ...paidAll],
            },
          },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'PAY_GUTS_TOTAL_COURT') {
      const allZones: GutsZoneKey[] = [
        'serve',
        'receive',
        'toss',
        'attack',
        'block0',
        'block1',
        'block2',
      ];
      const totalAvail = countGutsInZones(player.court, allZones);
      if (totalAvail >= action.totalCount) {
        let remaining = action.totalCount;
        let nextCourt = player.court;
        const paidAll: CardInstance[] = [];
        for (const z of allZones) {
          if (remaining <= 0) break;
          const stack = getStack(nextCourt, z);
          if (stack.length <= 1) continue;
          const guts = stack.slice(0, -1);
          const top = stack[stack.length - 1];
          const take = Math.min(remaining, guts.length);
          const paid = guts.slice(-take);
          const kept = guts.slice(0, guts.length - take);
          nextCourt = setStack(nextCourt, z, [...kept, top]);
          paidAll.push(...paid);
          remaining -= take;
        }
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Custo] ${sourceCard.name}: pagou ${paidAll.length} Guts da quadra → Descarte.`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: {
              ...player,
              court: nextCourt,
              dropArea: [...player.dropArea, ...paidAll],
            },
          },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'DROP_OWN_EVENT_CARDS') {
      const matching = player.eventArea.filter((inst) =>
        matchesCardFilter(inst.card, action.filter)
      );
      if (matching.length >= action.count) {
        const toDrop = matching.slice(0, action.count);
        const dropUids = new Set(toDrop.map((c) => c.uid));
        const watchCardNo = state.modifiers.drawOnOwnEventDropCardNo;
        const triggeredSelfDraw =
          Boolean(watchCardNo) &&
          toDrop.some((c) => (c.card.baseId ?? c.card.cardNo) === watchCardNo);

        const updatedPlayer: PlayerState = {
          ...player,
          eventArea: player.eventArea.filter((c) => !dropUids.has(c.uid)),
          dropArea: [...player.dropArea, ...toDrop],
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Eventos] ${sourceCard.name}: enviou ${toDrop.length} carta(s) da Área de Eventos ao Descarte.`
        );
        state = {
          ...state,
          players: { ...state.players, [playerId]: updatedPlayer },
          logs,
        };
        const nextQueue: QueuedEffectItem[] = [];
        if (action.onDroppedActions) {
          for (const sub of action.onDroppedActions) {
            nextQueue.push({
              id: nextEffectId('q'),
              playerId,
              sourceCard,
              sourceZone,
              trigger: head.trigger,
              action: sub,
            });
          }
        }
        if (triggeredSelfDraw) {
          nextQueue.push({
            id: nextEffectId('q'),
            playerId,
            sourceCard,
            sourceZone,
            trigger: head.trigger,
            action: { type: 'DRAW_CARDS', count: 1 },
          });
        }
        if (nextQueue.length > 0) {
          state = { ...state, actionQueue: [...nextQueue, ...state.actionQueue] };
        }
      }
      continue;
    }

    if (action.type === 'DROP_ALL_OPP_EVENT_CARDS') {
      const oppId = getOpponentId(playerId);
      const opp = state.players[oppId];
      const toDrop = opp.eventArea.filter((c) =>
        matchesCardFilter(c.card, action.filter)
      );
      if (toDrop.length > 0) {
        const dropUids = new Set(toDrop.map((c) => c.uid));
        const updatedOpp: PlayerState = {
          ...opp,
          eventArea: opp.eventArea.filter((c) => !dropUids.has(c.uid)),
          dropArea: [...opp.dropArea, ...toDrop],
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Eventos] ${sourceCard.name}: enviou ${toDrop.length} carta(s) da Área de Eventos adversária ao Descarte.`
        );
        state = {
          ...state,
          players: { ...state.players, [oppId]: updatedOpp },
          logs,
        };
        if (
          action.bonusActions &&
          action.minDroppedForBonus !== undefined &&
          toDrop.length >= action.minDroppedForBonus
        ) {
          const followUps: QueuedEffectItem[] = action.bonusActions.map((sub) => ({
            id: nextEffectId('q'),
            playerId,
            sourceCard,
            sourceZone,
            trigger: head.trigger,
            action: sub,
          }));
          state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
        }
      }
      continue;
    }

    if (action.type === 'REDUCE_INCOMING_OFFENSE') {
      if (state.pendingDebuffs[playerId].offenseProtected) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Ofensiva adversária protegida contra redução neste turno.`
        );
        state = { ...state, logs };
        continue;
      }
      const nextOffense = Math.max(0, state.incomingOffense - action.amount);
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: Ofensiva adversária reduzida em -${action.amount} (para ${nextOffense}).`
      );
      state = { ...state, incomingOffense: nextOffense, logs };
      continue;
    }

    if (action.type === 'END_BLOCK_TO_RECEIVE') {
      const sideCards = [...player.court.block[1], ...player.court.block[2]];
      const cleanedCourt: PlayerCourt = {
        ...player.court,
        block: [player.court.block[0], [], []],
      };
      const basePlayer: PlayerState = {
        ...player,
        court: cleanedCourt,
        dropArea: [...player.dropArea, ...sideCards],
      };
      const drawRes = drawCardsForPlayer(basePlayer, 1);
      const nextMods = emptyModifiersLocal();
      if (action.receiveBonus) {
        nextMods.receiveCharEnterBonus = action.receiveBonus;
      }
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        'RECEIVE',
        playerId,
        `[Efeito] ${sourceCard.name}: encerrou o Bloqueio e iniciou Draw/Recepção (+${action.receiveBonus ?? 0} RCV ao entrar).`
      );
      state = {
        ...state,
        phase: 'RECEIVE',
        playedCharacterThisPhase: false,
        volley: {
          receiveCharacterName: null,
          tossCharacterName: null,
          activeBlockSlots: [],
        },
        modifiers: nextMods,
        players: { ...state.players, [playerId]: drawRes.player },
        logs,
      };
      continue;
    }

    if (action.type === 'BOUNCE_COURT_TO_HAND') {
      const stack = getStack(player.court, action.zone);
      if (stack.length > 0) {
        const top = stack[stack.length - 1];
        const nextCourt = setStack(player.court, action.zone, stack.slice(0, -1));
        const updatedPlayer: PlayerState = {
          ...player,
          court: nextCourt,
          hand: [...player.hand, top],
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: devolveu ${top.card.name} da quadra para a mão.`
        );
        state = {
          ...state,
          players: { ...state.players, [playerId]: updatedPlayer },
          logs,
        };
        state = applyMillOnNonDrawAdd(state, playerId, 1);
      }
      continue;
    }

    if (action.type === 'ENTER_GUTS_CHAR_TO_ZONE') {
      const searchZones: GutsZoneKey[] = action.fromAnyZone
        ? ['serve', 'receive', 'toss', 'attack', 'block0', 'block1', 'block2']
        : [action.zone];
      let picked: CardInstance | null = null;
      let nextCourt = player.court;
      for (const z of searchZones) {
        const stack = getStack(nextCourt, z);
        if (stack.length <= 1) continue;
        const guts = stack.slice(0, -1);
        const top = stack[stack.length - 1];
        const matchIdx = guts.findIndex(
          (c) => c.card.name.toLowerCase() === action.name.toLowerCase()
        );
        if (matchIdx >= 0) {
          picked = guts[matchIdx];
          const remainingGuts = guts.filter((_, i) => i !== matchIdx);
          nextCourt = setStack(nextCourt, z, [...remainingGuts, top]);
          break;
        }
      }
      if (picked) {
        const destStack = getStack(nextCourt, action.zone);
        nextCourt = setStack(nextCourt, action.zone, [...destStack, picked]);
        let nextMods = state.modifiers;
        if (action.statOverride) {
          nextMods = {
            ...nextMods,
            statOverrides: {
              ...nextMods.statOverrides,
              [action.statOverride.stat]: action.statOverride.value,
            },
          };
        }
        if (action.statBuff) {
          nextMods = applyStatModifier(
            nextMods,
            action.statBuff.stat,
            action.statBuff.amount
          );
        }
        if (action.zone === 'attack') {
          nextMods = { ...nextMods, attackEnteredBySkill: true };
        }
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: colocou ${picked.card.name} dos Guts em ${ZONE_LABELS_PT[action.zone]}.`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: { ...player, court: nextCourt },
          },
          modifiers: nextMods,
          playedCharacterThisPhase:
            (action.zone === 'receive' && state.phase === 'RECEIVE') ||
            (action.zone === 'attack' && state.phase === 'ATTACK')
              ? true
              : state.playedCharacterThisPhase,
          volley:
            action.zone === 'receive'
              ? { ...state.volley, receiveCharacterName: picked.card.name }
              : state.volley,
          logs,
        };
      }
      continue;
    }

    if (action.type === 'SWAP_GUTS_BETWEEN_ZONES') {
      const stackA = getStack(player.court, action.zoneA);
      const stackB = getStack(player.court, action.zoneB);
      if (stackA.length > 1 && stackB.length > 1) {
        const gutsA = stackA.slice(0, -1);
        const topA = stackA[stackA.length - 1];
        const gutsB = stackB.slice(0, -1);
        const topB = stackB[stackB.length - 1];
        const idxA = gutsA.findIndex((c) => matchesCardFilter(c.card, action.filter));
        const idxB = gutsB.findIndex((c) => matchesCardFilter(c.card, action.filter));
        if (idxA >= 0 && idxB >= 0) {
          const nextGutsA = [...gutsA];
          const nextGutsB = [...gutsB];
          const tmp = nextGutsA[idxA];
          nextGutsA[idxA] = nextGutsB[idxB];
          nextGutsB[idxB] = tmp;
          let nextCourt = setStack(player.court, action.zoneA, [
            ...nextGutsA,
            topA,
          ]);
          nextCourt = setStack(nextCourt, action.zoneB, [
            ...nextGutsB,
            topB,
          ]);
          const logs = appendEffectLog(
            state.logs,
            state.setNumber,
            state.phase,
            playerId,
            `[Efeito] ${sourceCard.name}: trocou 1 Guts entre ${ZONE_LABELS_PT[action.zoneA]} e ${ZONE_LABELS_PT[action.zoneB]}.`
          );
          state = {
            ...state,
            players: {
              ...state.players,
              [playerId]: { ...player, court: nextCourt },
            },
            logs,
          };
        }
      }
      continue;
    }

    if (action.type === 'MOVE_SELF_EVENT') {
      const idx = [...player.eventArea]
        .reverse()
        .findIndex((c) => c.card.id === sourceCard.id);
      if (idx >= 0) {
        const realIdx = player.eventArea.length - 1 - idx;
        const moved = player.eventArea[realIdx];
        const restEv = player.eventArea.filter((_, i) => i !== realIdx);
        const updatedPlayer: PlayerState =
          action.destination === 'hand'
            ? { ...player, eventArea: restEv, hand: [...player.hand, moved] }
            : { ...player, eventArea: restEv, deck: [...player.deck, moved] };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Eventos] ${sourceCard.name} movida para ${action.destination === 'hand' ? 'a mão' : 'o fundo do baralho'}.`
        );
        state = {
          ...state,
          players: { ...state.players, [playerId]: updatedPlayer },
          logs,
        };
        if (action.destination === 'hand') {
          state = applyMillOnNonDrawAdd(state, playerId, 1);
        }
      }
      continue;
    }

    if (action.type === 'SELECT_DISTINCT_GUTS_TO_HAND') {
      const zones: GutsZoneKey[] = [
        'serve',
        'receive',
        'toss',
        'attack',
        'block0',
        'block1',
        'block2',
      ];
      let foundZone: GutsZoneKey | null = null;
      let picked: CardInstance[] = [];
      for (const z of zones) {
        const stack = getStack(player.court, z);
        if (stack.length <= 1) continue;
        const matching = stack
          .slice(0, -1)
          .filter((c) => matchesCardFilter(c.card, action.filter));
        const byName = new Map<string, CardInstance>();
        for (const c of matching) {
          if (!byName.has(c.card.name)) byName.set(c.card.name, c);
        }
        if (byName.size >= action.count) {
          foundZone = z;
          picked = Array.from(byName.values()).slice(0, action.count);
          break;
        }
      }
      if (foundZone && picked.length === action.count) {
        const pickedUids = new Set(picked.map((c) => c.uid));
        const stack = getStack(player.court, foundZone);
        const nextStack = stack.filter((c) => !pickedUids.has(c.uid));
        const nextCourt = setStack(player.court, foundZone, nextStack);
        const updatedPlayer: PlayerState = {
          ...player,
          court: nextCourt,
          hand: [...player.hand, ...picked],
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: adicionou ${picked.length} Guts distintos de ${ZONE_LABELS_PT[foundZone]} à mão.`
        );
        state = {
          ...state,
          players: { ...state.players, [playerId]: updatedPlayer },
          logs,
        };
        state = applyMillOnNonDrawAdd(state, playerId, picked.length);
        if (action.onAddedActions && action.onAddedActions.length > 0) {
          const followUps: QueuedEffectItem[] = action.onAddedActions.map((sub) => ({
            id: nextEffectId('q'),
            playerId,
            sourceCard,
            sourceZone,
            trigger: head.trigger,
            action: sub,
          }));
          state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
        }
      }
      continue;
    }

    if (action.type === 'SELECT_DISTINCT_FROM_DROP') {
      const matching = player.dropArea.filter((c) =>
        matchesCardFilter(c.card, action.filter)
      );
      const byName = new Map<string, CardInstance>();
      for (const c of matching) {
        if (!byName.has(c.card.name)) byName.set(c.card.name, c);
      }
      const picked = Array.from(byName.values()).slice(0, action.count);
      if (picked.length > 0) {
        const pickedUids = new Set(picked.map((c) => c.uid));
        const nextDrop = player.dropArea.filter((c) => !pickedUids.has(c.uid));
        const updatedPlayer: PlayerState =
          action.destination === 'hand'
            ? { ...player, dropArea: nextDrop, hand: [...player.hand, ...picked] }
            : { ...player, dropArea: nextDrop, deck: [...player.deck, ...picked] };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Descarte] ${sourceCard.name}: moveu ${picked.length} carta(s) do Descarte para ${action.destination === 'hand' ? 'a mão' : 'o fundo do baralho'}.`
        );
        state = {
          ...state,
          players: { ...state.players, [playerId]: updatedPlayer },
          logs,
        };
        if (action.destination === 'hand') {
          state = applyMillOnNonDrawAdd(state, playerId, picked.length);
        }
        if (action.onSelectedActions && action.onSelectedActions.length > 0) {
          const followUps: QueuedEffectItem[] = action.onSelectedActions.map((sub) => ({
            id: nextEffectId('q'),
            playerId,
            sourceCard,
            sourceZone,
            trigger: head.trigger,
            action: sub,
          }));
          state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
        }
      }
      continue;
    }

    if (action.type === 'DROP_OWN_COURT_CHAR') {
      const stack = getStack(player.court, action.zone);
      if (stack.length > 0) {
        const top = stack[stack.length - 1];
        if (matchesCardFilter(top.card, action.filter)) {
          const nextCourt = setStack(player.court, action.zone, stack.slice(0, -1));
          const updatedPlayer: PlayerState = {
            ...player,
            court: nextCourt,
            dropArea: [...player.dropArea, top],
          };
          const logs = appendEffectLog(
            state.logs,
            state.setNumber,
            state.phase,
            playerId,
            `[Custo] ${sourceCard.name}: enviou ${top.card.name} de ${ZONE_LABELS_PT[action.zone]} ao Descarte.`
          );
          state = {
            ...state,
            players: { ...state.players, [playerId]: updatedPlayer },
            logs,
          };
          if (action.onDroppedActions && action.onDroppedActions.length > 0) {
            const followUps: QueuedEffectItem[] = action.onDroppedActions.map((sub) => ({
              id: nextEffectId('q'),
              playerId,
              sourceCard,
              sourceZone,
              trigger: head.trigger,
              action: sub,
            }));
            state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
          }
        }
      }
      continue;
    }

    if (action.type === 'ADD_NAMED_ATTACK_BUFF') {
      const prevMap = state.modifiers.namedAttackBuffs ?? {};
      const nextMap = {
        ...prevMap,
        [action.name]: (prevMap[action.name] ?? 0) + action.amount,
      };
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: "${action.name}" receberá +${action.amount} ATK ao entrar neste turno.`
      );
      state = {
        ...state,
        modifiers: { ...state.modifiers, namedAttackBuffs: nextMap },
        logs,
      };
      continue;
    }

    if (action.type === 'SET_TURN_FLAGS') {
      const m = state.modifiers;
      state = {
        ...state,
        modifiers: {
          ...m,
          preventParamReduction:
            action.preventParamReduction ?? m.preventParamReduction,
          receiveCharEnterBonus:
            (m.receiveCharEnterBonus ?? 0) + (action.receiveCharEnterBonus ?? 0),
          receiveCharEnterFilter:
            action.receiveCharEnterFilter ?? m.receiveCharEnterFilter,
          tossCharEnterBonus:
            (m.tossCharEnterBonus ?? 0) + (action.tossCharEnterBonus ?? 0),
          banReceiveCharNames: action.banReceiveCharName
            ? [...(m.banReceiveCharNames ?? []), action.banReceiveCharName]
            : m.banReceiveCharNames,
          backAttackBonus:
            (m.backAttackBonus ?? 0) + (action.backAttackBonus ?? 0),
          drawOnOwnEventDropCardNo:
            action.drawOnOwnEventDropCardNo ?? m.drawOnOwnEventDropCardNo,
          opponentNextBlockPenalty:
            (m.opponentNextBlockPenalty ?? 0) +
            (action.opponentNextBlockPenalty ?? 0),
          opponentNextHighRcvPenalty:
            (m.opponentNextHighRcvPenalty ?? 0) +
            (action.opponentNextHighRcvPenalty ?? 0),
          opponentNextCenterBlockerPenalty:
            (m.opponentNextCenterBlockerPenalty ?? 0) +
            (action.opponentNextCenterBlockerPenalty ?? 0),
          opponentNextSetterTossOverride:
            action.opponentNextSetterTossOverride ??
            m.opponentNextSetterTossOverride,
          opponentNextSetterTossPenalty:
            (m.opponentNextSetterTossPenalty ?? 0) +
            (action.opponentNextSetterTossPenalty ?? 0),
          opponentNextLiberoReceivePenalty:
            (m.opponentNextLiberoReceivePenalty ?? 0) +
            (action.opponentNextLiberoReceivePenalty ?? 0),
          opponentNextMaxOrigReceiveAllowed:
            action.opponentNextMaxOrigReceiveAllowed ??
            m.opponentNextMaxOrigReceiveAllowed,
          opponentNextSkipDrawPhase:
            action.opponentNextSkipDrawPhase || m.opponentNextSkipDrawPhase,
          opponentNextSilenceAttackEvents:
            action.opponentNextSilenceAttackEvents ||
            m.opponentNextSilenceAttackEvents,
          opponentNextSilenceBlockers:
            action.opponentNextSilenceBlockers || m.opponentNextSilenceBlockers,
          opponentNextSilenceCenterBlocker:
            action.opponentNextSilenceCenterBlocker ||
            m.opponentNextSilenceCenterBlocker,
          opponentNextSilenceHandReceive:
            action.opponentNextSilenceHandReceive ||
            m.opponentNextSilenceHandReceive,
          opponentNextNullifyStuffed:
            action.opponentNextNullifyStuffed || m.opponentNextNullifyStuffed,
          opponentNextNullifyDeflection:
            action.opponentNextNullifyDeflection ||
            m.opponentNextNullifyDeflection,
          opponentNextOffenseProtected:
            action.opponentNextOffenseProtected || m.opponentNextOffenseProtected,
          opponentNextBlockOutMaxOrigBlock:
            action.opponentNextBlockOutMaxOrigBlock ??
            m.opponentNextBlockOutMaxOrigBlock,
          opponentNextDrawOnHighBlocker:
            action.opponentNextDrawOnHighBlocker ||
            m.opponentNextDrawOnHighBlocker,
          opponentNextOnLostRecycle:
            action.opponentNextOnLostRecycle ?? m.opponentNextOnLostRecycle,
          aobaEnterBonus: action.aobaEnterBonus || m.aobaEnterBonus,
          opponentNextNoAbilityReceivePenalty:
            (m.opponentNextNoAbilityReceivePenalty ?? 0) +
            (action.opponentNextNoAbilityReceivePenalty ?? 0),
          opponentNextSilenceReceiveOnly:
            action.opponentNextSilenceReceiveOnly ||
            m.opponentNextSilenceReceiveOnly,
          opponentNextSilenceBlockEvents:
            action.opponentNextSilenceBlockEvents ||
            m.opponentNextSilenceBlockEvents,
          opponentNextZeroCenterBlockerBlock:
            action.opponentNextZeroCenterBlockerBlock ||
            m.opponentNextZeroCenterBlockerBlock,
          opponentNextBanAttackMBFromHand:
            action.opponentNextBanAttackMBFromHand ||
            m.opponentNextBanAttackMBFromHand,
          opponentNextBanBlockMBFromHand:
            action.opponentNextBanBlockMBFromHand ||
            m.opponentNextBanBlockMBFromHand,
          opponentNextBanSetterInSet:
            action.opponentNextBanSetterInSet || m.opponentNextBanSetterInSet,
          opponentNextBanNonDrawHandAdd:
            action.opponentNextBanNonDrawHandAdd ||
            m.opponentNextBanNonDrawHandAdd,
          opponentNextDiscardOnNonDrawAdd:
            action.opponentNextDiscardOnNonDrawAdd ||
            m.opponentNextDiscardOnNonDrawAdd,
          opponentNextOppDrawOnNonDrawAdd:
            action.opponentNextOppDrawOnNonDrawAdd ||
            m.opponentNextOppDrawOnNonDrawAdd,
          opponentNextOppDrawOnAnyHandAdd:
            action.opponentNextOppDrawOnAnyHandAdd ||
            m.opponentNextOppDrawOnAnyHandAdd,
          opponentNextDropFirstSideBlocker:
            action.opponentNextDropFirstSideBlocker ||
            m.opponentNextDropFirstSideBlocker,
          opponentNextOnLostDrawTo7:
            action.opponentNextOnLostDrawTo7 || m.opponentNextOnLostDrawTo7,
          opponentNextOnLostPutKarasunoGuts:
            action.opponentNextOnLostPutKarasunoGuts ||
            m.opponentNextOnLostPutKarasunoGuts,
        },
      };
      continue;
    }

    if (action.type === 'MILL_COUNT_EVENTS') {
      const milled = player.deck.slice(0, action.count);
      const restDeck = player.deck.slice(milled.length);
      const eventCount = milled.filter((c) => c.card.cardType === 'Event').length;
      const updatedPlayer: PlayerState = {
        ...player,
        deck: restDeck,
        dropArea: [...player.dropArea, ...milled],
      };
      const followUps: QueuedEffectItem[] = [];
      for (const tier of action.tiers) {
        const hit =
          tier.exactEvents !== undefined
            ? eventCount === tier.exactEvents
            : eventCount >= tier.minEvents;
        if (hit) {
          for (const sub of tier.actions) {
            followUps.push({
              id: nextEffectId('mill_ev'),
              playerId,
              sourceCard,
              sourceZone,
              trigger: head.trigger,
              action: sub,
            });
          }
        }
      }
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Topo→Descarte] ${sourceCard.name}: Enviou ${milled.length} carta(s) ao Descarte (${eventCount} Evento(s) encontrado(s)).`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: updatedPlayer },
        actionQueue: [...followUps, ...state.actionQueue],
        logs,
      };
      continue;
    }

    if (action.type === 'SYNCHRONIZED_ATTACK') {
      if (!allCourtCharactersMatchSchool(player.court, action.school)) {
        continue;
      }
      const allZones: GutsZoneKey[] = [
        'serve',
        'receive',
        'toss',
        'attack',
        'block0',
        'block1',
        'block2',
      ];
      let nextCourt = player.court;
      const paidCards: CardInstance[] = [];
      const seenNames = new Set<string>();
      for (const z of allZones) {
        if (paidCards.length >= action.maxPay) break;
        const stack = getStack(nextCourt, z);
        if (stack.length <= 1) continue;
        const guts = stack.slice(0, -1);
        const top = stack[stack.length - 1];
        const kept: CardInstance[] = [];
        for (const g of guts) {
          const gSchool = `${g.card.school ?? ''} ${g.card.affiliation ?? ''}`.toLowerCase();
          const eligible =
            paidCards.length < action.maxPay &&
            gSchool.includes(action.school.toLowerCase()) &&
            g.card.name.toLowerCase() !== action.excludeName.toLowerCase() &&
            !seenNames.has(g.card.name);
          if (eligible) {
            seenNames.add(g.card.name);
            paidCards.push(g);
          } else {
            kept.push(g);
          }
        }
        nextCourt = setStack(nextCourt, z, [...kept, top]);
      }
      const bonus = seenNames.size;
      if (paidCards.length > 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Synchronized Attack <${action.school}> (${action.maxPay})] ${sourceCard.name}: pagou ${paidCards.length} Guts de nomes distintos → +${bonus} ATK!`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: {
              ...player,
              court: nextCourt,
              dropArea: [...player.dropArea, ...paidCards],
            },
          },
          modifiers: applyStatModifier(state.modifiers, 'attack', bonus),
          logs,
        };
      }
      continue;
    }

    if (action.type === 'PAY_GUTS_DISTINCT_BONUS') {
      const targetZones = resolveZonesForItem(action.zones, sourceZone);
      const paid = payGutsFromZones(player, action.count, targetZones);
      let nextMods = state.modifiers;
      let detail = '';
      if (paid.paidCards.length === action.count) {
        const allMatch = paid.paidCards.every((c) =>
          matchesCardFilter(c.card, action.filter)
        );
        const distinctNames = new Set(paid.paidCards.map((c) => c.card.name));
        if (action.mode === 'sum_block_to_receive') {
          if (allMatch && distinctNames.size === action.count) {
            const sumBlk = paid.paidCards.reduce(
              (s, c) => s + (c.card.stats.block ?? 0),
              0
            );
            nextMods = applyStatModifier(nextMods, action.stat, sumBlk);
            detail = ` — ${action.count} nomes distintos → +${sumBlk} ${action.stat.toUpperCase()}!`;
          }
        } else if (action.mode === 'fixed_if_distinct') {
          if (allMatch && distinctNames.size === action.count) {
            const amt = action.baseAmount ?? 0;
            nextMods = applyStatModifier(nextMods, action.stat, amt);
            detail = ` — ${action.count} nomes distintos → +${amt} ${action.stat.toUpperCase()}!`;
          }
        } else if (action.mode === 'fixed_plus_no_ability_bonus') {
          const baseAmt = action.baseAmount ?? 0;
          const allBonus =
            action.bonusFilter &&
            paid.paidCards.every((c) =>
              matchesCardFilter(c.card, action.bonusFilter)
            );
          const total = baseAmt + (allBonus ? (action.bonusAmount ?? 0) : 0);
          nextMods = applyStatModifier(nextMods, action.stat, total);
          detail = ` → +${total} ${action.stat.toUpperCase()}!`;
        }
      }
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Custo] ${sourceCard.name}: Pagou ${paid.paidCount} Guts (${paid.fromLabels.join(', ') || '0'})${detail}`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: paid.player },
        modifiers: nextMods,
        logs,
      };
      continue;
    }

    if (action.type === 'PLAY_CHAR_FROM_DROP_TO_ZONE') {
      const enterOne = (
        curState: GameState,
        flt: CardFilterSpec
      ): GameState => {
        const p = curState.players[playerId];
        const idx = p.dropArea.findIndex((c) => matchesCardFilter(c.card, flt));
        if (idx < 0) return curState;
        const picked = p.dropArea[idx];
        const nextDrop = p.dropArea.filter((_, i) => i !== idx);
        let destZone: GutsZoneKey | null = null;
        let nextVolley = { ...curState.volley };
        if (action.zone === 'side-blocker') {
          const maxBlk = curState.pendingDebuffs[playerId].maxBlockers ?? 3;
          const nextSlot = [1, 2].find(
            (s) => !nextVolley.activeBlockSlots.includes(s)
          );
          const alreadyName = nextVolley.activeBlockSlots.some(
            (s) => topCardOf(p.court.block[s])?.card.name === picked.card.name
          );
          if (
            nextSlot === undefined ||
            nextVolley.activeBlockSlots.length >= maxBlk ||
            alreadyName
          ) {
            return curState;
          }
          destZone = nextSlot === 1 ? 'block1' : 'block2';
          nextVolley.activeBlockSlots = [
            ...nextVolley.activeBlockSlots,
            nextSlot,
          ];
        } else {
          destZone = action.zone;
        }
        const stack = getStack(p.court, destZone);
        const nextCourt = setStack(p.court, destZone, [...stack, picked]);
        let nextMods = curState.modifiers;
        if (action.statOverride) {
          nextMods = {
            ...nextMods,
            statOverrides: {
              ...nextMods.statOverrides,
              [action.statOverride.stat]: action.statOverride.value,
            },
          };
        }
        if (action.statBuff) {
          nextMods = applyStatModifier(
            nextMods,
            action.statBuff.stat,
            action.statBuff.amount
          );
        }
        if (destZone === 'attack') {
          nextMods = { ...nextMods, attackEnteredBySkill: true };
        }
        const logs = appendEffectLog(
          curState.logs,
          curState.setNumber,
          curState.phase,
          playerId,
          `[Descarte→Quadra] ${sourceCard.name}: entrou ${picked.card.name} em ${ZONE_LABELS_PT[destZone]}.`
        );
        let afterEnter: GameState = {
          ...curState,
          players: {
            ...curState.players,
            [playerId]: { ...p, dropArea: nextDrop, court: nextCourt },
          },
          playedCharacterThisPhase:
            (destZone === 'serve' && curState.phase === 'SERVE') ||
            (destZone === 'attack' && curState.phase === 'ATTACK') ||
            (destZone === 'receive' && curState.phase === 'RECEIVE') ||
            (destZone === 'toss' && curState.phase === 'TOSS')
              ? true
              : curState.playedCharacterThisPhase,
          volley: nextVolley,
          modifiers: nextMods,
          logs,
        };
        const enterTrigger: EffectTrigger =
          destZone === 'serve'
            ? 'ON_SERVE'
            : destZone === 'receive'
              ? 'ON_RECEIVE'
              : destZone === 'toss'
                ? 'ON_TOSS'
                : destZone === 'attack'
                  ? 'ON_ATTACK'
                  : 'ON_BLOCK';
        afterEnter = enqueueTriggerEffects(
          afterEnter,
          playerId,
          picked.card,
          enterTrigger,
          destZone,
          rng,
          {
            enteredFromHand: false,
            enteredBySkill: true,
            isSideBlocker: destZone === 'block1' || destZone === 'block2',
          }
        );
        return afterEnter;
      };
      state = enterOne(state, action.filter);
      if (action.secondFilter) {
        state = enterOne(state, action.secondFilter);
      }
      continue;
    }

    if (action.type === 'SHUFFLE_DECK') {
      const shuffled = shuffleWithRng(player.deck, rng);
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Baralho] ${sourceCard.name}: embaralhou o baralho.`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: { ...player, deck: shuffled } },
        logs,
      };
      continue;
    }

    if (action.type === 'RECYCLE_SCHOOL_TO_DECK') {
      const target = action.school.toLowerCase();
      const allCourtOk = allCourtCharactersMatchSchool(
        player.court,
        action.school
      );
      const allDropOk = player.dropArea.every((c) => {
        const s = `${c.card.school ?? ''} ${c.card.affiliation ?? ''}`.toLowerCase();
        return s.includes(target);
      });
      if (allCourtOk && allDropOk) {
        const matchEv = player.eventArea.filter((c) =>
          `${c.card.school ?? ''} ${c.card.affiliation ?? ''}`
            .toLowerCase()
            .includes(target)
        );
        const keepEv = player.eventArea.filter(
          (c) => !matchEv.some((m) => m.uid === c.uid)
        );
        const recycled = [...matchEv, ...player.dropArea];
        const nextDeck = shuffleWithRng([...player.deck, ...recycled], rng);
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Baralho] ${sourceCard.name}: devolveu ${recycled.length} carta(s) de ${action.school} (Eventos + Descarte) ao baralho e embaralhou!`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: {
              ...player,
              eventArea: keepEv,
              dropArea: [],
              deck: nextDeck,
            },
          },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'BOTH_DRAW') {
      const oppId = getOpponentId(playerId);
      const selfRes = drawCardsForPlayer(player, action.count);
      const oppRes = drawCardsForPlayer(state.players[oppId], action.count);
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Compra] ${sourceCard.name}: ${player.name} comprou ${selfRes.drawn.length} e ${oppRes.player.name} comprou ${oppRes.drawn.length}.`
      );
      state = {
        ...state,
        players: {
          ...state.players,
          [playerId]: selfRes.player,
          [oppId]: oppRes.player,
        },
        logs,
      };
      continue;
    }

    if (action.type === 'DROP_OPP_GUTS_BY_NAME') {
      const oppId = getOpponentId(playerId);
      const opp = state.players[oppId];
      const allZones: GutsZoneKey[] = [
        'serve',
        'receive',
        'toss',
        'attack',
        'block0',
        'block1',
        'block2',
      ];
      let nextCourt = opp.court;
      const dropped: CardInstance[] = [];
      for (const z of allZones) {
        if (dropped.length >= action.maxCount) break;
        const stack = getStack(nextCourt, z);
        if (stack.length <= 1) continue;
        const guts = stack.slice(0, -1);
        const top = stack[stack.length - 1];
        const kept: CardInstance[] = [];
        for (const g of guts) {
          if (
            dropped.length < action.maxCount &&
            g.card.name.toLowerCase() === action.name.toLowerCase()
          ) {
            dropped.push(g);
          } else {
            kept.push(g);
          }
        }
        nextCourt = setStack(nextCourt, z, [...kept, top]);
      }
      if (dropped.length > 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: descartou ${dropped.length} "${action.name}" dos Guts adversários!`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [oppId]: {
              ...opp,
              court: nextCourt,
              dropArea: [...opp.dropArea, ...dropped],
            },
          },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'SWAP_HAND_AND_ZONE_GUTS') {
      const stack = getStack(player.court, action.zone);
      if (stack.length > 1) {
        const guts = stack.slice(0, -1);
        const top = stack[stack.length - 1];
        const hIdx = player.hand.findIndex((c) =>
          matchesCardFilter(c.card, action.filter)
        );
        const gIdx = guts.findIndex((c) =>
          matchesCardFilter(c.card, action.filter)
        );
        if (hIdx >= 0 && gIdx >= 0) {
          const fromHand = player.hand[hIdx];
          const fromGuts = guts[gIdx];
          const nextHand = [...player.hand];
          nextHand[hIdx] = fromGuts;
          const nextGuts = [...guts];
          nextGuts[gIdx] = fromHand;
          const nextCourt = setStack(player.court, action.zone, [
            ...nextGuts,
            top,
          ]);
          const logs = appendEffectLog(
            state.logs,
            state.setNumber,
            state.phase,
            playerId,
            `[Efeito] ${sourceCard.name}: trocou ${fromHand.card.name} (mão) por ${fromGuts.card.name} (Guts de ${ZONE_LABELS_PT[action.zone]}).`
          );
          state = {
            ...state,
            players: {
              ...state.players,
              [playerId]: { ...player, hand: nextHand, court: nextCourt },
            },
            logs,
          };
          state = applyMillOnNonDrawAdd(state, playerId, 1);
        }
      }
      continue;
    }

    if (action.type === 'BOUNCE_AND_PLAY_FROM_HAND') {
      const stack = getStack(player.court, action.zone);
      if (stack.length > 0) {
        const bounced = stack[stack.length - 1];
        let nextCourt = setStack(player.court, action.zone, stack.slice(0, -1));
        let nextHand = [...player.hand, bounced];
        let nextMods = state.modifiers;
        let nextVolley = { ...state.volley };
        const pIdx = nextHand.findIndex(
          (c) =>
            c.card.name.toLowerCase() === action.playName.toLowerCase() &&
            c.uid !== bounced.uid
        );
        if (pIdx >= 0) {
          const entered = nextHand[pIdx];
          nextHand = nextHand.filter((_, i) => i !== pIdx);
          nextCourt = setStack(nextCourt, action.zone, [
            ...getStack(nextCourt, action.zone),
            entered,
          ]);
          if (action.zone === 'toss') {
            nextVolley.tossCharacterName = entered.card.name;
          }
          if (action.setStatOverride) {
            nextMods = {
              ...nextMods,
              statOverrides: {
                ...nextMods.statOverrides,
                [action.setStatOverride.stat]: action.setStatOverride.value,
              },
            };
          }
        }
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: devolveu ${bounced.card.name} à mão e colocou "${action.playName}" em ${ZONE_LABELS_PT[action.zone]}!`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: { ...player, hand: nextHand, court: nextCourt },
          },
          modifiers: nextMods,
          volley: nextVolley,
          logs,
        };
        state = applyMillOnNonDrawAdd(state, playerId, 1);
      }
      continue;
    }

    if (action.type === 'PUT_DROP_TO_EVENT_AREA') {
      const idx = player.dropArea.findIndex((c) =>
        matchesCardFilter(c.card, action.filter)
      );
      if (idx >= 0) {
        const moved = player.dropArea[idx];
        const nextDrop = player.dropArea.filter((_, i) => i !== idx);
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Descarte→Eventos] ${sourceCard.name}: colocou ${moved.card.name} na Área de Eventos.`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: {
              ...player,
              dropArea: nextDrop,
              eventArea: [...player.eventArea, moved],
            },
          },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'IF_DROP_DISTINCT_CHARS') {
      const target = action.school.toLowerCase();
      const names = new Set<string>();
      for (const c of player.dropArea) {
        if (c.card.cardType !== 'Character') continue;
        const s = `${c.card.school ?? ''} ${c.card.affiliation ?? ''}`.toLowerCase();
        if (s.includes(target)) names.add(c.card.name);
      }
      if (names.size >= action.minDistinct) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_drop'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_EVENT_NAME_COUNT') {
      const cnt = player.eventArea.filter(
        (c) => c.card.name.toLowerCase() === action.cardName.toLowerCase()
      ).length;
      if (
        cnt >= action.minCount &&
        (action.maxCount === undefined || cnt <= action.maxCount)
      ) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_evn'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_CURRENT_POWER_AT_LEAST') {
      const top =
        action.stat === 'attack'
          ? topCardOf(player.court.attack)
          : action.stat === 'receive'
            ? topCardOf(player.court.receive)
            : action.stat === 'serve'
              ? topCardOf(player.court.serve)
              : action.stat === 'toss'
                ? topCardOf(player.court.toss)
                : topCardOf(player.court.block[0]);
      const base = top ? (top.card.stats[action.stat] ?? 0) : 0;
      const buff =
        action.stat === 'attack'
          ? state.modifiers.attackBuff
          : action.stat === 'receive'
            ? state.modifiers.receiveBuff
            : action.stat === 'serve'
              ? state.modifiers.serveBuff
              : action.stat === 'toss'
                ? state.modifiers.tossBuff
                : state.modifiers.blockBuff;
      const curVal =
        state.modifiers.statOverrides[action.stat] ?? base + buff;
      if (curVal >= action.minPower) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_pwr'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_RECEIVE_AND_TOSS_NAMES') {
      const rcvTop = topCardOf(player.court.receive);
      const tossTop = topCardOf(player.court.toss);
      if (
        rcvTop &&
        tossTop &&
        getEffectiveCardName(rcvTop).toLowerCase() ===
          action.receiveName.toLowerCase() &&
        getEffectiveCardName(tossTop).toLowerCase() ===
          action.tossName.toLowerCase()
      ) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_rt'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_ATTACK_ENTERED_BY_SKILL') {
      if (state.modifiers.attackEnteredBySkill) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_atk_sk'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_SELF_HAND_MAX') {
      if (player.hand.length <= action.maxHand) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_hmax'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_ALL_CHARS_SCHOOL') {
      if (allCourtCharactersMatchSchool(player.court, action.school)) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_allsc'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_ZONE_CHAR_NAME') {
      const targetNames = action.names.map((n) => n.toLowerCase());
      const matched = action.zones.some((z) => {
        const top = topCardOf(getStack(player.court, z));
        return top !== null && targetNames.includes(getEffectiveCardName(top).toLowerCase());
      });
      if (matched) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_zname'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'MILL_AND_ADD_ONE') {
      const milled = player.deck.slice(0, action.count);
      const restDeck = player.deck.slice(milled.length);
      const matchIdx = milled.findIndex((c) =>
        matchesCardFilter(c.card, action.filter)
      );
      const added = matchIdx >= 0 ? [milled[matchIdx]] : [];
      const toDrop = milled.filter((_, i) => i !== matchIdx);
      const updatedPlayer: PlayerState = {
        ...player,
        deck: restDeck,
        hand: [...player.hand, ...added],
        dropArea: [...player.dropArea, ...toDrop],
      };
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Topo→Descarte] ${sourceCard.name}: dropou ${milled.length} do topo${added.length ? ` e pegou ${added[0].card.name}` : ''}.`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: updatedPlayer },
        logs,
      };
      if (added.length > 0) {
        state = applyMillOnNonDrawAdd(state, playerId, added.length);
      }
      continue;
    }

    if (action.type === 'SEARCH_TOP_TWO_STEP') {
      const revealed = player.deck.slice(0, action.lookCount);
      const restDeck = player.deck.slice(revealed.length);
      if (revealed.length === 0) continue;
      const firstMatch = revealed.find((c) =>
        matchesCardFilter(c.card, action.firstFilter)
      );
      const added: CardInstance[] = [];
      let remaining = revealed;
      if (firstMatch) {
        added.push(firstMatch);
        remaining = remaining.filter((c) => c.uid !== firstMatch.uid);
        const secondMatch = remaining.find((c) =>
          matchesCardFilter(c.card, action.secondFilter)
        );
        if (secondMatch) {
          added.push(secondMatch);
          remaining = remaining.filter((c) => c.uid !== secondMatch.uid);
        }
      }
      const updatedPlayer: PlayerState = {
        ...player,
        deck: [...restDeck, ...remaining],
        hand: [...player.hand, ...added],
      };
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Busca] ${sourceCard.name}: olhou ${revealed.length} do topo e adicionou ${added.length} carta(s) à mão.`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: updatedPlayer },
        logs,
      };
      if (added.length > 0) {
        state = applyMillOnNonDrawAdd(state, playerId, added.length);
      }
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
      const fromZone: GutsZoneKey =
        sourceZone === 'receive' ? 'receive' : 'attack';
      const srcStack = getStack(player.court, fromZone);
      const topSrc = srcStack.length > 0 ? srcStack[srcStack.length - 1] : null;
      const nextSideSlot = [1, 2].find(
        (idx) => !state.volley.activeBlockSlots.includes(idx)
      );
      const maxBlk = state.pendingDebuffs[playerId].maxBlockers ?? 3;
      const alreadyBlocking = state.volley.activeBlockSlots.some(
        (idx) => topCardOf(player.court.block[idx])?.card.name === action.cardName
      );

      if (
        topSrc &&
        topSrc.card.name === action.cardName &&
        nextSideSlot !== undefined &&
        state.volley.activeBlockSlots.length < maxBlk &&
        !alreadyBlocking
      ) {
        const remainingSrc = srcStack.slice(0, -1);
        const sideKey: GutsZoneKey = nextSideSlot === 1 ? 'block1' : 'block2';
        let nextCourt = setStack(player.court, fromZone, remainingSrc);
        nextCourt = setStack(nextCourt, sideKey, [
          ...getStack(nextCourt, sideKey),
          topSrc,
        ]);
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Entrou de ${ZONE_LABELS_PT[fromZone]} como Bloqueador Lateral (BLK ${topSrc.card.stats.block ?? 0})!`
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
          !tossTop ||
          !atkTop ||
          getEffectiveCardName(tossTop) !== action.requireCombo.tossName ||
          getEffectiveCardName(atkTop) !== action.requireCombo.attackName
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

    if (action.type === 'SET_CARD_ALIAS') {
      const zone = action.zone;
      const stack = getStack(player.court, zone);
      if (stack.length > 0) {
        const top = stack[stack.length - 1];
        const aliased: CardInstance = { ...top, aliasName: action.aliasName };
        const nextCourt = setStack(player.court, zone, [
          ...stack.slice(0, -1),
          aliased,
        ]);
        const nextVolley = { ...state.volley };
        if (zone === 'receive') nextVolley.receiveCharacterName = action.aliasName;
        if (zone === 'toss') nextVolley.tossCharacterName = action.aliasName;
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Nome Duplo] ${sourceCard.name} agora conta como "${action.aliasName}" até a End Phase.`
        );
        state = {
          ...state,
          players: {
            ...state.players,
            [playerId]: { ...player, court: nextCourt },
          },
          volley: nextVolley,
          logs,
        };
      }
      continue;
    }

    if (action.type === 'DEFLECTION') {
      if (state.pendingDebuffs[playerId].nullifyDeflection) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Deflection] ${sourceCard.name}: [Deflection] anulado por efeito adversário neste turno.`
        );
        state = { ...state, logs };
        continue;
      }
      const reducedOffense = state.pendingDebuffs[playerId].offenseProtected
        ? state.incomingOffense
        : Math.max(0, state.incomingOffense - action.amount);
      const sideCards = [...player.court.block[1], ...player.court.block[2]];
      const cleanedCourt: PlayerCourt = {
        ...player.court,
        block: [player.court.block[0], [], []],
      };
      const basePlayer: PlayerState = {
        ...player,
        court: cleanedCourt,
        dropArea: [...player.dropArea, ...sideCards],
      };
      const drawRes = drawCardsForPlayer(basePlayer, 1);
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        'RECEIVE',
        playerId,
        `[Deflection (${action.amount})] ${sourceCard.name}: Ofensiva adversária reduzida para ${reducedOffense}! Bloqueio encerrado → ${player.name} comprou ${drawRes.drawn.length} carta e entra em RECEPÇÃO.`
      );
      state = {
        ...state,
        phase: 'RECEIVE',
        incomingOffense: reducedOffense,
        incomingSource: 'ATTACK',
        playedCharacterThisPhase: false,
        volley: {
          receiveCharacterName: null,
          tossCharacterName: null,
          activeBlockSlots: [],
        },
        modifiers: emptyModifiersLocal(),
        players: {
          ...state.players,
          [playerId]: drawRes.player,
        },
        actionQueue: [],
        logs,
      };
      break;
    }

    if (action.type === 'SET_FEINT') {
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Feint (${action.power})] ${sourceCard.name}: Ofensiva será definida em ${action.power} e o oponente não poderá Bloquear!`
      );
      state = {
        ...state,
        modifiers: {
          ...state.modifiers,
          feintOverride: action.power,
          opponentNextCannotBlock: true,
        },
        logs,
      };
      continue;
    }

    if (action.type === 'SETTER_DUMP') {
      const oppId = getOpponentId(playerId);
      const oppPlayer = state.players[oppId];
      const oppDraw = drawCardsForPlayer(oppPlayer, 1);
      const clearedSelf: PlayerState = {
        ...player,
        court: clearCourtAliases(player.court),
      };
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        'RECEIVE',
        playerId,
        `[Setter Dump (${action.power})] ${sourceCard.name}: Ofensiva definida em ${action.power} (pula Ataque, oponente não pode Bloquear)! ${oppPlayer.name} comprou ${oppDraw.drawn.length} carta e entra em RECEPÇÃO.`
      );
      state = {
        ...state,
        phase: 'RECEIVE',
        activePlayer: oppId,
        incomingOffense: action.power,
        incomingSource: 'ATTACK',
        playedCharacterThisPhase: false,
        volley: {
          receiveCharacterName: null,
          tossCharacterName: null,
          activeBlockSlots: [],
        },
        modifiers: emptyModifiersLocal(),
        pendingDebuffs: {
          ...state.pendingDebuffs,
          [playerId]: {
            attackPenalty: 0,
            tossPenalty: 0,
            receivePenalty: 0,
            maxBlockers: null,
            cannotBlock: false,
            minBlockRequired: null,
            silenceReceiveAndSet: false,
            millOnNonDrawAdd: 0,
          },
          [oppId]: {
            attackPenalty: state.modifiers.opponentNextAttackPenalty,
            tossPenalty: state.modifiers.opponentNextTossPenalty,
            receivePenalty: state.modifiers.opponentNextReceivePenalty,
            maxBlockers: state.modifiers.opponentNextMaxBlockers,
            cannotBlock: true,
            minBlockRequired: state.modifiers.opponentNextMinBlockRequired,
            silenceReceiveAndSet: state.modifiers.opponentNextSilenceReceiveAndSet,
            millOnNonDrawAdd: state.modifiers.opponentNextMillOnNonDrawAdd,
          },
        },
        players: {
          ...state.players,
          [playerId]: clearedSelf,
          [oppId]: oppDraw.player,
        },
        actionQueue: [],
        logs,
      };
      break;
    }

    if (action.type === 'MILL_TOP_DECK') {
      // Official FAQ: mandatory deck-top cost CANNOT be paid partially if deck.length < count!
      if (action.isCost && player.deck.length < action.count) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Custo] ${sourceCard.name}: Baralho possui apenas ${player.deck.length} carta(s) (requer ${action.count} do topo).`
        );
        state = { ...state, logs };
        continue;
      }

      const milled = player.deck.slice(0, action.count);
      const restDeck = player.deck.slice(milled.length);
      const updatedPlayer: PlayerState = {
        ...player,
        deck: restDeck,
        dropArea: [...player.dropArea, ...milled],
      };

      const allMatched =
        action.matchAllFilter !== undefined
          ? milled.length > 0 &&
            milled.every((inst) =>
              matchesCardFilter(inst.card, action.matchAllFilter)
            )
          : false;

      const followUps: QueuedEffectItem[] =
        allMatched && action.onAllMatchedActions?.length
          ? action.onAllMatchedActions.map((sub) => ({
              id: nextEffectId('mill'),
              playerId,
              sourceCard,
              sourceZone,
              trigger: head.trigger,
              action: sub,
            }))
          : [];

      const namesText =
        milled.length > 0
          ? milled.map((c) => c.card.name).join(', ')
          : '0 cartas (Baralho vazio)';
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Topo→Descarte] ${sourceCard.name}: Enviou [${namesText}] do topo do baralho ao Descarte${action.matchAllFilter ? (allMatched ? ' (condição atendida!)' : ' (condição não atendida)') : ''}.`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: updatedPlayer },
        actionQueue: [...followUps, ...state.actionQueue],
        logs,
      };
      continue;
    }

    if (action.type === 'PAY_GUTS_CHECK_FILTER') {
      const targetZones = resolveZonesForItem(action.zones, sourceZone);
      const paid = payGutsFromZones(player, action.count, targetZones);
      let blockNamesOk = true;
      if (action.requireBlockNames && action.requireBlockNames.length > 0) {
        const curBlockNames = [0, 1, 2]
          .map((idx) => topCardOf(paid.player.court.block[idx]))
          .filter((c): c is CardInstance => c !== null)
          .map((c) => getEffectiveCardName(c).toLowerCase());
        blockNamesOk = action.requireBlockNames.every((n) =>
          curBlockNames.includes(n.toLowerCase())
        );
      }
      const matched =
        paid.paidCards.length === action.count &&
        paid.paidCards.every((inst) =>
          matchesCardFilter(inst.card, action.filter)
        ) &&
        blockNamesOk;

      const followUps: QueuedEffectItem[] =
        matched && action.onMatchedActions.length > 0
          ? action.onMatchedActions.map((sub) => ({
              id: nextEffectId('guts_ok'),
              playerId,
              sourceCard,
              sourceZone,
              trigger: head.trigger,
              action: sub,
            }))
          : [];

      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Custo] ${sourceCard.name}: Pagou ${paid.paidCount} Guts (${paid.fromLabels.join(', ') || '0'})${matched ? ` — carta ${action.filter.label} confirmada!` : ' — não atendeu ao filtro.'}`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: paid.player },
        actionQueue: [...followUps, ...state.actionQueue],
        logs,
      };
      continue;
    }

    if (action.type === 'SHUFFLE_OPPONENT_HAND_DRAW') {
      const oppId = getOpponentId(playerId);
      const opp = state.players[oppId];
      const combined = shuffleWithRng([...opp.deck, ...opp.hand], rng);
      const oppShuffled: PlayerState = {
        ...opp,
        hand: [],
        deck: combined,
      };
      const drawRes = drawCardsForPlayer(oppShuffled, action.drawCount);
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: ${opp.name} embaralhou a mão no baralho e comprou ${drawRes.drawn.length} carta(s).`
      );
      state = {
        ...state,
        players: { ...state.players, [oppId]: drawRes.player },
        logs,
      };
      continue;
    }

    if (action.type === 'OPPONENT_DISCARD_HAND') {
      const oppId = getOpponentId(playerId);
      const opp = state.players[oppId];
      if (opp.hand.length >= action.minOppHand) {
        const oppItem: QueuedEffectItem = {
          id: nextEffectId('opp_disc'),
          playerId: oppId,
          sourceCard,
          trigger: 'ON_PLAY',
          action: {
            type: 'SELECT_FROM_HAND',
            minPick: Math.min(action.count, opp.hand.length),
            maxPick: Math.min(action.count, opp.hand.length),
            destination: 'drop',
            promptTitle: `${sourceCard.name} — Oponente Descarta ${action.count}`,
            promptDescription: `Você tem ${opp.hand.length} cartas na mão (≥ ${action.minOppHand}). Escolha ${action.count} carta(s) para descartar.`,
          },
        };
        state = {
          ...state,
          actionQueue: [oppItem, ...state.actionQueue],
        };
      }
      continue;
    }

    if (action.type === 'DRAW_UNTIL_HAND') {
      const needed = Math.max(0, action.targetSize - player.hand.length);
      const res = drawCardsForPlayer(player, needed);
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: ${player.name} comprou ${res.drawn.length} carta(s) (mão atual: ${res.player.hand.length}).`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: res.player },
        logs,
      };
      continue;
    }

    if (action.type === 'ZERO_CARD_STATS') {
      const z = action.zone ?? sourceZone;
      const top = z ? topCardOf(getStack(player.court, z)) : null;
      if (top) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Todos os parâmetros de ${top.card.name} foram definidos como 0 neste turno.`
        );
        state = {
          ...state,
          modifiers: {
            ...state.modifiers,
            zeroedCardUids: [...state.modifiers.zeroedCardUids, top.uid],
          },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'SET_STAT_VALUE') {
      const curTop =
        action.stat === 'receive'
          ? topCardOf(player.court.receive)
          : action.stat === 'attack'
            ? topCardOf(player.court.attack)
            : action.stat === 'toss'
              ? topCardOf(player.court.toss)
              : action.stat === 'serve'
                ? topCardOf(player.court.serve)
                : topCardOf(player.court.block[0]);

      if (action.requireSchool) {
        const hasSchool =
          curTop !== null &&
          matchesCardFilter(curTop.card, {
            school: action.requireSchool,
            label: action.requireSchool,
          });
        if (!hasSchool) {
          const logs = appendEffectLog(
            state.logs,
            state.setNumber,
            state.phase,
            playerId,
            `[Efeito] ${sourceCard.name}: Nenhum personagem ${action.requireSchool} elegível na área.`
          );
          state = { ...state, logs };
          continue;
        }
      }

      if (action.minCurrentPower !== undefined && action.stat === 'receive') {
        const curRcv = currentPhaseReceivePower(state, playerId);
        if (curRcv < action.minCurrentPower) {
          const logs = appendEffectLog(
            state.logs,
            state.setNumber,
            state.phase,
            playerId,
            `[Efeito] ${sourceCard.name}: Recepção atual (${curRcv}) menor que ${action.minCurrentPower} — valor não alterado.`
          );
          state = { ...state, logs };
          continue;
        }
      }

      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: ${action.stat.toUpperCase()} definido para ${action.value}!`
      );
      state = {
        ...state,
        modifiers: {
          ...state.modifiers,
          statOverrides: {
            ...state.modifiers.statOverrides,
            [action.stat]: action.value,
          },
        },
        logs,
      };
      continue;
    }

    if (action.type === 'SET_OPPONENT_DEBUFF') {
      const nextMods = { ...state.modifiers };
      const notes: string[] = [];
      if (action.receivePenalty) {
        nextMods.opponentNextReceivePenalty += action.receivePenalty;
        notes.push(`-${action.receivePenalty} Receive no próximo turno adv`);
      }
      if (action.silenceReceiveAndSet) {
        nextMods.opponentNextSilenceReceiveAndSet = true;
        notes.push('Receive/Set adv silenciados no próximo turno');
      }
      if (action.minBlockRequired !== undefined) {
        nextMods.opponentNextMinBlockRequired = Math.max(
          nextMods.opponentNextMinBlockRequired ?? 0,
          action.minBlockRequired
        );
        notes.push(`Bloqueio adv ≤ ${action.minBlockRequired - 1} falha`);
      }
      if (action.millOnNonDrawAdd) {
        nextMods.opponentNextMillOnNonDrawAdd = Math.max(
          nextMods.opponentNextMillOnNonDrawAdd,
          action.millOnNonDrawAdd
        );
        notes.push(`adv descarta topo ${action.millOnNonDrawAdd} ao adicionar à mão sem comprar`);
      }
      if (action.silenceOwnCharacterName) {
        nextMods.silencedCharacterNames = [
          ...nextMods.silencedCharacterNames,
          action.silenceOwnCharacterName,
        ];
        notes.push(`"${action.silenceOwnCharacterName}" silenciado neste turno`);
      }
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: ${notes.join('; ')}.`
      );
      state = { ...state, modifiers: nextMods, logs };
      continue;
    }

    if (action.type === 'CONDITIONAL_OPP_EVENT_MODIFIER') {
      const opp = state.players[getOpponentId(playerId)];
      const matchCount = opp.eventArea.filter((inst) =>
        action.phaseTags.some((tag) => cardHasEventPhaseTag(inst.card, tag))
      ).length;
      if (matchCount >= action.minCount) {
        const bonusItems: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('oppev'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = {
          ...state,
          actionQueue: [...bonusItems, ...state.actionQueue],
        };
      } else {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Skill] ${sourceCard.name}: Oponente tem ${matchCount}/${action.minCount} Eventos [${action.phaseTags.join('/')}].`
        );
        state = { ...state, logs };
      }
      continue;
    }

    if (action.type === 'SELECT_FROM_OPPONENT_EVENT_AREA') {
      const opp = state.players[getOpponentId(playerId)];
      const candidates = [...opp.eventArea];
      const matchingUids = candidates
        .filter((inst) => matchesCardFilter(inst.card, action.filter))
        .map((inst) => inst.uid);

      if (candidates.length === 0 || matchingUids.length === 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Nenhuma carta compatível na Área de Eventos do oponente.`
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
          `Selecione até ${effectiveMax} carta(s) da Área de Eventos do oponente.`,
        filterLabel: action.filter?.label,
        candidateCards: candidates,
        matchingUids,
        minPick: effectiveMin,
        maxPick: effectiveMax,
        destination: action.destination,
        targetOwner: 'opponent',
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

    if (action.type === 'SWAP_SIDE_BLOCKER_FROM_DROP') {
      const z = sourceZone;
      if (z !== 'block1' && z !== 'block2') continue;
      const slotStack = getStack(player.court, z);
      const topSide = slotStack.length > 0 ? slotStack[slotStack.length - 1] : null;
      const dropMatchIdx = player.dropArea.findIndex(
        (c) => c.card.name === action.cardName
      );
      if (!topSide || dropMatchIdx === -1) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Skill] ${sourceCard.name}: Nenhum "${action.cardName}" no Descarte para trocar.`
        );
        state = { ...state, logs };
        continue;
      }
      const revived = player.dropArea[dropMatchIdx];
      const nextDrop = player.dropArea.filter((_, i) => i !== dropMatchIdx);
      const nextCourt = setStack(player.court, z, [
        ...slotStack.slice(0, -1),
        revived,
      ]);
      const delta = action.setBlockValue - (revived.card.stats.block ?? 0);
      const updatedPlayer: PlayerState = {
        ...player,
        deck: [...player.deck, topSide],
        dropArea: nextDrop,
        court: nextCourt,
      };
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: Voltou ao fundo do baralho e trouxe "${revived.card.name}" do Descarte como Side Blocker (BLK ${action.setBlockValue})!`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: updatedPlayer },
        modifiers: {
          ...state.modifiers,
          blockBuff: state.modifiers.blockBuff + delta,
        },
        logs,
      };
      continue;
    }

    if (action.type === 'PLAY_FROM_DROP_AS_SIDE_BLOCKER') {
      const maxBlk = state.pendingDebuffs[playerId].maxBlockers ?? 3;
      const nextSideSlot = [1, 2].find(
        (idx) => !state.volley.activeBlockSlots.includes(idx)
      );
      const hasCenter = state.volley.activeBlockSlots.includes(0);
      if (
        !hasCenter ||
        nextSideSlot === undefined ||
        state.volley.activeBlockSlots.length >= maxBlk
      ) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Sem espaço disponível para Side Blocker.`
        );
        state = { ...state, logs };
        continue;
      }
      const existingNames = new Set(
        state.volley.activeBlockSlots
          .map((idx) => topCardOf(player.court.block[idx]))
          .filter((c): c is CardInstance => c !== null)
          .map(getEffectiveCardName)
      );
      const candidates = [...player.dropArea];
      const matchingUids = candidates
        .filter(
          (inst) =>
            matchesCardFilter(inst.card, action.filter) &&
            inst.card.stats.block !== null &&
            !existingNames.has(inst.card.name)
        )
        .map((inst) => inst.uid);

      if (matchingUids.length === 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Nenhum Side Blocker compatível no Descarte.`
        );
        state = { ...state, logs };
        continue;
      }

      const prompt: PendingPrompt = {
        promptId: nextEffectId('prompt'),
        type: 'SELECT_FROM_DROP',
        playerId,
        sourceCard,
        title: action.promptTitle,
        description:
          action.promptDescription ??
          'Escolha até 1 personagem compatível do Descarte como Side Blocker.',
        filterLabel: action.filter.label,
        candidateCards: candidates,
        matchingUids,
        minPick: 0,
        maxPick: 1,
        destination: 'side-blocker',
      };
      state = { ...state, pendingPrompt: prompt };
      if (player.isBot) {
        return resolvePendingPrompt(
          state,
          { type: 'SELECT_CARDS', selectedUids: matchingUids.slice(0, 1) },
          rng
        );
      }
      return state;
    }

    if (action.type === 'ADD_GUTS_SAME_AFFILIATION_TO_HAND') {
      if (player.hand.length > action.maxHandSize) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Condição não atendida (mão atual ${player.hand.length} > ${action.maxHandSize}).`
        );
        state = { ...state, logs };
        continue;
      }

      const allZones: GutsZoneKey[] = [
        'serve',
        'receive',
        'toss',
        'attack',
        'block0',
        'block1',
        'block2',
      ];
      let pickedZone: GutsZoneKey | null = null;
      let pickedCards: CardInstance[] = [];

      for (const z of allZones) {
        const stack = getStack(player.court, z);
        if (stack.length <= action.count) continue;
        const gutsBelow = stack.slice(0, -1);
        const bySchool = new Map<string, CardInstance[]>();
        for (const g of gutsBelow) {
          const schools = (g.card.school ?? '')
            .split('/')
            .map((s) => s.trim())
            .filter(Boolean);
          for (const sc of schools) {
            const list = bySchool.get(sc) ?? [];
            list.push(g);
            bySchool.set(sc, list);
          }
        }
        for (const [, list] of bySchool.entries()) {
          if (list.length >= action.count) {
            pickedZone = z;
            pickedCards = list.slice(0, action.count);
            break;
          }
        }
        if (pickedZone) break;
      }

      if (!pickedZone || pickedCards.length < action.count) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: Nenhuma área possui ${action.count} Guts com a mesma afiliação.`
        );
        state = { ...state, logs };
        continue;
      }

      const takenUids = new Set(pickedCards.map((c) => c.uid));
      const oldStack = getStack(player.court, pickedZone);
      const nextStack = oldStack.filter((c) => !takenUids.has(c.uid));
      const nextCourt = setStack(player.court, pickedZone, nextStack);
      const updatedPlayer: PlayerState = {
        ...player,
        court: nextCourt,
        hand: [...player.hand, ...pickedCards],
      };
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Efeito] ${sourceCard.name}: Adicionou ${pickedCards.map((c) => c.card.name).join(', ')} dos Guts de ${ZONE_LABELS_PT[pickedZone]} para a mão!`
      );
      state = applyMillOnNonDrawAdd(
        {
          ...state,
          players: { ...state.players, [playerId]: updatedPlayer },
          logs,
        },
        playerId,
        pickedCards.length
      );
      continue;
    }

    if (action.type === 'DISCARD_SELF_FROM_HAND') {
      const inst = player.hand.find((c) => c.uid === action.cardUid);
      if (!inst) {
        // Card already left hand — cancel remaining hand-skill actions
        state = { ...state, actionQueue: [] };
        continue;
      }
      const updatedPlayer: PlayerState = {
        ...player,
        hand: player.hand.filter((c) => c.uid !== action.cardUid),
        dropArea: [...player.dropArea, inst],
      };
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Hand] ${player.name} descartou ${inst.card.name} da mão para ativar sua habilidade.`
      );
      state = {
        ...state,
        players: { ...state.players, [playerId]: updatedPlayer },
        logs,
      };
      continue;
    }

    if (action.type === 'ENTER_COURT_FROM_HAND') {
      const inst = player.hand.find((c) => c.uid === action.cardUid);
      if (!inst) continue;
      const nextHand = player.hand.filter((c) => c.uid !== action.cardUid);

      if (state.phase === 'RECEIVE') {
        const nextCourt = setStack(player.court, 'receive', [
          ...player.court.receive,
          inst,
        ]);
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `${player.name} colocou ${inst.card.name} na Recepção (RCV ${inst.card.stats.receive}).`
        );
        state = {
          ...state,
          playedCharacterThisPhase: true,
          volley: {
            ...state.volley,
            receiveCharacterName: getEffectiveCardName(inst),
          },
          players: {
            ...state.players,
            [playerId]: { ...player, hand: nextHand, court: nextCourt },
          },
          logs,
        };
      } else if (state.phase === 'ATTACK') {
        const nextCourt = setStack(player.court, 'attack', [
          ...player.court.attack,
          inst,
        ]);
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `${player.name} colocou ${inst.card.name} no Ataque (ATK ${inst.card.stats.attack}).`
        );
        state = {
          ...state,
          playedCharacterThisPhase: true,
          players: {
            ...state.players,
            [playerId]: { ...player, hand: nextHand, court: nextCourt },
          },
          logs,
        };
      } else if (state.phase === 'BLOCK') {
        const nextSlot = [0, 1, 2].find(
          (idx) => !state.volley.activeBlockSlots.includes(idx)
        );
        if (nextSlot !== undefined) {
          const zKey: GutsZoneKey =
            nextSlot === 0 ? 'block0' : nextSlot === 1 ? 'block1' : 'block2';
          const nextCourt = setStack(player.court, zKey, [
            ...getStack(player.court, zKey),
            inst,
          ]);
          const logs = appendEffectLog(
            state.logs,
            state.setNumber,
            state.phase,
            playerId,
            `${player.name} adicionou ${inst.card.name} ao Bloqueio (BLK ${inst.card.stats.block}).`
          );
          state = {
            ...state,
            playedCharacterThisPhase: true,
            volley: {
              ...state.volley,
              activeBlockSlots: [...state.volley.activeBlockSlots, nextSlot],
            },
            players: {
              ...state.players,
              [playerId]: { ...player, hand: nextHand, court: nextCourt },
            },
            logs,
          };
        }
      }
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
        minPick: Math.min(action.minPick, matchingUids.length),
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

    if (action.type === 'RESET_STAT_TO_ORIGINAL') {
      const zone: GutsZoneKey =
        action.stat === 'serve'
          ? 'serve'
          : action.stat === 'receive'
            ? 'receive'
            : action.stat === 'toss'
              ? 'toss'
              : action.stat === 'attack'
                ? 'attack'
                : 'block0';
      const top = topCardOf(getStack(player.court, zone));
      if (
        top &&
        (!action.requireSchool ||
          `${top.card.school ?? ''} ${top.card.affiliation ?? ''}`
            .toLowerCase()
            .includes(action.requireSchool.toLowerCase()))
      ) {
        const origVal = top.card.stats[action.stat];
        if (origVal !== null && origVal !== undefined) {
          const nextOverrides = { ...state.modifiers.statOverrides };
          delete nextOverrides[action.stat];
          const buffKey = `${action.stat}Buff` as
            | 'serveBuff'
            | 'receiveBuff'
            | 'tossBuff'
            | 'attackBuff'
            | 'blockBuff';
          const nextMods = {
            ...state.modifiers,
            [buffKey]: 0,
            statOverrides: nextOverrides,
          };
          const logs = appendEffectLog(
            state.logs,
            state.setNumber,
            state.phase,
            playerId,
            `[Efeito] ${sourceCard.name}: redefiniu ${action.stat.toUpperCase()} de ${top.card.name} para o valor original (${origVal}).`
          );
          state = { ...state, modifiers: nextMods, logs };
        }
      }
      continue;
    }

    if (action.type === 'COIN_FLIP') {
      const isHeads = rng(2) === 0;
      const chosen = isHeads ? action.headsActions : action.tailsActions;
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Moeda] ${sourceCard.name}: deu ${isHeads ? 'CARA' : 'COROA'}!`
      );
      const followUps: QueuedEffectItem[] = chosen.map((sub) => ({
        id: nextEffectId('coin'),
        playerId,
        sourceCard,
        sourceZone,
        trigger: head.trigger,
        action: sub,
      }));
      state = { ...state, actionQueue: [...followUps, ...state.actionQueue], logs };
      continue;
    }

    if (action.type === 'DROP_OPP_GUTS_FROM_ZONE') {
      const oppId = getOpponentId(playerId);
      const opp = state.players[oppId];
      const stack = getStack(opp.court, action.zone);
      if (stack.length > 1) {
        const guts = stack.slice(0, -1);
        const top = stack[stack.length - 1];
        const takeCount = Math.min(action.maxCount, guts.length);
        const dropped = guts.slice(-takeCount);
        const keptGuts = guts.slice(0, guts.length - takeCount);
        const updatedOpp: PlayerState = {
          ...opp,
          court: setStack(opp.court, action.zone, [...keptGuts, top]),
          dropArea: [...opp.dropArea, ...dropped],
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: enviou ${dropped.length} Guts de ${ZONE_LABELS_PT[action.zone]} do oponente ao Descarte.`
        );
        state = {
          ...state,
          players: { ...state.players, [oppId]: updatedOpp },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'REVEAL_TOP_NO_SHARED_AFFILIATION') {
      if (player.deck.length === 0) continue;
      const [top, ...rest] = player.deck;
      const revAff = (top.card.school ?? top.card.affiliation ?? '').trim().toLowerCase();
      const courtTops = [
        topCardOf(player.court.serve),
        topCardOf(player.court.receive),
        topCardOf(player.court.toss),
        topCardOf(player.court.attack),
        topCardOf(player.court.block[0]),
        topCardOf(player.court.block[1]),
        topCardOf(player.court.block[2]),
      ].filter((c): c is CardInstance => c !== null);
      const shared =
        revAff.length > 0 &&
        courtTops.some((c) => {
          const sc = (c.card.school ?? '').toLowerCase();
          const af = (c.card.affiliation ?? '').toLowerCase();
          return sc.includes(revAff) || af.includes(revAff);
        });
      const updatedPlayer: PlayerState = { ...player, deck: [...rest, top] };
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        playerId,
        `[Revelação] ${sourceCard.name}: revelou ${top.card.name} (${shared ? 'afiliação repetida' : 'sem afiliação repetida!'}) e devolveu ao fundo.`
      );
      const followUps: QueuedEffectItem[] = !shared
        ? action.onNoMatchActions.map((sub) => ({
            id: nextEffectId('rev_aff'),
            playerId,
            sourceCard,
            sourceZone,
            trigger: head.trigger,
            action: sub,
          }))
        : [];
      state = {
        ...state,
        players: { ...state.players, [playerId]: updatedPlayer },
        actionQueue: [...followUps, ...state.actionQueue],
        logs,
      };
      continue;
    }

    if (action.type === 'SELECT_ONE_PER_NAME_FROM_DROP') {
      if (state.pendingDebuffs[playerId].banNonDrawHandAdd) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Debuff] ${sourceCard.name}: impedido de adicionar cartas à mão por habilidade neste turno.`
        );
        state = { ...state, logs };
        continue;
      }

      const targetNamesLower = new Set(
        action.names.map((n) => n.toLowerCase())
      );
      const candidates = [...player.dropArea];
      const matchingCards = candidates.filter((c) =>
        targetNamesLower.has(c.card.name.toLowerCase())
      );
      const matchingUids = matchingCards.map((c) => c.uid);

      if (matchingUids.length === 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Descarte] ${sourceCard.name}: Nenhuma carta elegível (${action.names.join(', ')}) no Descarte.`
        );
        state = { ...state, logs };
        continue;
      }

      const distinctNames = new Set(
        matchingCards.map((c) => c.card.name.toLowerCase())
      );
      const maxPick = Math.min(action.names.length, distinctNames.size);
      const discardNote = action.onCountReached
        ? ` Se recuperar ${action.onCountReached.count} cartas, descarte 1 carta da mão.`
        : '';

      const prompt: PendingPrompt = {
        promptId: nextEffectId('prompt'),
        type: 'SELECT_FROM_DROP',
        playerId,
        sourceCard,
        title: `${sourceCard.name} — Recuperar do Descarte`,
        description: `Escolha até 1 de cada (${action.names.join(', ')}) no Descarte para a mão.${discardNote}`,
        filterLabel: `${action.names.join(' / ')} (máx. 1 por nome)`,
        candidateCards: candidates,
        matchingUids,
        minPick: 0,
        maxPick,
        destination: 'hand',
        uniqueByName: true,
        onCountReached: action.onCountReached,
      };

      state = { ...state, pendingPrompt: prompt };

      if (player.isBot) {
        const pickedUids: string[] = [];
        const pickedNames = new Set<string>();
        for (const c of matchingCards) {
          const nm = c.card.name.toLowerCase();
          if (pickedNames.has(nm)) continue;
          pickedNames.add(nm);
          pickedUids.push(c.uid);
          if (pickedUids.length >= maxPick) break;
        }
        return resolvePendingPrompt(
          state,
          { type: 'SELECT_CARDS', selectedUids: pickedUids },
          rng
        );
      }

      return state;
    }

    if (action.type === 'ENTER_GUTS_BY_FILTER_TO_ZONE') {
      const stack = getStack(player.court, action.zone);
      if (stack.length > 1) {
        const guts = stack.slice(0, -1);
        const top = stack[stack.length - 1];
        const idx = guts.findIndex((c) => matchesCardFilter(c.card, action.filter));
        if (idx >= 0) {
          const picked = guts[idx];
          const remGuts = [...guts.slice(0, idx), ...guts.slice(idx + 1)];
          const newStack = [...remGuts, top, picked];
          let nextMods = {
            ...state.modifiers,
            enteredBySkillCardName: action.skillSourceName ?? sourceCard.name,
            ...(action.zone === 'attack' ? { attackEnteredBySkill: true } : {}),
          };
          if (action.statBuff) {
            const buffKey = `${action.statBuff.stat}Buff` as
              | 'serveBuff'
              | 'receiveBuff'
              | 'tossBuff'
              | 'attackBuff'
              | 'blockBuff';
            nextMods = {
              ...nextMods,
              [buffKey]: nextMods[buffKey] + action.statBuff.amount,
            };
          }
          const updatedPlayer: PlayerState = {
            ...player,
            court: setStack(player.court, action.zone, newStack),
          };
          const logs = appendEffectLog(
            state.logs,
            state.setNumber,
            state.phase,
            playerId,
            `[Guts→Quadra] ${sourceCard.name}: jogou ${picked.card.name} dos Guts em ${ZONE_LABELS_PT[action.zone]}${action.statBuff ? ` (+${action.statBuff.amount} ${action.statBuff.stat.toUpperCase()})` : ''}.`
          );
          const nextVolley = { ...state.volley };
          if (action.zone === 'receive') nextVolley.receiveCharacterName = picked.card.name;
          if (action.zone === 'toss') nextVolley.tossCharacterName = picked.card.name;
          let afterEnter: GameState = {
            ...state,
            players: { ...state.players, [playerId]: updatedPlayer },
            modifiers: nextMods,
            volley: nextVolley,
            playedCharacterThisPhase:
              (state.phase === 'RECEIVE' && action.zone === 'receive') ||
              (state.phase === 'TOSS' && action.zone === 'toss') ||
              (state.phase === 'ATTACK' && action.zone === 'attack') ||
              state.playedCharacterThisPhase,
            logs,
          };
          const enterTrig: EffectTrigger =
            action.zone === 'serve'
              ? 'ON_SERVE'
              : action.zone === 'receive'
                ? 'ON_RECEIVE'
                : action.zone === 'toss'
                  ? 'ON_TOSS'
                  : action.zone === 'attack'
                    ? 'ON_ATTACK'
                    : 'ON_BLOCK';
          afterEnter = enqueueTriggerEffects(
            afterEnter,
            playerId,
            picked.card,
            enterTrig,
            action.zone,
            rng,
            {
              enteredFromHand: false,
              enteredBySkill: true,
              enteredBySkillName: action.skillSourceName ?? sourceCard.name,
              enteredOnName: top.card.name,
              enteredOnSchool: top.card.school ?? top.card.affiliation ?? '',
            }
          );
          state = afterEnter;
        }
      }
      continue;
    }

    if (action.type === 'MOVE_GUTS_TO_ZONE') {
      const allZones: GutsZoneKey[] = ['serve', 'receive', 'toss', 'attack', 'block0', 'block1', 'block2'];
      let moved = 0;
      let court = player.court;
      for (const z of allZones) {
        if (z === action.targetZone || moved >= action.maxCount) continue;
        const st = getStack(court, z);
        if (st.length <= 1) continue;
        const guts = st.slice(0, -1);
        const top = st[st.length - 1];
        const idx = guts.findIndex((c) => matchesCardFilter(c.card, action.filter));
        if (idx >= 0) {
          const picked = guts[idx];
          const newSrc = [...guts.slice(0, idx), ...guts.slice(idx + 1), top];
          const tgt = getStack(court, action.targetZone);
          const newTgt = tgt.length > 0 ? [picked, ...tgt] : [picked];
          court = setStack(setStack(court, z, newSrc), action.targetZone, newTgt);
          moved++;
        }
      }
      if (moved > 0) {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Guts] ${sourceCard.name}: moveu ${moved} Guts para ${ZONE_LABELS_PT[action.targetZone]}.`
        );
        state = {
          ...state,
          players: { ...state.players, [playerId]: { ...player, court } },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'BOUNCE_COURT_BY_FILTER') {
      const allZones: GutsZoneKey[] = ['serve', 'receive', 'toss', 'attack', 'block0', 'block1', 'block2'];
      let bounced: CardInstance | null = null;
      let court = player.court;
      for (const z of allZones) {
        const st = getStack(court, z);
        const top = topCardOf(st);
        if (top && matchesCardFilter(top.card, action.filter)) {
          bounced = top;
          court = setStack(court, z, st.slice(0, -1));
          break;
        }
      }
      if (bounced) {
        const updatedPlayer: PlayerState = {
          ...player,
          court,
          hand: [...player.hand, bounced],
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Quadra→Mão] ${sourceCard.name}: devolveu ${bounced.card.name} da quadra para a mão.`
        );
        const followUps: QueuedEffectItem[] = (action.onBouncedActions ?? []).map((sub) => ({
          id: nextEffectId('bounce_f'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = applyMillOnNonDrawAdd(
          {
            ...state,
            players: { ...state.players, [playerId]: updatedPlayer },
            actionQueue: [...followUps, ...state.actionQueue],
            logs,
          },
          playerId,
          1
        );
      }
      continue;
    }

    if (action.type === 'IF_COURT_HAS_NAME') {
      const tops = [
        topCardOf(player.court.serve),
        topCardOf(player.court.receive),
        topCardOf(player.court.toss),
        topCardOf(player.court.attack),
        topCardOf(player.court.block[0]),
        topCardOf(player.court.block[1]),
        topCardOf(player.court.block[2]),
      ].filter((c): c is CardInstance => c !== null);
      if (
        tops.some(
          (c) => getEffectiveCardName(c).toLowerCase() === action.name.toLowerCase()
        )
      ) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_court'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_BLOCK_SCHOOL_COUNT') {
      const target = action.school.toLowerCase();
      const cnt = [0, 1, 2]
        .map((i) => topCardOf(player.court.block[i]))
        .filter(
          (c): c is CardInstance =>
            c !== null &&
            `${c.card.school ?? ''} ${c.card.affiliation ?? ''}`
              .toLowerCase()
              .includes(target)
        ).length;
      if (cnt >= action.minCount) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_blksc'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_OPP_HAND_MIN') {
      const opp = state.players[getOpponentId(playerId)];
      if (opp.hand.length >= action.minOppHand) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_opphmin'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_SELF_EVENT_FILTER_COUNT') {
      const cnt = player.eventArea.filter((c) =>
        matchesCardFilter(c.card, action.filter)
      ).length;
      if (cnt >= action.minCount) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_evf'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_ACTIVE_CHAR_ORIG_STAT') {
      const top = topCardOf(getStack(player.court, action.zone));
      if (top && top.card.stats[action.stat] === action.value) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_orig'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_ENTERED_BY_SKILL_NAME') {
      const curName = state.modifiers.enteredBySkillCardName ?? '';
      if (curName.toLowerCase() === action.skillName.toLowerCase()) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_skn'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_SIDE_BLOCKER') {
      if (sourceZone === 'block1' || sourceZone === 'block2') {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_sb'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_OPP_EVENT_COUNT_MAX') {
      const opp = state.players[getOpponentId(playerId)];
      if (opp.eventArea.length <= action.maxCount) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_oppev'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'SELECT_GUTS_FROM_ANY_AREA_TO_HAND') {
      if (state.pendingDebuffs[playerId].banNonDrawHandAdd) continue;
      const allZones: GutsZoneKey[] = ['serve', 'receive', 'toss', 'attack', 'block0', 'block1', 'block2'];
      let court = player.court;
      const picked: CardInstance[] = [];
      const pickedNames = new Set<string>();
      for (const z of allZones) {
        if (picked.length >= action.count) break;
        const st = getStack(court, z);
        if (st.length <= 1) continue;
        const guts = st.slice(0, -1);
        const top = st[st.length - 1];
        const remGuts: CardInstance[] = [];
        for (const g of guts) {
          if (
            picked.length < action.count &&
            matchesCardFilter(g.card, action.filter) &&
            (!action.distinctNames || !pickedNames.has(g.card.name.toLowerCase()))
          ) {
            picked.push(g);
            pickedNames.add(g.card.name.toLowerCase());
          } else {
            remGuts.push(g);
          }
        }
        court = setStack(court, z, [...remGuts, top]);
      }
      if (picked.length > 0) {
        const updatedPlayer: PlayerState = {
          ...player,
          court,
          hand: [...player.hand, ...picked],
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Guts→Mão] ${sourceCard.name}: recuperou ${picked.map((c) => c.card.name).join(', ')} dos Guts.`
        );
        state = applyMillOnNonDrawAdd(
          {
            ...state,
            players: { ...state.players, [playerId]: updatedPlayer },
            logs,
          },
          playerId,
          picked.length
        );
      }
      continue;
    }

    if (action.type === 'OPPONENT_EVENT_OR_DRAW_ON_ADD') {
      const oppId = getOpponentId(playerId);
      const opp = state.players[oppId];
      const evIdx = opp.hand.findIndex((c) => c.card.cardType === 'Event');
      if (evIdx >= 0 && opp.isBot) {
        const ev = opp.hand[evIdx];
        const updatedOpp: PlayerState = {
          ...opp,
          hand: [...opp.hand.slice(0, evIdx), ...opp.hand.slice(evIdx + 1)],
          eventArea: [...opp.eventArea, ev],
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          oppId,
          `[Efeito] ${sourceCard.name}: ${opp.name} enviou ${ev.card.name} da mão à Área de Eventos.`
        );
        state = {
          ...state,
          players: { ...state.players, [oppId]: updatedOpp },
          logs,
        };
      } else {
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          playerId,
          `[Efeito] ${sourceCard.name}: no próximo turno, sempre que o oponente adicionar carta à mão, você compra 1.`
        );
        state = {
          ...state,
          modifiers: {
            ...state.modifiers,
            opponentNextOppDrawOnAnyHandAdd: true,
          },
          logs,
        };
      }
      continue;
    }

    if (action.type === 'DROP_GUTS_CARD_BY_CARDNO') {
      const st = getStack(player.court, action.zone);
      if (st.length > 1) {
        const guts = st.slice(0, -1);
        const top = st[st.length - 1];
        const idx = guts.findIndex((c) => c.card.cardNo === action.cardNo);
        if (idx >= 0) {
          const picked = guts[idx];
          const newStack = [...guts.slice(0, idx), ...guts.slice(idx + 1), top];
          const updatedPlayer: PlayerState = {
            ...player,
            court: setStack(player.court, action.zone, newStack),
            dropArea: [...player.dropArea, picked],
          };
          const logs = appendEffectLog(
            state.logs,
            state.setNumber,
            state.phase,
            playerId,
            `[Reativo] ${picked.card.name} enviado dos Guts ao Descarte.`
          );
          state = {
            ...state,
            players: { ...state.players, [playerId]: updatedPlayer },
            logs,
          };
        }
      }
      continue;
    }

    if (action.type === 'SEND_HAND_TO_DECK_TOP_OR_BOTTOM') {
      if (player.hand.length > 0) {
        const followUp: QueuedEffectItem = {
          id: nextEffectId('top_bot'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: {
            type: 'SELECT_FROM_HAND',
            minPick: 1,
            maxPick: 1,
            destination: 'deck-bottom',
            promptTitle: `${sourceCard.name} — Devolver 1 Carta ao Baralho`,
            promptDescription: 'Escolha 1 carta da mão para devolver ao fundo do baralho.',
          },
        };
        state = { ...state, actionQueue: [followUp, ...state.actionQueue] };
      }
      continue;
    }

    if (action.type === 'IF_BLOCK_CHAR_STAT_EXACT') {
      const target = action.school.toLowerCase();
      const matched = [0, 1, 2]
        .map((i) => topCardOf(player.court.block[i]))
        .some(
          (c) =>
            c !== null &&
            `${c.card.school ?? ''} ${c.card.affiliation ?? ''}`
              .toLowerCase()
              .includes(target) &&
            c.card.stats[action.stat] === action.value
        );
      if (matched) {
        const followUps: QueuedEffectItem[] = action.actions.map((sub) => ({
          id: nextEffectId('if_bex'),
          playerId,
          sourceCard,
          sourceZone,
          trigger: head.trigger,
          action: sub,
        }));
        state = { ...state, actionQueue: [...followUps, ...state.actionQueue] };
      }
      continue;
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
        if (opt.requiresMultiZoneGuts) {
          for (const req of opt.requiresMultiZoneGuts) {
            const avail = countGutsInZones(player.court, [req.zone]);
            if (avail < req.count) {
              return {
                ...opt,
                disabled: true,
                disabledReason: `Requer ${req.count} Guts em ${ZONE_LABELS_PT[req.zone]} (atual: ${avail})`,
              };
            }
          }
        }
        if (opt.requiresTotalCourtGuts) {
          const totalAvail = countGutsInZones(player.court, [
            'serve',
            'receive',
            'toss',
            'attack',
            'block0',
            'block1',
            'block2',
          ]);
          if (totalAvail < opt.requiresTotalCourtGuts) {
            return {
              ...opt,
              disabled: true,
              disabledReason: `Requer ${opt.requiresTotalCourtGuts} Guts totais na quadra (atual: ${totalAvail})`,
            };
          }
        }
        if (opt.requiresOwnEventCards) {
          const evCount = player.eventArea.filter((inst) =>
            matchesCardFilter(inst.card, opt.requiresOwnEventCards?.filter)
          ).length;
          if (evCount < opt.requiresOwnEventCards.count) {
            return {
              ...opt,
              disabled: true,
              disabledReason: `Requer ${opt.requiresOwnEventCards.count} carta(s) na Área de Eventos (atual: ${evCount})`,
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
        if (opt.requiresDeckCards && player.deck.length < opt.requiresDeckCards) {
          return {
            ...opt,
            disabled: true,
            disabledReason: `Requer ${opt.requiresDeckCards} carta(s) no baralho (atual: ${player.deck.length})`,
          };
        }
        if (opt.requiresOpponentEventCards) {
          const opp = state.players[getOpponentId(playerId)];
          const count = opp.eventArea.filter((inst) =>
            matchesCardFilter(inst.card, opt.requiresOpponentEventCards?.filter)
          ).length;
          if (count < opt.requiresOpponentEventCards.count) {
            return {
              ...opt,
              disabled: true,
              disabledReason: `Requer ${opt.requiresOpponentEventCards.count} carta(s) na Área de Eventos adversária (atual: ${count})`,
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
          `[Skill] Habilidade de ${sourceCard.name} ignorada: custo obrigatório indisponível (${reason}).`
        );
        state = { ...state, logs };
        continue;
      }

      const resolvedOptions = evaluatedOptions.map((opt) => ({
        ...opt,
        actions: opt.actions.map((a) => {
          if (a.type === 'PAY_GUTS' && !a.zones && sourceZone) {
            return { ...a, zones: [sourceZone] };
          }
          if (a.type === 'PAY_GUTS_CHECK_FILTER' && !a.zones && sourceZone) {
            return { ...a, zones: [sourceZone] };
          }
          if (a.type === 'ZERO_CARD_STATS' && !a.zone && sourceZone) {
            return { ...a, zone: sourceZone };
          }
          return a;
        }),
      }));

      const prompt: PendingPrompt = {
        promptId: nextEffectId('prompt'),
        type: 'CHOOSE_OPTION',
        playerId,
        sourceCard,
        sourceZone,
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

    const afterSearch = applyMillOnNonDrawAdd(
      {
        ...state,
        players: { ...state.players, [prompt.playerId]: updatedPlayer },
        pendingPrompt: null,
        logs,
      },
      prompt.playerId,
      chosenCards.length
    );

    return processActionQueue(afterSearch, rng);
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
    const dropByUid = new Map(player.dropArea.map((c) => [c.uid, c]));
    const chosenList: string[] = [];
    const seenNames = new Set<string>();
    for (const uid of response.selectedUids) {
      if (!allowedSet.has(uid) || chosenList.includes(uid)) continue;
      const inst = dropByUid.get(uid);
      if (!inst) continue;
      if (prompt.uniqueByName) {
        const nm = inst.card.name.toLowerCase();
        if (seenNames.has(nm)) continue;
        seenNames.add(nm);
      }
      chosenList.push(uid);
      if (chosenList.length >= prompt.maxPick) break;
    }
    const chosenSet = new Set(chosenList);

    const chosenCards = player.dropArea.filter((c) => chosenSet.has(c.uid));
    const remainingDrop = player.dropArea.filter((c) => !chosenSet.has(c.uid));

    if (prompt.destination === 'side-blocker') {
      const nextSideSlot = [1, 2].find(
        (idx) => !state.volley.activeBlockSlots.includes(idx)
      );
      if (chosenCards.length > 0 && nextSideSlot !== undefined) {
        const picked = chosenCards[0];
        const zKey: GutsZoneKey = nextSideSlot === 1 ? 'block1' : 'block2';
        const nextCourt = setStack(player.court, zKey, [
          ...getStack(player.court, zKey),
          picked,
        ]);
        const updatedPlayer: PlayerState = {
          ...player,
          dropArea: remainingDrop,
          court: nextCourt,
        };
        const logs = appendEffectLog(
          state.logs,
          state.setNumber,
          state.phase,
          prompt.playerId,
          `[Descarte] ${prompt.sourceCard.name}: Jogou ${picked.card.name} do Descarte como Side Blocker (BLK ${picked.card.stats.block ?? 0})!`
        );
        return processActionQueue(
          {
            ...state,
            players: { ...state.players, [prompt.playerId]: updatedPlayer },
            volley: {
              ...state.volley,
              activeBlockSlots: [...state.volley.activeBlockSlots, nextSideSlot],
            },
            pendingPrompt: null,
            logs,
          },
          rng
        );
      }
      const logs = appendEffectLog(
        state.logs,
        state.setNumber,
        state.phase,
        prompt.playerId,
        `[Descarte] ${prompt.sourceCard.name}: Nenhum Side Blocker selecionado.`
      );
      return processActionQueue({ ...state, pendingPrompt: null, logs }, rng);
    }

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

    const followUps: QueuedEffectItem[] =
      prompt.onCountReached && chosenCards.length >= prompt.onCountReached.count
        ? prompt.onCountReached.actions.map((sub) => ({
            id: nextEffectId('dropfollow'),
            playerId: prompt.playerId,
            sourceCard: prompt.sourceCard,
            trigger: 'ON_PLAY',
            action: sub,
          }))
        : [];

    const baseNext: GameState = {
      ...state,
      players: { ...state.players, [prompt.playerId]: updatedPlayer },
      actionQueue: [...followUps, ...state.actionQueue],
      pendingPrompt: null,
      logs,
    };

    const afterDrop =
      chosenCards.length > 0
        ? applyMillOnNonDrawAdd(baseNext, prompt.playerId, chosenCards.length)
        : baseNext;

    return processActionQueue(afterDrop, rng);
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

    const targetPid: PlayerId =
      prompt.targetOwner === 'opponent'
        ? getOpponentId(prompt.playerId)
        : prompt.playerId;
    const targetPlayer = state.players[targetPid];

    const chosenCards = targetPlayer.eventArea.filter((c) =>
      chosenSet.has(c.uid)
    );
    const remainingEvents = targetPlayer.eventArea.filter(
      (c) => !chosenSet.has(c.uid)
    );

    const updatedTarget: PlayerState = {
      ...targetPlayer,
      eventArea: remainingEvents,
      hand:
        prompt.destination === 'hand' && targetPid === prompt.playerId
          ? [...targetPlayer.hand, ...chosenCards]
          : targetPlayer.hand,
      dropArea:
        prompt.destination === 'drop'
          ? [...targetPlayer.dropArea, ...chosenCards]
          : targetPlayer.dropArea,
      deck:
        prompt.destination === 'deck-bottom'
          ? [...targetPlayer.deck, ...chosenCards]
          : targetPlayer.deck,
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

    const destText =
      prompt.destination === 'drop'
        ? 'Descarte'
        : prompt.destination === 'deck-bottom'
          ? 'fundo do baralho'
          : 'Mão';
    const ownerLabel =
      prompt.targetOwner === 'opponent'
        ? 'Área de Eventos do oponente'
        : 'Área de Eventos';
    const logs = appendEffectLog(
      state.logs,
      state.setNumber,
      state.phase,
      prompt.playerId,
      `[Eventos] ${prompt.sourceCard.name}: Moveu ${chosenCards.map((c) => c.card.name).join(', ') || '0 cartas'} da ${ownerLabel} → ${destText}.`
    );

    let nextState: GameState = {
      ...state,
      players: { ...state.players, [targetPid]: updatedTarget },
      pendingPrompt: null,
      actionQueue: [...followUpItems, ...state.actionQueue],
      logs,
    };
    if (prompt.destination === 'hand' && targetPid === prompt.playerId) {
      nextState = applyMillOnNonDrawAdd(
        nextState,
        prompt.playerId,
        chosenCards.length
      );
    }

    return processActionQueue(nextState, rng);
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
      sourceZone: prompt.sourceZone,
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
