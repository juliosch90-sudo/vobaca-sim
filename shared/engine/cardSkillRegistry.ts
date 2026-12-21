import type { Card } from '../types/card.js';
import type {
  ChoiceOptionDef,
  ParsedSkillResult,
  PowerStatKey,
} from '../types/effects.js';

import { parseJpRegisteredCardSkill } from './jpCardSkillRegistry.js';
import { parseEnRegisteredCardSkill } from './enCardSkillRegistry.js';

const ALL_COURT_TRIGGERS = [
  'ON_SERVE',
  'ON_RECEIVE',
  'ON_TOSS',
  'ON_ATTACK',
  'ON_BLOCK',
] as const;

/**
 * Extracts the two selectable official character names from Dual-Name cards
 * (e.g. `When you play this card, treat its card name as “Shoyo Hinata” or “Kenma Kozume”...`).
 */
export function getDualNameOptions(card: Card): [string, string] | null {
  const raw = card.skillText ?? '';
  const m = raw.match(
    /treat\s+its\s+card\s+name\s+as\s+[“"]([^”"]+)[”"]\s+or\s+[“"]([^”"]+)[”"]/i
  );
  if (!m) return null;
  return [m[1].trim(), m[2].trim()];
}

/**
 * Extracts hand-activation phases for `[Block Phase][Hand]` / `[Receive Phase][Hand]` cards.
 */
export function getHandSkillPhases(
  card: Card
): ('RECEIVE' | 'BLOCK' | 'ATTACK')[] {
  const raw = (card.skillText ?? '').toLowerCase();
  if (!raw.includes('[hand]')) return [];
  const phases: ('RECEIVE' | 'BLOCK' | 'ATTACK')[] = [];
  if (raw.includes('[receive phase]') || raw.includes('[draw phase]')) {
    phases.push('RECEIVE');
  }
  if (raw.includes('[block phase]')) phases.push('BLOCK');
  if (raw.includes('[attack phase]')) phases.push('ATTACK');
  return phases;
}

export function handSkillPutsSelfInEventArea(card: Card): boolean {
  const raw = (card.skillText ?? '').toLowerCase();
  return raw.includes('put this card from your hand into your event area');
}

export function handSkillBackAttacks(card: Card): boolean {
  const raw = (card.skillText ?? '').toLowerCase();
  return raw.includes('[hand]') && raw.includes('[back attack');
}

/**
 * Checks whether an Event card's phase header includes a given tag (e.g. 'Serve', 'Draw', 'Receive', 'Set', 'Attack', 'Block').
 */
export function cardHasEventPhaseTag(card: Card, phaseTag: string): boolean {
  if (card.cardType !== 'Event') return false;
  const header = (card.skillText ?? '').split('\n')[0]?.toLowerCase() ?? '';
  const tag = phaseTag.toLowerCase();
  if (tag === 'set' || tag === 'toss') {
    return header.includes('[set]') || header.includes('[toss]');
  }
  return header.includes(`[${tag}]`);
}

function buildChooseParamOptions(card: Card, amount: number): ChoiceOptionDef[] {
  const stats: { key: PowerStatKey; label: string }[] = [
    { key: 'serve', label: `Saque (+${amount} SRV)` },
    { key: 'receive', label: `Recepção (+${amount} RCV)` },
    { key: 'toss', label: `Levantamento (+${amount} SET)` },
    { key: 'attack', label: `Ataque (+${amount} ATK)` },
    { key: 'block', label: `Bloqueio (+${amount} BLK)` },
  ];
  return stats.map((s) => ({
    id: `param_${s.key}`,
    label: s.label,
    description: `${card.name}: +${amount} ${s.key.toUpperCase()}.`,
    actions: [{ type: 'MODIFY_POWER', stat: s.key, amount, note: card.name }],
  }));
}

/**
 * Exact automated skill definitions for specialized Booster/Promo cards (plus upgraded
 * deck-top cost & [Hand] cards) that go beyond simple regex patterns.
 * Returns `null` to fall back to the generic `parseCardSkill` parser.
 */
