import type { Card } from '../types/card.js';
import type { ChoiceOptionDef, ParsedSkillResult } from '../types/effects.js';

function paramOptions(card: Card, amount: number): ChoiceOptionDef[] {
  return [
    {
      id: `p_srv_${amount}`,
      label: `Saque (+${amount} SRV)`,
      actions: [{ type: 'MODIFY_POWER', stat: 'serve', amount, note: card.name }],
    },
    {
      id: `p_rcv_${amount}`,
      label: `Recepção (+${amount} RCV)`,
      actions: [{ type: 'MODIFY_POWER', stat: 'receive', amount, note: card.name }],
    },
    {
      id: `p_set_${amount}`,
      label: `Levantamento (+${amount} SET)`,
      actions: [{ type: 'MODIFY_POWER', stat: 'toss', amount, note: card.name }],
    },
    {
      id: `p_atk_${amount}`,
      label: `Ataque (+${amount} ATK)`,
      actions: [{ type: 'MODIFY_POWER', stat: 'attack', amount, note: card.name }],
    },
    {
      id: `p_blk_${amount}`,
      label: `Bloqueio (+${amount} BLK)`,
      actions: [{ type: 'MODIFY_POWER', stat: 'block', amount, note: card.name }],
    },
  ];
}

export function lookupJpP04CardSkill(
  lookupKey: string,
  card: Card
): ParsedSkillResult | null {
  switch (lookupKey) {
    // =========================================================================
    // HV-P04 (Talent and Sense) — 78 unique skills (001–101)
    // =========================================================================

    case 'HV-P04-001': // Shoyo Hinata [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: {
          requireAllCharactersSchool: 'Karasuno',
          requireEnteredBySkill: true,
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 2 Karasuno da mão?`,
            promptDescription:
              'Se entrou por skill de "Tobio Kageyama", descarte 2 Karasuno da mão: +3 ATK e -3 BLK ao Center Blocker adversário no próximo turno.',
            options: [
              {
                id: 'drop2_hinata',
                label: 'Descartar 2 Karasuno (+3 ATK + -3 Center Blocker adv.)',
                requiresHandCards: 2,
                requiresHandFilter: { school: 'Karasuno', label: 'Karasuno' },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 2,
                    maxPick: 2,
                    destination: 'drop',
                    filter: { school: 'Karasuno', label: 'Karasuno' },
                    promptTitle: `${card.name} — Descartar 2 Karasuno`,
                  },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                  { type: 'SET_TURN_FLAGS', opponentNextCenterBlockerPenalty: 3 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'All Karasuno + skill Kageyama: Drop 2 mão → +3 ATK e -3 Center Blocker adv.',
      };

    case 'HV-P04-002': // Tobio Kageyama (reactive in Set when Hinata enters Attack from hand)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Combo com Shoyo Hinata?`,
            promptDescription:
              'Pague 2 Guts do Levantamento e 2 Guts do Ataque: compre 1 e entre "Shoyo Hinata" do Descarte no Ataque (+2 ATK).',
            options: [
              {
                id: 'kageyama_hinata_drop',
                label: 'Pagar 2 Guts SET + 2 Guts ATK (Comprar 1 + Hinata do Descarte +2 ATK)',
                requiresMultiZoneGuts: [
                  { zone: 'toss', count: 2 },
                  { zone: 'attack', count: 2 },
                ],
                actions: [
                  {
                    type: 'PAY_GUTS_MULTI_ZONE',
                    perZone: [
                      { zone: 'toss', count: 2 },
                      { zone: 'attack', count: 2 },
                    ],
                  },
                  { type: 'DRAW_CARDS', count: 1 },
                  {
                    type: 'PLAY_CHAR_FROM_DROP_TO_ZONE',
                    zone: 'attack',
                    filter: { names: ['Shoyo Hinata'], label: 'Shoyo Hinata' },
                    statBuff: { stat: 'attack', amount: 2 },
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set ao Hinata entrar ATK: 2+2 Guts → Compra 1 + Hinata Descarte (+2 ATK)',
      };

    case 'HV-P04-004': // Tadashi Yamaguchi [On Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [{ type: 'SET_TURN_FLAGS', opponentNextLiberoReceivePenalty: 1 }],
        hasUnmappedLogic: false,
        summary: 'Próximo turno: Li Receive adversário recebe -1 RCV',
      };

    case 'HV-P04-005': // Yu Nishinoya [On Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        condition: {
          requireEnteredOnSchoolPos: { school: 'Karasuno', position: 'S' },
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (+3 SET)?`,
            promptDescription:
              'Entrou sobre Karasuno (S): pague 2 Guts do Levantamento para +3 SET.',
            options: [
              {
                id: 'pay2_noya_set',
                label: 'Pagar 2 Guts (+3 SET)',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 3, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Sobre Karasuno S: 2 Guts → +3 SET',
      };

    case 'HV-P04-006': // Ryunosuke Tanaka [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireOpponentHasCourtYear: '2nd Year' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (+3 ATK)?`,
            promptDescription:
              'Oponente tem personagem 2nd Year em quadra: pague 2 Guts do Ataque para +3 ATK.',
            options: [
              {
                id: 'pay2_tanaka',
                label: 'Pagar 2 Guts (+3 ATK)',
                requiresGuts: { count: 2, zones: ['attack'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['attack'] },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Se oponente tem 2nd Year em quadra: 2 Guts → +3 ATK',
      };

    case 'HV-P04-007': // Chikara Ennoshita [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (Soma BLK → RCV)?`,
            promptDescription:
              'Pague 3 Guts: se todos forem Karasuno de nomes distintos, +RCV igual à soma dos Block Points.',
            options: [
              {
                id: 'pay3_ennoshita',
                label: 'Pagar 3 Guts (+soma BLK de 3 Karasuno distintos)',
                requiresGuts: { count: 3, zones: ['receive'] },
                actions: [
                  {
                    type: 'PAY_GUTS_DISTINCT_BONUS',
                    count: 3,
                    zones: ['receive'],
                    filter: { school: 'Karasuno', label: 'Karasuno' },
                    mode: 'sum_block_to_receive',
                    stat: 'receive',
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts: se 3 Karasuno de nomes distintos → +soma BLK em RCV',
      };

    case 'HV-P04-009': // Daichi Sawamura [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 2 Karasuno da mão?`,
            promptDescription:
              'Descarte 2 Karasuno da mão: compre 1, +2 RCV (+1 RCV e [A-Pass (1)] se ≥ 8 nomes distintos de Karasuno no Descarte).',
            options: [
              {
                id: 'drop2_daichi',
                label: 'Descartar 2 Karasuno (Comprar 1 + +2 RCV + bônus ≥8)',
                requiresHandCards: 2,
                requiresHandFilter: { school: 'Karasuno', label: 'Karasuno' },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 2,
                    maxPick: 2,
                    destination: 'drop',
                    filter: { school: 'Karasuno', label: 'Karasuno' },
                    promptTitle: `${card.name} — Descartar 2 Karasuno`,
                  },
                  { type: 'DRAW_CARDS', count: 1 },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                  {
                    type: 'IF_DROP_DISTINCT_CHARS',
                    school: 'Karasuno',
                    minDistinct: 8,
                    actions: [
                      { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
                      { type: 'SET_TURN_FLAGS', tossCharEnterBonus: 1 },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 2 Karasuno → Compra 1 + +2 RCV (≥8 distintos Descarte: +1 RCV + A-Pass 1)',
      };

    case 'HV-P04-011': // Koshi Sugawara (reactive in Set -> Synchronized Attack <Karasuno> (3))
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — [Synchronized Attack <Karasuno> (3)]?`,
            promptDescription:
              'Pague até 3 Guts Karasuno (exceto Sugawara) de nomes distintos na quadra para dar +X ATK.',
            options: [
              {
                id: 'sync_atk_karasuno',
                label: 'Ativar Synchronized Attack <Karasuno> (3)',
                actions: [
                  {
                    type: 'SYNCHRONIZED_ATTACK',
                    school: 'Karasuno',
                    excludeName: 'Koshi Sugawara',
                    maxPay: 3,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set (≤5 Eventos, Karasuno não-Li entra ATK): Synchronized Attack <Karasuno> (3)',
      };

    case 'HV-P04-013': // Asahi Azumane [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Karasuno da mão?`,
            promptDescription:
              'Descarte 1 Karasuno da mão: +2 ATK (e anula skill do Center Blocker adv. se ≥ 8 Karasuno distintos no Descarte).',
            options: [
              {
                id: 'drop1_asahi',
                label: 'Descartar 1 Karasuno (+2 ATK + silencia Center Blocker se ≥8)',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Karasuno', label: 'Karasuno' },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Karasuno', label: 'Karasuno' },
                    promptTitle: `${card.name} — Descartar 1 Karasuno`,
                  },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                  {
                    type: 'IF_DROP_DISTINCT_CHARS',
                    school: 'Karasuno',
                    minDistinct: 8,
                    actions: [
                      { type: 'SET_TURN_FLAGS', opponentNextSilenceCenterBlocker: true },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 1 Karasuno → +2 ATK (≥8 distintos Descarte: silencia Center Blocker adv.)',
      };

    case 'HV-P04-014': // Yui Michimiya [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Karasuno (Daichi dos Guts)?`,
            promptDescription:
              'Descarte 1 Karasuno da mão: entre até 1 "Daichi Sawamura" dos Guts da Recepção (+1 RCV).',
            options: [
              {
                id: 'drop1_michimiya',
                label: 'Descartar 1 Karasuno (Entrar Daichi dos Guts +1 RCV)',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Karasuno', label: 'Karasuno' },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Karasuno', label: 'Karasuno' },
                    promptTitle: `${card.name} — Descartar 1 Karasuno`,
                  },
                  {
                    type: 'ENTER_GUTS_CHAR_TO_ZONE',
                    zone: 'receive',
                    name: 'Daichi Sawamura',
                    statBuff: { stat: 'receive', amount: 1 },
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 1 Karasuno → Daichi Sawamura dos Guts entra RCV (+1 RCV)',
      };

    case 'HV-P04-016': // Toru Oikawa (reactive in Set when orig ATK 3 enters from hand)
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireAllCharactersSchool: 'Aoba Johsai' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (Entrar Iwaizumi ATK 4)?`,
            promptDescription:
              'Pague 2 Guts do Levantamento: entre até 1 "Hajime Iwaizumi" dos seus Guts no Ataque com ATK 4.',
            options: [
              {
                id: 'pay2_oikawa_iwa',
                label: 'Pagar 2 Guts SET (Entrar Hajime Iwaizumi ATK 4)',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  {
                    type: 'ENTER_GUTS_CHAR_TO_ZONE',
                    zone: 'attack',
                    name: 'Hajime Iwaizumi',
                    fromAnyZone: true,
                    statOverride: { stat: 'attack', value: 4 },
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set ao orig ATK 3 entrar: 2 Guts → Iwaizumi dos Guts entra ATK (ATK=4)',
      };

    case 'HV-P04-018': // Toru Oikawa [On Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (+1 SRV + discard adv.)?`,
            promptDescription:
              'Pague 2 Guts do Saque: +1 SRV e se oponente tiver 4+ cartas na mão, ele descarta 1.',
            options: [
              {
                id: 'pay2_oikawa_srv',
                label: 'Pagar 2 Guts (+1 SRV + oponente descarta 1 se ≥4)',
                requiresGuts: { count: 2, zones: ['serve'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['serve'] },
                  { type: 'MODIFY_POWER', stat: 'serve', amount: 1, note: card.name },
                  { type: 'OPPONENT_DISCARD_HAND', minOppHand: 4, count: 1 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → +1 SRV + oponente descarta 1 se mão ≥ 4',
      };

    case 'HV-P04-020': // Hajime Iwaizumi [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (+4 ATK)?`,
            promptDescription:
              'Pague 3 Guts: +4 ATK; se ATK ≥ 8, oponente só pode usar 1 Bloqueador e perde skills [Receive Phase][Hand].',
            options: [
              {
                id: 'pay3_iwa_atk',
                label: 'Pagar 3 Guts (+4 ATK + trava Bloqueio/Hand se ATK ≥ 8)',
                requiresGuts: { count: 3, zones: ['attack'] },
                actions: [
                  { type: 'PAY_GUTS', count: 3, zones: ['attack'] },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 4, note: card.name },
                  {
                    type: 'IF_CURRENT_POWER_AT_LEAST',
                    stat: 'attack',
                    minPower: 8,
                    actions: [
                      { type: 'SET_OPPONENT_MAX_BLOCKERS', maxBlockers: 1 },
                      { type: 'SET_TURN_FLAGS', opponentNextSilenceHandReceive: true },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → +4 ATK (ATK ≥ 8: máx 1 Bloqueador + anula [Receive][Hand] adv.)',
      };

    case 'HV-P04-021': // Hajime Iwaizumi (reactive in rallyMachine when Aoba Johsai enters on top in Attack)
      return {
        triggers: ['ON_ATTACK'],
        actions: [{ type: 'SET_TURN_FLAGS' }],
        hasUnmappedLogic: false,
        summary: 'Passivo: Aoba Johsai sobre este Atacante não tem parâmetros reduzidos',
      };

    case 'HV-P04-022': // Yutaro Kindaichi (reactive in Block when orig ATK 3 enters from hand)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Mover para Ataque (+3 ATK)?`,
            promptDescription:
              'Descarte 1 Aoba Johsai da mão: entre este personagem do Bloqueio no Ataque com +3 ATK.',
            options: [
              {
                id: 'drop1_kindaichi_atk',
                label: 'Descartar 1 Aoba Johsai (Mover BLK→ATK +3 ATK)',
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
                  },
                  { type: 'BACK_ATTACK', fromZone: 'block0', attackBonus: 3 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'BLK ao orig ATK 3 entrar: Drop 1 Aoba Johsai → move BLK→ATK (+3 ATK)',
      };

    case 'HV-P04-023': // Issei Matsukawa [On Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Colocar Evento Aoba Johsai na Event Area?`,
            promptDescription:
              'Coloque 1 Evento Aoba Johsai da mão na Área de Eventos: compre 1 carta e +3 BLK.',
            options: [
              {
                id: 'ev_matsukawa_blk',
                label: 'Colocar 1 Evento Aoba Johsai (Comprar 1 + +3 BLK)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  school: 'Aoba Johsai',
                  cardType: 'Event',
                  label: 'Evento Aoba Johsai',
                },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'event-area',
                    filter: {
                      school: 'Aoba Johsai',
                      cardType: 'Event',
                      label: 'Evento Aoba Johsai',
                    },
                    promptTitle: `${card.name} — Colocar Evento Aoba Johsai`,
                  },
                  { type: 'DRAW_CARDS', count: 1 },
                  { type: 'MODIFY_POWER', stat: 'block', amount: 3, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Colocar 1 Evento Aoba Johsai da mão → Compra 1 + +3 BLK',
      };

    case 'HV-P04-025': // Takahiro Hanamaki [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { requireAllCharactersSchool: 'Aoba Johsai' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (+3 RCV + A-Pass 1)?`,
            promptDescription:
              'Todos Aoba Johsai: pague 3 Guts da Recepção para +3 RCV e [A-Pass (1)].',
            options: [
              {
                id: 'pay3_hanamaki',
                label: 'Pagar 3 Guts (+3 RCV + A-Pass 1)',
                requiresGuts: { count: 3, zones: ['receive'] },
                actions: [
                  { type: 'PAY_GUTS', count: 3, zones: ['receive'] },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 3, note: card.name },
                  { type: 'SET_TURN_FLAGS', tossCharEnterBonus: 1 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'All Aoba Johsai: 3 Guts → +3 RCV + [A-Pass (1)]',
      };

    case 'HV-P04-028': // Shigeru Yahaba (reactive in Set when Kentaro Kyotani enters Attack)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Combo com Kyotani (+2 SET + Comprar 1)?`,
            promptDescription:
              'Pague 2 Guts do Levantamento: compre 1 carta e +2 SET.',
            options: [
              {
                id: 'pay2_yahaba',
                label: 'Pagar 2 Guts SET (Comprar 1 + +2 SET)',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  { type: 'DRAW_CARDS', count: 1 },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set ao Kyotani entrar ATK: 2 Guts → Compra 1 + +2 SET',
      };

    case 'HV-P04-030': // Kentaro Kyotani [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireTossNames: ['Shigeru Yahaba'] },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 + Pagar 2 Guts (+4 ATK)?`,
            promptDescription:
              'Levantador "Shigeru Yahaba": descarte 1 Aoba Johsai da mão e pague 2 Guts do Ataque para +4 ATK.',
            options: [
              {
                id: 'kyotani_atk4',
                label: 'Descartar 1 Aoba Johsai + 2 Guts (+4 ATK)',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Aoba Johsai', label: 'Aoba Johsai' },
                requiresGuts: { count: 2, zones: ['attack'] },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Aoba Johsai', label: 'Aoba Johsai' },
                    promptTitle: `${card.name} — Descartar 1 Aoba Johsai`,
                  },
                  { type: 'PAY_GUTS', count: 2, zones: ['attack'] },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 4, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set Yahaba: Drop 1 Aoba Johsai + 2 Guts → +4 ATK',
      };

    case 'HV-P04-031': // Kaneo Yuda [Draw Phase][Hand][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-P04-031',
        actions: [
          {
            type: 'CONDITIONAL_OPP_EVENT_MODIFIER',
            phaseTags: ['block', 'draw', 'receive'],
            minCount: 5,
            actions: [
              {
                type: 'SELECT_FROM_EVENT_AREA',
                minPick: 0,
                maxPick: 1,
                destination: 'hand',
                filter: { school: 'Aoba Johsai', label: 'Aoba Johsai' },
                promptTitle: `${card.name} — Recuperar Aoba Johsai da Event Area`,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Draw][Hand] 1x/turno: Se adv. tem ≥5 Ev [Block/Draw/Receive], pega 1 Aoba Johsai Ev',
      };

    case 'HV-P04-032': // Yudai Hyakuzawa [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireAllCharactersSchool: 'Kakugawa' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (BLK + ATK)?`,
            promptDescription:
              'Pague 3 Guts totais do Bloqueio + Ataque: +5 ATK (+2 ATK extra se todos pagos forem "Yudai Hyakuzawa" sem skill).',
            options: [
              {
                id: 'pay3_hyakuzawa',
                label: 'Pagar 3 Guts BLK/ATK (+5 ATK, ou +7 se todos Hyakuzawa vanilla)',
                requiresGuts: { count: 3, zones: ['attack', 'block0', 'block1', 'block2'] },
                actions: [
                  {
                    type: 'PAY_GUTS_DISTINCT_BONUS',
                    count: 3,
                    zones: ['attack', 'block0', 'block1', 'block2'],
                    filter: { label: 'Qualquer carta' },
                    mode: 'fixed_plus_no_ability_bonus',
                    stat: 'attack',
                    baseAmount: 5,
                    bonusAmount: 2,
                    bonusFilter: {
                      names: ['Yudai Hyakuzawa'],
                      noAbility: true,
                      label: 'Yudai Hyakuzawa sem habilidade',
                    },
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'All Kakugawa: 3 Guts BLK/ATK → +5 ATK (+2 se todos Hyakuzawa vanilla)',
      };

    case 'HV-P04-034': // Yuzuru Komaki (reactive in Set when Hyakuzawa enters Block or Attack)
      return {
        triggers: ['ON_ATTACK', 'ON_BLOCK'],
        condition: { requireAllCharactersSchool: 'Kakugawa' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (+2 Parâmetro para Hyakuzawa)?`,
            promptDescription:
              'Pague 2 Guts do Levantamento para dar +2 em 1 parâmetro de Yudai Hyakuzawa.',
            options: [
              {
                id: 'pay2_komaki',
                label: 'Pagar 2 Guts SET (+2 Parâmetro)',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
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
        summary: 'Set ao Hyakuzawa entrar BLK/ATK (All Kakugawa): 2 Guts → +2 Parâmetro',
      };

    case 'HV-P04-037': // Eiji Makado [On Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Kakugawa (Deflection 2 + Hyakuzawa)?`,
            promptDescription:
              'Descarte 1 Kakugawa da mão: recupere até 1 "Yudai Hyakuzawa" do Descarte e [Deflection (2)]. Impede Hyakuzawa na Recepção neste turno.',
            options: [
              {
                id: 'drop1_makado',
                label: 'Descartar 1 Kakugawa (Recuperar Hyakuzawa + Deflection 2)',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Kakugawa', label: 'Kakugawa' },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Kakugawa', label: 'Kakugawa' },
                    promptTitle: `${card.name} — Descartar 1 Kakugawa`,
                  },
                  {
                    type: 'SELECT_FROM_DROP',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'hand',
                    filter: { names: ['Yudai Hyakuzawa'], label: 'Yudai Hyakuzawa' },
                    promptTitle: `${card.name} — Recuperar Yudai Hyakuzawa`,
                  },
                  { type: 'DEFLECTION', amount: 2 },
                  { type: 'SET_TURN_FLAGS', banReceiveCharName: 'Yudai Hyakuzawa' },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 1 Kakugawa → Hyakuzawa Descarte + [Deflection (2)] + trava Hyakuzawa RCV',
      };

    case 'HV-P04-038': // Yoshiaki Nurukawa (reactive in Receive when Hyakuzawa enters Block)
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Entrar como Side Blocker (+2 BLK)?`,
            promptDescription:
              'Pague 2 Guts da Recepção: entre este personagem como Side Blocker e dê +2 BLK a Yudai Hyakuzawa.',
            options: [
              {
                id: 'pay2_nurukawa_side',
                label: 'Pagar 2 Guts RCV (Side Blocker + +2 BLK)',
                requiresGuts: { count: 2, zones: ['receive'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['receive'] },
                  {
                    type: 'MOVE_ATTACKER_TO_SIDE_BLOCKER',
                    cardName: 'Yoshiaki Nurukawa',
                  },
                  { type: 'MODIFY_POWER', stat: 'block', amount: 2, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'RCV ao Hyakuzawa entrar BLK: 2 Guts → entra Side Blocker + +2 BLK',
      };

    case 'HV-P04-039': // Yuji Terushima [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar até 3 do topo do baralho?`,
            promptDescription:
              'Descarte 3 do topo: 1+ Evento (+2 ATK), 2+ (+2 extra = +4), 3 Eventos (+4 extra = +8 ATK).',
            options: [
              {
                id: 'mill3_terushima',
                label: 'Descartar 3 do topo (+2 / +4 / +8 ATK por Eventos)',
                actions: [
                  {
                    type: 'MILL_COUNT_EVENTS',
                    count: 3,
                    tiers: [
                      {
                        minEvents: 1,
                        actions: [
                          { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                        ],
                      },
                      {
                        minEvents: 2,
                        actions: [
                          { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                        ],
                      },
                      {
                        minEvents: 3,
                        actions: [
                          { type: 'MODIFY_POWER', stat: 'attack', amount: 4, note: card.name },
                        ],
                      },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não descartar (0 cartas)', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop até 3 topo → 1+ Ev: +2 ATK, 2+ Ev: +4 ATK, 3 Ev: +8 ATK',
      };

    case 'HV-P04-041': // Kazuma Bobata [On Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: { minOpponentOffense: 4 },
        actions: [{ type: 'DEFLECTION', amount: 2 }],
        hasUnmappedLogic: false,
        summary: 'Ofensiva adv. ≥ 4: [Deflection (2)]',
      };

    case 'HV-P04-043': // Katsumichi Higashiyama [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar até 3 do topo (Feint)?`,
            promptDescription:
              'Descarte 3 do topo: 1 Evento → [Feint (4)]; 2+ Eventos → [Feint (7)].',
            options: [
              {
                id: 'mill3_higashiyama',
                label: 'Descartar 3 do topo (1 Ev: Feint 4 / 2+ Ev: Feint 7)',
                actions: [
                  {
                    type: 'MILL_COUNT_EVENTS',
                    count: 3,
                    tiers: [
                      {
                        minEvents: 1,
                        exactEvents: 1,
                        actions: [{ type: 'SET_FEINT', power: 4 }],
                      },
                      {
                        minEvents: 2,
                        actions: [{ type: 'SET_FEINT', power: 7 }],
                      },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não descartar (0 cartas)', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop até 3 topo → 1 Ev: [Feint (4)], 2+ Ev: [Feint (7)]',
      };

    case 'HV-P04-044': // Rintaro Numajiri [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts de RCV + SET + ATK?`,
            promptDescription:
              'Pague 2 Guts cada de Recepção, Levantamento e Ataque: +2 RCV e recupere 1 Evento Johzenji (Event Area ou Descarte) → descarte 1 da mão.',
            options: [
              {
                id: 'numajiri_from_ev',
                label: 'Pagar 2+2+2 Guts (+2 RCV + Evento Johzenji da Event Area)',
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
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                  {
                    type: 'SELECT_FROM_EVENT_AREA',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'hand',
                    filter: {
                      school: 'Johzenji',
                      cardType: 'Event',
                      label: 'Evento Johzenji',
                    },
                    promptTitle: `${card.name} — Pegar Evento Johzenji`,
                    onSelectedActions: [
                      {
                        type: 'SELECT_FROM_HAND',
                        minPick: 1,
                        maxPick: 1,
                        destination: 'drop',
                        promptTitle: `${card.name} — Descartar 1 carta da mão`,
                      },
                    ],
                  },
                ],
              },
              {
                id: 'numajiri_from_drop',
                label: 'Pagar 2+2+2 Guts (+2 RCV + Evento Johzenji do Descarte)',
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
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                  {
                    type: 'SELECT_DISTINCT_FROM_DROP',
                    count: 1,
                    destination: 'hand',
                    filter: {
                      school: 'Johzenji',
                      cardType: 'Event',
                      label: 'Evento Johzenji',
                    },
                    onSelectedActions: [
                      {
                        type: 'SELECT_FROM_HAND',
                        minPick: 1,
                        maxPick: 1,
                        destination: 'drop',
                        promptTitle: `${card.name} — Descartar 1 carta da mão`,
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
        summary: '2+2+2 Guts → +2 RCV + 1 Evento Johzenji (Ev/Descarte) → drop 1 mão',
      };

    case 'HV-P04-045': // Arata Tsuchiyu [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar até 3 do topo?`,
            promptDescription:
              'Descarte 3 do topo: 1+ Evento → +2 RCV; 2+ Eventos → compre 1 carta.',
            options: [
              {
                id: 'mill3_tsuchiyu',
                label: 'Descartar 3 do topo (1+ Ev: +2 RCV / 2+ Ev: Compra 1)',
                actions: [
                  {
                    type: 'MILL_COUNT_EVENTS',
                    count: 3,
                    tiers: [
                      {
                        minEvents: 1,
                        actions: [
                          { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                        ],
                      },
                      {
                        minEvents: 2,
                        actions: [{ type: 'DRAW_CARDS', count: 1 }],
                      },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não descartar (0 cartas)', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop até 3 topo → 1+ Ev: +2 RCV, 2+ Ev: Compra 1',
      };

    case 'HV-P04-046': // Takeru Nakashima [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (+1 ATK + Block Out 2)?`,
            promptDescription:
              'Pague 3 Guts: +1 ATK e [Block Out (2)]. Se todos forem Wakutani Minami, compre 1 e recupere "To the Former Little Giant" da Event Area.',
            options: [
              {
                id: 'pay3_nakashima',
                label: 'Pagar 3 Guts (+1 ATK + Block Out 2 + bônus Wakutani)',
                requiresGuts: { count: 3, zones: ['attack'] },
                actions: [
                  { type: 'PAY_GUTS', count: 3, zones: ['attack'] },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                  { type: 'SET_TURN_FLAGS', opponentNextBlockOutMaxOrigBlock: 2 },
                  {
                    type: 'IF_ALL_CHARS_SCHOOL',
                    school: 'Wakutani',
                    actions: [
                      { type: 'DRAW_CARDS', count: 1 },
                      {
                        type: 'SELECT_FROM_EVENT_AREA',
                        minPick: 0,
                        maxPick: 1,
                        destination: 'hand',
                        filter: {
                          names: ['To the Former "Little Giant"'],
                          label: 'To the Former "Little Giant"',
                        },
                        promptTitle: `${card.name} — Recuperar To the Former "Little Giant"`,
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
        summary: '3 Guts → +1 ATK + [Block Out (2)] + Compra 1 + recupera Evento Wakutani',
      };

    case 'HV-P04-048': // Shunki Kawatabi (reactive in rallyMachine when Wakutani enters on top)
      return {
        triggers: ['ON_ATTACK'],
        actions: [{ type: 'SET_TURN_FLAGS' }],
        hasUnmappedLogic: false,
        summary: 'Passivo: Wakutani sobre este Atacante → compra 1 quando Bloqueador BLK≥3 entra',
      };

    case 'HV-P04-049': // Yuki Shiroishi [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (+2 RCV)?`,
            promptDescription: 'Pague 3 Guts da Recepção para +2 RCV.',
            options: [
              {
                id: 'pay3_shiroishi',
                label: 'Pagar 3 Guts (+2 RCV)',
                requiresGuts: { count: 3, zones: ['receive'] },
                actions: [
                  { type: 'PAY_GUTS', count: 3, zones: ['receive'] },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → +2 RCV',
      };

    case 'HV-P04-050': // Kazumasa Hanayama [On Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (+1 SET + recuperar Wakutani)?`,
            promptDescription:
              'Pague 3 Guts do Levantamento: +1 SET e recupere até 1 Character Wakutani Minami do Descarte.',
            options: [
              {
                id: 'pay3_hanayama',
                label: 'Pagar 3 Guts (+1 SET + Character Wakutani do Descarte)',
                requiresGuts: { count: 3, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 3, zones: ['toss'] },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
                  {
                    type: 'SELECT_FROM_DROP',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'hand',
                    filter: {
                      school: 'Wakutani',
                      cardType: 'Character',
                      label: 'Character Wakutani Minami',
                    },
                    promptTitle: `${card.name} — Recuperar Character Wakutani`,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts → +1 SET + recupera 1 Character Wakutani do Descarte',
      };

    case 'HV-P04-051': // Teppei Naruko [On Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: { minOpponentOffense: 4 },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 do topo (Deflection 3)?`,
            promptDescription:
              'Ofensiva adv. ≥ 4: descarte 1 do topo do baralho; se for Wakutani Minami, [Deflection (3)].',
            options: [
              {
                id: 'mill1_naruko',
                label: 'Descartar 1 do topo ([Deflection (3)] se Wakutani)',
                requiresDeckCards: 1,
                actions: [
                  {
                    type: 'MILL_TOP_DECK',
                    count: 1,
                    isCost: true,
                    matchAllFilter: { school: 'Wakutani', label: 'Wakutani Minami' },
                    onAllMatchedActions: [{ type: 'DEFLECTION', amount: 3 }],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Ofensiva ≥ 4: Custo drop 1 topo → se Wakutani, [Deflection (3)]',
      };

    case 'HV-P04-053': // Tetsuro Kuroo [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (+3 ATK se Yaku + Kai)?`,
            promptDescription:
              'Pague 2 Guts: se seu Recebedor for "Morisuke Yaku" e Levantador for "Nobuyuki Kai", +3 ATK.',
            options: [
              {
                id: 'pay2_kuroo_3rd',
                label: 'Pagar 2 Guts (+3 ATK com Yaku + Kai)',
                requiresGuts: { count: 2, zones: ['attack'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['attack'] },
                  {
                    type: 'IF_RECEIVE_AND_TOSS_NAMES',
                    receiveName: 'Morisuke Yaku',
                    tossName: 'Nobuyuki Kai',
                    actions: [
                      { type: 'MODIFY_POWER', stat: 'attack', amount: 3, note: card.name },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts: se RCV Yaku e SET Kai → +3 ATK',
      };

    case 'HV-P04-054': // Morisuke Yaku [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: { maxOpponentOffense: 3 },
        actions: [{ type: 'SET_TURN_FLAGS', tossCharEnterBonus: 1 }],
        hasUnmappedLogic: false,
        summary: 'Ofensiva adv. ≤ 3: [A-Pass (1)]',
      };

    case 'HV-P04-055': // Morisuke Yaku [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (+1 RCV + Top 3)?`,
            promptDescription:
              'Pague 2 Guts: +1 RCV e olhe 3 do topo procurando "Tetsuro Kuroo" ou "Nobuyuki Kai".',
            options: [
              {
                id: 'pay2_yaku_top3',
                label: 'Pagar 2 Guts (+1 RCV + Top 3 Kuroo/Kai)',
                requiresGuts: { count: 2, zones: ['receive'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['receive'] },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
                  {
                    type: 'SEARCH_TOP_DECK',
                    lookCount: 3,
                    minPick: 0,
                    maxPick: 1,
                    filter: {
                      names: ['Tetsuro Kuroo', 'Nobuyuki Kai'],
                      label: 'Tetsuro Kuroo / Nobuyuki Kai',
                    },
                    restDestination: 'bottom',
                    promptTitle: `${card.name} — Topo 3 (Kuroo ou Kai)`,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → +1 RCV + olha Top 3 (Kuroo ou Kai)',
      };

    case 'HV-P04-056': // Nobuyuki Kai (reactive in Set when Kuroo enters Attack)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Combo com Kuroo (Comprar 2, devolver 1, +1 SET)?`,
            promptDescription:
              'Pague 2 Guts do Levantamento: compre 2, coloque 1 da mão no fundo do baralho e +1 SET.',
            options: [
              {
                id: 'pay2_kai_set',
                label: 'Pagar 2 Guts SET (Comprar 2, fundo 1, +1 SET)',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  { type: 'DRAW_CARDS', count: 2 },
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'deck-bottom',
                    promptTitle: `${card.name} — 1 carta para o fundo do baralho`,
                  },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set ao Kuroo entrar ATK: 2 Guts → Compra 2, fundo 1, +1 SET',
      };

    case 'HV-P04-057': // Yasushi Kamasaki [On Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: { requireEnteredBySkill: true },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (Stuffed 8)?`,
            promptDescription:
              'Entrou por skill de "Kaname Moniwa": pague 3 Guts; se todos forem Date Tech e houver Moniwa + Sasaya no Bloqueio, [Stuffed (8)].',
            options: [
              {
                id: 'pay3_kamasaki',
                label: 'Pagar 3 Guts (Stuffed 8 com Moniwa + Sasaya)',
                requiresGuts: { count: 3, zones: ['block0', 'block1', 'block2'] },
                actions: [
                  {
                    type: 'PAY_GUTS_CHECK_FILTER',
                    count: 3,
                    zones: ['block0', 'block1', 'block2'],
                    filter: { school: 'Date Tech', label: 'Date Tech' },
                    requireBlockNames: ['Kaname Moniwa', 'Takehito Sasaya'],
                    onMatchedActions: [{ type: 'SET_STUFFED', power: 8 }],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Entrou via Moniwa: 3 Guts Date Tech + Moniwa/Sasaya BLK → [Stuffed (8)]',
      };

    case 'HV-P04-058': // Kaname Moniwa [On Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: { requireNoSideBlockers: true },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 2 Date Tech (Entrar Kamasaki + Sasaya)?`,
            promptDescription:
              'Sem Side Blockers: descarte 2 Date Tech da mão para entrar "Yasushi Kamasaki" e "Takehito Sasaya" do Descarte como Side Blockers.',
            options: [
              {
                id: 'drop2_moniwa',
                label: 'Descartar 2 Date Tech (Kamasaki + Sasaya do Descarte)',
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
                  {
                    type: 'PLAY_CHAR_FROM_DROP_TO_ZONE',
                    zone: 'side-blocker',
                    filter: { names: ['Takehito Sasaya'], label: 'Takehito Sasaya' },
                    secondFilter: {
                      names: ['Yasushi Kamasaki'],
                      label: 'Yasushi Kamasaki',
                    },
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Sem Side Blockers: Drop 2 Date Tech → entra Kamasaki + Sasaya do Descarte',
      };

    case 'HV-P04-060': // Wakatoshi Ushijima [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 + 2 Guts (+2/+4 ATK)?`,
            promptDescription:
              'Descarte 1 Shiratorizawa da mão e pague 2 Guts: +2 ATK (+2 extra se RCV Ohira e SET Tendo).',
            options: [
              {
                id: 'ushijima_p04',
                label: 'Descartar 1 Shiratorizawa + 2 Guts (+2 ATK, +4 com Ohira/Tendo)',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Shiratorizawa', label: 'Shiratorizawa' },
                requiresGuts: { count: 2, zones: ['attack'] },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Shiratorizawa', label: 'Shiratorizawa' },
                    promptTitle: `${card.name} — Descartar 1 Shiratorizawa`,
                  },
                  { type: 'PAY_GUTS', count: 2, zones: ['attack'] },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                  {
                    type: 'IF_RECEIVE_AND_TOSS_NAMES',
                    receiveName: 'Reon Ohira',
                    tossName: 'Satori Tendo',
                    actions: [
                      { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 1 Shiratorizawa + 2 Guts → +2 ATK (+2 extra se RCV Ohira & SET Tendo)',
      };

    case 'HV-P04-061': // Satori Tendo [On Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 + 2 Guts (+1 SET + recuperar 3rd Year)?`,
            promptDescription:
              'Descarte 1 Shiratorizawa da mão e pague 2 Guts: recupere 1 Shiratorizawa 3rd Year do Descarte e +1 SET.',
            options: [
              {
                id: 'tendo_p04',
                label: 'Descartar 1 Shiratorizawa + 2 Guts (+1 SET + 3rd Year Descarte)',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Shiratorizawa', label: 'Shiratorizawa' },
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Shiratorizawa', label: 'Shiratorizawa' },
                    promptTitle: `${card.name} — Descartar 1 Shiratorizawa`,
                  },
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  {
                    type: 'SELECT_FROM_DROP',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'hand',
                    filter: {
                      school: 'Shiratorizawa',
                      years: ['3rd Year'],
                      label: 'Shiratorizawa 3rd Year',
                    },
                    promptTitle: `${card.name} — Recuperar Shiratorizawa 3rd Year`,
                  },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 1 Shiratorizawa + 2 Guts → recupera 3rd Year Descarte + +1 SET',
      };

    case 'HV-P04-062': // Reon Ohira [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 + 2 Guts (+2 RCV + mill 2)?`,
            promptDescription:
              'Descarte 1 Shiratorizawa e pague 2 Guts: +2 RCV, descarte 2 do topo e pegue até 1 Shiratorizawa 3rd Year entre elas.',
            options: [
              {
                id: 'ohira_p04',
                label: 'Descartar 1 Shiratorizawa + 2 Guts (+2 RCV + Mill 2)',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Shiratorizawa', label: 'Shiratorizawa' },
                requiresGuts: { count: 2, zones: ['receive'] },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Shiratorizawa', label: 'Shiratorizawa' },
                    promptTitle: `${card.name} — Descartar 1 Shiratorizawa`,
                  },
                  { type: 'PAY_GUTS', count: 2, zones: ['receive'] },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                  {
                    type: 'MILL_AND_ADD_ONE',
                    count: 2,
                    filter: {
                      school: 'Shiratorizawa',
                      years: ['3rd Year'],
                      label: 'Shiratorizawa 3rd Year',
                    },
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 1 Shiratorizawa + 2 Guts → +2 RCV + drop 2 topo (pega 1 3rd Year)',
      };

    case 'HV-P04-063': // Kotaro Bokuto [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (+7 ATK)?`,
            promptDescription:
              'Pague 3 Guts: se todos forem Fukurodani exceto "Kotaro Bokuto" com nomes distintos, +7 ATK!',
            options: [
              {
                id: 'pay3_bokuto7',
                label: 'Pagar 3 Guts (+7 ATK se 3 Fukurodani distintos sem Bokuto)',
                requiresGuts: { count: 3, zones: ['attack'] },
                actions: [
                  {
                    type: 'PAY_GUTS_DISTINCT_BONUS',
                    count: 3,
                    zones: ['attack'],
                    filter: {
                      school: 'Fukurodani',
                      excludeNames: ['Kotaro Bokuto'],
                      label: 'Fukurodani (exceto Bokuto)',
                    },
                    mode: 'fixed_if_distinct',
                    stat: 'attack',
                    baseAmount: 7,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '3 Guts: se 3 Fukurodani distintos (≠ Bokuto) → +7 ATK',
      };

    case 'HV-P04-064': // Akinori Konoha [On Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (+1 SET + trocar Guts)?`,
            promptDescription:
              'Pague 2 Guts: +1 SET e troque até 1 Character Fukurodani da mão com 1 Guts Fukurodani do Ataque.',
            options: [
              {
                id: 'pay2_konoha',
                label: 'Pagar 2 Guts (+1 SET + trocar mão/Guts ATK)',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
                  {
                    type: 'SWAP_HAND_AND_ZONE_GUTS',
                    zone: 'attack',
                    filter: {
                      school: 'Fukurodani',
                      cardType: 'Character',
                      label: 'Character Fukurodani',
                    },
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → +1 SET + troca 1 Character Fukurodani mão ↔ Guts ATK',
      };

    case 'HV-P04-065': // Yamato Sarukui [On Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireTossNames: ['Akinori Konoha'] },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Fukurodani 3rd Year (+4 ATK)?`,
            promptDescription:
              'Levantador "Akinori Konoha": descarte 1 Fukurodani 3rd Year da mão para +4 ATK.',
            options: [
              {
                id: 'drop1_sarukui',
                label: 'Descartar 1 Fukurodani 3rd Year (+4 ATK)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  school: 'Fukurodani',
                  years: ['3rd Year'],
                  label: 'Fukurodani 3rd Year',
                },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: {
                      school: 'Fukurodani',
                      years: ['3rd Year'],
                      label: 'Fukurodani 3rd Year',
                    },
                    promptTitle: `${card.name} — Descartar 1 Fukurodani 3rd Year`,
                  },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 4, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set Konoha: Drop 1 Fukurodani 3rd Year → +4 ATK',
      };

    case 'HV-P04-066': // Haruki Komi [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 + 2 Guts (+1 RCV + recuperar 3rd Year)?`,
            promptDescription:
              'Descarte 1 Fukurodani 3rd Year e pague 2 Guts: +1 RCV e recupere 1 Fukurodani 3rd Year do Descarte.',
            options: [
              {
                id: 'komi_p04',
                label: 'Descartar 1 Fukurodani 3rd Year + 2 Guts (+1 RCV + Descarte)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  school: 'Fukurodani',
                  years: ['3rd Year'],
                  label: 'Fukurodani 3rd Year',
                },
                requiresGuts: { count: 2, zones: ['receive'] },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: {
                      school: 'Fukurodani',
                      years: ['3rd Year'],
                      label: 'Fukurodani 3rd Year',
                    },
                    promptTitle: `${card.name} — Descartar 1 Fukurodani 3rd Year`,
                  },
                  { type: 'PAY_GUTS', count: 2, zones: ['receive'] },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
                  {
                    type: 'SELECT_FROM_DROP',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'hand',
                    filter: {
                      school: 'Fukurodani',
                      years: ['3rd Year'],
                      label: 'Fukurodani 3rd Year',
                    },
                    promptTitle: `${card.name} — Recuperar Fukurodani 3rd Year`,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 1 Fukurodani 3rd Year + 2 Guts → +1 RCV + recupera 3rd Year Descarte',
      };

    case 'HV-P04-067': // Tatsuki Washio [On Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 + 1 Guts (Comprar 2 + +3 SRV)?`,
            promptDescription:
              'Descarte 1 Fukurodani 3rd Year da mão e pague 1 Guts: compre 2 cartas e +3 SRV.',
            options: [
              {
                id: 'washio_p04',
                label: 'Descartar 1 Fukurodani 3rd Year + 1 Guts (Comprar 2 + +3 SRV)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  school: 'Fukurodani',
                  years: ['3rd Year'],
                  label: 'Fukurodani 3rd Year',
                },
                requiresGuts: { count: 1, zones: ['serve'] },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: {
                      school: 'Fukurodani',
                      years: ['3rd Year'],
                      label: 'Fukurodani 3rd Year',
                    },
                    promptTitle: `${card.name} — Descartar 1 Fukurodani 3rd Year`,
                  },
                  { type: 'PAY_GUTS', count: 1, zones: ['serve'] },
                  { type: 'DRAW_CARDS', count: 2 },
                  { type: 'MODIFY_POWER', stat: 'serve', amount: 3, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Drop 1 Fukurodani 3rd Year + 1 Guts → Compra 2 + +3 SRV',
      };

    case 'HV-P04-068': // Atsumu Miya [On Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        condition: {
          requireAllCharactersSchool: 'Inarizaki',
          requireEnteredOnName: 'Atsumu Miya',
        },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'SET_TURN_FLAGS', opponentNextSetterTossPenalty: 1 },
        ],
        hasUnmappedLogic: false,
        summary: 'All Inarizaki sobre Atsumu: Compra 1 + S Set adv. recebe -1 SET',
      };

    case 'HV-P04-070': // Shinsuke Kita [On Enter][Receive Area]
      return {
        triggers: ['ON_RECEIVE'],
        condition: {
          minSelfEventAreaFilter: {
            count: 3,
            filter: { school: 'Inarizaki', label: 'Inarizaki' },
          },
        },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Inarizaki (+2 RCV + proteção)?`,
            promptDescription:
              '≥3 Inarizaki na Event Area: descarte 1 Inarizaki da mão para +2 RCV e proteger seus parâmetros contra redução neste turno.',
            options: [
              {
                id: 'drop1_kita_p04',
                label: 'Descartar 1 Inarizaki (+2 RCV + proteção de redução)',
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
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                  { type: 'SET_TURN_FLAGS', preventParamReduction: true },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '≥3 Ev Inarizaki: Drop 1 → +2 RCV + parâmetros não podem ser reduzidos',
      };

    case 'HV-P04-072': // Shoyo Hinata (Ball Boy) [Receive Phase][Hand]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 2,
            requireActiveSchool: 'Pseudo-Youth',
            note: card.name,
          },
          {
            type: 'SELECT_DISTINCT_FROM_DROP',
            count: 1,
            destination: 'deck-bottom',
            filter: {
              school: 'Pseudo-Youth',
              cardType: 'Character',
              excludeNames: ['Shoyo Hinata'],
              label: 'Character Pseudo-Youth (≠ Hinata)',
            },
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Receive][Hand]: +2 RCV Pseudo-Youth + 1 Pseudo-Youth Descarte ao fundo',
      };

    case 'HV-P04-073': // Kanji Koganegawa [On Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        condition: { minSelfEventAreaCards: 4 },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 1 Guts (+2 BLK + drop Kunimi adv.)?`,
            promptDescription:
              '≥4 cartas na Event Area: pague 1 Guts para +2 BLK e descartar até 3 "Akira Kunimi" dos Guts adversários.',
            options: [
              {
                id: 'pay1_kogane_p04',
                label: 'Pagar 1 Guts (+2 BLK + descarta até 3 Kunimi adv.)',
                requiresGuts: { count: 1, zones: ['block0', 'block1', 'block2'] },
                actions: [
                  { type: 'PAY_GUTS', count: 1, zones: ['block0', 'block1', 'block2'] },
                  { type: 'MODIFY_POWER', stat: 'block', amount: 2, note: card.name },
                  { type: 'DROP_OPP_GUTS_BY_NAME', name: 'Akira Kunimi', maxCount: 3 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '≥4 Ev: 1 Guts → +2 BLK + descarta até 3 "Akira Kunimi" dos Guts adv.',
      };

    case 'HV-P04-074': // Tsutomu Goshiki [On Enter][Serve/Attack Area]
      return {
        triggers: ['ON_SERVE', 'ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Colocar Ball Boy na Event Area?`,
            promptDescription:
              'Coloque 1 Character Ball Boy da mão na Área de Eventos: compre 1 carta e +2 em 1 parâmetro.',
            options: [
              {
                id: 'ev_ballboy_goshiki',
                label: 'Colocar 1 Ball Boy na Event Area (Comprar 1 + +2 Parâmetro)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  cardType: 'Character',
                  positions: ['Ball Boy'],
                  label: 'Character Ball Boy',
                },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'event-area',
                    filter: {
                      cardType: 'Character',
                      positions: ['Ball Boy'],
                      label: 'Character Ball Boy',
                    },
                    promptTitle: `${card.name} — Colocar Ball Boy na Event Area`,
                  },
                  { type: 'DRAW_CARDS', count: 1 },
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
        summary: 'Colocar 1 Ball Boy da mão na Event Area → Compra 1 + +2 Parâmetro',
      };

    case 'HV-P04-076': // Korai Hoshiumi [On Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (Youth S)?`,
            promptDescription:
              'Pague 2 Guts: se ambos forem Youth (S), compre 1, +1 SET e coloque 1 Evento Youth do Descarte na Event Area.',
            options: [
              {
                id: 'pay2_hoshiumi_set',
                label: 'Pagar 2 Guts (Compra 1 + +1 SET + Evento Youth Descarte→Ev)',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  {
                    type: 'PAY_GUTS_CHECK_FILTER',
                    count: 2,
                    zones: ['toss'],
                    filter: {
                      school: 'Youth',
                      positions: ['S'],
                      label: 'Youth (S)',
                    },
                    onMatchedActions: [
                      { type: 'DRAW_CARDS', count: 1 },
                      { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
                      {
                        type: 'PUT_DROP_TO_EVENT_AREA',
                        filter: {
                          school: 'Youth',
                          cardType: 'Event',
                          label: 'Evento Youth',
                        },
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
        summary: '2 Guts Youth (S) → Compra 1 + +1 SET + 1 Evento Youth Descarte→Ev',
      };

    case 'HV-P04-077': // Kiyoomi Sakusa [On Enter][Receive/Attack Area]
      return {
        triggers: ['ON_RECEIVE', 'ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Colocar Evento Youth na Event Area?`,
            promptDescription:
              'Coloque 1 Evento Youth da mão na Event Area: compre 1 carta e +3 em 1 parâmetro.',
            options: [
              {
                id: 'ev_youth_sakusa',
                label: 'Colocar 1 Evento Youth na Event Area (Comprar 1 + +3 Parâmetro)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  school: 'Youth',
                  cardType: 'Event',
                  label: 'Evento Youth',
                },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'event-area',
                    filter: {
                      school: 'Youth',
                      cardType: 'Event',
                      label: 'Evento Youth',
                    },
                    promptTitle: `${card.name} — Colocar Evento Youth`,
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
        summary: 'Colocar 1 Evento Youth na Event Area → Compra 1 + +3 Parâmetro',
      };

    case 'HV-P04-078': // Makoto Shimada [On Enter][Serve Area]
      return {
        triggers: ['ON_SERVE'],
        actions: [
          {
            type: 'IF_EVENT_NAME_COUNT',
            cardName: "This Old Guy's Gonna Get Serious Too.",
            minCount: 4,
            actions: [
              { type: 'DRAW_CARDS', count: 1 },
              { type: 'SET_TURN_FLAGS', opponentNextMaxOrigReceiveAllowed: 3 },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '≥4 "This Old Guy\'s Gonna Get Serious Too.": Compra 1 + trava RCV original ≥ 4 adv.',
      };

    case 'HV-P04-079': // Yusuke Takinoue [On Enter][Receive/Attack Area]
      return {
        triggers: ['ON_RECEIVE', 'ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 3 Guts (+3/+4 Parâmetro)?`,
            promptDescription:
              'Pague 3 Guts: +3 em 1 parâmetro (+1 extra se ≥4 "This Old Guy\'s Gonna Get Serious Too." na Event Area).',
            options: [
              {
                id: 'pay3_takinoue',
                label: 'Pagar 3 Guts (+3 Parâmetro, +4 com ≥4 Eventos)',
                requiresGuts: { count: 3 },
                actions: [
                  { type: 'PAY_GUTS', count: 3 },
                  {
                    type: 'CHOOSE_OPTION',
                    promptTitle: `${card.name} — Escolher Parâmetro (+3)`,
                    promptDescription: 'Escolha qual parâmetro recebe +3:',
                    options: paramOptions(card, 3),
                  },
                  {
                    type: 'IF_EVENT_NAME_COUNT',
                    cardName: "This Old Guy's Gonna Get Serious Too.",
                    minCount: 4,
                    actions: [
                      {
                        type: 'CHOOSE_OPTION',
                        promptTitle: `${card.name} — Bônus ≥4 Eventos (+1 Parâmetro)`,
                        promptDescription: 'Escolha qual parâmetro recebe +1 extra:',
                        options: paramOptions(card, 1),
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
        summary: '3 Guts → +3 Parâmetro (+1 extra se ≥4 Eventos Neighborhood)',
      };

    case 'HV-P04-080': // Hidenori Uchizawa [On Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (+2 SET + Top 3)?`,
            promptDescription:
              'Pague 2 Guts: +2 SET e olhe 3 do topo procurando "This Old Guy\'s Gonna Get Serious Too.".',
            options: [
              {
                id: 'pay2_uchisawa',
                label: 'Pagar 2 Guts (+2 SET + Top 3 Evento)',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                  {
                    type: 'SEARCH_TOP_DECK',
                    lookCount: 3,
                    minPick: 0,
                    maxPick: 1,
                    filter: {
                      names: ["This Old Guy's Gonna Get Serious Too."],
                      label: "This Old Guy's Gonna Get Serious Too.",
                    },
                    restDestination: 'bottom',
                    promptTitle: `${card.name} — Topo 3`,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → +2 SET + olha Top 3 ("This Old Guy\'s Gonna Get Serious Too.")',
      };

    // =========================================================================
    // HV-P04 EVENTS (082–101)
    // =========================================================================

    case 'HV-P04-082': // ...Now We're at the Starting Line...!! [Attack][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P04-082',
        condition: {
          requireTossNames: ['Tobio Kageyama'],
          requireActiveCharNames: ['Shoyo Hinata'],
        },
        actions: [
          { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
          {
            type: 'SET_TURN_FLAGS',
            opponentNextOnLostRecycle: {
              gutsName: 'Tobio Kageyama',
              gutsZone: 'toss',
              handName: 'Shoyo Hinata',
            },
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno Kageyama+Hinata: +1 ATK + se adv. perder próximo turno, recicla Kageyama/Hinata',
      };

    case 'HV-P04-083': // Tactical One-Point Two-Setter!!! [Set]
      return {
        triggers: ['ON_PLAY', 'ON_TOSS'],
        condition: { requireTossNames: ['Tobio Kageyama'] },
        actions: [
          {
            type: 'BOUNCE_AND_PLAY_FROM_HAND',
            zone: 'toss',
            playName: 'Koshi Sugawara',
            setStatOverride: { stat: 'toss', value: 3 },
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set Kageyama: devolve Kageyama à mão → entra Sugawara SET = 3',
      };

    case 'HV-P04-084': // We Won't Lose [Receive][Set][Attack][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE', 'ON_TOSS', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P04-084',
        condition: { maxSelfEventAreaCards: 5 },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
          {
            type: 'IF_DROP_DISTINCT_CHARS',
            school: 'Karasuno',
            minDistinct: 8,
            actions: [
              { type: 'DRAW_CARDS', count: 1 },
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — ≥8 Karasuno distintos (+2 Parâmetro)`,
                promptDescription: 'Escolha qual parâmetro recebe +2:',
                options: paramOptions(card, 2),
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno ≤5 Ev: Compra 1 + +1 RCV Karasuno 3rd Year (≥8 distintos: +1 compra +2 Param)',
      };

    case 'HV-P04-085': // Sadayuki Mizoguchi [Draw][Receive]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'SEARCH_TOP_DECK',
            lookCount: 3,
            minPick: 0,
            maxPick: 1,
            filter: { school: 'Aoba Johsai', label: 'Aoba Johsai' },
            restDestination: 'bottom',
            promptTitle: `${card.name} — Topo 3 (Aoba Johsai)`,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Olha Top 3 → pega até 1 Aoba Johsai',
      };

    case 'HV-P04-086': // It Becomes Something Unfathomable [Draw]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_SELF_HAND_MAX',
            maxHand: 4,
            actions: [
              {
                type: 'CHOOSE_OPTION',
                promptTitle: `${card.name} — Recuperar Kentaro Kyotani do Descarte?`,
                promptDescription:
                  'Sua mão tem 4 ou menos cartas: recupere até 1 "Kentaro Kyotani" do Descarte.',
                options: [
                  {
                    id: 'get_kyotani',
                    label: 'Recuperar Kentaro Kyotani do Descarte',
                    actions: [
                      {
                        type: 'SELECT_FROM_DROP',
                        minPick: 0,
                        maxPick: 1,
                        destination: 'hand',
                        filter: { names: ['Kentaro Kyotani'], label: 'Kentaro Kyotani' },
                        promptTitle: `${card.name} — Recuperar Kentaro Kyotani`,
                      },
                    ],
                  },
                  { id: 'skip', label: 'Não recuperar', actions: [] },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra até 1 + se mão ≤ 4, recupera até 1 "Kentaro Kyotani" do Descarte',
      };

    case 'HV-P04-087': // Oh, Here It Comes—Nice Serve Toss [Serve][Draw]
      return {
        triggers: ['ON_PLAY', 'ON_SERVE', 'ON_RECEIVE'],
        actions: [
          {
            type: 'IF_PHASE_ACTIONS',
            phases: ['SERVE'],
            actions: [
              {
                type: 'PLAY_CHAR_FROM_DROP_TO_ZONE',
                zone: 'serve',
                filter: { names: ['Toru Oikawa'], label: 'Toru Oikawa' },
              },
              { type: 'SET_TURN_FLAGS', opponentNextSkipDrawPhase: true },
            ],
          },
          {
            type: 'IF_PHASE_ACTIONS',
            phases: ['RECEIVE'],
            actions: [{ type: 'DRAW_CARDS', count: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Serve]: Oikawa Descarte→Saque + adv. pula Draw; [Draw]: Compra 1',
      };

    case 'HV-P04-088': // Spot On!!! [Attack][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P04-088',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'attack',
            amount: 1,
            requireActiveSchool: 'Aoba Johsai',
            note: card.name,
          },
          {
            type: 'IF_CURRENT_POWER_AT_LEAST',
            stat: 'attack',
            minPower: 8,
            actions: [{ type: 'SET_OPPONENT_DEBUFF', receivePenalty: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Compra 1 + +1 ATK Aoba Johsai (ATK ≥ 8: -1 RCV adv.)',
      };

    case 'HV-P04-089': // Thank You for These 3 Years!!! [Receive][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-P04-089',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Aoba Johsai',
            note: card.name,
          },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Aoba Johsai 3rd Year (+2 RCV extra)?`,
            promptDescription:
              'Descarte 1 Character Aoba Johsai 3rd Year da mão para +2 RCV adicional.',
            options: [
              {
                id: 'drop1_aoba3',
                label: 'Descartar 1 Aoba Johsai 3rd Year (+2 RCV extra)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  school: 'Aoba Johsai',
                  years: ['3rd Year'],
                  cardType: 'Character',
                  label: 'Character Aoba Johsai 3rd Year',
                },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: {
                      school: 'Aoba Johsai',
                      years: ['3rd Year'],
                      cardType: 'Character',
                      label: 'Character Aoba Johsai 3rd Year',
                    },
                    promptTitle: `${card.name} — Descartar Character Aoba Johsai 3rd Year`,
                  },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 2, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não descartar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Compra 1 + +1 RCV Aoba Johsai 3rd Year (+2 se descartar 1)',
      };

    case 'HV-P04-090': // —From Above...! [Attack]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack'],
            names: ['Yudai Hyakuzawa'],
            actions: [
              { type: 'SET_TURN_FLAGS', opponentNextBlockPenalty: 1 },
              { type: 'SET_OPPONENT_DEBUFF', receivePenalty: 1 },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + se Atacante Hyakuzawa: -1 BLK e -1 RCV adv.',
      };

    case 'HV-P04-091': // That's Our "Winning Style" [Receive][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-P04-091',
        actions: [
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Kakugawa',
            note: card.name,
          },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack'],
            names: ['Yudai Hyakuzawa'],
            actions: [
              { type: 'DRAW_CARDS', count: 1 },
              { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: +1 RCV Kakugawa 2nd Year (+Compra 1 +1 RCV se Hyakuzawa ATK)',
      };

    case 'HV-P04-092': // How Should I Put It... It's Simple [Block][Attack]
      return {
        triggers: ['ON_PLAY', 'ON_BLOCK', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack', 'block0', 'block1', 'block2'],
            names: ['Yudai Hyakuzawa'],
            actions: [
              {
                type: 'IF_PHASE_ACTIONS',
                phases: ['BLOCK'],
                actions: [
                  { type: 'MODIFY_POWER', stat: 'block', amount: 1, note: card.name },
                ],
              },
              {
                type: 'IF_PHASE_ACTIONS',
                phases: ['ATTACK'],
                actions: [
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + +1 Parâmetro para "Yudai Hyakuzawa"',
      };

    case 'HV-P04-093': // Hana Misaki [Serve][Block][Receive][Set][Attack][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_SERVE', 'ON_BLOCK', 'ON_RECEIVE', 'ON_TOSS', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P04-093',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Reciclar Johzenji ao baralho?`,
            promptDescription:
              'Se todos os seus personagens e Descarte forem Johzenji, devolva Eventos e Descarte Johzenji ao baralho e embaralhe.',
            options: [
              {
                id: 'recycle_johzenji',
                label: 'Reciclar Eventos + Descarte Johzenji ao baralho',
                actions: [{ type: 'RECYCLE_SCHOOL_TO_DECK', school: 'Johzenji' }],
              },
              { id: 'skip', label: 'Apenas comprar 1 carta', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Compra 1 + opcional recicla Eventos e Descarte Johzenji ao baralho',
      };

    case 'HV-P04-094': // Runa Kuribayashi [Draw][Receive][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-P04-094',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'MODIFY_POWER',
            stat: 'receive',
            amount: 1,
            requireActiveSchool: 'Johzenji',
            note: card.name,
          },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Embaralhar seu baralho?`,
            promptDescription: 'Você pode embaralhar o seu baralho.',
            options: [
              {
                id: 'shuffle_yes',
                label: 'Embaralhar baralho',
                actions: [{ type: 'SHUFFLE_DECK' }],
              },
              { id: 'skip', label: 'Não embaralhar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Compra 1 + +1 RCV Johzenji + opcional embaralhar baralho',
      };

    case 'HV-P04-095': // "To Play," "First You Need a 'Playground'" [Receive][Attack]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE', 'ON_ATTACK'],
        actions: [
          {
            type: 'IF_PHASE_ACTIONS',
            phases: ['RECEIVE'],
            actions: [
              {
                type: 'MODIFY_POWER',
                stat: 'receive',
                amount: 1,
                requireActiveSchool: 'Johzenji',
                note: card.name,
              },
            ],
          },
          {
            type: 'IF_PHASE_ACTIONS',
            phases: ['ATTACK'],
            actions: [
              {
                type: 'MODIFY_POWER',
                stat: 'attack',
                amount: 1,
                requireActiveSchool: 'Johzenji',
                note: card.name,
              },
            ],
          },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar até 3 do topo?`,
            promptDescription:
              'Descarte 3 do topo: se houver ≥1 Evento, compre 1 carta e +1 RCV extra.',
            options: [
              {
                id: 'mill3_playground',
                label: 'Descartar 3 do topo (≥1 Ev → Compra 1 + +1 RCV)',
                actions: [
                  {
                    type: 'MILL_COUNT_EVENTS',
                    count: 3,
                    tiers: [
                      {
                        minEvents: 1,
                        actions: [
                          { type: 'DRAW_CARDS', count: 1 },
                          { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
                        ],
                      },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não descartar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '+1 Param Johzenji + opcional drop 3 topo (≥1 Ev → Compra 1 + +1 RCV)',
      };

    case 'HV-P04-096': // Nakashima Family [Draw]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'SEARCH_TOP_DECK',
            lookCount: 3,
            minPick: 0,
            maxPick: 1,
            filter: {
              names: ['Takeru Nakashima', 'To the Former "Little Giant"'],
              label: 'Takeru Nakashima / To the Former "Little Giant"',
            },
            restDestination: 'bottom',
            promptTitle: `${card.name} — Topo 3`,
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + olha Top 3 (Nakashima ou To the Former "Little Giant")',
      };

    case 'HV-P04-097': // To the Former "Little Giant" [Attack][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-P04-097',
        condition: { requireAllCharactersSchool: 'Wakutani' },
        actions: [
          { type: 'SET_TURN_FLAGS', opponentNextHighRcvPenalty: 2 },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack'],
            names: ['Takeru Nakashima'],
            actions: [{ type: 'SET_TURN_FLAGS', opponentNextHighRcvPenalty: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno All Wakutani: -2 RCV adv. com RCV original ≥ 5 (-3 se Nakashima)',
      };

    case 'HV-P04-098': // Tenacious Wakunan, This Is Where We Truly Shine!! [Receive]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Escolher efeito Wakutani Minami`,
            promptDescription: 'Escolha +1 RCV ou definir RCV = 6 para 1 Wakutani Minami:',
            options: [
              {
                id: 'waku_rcv6',
                label: 'Definir RCV = 6',
                actions: [
                  {
                    type: 'SET_STAT_VALUE',
                    stat: 'receive',
                    value: 6,
                    requireSchool: 'Wakutani',
                    note: card.name,
                  },
                ],
              },
              {
                id: 'waku_rcv1',
                label: '+1 RCV',
                actions: [
                  {
                    type: 'MODIFY_POWER',
                    stat: 'receive',
                    amount: 1,
                    requireActiveSchool: 'Wakutani',
                    note: card.name,
                  },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + escolha: +1 RCV ou RCV = 6 (Wakutani Minami)',
      };

    case 'HV-P04-099': // This Spot, This Timing, This Angle. [Set][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_TOSS'],
        oncePerTurnKey: 'HV-P04-099',
        condition: { requireTossNames: ['Atsumu Miya'] },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'toss', amount: 1, note: card.name },
          {
            type: 'SEARCH_TOP_DECK',
            lookCount: 3,
            minPick: 0,
            maxPick: 1,
            filter: {
              names: ['PERFECTO!', 'SPOT ON!!'],
              label: 'PERFECTO!',
            },
            restDestination: 'bottom',
            promptTitle: `${card.name} — Topo 3 ("PERFECTO!")`,
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno Set Atsumu: Compra 1 + +1 SET + Top 3 ("PERFECTO!")',
      };

    case 'HV-P04-100': // Win...! For Us Too!!! [Draw]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Ambos compram 2 cartas?`,
            promptDescription:
              'Você e seu oponente podem comprar 2 cartas cada (não poderá adicionar mais cartas durante esta Draw Phase).',
            options: [
              {
                id: 'both_draw_2',
                label: 'Ambos compram 2 cartas',
                actions: [{ type: 'BOTH_DRAW', count: 2 }],
              },
              { id: 'skip', label: 'Não comprar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Ambos podem comprar 2 cartas (encerra compras na Draw Phase)',
      };

    case 'HV-P04-101': // This Old Guy's Gonna Get Serious Too. [Receive][Attack]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE', 'ON_ATTACK'],
        condition: { requireAllCharactersSchool: 'Neighborhood Association' },
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
          {
            type: 'IF_EVENT_NAME_COUNT',
            cardName: "This Old Guy's Gonna Get Serious Too.",
            minCount: 4,
            actions: [
              { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'All Neighborhood Assoc.: Compra 1 + +1 RCV (≥4 cópias na Event Area: +1 ATK)',
      };

    // =========================================================================
    // LOTE 4 — HV-PR (JP Promos) & HVBP / HVBP2 (Donpisha Decks)
    // =========================================================================

    case 'HV-PR-001': // Shoyo Hinata (Asas São Paulo)
      return {
        triggers: ['ON_SERVE', 'ON_RECEIVE', 'ON_TOSS', 'ON_ATTACK', 'ON_BLOCK'],
        condition: { requireEnteredOnName: 'Shoyo Hinata' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Escolher Parâmetro (+1)`,
            promptDescription: 'Entrou sobre "Shoyo Hinata": escolha +1 em 1 parâmetro.',
            options: paramOptions(card, 1),
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Sobre "Shoyo Hinata": +1 em 1 parâmetro',
      };

    case 'HV-PR-002': // Tobio Kageyama (Ifviga Torino)
      return {
        triggers: ['ON_SERVE', 'ON_RECEIVE', 'ON_TOSS', 'ON_ATTACK', 'ON_BLOCK'],
        condition: { requireEnteredOnName: 'Tobio Kageyama' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Escolher Parâmetro (+1)`,
            promptDescription: 'Entrou sobre "Tobio Kageyama": escolha +1 em 1 parâmetro.',
            options: paramOptions(card, 1),
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Sobre "Tobio Kageyama": +1 em 1 parâmetro',
      };

    case 'HV-PR-063': // Jump Victory Carnival Is the Best!! [Draw][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        oncePerTurnKey: 'HV-PR-063',
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — "Jump Victory Carnival Is the Best!!" ✌️`,
            promptDescription:
              'Você e seu oponente podem comprar 2 cartas cada.',
            options: [
              {
                id: 'jvc_draw2',
                label: 'Ambos compram 2 cartas ✌️',
                actions: [{ type: 'BOTH_DRAW', count: 2 }],
              },
              { id: 'skip', label: 'Não comprar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Ambos podem comprar 2 cartas',
      };

    case 'HV-PR-078': // Challengers [Draw]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        condition: { minSelfHand: 4, maxSelfHand: 4 },
        actions: [
          {
            type: 'SELECT_DISTINCT_GUTS_TO_HAND',
            count: 1,
            filter: { years: ['1st Year'], label: '1st Year' },
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Mão = 4: pega até 1 Guts 1st Year de uma área para a mão',
      };

    case 'HV-PR-080': // Shoyo Hinata [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireTossNames: ['Tobio Kageyama'] },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 ou 3 Guts (Hinata)?`,
            promptDescription:
              'Set "Tobio Kageyama": pague 2 ou 3 Guts; se todos forem "Shoyo Hinata", +3 + X ATK (+5 ou +6 ATK).',
            options: [
              {
                id: 'pay3_hinata_pr',
                label: 'Pagar 3 Guts (+6 ATK se todos "Shoyo Hinata")',
                requiresGuts: { count: 3, zones: ['attack'] },
                actions: [
                  {
                    type: 'PAY_GUTS_CHECK_FILTER',
                    count: 3,
                    zones: ['attack'],
                    filter: { names: ['Shoyo Hinata'], label: 'Shoyo Hinata' },
                    onMatchedActions: [
                      { type: 'MODIFY_POWER', stat: 'attack', amount: 6, note: card.name },
                    ],
                  },
                ],
              },
              {
                id: 'pay2_hinata_pr',
                label: 'Pagar 2 Guts (+5 ATK se todos "Shoyo Hinata")',
                requiresGuts: { count: 2, zones: ['attack'] },
                actions: [
                  {
                    type: 'PAY_GUTS_CHECK_FILTER',
                    count: 2,
                    zones: ['attack'],
                    filter: { names: ['Shoyo Hinata'], label: 'Shoyo Hinata' },
                    onMatchedActions: [
                      { type: 'MODIFY_POWER', stat: 'attack', amount: 5, note: card.name },
                    ],
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Set Kageyama: 2 ou 3 Guts Hinata → +5 ou +6 ATK',
      };

    case 'HV-PR-081': // Kiyoomi Sakusa [Enter][Serve/Attack Area]
      return {
        triggers: ['ON_SERVE', 'ON_ATTACK'],
        condition: { requireAllCharactersSchool: 'Youth' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Dropar 1 ou 2 Eventos Youth da Event Area?`,
            promptDescription:
              'All Youth: 1 Evento (+2 Parâmetro) ou 2 Eventos (+2 Parâmetro, +1 ATK e [Block Out (2)]).',
            options: [
              {
                id: 'drop2_sakusa_pr',
                label: 'Dropar 2 Eventos Youth (+2 Param, +1 ATK + Block Out 2)',
                requiresOwnEventCards: {
                  count: 2,
                  filter: { school: 'Youth', cardType: 'Event', label: 'Evento Youth' },
                },
                actions: [
                  {
                    type: 'DROP_OWN_EVENT_CARDS',
                    count: 2,
                    filter: { school: 'Youth', cardType: 'Event', label: 'Evento Youth' },
                    onDroppedActions: [
                      {
                        type: 'CHOOSE_OPTION',
                        promptTitle: `${card.name} — Escolher Parâmetro (+2)`,
                        promptDescription: 'Escolha qual parâmetro recebe +2:',
                        options: paramOptions(card, 2),
                      },
                      { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                      { type: 'SET_TURN_FLAGS', opponentNextBlockOutMaxOrigBlock: 2 },
                    ],
                  },
                ],
              },
              {
                id: 'drop1_sakusa_pr',
                label: 'Dropar 1 Evento Youth (+2 Parâmetro)',
                requiresOwnEventCards: {
                  count: 1,
                  filter: { school: 'Youth', cardType: 'Event', label: 'Evento Youth' },
                },
                actions: [
                  {
                    type: 'DROP_OWN_EVENT_CARDS',
                    count: 1,
                    filter: { school: 'Youth', cardType: 'Event', label: 'Evento Youth' },
                    onDroppedActions: [
                      {
                        type: 'CHOOSE_OPTION',
                        promptTitle: `${card.name} — Escolher Parâmetro (+2)`,
                        promptDescription: 'Escolha qual parâmetro recebe +2:',
                        options: paramOptions(card, 2),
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
        summary: 'All Youth: Drop 1 ou 2 Eventos Youth → +2 Param (+1 ATK + Block Out 2 com 2)',
      };

    case 'HV-PR-082': // Taketora Yamamoto [Attack Phase][Hand] Back Attack (5)
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'PAY_GUTS', count: 3, zones: ['attack'] },
          { type: 'BACK_ATTACK', fromZone: 'hand', power: 5 },
        ],
        hasUnmappedLogic: false,
        summary: '[Attack][Hand]: 3 Guts ATK (Atacante Nekoma orig ATK 3) → [Back Attack (5)]',
      };

    case 'HV-PR-083': // Takanobu Aone [Enter][Block Area]
      return {
        triggers: ['ON_BLOCK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Colocar Evento Date Tech na Event Area?`,
            promptDescription:
              'Coloque 1 Evento Date Tech da mão na Área de Eventos: +3 BLK e [Stuffed (6)] ao bloquear.',
            options: [
              {
                id: 'ev_aone_pr',
                label: 'Colocar 1 Evento Date Tech (+3 BLK + Stuffed 6)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  school: 'Date Tech',
                  cardType: 'Event',
                  label: 'Evento Date Tech',
                },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'event-area',
                    filter: {
                      school: 'Date Tech',
                      cardType: 'Event',
                      label: 'Evento Date Tech',
                    },
                    promptTitle: `${card.name} — Colocar Evento Date Tech`,
                  },
                  { type: 'MODIFY_POWER', stat: 'block', amount: 3, note: card.name },
                  { type: 'SET_STUFFED', power: 6 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Colocar 1 Evento Date Tech da mão → +3 BLK + [Stuffed (6)]',
      };

    case 'HV-PR-084': // I Can't Afford to Lose. [Attack][Once per Turn]
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        oncePerTurnKey: 'HV-PR-084',
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['attack'],
            names: ['Taketora Yamamoto'],
            actions: [
              { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
              {
                type: 'IF_ATTACK_ENTERED_BY_SKILL',
                actions: [
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                ],
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '1x/turno: Compra 1 + (+1 ATK Yamamoto, +1 extra se entrou por skill)',
      };

    case 'HV-PR-085': // Happy 1st Anniversary Vobaca!! [Draw]
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 9 Guts totais da quadra (Comprar 3)?`,
            promptDescription:
              'Pague 9 Guts totais da sua quadra para comprar 3 cartas com emoção!',
            options: [
              {
                id: 'pay9_anniv',
                label: 'Pagar 9 Guts da quadra (Comprar 3 cartas!)',
                requiresTotalCourtGuts: 9,
                actions: [
                  { type: 'PAY_GUTS_TOTAL_COURT', totalCount: 9 },
                  { type: 'DRAW_CARDS', count: 3 },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '9 Guts totais da quadra → Compra 3 cartas',
      };

    case 'HV-PR-097': // Tobio Kageyama (P & PR) [Enter][Set Area]
      return {
        triggers: ['ON_TOSS'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Karasuno + Pagar 2 Guts?`,
            promptDescription:
              'Descarte 1 carta Karasuno da mão e pague 2 Guts do Set: +2 SET e recupere até 1 "FOUR SET" (Open Attack) da Área de Eventos.',
            options: [
              {
                id: 'pay_pr097_kageyama',
                label: 'Descartar 1 Karasuno + Pagar 2 Guts (+2 SET + FOUR SET)',
                requiresHandCards: 1,
                requiresHandFilter: { school: 'Karasuno', label: 'Carta Karasuno' },
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: { school: 'Karasuno', label: 'Carta Karasuno' },
                    promptTitle: `${card.name} — Descartar 1 Karasuno`,
                  },
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  { type: 'MODIFY_POWER', stat: 'toss', amount: 2, note: card.name },
                  {
                    type: 'SELECT_FROM_EVENT_AREA',
                    minPick: 0,
                    maxPick: 1,
                    destination: 'hand',
                    filter: {
                      names: ['FOUR SET', 'Open Attack'],
                      label: 'FOUR SET (Open Attack)',
                    },
                    promptTitle: `${card.name} — Recuperar "FOUR SET" da Área de Eventos`,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Descarta 1 Karasuno + 2 Guts → +2 SET + até 1 "FOUR SET" da Event Area',
      };

    case 'HV-PR-098': // Kei Tsukishima (P, Reactive in Set Area when Tsutomu Goshiki enters Attack)
      return {
        triggers: ['ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Reação: Goshiki entrou no Ataque (2 Guts)?`,
            promptDescription:
              'Pague 2 Guts do Set: +2 ATK em Tsutomu Goshiki, revele o topo 3 e adicione até 1 Evento Pseudo-Youth à mão (restante ao fundo).',
            options: [
              {
                id: 'react_pr098_tsukishima',
                label: 'Pagar 2 Guts (Set) → +2 ATK + Busca Topo 3 (Evento Pseudo-Youth)',
                requiresGuts: { count: 2, zones: ['toss'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['toss'] },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 2, note: card.name },
                  {
                    type: 'SEARCH_TOP_DECK',
                    lookCount: 3,
                    minPick: 0,
                    maxPick: 1,
                    restDestination: 'bottom',
                    filter: {
                      school: 'Pseudo-Youth',
                      cardType: 'Event',
                      label: 'Evento Pseudo-Youth',
                    },
                    promptTitle: `${card.name} — Revelar Topo 3 (Evento Pseudo-Youth)`,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '[Reativo] Goshiki no Ataque → 2 Guts (Set): +2 ATK + Topo 3 Evento Pseudo-Youth',
      };

    case 'HV-PR-099': // Tsutomu Goshiki (P) [Enter][Attack Area]
      return {
        triggers: ['ON_ATTACK'],
        condition: { requireAllCharactersSchool: 'Pseudo-Youth' },
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (Pseudo-Youth)?`,
            promptDescription:
              'Se todos os seus personagens forem Pseudo-Youth, pague 2 Guts: +1 ATK, +1 ATK a cada 3 cartas na Event Area e Ofensiva protegida contra redução no próximo turno adversário.',
            options: [
              {
                id: 'pay_pr099_goshiki',
                label: 'Pagar 2 Guts (+1 ATK + Event Area÷3 + Ofensiva protegida)',
                requiresGuts: { count: 2, zones: ['attack'] },
                actions: [
                  { type: 'PAY_GUTS', count: 2, zones: ['attack'] },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                  {
                    type: 'MODIFY_POWER_PER_EVENT_DIV',
                    stat: 'attack',
                    divisor: 3,
                    amountPerStep: 1,
                    note: `${card.name} (Event Area ÷ 3)`,
                  },
                  {
                    type: 'SET_TURN_FLAGS',
                    opponentNextOffenseProtected: true,
                  },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'All Pseudo-Youth + 2 Guts → +1 ATK + (+1/3 Event Area) + Ofensiva protegida',
      };

    case 'HV-PR-100': // Takeru Nakashima (P) [Enter][Receive Area][Attack Area]
      return {
        triggers: ['ON_RECEIVE', 'ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Descartar 1 Wakutani Minami (+3 Parâmetro)?`,
            promptDescription:
              'Descarte 1 carta Wakutani Minami da mão para escolher 1 parâmetro e dar +3.',
            options: [
              {
                id: 'pay_pr100_nakashima',
                label: 'Descartar 1 Wakutani Minami (+3 em 1 Parâmetro)',
                requiresHandCards: 1,
                requiresHandFilter: {
                  school: 'Wakutani Minami',
                  label: 'Carta Wakutani Minami',
                },
                actions: [
                  {
                    type: 'SELECT_FROM_HAND',
                    minPick: 1,
                    maxPick: 1,
                    destination: 'drop',
                    filter: {
                      school: 'Wakutani Minami',
                      label: 'Carta Wakutani Minami',
                    },
                    promptTitle: `${card.name} — Descartar 1 Wakutani Minami`,
                  },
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
        summary: 'Descarta 1 Wakutani Minami → +3 em 1 Parâmetro',
      };

    case 'HV-PR-101': // This Feeling of Being Fussed Over That I'd Forgotten...!! [Attack] Event
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'DRAW_CARDS', count: 1 },
          {
            type: 'IF_ZONE_CHAR_NAME',
            zones: ['serve', 'receive', 'toss', 'attack', 'block0', 'block1', 'block2'],
            names: ['Tsutomu Goshiki'],
            actions: [
              { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
            ],
          },
          {
            type: 'IF_EVENT_COUNT_ACTIONS',
            minCount: 8,
            requireAllCharactersSchool: 'Pseudo-Youth',
            actions: [
              {
                type: 'SELECT_FROM_EVENT_AREA',
                minPick: 0,
                maxPick: 1,
                destination: 'hand',
                filter: {
                  cardType: 'Character',
                  positions: ['Ball Boy'],
                  label: 'Character Ball Boy',
                },
                promptTitle: `${card.name} — Recuperar Ball Boy da Área de Eventos`,
              },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: 'Compra 1 + (+1 ATK Goshiki) + (All Pseudo-Youth & ≥8 Ev: até 1 Ball Boy da Event Area)',
      };

    case 'HVBP-009': // Chikara Ennoshita (& HVBP2-008 Kuroo via aliasOf)
      return {
        triggers: ['ON_RECEIVE', 'ON_ATTACK'],
        actions: [
          {
            type: 'CHOOSE_OPTION',
            promptTitle: `${card.name} — Pagar 2 Guts (+1 RCV ou +1 ATK)?`,
            promptDescription: 'Pague 2 Guts para +1 RCV ou +1 ATK.',
            options: [
              {
                id: 'pay2_rcv1',
                label: 'Pagar 2 Guts (+1 RCV)',
                requiresGuts: { count: 2 },
                actions: [
                  { type: 'PAY_GUTS', count: 2 },
                  { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
                ],
              },
              {
                id: 'pay2_atk1',
                label: 'Pagar 2 Guts (+1 ATK)',
                requiresGuts: { count: 2 },
                actions: [
                  { type: 'PAY_GUTS', count: 2 },
                  { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
                ],
              },
              { id: 'skip', label: 'Não ativar', actions: [] },
            ],
          },
        ],
        hasUnmappedLogic: false,
        summary: '2 Guts → +1 RCV ou +1 ATK',
      };

    case 'HVBP-013': // SPOT ON!! [Attack] (& HVBP2-012 via aliasOf)
      return {
        triggers: ['ON_PLAY', 'ON_ATTACK'],
        actions: [
          { type: 'MODIFY_POWER', stat: 'attack', amount: 1, note: card.name },
          {
            type: 'SET_OPPONENT_MAX_BLOCKERS',
            maxBlockers: 2,
            requireCombo: {
              tossName: 'Tobio Kageyama',
              attackName: 'Shoyo Hinata',
            },
          },
        ],
        hasUnmappedLogic: false,
        summary: '+1 ATK (se SET Kageyama + ATK Hinata → máx 2 Bloqueadores adv.)',
      };

    case 'HVBP-014': // I'm Counting on You. [Receive] (& HVBP2-013 via aliasOf)
      return {
        triggers: ['ON_PLAY', 'ON_RECEIVE'],
        actions: [
          { type: 'MODIFY_POWER', stat: 'receive', amount: 1, note: card.name },
          {
            type: 'IF_SELF_HAND_MAX',
            maxHand: 3,
            actions: [{ type: 'DRAW_CARDS', count: 1 }],
          },
        ],
        hasUnmappedLogic: false,
        summary: '+1 RCV (se mão ≤ 3 → Compra 1)',
      };

    default:
      return null;
  }
}
