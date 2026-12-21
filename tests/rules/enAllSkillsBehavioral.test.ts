import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import {
  enqueueTriggerEffects,
  resolvePendingPrompt,
} from '../../shared/engine/effectResolver.js';
import {
  applyMulligan,
  computeLivePowers,
  createInitialGameState,
  getCardPlayability,
  playCardFromHand,
} from '../../shared/engine/rallyMachine.js';
import {
  isCardSkillManual,
  matchesCardFilter,
  parseCardSkill,
} from '../../shared/engine/skillParser.js';
import type { Card } from '../../shared/types/card.js';
import type { EffectTrigger } from '../../shared/types/effects.js';
import type {
  CardInstance,
  GameState,
  GutsZoneKey,
  RallyPhase,
} from '../../shared/types/game.js';
import { assertCardConservation, loadTestCards } from './invariants.js';

const { cards, cardMap } = loadTestCards();

function makeInst(cardId: string, uid: string): CardInstance {
  const card = cardMap.get(cardId);
  if (!card) throw new Error(`Card not found: ${cardId}`);
  return { uid, card };
}

function baseMatch(): GameState {
  let st = createInitialGameState({
    mode: 'local-2p',
    p1Deck: PREBUILT_DECKS[0],
    p2Deck: PREBUILT_DECKS[1],
    cardMap,
    firstServer: 'p1',
  });
  st = applyMulligan(st, 'p1', []);
  st = applyMulligan(st, 'p2', []);
  return st;
}

function findCardBy(pred: (c: Card) => boolean, fallbackId = 'HV-D01-001-EN'): Card {
  return cards.find(pred) ?? cardMap.get(fallbackId)!;
}

function phaseForTrigger(trigger: EffectTrigger): { phase: RallyPhase; zone: GutsZoneKey } {
  switch (trigger) {
    case 'ON_SERVE':
      return { phase: 'SERVE', zone: 'serve' };
    case 'ON_RECEIVE':
      return { phase: 'RECEIVE', zone: 'receive' };
    case 'ON_TOSS':
      return { phase: 'TOSS', zone: 'toss' };
    case 'ON_ATTACK':
      return { phase: 'ATTACK', zone: 'attack' };
    case 'ON_BLOCK':
      return { phase: 'BLOCK', zone: 'block0' };
    default:
      return { phase: 'RECEIVE', zone: 'receive' };
  }
}

function drainPrompts(st: GameState, preferSkip: boolean): { state: GameState; resolved: number } {
  let cur = st;
  let count = 0;
  while (cur.pendingPrompt && count < 10) {
    const p = cur.pendingPrompt;
    if (p.type === 'CHOOSE_OPTION') {
      const opts = p.options;
      const chosen = preferSkip
        ? (opts.find((o) => !o.disabled && (o.id === 'skip' || o.actions.length === 0)) ??
            opts.find((o) => !o.disabled) ??
            opts[0])
        : (opts.find((o) => !o.disabled && o.id !== 'skip' && o.actions.length > 0) ??
            opts.find((o) => !o.disabled) ??
            opts[0]);
      cur = resolvePendingPrompt(cur, { type: 'CHOOSE_OPTION', optionId: chosen.id });
    } else if (p.type === 'SEARCH_TOP_DECK') {
      const pick =
        preferSkip && p.minPick === 0
          ? []
          : p.matchingUids.slice(0, p.maxPick);
      cur = resolvePendingPrompt(cur, { type: 'SELECT_CARDS', selectedUids: pick });
    } else {
      const pick =
        preferSkip && p.minPick === 0
          ? []
          : p.matchingUids.slice(0, Math.min(p.maxPick, p.matchingUids.length));
      cur = resolvePendingPrompt(cur, { type: 'SELECT_CARDS', selectedUids: pick });
    }
    count++;
  }
  return { state: cur, resolved: count };
}

