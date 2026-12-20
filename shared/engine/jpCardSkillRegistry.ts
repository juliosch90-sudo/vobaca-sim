import type { Card } from '../types/card.js';
import type {
  ChoiceOptionDef,
  ParsedSkillResult,
  PowerStatKey,
} from '../types/effects.js';
import { lookupJpP04CardSkill } from './jpP04SkillRegistry.js';

function paramOptions(card: Card, amount: number): ChoiceOptionDef[] {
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
 * Exact automated skill handlers for JP catalog cards (HV-P03, HV-P04, HV-PR JP, HVBP, HVBP2)
 * keyed by canonical baseId so Standard, Parallel and Art printings share a single handler.
 */
export function parseJpRegisteredCardSkill(
  card: Card,
  lookupKey: string
): ParsedSkillResult | null {
  switch (lookupKey) {
    // =========================================================================
    // LOTE 2 — HV-P03 (Youth & Select Team Training Camp — 65 unique skills)
    // =========================================================================
    case 'HV-P03-001': // Shoyo Hinata [Attack Phase][Hand] Ball Boy
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P03-001',
        condition: { requireAllCharactersSchool: 'Pseudo-Youth' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Efeito de Bola (Pseudo-Youth)`,
            promptDescription:
              'Compre 1 carta OU (com 6+ cartas na Área de Eventos) recupere até 1 Character do Descarte.',
            options: [
              {
                id: 'draw_1',
                label: 'Comprar 1 carta',
                actions: [{ type: 'DRAW_CARDS', count: 1 }],
              },
              {
                id: 'recover_char',
                label: '6+ Eventos: Recuperar até 1 Character do Descarte',
                requiresOwnEventCards: { count: 6 },
                actions: [
                  {
                    type: 'SELECT_FROM_DROP',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'hand',
                    filter: { cardType: 'Character', label: 'Character' },
                    promptTitle: `${card.name} — Recuperar Character`,
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] Pseudo-Youth: Comprar 1 ou (6+ Ev) Descarte → Mão',
      };

    case 'HV-P03-003': // Kei Tsukishima [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: {
          requireAllCharactersAnySchool: ['Karasuno', 'Pseudo-Youth'],
          minSelfEventAreaCards: 6,
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts?`,
            promptDescription:
              'Pague 2 Guts para +3 ATK e -3 BLK no Center Blocker adversário no próximo turno.',
            options: [
              {
                id: 'pay_tsuki_p03',
                label: 'Pagar 2 Guts (+3 ATK e -3 BLK Center Blocker)',
                requiresGuts: { count: 2 },
                actions: [
                  { type: 'PAY_GUTS', count: 2 },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                  { type: 'SET_TURN_FLAGS', opponentNextCenterBlockerPenalty: 3 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts (6+ Ev) → +3 ATK e -3 BLK Center Blocker',
      };

    case 'HV-P03-005': // Yutaro Kindaichi [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { minSelfEventAreaCards: 4 },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts?`,
            promptDescription:
              'Com 4+ cartas na Área de Eventos: pague 2 Guts para +2 ATK e -2 ATK no oponente no próximo turno.',
            options: [
              {
                id: 'pay_kindaichi_p03',
                label: 'Pagar 2 Guts (+2 ATK e -2 ATK adversário)',
                requiresGuts: { count: 2 },
                actions: [
                  { type: 'PAY_GUTS', count: 2 },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                  { type: 'SET_OPPONENT_ATTACK_DEBUFF', penalty: 2 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts (4+ Ev) → +2 ATK e -2 ATK adversário',
      };

    case 'HV-P03-006': // Yutaro Kindaichi [Enter][Block Area] Deflection(2)
    case 'HV-P03-036': // Lev Haiba [Enter][Block Area] Deflection(2)
      return {
        triggers: ['ON_BLOCK'],
        condition: { minOpponentOffense: 4 },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar [Deflection (2)]?`,
            promptDescription:
              'Ofensiva adversária ≥ 4: reduzir ofensiva em 2, encerrar Bloqueio e ir para Draw/Recepção.',
            options: [
              {
                id: 'deflect_2',
                label: 'Ativar [Deflection (2)]',
                actions: [{ type: 'DEFLECTION', amount: 2 }],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Ofensiva ≥ 4 → [Deflection (2)]',
      };

    case 'HV-P03-007': // Akira Kunimi [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: {
          requireAllCharactersAnySchool: ['Aoba Johsai', 'Pseudo-Youth'],
          minSelfEventAreaCards: 4,
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts?`,
            promptDescription:
              '4+ Eventos: compre 1 carta; se 6+ Eventos, também +3 Recepção.',
            options: [
              {
                id: 'pay_kunimi_p03',
                label: 'Pagar 3 Guts (Comprar 1 + [6+ Ev: +3 RCV])',
                requiresGuts: { count: 3 },
                actions: [
                  { type: 'PAY_GUTS', count: 3 },
                  { type: 'DRAW_CARDS', count: 1 },
                  {
                    type: 'IF_EVENT_COUNT_ACTIONS',
                    minCount: 6,
                    actions: [
                      { type: 'MODIFY_POWER', stat: 'receive', amount: 3, note: card.name },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts (4+ Ev) → Comprar 1 (+3 RCV com 6+ Ev)',
      };

    case 'HV-P03-009': // Kanji Koganegawa [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        condition: { minSelfEventAreaCards: 4 },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts?`,
            promptDescription:
              '4+ Eventos: +2 SET; se 6+ Eventos, anula [Deflection] do oponente no próximo turno.',
            options: [
              {
                id: 'pay_kogane_p03',
                label: 'Pagar 2 Guts (+2 SET + [6+ Ev: anula Deflection])',
                requiresGuts: { count: 2 },
                actions: [
                  { type: 'PAY_GUTS', count: 2 },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                  {
                    type: 'IF_EVENT_COUNT_ACTIONS',
                    minCount: 6,
                    actions: [
                      { type: 'SET_TURN_FLAGS', opponentNextNullifyDeflection: true },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts (4+ Ev) → +2 SET (6+ Ev anula Deflection)',
      };

    case 'HV-P03-011': // Tsutomu Goshiki [Receive Phase][Hand]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        condition: {
          requireAllCharactersAnySchool: ['Shiratorizawa', 'Pseudo-Youth'],
          minSelfEventAreaCards: 4,
        },
        actions: [
          { type: 'MODIFY_POWER', stat: 'receive', amount: 4, note: card.name },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] 4+ Ev → Entra na Recepção com +4 RCV',
      };

    case 'HV-P03-013': // Yusho Sagae [Attack Phase][Hand] Ball Boy
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P03-013',
        condition: { requireAllCharactersSchool: 'Pseudo-Youth' },
        actions: [
          {
            type: 'SEARCH_TOP_DECK',
            lookCount: 2,
            minPick: 0,
            maxPick: 1,
            filter: { cardType: 'Character', label: 'Character' },
            restDestination: 'bottom',
            promptTitle: `${card.name} — Topo 2 (Character)`,
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] Pseudo-Youth: Topo 2 → até 1 Character',
      };

    case 'HV-P03-014': // Kai Akakura [Attack Phase][Hand] Ball Boy
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P03-014',
        condition: { requireAllCharactersSchool: 'Pseudo-Youth' },
        actions: [
          {
            type: 'REVEAL_TOP_AND_ADD',
            count: 3,
            addFilter: { cardType: 'Event', label: 'Event' },
            restDestination: 'bottom',
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] Pseudo-Youth: Topo 3 → todos os Eventos à mão',
      };

    case 'HV-P03-016': // Yudai Hyakuzawa (reactive when Set enters, while in Receive)
      return {
        triggers: ['ON_TOSS'],
        condition: { requireAllCharactersAnySchool: ['Kakugawa', 'Pseudo-Youth'] },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 1 Guts da Recepção?`,
            promptDescription:
              'Pague 1 Guts da Área de Recepção para devolver Yudai Hyakuzawa à mão e dar +2 ATK a Yudai Hyakuzawa neste turno.',
            options: [
              {
                id: 'bounce_hyakuzawa',
                label: 'Pagar 1 Guts (Voltar à mão + +2 ATK Hyakuzawa)',
                requiresGuts: { count: 1, zones: ['receive'] },
                actions: [
                  { type: 'PAY_GUTS', count: 1, zones: ['receive'] },
                  { type: 'BOUNCE_COURT_TO_HAND', zone: 'receive' },
                  {
                    type: 'ADD_NAMED_ATTACK_BUFF',
                    name: 'Yudai Hyakuzawa',
                    amount: 2,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set entra + 1 Guts → Volta à mão + +2 ATK Hyakuzawa',
      };

    case 'HV-P03-020': // Tobio Kageyama (Youth) — Reactive Back Attack(4) + Offense protected
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar [Back Attack (4)]?`,
            promptDescription:
              'Descarte 1 carta Youth da sua Área de Eventos para mover Kageyama ao Ataque com ATK 4 e proteger sua Ofensiva de reduções.',
            options: [
              {
                id: 'kageyama_back_attack',
                label: 'Dropar 1 Youth da Event Area → [Back Attack (4)]',
                requiresOwnEventCards: {
                  count: 1,
                  filter: { school: 'Youth', label: 'Youth' },
                },
                actions: [
                  {
                    type: 'DROP_OWN_EVENT_CARDS',
                    count: 1,
                    filter: { school: 'Youth', label: 'Youth' },
                    onDroppedActions: [
                      { type: 'BACK_ATTACK', fromZone: 'receive', power: 4 },
                      {
                        type: 'SET_TURN_FLAGS',
                        opponentNextOffenseProtected: true,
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
        summary: 'ATK orig. 3 + Drop 1 Youth Event → [Back Attack (4)]',
      };

    case 'HV-P03-021': // Atsumu Miya (Youth) [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts?`,
            promptDescription:
              'Pague 3 Guts para +2 SET, recuperar até 1 Evento Youth do Descarte e descartar 1 da mão.',
            options: [
              {
                id: 'pay_atsumu_youth',
                label: 'Pagar 3 Guts (+2 SET + Evento Youth do Descarte)',
                requiresGuts: { count: 3 },
                actions: [
                  { type: 'PAY_GUTS', count: 3 },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                  {
                    type: 'SELECT_DISTINCT_FROM_DROP',
                    count: 1,
                    destination: 'hand',
                    filter: {
                      school: 'Youth',
                      cardType: 'Event',
                      label: 'Evento Youth',
                    },
                    onSelectedActions: [
                      {
                        type: 'SELECT_FROM_HAND',
                        minPick: 1,
                        maxPick: 1,
                        destination: 'drop',
                        promptTitle: `${card.name} — Descartar 1 carta`,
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
        summary: '3 Guts → +2 SET + Evento Youth Descarte → Mão (descarta 1)',
      };

    case 'HV-P03-023': // Korai Hoshiumi [Enter][Block][Receive][Attack]
      return {
        triggers: ['ON_BLOCK', 'ON_RECEIVE', 'ON_ATTACK'],
        condition: { requireAllCharactersSchool: 'Youth' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Dropar 1 Youth da Área de Eventos?`,
            promptDescription:
              'Envie 1 carta Youth da Área de Eventos ao Descarte para dar +3 a 1 parâmetro deste personagem.',
            options: [
              {
                id: 'drop_youth_hoshiumi',
                label: 'Dropar 1 Youth Event → +3 Parâmetro',
                requiresOwnEventCards: {
                  count: 1,
                  filter: { school: 'Youth', label: 'Youth' },
                },
                actions: [
                  {
                    type: 'DROP_OWN_EVENT_CARDS',
                    count: 1,
                    filter: { school: 'Youth', label: 'Youth' },
                    onDroppedActions: [
                      {
                        type: 'CHOOSE_OPTION',
                        promptTitle: `${card.name} — Escolher Parâmetro (+3)`,
                        promptDescription: 'Escolha qual parâmetro recebe +3:',
                        options: paramOptions(card, 3),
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
        summary: 'All Youth + Drop 1 Youth Event → +3 parâmetro',
      };

    case 'HV-P03-026': // Kiyoomi Sakusa [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Dropar 1 Youth da Área de Eventos?`,
            promptDescription:
              'Envie 1 carta Youth da Área de Eventos ao Descarte para +2 Bloqueio.',
            options: [
              {
                id: 'drop_youth_sakusa',
                label: 'Dropar 1 Youth Event → +2 BLK',
                requiresOwnEventCards: {
                  count: 1,
                  filter: { school: 'Youth', label: 'Youth' },
                },
                actions: [
                  {
                    type: 'DROP_OWN_EVENT_CARDS',
                    count: 1,
                    filter: { school: 'Youth', label: 'Youth' },
                    onDroppedActions: [
                      { type: 'MODIFY_POWER', stat: 'block', amount: 2, note: card.name },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 1 Youth Event → +2 BLK',
      };

    case 'HV-P03-028': // Motoya Komori (Youth) — reactive when Youth Set enters
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'ENTER_GUTS_CHAR_TO_ZONE',
            zone: 'receive',
            name: 'Tobio Kageyama',
          },
          { type: 'SET_TURN_FLAGS', backAttackBonus: 1 },
        ],
        hasUnmappedLogic: false,
        summary: 'Youth Set entra → Kageyama dos Guts sobe + Back Attack +1 ATK',
      };

    case 'HV-P03-030': // Eikichi Chigaya [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: {
          requireAllCharactersSchool: 'Youth',
          minOpponentOffense: 8,
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Encerrar Bloqueio e ir para Recepção?`,
            promptDescription:
              'Ofensiva adversária ≥ 8: encerra o Bloqueio, entra em Draw/Recepção e dá +2 RCV ao Recebedor.',
            options: [
              {
                id: 'chigaya_switch',
                label: 'Encerrar Bloqueio → Draw/Recepção (+2 RCV)',
                actions: [{ type: 'END_BLOCK_TO_RECEIVE', receiveBonus: 2 }],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'All Youth & Ofensiva ≥ 8 → Draw/Recepção (+2 RCV)',
      };

    case 'HV-P03-031': // Kenma Kozume [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts?`,
            promptDescription:
              'Pague 2 Guts. Se todos forem Nekoma (S): +2 SET + buscar Evento Nekoma/Nekoma Jr High no topo 3.',
            options: [
              {
                id: 'pay_kenma_p03',
                label: 'Pagar 2 Guts (Nekoma S → +2 SET + Topo 3 Evento)',
                requiresGuts: { count: 2 },
                actions: [
                  {
                    type: 'PAY_GUTS_CHECK_FILTER',
                    count: 2,
                    filter: {
                      school: 'Nekoma',
                      positions: ['S'],
                      label: 'Nekoma S',
                    },
                    onMatchedActions: [
                      { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                      {
                        type: 'SEARCH_TOP_DECK',
                        lookCount: 3,
                        minPick: 0,
                        maxPick: 1,
                        filter: {
                          anySchools: ['Nekoma', 'Nekoma Junior High'],
                          cardType: 'Event',
                          label: 'Evento Nekoma',
                        },
                        restDestination: 'bottom',
                        promptTitle: `${card.name} — Topo 3 (Evento Nekoma)`,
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
        summary: '2 Guts (Nekoma S) → +2 SET + Topo 3 Evento Nekoma',
      };

    case 'HV-P03-033': // Tetsuro Kuroo — Reactive Back Attack(4) from Serve Area
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ativar [Back Attack (4)]?`,
            promptDescription:
              'Pague 1 Guts da Área de Saque para mover Kuroo ao Ataque com ATK 4.',
            options: [
              {
                id: 'kuroo_back_attack',
                label: 'Pagar 1 Guts do Saque → [Back Attack (4)]',
                requiresGuts: { count: 1, zones: ['serve'] },
                actions: [
                  { type: 'PAY_GUTS', count: 1, zones: ['serve'] },
                  { type: 'BACK_ATTACK', fromZone: 'serve', power: 4 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Nekoma ATK entra + 1 Guts Saque → [Back Attack (4)]',
      };

    case 'HV-P03-035': // Morisuke Yaku [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts?`,
            promptDescription: 'Pague 3 Guts para comprar 1 carta e +2 Recepção.',
            options: [
              {
                id: 'pay_yaku_p03',
                label: 'Pagar 3 Guts (Comprar 1 + +2 RCV)',
                requiresGuts: { count: 3 },
                actions: [
                  { type: 'PAY_GUTS', count: 3 },
                  { type: 'DRAW_CARDS', count: 1 },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → Comprar 1 + +2 RCV',
      };

    case 'HV-P03-038': // So Inuoka [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Nekoma da mão?`,
            promptDescription:
              'Descarte 1 carta Nekoma para +3 BLK (+2 BLK extra se o oponente tiver ≤ 2 cartas na mão).',
            options: [
              {
                id: 'discard_inuoka_p03',
                label: 'Descartar 1 Nekoma (+3 BLK / +5 se mão adv. ≤ 2)',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Nekoma', label: 'Nekoma' },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Nekoma', label: 'Nekoma' },
                    promptTitle: `${card.name} — Descartar 1 Nekoma`,
                  },
                  { type: 'MODIFY_POWER', stat: 'block', amount: 3, note: card.name },
                  {
                    type: 'IF_OPP_HAND_ACTIONS',
                    maxOppHand: 2,
                    actions: [
                      { type: 'MODIFY_POWER', stat: 'block', amount: 2, note: card.name },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Descartar 1 Nekoma → +3 BLK (+2 se mão adv. ≤ 2)',
      };

    case 'HV-P03-039': // Atsumu Miya (Inarizaki) — Reactive on Inarizaki Event in Serve Phase
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Dropar 2 Eventos [Serve] Inarizaki?`,
            promptDescription:
              'Envie 2 cartas Inarizaki com [Serve] da Área de Eventos ao Descarte para +1 SRV.',
            options: [
              {
                id: 'atsumu_drop_ev',
                label: 'Dropar 2 Inarizaki [Serve] → +1 SRV',
                requiresOwnEventCards: {
                  count: 2,
                  filter: {
                    school: 'Inarizaki',
                    eventPhaseTags: ['serve'],
                    label: 'Inarizaki [Serve]',
                  },
                },
                actions: [
                  {
                    type: 'DROP_OWN_EVENT_CARDS',
                    count: 2,
                    filter: {
                      school: 'Inarizaki',
                      eventPhaseTags: ['serve'],
                      label: 'Inarizaki [Serve]',
                    },
                    onDroppedActions: [
                      { type: 'MODIFY_POWER', stat: 'serve', amount: 1, note: card.name },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Evento Inarizaki no Saque + Drop 2 [Serve] → +1 SRV',
      };

    case 'HV-P03-041': // Osamu Miya [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireEnteredBySkill: true, maxSelfHand: 3 },
        actions: [
          { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
          { type: 'SET_TURN_FLAGS', preventParamReduction: true },
        ],
        hasUnmappedLogic: false,
        summary: 'Entrou por skill + mão ≤ 3 → +2 ATK e parâmetros protegidos',
      };

    case 'HV-P03-044': // Rintaro Suna — Reactive when Inarizaki Blocker enters
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Mover para Bloqueador Lateral?`,
            promptDescription:
              'Descarte 1 carta da mão para mover Rintaro Suna do Ataque como Bloqueador Lateral.',
            options: [
              {
                id: 'suna_side_block',
                label: 'Descartar 1 carta → Bloqueador Lateral',
                requiresHandCards: 1,
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    promptTitle: `${card.name} — Descartar 1 carta`,
                  },
                  { type: 'MOVE_ATTACKER_TO_SIDE_BLOCKER', cardName: 'Rintaro Suna' },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Descartar 1 → Move Rintaro Suna para Bloqueador Lateral',
      };

    case 'HV-P03-045': // Aran Ojiro [Enter][Receive][Attack]
      return {
        triggers: ['ON_RECEIVE', 'ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Inarizaki da mão?`,
            promptDescription:
              'Descarte 1 carta Inarizaki da mão para +2 em 1 parâmetro.',
            options: [
              {
                id: 'discard_aran_p03',
                label: 'Descartar 1 Inarizaki → +2 Parâmetro',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Inarizaki', label: 'Inarizaki' },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Inarizaki', label: 'Inarizaki' },
                    promptTitle: `${card.name} — Descartar 1 Inarizaki`,
                  },
                  {
                    type: 'CHOOSE_OPTION',
                    promptTitle: `${card.name} — Escolher Parâmetro (+2)`,
                    promptDescription: 'Escolha qual parâmetro recebe +2:',
                    options: paramOptions(card, 2),
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Descartar 1 Inarizaki → +2 parâmetro',
      };

    case 'HV-P03-046': // Michinari Akagi [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { requireIncomingSource: 'SERVE' },
        actions: [
          {
            type: 'IF_INCOMING_OFFENSE_ACTIONS',
            maxOffense: 2,
            actions: [{ type: 'DRAW_CARDS', count: 1 }],
          },
          {
            type: 'IF_INCOMING_OFFENSE_ACTIONS',
            minOffense: 6,
            actions: [
              { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Saque ≤ 2 → Compra 1 | Saque ≥ 6 → +2 RCV',
      };

    case 'HV-P03-047': // Tobio Kageyama (Karasuno) — reactive in rallyMachine when Event played in Attack
      return {
        triggers: ['ON_TOSS'],
        actions: [{ type: 'SET_TURN_FLAGS' }],
        hasUnmappedLogic: false,
        summary: 'Reativo: Evento na Fase de Ataque → +1 SET (máx. 3)',
      };

    case 'HV-P03-051': // Yu Nishinoya [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts?`,
            promptDescription:
              'Pague 2 Guts. Se ambos Karasuno: +2 RCV e (se ATK original adversário = 0) -3 na Ofensiva do Ataque.',
            options: [
              {
                id: 'pay_noya_p03',
                label: 'Pagar 2 Guts (Karasuno → +2 RCV + [-3 Ofensiva se ATK orig. 0])',
                requiresGuts: { count: 2 },
                actions: [
                  {
                    type: 'PAY_GUTS_CHECK_FILTER',
                    count: 2,
                    filter: { school: 'Karasuno', label: 'Karasuno' },
                    onMatchedActions: [
                      { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                      {
                        type: 'IF_OPP_ORIG_ATK_ACTIONS',
                        maxOrigAtk: 0,
                        actions: [{ type: 'REDUCE_INCOMING_OFFENSE', amount: 3 }],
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
        summary: '2 Guts (Karasuno) → +2 RCV (-3 Ofensiva se ATK orig. 0)',
      };

    case 'HV-P03-052': // Ryunosuke Tanaka [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Devolver 1 carta ao fundo do baralho?`,
            promptDescription:
              'Coloque 1 carta da mão no fundo do baralho para comprar 1 carta e +5 SRV.',
            options: [
              {
                id: 'tanaka_bottom_srv',
                label: '1 da mão → fundo do baralho (Comprar 1 + +5 SRV)',
                requiresHandCards: 1,
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'deck-bottom',
                    promptTitle: `${card.name} — Colocar 1 no fundo do baralho`,
                  },
                  { type: 'DRAW_CARDS', count: 1 },
                  { type: 'MODIFY_POWER', stat: 'serve', amount: 5, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1 da mão → fundo baralho → Comprar 1 + +5 SRV',
      };

    case 'HV-P03-053': // Asahi Azumane [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireTossNames: ['Tobio Kageyama'] },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts?`,
            promptDescription:
              'Com Kageyama no Set: pague 3 Guts para +3 ATK, anular [Stuffed] adversário e -4 BLK no Center Blocker.',
            options: [
              {
                id: 'pay_asahi_p03',
                label: 'Pagar 3 Guts (+3 ATK, anula Stuffed, -4 Center BLK)',
                requiresGuts: { count: 3 },
                actions: [
                  { type: 'PAY_GUTS', count: 3 },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                  {
                    type: 'SET_TURN_FLAGS',
                    opponentNextNullifyStuffed: true,
                    opponentNextCenterBlockerPenalty: 4,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set Kageyama + 3 Guts → +3 ATK, anula Stuffed, -4 Center BLK',
      };

    case 'HV-P03-054': // Makoto Shimada [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          { type: 'SET_TURN_FLAGS', opponentNextSetterTossOverride: 1 },
        ],
        hasUnmappedLogic: false,
        summary: 'Próximo S Set adversário entra com SET = 1',
      };

    case 'HV-P03-056': // Hidemi Tashiro [Attack Phase][Hand]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P03-056',
        actions: [
          {
            type: 'SELECT_FROM_DROP',
            minPick: 0,
            maxPick: 1,
            destination: 'hand',
            filter: {
              school: 'Karasuno',
              years: ['3rd Year'],
              cardType: 'Character',
              label: 'Character Karasuno 3º Ano',
            },
            promptTitle: `${card.name} — Recuperar Karasuno 3º Ano`,
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] 1x/turno: Recuperar Character Karasuno 3º Ano',
      };

    case 'HV-P03-057': // Hiroki Kurokawa [Draw Phase][Hand]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'SET_TURN_FLAGS',
            receiveCharEnterBonus: 2,
            receiveCharEnterFilter: {
              school: 'Karasuno',
              years: ['2nd Year', '3rd Year'],
            },
            preventParamReduction: true,
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Hand] Karasuno 2º/3º Ano recebe +2 RCV e proteção de parâmetros',
      };

    case 'HV-P03-061': // Kotaro Bokuto [Enter][Serve][Attack]
      return {
        triggers: ['ON_SERVE', 'ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 "Kotaro Bokuto"?`,
            promptDescription:
              'Descarte 1 "Kotaro Bokuto" da mão para comprar 1 carta e +3 em 1 parâmetro.',
            options: [
              {
                id: 'discard_bokuto_p03',
                label: 'Descartar 1 "Kotaro Bokuto" (Comprar 1 + +3 parâmetro)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  names: ['Kotaro Bokuto'],
                  label: 'Kotaro Bokuto',
                },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: {
                      names: ['Kotaro Bokuto'],
                      label: 'Kotaro Bokuto',
                    },
                    promptTitle: `${card.name} — Descartar Kotaro Bokuto`,
                  },
                  { type: 'DRAW_CARDS', count: 1 },
                  {
                    type: 'CHOOSE_OPTION',
                    promptTitle: `${card.name} — Escolher Parâmetro (+3)`,
                    promptDescription: 'Escolha qual parâmetro recebe +3:',
                    options: paramOptions(card, 3),
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Descartar Kotaro Bokuto → Comprar 1 + +3 parâmetro',
      };

    case 'HV-P03-063': // Takanobu Aone [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'MILL_TOP_DECK',
            count: 1,
            matchAllFilter: {
              school: 'Date Tech',
              cardType: 'Character',
              label: 'Character Date Tech',
            },
            onAllMatchedActions: [
              { type: 'MODIFY_POWER', stat: 'serve', amount: 3, note: card.name },
              {
                type: 'SET_TURN_FLAGS',
                opponentNextSilenceAttackEvents: true,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Topo 1 → Descarte (Date Tech Char → +3 SRV + anula Eventos [Attack])',
      };

    case 'HV-P03-064': // Kenji Futakuchi [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 2 Date Tech?`,
            promptDescription:
              'Descarte 2 cartas Date Tech da mão para comprar 1 carta, +4 BLK e proteger BLK de reduções.',
            options: [
              {
                id: 'discard_futakuchi_p03',
                label: 'Descartar 2 Date Tech (Comprar 1 + +4 BLK + Protegido)',
                requiresHandCards: 2,
                requiresHandFilter: { school: 'Date Tech', label: 'Date Tech' },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 2,
                    maxPick: 2,
                    destination: 'drop',
                    filter: { school: 'Date Tech', label: 'Date Tech' },
                    promptTitle: `${card.name} — Descartar 2 Date Tech`,
                  },
                  { type: 'DRAW_CARDS', count: 1 },
                  { type: 'MODIFY_POWER', stat: 'block', amount: 4, note: card.name },
                  { type: 'SET_TURN_FLAGS', preventParamReduction: true },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Descartar 2 Date Tech → Comprar 1 + +4 BLK protegido',
      };

    case 'HV-P03-067': // Wakatoshi Ushijima [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts?`,
            promptDescription:
              'Pague 2 Guts para +4 RCV. Se ATK original adversário ≤ 1, também pode dropar 1 Blocker Shiratorizawa para -2 na Ofensiva.',
            options: [
              {
                id: 'pay_ushi_p03',
                label: 'Pagar 2 Guts (+4 RCV)',
                requiresGuts: { count: 2 },
                actions: [
                  { type: 'PAY_GUTS', count: 2 },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 4, note: card.name },
                  {
                    type: 'IF_OPP_ORIG_ATK_ACTIONS',
                    maxOrigAtk: 1,
                    actions: [
                      {
                        type: 'DROP_OWN_COURT_CHAR',
                        zone: 'block0',
                        filter: { school: 'Shiratorizawa', label: 'Shiratorizawa' },
                        onDroppedActions: [
                          { type: 'REDUCE_INCOMING_OFFENSE', amount: 2 },
                        ],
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
        summary: '2 Guts → +4 RCV (ATK orig. ≤ 1 + drop Blocker → -2 Ofensiva)',
      };

    case 'HV-P03-069': // Kenjiro Shirabu [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts?`,
            promptDescription: 'Pague 2 Guts para comprar 1 carta e +1 SET.',
            options: [
              {
                id: 'pay_shirabu_p03',
                label: 'Pagar 2 Guts (Comprar 1 + +1 SET)',
                requiresGuts: { count: 2 },
                actions: [
                  { type: 'PAY_GUTS', count: 2 },
                  { type: 'DRAW_CARDS', count: 1 },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → Comprar 1 + +1 SET',
      };

    case 'HV-P03-071': // Hayato Yamagata [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { maxCombinedScoreCards: 1 },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts?`,
            promptDescription:
              'Total de cartas nos Placares ≤ 1: pague 3 Guts para +2 RCV e recuperar até 1 Shiratorizawa 3º Ano (exceto Yamagata).',
            options: [
              {
                id: 'pay_yamagata_p03',
                label: 'Pagar 3 Guts (+2 RCV + Shiratorizawa 3º Ano do Descarte)',
                requiresGuts: { count: 3 },
                actions: [
                  { type: 'PAY_GUTS', count: 3 },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                  {
                    type: 'SELECT_FROM_DROP',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'hand',
                    filter: {
                      school: 'Shiratorizawa',
                      years: ['3rd Year'],
                      cardType: 'Character',
                      excludeNames: ['Hayato Yamagata'],
                      label: 'Shiratorizawa 3º Ano (exceto Yamagata)',
                    },
                    promptTitle: `${card.name} — Recuperar do Descarte`,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Placar total ≤ 1 + 3 Guts → +2 RCV + Recuperar 3º Ano',
      };

    case 'HV-P03-072': // Eita Semi [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        condition: { requireEnteredOnSchool: 'Shiratorizawa' },
        actions: [
          { type: 'MODIFY_POWER', stat: 'serve', amount: 3, note: card.name },
          { type: 'SET_TURN_FLAGS', opponentNextLiberoReceivePenalty: 1 },
        ],
        hasUnmappedLogic: false,
        summary: 'Sobre Shiratorizawa → +3 SRV e -1 RCV em Libero adversário',
      };

    case 'HV-P03-073': // Daiki Ogano [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts de Recepção, Set e Ataque?`,
            promptDescription:
              'Pague 2 Guts de cada área (6 total) para +5 ATK e anular skills dos Bloqueadores adversários.',
            options: [
              {
                id: 'pay_ogano_p03',
                label: 'Pagar 2 RCV + 2 SET + 2 ATK Guts (+5 ATK + anula Blockers)',
                requiresMultiZoneGuts: [
                  { zone: 'receive', count: 2 },
                  { zone: 'toss', count: 2 },
                  { zone: 'attack', count: 2 },
                ],
                actions: [
                  {
                    type: 'PAY_GUTS_MULTI_ZONE',
                    perZone: [
                      { zone: 'receive', count: 2 },
                      { zone: 'toss', count: 2 },
                      { zone: 'attack', count: 2 },
                    ],
                  },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 5, note: card.name },
                  { type: 'SET_TURN_FLAGS', opponentNextSilenceBlockers: true },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts cada (RCV/SET/ATK) → +5 ATK + silencia Blockers',
      };

    case 'HV-P03-075': // Motoki Teradomari [Enter][Receive][Attack]
      return {
        triggers: ['ON_RECEIVE', 'ON_ATTACK'],
        condition: { requireTossNames: ['Sakae Echigo'] },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts?`,
            promptDescription: 'Com Sakae Echigo no Set: pague 3 Guts para +3 em 1 parâmetro.',
            options: [
              {
                id: 'pay_teradomari_p03',
                label: 'Pagar 3 Guts (+3 Parâmetro)',
                requiresGuts: { count: 3 },
                actions: [
                  { type: 'PAY_GUTS', count: 3 },
                  {
                    type: 'CHOOSE_OPTION',
                    promptTitle: `${card.name} — Escolher Parâmetro (+3)`,
                    promptDescription: 'Escolha qual parâmetro recebe +3:',
                    options: paramOptions(card, 3),
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set Sakae Echigo + 3 Guts → +3 parâmetro',
      };

    // HV-P03-077 is Dual-Name (handled automatically by getDualNameOptions!)

    case 'HV-P03-078': // Event [Draw] Takaaki Anabara
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'SEARCH_TOP_DECK',
            lookCount: 3,
            minPick: 0,
            maxPick: 1,
            filter: {
              anySchools: ['Johzenji', 'Pseudo-Youth'],
              cardType: 'Character',
              label: 'Character Johzenji / Pseudo-Youth',
            },
            restDestination: 'bottom',
            promptTitle: `${card.name} — Topo 3 (Johzenji / Pseudo-Youth)`,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Topo 3 → até 1 Character Johzenji / Pseudo-Youth',
      };

    case 'HV-P03-079': // Event [Draw] Without Kageyama...
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'SEARCH_TOP_TWO_STEP',
            lookCount: 5,
            firstFilter: {
              school: 'Pseudo-Youth',
              cardType: 'Character',
              positions: ['WS', 'MB', 'S', 'Li'],
              label: 'Pseudo-Youth WS/MB/S/Li',
            },
            secondFilter: {
              cardType: 'Character',
              positions: ['Ball Boy'],
              label: 'Ball Boy',
            },
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Topo 5 → 1 Pseudo-Youth (WS/MB/S/Li) + 1 Ball Boy',
      };

    case 'HV-P03-080': // Event [Draw] Search.
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts de Recepção, Set e Ataque?`,
            promptDescription:
              'Pague 2 Guts de cada área (6 total) para recuperar até 2 cartas da Área de Eventos.',
            options: [
              {
                id: 'pay_search_p03',
                label: 'Pagar 2 RCV + 2 SET + 2 ATK Guts → 2 cartas da Event Area',
                requiresMultiZoneGuts: [
                  { zone: 'receive', count: 2 },
                  { zone: 'toss', count: 2 },
                  { zone: 'attack', count: 2 },
                ],
                actions: [
                  {
                    type: 'PAY_GUTS_MULTI_ZONE',
                    perZone: [
                      { zone: 'receive', count: 2 },
                      { zone: 'toss', count: 2 },
                      { zone: 'attack', count: 2 },
                    ],
                  },
                  {
                    type: 'SELECT_FROM_EVENT_AREA',
                    minPick: 0,
                    maxPick: 2,
                    destination: 'hand',
                    filter: { excludeNames: ['Search.'], label: 'Exceto Search.' },
                    promptTitle: `${card.name} — Recuperar da Event Area`,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts cada (RCV/SET/ATK) → até 2 da Event Area à mão',
      };

    case 'HV-P03-081': // Event [Block][Receive][Attack] The Court Is Full of Information.
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK', 'ON_RECEIVE', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P03-081',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ALL_CHARS_SCHOOL',
            school: 'Pseudo-Youth',
            actions: [
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — +1 Parâmetro (Pseudo-Youth)`,
                promptDescription:
                  'Todos os seus personagens são Pseudo-Youth: +1 em 1 parâmetro (e +1 compra se 8+ Eventos).',
                options: paramOptions(card, 1),
              },
              {
                type: 'IF_EVENT_COUNT_ACTIONS',
                minCount: 8,
                actions: [{ type: 'DRAW_CARDS', count: 1 }],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Compra 1 + (All Pseudo-Youth: +1 param + se 8+ Ev, Compra 1)',
      };

    case 'HV-P03-082': // Event [Receive] Let's Take It Easy, Hyakuzawa!!
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        condition: { requireAllCharactersSchool: 'Pseudo-Youth' },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
          {
            type: 'IF_EVENT_COUNT_ACTIONS',
            minCount: 4,
            actions: [
              {
                type: 'ADD_NAMED_ATTACK_BUFF',
                name: 'Yudai Hyakuzawa',
                amount: 1,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'All Pseudo-Youth: Compra 1 + +1 RCV + (4+ Ev: +1 ATK Hyakuzawa)',
      };

    case 'HV-P03-083': // Event [Receive] Kotaro Hibarida
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        condition: { requireAllCharactersSchool: 'Youth' },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
          {
            type: 'SWAP_GUTS_BETWEEN_ZONES',
            zoneA: 'receive',
            zoneB: 'attack',
            filter: { school: 'Youth', label: 'Youth' },
          },
        ],
        hasUnmappedLogic: false,
        summary: 'All Youth: Compra 1 + +1 RCV + troca Guts RCV↔ATK',
      };

    case 'HV-P03-084': // Event [Receive] Fuki Hibarida
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-P03-084',
        condition: { requireAllCharactersSchool: 'Youth' },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
          {
            type: 'IF_EVENT_COUNT_ACTIONS',
            maxCount: 2,
            actions: [
              { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno All Youth: Compra 1 + +1 RCV (+1 extra se ≤ 2 Ev)',
      };

    case 'HV-P03-085': // Event [Attack] BAM!!
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P03-085',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'attack',
            amount: 1,
            requireActiveSchool: 'Youth',
            note: card.name,
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack'],
            names: ['Korai Hoshiumi'],
            actions: [
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — Pagar 3 Guts do Ataque (Hoshiumi)?`,
                promptDescription:
                  'Atacante "Korai Hoshiumi": pague 3 Guts do Ataque para +2 ATK extra.',
                options: [
                  {
                    id: 'bam_hoshiumi',
                    label: 'Pagar 3 Guts do Ataque (+2 ATK extra)',
                    requiresGuts: { count: 3, zones: ['attack'] },
                    actions: [
                      { type: 'PAY_GUTS', count: 3, zones: ['attack'] },
                      { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                    ],
                  },
                  { id: 'skip', label: 'Não ativar', actions: [] },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Compra 1 + +1 ATK Youth (+2 se Hoshiumi + 3 Guts)',
      };

    case 'HV-P03-086': // Event [Set] Your Plays Are Pretty Well-Behaved, Huh.
      return {
        triggers: ['ON_PLAY', 'ON_TOSS'],
        actions: [
          { type: 'SET_STAT_VALUE', stat: 'toss', value: 2, note: card.name },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Devolver ao fundo do baralho?`,
            promptDescription:
              'Coloque esta carta no fundo do baralho para recuperar até 1 Evento exclusivo de [Attack] da Event Area.',
            options: [
              {
                id: 'bottom_for_atk_ev',
                label: 'Colocar no fundo do baralho → Recuperar Evento [Attack]',
                actions: [
                  { type: 'MOVE_SELF_EVENT', destination: 'deck-bottom' },
                  {
                    type: 'SELECT_FROM_EVENT_AREA',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'hand',
                    filter: {
                      cardType: 'Event',
                      eventOnlyPhaseTag: 'attack',
                      label: 'Evento apenas [Attack]',
                    },
                    promptTitle: `${card.name} — Recuperar Evento [Attack]`,
                  },
                ],
              },
              { id: 'skip', label: 'Manter na Event Area', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'SET = 2 + (Opcional: fundo baralho → Evento [Attack] à mão)',
      };

    case 'HV-P03-087': // Event [Receive][Attack] Pulled Up by the Skill Around You
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P03-087',
        condition: { requireAllCharactersAnySchool: ['Karasuno', 'Youth'] },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack', 'receive', 'toss', 'serve', 'block0', 'block1', 'block2'],
            names: ['Tobio Kageyama'],
            actions: [
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — Pagar 6 Guts da quadra (Kageyama)?`,
                promptDescription:
                  'Personagem "Tobio Kageyama" em quadra: pague 6 Guts totais da quadra para +2 em 1 parâmetro.',
                options: [
                  {
                    id: 'kageyama_6_guts',
                    label: 'Pagar 6 Guts totais (+2 Parâmetro)',
                    requiresTotalCourtGuts: 6,
                    actions: [
                      { type: 'PAY_GUTS_TOTAL_COURT', totalCount: 6 },
                      {
                        type: 'CHOOSE_OPTION',
                        promptTitle: `${card.name} — Escolher Parâmetro (+2)`,
                        promptDescription: 'Escolha qual parâmetro recebe +2:',
                        options: paramOptions(card, 2),
                      },
                    ],
                  },
                  { id: 'skip', label: 'Não ativar', actions: [] },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno Karasuno/Youth: Compra 1 + +1 ATK (+2 se Kageyama + 6 Guts)',
      };

    case 'HV-P03-088': // Event [Draw] Akane Yamamoto・Alisa Haiba
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        condition: { maxSelfHand: 4 },
        actions: [
          {
            type: 'SELECT_DISTINCT_GUTS_TO_HAND',
            count: 2,
            filter: { school: 'Nekoma', label: 'Nekoma' },
            onAddedActions: [
              {
                type: 'SELECT_DISTINCT_FROM_DROP',
                count: 1,
                destination: 'deck-bottom',
                filter: {
                  school: 'Nekoma',
                  cardType: 'Character',
                  label: 'Character Nekoma',
                },
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Mão ≤ 4: 2 Guts Nekoma distintos à mão + 1 Descarte ao fundo',
      };

    case 'HV-P03-089': // Event [Draw][Receive] — We Are Blood.
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'SELECT_FROM_DROP',
            minPick: 0,
            maxPick: 1,
            destination: 'hand',
            filter: {
              school: 'Nekoma',
              cardType: 'Character',
              label: 'Character Nekoma',
            },
            promptTitle: `${card.name} — Recuperar Character Nekoma`,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Recuperar 1 Character Nekoma do Descarte',
      };

    case 'HV-P03-090': // Event [Draw] Thank You for Teaching Me Volleyball.
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-P03-090',
        actions: [
          {
            type: 'SELECT_FROM_EVENT_AREA',
            minPick: 0,
            maxPick: 1,
            destination: 'hand',
            filter: {
              cardType: 'Event',
              excludeNames: ['Thank You for Teaching Me Volleyball.'],
              label: 'Outro Evento',
            },
            promptTitle: `${card.name} — Recuperar Evento`,
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Recuperar 1 outro Evento da Event Area',
      };

    case 'HV-P03-091': // Event [Serve][Draw] Don't Mess Up My Serve, You Noisy Pigs.
      return {
        triggers: ['ON_PLAY', 'ON_SERVE', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_PHASE_ACTIONS',
            phases: ['SERVE'],
            actions: [
              {
                type: 'IF_ZONE_CHAR_NAME',
                zones: ['serve'],
                names: ['Atsumu Miya'],
                actions: [
                  { type: 'SET_STAT_VALUE', stat: 'serve', value: 6, note: card.name },
                  { type: 'SET_TURN_FLAGS', drawOnOwnEventDropCardNo: 'HV-P03-091' },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + (Saque Atsumu: SRV=6 + compra 1 se dropada)',
      };

    case 'HV-P03-092': // Event [Attack] You're Good at Blocking.
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'SET_TURN_FLAGS',
            opponentNextNullifyStuffed: true,
            opponentNextNullifyDeflection: true,
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack'],
            names: ['Rintaro Suna'],
            actions: [
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — Pagar 2 Guts do Ataque (Suna)?`,
                promptDescription:
                  'Atacante "Rintaro Suna": pague 2 Guts do Ataque para +2 ATK.',
                options: [
                  {
                    id: 'suna_ev_2guts',
                    label: 'Pagar 2 Guts do Ataque (+2 ATK)',
                    requiresGuts: { count: 2, zones: ['attack'] },
                    actions: [
                      { type: 'PAY_GUTS', count: 2, zones: ['attack'] },
                      { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                    ],
                  },
                  { id: 'skip', label: 'Não ativar', actions: [] },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + anula Stuffed/Deflection + (Suna 2 Guts → +2 ATK)',
      };

    case 'HV-P03-093': // Event [Receive] The Continuation of Despair.
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Escolha um Efeito`,
            promptDescription: 'Escolha +1 RCV Inarizaki ou subir Shinsuke Kita dos Guts.',
            options: [
              {
                id: 'inarizaki_rcv_1',
                label: 'Inarizaki +1 RCV',
                actions: [
                  {
                    type: 'MODIFY_POWER',
                    stat: 'receive',
                    amount: 1,
                    requireActiveSchool: 'Inarizaki',
                    note: card.name,
                  },
                ],
              },
              {
                id: 'kita_from_guts',
                label: 'Subir "Shinsuke Kita" dos Guts da Recepção',
                actions: [
                  {
                    type: 'ENTER_GUTS_CHAR_TO_ZONE',
                    zone: 'receive',
                    name: 'Shinsuke Kita',
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + (+1 RCV Inarizaki OU Kita dos Guts)',
      };

    case 'HV-P03-094': // Event [Draw] Kiyoko Shimizu
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-P03-094',
        actions: [
          {
            type: 'REVEAL_TOP_AND_ADD',
            count: 3,
            addFilter: {
              school: 'Karasuno',
              cardType: 'Event',
              label: 'Evento Karasuno',
            },
            restDestination: 'bottom',
            onAddedActions: [{ type: 'MOVE_SELF_EVENT', destination: 'hand' }],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Topo 3 Evento Karasuno → mão (+ retorna Kiyoko à mão)',
      };

    case 'HV-P03-095': // Event [Attack] Keishin Ukai
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          {
            type: 'MODIFY_POWER',
            stat: 'attack',
            amount: 1,
            requireActiveSchool: 'Karasuno',
            note: card.name,
          },
          {
            type: 'IF_ALL_CHARS_SCHOOL',
            school: 'Karasuno',
            actions: [
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — Pagar 6 Guts totais da quadra?`,
                promptDescription:
                  'Todos os seus personagens são Karasuno: pague 6 Guts da quadra para comprar 2 cartas.',
                options: [
                  {
                    id: 'ukai_6_guts',
                    label: 'Pagar 6 Guts totais → Comprar 2 cartas',
                    requiresTotalCourtGuts: 6,
                    actions: [
                      { type: 'PAY_GUTS_TOTAL_COURT', totalCount: 6 },
                      { type: 'DRAW_CARDS', count: 2 },
                    ],
                  },
                  { id: 'skip', label: 'Não ativar', actions: [] },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Karasuno +1 ATK + (All Karasuno: 6 Guts totais → Comprar 2)',
      };

    case 'HV-P03-096': // Event [Block][Receive][Attack] Natsu Hinata
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK', 'ON_RECEIVE', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P03-096',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['serve', 'receive', 'toss', 'attack', 'block0', 'block1', 'block2'],
            names: ['Shoyo Hinata'],
            actions: [
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — +1 Parâmetro (Shoyo Hinata)`,
                promptDescription: 'Escolha 1 parâmetro para +1 em Shoyo Hinata:',
                options: paramOptions(card, 1),
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Compra 1 + (+1 parâmetro se Shoyo Hinata em quadra)',
      };

    case 'HV-P03-097': // Event [Block] Mai Nametsu
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK'],
        actions: [
          {
            type: 'SELECT_DISTINCT_FROM_DROP',
            count: 2,
            destination: 'hand',
            filter: {
              school: 'Date Tech',
              cardType: 'Character',
              label: 'Character Date Tech',
            },
          },
          {
            type: 'SELECT_FROM_HAND',
            minPick: 1,
            maxPick: 1,
            destination: 'drop',
            promptTitle: `${card.name} — Descartar 1 carta da mão`,
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Date Tech distintos do Descarte → Mão + descarta 1',
      };

    case 'HV-P03-098': // Event [Serve][Block] CRUSH THEM!!!
      return {
        triggers: ['ON_PLAY', 'ON_SERVE', 'ON_BLOCK'],
        condition: { requireAllCharactersSchool: 'Date Tech' },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Escolha um Efeito`,
            promptDescription:
              'Escolha +1 BLK ou (na Fase de Saque) -1 SET nos Levantadores (S) adversários.',
            options: [
              {
                id: 'crush_blk_1',
                label: '+1 Bloqueio',
                actions: [
                  { type: 'MODIFY_POWER', stat: 'block', amount: 1, note: card.name },
                ],
              },
              {
                id: 'crush_setter_debuff',
                label: 'Fase de Saque: -1 SET nos S adversários',
                actions: [
                  {
                    type: 'IF_PHASE_ACTIONS',
                    phases: ['SERVE'],
                    actions: [
                      { type: 'SET_TURN_FLAGS', opponentNextSetterTossPenalty: 1 },
                    ],
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'All Date Tech: Compra 1 + (+1 BLK ou -1 S Set adversário)',
      };

    case 'HV-P03-099': // Event [Attack] ...So, What Are You Doing?
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'attack',
            amount: 1,
            requireActiveSchool: 'Shiratorizawa',
            note: card.name,
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack'],
            names: ['Wakatoshi Ushijima'],
            actions: [
              {
                type: 'DROP_ALL_OPP_EVENT_CARDS',
                filter: { cardType: 'Character', label: 'Character' },
                minDroppedForBonus: 2,
                bonusActions: [
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + +1 ATK Shiratorizawa + (Ushijima: drop Characters Event Area adv.)',
      };

    default:
      return lookupJpP04CardSkill(lookupKey, card);
  }
}
