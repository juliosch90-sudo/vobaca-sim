import type { Card } from '../types/card.js';
import type {
  CardFilterSpec,
  ChoiceOptionDef,
  EffectAction,
  ParsedSkillResult,
  PowerStatKey,
} from '../types/effects.js';

function enParamOpts(card: Card, amount: number): ChoiceOptionDef[] {
  const stats: [PowerStatKey, string][] = [
    ['serve', `Saque (+${amount} SRV)`],
    ['receive', `Recepção (+${amount} RCV)`],
    ['toss', `Levantamento (+${amount} SET)`],
    ['attack', `Ataque (+${amount} ATK)`],
    ['block', `Bloqueio (+${amount} BLK)`],
  ];
  return stats.map(([k, lbl]) => ({
    id: `param_${k}`,
    label: lbl,
    actions: [{ type: 'MODIFY_POWER', stat: k, amount, note: card.name }],
  }));
}

function optChoice(
  card: Card,
  title: string,
  desc: string,
  opt: ChoiceOptionDef
): EffectAction {
  return {
    type: 'CHOOSE_OPTION',
    promptTitle: `${card.name} — ${title}`,
    promptDescription: desc,
    options: [opt, { id: 'skip', label: 'Não ativar', actions: [] }],
  };
}

const fSchool = (school: string): CardFilterSpec => ({
  school,
  label: `Escola: ${school}`,
});
const fSchoolChar = (school: string): CardFilterSpec => ({
  school,
  cardType: 'Character',
  label: `Personagem ${school}`,
});
const fName = (name: string): CardFilterSpec => ({
  names: [name],
  label: `Nome: ${name}`,
});

/**
 * Exact automated skill handlers for EN Booster & Promo cards (HV-P01-EN, HV-P02-EN, HV-PR-EN)
 * that have costs, conditions, reactive triggers, next-turn locks, [Turn 1] limits or multi-step effects.
 */