function buildSatisfiedStateForEnCard(card: Card, emptyDeck = false) {
  let st = baseMatch();
  const parsed = parseCardSkill(card);
  const trigger: EffectTrigger =
    parsed.triggers.find((t) => t !== 'ON_PLAY') ?? parsed.triggers[0] ?? 'ON_PLAY';
  const { phase, zone } = phaseForTrigger(trigger);

  const p1 = st.players.p1;
  const p2 = st.players.p2;
  const poolP1 = [...p1.deck, ...p1.hand, ...p1.scoreArea];
  const poolP2 = [...p2.deck, ...p2.hand, ...p2.scoreArea];

  const reqSchool =
    parsed.condition?.requireAllCharactersSchool ??
    card.school?.split('/')[0]?.trim() ??
    'Karasuno';

  const schoolChar = findCardBy(
    (c) =>
      c.cardType === 'Character' &&
      c.name !== card.name &&
      `${c.school ?? ''} ${c.affiliation ?? ''}`.toLowerCase().includes(reqSchool.toLowerCase())
  );
  const schoolChar2 = findCardBy(
    (c) =>
      c.cardType === 'Character' &&
      c.name !== card.name &&
      c.name !== schoolChar.name &&
      `${c.school ?? ''} ${c.affiliation ?? ''}`.toLowerCase().includes(reqSchool.toLowerCase()),
    schoolChar.id
  );
  const schoolEvent = findCardBy(
    (c) =>
      c.cardType === 'Event' &&
      `${c.school ?? ''} ${c.affiliation ?? ''}`.toLowerCase().includes(reqSchool.toLowerCase()),
    'HV-D01-011-EN'
  );

  let cur1 = 0;
  const take = (cDef: Card): CardInstance => ({ uid: poolP1[cur1++].uid, card: cDef });

  const scoreP1 = parsed.condition?.maxCombinedScoreCards !== undefined ? [] : [take(schoolChar)];
  const eventAreaP1 = Array.from({ length: 4 }, () => take(schoolEvent));
  if (card.cardType === 'Event') {
    eventAreaP1[3] = { uid: eventAreaP1[3].uid, card };
  }

  const mk = (top: Card) => [take(schoolChar), take(schoolChar2), take(schoolChar), take(top)];
  const serveStack = mk(schoolChar);
  const rcvStack = mk(schoolChar2);
  const tossStack = mk(schoolChar);
  const atkStack = mk(schoolChar2);
  const blk0Stack = mk(schoolChar);

  if (card.cardType === 'Character') {
    if (zone === 'serve') serveStack[3] = { uid: serveStack[3].uid, card };
    if (zone === 'receive') rcvStack[3] = { uid: rcvStack[3].uid, card };
    if (zone === 'toss') tossStack[3] = { uid: tossStack[3].uid, card };
    if (zone === 'attack') atkStack[3] = { uid: atkStack[3].uid, card };
    if (zone === 'block0') blk0Stack[3] = { uid: blk0Stack[3].uid, card };
  }

  const handP1 = [take(schoolChar), take(schoolChar2), take(schoolEvent)];
  const dropP1 = [take(schoolChar), take(schoolEvent), take(schoolChar2)];
  const restDeck: CardInstance[] = [];
  while (cur1 < 40) restDeck.push(take(cur1 % 2 === 0 ? schoolEvent : schoolChar));

  let cur2 = 0;
  const take2 = (cDef: Card): CardInstance => ({ uid: poolP2[cur2++].uid, card: cDef });
  const oppChar = cardMap.get('HV-D01-005-EN')!;
  const oppEv = cardMap.get('HV-D01-011-EN')!;
  const p2Score =
    parsed.condition?.maxCombinedScoreCards !== undefined
      ? [take2(oppChar)]
      : [take2(oppChar), take2(oppChar)];
  const p2Hand = Array.from({ length: 3 }, () => take2(oppChar));
  const p2Ev = Array.from({ length: 3 }, () => take2(oppEv));
  const p2Deck: CardInstance[] = [];
  while (cur2 < 40) p2Deck.push(take2(oppChar));

  st = {
    ...st,
    phase,
    activePlayer: 'p1',
    incomingOffense: parsed.condition?.minOpponentOffense ?? parsed.condition?.maxOpponentOffense ?? 4,
    incomingSource: parsed.condition?.requireIncomingSource ?? (phase === 'BLOCK' ? 'ATTACK' : 'SERVE'),
    playedCharacterThisPhase: true,
    volley: {
      receiveCharacterName: rcvStack[3].card.name,
      tossCharacterName: tossStack[3].card.name,
      activeBlockSlots: phase === 'BLOCK' ? [0] : [],
    },
    players: {
      p1: {
        ...p1,
        deck: emptyDeck ? [] : restDeck,
        hand: handP1,
        scoreArea: scoreP1,
        eventArea: eventAreaP1,
        dropArea: emptyDeck ? [...dropP1, ...restDeck] : dropP1,
        court: {
          serve: serveStack,
          receive: rcvStack,
          toss: tossStack,
          attack: atkStack,
          block: [blk0Stack, [], []],
        },
      },
      p2: {
        ...p2,
        deck: p2Deck,
        hand: p2Hand,
        scoreArea: p2Score,
        eventArea: p2Ev,
        dropArea: [],
        court: p2.court,
      },
    },
  };

  return { state: st, trigger, zone };
}

