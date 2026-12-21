import type { Card } from '../types/card.js';
import type {
  CardFilterSpec,
  ChoiceOptionDef,
  EffectAction,
  EffectTrigger,
  ParsedSkillResult,
  PowerStatKey,
} from '../types/effects.js';
import type { DeckEntry, GutsZoneKey } from '../types/game.js';
import {
  cardHasEventPhaseTag,
  getDualNameOptions,
  getHandSkillPhases,
  handSkillBackAttacks,
  handSkillPutsSelfInEventArea,
  parseRegisteredCardSkill,
} from './cardSkillRegistry.js';

export {
  cardHasEventPhaseTag,
  getDualNameOptions,
  getHandSkillPhases,
  handSkillBackAttacks,
  handSkillPutsSelfInEventArea,
};

const KNOWN_SCHOOLS = [
  "All-Japan Men's National Team",
  'Shiratorizawa Junior High',
  'Neighborhood Association',
  'Nekoma Junior High',
  'Kitagawa Daiichi',
  'Kosen Junior High',
  'Asas São Paulo',
  'Wakutani Minami',
  'Niiyama Jyoshi',
  'Ifviga Torino',
  'Sarukawa Tech',
  'Shiratorizawa',
  'Pseudo-Youth',
  'Aoba Johsai',
  'Ohgi Minami',
  'Tsubakihara',
  'Itachiyama',
  'Fukurodani',
  'Hakusuikan',
  'Inarizaki',
  'Date Tech',
  'Kamomedai',
  'Karasuno',
  'Tokonami',
  'Kakugawa',
  'Johzenji',
  'Shinzen',
  'Ubugawa',
  'Nekoma',
  'Nohebi',
  'Youth',
] as const;

export function matchesCardFilter(
  card: Card,
  filter?: CardFilterSpec
): boolean {
  if (!filter) return true;
  if (filter.cardType && card.cardType !== filter.cardType) {
    return false;
  }
  if (filter.school) {
    const target = filter.school.toLowerCase();
    const cardSchool = (card.school ?? '').toLowerCase();
    const cardAff = (card.affiliation ?? '').toLowerCase();
    if (!cardSchool.includes(target) && !cardAff.includes(target)) {
      return false;
    }
  }
  if (filter.anySchools && filter.anySchools.length > 0) {
    const cardSchool = (card.school ?? '').toLowerCase();
    const cardAff = (card.affiliation ?? '').toLowerCase();
    const ok = filter.anySchools.some((sc) => {
      const t = sc.toLowerCase();
      return cardSchool.includes(t) || cardAff.includes(t);
    });
    if (!ok) return false;
  }
  if (filter.names && filter.names.length > 0) {
    const lowerName = card.name.toLowerCase();
    const matched = filter.names.some(
      (n) => lowerName === n.toLowerCase() || lowerName.includes(n.toLowerCase())
    );
    if (!matched) return false;
  }
  if (filter.excludeNames && filter.excludeNames.length > 0) {
    const lowerName = card.name.toLowerCase();
    const excluded = filter.excludeNames.some(
      (n) => lowerName === n.toLowerCase()
    );
    if (excluded) return false;
  }
  if (filter.positions && filter.positions.length > 0) {
    const rawPos = (card.position ?? '').trim().toLowerCase();
    const posTokens = rawPos
      .split(/[\s,/]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const matchedPos = filter.positions.some((p) => {
      const target = p.trim().toLowerCase();
      return rawPos === target || posTokens.includes(target) || rawPos.includes(target);
    });
    if (!matchedPos) return false;
  }
  if (filter.years && filter.years.length > 0) {
    const cardAff = (card.affiliation ?? '').toLowerCase();
    const cardYear = (card.year ?? '').toLowerCase();
    const matchedYear = filter.years.some((y) => {
      const t = y.toLowerCase();
      return cardAff.includes(t) || cardYear.includes(t);
    });
    if (!matchedYear) return false;
  }
  if (filter.eventPhaseTags && filter.eventPhaseTags.length > 0) {
    const ok = filter.eventPhaseTags.some((tag) =>
      cardHasEventPhaseTag(card, tag)
    );
    if (!ok) return false;
  }
  if (filter.eventOnlyPhaseTag) {
    if (card.cardType !== 'Event') return false;
    const header = (card.skillText ?? '').split('\n')[0] ?? '';
    const tags = Array.from(header.matchAll(/\[([^\]]+)\]/g)).map((m) =>
      m[1].trim().toLowerCase()
    );
    if (
      tags.length !== 1 ||
      tags[0] !== filter.eventOnlyPhaseTag.toLowerCase()
    ) {
      return false;
    }
  }
  if (filter.noAbility && card.skillText && card.skillText.trim().length > 0) {
    return false;
  }
  return true;
}