export function parseRegisteredCardSkill(card: Card): ParsedSkillResult | null {
  // 1. ALL 14 Dual-Name cards (HV-P01-072/073, HV-P02-077/078, HV-PR-012/016/017/018/036/038/039/040/041/042)
  const dualNames = getDualNameOptions(card);
  if (dualNames) {
    const [nameA, nameB] = dualNames;
    return {
      triggers: [...ALL_COURT_TRIGGERS],
      actions: [
        {
          type: 'CHOOSE_OPTION',
          promptTitle: `${card.name} — Escolher Nome do Personagem`,
          promptDescription: `Até o fim deste turno, trate o nome desta carta como "${nameA}" ou "${nameB}".`,
          options: [
            {
              id: 'alias_a',
              label: nameA,
              description: `Tratar como "${nameA}" até a End Phase.`,
              actions: [{ type: 'SET_CARD_ALIAS', aliasName: nameA, zone: 'serve' }],
            },
            {
              id: 'alias_b',
              label: nameB,
              description: `Tratar como "${nameB}" até a End Phase.`,
              actions: [{ type: 'SET_CARD_ALIAS', aliasName: nameB, zone: 'serve' }],
            },
          ],
        },
      ],
      hasUnmappedLogic: false,
      summary: `Nome duplo (${nameA} / ${nameB})`,
    };
  }

  const lookupKey =
    card.aliasOf ??
    (card.cardNo.endsWith('-EN') ? card.cardNo : (card.baseId ?? card.cardNo));
  const jpResult = parseJpRegisteredCardSkill(card, lookupKey);
  if (jpResult) return jpResult;
  const enResult = parseEnRegisteredCardSkill(card, lookupKey);
  if (enResult) return enResult;

  switch (lookupKey) {
    // =========================================================================
    // LOTE 1 — HV-D04 (Starter Deck Aoba Johsai High School)
    // =========================================================================
    case 'HV-D04-001': // Toru Oikawa [Enter][Serve Area][Set Area]
      return {
        triggers: ['ON_SERVE', 'ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts?`,
            promptDescription:
              'Pague 2 Guts. Se todas as cartas pagas forem Aoba Johsai, escolha 1 parâmetro deste personagem para +2.',
            options: [
              {
                id: 'pay_oikawa_d04',
                label: 'Pagar 2 Guts (se todas Aoba Johsai → +2 parâmetro)',
                requiresGuts: { count: 2 },
                actions: [
                  {
                    type: 'PAY_GUTS_CHECK_FILTER',
                    count: 2,
                    filter: { school: 'Aoba Johsai', label: 'Aoba Johsai' },
                    onMatchedActions: [
                      {
                        type: 'CHOOSE_OPTION',
                        promptTitle: `${card.name} — Escolher Parâmetro (+2)`,
                        promptDescription:
                          'Todas as cartas pagas são Aoba Johsai! Escolha qual parâmetro recebe +2:',
                        options: buildChooseParamOptions(card, 2),
                      },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Pagar 2 Guts (Aoba Johsai) → +2 parâmetro',
      };

    case 'HV-D04-002': // Hajime Iwaizumi [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireTossNames: ['Toru Oikawa'] },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts?`,
            promptDescription:
              'Com "Toru Oikawa" no Levantamento: pague 2 Guts para +3 ATK (+1 extra se tiver menos cartas no Placar que o oponente).',
            options: [
              {
                id: 'pay_iwaizumi_d04',
                label: 'Pagar 2 Guts (+3 ATK / +4 se atrás no Placar)',
                requiresGuts: { count: 2 },
                actions: [
                  { type: 'PAY_GUTS', count: 2 },
                  {
                    type: 'MODIFY_POWER',
                    stat: 'attack',
                    amount: 3,
                    conditionalScoreCompare: {
                      mode: 'fewer_than_opp',
                      extraAmount: 1,
                    },
                    note: card.name,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set Oikawa + 2 Guts → +3 ATK (+1 se menos Score)',
      };

    case 'HV-D04-005': // Yutaro Kindaichi [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: { maxOpponentOffense: 2 },
        actions: [{ type: 'SET_STUFFED', power: 6 }],
        hasUnmappedLogic: false,
        summary: 'Ofensiva ≤ 2 → Stuffed(6)',
      };

    case 'HV-D04-008': // Shinji Watari [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 4 Guts?`,
            promptDescription:
              'Pague 4 Guts para comprar 1 carta e dar +2 Recepção a este personagem.',
            options: [
              {
                id: 'pay_watari_d04',
                label: 'Pagar 4 Guts (Comprar 1 + +2 RCV)',
                requiresGuts: { count: 4 },
                actions: [
                  { type: 'PAY_GUTS', count: 4 },
                  { type: 'DRAW_CARDS', count: 1 },
                  {
                    type: 'MODIFY_POWER',
                    stat: 'receive',
                    amount: 2,
                    note: card.name,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Pagar 4 Guts → Comprar 1 + +2 RCV',
      };

    case 'HV-D04-012': // Event [Serve][Attack] "...Unfortunately — There's No Way You're Missing That."
      return {
        triggers: ['ON_PLAY', 'ON_SERVE', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-D04-012',
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — +1 Parâmetro (Aoba Johsai)`,
            promptDescription:
              'Escolha 1 parâmetro do seu personagem Aoba Johsai para receber +1 (e compre 1 carta se estiver na Fase de Ataque):',
            options: [
              {
                id: 'd04_012_srv',
                label: 'Saque (+1 SRV)',
                actions: [
                  {
                    type: 'MODIFY_POWER',
                    stat: 'serve',
                    amount: 1,
                    requireActiveSchool: 'Aoba Johsai',
                    note: card.name,
                  },
                  {
                    type: 'IF_PHASE_ACTIONS',
                    phases: ['ATTACK'],
                    actions: [{ type: 'DRAW_CARDS', count: 1 }],
                  },
                ],
              },
              {
                id: 'd04_012_atk',
                label: 'Ataque (+1 ATK)',
                actions: [
                  {
                    type: 'MODIFY_POWER',
                    stat: 'attack',
                    amount: 1,
                    requireActiveSchool: 'Aoba Johsai',
                    note: card.name,
                  },
                  {
                    type: 'IF_PHASE_ACTIONS',
                    phases: ['ATTACK'],
                    actions: [{ type: 'DRAW_CARDS', count: 1 }],
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Aoba Johsai +1 parâmetro + Comprar 1 no Ataque (1x/turno)',
      };

    case 'HV-D04-013': // Event [Receive] "You Guys Are So Reliable Your Captain's Feeling Sad!!"
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Aoba Johsai',
            note: card.name,
          },
          {
            type: 'REVEAL_TOP_AND_ADD',
            count: 1,
            addFilter: { school: 'Aoba Johsai', label: 'Aoba Johsai' },
            restDestination: 'bottom',
            onRevealedMatchActions: {
              filter: { cardType: 'Event', label: 'Event' },
              actions: [{ type: 'DRAW_CARDS', count: 1 }],
            },
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Aoba Johsai +1 RCV + revelar topo 1 (Aoba → mão; se Event → comprar 1)',
      };

    // =========================================================================
    // HV-P01-EN
    // =========================================================================
    case 'HV-P01-013':
    case 'HV-P01-013-EN': // Chikara Ennoshita [Receive Phase][Hand]
    case 'HV-P01-031-EN': // Yuki Shibayama [Receive Phase][Hand]
    case 'HV-P02-035-EN': // Yuto Kosaku [Receive Phase][Hand]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 2,
            note: `${card.name} [Hand]`,
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] Descartar → +2 Receive',
      };

    case 'HV-P01-032-EN': // Tamahiko Teshiro
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'SET_OPPONENT_DEBUFF',
            silenceReceiveAndSet: true,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Silencia habilidades de Receive e Set do oponente no próximo turno',
      };

    case 'HV-P01-033-EN': // Toru Oikawa [Enter][Serve Area][Set Area]
      return {
        triggers: ['ON_SERVE', 'ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar Habilidade?`,
            promptDescription:
              'Descarte 1 carta Aoba Johsai: +1 em um parâmetro escolhido; se o oponente tiver 4+ cartas na mão, ele descarta 1.',
            options: [
              {
                id: 'activate',
                label: 'Ativar (Descartar 1 Aoba Johsai)',
                description: 'Escolhe +1 em 1 parâmetro e força descarte se oponente tiver ≥ 4 cartas.',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Aoba Johsai', label: 'Aoba Johsai' },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Aoba Johsai', label: 'Aoba Johsai' },
                    promptTitle: `${card.name} — Descartar 1 Aoba Johsai`,
                    promptDescription: 'Escolha 1 carta Aoba Johsai da mão para enviar ao Descarte.',
                  },
                  {
                    type: 'CHOOSE_OPTION',
                    promptTitle: `${card.name} — Escolher Parâmetro (+1)`,
                    promptDescription: 'Escolha 1 parâmetro deste personagem para receber +1:',
                    options: buildChooseParamOptions(card, 1),
                  },
                  {
                    type: 'OPPONENT_DISCARD_HAND',
                    minOppHand: 4,
                    count: 1,
                  },
                ],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Pular)',
                description: 'Preserva suas cartas da mão.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Descarta 1 Aoba Johsai → +1 parâmetro + oponente descarta 1 (se ≥4)',
      };

    case 'HV-P01-034-EN': // Toru Oikawa [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar Habilidade?`,
            promptDescription:
              'Pague 1 Guts: se pagou uma carta Aoba Johsai, o oponente embaralha toda a mão no baralho e compra 6 cartas.',
            options: [
              {
                id: 'activate',
                label: 'Ativar (Pagar 1 Guts)',
                description: 'Se for Aoba Johsai, oponente embaralha a mão e compra 6.',
                requiresGuts: { count: 1, zones: ['serve'] },
                actions: [
                  {
                    type: 'PAY_GUTS_CHECK_FILTER',
                    count: 1,
                    zones: ['serve'],
                    filter: { school: 'Aoba Johsai', label: 'Aoba Johsai' },
                    onMatchedActions: [
                      { type: 'SHUFFLE_OPPONENT_HAND_DRAW', drawCount: 6 },
                    ],
                  },
                ],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Pular)',
                description: 'Preserva seus Guts.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Paga 1 Guts Aoba Johsai → oponente embaralha mão e compra 6',
      };

    case 'HV-P01-041-EN': // Akira Kunimi [Feint (4)]
      return {
        triggers: ['ON_ATTACK'],
        condition: {
          requireAllCharactersSchool: 'Aoba Johsai',
          maxOpponentHand: 3,
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar [Feint (4)]?`,
            promptDescription:
              'Pague 1 Guts: define Ofensiva em 4 no fim do turno e impede o oponente de Bloquear.',
            options: [
              {
                id: 'activate',
                label: 'Ativar [Feint (4)] (Pagar 1 Guts)',
                description: 'Ofensiva = 4 e oponente não pode Bloquear no próximo turno.',
                requiresGuts: { count: 1, zones: ['attack'] },
                actions: [
                  { type: 'PAY_GUTS', count: 1, zones: ['attack'] },
                  { type: 'SET_FEINT', power: 4 },
                ],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Pular)',
                description: 'Preserva seus Guts.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Paga 1 Guts (Aoba Johsai + mão adv ≤3) → [Feint (4)]',
      };

    case 'HV-P01-043-EN': // Kotaro Bokuto (odd Guts in Attack Area)
      return {
        triggers: ['ON_ATTACK'],
        condition: {
          requireEnteredFromHand: true,
          requireAllCharactersSchool: 'Fukurodani',
          requireOddGutsInZone: 'attack',
        },
        actions: [
          {
            type: 'MODIFY_POWER',
            stat: 'attack',
            amount: 5,
            note: `${card.name} (Guts ímpar)`,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Se da mão + todos Fukurodani + Guts ímpar no Ataque → +5 Attack',
      };

    case 'HV-P01-051-EN': // Tatsuki Washio (mandatory deck-top cost -> Deflection 3)
      return {
        triggers: ['ON_BLOCK'],
        condition: {
          minOpponentOffense: 4,
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar [Deflection (3)]?`,
            promptDescription:
              'Envie a carta do topo do baralho ao Descarte (custo). Se for Fukurodani, ativa [Deflection (3)].',
            options: [
              {
                id: 'activate',
                label: 'Ativar (Enviar topo 1 do baralho)',
                description: 'Se for Fukurodani: -3 Ofensiva e vai direto para Draw + Recepção.',
                requiresDeckCards: 1,
                actions: [
                  {
                    type: 'MILL_TOP_DECK',
                    count: 1,
                    isCost: true,
                    matchAllFilter: { school: 'Fukurodani', label: 'Fukurodani' },
                    onAllMatchedActions: [{ type: 'DEFLECTION', amount: 3 }],
                  },
                ],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Pular)',
                description: 'Não envia carta do topo do baralho.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Custo topo 1 baralho (se Fukurodani) → [Deflection (3)]',
      };

    case 'HV-P01-060-EN': // Yudai Hyakuzawa [Deflection (2)]
    case 'HV-P02-049-EN': // Satori Tendo [Deflection (2)]
      return {
        triggers: ['ON_BLOCK'],
        condition: {
          minOpponentOffense: 4,
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar [Deflection (2)]?`,
            promptDescription:
              'Reduz a Ofensiva do oponente em -2, encerra o Bloqueio imediatamente e inicia sua Draw Phase + Recepção.',
            options: [
              {
                id: 'activate',
                label: 'Ativar [Deflection (2)]',
                description: 'Ofensiva -2 → Draw Phase → Recepção.',
                actions: [{ type: 'DEFLECTION', amount: 2 }],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Continuar Bloqueio)',
                description: 'Permanece na fase de Bloqueio.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Se Ofensiva adv ≥ 4 → [Deflection (2)]',
      };

    case 'HV-P01-065-EN': // Shinsuke Kita
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CONDITIONAL_OPP_EVENT_MODIFIER',
            phaseTags: ['Set', 'Attack'],
            minCount: 5,
            actions: [
              {
                type: 'MODIFY_POWER',
                stat: 'receive',
                amount: 6,
                note: card.name,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Se ≥5 Eventos [Set]/[Attack] no oponente → +6 Receive',
      };

    case 'HV-P01-074-EN': // Ikkei Ukai (Event [Attack])
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
          {
            type: 'CONDITIONAL_OPP_EVENT_MODIFIER',
            phaseTags: ['Draw', 'Receive'],
            minCount: 5,
            actions: [
              {
                type: 'MODIFY_POWER',
                stat: 'attack',
                amount: 2,
                note: `${card.name} (bônus ≥5 Eventos adv)`,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + +1 Attack (+2 adicional se ≥5 Eventos [Draw]/[Receive] adv)',
      };

    case 'HV-P01-076-EN': // GOOD LUCK. (Event [Draw])
      return {
        triggers: ['ON_PLAY'],
        actions: [
          {
            type: 'ADD_GUTS_SAME_AFFILIATION_TO_HAND',
            count: 2,
            maxHandSize: 4,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Se mão ≤4 → recupera 2 Guts de mesma afiliação de uma área para a mão',
      };

    case 'HV-P01-080-EN': // Yasufumi Nekomata (Event [Receive])
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
          {
            type: 'CONDITIONAL_OPP_EVENT_MODIFIER',
            phaseTags: ['Set', 'Attack'],
            minCount: 5,
            actions: [
              {
                type: 'MODIFY_POWER',
                stat: 'receive',
                amount: 2,
                note: `${card.name} (bônus ≥5 Eventos adv)`,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + +1 Receive (+2 adicional se ≥5 Eventos [Set]/[Attack] adv)',
      };

    case 'HV-P01-082-EN': // THAT'S THE IMPORTANCE... OF STAYING CONNECTED AS A TEAM.
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Escolha um Efeito`,
            promptDescription: 'Selecione qual opção resolver:',
            options: [
              {
                id: 'opt_1',
                label: 'Um personagem Nekoma recebe +1 Receive Point',
                description: 'One of your Nekoma characters gets +1 Receive Point.',
                actions: [
                  {
                    type: 'MODIFY_POWER',
                    stat: 'receive',
                    amount: 1,
                    note: card.name,
                  },
                ],
              },
              {
                id: 'opt_2',
                label: 'Se seu personagem Nekoma tem ≥5 Receive, define Receive em 7',
                description:
                  'If one of your Nekoma characters has 5 or more Receive Point, set its Receive Point to 7.',
                actions: [
                  {
                    type: 'SET_STAT_VALUE',
                    stat: 'receive',
                    value: 7,
                    minCurrentPower: 5,
                    requireSchool: 'Nekoma',
                    note: card.name,
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + escolha (+1 Receive ou define Receive = 7 se Nekoma ≥5)',
      };

    // =========================================================================
    // HV-P02-EN
    // =========================================================================
    case 'HV-P02-006-EN': // Yu Nishinoya
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CONDITIONAL_OPP_EVENT_MODIFIER',
            phaseTags: ['Serve'],
            minCount: 3,
            actions: [
              { type: 'DRAW_CARDS', count: 1 },
              {
                type: 'MODIFY_POWER',
                stat: 'receive',
                amount: 3,
                note: card.name,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Se ≥3 Eventos [Serve] no oponente → compra 1 + +3 Receive',
      };

    case 'HV-P02-011-EN': // Kazuhito Narita [Block Phase][Receive Phase][Hand]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE', 'ON_BLOCK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} [Hand] — Escolher Parâmetro (+1)`,
            promptDescription:
              'Escolha 1 parâmetro de um personagem Karasuno para receber +1:',
            options: buildChooseParamOptions(card, 1),
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] Descartar → +1 em parâmetro escolhido (Karasuno)',
      };

    case 'HV-P02-037-EN': // Takanobu Aone (Side Blocker swap from Drop)
      return {
        triggers: ['ON_BLOCK'],
        condition: {
          requireEnteredFromHand: true,
          requireSideBlocker: true,
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Trocar com Drop Area?`,
            promptDescription:
              'Coloque este Side Blocker no fundo do baralho para jogar 1 "Takanobu Aone" do Descarte como Side Blocker com BLK 3.',
            options: [
              {
                id: 'activate',
                label: 'Ativar (Trocar com "Takanobu Aone" do Descarte → BLK 3)',
                description: 'Envia esta carta ao fundo do baralho e traz Aone do Descarte com BLK 3.',
                actions: [
                  {
                    type: 'SWAP_SIDE_BLOCKER_FROM_DROP',
                    cardName: 'Takanobu Aone',
                    setBlockValue: 3,
                  },
                ],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Manter em quadra)',
                description: 'Mantém este Takanobu Aone no Bloqueio.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Side Blocker da mão → fundo do deck + joga Aone do Descarte com BLK 3',
      };

    case 'HV-P02-039-EN': // Kenji Futakuchi (Date Tech S in Set -> Block <= 6 fails)
      return {
        triggers: ['ON_ATTACK'],
        condition: {
          requireTossSchoolPos: { school: 'Date Tech', position: 'S' },
        },
        actions: [
          {
            type: 'SET_OPPONENT_DEBUFF',
            minBlockRequired: 7,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Se Set Area for Date Tech S → Bloqueio adv ≤6 falha',
      };

    case 'HV-P02-041-EN': // Kosuke Sakunami [Block Phase][Hand]
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK'],
        actions: [
          {
            type: 'MILL_TOP_DECK',
            count: 3,
            matchAllFilter: { school: 'Date Tech', label: 'Date Tech' },
            onAllMatchedActions: [
              {
                type: 'PLAY_FROM_DROP_AS_SIDE_BLOCKER',
                filter: {
                  school: 'Date Tech',
                  cardType: 'Character',
                  noAbility: true,
                  label: 'Personagem Date Tech sem habilidade',
                },
                promptTitle: `${card.name} — Jogar Side Blocker do Descarte`,
                promptDescription:
                  'Todas as cartas enviadas são Date Tech! Escolha até 1 personagem Date Tech sem habilidade do Descarte para entrar como Side Blocker.',
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] Descartar → envia topo 3 ao Descarte → joga Side Blocker Date Tech sem skill',
      };

    case 'HV-P02-042-EN': // Yasushi Kamasaki
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          {
            type: 'CONDITIONAL_OPP_EVENT_MODIFIER',
            phaseTags: ['Set', 'Attack'],
            minCount: 4,
            actions: [
              {
                type: 'MODIFY_POWER',
                stat: 'block',
                amount: 5,
                note: card.name,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Se ≥4 Eventos [Set]/[Attack] no oponente → +5 Block',
      };

    case 'HV-P02-058-EN': // Akira Kunimi (Pay 2 Guts -> Draw until 3 in hand)
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar Habilidade?`,
            promptDescription: 'Pague 2 Guts: compre cartas até ficar com 3 cartas na mão.',
            options: [
              {
                id: 'activate',
                label: 'Ativar (Pagar 2 Guts → Comprar até 3 na mão)',
                description: 'Draw cards until you have 3 cards in your hand.',
                requiresGuts: { count: 2, zones: ['receive'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['receive'] },
                  { type: 'DRAW_UNTIL_HAND', targetSize: 3 },
                ],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Pular)',
                description: 'Preserva seus Guts.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Paga 2 Guts → compra até ter 3 cartas na mão',
      };

    case 'HV-P02-064-EN': // Kotaro Bokuto [Enter][Court]
      return {
        triggers: [...ALL_COURT_TRIGGERS],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Manter Atributos?`,
            promptDescription:
              'Você pode descartar 2 cartas da mão. Se não descartar, todos os parâmetros deste personagem viram 0.',
            options: [
              {
                id: 'discard_keep',
                label: 'Descartar 2 cartas (Manter atributos)',
                description: 'Descarta 2 cartas da mão para manter os atributos completos.',
                requiresHandCards: 2,
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 2,
                    maxPick: 2,
                    destination: 'drop',
                    promptTitle: `${card.name} — Descartar 2 Cartas`,
                    promptDescription: 'Escolha 2 cartas da mão para enviar ao Descarte.',
                  },
                ],
              },
              {
                id: 'zero_stats',
                label: 'Não descartar (Zerar atributos para 0)',
                description: 'Preserva sua mão, mas todos os parâmetros deste Kotaro Bokuto viram 0 neste turno.',
                actions: [{ type: 'ZERO_CARD_STATS' }],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Enter][Court] Descarta 2 ou zera todos os parâmetros deste personagem',
      };

    case 'HV-P02-066-EN': // Keiji Akaashi (mandatory deck-top 3 cost + 2 Guts + silence Bokuto)
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar Habilidade?`,
            promptDescription:
              'Envie o topo 3 do baralho ao Descarte e pague 2 Guts: +2 Set Point e seus "Kotaro Bokuto" não podem usar habilidades neste turno.',
            options: [
              {
                id: 'activate',
                label: 'Ativar (Topo 3 do baralho + 2 Guts)',
                description: '+2 Set Point e silencia habilidades de "Kotaro Bokuto" neste turno.',
                requiresDeckCards: 3,
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'MILL_TOP_DECK', count: 3, isCost: true },
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                  {
                    type: 'SET_OPPONENT_DEBUFF',
                    silenceOwnCharacterName: 'Kotaro Bokuto',
                  },
                ],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Pular)',
                description: 'Preserva baralho e Guts.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Custo topo 3 + 2 Guts → +2 Set + silencia Kotaro Bokuto neste turno',
      };

    case 'HV-P02-067-EN': // Keiji Akaashi [Setter Dump(3)]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Enviar até 1 do topo para [Setter Dump(3)]?`,
            promptDescription:
              'Envie até 1 carta do topo do baralho ao Descarte. Se for um Personagem Fukurodani, você poderá descartar 1 carta da mão para ativar [Setter Dump(3)].',
            options: [
              {
                id: 'mill_one',
                label: 'Enviar 1 carta do topo do baralho',
                description: 'Se for Personagem Fukurodani, habilita descartar 1 para [Setter Dump(3)].',
                requiresDeckCards: 1,
                actions: [
                  {
                    type: 'MILL_TOP_DECK',
                    count: 1,
                    matchAllFilter: {
                      school: 'Fukurodani',
                      cardType: 'Character',
                      label: 'Personagem Fukurodani',
                    },
                    onAllMatchedActions: [
                      {
                        type: 'CHOOSE_OPTION',
                        promptTitle: `${card.name} — Ativar [Setter Dump(3)]?`,
                        promptDescription:
                          'Personagem Fukurodani enviado! Descarte 1 carta da mão para encerrar imediatamente o turno com Ofensiva 3 (sem Bloqueio adversário).',
                        options: [
                          {
                            id: 'activate',
                            label: 'Ativar [Setter Dump(3)] (Descartar 1)',
                            description: 'Ofensiva = 3, pula Ataque e oponente não pode Bloquear.',
                            requiresHandCards: 1,
                            actions: [
                              {
                                type: 'SELECT_FROM_HAND',
                                minPick: 1,
                                maxPick: 1,
                                destination: 'drop',
                                promptTitle: `${card.name} — Descartar 1 para [Setter Dump(3)]`,
                                promptDescription: 'Escolha 1 carta da mão para enviar ao Descarte.',
                              },
                              { type: 'SETTER_DUMP', power: 3 },
                            ],
                          },
                          {
                            id: 'skip',
                            label: 'Não Ativar (Continuar para Ataque)',
                            description: 'Segue normalmente para a fase de Ataque.',
                            actions: [],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
              {
                id: 'skip',
                label: 'Enviar 0 cartas (Pular)',
                description: 'Não envia nenhuma carta do topo do baralho.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Envia até 1 topo (Personagem Fukurodani) → descarta 1 → [Setter Dump(3)]',
      };

    case 'HV-P02-080-EN': // Ittetsu Takeda (Event [Draw])
      return {
        triggers: ['ON_PLAY'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'SELECT_FROM_OPPONENT_EVENT_AREA',
            minPick: 0,
            maxPick: 1,
            destination: 'deck-bottom',
            filter: {
              positions: ['Head Coach', 'Former Head Coach', 'Coach'],
              label: 'Head Coach / Former Head Coach / Coach',
            },
            promptTitle: `${card.name} — Devolver Técnico do Oponente ao Fundo`,
            promptDescription:
              'Você pode escolher 1 carta Coach/Head Coach da Área de Eventos do oponente para colocar no fundo do baralho dele e olhar o topo 3 do seu baralho.',
            onSelectedActions: [
              {
                type: 'SEARCH_TOP_DECK',
                lookCount: 3,
                minPick: 0,
                maxPick: 1,
                filter: {
                  school: 'Karasuno',
                  cardType: 'Character',
                  label: 'Personagem Karasuno',
                },
                restDestination: 'bottom',
                promptTitle: `${card.name} — Ver Topo 3 do Baralho`,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + devolve Técnico adv ao fundo → busca topo 3 (Personagem Karasuno)',
      };

    case 'HV-P02-091-EN': // THE STRONGEST FORM OF DEFENCE...
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'block', amount: 1, note: card.name },
          {
            type: 'CONDITIONAL_OPP_EVENT_MODIFIER',
            phaseTags: ['Set', 'Attack'],
            minCount: 4,
            actions: [
              {
                type: 'MODIFY_POWER',
                stat: 'block',
                amount: 6,
                note: `${card.name} (bônus ≥4 Eventos adv)`,
              },
            ],
          },
          { type: 'SET_STUFFED', power: 7 },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + +1 Block (+6 se ≥4 Eventos [Set]/[Attack] adv) + [Stuffed(7)]',
      };

    // =========================================================================
    // HV-PR-EN
    // =========================================================================
    case 'HV-PR-024-EN': // Toru Oikawa (Pay 3 Guts -> +2 Set + opponent shuffles hand & draws 4)
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar Habilidade?`,
            promptDescription:
              'Pague 3 Guts: +2 Set Point e o oponente embaralha a mão no baralho e compra 4 cartas.',
            options: [
              {
                id: 'activate',
                label: 'Ativar (Pagar 3 Guts)',
                description: '+2 Set Point + oponente embaralha a mão e compra 4.',
                requiresGuts: { count: 3, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 3, zones: ['toss'] },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                  { type: 'SHUFFLE_OPPONENT_HAND_DRAW', drawCount: 4 },
                ],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Pular)',
                description: 'Preserva seus Guts.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Paga 3 Guts → +2 Set + oponente embaralha mão e compra 4',
      };

    case 'HV-PR-027-EN': // Kenji Futakuchi (mill 3 on opponent non-draw hand add)
      return {
        triggers: ['ON_SERVE', 'ON_BLOCK', 'ON_ATTACK'],
        actions: [
          {
            type: 'SET_OPPONENT_DEBUFF',
            millOnNonDrawAdd: 3,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'No próximo turno do oponente, adicionar à mão sem comprar descarta topo 3',
      };

    case 'HV-PR-028-EN': // Kenjiro Shirabu (Pay 2 Guts -> send up to 1 opp Event to Drop + -2 Receive)
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar Habilidade?`,
            promptDescription:
              'Pague 2 Guts: envia até 1 carta da Área de Eventos do oponente ao Descarte e aplica -2 Receive no próximo turno dele.',
            options: [
              {
                id: 'activate',
                label: 'Ativar (Pagar 2 Guts)',
                description: 'Remove até 1 Evento do oponente + -2 Receive no próximo turno dele.',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  {
                    type: 'SELECT_FROM_OPPONENT_EVENT_AREA',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'drop',
                    promptTitle: `${card.name} — Remover Evento do Oponente`,
                    promptDescription:
                      'Selecione até 1 carta da Área de Eventos do oponente para enviar ao Descarte dele.',
                  },
                  {
                    type: 'SET_OPPONENT_DEBUFF',
                    receivePenalty: 2,
                  },
                ],
              },
              {
                id: 'skip',
                label: 'Não Ativar (Pular)',
                description: 'Preserva seus Guts.',
                actions: [],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Paga 2 Guts → remove até 1 Evento adv + -2 Receive no próximo turno',
      };

    case 'HV-PR-045-EN': // Kaname Moniwa [Block Phase][Hand]
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK'],
        actions: [
          {
            type: 'MILL_TOP_DECK',
            count: 2,
            matchAllFilter: { school: 'Date Tech', label: 'Date Tech' },
            onAllMatchedActions: [
              {
                type: 'MODIFY_POWER',
                stat: 'block',
                amount: 2,
                note: `${card.name} [Hand]`,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] Descartar → envia topo 2 ao Descarte (se todos Date Tech → +2 Block)',
      };

    default:
      return null;
  }
}