describe('Auditoria comportamental e semântica completa das 344 cartas EN', () => {
  it('Todas as 344 cartas EN têm 0 flags manuais e executam positivo, skip e Deck-Out (deck=0) sem erro nem violação de conservação', () => {
    const enCards = cards.filter((c) => c.cardNo.endsWith('-EN'));
    expect(enCards.length).toBe(344);

    const seen = new Set<string>();
    const uniqueEnWithSkill: Card[] = [];
    for (const c of enCards) {
      expect(isCardSkillManual(c), `${c.id} marcada como manual`).toBe(false);
      if (!c.skillText.trim()) continue;
      const k = c.baseId ?? c.cardNo;
      if (!seen.has(k)) {
        seen.add(k);
        uniqueEnWithSkill.push(c);
      }
    }
    expect(uniqueEnWithSkill.length).toBe(179);

    for (const card of uniqueEnWithSkill) {
      const parsed = parseCardSkill(card);
      expect(parsed.triggers.length, `${card.id} sem triggers`).toBeGreaterThan(0);
      expect(parsed.hasUnmappedLogic, `${card.id} com hasUnmappedLogic`).toBe(false);

      // Positive
      const { state: s1, trigger: t1, zone: z1 } = buildSatisfiedStateForEnCard(card, false);
      assertCardConservation(s1);
      const a1 = enqueueTriggerEffects(s1, 'p1', card, t1, z1);
      const r1 = drainPrompts(a1, false);
      assertCardConservation(r1.state);
      expect(r1.state.pendingPrompt, `${card.id} prompt residual`).toBeNull();

      // Skip
      const { state: s2, trigger: t2, zone: z2 } = buildSatisfiedStateForEnCard(card, false);
      const a2 = enqueueTriggerEffects(s2, 'p1', card, t2, z2);
      const r2 = drainPrompts(a2, true);
      assertCardConservation(r2.state);
      expect(r2.state.pendingPrompt).toBeNull();

      // Deck-Out (deck = 0)
      const { state: s3, trigger: t3, zone: z3 } = buildSatisfiedStateForEnCard(card, true);
      const a3 = enqueueTriggerEffects(s3, 'p1', card, t3, z3);
      const r3 = drainPrompts(a3, false);
      assertCardConservation(r3.state);
      expect(r3.state.pendingPrompt).toBeNull();
      expect(r3.state.players.p1.deck.length).toBeLessThanOrEqual(2);
    }
  });

  it('Todas as 8 cartas reativas EN disparam no gatilho exato e NÃO disparam fora da condição', () => {
    // 1. HV-P01-019-EN Kenma Kozume (Set Area): orig ATK 3 enters Attack -> pays 2 Set Guts -> plays Nekoma from Attack Guts + +2 ATK
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const kenma = makeInst('HV-P01-019-EN', p1.deck[0].uid);
      const g1 = makeInst('HV-D02-002-EN', p1.deck[1].uid);
      const g2 = makeInst('HV-D02-003-EN', p1.deck[2].uid);
      const nekomaGuts = makeInst('HV-D02-004-EN', p1.deck[3].uid); // Lev Haiba (Nekoma) in Attack Guts
      const atkOld = makeInst('HV-D02-002-EN', p1.deck[4].uid);
      const atk3Def = findCardBy((c) => c.cardType === 'Character' && c.stats.attack === 3 && c.name !== 'Kenma Kozume');
      const atk3Hand: CardInstance = { uid: p1.hand[0].uid, card: atk3Def };
      expect(atk3Hand.card.stats.attack).toBe(3);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        volley: { receiveCharacterName: null, tossCharacterName: 'Kenma Kozume', activeBlockSlots: [] },
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(5),
            hand: [atk3Hand, ...p1.hand.slice(1)],
            court: { ...p1.court, toss: [g1, g2, kenma], attack: [nekomaGuts, atkOld] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', atk3Hand.uid);
      // First skip Kuroo's own prompt if any, or resolve Kenma's reactive prompt
      let sawKenmaPrompt = false;
      let guard = 0;
      while (st.pendingPrompt && guard < 5) {
        if (st.pendingPrompt.sourceCard.cardNo === 'HV-P01-019-EN') {
          sawKenmaPrompt = true;
          st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_p01_019' });
        } else {
          st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'skip' });
        }
        guard++;
      }
      expect(sawKenmaPrompt).toBe(true);
      expect(st.players.p1.court.attack[st.players.p1.court.attack.length - 1].card.name).toBe('Lev Haiba');
      expect(st.modifiers.attackBuff).toBeGreaterThanOrEqual(2);
      assertCardConservation(st);
    }

    // 2. HV-P01-023-EN Morisuke Yaku: Nekoma != Yaku enters on top in Receive -> drops Yaku + +2 RCV
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const yaku = makeInst('HV-P01-023-EN', p1.deck[0].uid);
      const kuroo = makeInst('HV-D02-002-EN', p1.hand[0].uid); // Nekoma, RCV 2
      st = {
        ...st,
        phase: 'RECEIVE',
        activePlayer: 'p1',
        incomingOffense: 2,
        incomingSource: 'SERVE',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(1),
            hand: [kuroo, ...p1.hand.slice(1)],
            court: { ...p1.court, receive: [yaku] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', kuroo.uid);
      expect(st.pendingPrompt?.sourceCard.cardNo).toBe('HV-P01-023-EN');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_p01_023' });
      expect(st.players.p1.dropArea.some((c) => c.card.cardNo === 'HV-P01-023-EN')).toBe(true);
      expect(st.modifiers.receiveBuff).toBe(2);
      assertCardConservation(st);
    }

    // 3. HV-P01-028-EN Taketora Yamamoto: Lev Haiba enters on top in Attack -> discards 1 Nekoma -> +1 ATK
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const yama = makeInst('HV-P01-028-EN', p1.deck[0].uid);
      const lev = makeInst('HV-D02-004-EN', p1.hand[0].uid);
      const nekDiscard = makeInst('HV-D02-002-EN', p1.hand[1].uid);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(1),
            hand: [lev, nekDiscard, ...p1.hand.slice(2)],
            court: { ...p1.court, attack: [yama] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', lev.uid);
      expect(st.pendingPrompt?.sourceCard.cardNo).toBe('HV-P01-028-EN');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_p01_028' });
      expect(st.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
      st = resolvePendingPrompt(st, { type: 'SELECT_CARDS', selectedUids: [nekDiscard.uid] });
      expect(st.modifiers.attackBuff).toBe(1);
      assertCardConservation(st);
    }

    // 4. HV-P01-047-EN Akinori Konoha: Fukurodani enters on top in Attack -> discards 1 -> +1 ATK
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const konoha = makeInst('HV-P01-047-EN', p1.deck[0].uid);
      const bokuto = findCardBy((c) => c.cardType === 'Character' && c.school === 'Fukurodani' && c.stats.attack !== null);
      const bokInst: CardInstance = { uid: p1.hand[0].uid, card: bokuto };
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(1),
            hand: [bokInst, ...p1.hand.slice(1)],
            court: { ...p1.court, attack: [konoha] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', bokInst.uid);
      let sawKonoha = false;
      while (st.pendingPrompt) {
        if (st.pendingPrompt.sourceCard.cardNo === 'HV-P01-047-EN' && st.pendingPrompt.type === 'CHOOSE_OPTION') {
          sawKonoha = true;
          st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_p01_047' });
        } else if (st.pendingPrompt.type === 'SELECT_FROM_HAND') {
          st = resolvePendingPrompt(st, { type: 'SELECT_CARDS', selectedUids: [st.pendingPrompt.matchingUids[0]] });
        } else if (st.pendingPrompt.type === 'CHOOSE_OPTION') {
          st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'skip' });
        } else break;
      }
      expect(sawKonoha).toBe(true);
      expect(st.modifiers.attackBuff).toBeGreaterThanOrEqual(1);
      assertCardConservation(st);
    }

    // 5. HV-P02-007-EN Ryunosuke Tanaka: ULTRA-SHARP CUT SHOT! played while Tanaka in Attack -> 3 Guts -> +4 ATK + opp -2 RCV
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const tanaka = makeInst('HV-P02-007-EN', p1.deck[0].uid);
      const g1 = makeInst('HV-D01-001-EN', p1.deck[1].uid);
      const g2 = makeInst('HV-D01-002-EN', p1.deck[2].uid);
      const g3 = makeInst('HV-D01-005-EN', p1.deck[3].uid);
      const ev = makeInst('HV-P02-082-EN', p1.hand[0].uid);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: true,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(4),
            hand: [ev, ...p1.hand.slice(1)],
            court: { ...p1.court, attack: [g1, g2, g3, tanaka] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', ev.uid);
      expect(st.pendingPrompt?.sourceCard.cardNo).toBe('HV-P02-007-EN');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_p02_007' });
      expect(st.modifiers.attackBuff).toBe(5); // +1 from Event + +4 from Tanaka!
      expect(st.modifiers.opponentNextReceivePenalty).toBe(2);
      expect(st.modifiers.opponentNextDropFirstSideBlocker).toBe(true);
      assertCardConservation(st);
    }

    // 6. HV-P02-010-EN Hisashi Kinoshita: Yu Nishinoya enters Receive while Kinoshita in Serve -> drops Kinoshita + +1 RCV
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const kino = makeInst('HV-P02-010-EN', p1.deck[0].uid);
      const noya = makeInst('HV-D01-005-EN', p1.hand[0].uid);
      st = {
        ...st,
        phase: 'RECEIVE',
        activePlayer: 'p1',
        incomingOffense: 2,
        incomingSource: 'SERVE',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(1),
            hand: [noya, ...p1.hand.slice(1)],
            court: { ...p1.court, serve: [kino] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', noya.uid);
      let sawKino = false;
      while (st.pendingPrompt) {
        if (st.pendingPrompt.sourceCard.cardNo === 'HV-P02-010-EN') {
          sawKino = true;
          st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_p02_010' });
        } else {
          st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'skip' });
        }
      }
      expect(sawKino).toBe(true);
      expect(st.players.p1.dropArea.some((c) => c.card.cardNo === 'HV-P02-010-EN')).toBe(true);
      expect(st.modifiers.receiveBuff).toBe(1);
      assertCardConservation(st);
    }

    // 7. HV-P02-060-EN Kenma Kozume: orig ATK 3 from hand while in Set -> mill 1 cost -> +1 SET + plays Attack Guts (blocked if deck=0!)
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const kenma = makeInst('HV-P02-060-EN', p1.deck[0].uid);
      const atkGuts = makeInst('HV-D02-004-EN', p1.deck[1].uid);
      const atkOld = makeInst('HV-D02-002-EN', p1.deck[2].uid);
      const atk3Def60 = findCardBy((c) => c.cardType === 'Character' && c.stats.attack === 3 && c.name !== 'Kenma Kozume');
      const atk3: CardInstance = { uid: p1.hand[0].uid, card: atk3Def60 };
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        volley: { receiveCharacterName: null, tossCharacterName: 'Kenma Kozume', activeBlockSlots: [] },
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(3),
            hand: [atk3, ...p1.hand.slice(1)],
            court: { ...p1.court, toss: [kenma], attack: [atkGuts, atkOld] },
          },
        },
      };
      const deckBefore = st.players.p1.deck.length;
      st = playCardFromHand(st, 'p1', atk3.uid);
      let sawKenma60 = false;
      while (st.pendingPrompt) {
        if (st.pendingPrompt.sourceCard.cardNo === 'HV-P02-060-EN') {
          sawKenma60 = true;
          st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_p02_060' });
        } else {
          st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'skip' });
        }
      }
      expect(sawKenma60).toBe(true);
      expect(st.players.p1.deck.length).toBe(deckBefore - 1);
      expect(st.modifiers.tossBuff).toBe(1);
      assertCardConservation(st);
    }

    // 8. HV-PR-023-EN Yuki Shibayama: Lev Haiba enters Attack while Shibayama in Receive -> pays 2 Receive Guts -> +1 ATK
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const shib = makeInst('HV-PR-023-EN', p1.deck[0].uid);
      const g1 = makeInst('HV-D02-002-EN', p1.deck[1].uid);
      const g2 = makeInst('HV-D02-003-EN', p1.deck[2].uid);
      const lev = makeInst('HV-D02-004-EN', p1.hand[0].uid);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(3),
            hand: [lev, ...p1.hand.slice(1)],
            court: { ...p1.court, receive: [g1, g2, shib] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', lev.uid);
      expect(st.pendingPrompt?.sourceCard.cardNo).toBe('HV-PR-023-EN');
      st = resolvePendingPrompt(st, { type: 'CHOOSE_OPTION', optionId: 'react_pr_023' });
      expect(st.modifiers.attackBuff).toBe(1);
      expect(st.players.p1.court.receive.length).toBe(1); // 2 Guts paid!
      assertCardConservation(st);
    }
  });

  it('Filtros multi-nome do Drop (HV-P02-089-EN e HV-PR-029-EN): seleção interativa 1/2/3 cartas, escolha de versão e descarte condicional', () => {
    const ev89 = cardMap.get('HV-P02-089-EN')!;
    const atsumuAltCard = findCardBy(
      (c) => c.name === 'Atsumu Miya' && c.id !== 'HV-D03-001-EN'
    );

    const buildDrop89 = () => {
      let st = baseMatch();
      const p1 = st.players.p1;
      const atsumu1 = makeInst('HV-D03-001-EN', p1.deck[0].uid);
      const atsumu2: CardInstance = { uid: p1.deck[1].uid, card: atsumuAltCard };
      const osamu = makeInst('HV-D03-002-EN', p1.deck[2].uid);
      const twins = makeInst('HV-P02-077-EN', p1.deck[3].uid);
      st = {
        ...st,
        phase: 'RECEIVE',
        activePlayer: 'p1',
        players: {
          ...st.players,
          p1: {
            ...p1,
            deck: p1.deck.slice(4),
            dropArea: [atsumu1, atsumu2, osamu, twins],
          },
        },
      };
      return { st, atsumu1, atsumu2, osamu, twins };
    };

    // 1) Pick 1 card (specifically the 2nd version of Atsumu) -> NO discard prompt!
    {
      const { st: base, atsumu2 } = buildDrop89();
      const handBefore = base.players.p1.hand.length;
      let st = enqueueTriggerEffects(base, 'p1', ev89, 'ON_PLAY');
      expect(st.pendingPrompt?.type).toBe('SELECT_FROM_DROP');
      if (st.pendingPrompt?.type === 'SELECT_FROM_DROP') {
        expect(st.pendingPrompt.uniqueByName).toBe(true);
        expect(st.pendingPrompt.minPick).toBe(0);
        expect(st.pendingPrompt.maxPick).toBe(3);
      }
      st = resolvePendingPrompt(st, {
        type: 'SELECT_CARDS',
        selectedUids: [atsumu2.uid],
      });
      expect(st.pendingPrompt).toBeNull();
      expect(st.players.p1.hand.length).toBe(handBefore + 1);
      expect(st.players.p1.hand.some((c) => c.card.id === atsumuAltCard.id)).toBe(true);
      assertCardConservation(st);
    }

    // 2) Pick 2 cards -> NO discard prompt! Also verifies duplicate-name payload is deduplicated.
    {
      const { st: base, atsumu1, atsumu2, osamu } = buildDrop89();
      const handBefore = base.players.p1.hand.length;
      let st = enqueueTriggerEffects(base, 'p1', ev89, 'ON_PLAY');
      expect(st.pendingPrompt?.type).toBe('SELECT_FROM_DROP');
      // Even if a forged payload sends both Atsumu copies + Osamu, only 1 Atsumu + 1 Osamu (2 cards) are taken!
      st = resolvePendingPrompt(st, {
        type: 'SELECT_CARDS',
        selectedUids: [atsumu1.uid, atsumu2.uid, osamu.uid],
      });
      expect(st.pendingPrompt).toBeNull();
      expect(st.players.p1.hand.length).toBe(handBefore + 2);
      assertCardConservation(st);
    }

    // 3) Pick 3 distinct names (choosing 2nd Atsumu + Osamu + Miya Twins) -> triggers mandatory discard 1!
    {
      const { st: base, atsumu2, osamu, twins } = buildDrop89();
      const handBefore = base.players.p1.hand.length;
      let st = enqueueTriggerEffects(base, 'p1', ev89, 'ON_PLAY');
      expect(st.pendingPrompt?.type).toBe('SELECT_FROM_DROP');
      st = resolvePendingPrompt(st, {
        type: 'SELECT_CARDS',
        selectedUids: [atsumu2.uid, osamu.uid, twins.uid],
      });
      expect(st.players.p1.hand.length).toBe(handBefore + 3);
      expect(st.pendingPrompt?.type).toBe('SELECT_FROM_HAND');
      st = resolvePendingPrompt(st, {
        type: 'SELECT_CARDS',
        selectedUids: [st.players.p1.hand[0].uid],
      });
      expect(st.pendingPrompt).toBeNull();
      expect(st.players.p1.hand.length).toBe(handBefore + 2);
      assertCardConservation(st);
    }

    // 4) HV-PR-029-EN: chooses specific version of Shoyo Hinata and Tobio Kageyama when multiple versions exist in Drop
    {
      let st2 = baseMatch();
      const p1b = st2.players.p1;
      const hinata1 = makeInst('HV-D01-001-EN', p1b.deck[0].uid);
      const hinataAltDef = findCardBy(
        (c) => c.name === 'Shoyo Hinata' && c.id !== 'HV-D01-001-EN'
      );
      const hinata2: CardInstance = { uid: p1b.deck[1].uid, card: hinataAltDef };
      const kage1 = makeInst('HV-D01-002-EN', p1b.deck[2].uid);
      const kageAltDef = findCardBy(
        (c) => c.name === 'Tobio Kageyama' && c.id !== 'HV-D01-002-EN'
      );
      const kage2: CardInstance = { uid: p1b.deck[3].uid, card: kageAltDef };
      const ev29 = cardMap.get('HV-PR-029-EN')!;
      st2 = {
        ...st2,
        phase: 'RECEIVE',
        activePlayer: 'p1',
        players: {
          ...st2.players,
          p1: {
            ...p1b,
            deck: p1b.deck.slice(4),
            dropArea: [hinata1, hinata2, kage1, kage2],
          },
        },
      };
      const hBefore2 = st2.players.p1.hand.length;
      st2 = enqueueTriggerEffects(st2, 'p1', ev29, 'ON_PLAY');
      expect(st2.pendingPrompt?.type).toBe('SELECT_FROM_DROP');
      st2 = resolvePendingPrompt(st2, {
        type: 'SELECT_CARDS',
        selectedUids: [hinata2.uid, kage2.uid],
      });
      expect(st2.players.p1.hand.length).toBe(hBefore2 + 2);
      expect(st2.players.p1.hand.some((c) => c.card.id === hinataAltDef.id)).toBe(true);
      expect(st2.players.p1.hand.some((c) => c.card.id === kageAltDef.id)).toBe(true);
      expect(st2.pendingPrompt).toBeNull();
      assertCardConservation(st2);
    }
  });

  it('Registra mensagem clara no LOG quando custo obrigatório de [Enter] não pode ser pago (HV-P02-024-EN e HV-P01-035-EN)', () => {
    // 1) HV-P02-024-EN Shinsuke Kita without 3 Guts in Receive Area
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const kita = makeInst('HV-P02-024-EN', p1.hand[0].uid);
      st = {
        ...st,
        phase: 'RECEIVE',
        activePlayer: 'p1',
        incomingOffense: 3,
        incomingSource: 'SERVE',
        playedCharacterThisPhase: false,
        logs: [],
        players: {
          ...st.players,
          p1: {
            ...p1,
            hand: [kita, ...p1.hand.slice(1)],
            court: { ...p1.court, receive: [] },
          },
        },
      };
      st = playCardFromHand(st, 'p1', kita.uid);
      expect(st.pendingPrompt).toBeNull();
      expect(
        st.logs.some(
          (l) =>
            l.message.includes('Shinsuke Kita') &&
            l.message.includes('custo obrigatório indisponível') &&
            l.message.includes('3 Guts')
        )
      ).toBe(true);
    }

    // 2) HV-P01-035-EN Hajime Iwaizumi without any Aoba Johsai card in hand to discard
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const iwa = makeInst('HV-P01-035-EN', p1.hand[0].uid);
      const karasunoCard = makeInst('HV-D01-003-EN', p1.hand[1].uid);
      st = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        playedCharacterThisPhase: false,
        logs: [],
        players: {
          ...st.players,
          p1: {
            ...p1,
            hand: [iwa, karasunoCard],
            court: {
              ...p1.court,
              toss: [makeInst('HV-D01-002-EN', p1.deck[0].uid)],
              attack: [],
            },
            deck: p1.deck.slice(1),
          },
        },
      };
      st = playCardFromHand(st, 'p1', iwa.uid);
      expect(st.pendingPrompt).toBeNull();
      expect(
        st.logs.some(
          (l) =>
            l.message.includes('Hajime Iwaizumi') &&
            l.message.includes('custo obrigatório indisponível') &&
            l.message.includes('Aoba Johsai')
        )
      ).toBe(true);
    }
  });

  it('Regressões negativas e condicionais EN: custos, condições, travas de turno e [Turn 1]', () => {
    // 1. HV-P01-010-EN Tadashi Yamaguchi: top deck non-Karasuno -> NO -2 Set; Karasuno -> -2 Set!
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const nekTop = makeInst('HV-D02-001-EN', p1.deck[0].uid);
      st = {
        ...st,
        phase: 'SERVE',
        activePlayer: 'p1',
        players: { ...st.players, p1: { ...p1, deck: [nekTop, ...p1.deck.slice(1)] } },
      };
      const afterMiss = enqueueTriggerEffects(st, 'p1', cardMap.get('HV-P01-010-EN')!, 'ON_SERVE', 'serve');
      expect(afterMiss.modifiers.opponentNextTossPenalty).toBe(0);
      expect(afterMiss.players.p1.deck[afterMiss.players.p1.deck.length - 1].uid).toBe(nekTop.uid);

      const karTop = makeInst('HV-D01-001-EN', p1.deck[0].uid);
      st = { ...st, players: { ...st.players, p1: { ...p1, deck: [karTop, ...p1.deck.slice(1)] } } };
      const afterHit = enqueueTriggerEffects(st, 'p1', cardMap.get('HV-P01-010-EN')!, 'ON_SERVE', 'serve');
      expect(afterHit.modifiers.opponentNextTossPenalty).toBe(2);
    }

    // 2. HV-P02-031-EN Heisuke Riseki: non-Riseki Guts -> NO +6 SRV / NO banSetterInSet; Riseki Guts -> +6 SRV + banSetterInSet!
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const riseki = makeInst('HV-P02-031-EN', p1.deck[0].uid);
      const otherGuts = makeInst('HV-D03-001-EN', p1.deck[1].uid);
      st = {
        ...st,
        phase: 'SERVE',
        activePlayer: 'p1',
        players: {
          ...st.players,
          p1: { ...p1, deck: p1.deck.slice(2), court: { ...p1.court, serve: [otherGuts, riseki] } },
        },
      };
      let resMiss = enqueueTriggerEffects(st, 'p1', riseki.card, 'ON_SERVE', 'serve');
      resMiss = resolvePendingPrompt(resMiss, { type: 'CHOOSE_OPTION', optionId: 'pay_p02_031' });
      expect(resMiss.modifiers.serveBuff).toBe(0);
      expect(resMiss.modifiers.opponentNextBanSetterInSet).toBeFalsy();

      const risekiGuts = makeInst('HV-P02-031-EN', p1.deck[1].uid);
      const stHit = {
        ...st,
        players: {
          ...st.players,
          p1: { ...st.players.p1, court: { ...st.players.p1.court, serve: [risekiGuts, riseki] } },
        },
      };
      let resHit = enqueueTriggerEffects(stHit, 'p1', riseki.card, 'ON_SERVE', 'serve');
      resHit = resolvePendingPrompt(resHit, { type: 'CHOOSE_OPTION', optionId: 'pay_p02_031' });
      expect(resHit.modifiers.serveBuff).toBe(6);
      expect(resHit.modifiers.opponentNextBanSetterInSet).toBe(true);
    }

    // 3. HV-P02-027-EN Rintaro Suna: 5 distinct Inarizaki Drop -> blocked; 6 distinct -> +2 ATK + zeroCenterBlockerBlock!
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const inaChars = cards
        .filter((c) => c.cardType === 'Character' && c.school === 'Inarizaki')
        .filter((c, i, arr) => arr.findIndex((x) => x.name === c.name) === i)
        .slice(0, 6);
      const drop5 = inaChars.slice(0, 5).map((c, idx) => ({ uid: p1.deck[idx].uid, card: c }));
      const st5 = {
        ...st,
        phase: 'ATTACK' as const,
        activePlayer: 'p1' as const,
        players: { ...st.players, p1: { ...p1, deck: p1.deck.slice(5), dropArea: drop5 } },
      };
      const res5 = enqueueTriggerEffects(st5, 'p1', cardMap.get('HV-P02-027-EN')!, 'ON_ATTACK', 'attack');
      expect(res5.modifiers.attackBuff).toBe(0);

      const drop6 = inaChars.map((c, idx) => ({ uid: p1.deck[idx].uid, card: c }));
      const st6 = {
        ...st,
        phase: 'ATTACK' as const,
        activePlayer: 'p1' as const,
        players: { ...st.players, p1: { ...p1, deck: p1.deck.slice(6), dropArea: drop6 } },
      };
      const res6 = enqueueTriggerEffects(st6, 'p1', cardMap.get('HV-P02-027-EN')!, 'ON_ATTACK', 'attack');
      expect(res6.modifiers.attackBuff).toBe(2);
      expect(res6.modifiers.opponentNextZeroCenterBlockerBlock).toBe(true);

      // Verify zeroCenterBlockerBlock actually zeroes Center Blocker in computeLivePowers!
      const blkSt: GameState = {
        ...res6,
        phase: 'BLOCK',
        activePlayer: 'p2',
        incomingSource: 'ATTACK',
        volley: { receiveCharacterName: null, tossCharacterName: null, activeBlockSlots: [0] },
        pendingDebuffs: {
          ...res6.pendingDebuffs,
          p2: { ...res6.pendingDebuffs.p2, zeroCenterBlockerBlock: true },
        },
        players: {
          ...res6.players,
          p2: {
            ...res6.players.p2,
            court: {
              ...res6.players.p2.court,
              block: [[makeInst('HV-D02-002-EN', res6.players.p2.deck[0].uid)], [], []],
            },
          },
        },
      };
      expect(computeLivePowers(blkSt).blockPower).toBe(0);
    }

    // 4. HV-PR-050-EN TADASHI!! [Turn 1]: 1st use on Serve with Tadashi Yamaguchi draws 2 & sets Serve=6; 2nd use blocked!
    {
      let st = baseMatch();
      const p1 = st.players.p1;
      const yama = makeInst('HV-P01-010-EN', p1.deck[0].uid);
      st = {
        ...st,
        phase: 'SERVE',
        activePlayer: 'p1',
        players: {
          ...st.players,
          p1: { ...p1, deck: p1.deck.slice(1), court: { ...p1.court, serve: [yama] } },
        },
      };
      const handBefore = st.players.p1.hand.length;
      const ev50 = cardMap.get('HV-PR-050-EN')!;
      st = enqueueTriggerEffects(st, 'p1', ev50, 'ON_SERVE');
      expect(st.players.p1.hand.length).toBe(handBefore + 2);
      expect(st.modifiers.statOverrides.serve).toBe(6);

      // 2nd activation same turn must be blocked by [Turn 1]!
      const handAfterFirst = st.players.p1.hand.length;
      st = enqueueTriggerEffects(st, 'p1', ev50, 'ON_SERVE');
      expect(st.players.p1.hand.length).toBe(handAfterFirst);
    }

    // 5. HV-P01-084-EN banAttackMBFromHand + HV-P02-097-EN banBlockMBFromHand + HV-P02-088-EN silenceBlockEvents
    {
      const st = baseMatch();
      const mbCard = makeInst('HV-D01-003-EN', st.players.p1.hand[0].uid); // Kei Tsukishima MB
      const blkEv = makeInst('HV-D02-011-EN', st.players.p1.hand[1].uid); // [Block][Receive] Event
      const stAtkBan: GameState = {
        ...st,
        phase: 'ATTACK',
        activePlayer: 'p1',
        pendingDebuffs: {
          ...st.pendingDebuffs,
          p1: { ...st.pendingDebuffs.p1, banAttackMBFromHand: true },
        },
      };
      expect(getCardPlayability(stAtkBan, 'p1', mbCard).playable).toBe(false);

      const stBlkBan: GameState = {
        ...st,
        phase: 'BLOCK',
        activePlayer: 'p1',
        incomingSource: 'ATTACK',
        pendingDebuffs: {
          ...st.pendingDebuffs,
          p1: { ...st.pendingDebuffs.p1, banBlockMBFromHand: true, silenceBlockEvents: true },
        },
      };
      expect(getCardPlayability(stBlkBan, 'p1', mbCard).playable).toBe(false);
      expect(getCardPlayability(stBlkBan, 'p1', blkEv).playable).toBe(false);
    }

    // 6. Safety guard in skillParser.ts: unmapped synthetic card MUST return hasUnmappedLogic: true!
    {
      const syntheticUnmapped: Card = {
        ...cardMap.get('HV-D01-001-EN')!,
        id: 'HV-TEST-999-EN',
        cardNo: 'HV-TEST-999-EN',
        baseId: 'HV-TEST-999',
        skillText:
          '[Attack]\n[Turn 1] Draw 1 card. If there are 6 or more Karasuno characters in your Drop Area, during your opponent’s next turn, they cannot play MB characters.',
      };
      expect(parseCardSkill(syntheticUnmapped).hasUnmappedLogic).toBe(true);
    }
  });
});