function normalizeStatKey(raw: string): PowerStatKey {
  const lower = raw.toLowerCase();
  if (lower === 'set' || lower === 'toss') return 'toss';
  if (lower === 'serve') return 'serve';
  if (lower === 'receive') return 'receive';
  if (lower === 'attack') return 'attack';
  return 'block';
}

function extractGutsZonesFromClause(clause: string): GutsZoneKey[] | undefined {
  const lower = clause.toLowerCase();
  const zones: GutsZoneKey[] = [];
  if (lower.includes('serve area')) zones.push('serve');
  if (lower.includes('receive area')) zones.push('receive');
  if (lower.includes('set area') || lower.includes('toss area'))
    zones.push('toss');
  if (lower.includes('attack area')) zones.push('attack');
  if (lower.includes('block area')) zones.push('block0');
  return zones.length > 0 ? zones : undefined;
}

function extractFilterFromClause(clause: string): CardFilterSpec {
  const lower = clause.toLowerCase();
  const filter: CardFilterSpec = { label: 'Qualquer carta' };
  const parts: string[] = [];

  const quotedNames: string[] = [];
  const quoteRegex = /["“]([^"”]+)["”]/g;
  let m: RegExpExecArray | null;
  while ((m = quoteRegex.exec(clause)) !== null) {
    const name = m[1].trim().replace(/[,.\s]+$/g, '').trim();
    if (name.length > 0) quotedNames.push(name);
  }
  if (quotedNames.length > 0) {
    filter.names = quotedNames;
    parts.push(`Nome: ${quotedNames.join(' / ')}`);
  }

  for (const school of KNOWN_SCHOOLS) {
    if (lower.includes(school.toLowerCase())) {
      filter.school = school;
      parts.push(`Escola: ${school}`);
      break;
    }
  }

  if (lower.includes('character card') || lower.includes('character')) {
    if (/character\s+card|\bcharacter\b\s+(from|among)/i.test(clause)) {
      filter.cardType = 'Character';
      parts.push('Character');
    }
  } else if (lower.includes('event card')) {
    filter.cardType = 'Event';
    parts.push('Event');
  }

  filter.label = parts.length > 0 ? parts.join(' · ') : 'Qualquer carta';
  return filter;
}

function parseTriggers(card: Card, text: string): EffectTrigger[] {
  const lower = text.toLowerCase();
  const triggers = new Set<EffectTrigger>();

  if (card.cardType === 'Event') {
    triggers.add('ON_PLAY');
    if (lower.includes('[serve]')) triggers.add('ON_SERVE');
    if (lower.includes('[receive]')) triggers.add('ON_RECEIVE');
    if (lower.includes('[set]') || lower.includes('[toss]'))
      triggers.add('ON_TOSS');
    if (lower.includes('[attack]')) triggers.add('ON_ATTACK');
    if (lower.includes('[block]')) triggers.add('ON_BLOCK');
    return Array.from(triggers);
  }

  if (lower.includes('[enter]')) {
    if (lower.includes('[serve area]')) triggers.add('ON_SERVE');
    if (lower.includes('[receive area]')) triggers.add('ON_RECEIVE');
    if (lower.includes('[set area]')) triggers.add('ON_TOSS');
    if (lower.includes('[attack area]')) triggers.add('ON_ATTACK');
    if (lower.includes('[block area]')) triggers.add('ON_BLOCK');
  }

  // Reactive court trigger: Lev Haiba (HV-D02-004-EN) "When your character enters your Block Area..."
  if (lower.includes('when your character enters your block area')) {
    triggers.add('ON_BLOCK');
  }

  return Array.from(triggers);
}