export function parseEnRegisteredCardSkill(
  card: Card,
  lookupKey: string
): ParsedSkillResult | null {
  switch (lookupKey) {
    // =========================================================================
    // HV-P01-EN
    // =========================================================================
    case 'HV-P01-002-EN': // Shoyo Hinata [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            '+4 ATK e no próximo turno oponente não pode jogar Recepção original ≥ 6.',
            {
              id: 'pay_p01_002',
              label: 'Pagar 3 Guts (+4 ATK + bloqueia RCV orig. ≥ 6)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 4, note: card.name },
                { type: 'SET_TURN_FLAGS', opponentNextMaxOrigReceiveAllowed: 5 },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → +4 ATK e trava RCV orig. ≥ 6',
      };

    case 'HV-P01-003-EN': // Shoyo Hinata [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: {
          requireEnteredFromHand: true,
          maxSelfHand: 3,
          requireTossNames: ['Tobio Kageyama'],
        },
        actions: [
          { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
          { type: 'SET_OPPONENT_MAX_BLOCKERS', maxBlockers: 2 },
        ],
        hasUnmappedLogic: false,
        summary: 'Da mão + ≤3 mão + Set Kageyama → +2 ATK e oponente máx 2 Blockers',
      };

    case 'HV-P01-006-EN': // Tobio Kageyama [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          optChoice(
            card,
            'Pagar 2 Guts?',
            'Revela o topo: pega Shoyo Hinata ou FOUR SET (resto ao fundo) + Shoyo Hinata ganha +2 ATK neste turno.',
            {
              id: 'pay_p01_006',
              label: 'Pagar 2 Guts (Revelar topo + Hinata +2 ATK)',
              requiresGuts: { count: 2 },
              actions: [
                { type: 'PAY_GUTS', count: 2 },
                {
                  type: 'REVEAL_TOP_AND_ADD',
                  count: 1,
                  addFilter: {
                    names: ['Shoyo Hinata', 'FOUR SET'],
                    label: 'Shoyo Hinata / FOUR SET',
                  },
                  restDestination: 'bottom',
                },
                { type: 'ADD_NAMED_ATTACK_BUFF', name: 'Shoyo Hinata', amount: 2 },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → Revela topo (Hinata/FOUR SET) + Hinata +2 ATK',
      };

    case 'HV-P01-008-EN': // Kei Tsukishima [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          optChoice(
            card,
            'Pagar 2 Guts?',
            'Se Tadashi Yamaguchi em quadra: +2 BLK. Bloqueio bem-sucedido: [Stuffed (6)].',
            {
              id: 'pay_p01_008',
              label: 'Pagar 2 Guts (Yamaguchi → +2 BLK + Stuffed 6)',
              requiresGuts: { count: 2 },
              actions: [
                { type: 'PAY_GUTS', count: 2 },
                {
                  type: 'IF_COURT_HAS_NAME',
                  name: 'Tadashi Yamaguchi',
                  actions: [{ type: 'MODIFY_POWER', stat: 'block', amount: 2, note: card.name }],
                },
                { type: 'SET_STUFFED', power: 6 },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → (Yamaguchi → +2 BLK) + Stuffed(6)',
      };

    case 'HV-P01-010-EN': // Tadashi Yamaguchi [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'REVEAL_TOP_AND_ADD',
            count: 1,
            addFilter: { names: ['__NONE__'], label: 'Revelação' },
            restDestination: 'bottom',
            onRevealedMatchActions: {
              filter: fSchool('Karasuno'),
              actions: [{ type: 'SET_OPPONENT_TOSS_DEBUFF', penalty: 2 }],
            },
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Revela topo: se Karasuno → -2 Set oponente (carta ao fundo)',
      };

    case 'HV-P01-016-EN': // Asahi Azumane [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireTossSchoolPos: { school: 'Karasuno', position: 'S' } },
        actions: [
          optChoice(card, 'Pagar 4 Guts?', 'Com S de Karasuno no Set: pague 4 Guts para +2 ATK.', {
            id: 'pay_p01_016',
            label: 'Pagar 4 Guts (+2 ATK)',
            requiresGuts: { count: 4 },
            actions: [
              { type: 'PAY_GUTS', count: 4 },
              { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
            ],
          }),
        ],
        hasUnmappedLogic: false,
        summary: 'Set Karasuno S + 4 Guts → +2 ATK',
      };

    case 'HV-P01-018-EN': // Kenma Kozume [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            '+1 SET; se todos os personagens forem Nekoma, recupera até 1 carta da Área de Eventos.',
            {
              id: 'pay_p01_018',
              label: 'Pagar 3 Guts (+1 SET + Evento se tudo Nekoma)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
                {
                  type: 'IF_ALL_CHARS_SCHOOL',
                  school: 'Nekoma',
                  actions: [
                    {
                      type: 'SELECT_FROM_EVENT_AREA',
                      minPick: 0,
                      maxPick: 1,
                      destination: 'hand',
                      promptTitle: `${card.name} — Recuperar da Área de Eventos`,
                    },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → +1 SET (+ Evento→Mão se tudo Nekoma)',
      };

    case 'HV-P01-019-EN': // Kenma Kozume (REACTIVE on Attack enter with orig ATK 3 while in Set Area)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Reação no Ataque (Pagar 2 Guts)?',
            'Pague 2 Guts do Set: jogue 1 Nekoma dos Guts do Ataque na Área de Ataque com +2 ATK.',
            {
              id: 'react_p01_019',
              label: 'Pagar 2 Guts (Set) → Jogar Nekoma dos Guts do Ataque (+2 ATK)',
              requiresGuts: { count: 2, zones: ['toss'] },
              actions: [
                { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                {
                  type: 'ENTER_GUTS_BY_FILTER_TO_ZONE',
                  zone: 'attack',
                  filter: fSchoolChar('Nekoma'),
                  statBuff: { stat: 'attack', amount: 2 },
                  skillSourceName: 'Kenma Kozume',
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '[Reativo] ATK orig 3 entra → 2 Guts: joga Nekoma dos Guts (+2 ATK)',
      };

    case 'HV-P01-021-EN': // Tetsuro Kuroo [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            '+3 ATK e adiciona 2 cartas Nekoma com nomes diferentes dos Guts de uma área para a mão.',
            {
              id: 'pay_p01_021',
              label: 'Pagar 3 Guts (+3 ATK + 2 Nekoma diferentes dos Guts → Mão)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                {
                  type: 'SELECT_GUTS_FROM_ANY_AREA_TO_HAND',
                  filter: fSchool('Nekoma'),
                  count: 2,
                  distinctNames: true,
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → +3 ATK + 2 Nekoma diferentes dos Guts → Mão',
      };

    case 'HV-P01-023-EN': // Morisuke Yaku (REACTIVE when Nekoma != Yaku enters on top in Receive)
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          optChoice(
            card,
            'Reação na Recepção?',
            'Envie este Morisuke Yaku (Guts de Recepção) ao Descarte para dar +2 RCV ao personagem que entrou.',
            {
              id: 'react_p01_023',
              label: 'Enviar Morisuke Yaku ao Descarte (+2 RCV)',
              actions: [
                { type: 'DROP_GUTS_CARD_BY_CARDNO', zone: 'receive', cardNo: 'HV-P01-023-EN' },
                { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '[Reativo] Nekoma entra sobre Yaku → envia ao Descarte (+2 RCV)',
      };

    case 'HV-P01-025-EN': // Lev Haiba [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Pagar 2 Guts?',
            'Se entrou por skill de Kenma Kozume: +2 ATK. Próximo turno: Center Blocker adversário recebe -3 BLK.',
            {
              id: 'pay_p01_025',
              label: 'Pagar 2 Guts (+2 ATK se Kenma + -3 BLK Center Blocker)',
              requiresGuts: { count: 2 },
              actions: [
                { type: 'PAY_GUTS', count: 2 },
                {
                  type: 'IF_ENTERED_BY_SKILL_NAME',
                  skillName: 'Kenma Kozume',
                  actions: [{ type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name }],
                },
                { type: 'SET_TURN_FLAGS', opponentNextCenterBlockerPenalty: 3 },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → (Kenma → +2 ATK) + Center Blocker -3 BLK',
      };

    case 'HV-P01-028-EN': // Taketora Yamamoto (REACTIVE when Lev Haiba enters on top in Attack)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Reação — Lev Haiba entrou?',
            'Descarte 1 carta Nekoma da mão para dar +1 ATK a Lev Haiba.',
            {
              id: 'react_p01_028',
              label: 'Descartar 1 Nekoma (+1 ATK)',
              requiresHandCards: 1,
              requiresHandFilter: fSchool('Nekoma'),
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  filter: fSchool('Nekoma'),
                  promptTitle: `${card.name} — Descartar 1 Nekoma`,
                },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '[Reativo] Lev Haiba entra sobre Yamamoto → descarta 1 Nekoma (+1 ATK)',
      };

    case 'HV-P01-035-EN': // Hajime Iwaizumi [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Descartar 1 Aoba Johsai?',
            '+2 ATK; se o oponente tiver ≤ 4 cartas na mão, ele não pode adicionar cartas à mão por habilidade no próximo turno.',
            {
              id: 'pay_p01_035',
              label: 'Descartar 1 Aoba Johsai (+2 ATK + trava busca se mão ≤ 4)',
              requiresHandCards: 1,
              requiresHandFilter: fSchool('Aoba Johsai'),
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  filter: fSchool('Aoba Johsai'),
                  promptTitle: `${card.name} — Descartar 1 Aoba Johsai`,
                },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                {
                  type: 'IF_OPP_HAND_ACTIONS',
                  maxOppHand: 4,
                  actions: [{ type: 'SET_TURN_FLAGS', opponentNextBanNonDrawHandAdd: true }],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Descarta 1 Aoba Johsai → +2 ATK (+ trava busca se mão opp ≤ 4)',
      };

    case 'HV-P01-037-EN': // Issei Matsukawa [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: { minOpponentOffense: 8 },
        actions: [
          optChoice(
            card,
            'Pagar 1 Guts?',
            'Ofensiva ≥ 8: encerra Bloqueio e vai para Draw/Recepção com +3 RCV para Aoba Johsai.',
            {
              id: 'pay_p01_037',
              label: 'Pagar 1 Guts (Encerrar Bloqueio → Recepção +3 RCV Aoba Johsai)',
              requiresGuts: { count: 1 },
              actions: [
                { type: 'PAY_GUTS', count: 1 },
                {
                  type: 'SET_TURN_FLAGS',
                  receiveCharEnterBonus: 3,
                  receiveCharEnterFilter: { school: 'Aoba Johsai' },
                },
                { type: 'END_BLOCK_TO_RECEIVE' },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Ofensiva ≥ 8 + 1 Guts → pula Bloqueio para Recepção (+3 RCV Aoba)',
      };

    case 'HV-P01-039-EN': // Shinji Watari [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { minOpponentOffense: 6 },
        actions: [
          optChoice(
            card,
            'Descartar 1 Aoba Johsai?',
            'Ofensiva ≥ 6: descarte 1 Aoba Johsai para +1 RCV (+ compra 1 se todos forem Aoba Johsai).',
            {
              id: 'pay_p01_039',
              label: 'Descartar 1 Aoba Johsai (+1 RCV + comprar 1 se tudo Aoba)',
              requiresHandCards: 1,
              requiresHandFilter: fSchool('Aoba Johsai'),
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  filter: fSchool('Aoba Johsai'),
                  promptTitle: `${card.name} — Descartar 1 Aoba Johsai`,
                },
                { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
                {
                  type: 'IF_ALL_CHARS_SCHOOL',
                  school: 'Aoba Johsai',
                  actions: [{ type: 'DRAW_CARDS', count: 1 }],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Ofensiva ≥ 6 + descarta 1 Aoba → +1 RCV (+1 carta se tudo Aoba)',
      };

    case 'HV-P01-045-EN': // Keiji Akaashi [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          optChoice(
            card,
            'Pagar 4 Guts (Set + Ataque)?',
            'Pague um total de 4 Guts entre Set e Ataque: +2 SET e recupere até 1 Kotaro Bokuto do Descarte.',
            {
              id: 'pay_p01_045',
              label: 'Pagar 4 Guts (Set/Ataque) → +2 SET + Kotaro Bokuto do Descarte',
              requiresGuts: { count: 4, zones: ['toss', 'attack'] },
              actions: [
                { type: 'PAY_GUTS', count: 4, zones: ['toss', 'attack'] },
                { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                {
                  type: 'SELECT_FROM_DROP',
                  minPick: 0,
                  maxPick: 1,
                  destination: 'hand',
                  filter: fName('Kotaro Bokuto'),
                  promptTitle: `${card.name} — Recuperar Kotaro Bokuto`,
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '4 Guts (Set+Atk) → +2 SET + Kotaro Bokuto do Descarte',
      };

    case 'HV-P01-047-EN': // Akinori Konoha (REACTIVE when Fukurodani enters on top in Attack)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Reação — Fukurodani entrou?',
            'Descarte 1 carta da mão para dar +1 ATK ao personagem Fukurodani que entrou.',
            {
              id: 'react_p01_047',
              label: 'Descartar 1 carta (+1 ATK)',
              requiresHandCards: 1,
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  promptTitle: `${card.name} — Descartar 1 Carta`,
                },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '[Reativo] Fukurodani entra sobre Konoha → descarta 1 (+1 ATK)',
      };

    case 'HV-P01-056-EN': // Wakatoshi Ushijima [Enter][Serve Area][Attack Area]
      return {
        triggers: ['ON_SERVE', 'ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Enviar 1 Evento da mão?',
            'Envie 1 Evento da mão para a Área de Eventos: compre 1 carta e escolha +2 em 1 parâmetro.',
            {
              id: 'pay_p01_056',
              label: 'Enviar 1 Evento → Mão→Evento + Comprar 1 + +2 parâmetro',
              requiresHandCards: 1,
              requiresHandFilter: { cardType: 'Event', label: 'Evento' },
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'event-area',
                  filter: { cardType: 'Event', label: 'Evento' },
                  promptTitle: `${card.name} — Enviar 1 Evento à Área de Eventos`,
                },
                { type: 'DRAW_CARDS', count: 1 },
                {
                  type: 'CHOOSE_OPTION',
                  promptTitle: `${card.name} — Escolher Parâmetro (+2)`,
                  promptDescription: 'Escolha qual parâmetro recebe +2:',
                  options: enParamOpts(card, 2),
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Envia 1 Evento → Comprar 1 + +2 parâmetro escolhido',
      };

    case 'HV-P01-057-EN': // Satori Tendo [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [{ type: 'SET_TURN_FLAGS', opponentNextOppDrawOnNonDrawAdd: true }],
        hasUnmappedLogic: false,
        summary: 'Próximo turno: sempre que oponente adicionar carta sem comprar, você compra 1',
      };

    case 'HV-P01-066-EN': // Korai Hoshiumi [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: {
          requireAllCharactersSchool: 'Kamomedai',
          orMinDistinctAffiliations: 4,
        },
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            '+3 ATK e envia até 2 Eventos do oponente ao Descarte (se restarem ≤ 2, +1 ATK extra).',
            {
              id: 'pay_p01_066',
              label: 'Pagar 3 Guts (+3 ATK + remove até 2 Eventos opp)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                {
                  type: 'SELECT_FROM_OPPONENT_EVENT_AREA',
                  minPick: 0,
                  maxPick: 2,
                  destination: 'drop',
                  promptTitle: `${card.name} — Remover até 2 Eventos do Oponente`,
                },
                {
                  type: 'IF_OPP_EVENT_COUNT_MAX',
                  maxCount: 2,
                  actions: [{ type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name }],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Kamomedai ou 4+ escolas + 3 Guts → +3 ATK + drop 2 Eventos opp (+1 se ≤2)',
      };

    case 'HV-P01-068-EN': // Kiyoomi Sakusa [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { maxSelfHand: 3, minDistinctAffiliations: 4 },
        actions: [
          { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
          { type: 'SET_TURN_FLAGS', opponentNextBlockOutMaxOrigBlock: 2 },
        ],
        hasUnmappedLogic: false,
        summary: '≤3 mão + 4+ escolas → +2 ATK e [Block Out (2)]',
      };

    case 'HV-P01-075-EN': // Kiyoko Shimizu [Receive][Attack]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE', 'ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Escolher Parâmetro (+1)`,
            promptDescription: 'Escolha +1 em 1 parâmetro de personagem Karasuno:',
            options: enParamOpts(card, 1),
          },
          {
            type: 'IF_PHASE_ACTIONS',
            phases: ['RECEIVE'],
            actions: [{ type: 'DRAW_CARDS', count: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Escolhe +1 parâmetro Karasuno (+ compra 1 se Receive)',
      };

    case 'HV-P01-077-EN': // WE FIGHT TO THE LAST, RIGHT? [Receive][Turn 1]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-P01-077-EN',
        actions: [
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 2,
            requireActiveSchool: 'Karasuno',
            note: card.name,
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['receive'],
            names: ['Yu Nishinoya'],
            actions: [{ type: 'DRAW_CARDS', count: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Turn 1] Karasuno RCV +2 (+1 carta se Yu Nishinoya)',
      };

    case 'HV-P01-078-EN': // FOUR SET [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 2 },
          {
            type: 'SELECT_FROM_HAND',
            minPick: 1,
            maxPick: 1,
            destination: 'drop',
            promptTitle: `${card.name} — Descartar 1 Carta`,
          },
          {
            type: 'IF_EVENT_NAME_COUNT',
            cardName: 'FOUR SET',
            minCount: 0,
            maxCount: 2,
            actions: [
              {
                type: 'PLAY_CHAR_FROM_DROP_TO_ZONE',
                zone: 'attack',
                filter: fName('Shoyo Hinata'),
                statBuff: { stat: 'attack', amount: 1 },
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 2, descarta 1; joga Shoyo Hinata do Descarte (+1 ATK)',
      };

    case 'HV-P01-079-EN': // I AM UNDER NO ILLUSIONS... [Block]
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'block',
            amount: 1,
            requireActiveSchool: 'Karasuno',
            note: card.name,
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['block0', 'block1', 'block2'],
            names: ['Kei Tsukishima'],
            actions: [
              {
                type: 'IF_ZONE_CHAR_NAME',
                zones: ['serve'],
                names: ['Tadashi Yamaguchi'],
                actions: [{ type: 'BOUNCE_COURT_TO_HAND', zone: 'serve' }],
              },
            ],
          },
          { type: 'SET_OPPONENT_DEBUFF', receivePenalty: 2 },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Karasuno +1 BLK + (Tsukishima → volta Yamaguchi) + opp -2 RCV',
      };

    case 'HV-P01-081-EN': // Akane Yamamoto [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'attack',
            amount: 1,
            requireActiveSchool: 'Nekoma',
            note: card.name,
          },
          {
            type: 'IF_ALL_CHARS_SCHOOL',
            school: 'Nekoma',
            actions: [
              optChoice(
                card,
                'Pagar 3 Guts (Recepção)?',
                'Todos Nekoma: pague 3 Guts da Recepção para +1 ATK extra.',
                {
                  id: 'pay_p01_081',
                  label: 'Pagar 3 Guts da Recepção (+1 ATK extra)',
                  requiresGuts: { count: 3, zones: ['receive'] },
                  actions: [
                    { type: 'PAY_GUTS', count: 3, zones: ['receive'] },
                    { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                  ],
                }
              ),
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Nekoma +1 ATK (+ 3 Guts RCV se tudo Nekoma → +1 ATK)',
      };

    case 'HV-P01-083-EN': // FIRST TEMPO... SYNCHRO ATTACK! [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ALL_CHARS_SCHOOL',
            school: 'Nekoma',
            actions: [
              optChoice(
                card,
                'Pagar 6 Guts totais da quadra?',
                'Todos Nekoma: pague 6 Guts totais na quadra para +3 ATK.',
                {
                  id: 'pay_p01_083',
                  label: 'Pagar 6 Guts totais (+3 ATK)',
                  requiresTotalCourtGuts: 6,
                  actions: [
                    { type: 'PAY_GUTS_TOTAL_COURT', totalCount: 6 },
                    { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                  ],
                }
              ),
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + (tudo Nekoma + 6 Guts totais → +3 ATK)',
      };

    case 'HV-P01-084-EN': // A FULL APPROACH... IS WHAT GIVES SHOYO HIS WINGS. [Set]
      return {
        triggers: ['ON_PLAY', 'ON_TOSS'],
        condition: { requireTossNames: ['Kenma Kozume'] },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
          { type: 'SET_TURN_FLAGS', opponentNextBanAttackMBFromHand: true },
        ],
        hasUnmappedLogic: false,
        summary: 'Set Kenma → Compra 1 + +1 SET + oponente não joga MB no Ataque',
      };

    case 'HV-P01-085-EN': // Nobuteru Irihata [Draw]
      return {
        triggers: ['ON_PLAY'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          optChoice(
            card,
            'Pagar 8 Guts totais da quadra?',
            'Durante este turno, personagens Aoba Johsai que entrarem recebem +1 no parâmetro ativo.',
            {
              id: 'pay_p01_085',
              label: 'Pagar 8 Guts totais (+1 parâmetro ao entrar Aoba Johsai)',
              requiresTotalCourtGuts: 8,
              actions: [
                { type: 'PAY_GUTS_TOTAL_COURT', totalCount: 8 },
                { type: 'SET_TURN_FLAGS', aobaEnterBonus: true },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + (8 Guts totais → Aoba Johsai +1 ao entrar)',
      };

    case 'HV-P01-087-EN': // SO DID I.☆ [Serve][Set]
      return {
        triggers: ['ON_PLAY', 'ON_SERVE', 'ON_TOSS'],
        condition: { requireServeOrTossNames: ['Toru Oikawa'] },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
          { type: 'SET_TURN_FLAGS', opponentNextDiscardOnNonDrawAdd: true },
        ],
        hasUnmappedLogic: false,
        summary: 'Oikawa em Serve/Set → Compra 1 + +1 SET + opp descarta 1 em busca',
      };

    case 'HV-P01-088-EN': // YOU ARE A VERY GOOD TEAM. REMEMBER THAT. [Receive]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          optChoice(card, 'Comprar até 1 carta?', 'Você pode comprar 1 carta antes do bônus.', {
            id: 'draw_p01_088',
            label: 'Comprar 1 carta',
            actions: [{ type: 'DRAW_CARDS', count: 1 }],
          }),
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Aoba Johsai',
            note: card.name,
          },
          {
            type: 'IF_SELF_HAND_MAX',
            maxHand: 3,
            actions: [
              {
                type: 'MODIFY_POWER',
                stat: 'receive',
                amount: 1,
                requireActiveSchool: 'Aoba Johsai',
                note: card.name,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra até 1 + Aoba Johsai +1 RCV (+1 se mão ≤ 3)',
      };

    case 'HV-P01-090-EN': // THAT MOMENT. IT'S ABOUT WHETHER YOU HAVE IT... [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'attack',
            amount: 1,
            requireActiveSchool: 'Fukurodani',
            note: card.name,
          },
          {
            type: 'IF_ALL_CHARS_SCHOOL',
            school: 'Fukurodani',
            actions: [{ type: 'SET_TURN_FLAGS', opponentNextOnLostDrawTo7: true }],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Fukurodani +1 ATK (+ compra até 7 se opp declarar Lost)',
      };

    case 'HV-P01-091-EN': // ...YOU GUYS DON'T HAVE A MONOPOLY ON WORKING TOGETHER! [Receive]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Fukurodani',
            note: card.name,
          },
          {
            type: 'DROP_OWN_COURT_CHAR',
            zone: 'block0',
            filter: fSchoolChar('Fukurodani'),
            onDroppedActions: [{ type: 'REDUCE_INCOMING_OFFENSE', amount: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Fukurodani +1 RCV (+ drop Blocker Fukurodani → -1 Ofensiva)',
      };

    case 'HV-P01-092-EN': // THIS YEAR IS SHAPING UP TO BE AN INTERESTING ONE. [Receive][Turn 1]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-P01-092-EN',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
          {
            type: 'REVEAL_TOP_NO_SHARED_AFFILIATION',
            onNoMatchActions: [
              { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Turn 1] Compra 1 + +1 RCV (+1 RCV se topo sem afiliação em quadra)',
      };

    case 'HV-P01-093-EN': // IT MATTERS NOT WHO IT IS-- WE ACCEPT ALL CHALLENGERS. [Turn 1]
      return {
        triggers: ['ON_PLAY', 'ON_SERVE', 'ON_BLOCK', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P01-093-EN',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'REVEAL_TOP_NO_SHARED_AFFILIATION',
            onNoMatchActions: [
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — Escolher Parâmetro (+1)`,
                promptDescription: 'Topo sem afiliação em quadra! Escolha +1 em 1 parâmetro:',
                options: enParamOpts(card, 1),
              },
              { type: 'SET_TURN_FLAGS', opponentNextSilenceAttackEvents: true },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Turn 1] Compra 1 + (topo sem afiliação → +1 param + trava Eventos Set/Atk)',
      };

    // =========================================================================
    // HV-P02-EN
    // =========================================================================
    case 'HV-P02-001-EN': // Shoyo Hinata [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { maxCombinedScoreCards: 1 },
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            'Total de Placar ≤ 1: +6 RCV e recupera até 1 Karasuno Character do Descarte.',
            {
              id: 'pay_p02_001',
              label: 'Pagar 3 Guts (+6 RCV + Karasuno Character do Descarte)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'receive', amount: 6, note: card.name },
                {
                  type: 'SELECT_FROM_DROP',
                  minPick: 0,
                  maxPick: 1,
                  destination: 'hand',
                  filter: fSchoolChar('Karasuno'),
                  promptTitle: `${card.name} — Recuperar Karasuno`,
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Score total ≤ 1 + 3 Guts → +6 RCV + Karasuno do Descarte',
      };

    case 'HV-P02-002-EN': // Tobio Kageyama [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          optChoice(
            card,
            'Descartar 1 + Pagar 2 Guts?',
            '+2 SET e adiciona 1 Ryunosuke Tanaka do Descarte para a mão.',
            {
              id: 'pay_p02_002',
              label: 'Descartar 1 + Pagar 2 Guts (+2 SET + Ryunosuke Tanaka)',
              requiresHandCards: 1,
              requiresGuts: { count: 2 },
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  promptTitle: `${card.name} — Descartar 1 Carta`,
                },
                { type: 'PAY_GUTS', count: 2 },
                { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                {
                  type: 'SELECT_FROM_DROP',
                  minPick: 0,
                  maxPick: 1,
                  destination: 'hand',
                  filter: fName('Ryunosuke Tanaka'),
                  promptTitle: `${card.name} — Recuperar Ryunosuke Tanaka`,
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Descarta 1 + 2 Guts → +2 SET + Ryunosuke Tanaka do Descarte',
      };

    case 'HV-P02-003-EN': // Kei Tsukishima [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: { minOppEventAreaCards: 2 },
        actions: [
          optChoice(
            card,
            'Enviar 1 Evento da mão?',
            'Oponente tem ≥ 2 Eventos: envie 1 Evento da mão → Comprar 1 e +6 BLK.',
            {
              id: 'pay_p02_003',
              label: 'Enviar 1 Evento da mão (Comprar 1 + +6 BLK)',
              requiresHandCards: 1,
              requiresHandFilter: { cardType: 'Event', label: 'Evento' },
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'event-area',
                  filter: { cardType: 'Event', label: 'Evento' },
                  promptTitle: `${card.name} — Enviar 1 Evento`,
                },
                { type: 'DRAW_CARDS', count: 1 },
                { type: 'MODIFY_POWER', stat: 'block', amount: 6, note: card.name },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '≥2 Eventos opp + envia 1 Evento → Comprar 1 + +6 BLK',
      };

    case 'HV-P02-004-EN': // Tadashi Yamaguchi [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        condition: { requireEnteredOnSchool: 'Karasuno' },
        actions: [{ type: 'OPPONENT_EVENT_OR_DRAW_ON_ADD' }],
        hasUnmappedLogic: false,
        summary: 'Entrou sobre Karasuno → opp envia Evento ou você compra 1 ao opp adicionar carta',
      };

    case 'HV-P02-005-EN': // Yu Nishinoya [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { requireEnteredBySkillName: "I'LL SAVE YOU!" },
        actions: [
          optChoice(
            card,
            'Pagar 2 Guts?',
            'Entrou por "I\'LL SAVE YOU!": +2 RCV e recupera até 1 Hisashi Kinoshita do Descarte.',
            {
              id: 'pay_p02_005',
              label: 'Pagar 2 Guts (+2 RCV + Hisashi Kinoshita do Descarte)',
              requiresGuts: { count: 2 },
              actions: [
                { type: 'PAY_GUTS', count: 2 },
                { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                {
                  type: 'SELECT_FROM_DROP',
                  minPick: 0,
                  maxPick: 1,
                  destination: 'hand',
                  filter: fName('Hisashi Kinoshita'),
                  promptTitle: `${card.name} — Recuperar Hisashi Kinoshita`,
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Entrou por I\'LL SAVE YOU! + 2 Guts → +2 RCV + Kinoshita do Descarte',
      };

    case 'HV-P02-007-EN': // Ryunosuke Tanaka (REACTIVE when ULTRA-SHARP CUT SHOT! is played while in Attack)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Reação — ULTRA-SHARP CUT SHOT! (3 Guts)?',
            'Pague 3 Guts do Ataque: +4 ATK e -2 RCV no próximo turno do oponente.',
            {
              id: 'react_p02_007',
              label: 'Pagar 3 Guts (+4 ATK e opp -2 RCV)',
              requiresGuts: { count: 3, zones: ['attack'] },
              actions: [
                { type: 'PAY_GUTS', count: 3, zones: ['attack'] },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 4, note: card.name },
                { type: 'SET_OPPONENT_DEBUFF', receivePenalty: 2 },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '[Reativo] ULTRA-SHARP CUT SHOT! → 3 Guts: +4 ATK e opp -2 RCV',
      };

    case 'HV-P02-010-EN': // Hisashi Kinoshita (REACTIVE when Yu Nishinoya enters Receive while in Serve)
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          optChoice(
            card,
            'Reação — Yu Nishinoya na Recepção?',
            'Envie Hisashi Kinoshita da Área de Saque ao Descarte para dar +1 RCV a Yu Nishinoya.',
            {
              id: 'react_p02_010',
              label: 'Enviar Kinoshita (Saque) ao Descarte (+1 RCV)',
              actions: [
                {
                  type: 'DROP_OWN_COURT_CHAR',
                  zone: 'serve',
                  filter: fName('Hisashi Kinoshita'),
                  onDroppedActions: [
                    { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '[Reativo] Nishinoya entra → envia Kinoshita ao Descarte (+1 RCV)',
      };

    case 'HV-P02-012-EN': // Daichi Sawamura [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { maxCombinedScoreCards: 1 },
        actions: [
          optChoice(card, 'Pagar 3 Guts?', 'Total de Placar ≤ 1: pague 3 Guts para +3 RCV.', {
            id: 'pay_p02_012',
            label: 'Pagar 3 Guts (+3 RCV)',
            requiresGuts: { count: 3 },
            actions: [
              { type: 'PAY_GUTS', count: 3 },
              { type: 'MODIFY_POWER', stat: 'receive', amount: 3, note: card.name },
            ],
          }),
        ],
        hasUnmappedLogic: false,
        summary: 'Score total ≤ 1 + 3 Guts → +3 RCV',
      };

    case 'HV-P02-014-EN': // Asahi Azumane [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'IF_SELF_EVENT_FILTER_COUNT',
            filter: { school: 'Karasuno', cardType: 'Event', label: 'Evento Karasuno' },
            minCount: 4,
            actions: [{ type: 'MODIFY_POWER', stat: 'serve', amount: 2, note: card.name }],
          },
          {
            type: 'IF_SELF_EVENT_FILTER_COUNT',
            filter: { school: 'Karasuno', cardType: 'Event', label: 'Evento Karasuno' },
            minCount: 6,
            actions: [{ type: 'MODIFY_POWER', stat: 'serve', amount: 1, note: card.name }],
          },
        ],
        hasUnmappedLogic: false,
        summary: '≥4 Eventos Karasuno → +2 SRV (≥6 → +3 SRV)',
      };

    case 'HV-P02-016-EN': // Atsumu Miya [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            'Compra 1, +2 SET; se entrou por PERFECTO!, trava Deflection e [Receive Phase][Hand] do oponente.',
            {
              id: 'pay_p02_016',
              label: 'Pagar 3 Guts (Comprar 1 + +2 SET + trava se PERFECTO!)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'DRAW_CARDS', count: 1 },
                { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                {
                  type: 'IF_ENTERED_BY_SKILL_NAME',
                  skillName: 'PERFECTO!',
                  actions: [
                    {
                      type: 'SET_TURN_FLAGS',
                      opponentNextNullifyDeflection: true,
                      opponentNextSilenceHandReceive: true,
                    },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → Comprar 1 + +2 SET (+ trava Deflection/Hand se PERFECTO!)',
      };

    case 'HV-P02-017-EN': // Atsumu Miya [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            'Se houver ≥ 6 Inarizaki com nomes diferentes no Descarte: +2 SET e recupera até 1 WS/MB Inarizaki.',
            {
              id: 'pay_p02_017',
              label: 'Pagar 3 Guts (6+ Inarizaki Drop → +2 SET + WS/MB)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                {
                  type: 'IF_DROP_DISTINCT_CHARS',
                  school: 'Inarizaki',
                  minDistinct: 6,
                  actions: [
                    { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                    {
                      type: 'SELECT_FROM_DROP',
                      minPick: 0,
                      maxPick: 1,
                      destination: 'hand',
                      filter: {
                        school: 'Inarizaki',
                        cardType: 'Character',
                        positions: ['WS', 'MB'],
                        label: 'Inarizaki WS/MB',
                      },
                      promptTitle: `${card.name} — Recuperar Inarizaki WS/MB`,
                    },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts + 6+ Inarizaki Drop → +2 SET + WS/MB do Descarte',
      };

    case 'HV-P02-020-EN': // Osamu Miya [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            '+3 ATK; se entrou por PERFECTO!, +1 ATK extra e oponente máx. 2 Blockers.',
            {
              id: 'pay_p02_020',
              label: 'Pagar 3 Guts (+3 ATK + bônus PERFECTO!)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                {
                  type: 'IF_ENTERED_BY_SKILL_NAME',
                  skillName: 'PERFECTO!',
                  actions: [
                    { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                    { type: 'SET_OPPONENT_MAX_BLOCKERS', maxBlockers: 2 },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → +3 ATK (+1 ATK e máx 2 Blockers se PERFECTO!)',
      };

    case 'HV-P02-021-EN': // Osamu Miya [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { maxSelfHand: 2 },
        actions: [{ type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name }],
        hasUnmappedLogic: false,
        summary: 'Mão ≤ 2 → +2 ATK',
      };

    case 'HV-P02-024-EN': // Shinsuke Kita [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          optChoice(
            card,
            'Descartar 1 + Pagar 3 Guts?',
            '+1 RCV e recupera até 1 carta Inarizaki da Área de Eventos.',
            {
              id: 'pay_p02_024',
              label: 'Descartar 1 + Pagar 3 Guts (+1 RCV + Evento Inarizaki)',
              requiresHandCards: 1,
              requiresGuts: { count: 3 },
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  promptTitle: `${card.name} — Descartar 1 Carta`,
                },
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
                {
                  type: 'SELECT_FROM_EVENT_AREA',
                  minPick: 0,
                  maxPick: 1,
                  destination: 'hand',
                  filter: fSchool('Inarizaki'),
                  promptTitle: `${card.name} — Recuperar Evento Inarizaki`,
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Descarta 1 + 3 Guts → +1 RCV + Evento Inarizaki → Mão',
      };

    case 'HV-P02-025-EN': // Shinsuke Kita [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          optChoice(card, 'Pagar 2 Guts?', 'Compre 1 carta e depois descarte 1 carta da mão.', {
            id: 'pay_p02_025',
            label: 'Pagar 2 Guts (Comprar 1 → Descartar 1)',
            requiresGuts: { count: 2 },
            actions: [
              { type: 'PAY_GUTS', count: 2 },
              { type: 'DRAW_CARDS', count: 1 },
              {
                type: 'SELECT_FROM_HAND',
                minPick: 1,
                maxPick: 1,
                destination: 'drop',
                promptTitle: `${card.name} — Descartar 1 Carta`,
              },
            ],
          }),
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → Comprar 1 e descartar 1',
      };

    case 'HV-P02-027-EN': // Rintaro Suna [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { minDistinctDropSchoolChars: { school: 'Inarizaki', count: 6 } },
        actions: [
          { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
          { type: 'SET_TURN_FLAGS', opponentNextZeroCenterBlockerBlock: true },
        ],
        hasUnmappedLogic: false,
        summary: '6+ Inarizaki Drop → +2 ATK e zera BLK do Center Blocker oponente',
      };

    case 'HV-P02-029-EN': // Aran Ojiro [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            'Se 6+ Inarizaki diferentes no Descarte: +3 ATK e silencia Recepção oponente no próximo turno.',
            {
              id: 'pay_p02_029',
              label: 'Pagar 3 Guts (6+ Inarizaki Drop → +3 ATK + silencia RCV)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                {
                  type: 'IF_DROP_DISTINCT_CHARS',
                  school: 'Inarizaki',
                  minDistinct: 6,
                  actions: [
                    { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                    { type: 'SET_TURN_FLAGS', opponentNextSilenceReceiveOnly: true },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts + 6+ Inarizaki Drop → +3 ATK + silencia Recepção opp',
      };

    case 'HV-P02-031-EN': // Heisuke Riseki [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          optChoice(
            card,
            'Pagar 1 Guts?',
            'Se a carta paga for "Heisuke Riseki": +6 SRV e oponente não pode jogar S no Set.',
            {
              id: 'pay_p02_031',
              label: 'Pagar 1 Guts (se Heisuke Riseki → +6 SRV + trava S no Set)',
              requiresGuts: { count: 1 },
              actions: [
                {
                  type: 'PAY_GUTS_CHECK_FILTER',
                  count: 1,
                  filter: fName('Heisuke Riseki'),
                  onMatchedActions: [
                    { type: 'MODIFY_POWER', stat: 'serve', amount: 6, note: card.name },
                    { type: 'SET_TURN_FLAGS', opponentNextBanSetterInSet: true },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '1 Guts (se Riseki) → +6 SRV e trava S no Set oponente',
      };

    case 'HV-P02-036-EN': // Takanobu Aone [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: { minBlockSchoolCount: { school: 'Date Tech', count: 3 } },
        actions: [
          optChoice(card, 'Pagar 2 Guts?', '3 Date Tech no Bloqueio: pague 2 Guts para [Stuffed(7)].', {
            id: 'pay_p02_036',
            label: 'Pagar 2 Guts ([Stuffed(7)])',
            requiresGuts: { count: 2 },
            actions: [
              { type: 'PAY_GUTS', count: 2 },
              { type: 'SET_STUFFED', power: 7 },
            ],
          }),
        ],
        hasUnmappedLogic: false,
        summary: '3 Date Tech no Bloqueio + 2 Guts → Stuffed(7)',
      };

    case 'HV-P02-038-EN': // Kenji Futakuchi [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          { type: 'SET_STUFFED', power: 4 },
          {
            type: 'IF_SIDE_BLOCKER',
            actions: [{ type: 'SET_OPPONENT_DEBUFF', receivePenalty: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Stuffed(4) (+ -1 RCV oponente se Side Blocker)',
      };

    case 'HV-P02-046-EN': // Wakatoshi Ushijima [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireTossSchoolPos: { school: 'Shiratorizawa', position: 'S' } },
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            'Com Shiratorizawa S no Set: +3 ATK e envia até 2 Guts da Recepção do oponente ao Descarte.',
            {
              id: 'pay_p02_046',
              label: 'Pagar 3 Guts (+3 ATK + drop 2 Guts RCV opp)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                { type: 'DROP_OPP_GUTS_FROM_ZONE', zone: 'receive', maxCount: 2 },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Set Shiratorizawa S + 3 Guts → +3 ATK + drop 2 Guts RCV opp',
      };

    case 'HV-P02-048-EN': // Satori Tendo [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          optChoice(
            card,
            'Jogar Moeda?',
            'Cara: +4 BLK. Coroa: envia 3 cartas do topo do seu baralho ao Descarte.',
            {
              id: 'coin_p02_048',
              label: 'Jogar moeda (Cara +4 BLK / Coroa mill 3)',
              actions: [
                {
                  type: 'COIN_FLIP',
                  headsActions: [
                    { type: 'MODIFY_POWER', stat: 'block', amount: 4, note: card.name },
                  ],
                  tailsActions: [{ type: 'MILL_TOP_DECK', count: 3 }],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Moeda: Cara → +4 BLK | Coroa → mill 3',
      };

    case 'HV-P02-050-EN': // Kenjiro Shirabu [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        condition: { requireAllCharactersSchool: 'Shiratorizawa' },
        actions: [
          optChoice(
            card,
            'Pagar 2 Guts?',
            'Todos Shiratorizawa: +2 SET; se todos os Guts pagos forem S, move até 1 Guts Shiratorizawa ao Ataque.',
            {
              id: 'pay_p02_050',
              label: 'Pagar 2 Guts (+2 SET + move Guts se pagos forem S)',
              requiresGuts: { count: 2 },
              actions: [
                {
                  type: 'PAY_GUTS_CHECK_FILTER',
                  count: 2,
                  filter: { positions: ['S'], label: 'Posição S' },
                  onMatchedActions: [
                    {
                      type: 'MOVE_GUTS_TO_ZONE',
                      targetZone: 'attack',
                      filter: fSchool('Shiratorizawa'),
                      maxCount: 1,
                    },
                  ],
                },
                { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Tudo Shiratorizawa + 2 Guts → +2 SET (+ move 1 Guts p/ Ataque se S)',
      };

    case 'HV-P02-051-EN': // Tsutomu Goshiki [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: {
          requireEnteredFromHand: true,
          requireEnteredOnName: 'Wakatoshi Ushijima',
          maxSelfHand: 3,
        },
        actions: [{ type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name }],
        hasUnmappedLogic: false,
        summary: 'Da mão sobre Wakatoshi Ushijima + mão ≤ 3 → +2 ATK',
      };

    case 'HV-P02-056-EN': // Toru Oikawa [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            '+2 SET e adiciona até 1 Hajime Iwaizumi do Descarte para a mão.',
            {
              id: 'pay_p02_056',
              label: 'Pagar 3 Guts (+2 SET + Hajime Iwaizumi do Descarte)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                {
                  type: 'SELECT_FROM_DROP',
                  minPick: 0,
                  maxPick: 1,
                  destination: 'hand',
                  filter: fName('Hajime Iwaizumi'),
                  promptTitle: `${card.name} — Recuperar Hajime Iwaizumi`,
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → +2 SET + Hajime Iwaizumi do Descarte',
      };

    case 'HV-P02-057-EN': // Hajime Iwaizumi [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { maxOpponentHand: 3 },
        actions: [
          optChoice(card, 'Pagar 3 Guts?', 'Mão do oponente ≤ 3: pague 3 Guts para +7 RCV.', {
            id: 'pay_p02_057',
            label: 'Pagar 3 Guts (+7 RCV)',
            requiresGuts: { count: 3 },
            actions: [
              { type: 'PAY_GUTS', count: 3 },
              { type: 'MODIFY_POWER', stat: 'receive', amount: 7, note: card.name },
            ],
          }),
        ],
        hasUnmappedLogic: false,
        summary: 'Mão opp ≤ 3 + 3 Guts → +7 RCV',
      };

    case 'HV-P02-060-EN': // Kenma Kozume (REACTIVE when orig ATK 3 enters Attack from hand while in Set)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Reação — Enviar topo do baralho?',
            'Envie o topo do baralho ao Descarte: +1 SET e joga 1 Guts da Área de Ataque na Área de Ataque.',
            {
              id: 'react_p02_060',
              label: 'Enviar topo do baralho (+1 SET + jogar Guts do Ataque)',
              requiresDeckCards: 1,
              actions: [
                { type: 'MILL_TOP_DECK', count: 1, isCost: true },
                { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
                {
                  type: 'ENTER_GUTS_BY_FILTER_TO_ZONE',
                  zone: 'attack',
                  filter: { cardType: 'Character', label: 'Personagem' },
                  skillSourceName: 'Kenma Kozume',
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '[Reativo] ATK orig 3 da mão → mill 1: +1 SET + joga Guts do Ataque',
      };

    case 'HV-P02-061-EN': // Tetsuro Kuroo [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          optChoice(
            card,
            'Pagar 2 Guts?',
            '+3 RCV (+3 RCV extra se o atacante oponente tiver ATK original 0).',
            {
              id: 'pay_p02_061',
              label: 'Pagar 2 Guts (+3 RCV / +6 se ATK orig opp = 0)',
              requiresGuts: { count: 2 },
              actions: [
                { type: 'PAY_GUTS', count: 2 },
                { type: 'MODIFY_POWER', stat: 'receive', amount: 3, note: card.name },
                {
                  type: 'IF_OPP_ORIG_ATK_ACTIONS',
                  maxOrigAtk: 0,
                  actions: [{ type: 'MODIFY_POWER', stat: 'receive', amount: 3, note: card.name }],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → +3 RCV (+3 extra se ATK orig opp = 0)',
      };

    case 'HV-P02-062-EN': // Morisuke Yaku [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          optChoice(
            card,
            'Pagar 2 Guts?',
            'Veja o topo 2 do baralho, pegue até 1 Nekoma Character e coloque o resto no fundo.',
            {
              id: 'pay_p02_062',
              label: 'Pagar 2 Guts (Ver topo 2 → Nekoma Character)',
              requiresGuts: { count: 2 },
              actions: [
                { type: 'PAY_GUTS', count: 2 },
                {
                  type: 'SEARCH_TOP_DECK',
                  lookCount: 2,
                  minPick: 0,
                  maxPick: 1,
                  filter: fSchoolChar('Nekoma'),
                  restDestination: 'bottom',
                  promptTitle: `${card.name} — Ver Topo 2`,
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → Ver topo 2 (pega Nekoma Character)',
      };

    case 'HV-P02-070-EN': // Motoya Komori [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          optChoice(
            card,
            'Pagar 4 Guts?',
            'Compra 2, devolve 1 carta da mão ao topo ou fundo do baralho e +3 RCV.',
            {
              id: 'pay_p02_070',
              label: 'Pagar 4 Guts (Compra 2 + devolve 1 + +3 RCV)',
              requiresGuts: { count: 4 },
              actions: [
                { type: 'PAY_GUTS', count: 4 },
                { type: 'DRAW_CARDS', count: 2 },
                { type: 'SEND_HAND_TO_DECK_TOP_OR_BOTTOM' },
                { type: 'MODIFY_POWER', stat: 'receive', amount: 3, note: card.name },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '4 Guts → Compra 2, devolve 1 topo/fundo, +3 RCV',
      };

    case 'HV-P02-073-EN': // Suguru Daisho [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            '+4 ATK e recupera até 1 carta Nohebi da Área de Eventos (se pegar, descarta 1).',
            {
              id: 'pay_p02_073',
              label: 'Pagar 3 Guts (+4 ATK + Evento Nohebi → descarta 1)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 4, note: card.name },
                {
                  type: 'SELECT_FROM_EVENT_AREA',
                  minPick: 0,
                  maxPick: 1,
                  destination: 'hand',
                  filter: fSchool('Nohebi'),
                  promptTitle: `${card.name} — Recuperar Nohebi da Área de Eventos`,
                  onSelectedActions: [
                    {
                      type: 'SELECT_FROM_HAND',
                      minPick: 1,
                      maxPick: 1,
                      destination: 'drop',
                      promptTitle: `${card.name} — Descartar 1 Carta`,
                    },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → +4 ATK + Evento Nohebi (se pegar, descarta 1)',
      };

    case 'HV-P02-074-EN': // Kazuma Numai [Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          optChoice(
            card,
            'Pagar 1 Guts?',
            'Se o Guts pago for Nohebi: +2 SRV e no próximo turno S do oponente recebe -1 SET.',
            {
              id: 'pay_p02_074',
              label: 'Pagar 1 Guts (se Nohebi → +2 SRV e opp S -1 SET)',
              requiresGuts: { count: 1 },
              actions: [
                {
                  type: 'PAY_GUTS_CHECK_FILTER',
                  count: 1,
                  filter: fSchool('Nohebi'),
                  onMatchedActions: [
                    { type: 'MODIFY_POWER', stat: 'serve', amount: 2, note: card.name },
                    { type: 'SET_TURN_FLAGS', opponentNextSetterTossPenalty: 1 },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '1 Guts (se Nohebi) → +2 SRV e S oponente -1 SET',
      };

    case 'HV-P02-076-EN': // Kanoka Amanai [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireEnteredOnName: 'Ryunosuke Tanaka' },
        actions: [
          optChoice(card, 'Pagar 4 Guts?', 'Entrou sobre Ryunosuke Tanaka: pague 4 Guts para +2 ATK.', {
            id: 'pay_p02_076',
            label: 'Pagar 4 Guts (+2 ATK)',
            requiresGuts: { count: 4 },
            actions: [
              { type: 'PAY_GUTS', count: 4 },
              { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
            ],
          }),
        ],
        hasUnmappedLogic: false,
        summary: 'Sobre Ryunosuke Tanaka + 4 Guts → +2 ATK',
      };

    case 'HV-P02-079-EN': // Hitoka Yachi [Attack]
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
          { type: 'SET_TURN_FLAGS', opponentNextOnLostPutKarasunoGuts: true },
        ],
        hasUnmappedLogic: false,
        summary: 'Karasuno +1 ATK (+ coloca 1 Karasuno da mão em Guts no Lost opp)',
      };

    case 'HV-P02-081-EN': // Saeko Tanaka [Receive]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          optChoice(
            card,
            'Resetar RCV para o original?',
            'Você pode redefinir o Receive Point do seu Karasuno na Recepção ao valor original antes de dar +1 RCV.',
            {
              id: 'reset_p02_081',
              label: 'Resetar RCV ao original',
              actions: [{ type: 'RESET_STAT_TO_ORIGINAL', stat: 'receive', requireSchool: 'Karasuno' }],
            }
          ),
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Karasuno',
            note: card.name,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + (opcional resetar RCV original) + Karasuno +1 RCV',
      };

    case 'HV-P02-082-EN': // ULTRA-SHARP CUT SHOT! [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack'],
            names: ['Ryunosuke Tanaka'],
            actions: [
              { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
              { type: 'SET_TURN_FLAGS', opponentNextDropFirstSideBlocker: true },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Tanaka +1 ATK + descarta 1º Side Blocker oponente',
      };

    case 'HV-P02-083-EN': // I'LL SAVE YOU! [Receive]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'ENTER_GUTS_BY_FILTER_TO_ZONE',
            zone: 'receive',
            filter: { cardType: 'Character', positions: ['Li'], label: 'Personagem Li' },
            skillSourceName: "I'LL SAVE YOU!",
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + joga até 1 Li dos Guts da Recepção na Recepção',
      };

    case 'HV-P02-084-EN': // Norimune Kurosu [Receive]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Inarizaki',
            note: card.name,
          },
          {
            type: 'IF_SELF_EVENT_FILTER_COUNT',
            filter: {
              school: 'Inarizaki',
              eventPhaseTags: ['Serve', 'Set', 'Attack'],
              label: 'Evento Inarizaki [Serve/Set/Attack]',
            },
            minCount: 2,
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
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Inarizaki +1 RCV (+1 se ≥2 Eventos Serve/Set/Atk)',
      };

    case 'HV-P02-085-EN': // Taro Omi [Receive]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Inarizaki',
            note: card.name,
          },
          optChoice(
            card,
            'Descartar 1 Inarizaki?',
            'Você pode descartar 1 carta Inarizaki da mão para comprar 2 cartas.',
            {
              id: 'discard_p02_085',
              label: 'Descartar 1 Inarizaki (Comprar 2)',
              requiresHandCards: 1,
              requiresHandFilter: fSchool('Inarizaki'),
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  filter: fSchool('Inarizaki'),
                  promptTitle: `${card.name} — Descartar 1 Inarizaki`,
                },
                { type: 'DRAW_CARDS', count: 2 },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Inarizaki +1 RCV (+ descarta 1 Inarizaki → Compra 2)',
      };

    case 'HV-P02-086-EN': // THE INARIZAKI CHEERING SQUAD [Serve][Draw]
      return {
        triggers: ['ON_PLAY', 'ON_SERVE'],
        condition: { requireAllCharactersSchool: 'Inarizaki' },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_PHASE_ACTIONS',
            phases: ['SERVE'],
            actions: [
              { type: 'SET_TURN_FLAGS', opponentNextNoAbilityReceivePenalty: 1 },
              {
                type: 'IF_ZONE_CHAR_NAME',
                zones: ['serve'],
                names: ['Atsumu Miya'],
                actions: [{ type: 'SET_TURN_FLAGS', opponentNextNoAbilityReceivePenalty: 1 }],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Tudo Inarizaki → Compra 1 (+ Serve: sem habilidade opp -1/-2 RCV)',
      };

    case 'HV-P02-087-EN': // PERFECTO! [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['toss'],
            names: ['Atsumu Miya'],
            actions: [
              {
                type: 'IF_ZONE_CHAR_NAME',
                zones: ['attack'],
                names: ['Osamu Miya'],
                actions: [
                  {
                    type: 'ENTER_GUTS_BY_FILTER_TO_ZONE',
                    zone: 'toss',
                    filter: fName('Atsumu Miya'),
                    skillSourceName: 'PERFECTO!',
                  },
                  {
                    type: 'ENTER_GUTS_BY_FILTER_TO_ZONE',
                    zone: 'attack',
                    filter: fName('Osamu Miya'),
                    skillSourceName: 'PERFECTO!',
                  },
                  {
                    type: 'CHOOSE_OPTION',
                    promptTitle: `${card.name} — Escolher Parâmetro (+1)`,
                    promptDescription: 'Escolha +1 em 1 parâmetro de personagem Inarizaki:',
                    options: enParamOpts(card, 1),
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + (Set Atsumu & Atk Osamu → joga Guts de ambos + +1 param)',
      };

    case 'HV-P02-088-EN': // TWINS' QUICK MINUS TEMPO "REVERSE"!! [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'attack',
            amount: 1,
            requireActiveSchool: 'Inarizaki',
            note: card.name,
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['toss'],
            names: ['Osamu Miya'],
            actions: [
              {
                type: 'IF_ZONE_CHAR_NAME',
                zones: ['attack'],
                names: ['Atsumu Miya'],
                actions: [{ type: 'SET_TURN_FLAGS', opponentNextSilenceBlockEvents: true }],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Inarizaki +1 ATK (+ Set Osamu & Atk Atsumu → trava Eventos Block)',
      };

    case 'HV-P02-089-EN': // ...SHOWIN' OFF TO EVERYBODY... [Draw]
      return {
        triggers: ['ON_PLAY'],
        actions: [
          {
            type: 'SELECT_ONE_PER_NAME_FROM_DROP',
            names: ['Atsumu Miya', 'Osamu Miya', 'Miya Twins'],
            onCountReached: {
              count: 3,
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  promptTitle: `${card.name} — Descartar 1 Carta (recuperou 3)`,
                },
              ],
            },
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Recupera até 1 Atsumu, 1 Osamu e 1 Miya Twins do Descarte (3 → descarta 1)',
      };

    case 'HV-P02-090-EN': // Takuro Oiwake [Block][Receive]
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Escolher Efeito`,
            promptDescription: 'Escolha qual habilidade ativar:',
            options: [
              {
                id: 'opt_blk3',
                label: 'Date Tech com Block Point 3 ganha +1 BLK',
                actions: [
                  {
                    type: 'IF_BLOCK_CHAR_STAT_EXACT',
                    school: 'Date Tech',
                    stat: 'block',
                    value: 3,
                    actions: [{ type: 'MODIFY_POWER', stat: 'block', amount: 1, note: card.name }],
                  },
                ],
              },
              {
                id: 'opt_rcv',
                label: 'Personagem Date Tech ganha +1 RCV',
                actions: [
                  {
                    type: 'MODIFY_POWER',
                    stat: 'receive',
                    amount: 1,
                    requireActiveSchool: 'Date Tech',
                    note: card.name,
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + escolha: Date Tech BLK=3 (+1 BLK) ou +1 RCV',
      };

    case 'HV-P02-092-EN': // NEXT YEAR THE IRON WALL WILL RISE AGAIN... [Block][Draw]
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['block0'],
            names: ['Kaname Moniwa', 'Yasushi Kamasaki', 'Takehito Sasaya'],
            actions: [
              {
                type: 'BOUNCE_COURT_BY_FILTER',
                filter: {
                  school: 'Date Tech',
                  cardType: 'Character',
                  years: ['1st Year', '2nd Year'],
                  label: 'Date Tech 1º/2º Ano',
                },
                onBouncedActions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    promptTitle: `${card.name} — Descartar 1 Carta`,
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + (Center Blocker 3º Ano Date Tech → volta 1º/2º Ano + descarta 1)',
      };

    case 'HV-P02-093-EN': // BUNCH READ BLOCK [Block]
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'block',
            amount: 1,
            requireActiveSchool: 'Date Tech',
            note: card.name,
          },
          {
            type: 'IF_BLOCK_SCHOOL_COUNT',
            school: 'Date Tech',
            minCount: 2,
            actions: [{ type: 'SET_STUFFED', power: 5 }],
          },
          {
            type: 'IF_BLOCK_SCHOOL_COUNT',
            school: 'Date Tech',
            minCount: 3,
            actions: [{ type: 'SET_OPPONENT_DEBUFF', receivePenalty: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Date Tech +1 BLK (2 → Stuffed 5; 3 → opp -1 RCV)',
      };

    case 'HV-P02-094-EN': // Tanji Washijo [Receive]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Shiratorizawa',
            note: card.name,
          },
          optChoice(
            card,
            'Descartar Shiratorizawa sem habilidade?',
            'Descarte 1 Character Shiratorizawa sem habilidade para +2 RCV extra.',
            {
              id: 'discard_p02_094',
              label: 'Descartar Shiratorizawa sem habilidade (+2 RCV extra)',
              requiresHandCards: 1,
              requiresHandFilter: {
                school: 'Shiratorizawa',
                cardType: 'Character',
                noAbility: true,
                label: 'Shiratorizawa sem habilidade',
              },
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  filter: {
                    school: 'Shiratorizawa',
                    cardType: 'Character',
                    noAbility: true,
                    label: 'Shiratorizawa sem habilidade',
                  },
                  promptTitle: `${card.name} — Descartar Shiratorizawa sem habilidade`,
                },
                { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Shiratorizawa +1 RCV (+ descarta sem hab. → +2 RCV)',
      };

    case 'HV-P02-095-EN': // Akira Saito [Draw]
      return {
        triggers: ['ON_PLAY'],
        actions: [
          {
            type: 'SELECT_DISTINCT_FROM_DROP',
            count: 2,
            destination: 'hand',
            filter: {
              school: 'Shiratorizawa',
              cardType: 'Character',
              noAbility: true,
              label: 'Shiratorizawa sem habilidade',
            },
            onSelectedActions: [
              {
                type: 'SELECT_FROM_HAND',
                minPick: 1,
                maxPick: 1,
                destination: 'drop',
                promptTitle: `${card.name} — Descartar 1 Carta (recuperou 2)`,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Recupera até 2 Shiratorizawa sem habilidade do Descarte (2 → descarta 1)',
      };

    case 'HV-P02-096-EN': // I NEED TO OPEN UP A PATH FOR OUR HITTERS! [Attack][Turn 1]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P02-096-EN',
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
            zones: ['toss'],
            names: ['Kenjiro Shirabu'],
            actions: [
              {
                type: 'IF_ACTIVE_CHAR_ORIG_STAT',
                zone: 'attack',
                stat: 'attack',
                value: 3,
                actions: [
                  {
                    type: 'ENTER_GUTS_BY_FILTER_TO_ZONE',
                    zone: 'attack',
                    filter: fName('Wakatoshi Ushijima'),
                    statBuff: { stat: 'attack', amount: 1 },
                    skillSourceName: card.name,
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Turn 1] Compra 1 + Shiratorizawa +1 ATK (+ Set Shirabu & ATK 3 → joga Ushijima +1 ATK)',
      };

    case 'HV-P02-097-EN': // HE'S TOO DAMN COOL!! [Attack]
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
            actions: [{ type: 'SET_TURN_FLAGS', opponentNextBanBlockMBFromHand: true }],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Shiratorizawa +1 ATK (+ Ushijima → opp não joga MB no Bloqueio)',
      };

    case 'HV-P02-098-EN': // I LEAVE THE TEAM TO YOU [Attack][Turn 1]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P02-098-EN',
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
            names: ['Tsutomu Goshiki'],
            actions: [
              optChoice(
                card,
                'Descartar Wakatoshi Ushijima?',
                'Goshiki no Ataque: descarte 1 Wakatoshi Ushijima para +1 ATK extra.',
                {
                  id: 'discard_p02_098',
                  label: 'Descartar Wakatoshi Ushijima (+1 ATK extra)',
                  requiresHandCards: 1,
                  requiresHandFilter: fName('Wakatoshi Ushijima'),
                  actions: [
                    {
                      type: 'SELECT_FROM_HAND',
                      minPick: 1,
                      maxPick: 1,
                      destination: 'drop',
                      filter: fName('Wakatoshi Ushijima'),
                      promptTitle: `${card.name} — Descartar Wakatoshi Ushijima`,
                    },
                    { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                  ],
                }
              ),
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Turn 1] Compra 1 + Shiratorizawa +1 ATK (+ Goshiki + descarta Ushijima → +1 ATK)',
      };

    case 'HV-P02-099-EN': // Mika Yamaka [Draw]
      return {
        triggers: ['ON_PLAY'],
        condition: { maxSelfHand: 4 },
        actions: [
          {
            type: 'SELECT_FROM_DROP',
            minPick: 0,
            maxPick: 1,
            destination: 'hand',
            filter: fName('Suguru Daisho'),
            promptTitle: `${card.name} — Recuperar Suguru Daisho`,
          },
          {
            type: 'SELECT_GUTS_FROM_ANY_AREA_TO_HAND',
            filter: fSchool('Nohebi'),
            count: 1,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Mão ≤ 4 → recupera Suguru Daisho do Descarte + até 1 Guts Nohebi',
      };

    case 'HV-P02-100-EN': // Arisa Haiba [Block][Receive][Attack][Turn 1]
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK', 'ON_RECEIVE', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P02-100-EN',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_COURT_HAS_NAME',
            name: 'Lev Haiba',
            actions: [
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — Escolher Parâmetro de Lev Haiba (+1)`,
                promptDescription: 'Escolha qual parâmetro de Lev Haiba recebe +1:',
                options: enParamOpts(card, 1),
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Turn 1] Compra 1 + escolhe +1 parâmetro de Lev Haiba',
      };

    // =========================================================================
    // HV-PR-EN
    // =========================================================================
    case 'HV-PR-003-EN': // Shoyo Hinata [Enter][Attack Area] (also shared by HVBP/HVBP2 aliases!)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(card, 'Descartar 1 carta?', 'Descarte 1 carta da mão para +2 ATK.', {
            id: 'discard_pr_003',
            label: 'Descartar 1 carta (+2 ATK)',
            requiresHandCards: 1,
            actions: [
              {
                type: 'SELECT_FROM_HAND',
                minPick: 1,
                maxPick: 1,
                destination: 'drop',
                promptTitle: `${card.name} — Descartar 1 Carta`,
              },
              { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
            ],
          }),
        ],
        hasUnmappedLogic: false,
        summary: 'Descarta 1 carta → +2 ATK',
      };

    case 'HV-PR-022-EN': // Daichi Sawamura [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { maxOpponentOffense: 2 },
        actions: [
          { type: 'SET_TURN_FLAGS', tossCharEnterBonus: 1 },
          optChoice(card, 'Pagar 1 Guts?', '[A Pass (1)] aplicado. Pague 1 Guts para comprar 1 carta.', {
            id: 'pay_pr_022',
            label: 'Pagar 1 Guts (Comprar 1 carta)',
            requiresGuts: { count: 1 },
            actions: [
              { type: 'PAY_GUTS', count: 1 },
              { type: 'DRAW_CARDS', count: 1 },
            ],
          }),
        ],
        hasUnmappedLogic: false,
        summary: 'Ofensiva ≤ 2 → [A Pass(1)] (+1 SET) + 1 Guts: Comprar 1',
      };

    case 'HV-PR-023-EN': // Yuki Shibayama (REACTIVE when Lev Haiba enters Attack while in Receive)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Reação — Lev Haiba entrou no Ataque?',
            'Pague 2 Guts da Recepção para dar +1 ATK a Lev Haiba.',
            {
              id: 'react_pr_023',
              label: 'Pagar 2 Guts (Recepção) → +1 ATK para Lev Haiba',
              requiresGuts: { count: 2, zones: ['receive'] },
              actions: [
                { type: 'PAY_GUTS', count: 2, zones: ['receive'] },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '[Reativo] Lev Haiba no Ataque → 2 Guts (RCV): +1 ATK',
      };

    case 'HV-PR-025-EN': // Kentaro Kyotani [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireTossNames: ['Toru Oikawa'] },
        actions: [
          optChoice(
            card,
            'Pagar 3 Guts?',
            'Set Toru Oikawa: +2 ATK e se o oponente tiver ≥ 3 cartas na mão, ele descarta 1.',
            {
              id: 'pay_pr_025',
              label: 'Pagar 3 Guts (+2 ATK + oponente descarta 1 se mão ≥ 3)',
              requiresGuts: { count: 3 },
              actions: [
                { type: 'PAY_GUTS', count: 3 },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                { type: 'OPPONENT_DISCARD_HAND', minOppHand: 3, count: 1 },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Set Oikawa + 3 Guts → +2 ATK (+ opp descarta 1 se mão ≥ 3)',
      };

    case 'HV-PR-029-EN': // THEY'LL BE ONE MONSTER…AND ANOTHER MONSTER. [Draw]
      return {
        triggers: ['ON_PLAY'],
        actions: [
          {
            type: 'SELECT_ONE_PER_NAME_FROM_DROP',
            names: ['Shoyo Hinata', 'Tobio Kageyama'],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Recupera até 1 Shoyo Hinata e até 1 Tobio Kageyama do Descarte',
      };

    case 'HV-PR-030-EN': // THINK ABOUT IT… STARTING LIBERO FOR NEKOMA... [Receive][Turn 1]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-PR-030-EN',
        actions: [
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 2,
            requireActiveSchool: 'Nekoma',
            note: card.name,
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['receive'],
            names: ['Yuki Shibayama'],
            actions: [{ type: 'DRAW_CARDS', count: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Turn 1] Nekoma RCV +2 (+1 carta se Yuki Shibayama)',
      };

    case 'HV-PR-031-EN': // THAT MEANS EVERYBODY IS WATCHING YOU. [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'attack',
            amount: 1,
            requireActiveSchool: 'Fukurodani',
            note: card.name,
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['toss'],
            names: ['Keiji Akaashi'],
            actions: [
              {
                type: 'IF_ZONE_CHAR_NAME',
                zones: ['attack'],
                names: ['Kotaro Bokuto'],
                actions: [{ type: 'SET_TURN_FLAGS', opponentNextCenterBlockerPenalty: 2 }],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + Fukurodani +1 ATK (+ Akaashi+Bokuto → Center Blocker -2 BLK)',
      };

    case 'HV-PR-037-EN': // Hinagarasu [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Descartar 1 carta?',
            'Descarte 1 carta da mão ("Fly the Nest, Hinagarasu!") para +3 ATK.',
            {
              id: 'discard_pr_037',
              label: 'Descartar 1 carta (+3 ATK)',
              requiresHandCards: 1,
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  promptTitle: `${card.name} — Descartar 1 Carta`,
                },
                { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Descarta 1 carta → +3 ATK',
      };

    case 'HV-PR-044-EN': // So Inuoka [Enter][Block Area][Receive Area]
      return {
        triggers: ['ON_BLOCK', 'ON_RECEIVE'],
        actions: [
          optChoice(
            card,
            'Enviar 1 Evento Nekoma da mão?',
            'Envie 1 Evento Nekoma para a Área de Eventos: compre 1 carta e +3 em 1 parâmetro.',
            {
              id: 'pay_pr_044',
              label: 'Enviar 1 Evento Nekoma (Comprar 1 + +3 parâmetro)',
              requiresHandCards: 1,
              requiresHandFilter: { school: 'Nekoma', cardType: 'Event', label: 'Evento Nekoma' },
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'event-area',
                  filter: { school: 'Nekoma', cardType: 'Event', label: 'Evento Nekoma' },
                  promptTitle: `${card.name} — Enviar 1 Evento Nekoma`,
                },
                { type: 'DRAW_CARDS', count: 1 },
                {
                  type: 'CHOOSE_OPTION',
                  promptTitle: `${card.name} — Escolher Parâmetro (+3)`,
                  promptDescription: 'Escolha qual parâmetro recebe +3:',
                  options: enParamOpts(card, 3),
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Envia 1 Evento Nekoma → Comprar 1 + +3 parâmetro escolhido',
      };

    case 'HV-PR-046-EN': // Satori Tendo [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          optChoice(
            card,
            'Descartar 1 Shiratorizawa?',
            '+3 BLK (+2 BLK extra se a mão do oponente tiver ≤ 2 cartas).',
            {
              id: 'discard_pr_046',
              label: 'Descartar 1 Shiratorizawa (+3 BLK / +5 se mão opp ≤ 2)',
              requiresHandCards: 1,
              requiresHandFilter: fSchool('Shiratorizawa'),
              actions: [
                {
                  type: 'SELECT_FROM_HAND',
                  minPick: 1,
                  maxPick: 1,
                  destination: 'drop',
                  filter: fSchool('Shiratorizawa'),
                  promptTitle: `${card.name} — Descartar 1 Shiratorizawa`,
                },
                { type: 'MODIFY_POWER', stat: 'block', amount: 3, note: card.name },
                {
                  type: 'IF_OPP_HAND_ACTIONS',
                  maxOppHand: 2,
                  actions: [{ type: 'MODIFY_POWER', stat: 'block', amount: 2, note: card.name }],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: 'Descarta 1 Shiratorizawa → +3 BLK (+2 extra se mão opp ≤ 2)',
      };

    case 'HV-PR-048-EN': // Osamu Miya [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          optChoice(
            card,
            'Pagar 2 Guts?',
            'Se houver ≥ 6 Inarizaki com nomes diferentes no Descarte: +3 ATK.',
            {
              id: 'pay_pr_048',
              label: 'Pagar 2 Guts (6+ Inarizaki Drop → +3 ATK)',
              requiresGuts: { count: 2 },
              actions: [
                { type: 'PAY_GUTS', count: 2 },
                {
                  type: 'IF_DROP_DISTINCT_CHARS',
                  school: 'Inarizaki',
                  minDistinct: 6,
                  actions: [{ type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name }],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts + 6+ Inarizaki Drop → +3 ATK',
      };

    case 'HV-PR-049-EN': // Aran Ojiro [Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          optChoice(
            card,
            'Pagar 2 Guts?',
            '+3 RCV; se a Ofensiva de Saque do oponente for ≤ 2, recupera até 1 Character Inarizaki do Descarte.',
            {
              id: 'pay_pr_049',
              label: 'Pagar 2 Guts (+3 RCV + Character Inarizaki se Saque ≤ 2)',
              requiresGuts: { count: 2 },
              actions: [
                { type: 'PAY_GUTS', count: 2 },
                { type: 'MODIFY_POWER', stat: 'receive', amount: 3, note: card.name },
                {
                  type: 'IF_INCOMING_OFFENSE_ACTIONS',
                  maxOffense: 2,
                  actions: [
                    {
                      type: 'SELECT_FROM_DROP',
                      minPick: 0,
                      maxPick: 1,
                      destination: 'hand',
                      filter: fSchoolChar('Inarizaki'),
                      promptTitle: `${card.name} — Recuperar Character Inarizaki`,
                    },
                  ],
                },
              ],
            }
          ),
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → +3 RCV (+ Character Inarizaki do Descarte se Saque ≤ 2)',
      };

    case 'HV-PR-050-EN': // TADASHI!! [Serve][Draw][Turn 1]
      return {
        triggers: ['ON_PLAY', 'ON_SERVE'],
        oncePerTurnKey: 'HV-PR-050-EN',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_PHASE_ACTIONS',
            phases: ['SERVE'],
            actions: [
              {
                type: 'IF_ZONE_CHAR_NAME',
                zones: ['serve'],
                names: ['Tadashi Yamaguchi'],
                actions: [
                  { type: 'DRAW_CARDS', count: 1 },
                  { type: 'SET_STAT_VALUE', stat: 'serve', value: 6, note: card.name },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Turn 1] Compra 1 (+ Serve Yamaguchi → Compra +1 e Serve Point = 6)',
      };

    case 'HV-PR-051-EN': // JUST DO IT LIKE USUAL. LET ME FIGHT MY OWN BATTLES. [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'SET_TURN_FLAGS', opponentNextOffenseProtected: true },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack'],
            names: ['Hajime Iwaizumi'],
            actions: [
              optChoice(
                card,
                'Pagar 2 Guts (Ataque)?',
                'Hajime Iwaizumi no Ataque: pague 2 Guts da Área de Ataque para +2 ATK.',
                {
                  id: 'pay_pr_051',
                  label: 'Pagar 2 Guts do Ataque (+2 ATK)',
                  requiresGuts: { count: 2, zones: ['attack'] },
                  actions: [
                    { type: 'PAY_GUTS', count: 2, zones: ['attack'] },
                    { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                  ],
                }
              ),
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + protege Ofensiva (+ Iwaizumi + 2 Guts Atk → +2 ATK)',
      };

    case 'HV-PR-052-EN': // HOW'S THAT LINE GO AGAIN?... [Block]
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK'],
        actions: [
          {
            type: 'IF_ALL_CHARS_SCHOOL',
            school: 'Shiratorizawa',
            actions: [{ type: 'DRAW_CARDS', count: 1 }],
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['block0', 'block1', 'block2'],
            names: ['Satori Tendo'],
            actions: [
              { type: 'MODIFY_POWER', stat: 'block', amount: 1, note: card.name },
              {
                type: 'IF_OPP_HAND_ACTIONS',
                maxOppHand: 2,
                actions: [{ type: 'SET_STUFFED', power: 8 }],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '(Tudo Shiratorizawa → Compra 1) + Tendo +1 BLK (+ mão opp ≤ 2 → Stuffed 8)',
      };

    default:
      return null;
  }
}