function parseModalChooseOne(segment: string, card: Card): EffectAction[] {
  const [prefixPart, ...bulletParts] = segment.split('▶');
  const prefixActions = parseEffectSegment(prefixPart, card);

  const options: ChoiceOptionDef[] = bulletParts
    .map((part, idx) => {
      // Strip trailing parenthetical reminder text for clean label
      const cleaned = part.replace(/\([^)]*\)\s*$/g, '').trim();
      const branchActions = parseEffectSegment(cleaned, card);
      return {
        id: `opt_${idx + 1}`,
        label: cleaned.length > 74 ? `${cleaned.slice(0, 71)}...` : cleaned,
        description: cleaned,
        actions: branchActions,
      };
    })
    .filter((o) => o.label.length > 0);

  return [
    ...prefixActions,
    {
      type: 'CHOOSE_OPTION',
      promptTitle: `${card.name} — Escolha um Efeito`,
      promptDescription: 'Selecione qual opção resolver:',
      options,
    },
  ];
}

function parseEffectSegment(
  segment: string,
  card: Card,
  allowPostDrawDiscard = true
): EffectAction[] {
  // Handle nested "Choose one of the following. ▶ ... ▶ ..." inside a payoff segment (e.g. HV-D03-003-EN)
  if (
    /choose\s+one\s+of\s+the\s+following/i.test(segment) &&
    segment.includes('▶')
  ) {
    return parseModalChooseOne(segment, card);
  }

  const actions: EffectAction[] = [];
  const lower = segment.toLowerCase();

  // 1. Draw X cards
  const drawMatch = lower.match(/draw\s+(\d+)\s+card/);
  if (drawMatch) {
    actions.push({
      type: 'DRAW_CARDS',
      count: Number(drawMatch[1]),
    });
  }

  // 2. Look at the top X cards of your deck (SEARCH_TOP_DECK)
  const lookMatch = segment.match(
    /look\s+at\s+the\s+top\s+(\d+)\s+cards?\s+of\s+your\s+deck\.\s*([^.]*\.)/i
  );
  if (lookMatch) {
    const lookCount = Number(lookMatch[1]);
    const revealSentence = lookMatch[2];
    const isUpTo = /up\s+to\s+\d+/i.test(revealSentence);
    const pickMatch = revealSentence.match(/(?:up\s+to\s+)?(\d+)/i);
    const maxPick = pickMatch ? Number(pickMatch[1]) : 1;
    const minPick = isUpTo ? 0 : maxPick;
    const filter = extractFilterFromClause(revealSentence);
    const restToDrop = /remaining\s+cards?\s+(?:into|in)\s+(?:your\s+)?drop/i.test(
      segment
    );

    actions.push({
      type: 'SEARCH_TOP_DECK',
      lookCount,
      minPick,
      maxPick,
      filter,
      restDestination: restToDrop ? 'drop' : 'bottom',
      promptTitle: `${card.name} — Ver Topo ${lookCount} do Baralho`,
    });
  }

  // 3. Recover from Drop Area (SELECT_FROM_DROP)
  const dropMatch = segment.match(
    /add\s+(up\s+to\s+)?(\d+)\s+([^.]*?)\s+from\s+your\s+drop\s+area\s+to\s+your\s+hand/i
  );
  if (dropMatch) {
    const isUpTo = Boolean(dropMatch[1]);
    const maxPick = Number(dropMatch[2]);
    const minPick = isUpTo ? 0 : maxPick;
    const filter = extractFilterFromClause(dropMatch[3]);
    actions.push({
      type: 'SELECT_FROM_DROP',
      minPick,
      maxPick,
      destination: 'hand',
      filter,
      promptTitle: `${card.name} — Recuperar do Descarte`,
      promptDescription: isUpTo
        ? `Selecione até ${maxPick} carta(s) (${filter.label}) do Descarte para a mão.`
        : `Selecione ${maxPick} carta(s) (${filter.label}) do Descarte para a mão.`,
    });
  }

  // 4. Recover from Event Area (SELECT_FROM_EVENT_AREA, with optional follow-up "If you added a card, put 1 card from your hand on the bottom of your deck")
  const eventAreaMatch = segment.match(
    /add\s+(up\s+to\s+)?(\d+)\s+([^.]*?)\s+from\s+your\s+event\s+area\s+to\s+your\s+hand/i
  );
  if (eventAreaMatch) {
    const isUpTo = Boolean(eventAreaMatch[1]);
    const maxPick = Number(eventAreaMatch[2]);
    const minPick = isUpTo ? 0 : maxPick;
    const filter = extractFilterFromClause(eventAreaMatch[3]);
    const ifAddedBottom = /if\s+you\s+added\s+a\s+card,\s*put\s+(\d+)\s+cards?\s+from\s+your\s+hand\s+on\s+the\s+bottom\s+of\s+your\s+deck/i.exec(
      segment
    );
    const onSelectedActions: EffectAction[] | undefined = ifAddedBottom
      ? [
          {
            type: 'SELECT_FROM_HAND',
            minPick: Number(ifAddedBottom[1]),
            maxPick: Number(ifAddedBottom[1]),
            destination: 'deck-bottom',
            promptTitle: `${card.name} — Enviar ${ifAddedBottom[1]} Carta(s) ao Fundo`,
            promptDescription: `Como você recuperou da Área de Eventos, coloque ${ifAddedBottom[1]} carta(s) da mão no fundo do baralho.`,
          },
        ]
      : undefined;

    actions.push({
      type: 'SELECT_FROM_EVENT_AREA',
      minPick,
      maxPick,
      destination: 'hand',
      filter,
      promptTitle: `${card.name} — Recuperar da Área de Eventos`,
      promptDescription: isUpTo
        ? `Selecione até ${maxPick} carta(s) (${filter.label}) da Área de Eventos para a mão.`
        : `Selecione ${maxPick} carta(s) (${filter.label}) da Área de Eventos para a mão.`,
      onSelectedActions,
    });
  }

  // 5. Mandatory post-effect discard
  if (allowPostDrawDiscard) {
    const thenDiscardMatch = lower.match(/then\s+discard\s+(\d+)\s+card/);
    if (thenDiscardMatch) {
      const n = Number(thenDiscardMatch[1]);
      actions.push({
        type: 'SELECT_FROM_HAND',
        minPick: n,
        maxPick: n,
        destination: 'drop',
        promptTitle: `${card.name} — Descartar ${n} Carta(s)`,
        promptDescription: `Escolha ${n} carta(s) da sua mão para enviar ao Descarte.`,
      });
    }
  }

  // 6. Opponent next turn Attack debuff
  const oppAttackDebuffMatch = segment.match(
    /opponent['’]s\s+next\s+turn[\s\S]*?gets\s*[−–-](\d+)\s+attack\s+point/i
  );
  if (oppAttackDebuffMatch) {
    actions.push({
      type: 'SET_OPPONENT_ATTACK_DEBUFF',
      penalty: Number(oppAttackDebuffMatch[1]),
    });
  }

  // 7. Opponent next turn Set/Toss debuff (e.g. Atsumu Miya HV-D03-003-EN)
  const oppTossDebuffMatch = segment.match(
    /opponent['’]s\s+next\s+turn[\s\S]*?gets\s*[−–-](\d+)\s+(?:set|toss)\s+point/i
  );
  if (oppTossDebuffMatch) {
    actions.push({
      type: 'SET_OPPONENT_TOSS_DEBUFF',
      penalty: Number(oppTossDebuffMatch[1]),
    });
  }

  // 8. Own power modifiers
  const selfSegment = segment.replace(
    /during\s+your\s+opponent['’]s\s+next\s+turn[^.]*\./gi,
    ''
  );
  const statRegex =
    /([+−–-])(\d+)\s+(serve|receive|set|toss|attack|block)\s+point/gi;
  let statMatch: RegExpExecArray | null;
  const seenStats = new Set<string>();
  while ((statMatch = statRegex.exec(selfSegment)) !== null) {
    const sign = statMatch[1] === '+' ? 1 : -1;
    const amount = sign * Number(statMatch[2]);
    const stat = normalizeStatKey(statMatch[3]);

    if (
      selfSegment
        .slice(Math.max(0, statMatch.index - 20), statMatch.index)
        .toLowerCase()
        .includes('additional')
    ) {
      continue;
    }

    const dedupeKey = `${stat}_${amount}`;
    if (seenStats.has(dedupeKey)) continue;
    seenStats.add(dedupeKey);

    let conditionalExtra:
      | { maxCurrentPower: number; extraAmount: number }
      | undefined;
    const extraMatch = selfSegment.match(
      /is\s+(\d+)\s+or\s+less[^.]*additional\s+\+(\d+)\s+(serve|receive|set|toss|attack|block)\s+point/i
    );
    if (extraMatch && normalizeStatKey(extraMatch[3]) === stat) {
      conditionalExtra = {
        maxCurrentPower: Number(extraMatch[1]),
        extraAmount: Number(extraMatch[2]),
      };
    }

    actions.push({
      type: 'MODIFY_POWER',
      stat,
      amount,
      conditionalExtra,
      note: `${card.name}`,
    });
  }

  // 9. Stuffed(N)
  const stuffedMatch = segment.match(/\[stuffed\s*\((\d+)\)\]/i);
  if (stuffedMatch) {
    actions.push({
      type: 'SET_STUFFED',
      power: Number(stuffedMatch[1]),
    });
  }

  // 10. Move Attack Area character into Block Area as Side Blocker (Lev Haiba HV-D02-004-EN)
  if (/enter\s+this\s+character\s+into\s+your\s+block\s+area\s+as\s+a\s+side\s+blocker/i.test(segment)) {
    actions.push({
      type: 'MOVE_ATTACKER_TO_SIDE_BLOCKER',
      cardName: card.name,
    });
  }

  // 11. Opponent max blockers restriction
  const maxBlockMatch = segment.match(
    /play\s+no\s+more\s+than\s+(\d+)\s+characters?\s+into\s+their\s+block\s+area/i
  );
  if (maxBlockMatch) {
    const comboMatch =
      card.cardNo === 'HV-D01-012-EN'
        ? { tossName: 'Tobio Kageyama', attackName: 'Shoyo Hinata' }
        : undefined;
    actions.push({
      type: 'SET_OPPONENT_MAX_BLOCKERS',
      maxBlockers: Number(maxBlockMatch[1]),
      requireCombo: comboMatch,
    });
  }

  return actions;
}

export function parseCardSkill(card: Card): ParsedSkillResult {
  const raw = (card.skillText ?? '').trim();
  if (!raw) {
    return {
      triggers: [],
      actions: [],
      hasUnmappedLogic: false,
      summary: 'Sem habilidade',
    };
  }

  // Check specialized Booster/Promo & Dual-Name registry first
  const registered = parseRegisteredCardSkill(card);
  if (registered) {
    return registered;
  }

  const triggers = parseTriggers(card, raw);
  const lower = raw.toLowerCase();

  // Extract preconditions
  const condition: ParsedSkillResult['condition'] = {};
  const oppOffenseMaxMatch = lower.match(
    /opponent['’]s\s+offense\s+point\s+is\s+(\d+)\s+or\s+less/
  );
  if (oppOffenseMaxMatch) {
    condition.maxOpponentOffense = Number(oppOffenseMaxMatch[1]);
  }

  // Supports both single ("Atsumu Miya") and OR ("Atsumu Miya" or "Osamu Miya")
  const setAreaClauseMatch = raw.match(
    /if\s+the\s+character\s+in\s+your\s+set\s+area\s+is\s+([^,]+),/i
  );
  if (setAreaClauseMatch && card.cardNo !== 'HV-D01-012-EN') {
    const clause = setAreaClauseMatch[1];
    const names: string[] = [];
    const qRe = /["“]([^"”]+)["”]/g;
    let qm: RegExpExecArray | null;
    while ((qm = qRe.exec(clause)) !== null) {
      names.push(qm[1].trim());
    }
    if (names.length > 0) {
      condition.requireTossNames = names;
    }
  }

  const body = raw.replace(/^(\[[^\]]+\]\s*)+/, '').trim();

  // CASE A: Optional Cost FIRST (so skills like HV-D03-003-EN that pay a cost AND THEN Choose One work cleanly!)
  const payGutsMatch = body.match(
    /you\s+may\s+(?:discard\s+(\d+)\s+cards?\s+and\s+)?pay\s+(?:a\s+total\s+of\s+)?(\d+)\s+guts([^.]*)\./i
  );
  const discardCostMatch = body.match(
    /you\s+may\s+discard\s+(\d+)\s+cards?\s+from\s+your\s+hand\s+to\s+use\s+this\s+skill\./i
  );
  const bottomHandCostMatch = body.match(
    /you\s+may\s+send\s+(\d+)\s+cards?\s+from\s+your\s+hand\s+to\s+the\s+bottom\s+of\s+your\s+deck\s+to\s+use\s+this\s+skill\./i
  );
  const sendEventCostMatch = body.match(
    /you\s+may\s+send\s+(\d+)\s+event\s+cards?\s+from\s+your\s+hand\s+into\s+your\s+event\s+area\s+to\s+use\s+this\s+skill\./i
  );

  if (
    payGutsMatch ||
    discardCostMatch ||
    bottomHandCostMatch ||
    sendEventCostMatch
  ) {
    const gutsCost = payGutsMatch ? Number(payGutsMatch[2]) : 0;
    const gutsZones = payGutsMatch
      ? extractGutsZonesFromClause(payGutsMatch[3] ?? '')
      : undefined;
    const discardCost = payGutsMatch?.[1]
      ? Number(payGutsMatch[1])
      : discardCostMatch
        ? Number(discardCostMatch[1])
        : 0;
    const bottomHandCost = bottomHandCostMatch
      ? Number(bottomHandCostMatch[1])
      : 0;
    const sendEventCost = sendEventCostMatch
      ? Number(sendEventCostMatch[1])
      : 0;

    const matchedStr =
      payGutsMatch?.[0] ??
      discardCostMatch?.[0] ??
      bottomHandCostMatch?.[0] ??
      sendEventCostMatch?.[0] ??
      '';
    const splitIdx = body.indexOf(matchedStr);
    const beforeCost = splitIdx > 0 ? body.slice(0, splitIdx).trim() : '';
    const afterCost = body.slice(splitIdx + matchedStr.length).trim();

    const prefixActions = beforeCost
      ? parseEffectSegment(beforeCost, card, false)
      : [];
    const payoffActions = parseEffectSegment(afterCost, card, true);

    const costActions: EffectAction[] = [];
    const costLabels: string[] = [];

    if (gutsCost > 0) {
      // Lev Haiba pays from Attack Area specifically
      const effectiveZones: GutsZoneKey[] | undefined =
        gutsZones ??
        (card.cardNo === 'HV-D02-004-EN' ? ['attack'] : undefined);
      costActions.push({
        type: 'PAY_GUTS',
        count: gutsCost,
        zones: effectiveZones,
      });
      costLabels.push(`Pagar ${gutsCost} Guts`);
    }
    if (discardCost > 0) {
      costActions.push({
        type: 'SELECT_FROM_HAND',
        minPick: discardCost,
        maxPick: discardCost,
        destination: 'drop',
        promptTitle: `${card.name} — Descartar ${discardCost} Carta(s)`,
        promptDescription: `Escolha ${discardCost} carta(s) da sua mão para enviar ao Descarte.`,
      });
      costLabels.push(`Descartar ${discardCost}`);
    }
    if (bottomHandCost > 0) {
      costActions.push({
        type: 'SELECT_FROM_HAND',
        minPick: bottomHandCost,
        maxPick: bottomHandCost,
        destination: 'deck-bottom',
        promptTitle: `${card.name} — Enviar ${bottomHandCost} ao Fundo do Baralho`,
        promptDescription: `Escolha ${bottomHandCost} carta(s) da mão para colocar no fundo do baralho.`,
      });
      costLabels.push(`Fundo do Baralho (${bottomHandCost})`);
    }
    if (sendEventCost > 0) {
      costActions.push({
        type: 'SELECT_FROM_HAND',
        minPick: sendEventCost,
        maxPick: sendEventCost,
        destination: 'event-area',
        filter: { cardType: 'Event', label: 'Event' },
        promptTitle: `${card.name} — Enviar Evento para Área de Eventos`,
        promptDescription: `Escolha ${sendEventCost} carta(s) Event da mão para colocar na Área de Eventos.`,
      });
      costLabels.push(`Enviar ${sendEventCost} Event`);
    }

    if (payoffActions.length > 0) {
      const effectiveGutsZones: GutsZoneKey[] | undefined =
        gutsZones ??
        (card.cardNo === 'HV-D02-004-EN' ? ['attack'] : undefined);

      const choiceAction: EffectAction = {
        type: 'CHOOSE_OPTION',
        promptTitle: `${card.name} — Ativar Habilidade?`,
        promptDescription: afterCost || body,
        options: [
          {
            id: 'activate',
            label: `Ativar (${costLabels.join(' + ')})`,
            description: afterCost,
            requiresGuts:
              gutsCost > 0
                ? { count: gutsCost, zones: effectiveGutsZones }
                : undefined,
            requiresHandCards:
              discardCost + bottomHandCost + sendEventCost > 0
                ? discardCost + bottomHandCost + sendEventCost
                : undefined,
            requiresHandFilter:
              sendEventCost > 0
                ? { cardType: 'Event', label: 'Event' }
                : undefined,
            actions: [...costActions, ...payoffActions],
          },
          {
            id: 'skip',
            label: 'Não Ativar (Pular)',
            description: 'Preserva seus Guts e cartas da mão.',
            actions: [],
          },
        ],
      };

      const detectUnmapped = (
        acts: EffectAction[],
        condObj: ParsedSkillResult['condition']
      ): boolean => {
        const aj = JSON.stringify(acts);
        const cj = JSON.stringify(condObj ?? {});
        if (triggers.length === 0) return true;
        if (/\[turn\s*1\]|\[once\s+per\s+turn\]/i.test(raw)) return true;
        if (/if\s+all\s+of\s+your\s+characters\s+are/i.test(body) && !/requireAllCharacters/i.test(cj)) return true;
        if (/if\s+there\s+are\s+\d+\s+or\s+more\s+.*in\s+your\s+drop\s+area/i.test(body)) return true;
        if (/if\s+the\s+card\s+you\s+paid\s+is/i.test(body) && !/PAY_GUTS_CHECK_FILTER/i.test(aj)) return true;
        if (/if\s+this\s+character\s+entered\s+on\s+top\s+of/i.test(body) && !/requireEnteredOn/i.test(cj)) return true;
        if (/reveal\s+the\s+top\s+card\s+of\s+your\s+deck\.\s*if\s+that\s+card\s+is/i.test(body) && !/REVEAL_TOP/i.test(aj)) return true;
        if (/you\s+may\s+discard\s+\d+.*to\s+use\s+this\s+skill/i.test(body) && !/SELECT_FROM_HAND/i.test(aj)) return true;
        if (/pay\s+\d+\s+guts/i.test(body) && !/PAY_GUTS/i.test(aj)) return true;
        if (/play\s+(up\s+to\s+)?\d+.*guts/i.test(body) && !/ENTER_GUTS/i.test(aj)) return true;
        if (/choose\s+1\s+parameter/i.test(body) && !/CHOOSE_OPTION/i.test(aj)) return true;
        if (/during\s+your\s+opponent['’]s\s+next\s+turn/i.test(body) && !/SET_OPPONENT|SET_TURN_FLAGS/i.test(aj)) return true;
        if (/without\s+an\s+ability/i.test(body) && !/noAbility/i.test(aj)) return true;
        if (/add\s+up\s+to\s+1\s+["“].+["”]\s+and\s+up\s+to\s+1/i.test(body) && !/SELECT_ONE_PER_NAME_FROM_DROP/i.test(aj)) return true;
        return false;
      };

      const allActs = [...prefixActions, choiceAction];
      const condObj = Object.keys(condition).length ? condition : undefined;
      return {
        triggers,
        actions: allActs,
        hasUnmappedLogic: detectUnmapped(allActs, condObj),
        condition: condObj,
        summary: `Habilidade opcional (${costLabels.join(' + ')})`,
      };
    }
  }

  const detectUnmappedGeneric = (
    acts: EffectAction[],
    condObj: ParsedSkillResult['condition']
  ): boolean => {
    const aj = JSON.stringify(acts);
    const cj = JSON.stringify(condObj ?? {});
    if (triggers.length === 0) return true;
    if (/\[turn\s*1\]|\[once\s+per\s+turn\]/i.test(raw)) return true;
    if (/if\s+all\s+of\s+your\s+characters\s+are/i.test(body) && !/requireAllCharacters/i.test(cj)) return true;
    if (/if\s+there\s+are\s+\d+\s+or\s+more\s+.*in\s+your\s+drop\s+area/i.test(body)) return true;
    if (/if\s+the\s+card\s+you\s+paid\s+is/i.test(body) && !/PAY_GUTS_CHECK_FILTER/i.test(aj)) return true;
    if (/if\s+this\s+character\s+entered\s+on\s+top\s+of/i.test(body) && !/requireEnteredOn/i.test(cj)) return true;
    if (/reveal\s+the\s+top\s+card\s+of\s+your\s+deck\.\s*if\s+that\s+card\s+is/i.test(body) && !/REVEAL_TOP/i.test(aj)) return true;
    if (/you\s+may\s+discard\s+\d+.*to\s+use\s+this\s+skill/i.test(body) && !/SELECT_FROM_HAND/i.test(aj)) return true;
    if (/pay\s+\d+\s+guts/i.test(body) && !/PAY_GUTS/i.test(aj)) return true;
    if (/play\s+(up\s+to\s+)?\d+.*guts/i.test(body) && !/ENTER_GUTS/i.test(aj)) return true;
    if (/choose\s+1\s+parameter/i.test(body) && !/CHOOSE_OPTION/i.test(aj)) return true;
    if (/during\s+your\s+opponent['’]s\s+next\s+turn/i.test(body) && !/SET_OPPONENT|SET_TURN_FLAGS/i.test(aj)) return true;
    if (/without\s+an\s+ability/i.test(body) && !/noAbility/i.test(aj)) return true;
    if (/add\s+up\s+to\s+1\s+["“].+["”]\s+and\s+up\s+to\s+1/i.test(body) && !/SELECT_ONE_PER_NAME_FROM_DROP/i.test(aj)) return true;
    return false;
  };

  // CASE B: Modal "Choose one of the following. ▶ ... ▶ ..." (without outer cost)
  if (/choose\s+one\s+of\s+the\s+following/i.test(body) && body.includes('▶')) {
    const actions = parseModalChooseOne(body, card);
    const chooseNode = actions.find((a) => a.type === 'CHOOSE_OPTION');
    const condObj = Object.keys(condition).length ? condition : undefined;
    const hasUnmappedLogic =
      (chooseNode?.type === 'CHOOSE_OPTION'
        ? chooseNode.options.some((o) => o.actions.length === 0)
        : true) || detectUnmappedGeneric(actions, condObj);
    return {
      triggers,
      actions,
      hasUnmappedLogic,
      condition: condObj,
      summary: 'Escolha modal',
    };
  }

  // CASE C: Direct automatic actions
  const directActions = parseEffectSegment(body, card, true);

  const hasComplexKeywords =
    /odd\s+number\s+of\s+guts|swap|switch|copy|opponent['’]s\s+event\s+area|cannot\s+play\s+characters\s+with\s+original/i.test(
      body
    );

  const condObj = Object.keys(condition).length ? condition : undefined;
  return {
    triggers,
    actions: directActions,
    hasUnmappedLogic:
      directActions.length === 0 ||
      hasComplexKeywords ||
      detectUnmappedGeneric(directActions, condObj),
    condition: condObj,
    summary:
      directActions.length > 0
        ? directActions.map((a) => a.type).join(' → ')
        : 'Resolução manual recomendada',
  };
}

const manualSkillFlagCache = new Map<string, boolean>();

/**
 * Returns true if the card has non-empty `skillText` that is NOT yet 100% automated
 * by `parseCardSkill` / `effectResolver` (same single-source-of-truth criterion as `audit_skills.ts`).
 */
export function isCardSkillManual(card: Card): boolean {
  const cached = manualSkillFlagCache.get(card.id);
  if (cached !== undefined) return cached;

  const hasSkill = Boolean(card.skillText && card.skillText.trim().length > 0);
  if (!hasSkill) {
    manualSkillFlagCache.set(card.id, false);
    return false;
  }

  const parsed = parseCardSkill(card);
  const isManual = parsed.hasUnmappedLogic || parsed.actions.length === 0;
  manualSkillFlagCache.set(card.id, isManual);
  return isManual;
}

/**
 * Returns the unique cards in a deck whose skills still require manual resolution.
 */
export function getManualSkillCardsInDeck(
  entries: DeckEntry[],
  cardMap: Map<string, Card>
): Card[] {
  const seen = new Set<string>();
  const result: Card[] = [];
  for (const entry of entries) {
    if (entry.count <= 0) continue;
    const card = cardMap.get(entry.cardId);
    if (!card || seen.has(card.id)) continue;
    if (isCardSkillManual(card)) {
      seen.add(card.id);
      result.push(card);
    }
  }
  return result;
}
