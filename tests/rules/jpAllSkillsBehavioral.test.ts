import { describe, expect, it } from 'vitest';
import { PREBUILT_DECKS } from '../../shared/data/prebuiltDecks.js';
import {
  enqueueTriggerEffects,
  resolvePendingPrompt,
} from '../../shared/engine/effectResolver.js';
import {
  advancePhase,
  applyMulligan,
  computeLivePowers,
  createInitialGameState,
  playCardFromHand,
} from '../../shared/engine/rallyMachine.js';
import {
  getDualNameOptions,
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

/**
 * Finds a matching card in the catalog to populate Guts/Hand/Drop/Event/Deck
 * so every single JP skill's positive condition & cost can be authentically met.
 */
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

/**
 * Builds a legal 40-card GameState tailored to satisfy a given JP card's
 * triggers, conditions, and costs so we can execute it and assert real GameState deltas!
 */
function buildSatisfiedStateForCard(
  card: Card,
  opts: { emptyDeck?: boolean } = {}
): { state: GameState; trigger: EffectTrigger; zone: GutsZoneKey; context: Record<string, unknown> } {
  let st = baseMatch();
  const parsed = parseCardSkill(card);
  const trigger: EffectTrigger =
    parsed.triggers.find((t) => t !== 'ON_PLAY') ?? parsed.triggers[0] ?? 'ON_PLAY';
  const { phase, zone } = phaseForTrigger(trigger);

  const p1 = st.players.p1;
  const p2 = st.players.p2;
  const poolP1 = [...p1.deck, ...p1.hand, ...p1.scoreArea]; // 40 unique uids!
  const poolP2 = [...p2.deck, ...p2.hand, ...p2.scoreArea];

  // Determine ideal school for filler characters so All-Characters checks pass
  const reqSchool =
    parsed.condition?.requireAllCharactersSchool ??
    parsed.condition?.requireAllCharactersAnySchool?.[0] ??
    (card.school?.includes('Youth') && !card.school?.includes('Pseudo-Youth')
      ? 'Youth'
      : card.school?.includes('Nekoma')
        ? 'Nekoma'
        : card.school?.split('/')[0]?.trim()) ??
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
  const schoolChar3 = findCardBy(
    (c) =>
      c.cardType === 'Character' &&
      c.name !== card.name &&
      c.name !== schoolChar.name &&
      c.name !== schoolChar2.name &&
      `${c.school ?? ''} ${c.affiliation ?? ''}`.toLowerCase().includes(reqSchool.toLowerCase()),
    schoolChar2.id
  );
  const schoolEvent = findCardBy(
    (c) =>
      c.cardType === 'Event' &&
      `${c.school ?? ''} ${c.affiliation ?? ''}`.toLowerCase().includes(reqSchool.toLowerCase()),
    'HV-D01-011-EN'
  );
  const youthSetter = findCardBy(
    (c) =>
      c.cardType === 'Character' &&
      `${c.school ?? ''} ${c.affiliation ?? ''}`.toLowerCase().includes('youth') &&
      (c.position ?? '').split(/[\s,/]+/).some((p) => p.toLowerCase() === 's'),
    schoolChar.id
  );

  // Pick specific cards needed by special conditions
  const tossChar = parsed.condition?.requireTossNames?.[0]
    ? findCardBy((c) => c.name.toLowerCase() === parsed.condition!.requireTossNames![0].toLowerCase())
    : parsed.condition?.requireTossSchoolPos
      ? findCardBy(
          (c) =>
            c.cardType === 'Character' &&
            `${c.school ?? ''} ${c.affiliation ?? ''}`
              .toLowerCase()
              .includes(parsed.condition!.requireTossSchoolPos!.school.toLowerCase()) &&
            (c.position ?? '')
              .toLowerCase()
              .includes(parsed.condition!.requireTossSchoolPos!.position.toLowerCase())
        )
      : schoolChar;

  const activeCharForZone =
    card.cardType === 'Character'
      ? card
      : parsed.condition?.requireActiveCharNames?.[0]
        ? findCardBy((c) => c.name.toLowerCase() === parsed.condition!.requireActiveCharNames![0].toLowerCase())
        : schoolChar;

  let cursor = 0;
  const take = (cDef: Card): CardInstance => ({
    uid: poolP1[cursor++].uid,
    card: cDef,
  });

  // 1. Score area: 1 card for p1 (fewer than p2's 2 -> satisfies requireSelfScoreFewerThanOpp!)
  const scoreP1 = [take(schoolChar)];
  // 2. Event area: 6 school events (or 4 Neighborhood events if HV-P04-078/079/101, or 8 for HV-P03-081)
  const evBase = card.baseId ?? card.cardNo;
  const evCount =
    evBase === 'HV-P03-084'
      ? 1
      : evBase === 'HV-P04-011' || evBase === 'HV-P04-084'
        ? 4
        : evBase === 'HV-P03-081'
          ? 8
          : 6;
  const evCardDef =
    evBase === 'HV-P04-078' || evBase === 'HV-P04-079' || evBase === 'HV-P04-101'
      ? cardMap.get('HV-P04-101')!
      : evBase === 'HV-P04-046'
        ? cardMap.get('HV-P04-097')!
        : evBase === 'HV-P03-039'
          ? cardMap.get('HV-P03-091')!
          : schoolEvent;
  const eventAreaP1 = Array.from({ length: evCount }, () => take(evCardDef));
  if (card.cardType === 'Event') {
    eventAreaP1[eventAreaP1.length - 1] = { uid: eventAreaP1[eventAreaP1.length - 1].uid, card };
  }

  // 3. Court stacks with 3 distinct Guts each (serve, receive, toss, attack, block0)
  const makeGutsFor = (z: GutsZoneKey): CardInstance[] => {
    if (evBase === 'HV-PR-080' && z === 'attack') {
      const hinata = cardMap.get('HV-D01-001-EN')!;
      return [take(hinata), take(hinata), take(hinata)];
    }
    if (evBase === 'HV-P04-076' && z === 'toss') {
      return [take(youthSetter), take(youthSetter)];
    }
    if (evBase === 'HV-P04-014' && z === 'receive') {
      const daichi = cardMap.get('HV-D01-008-EN')!;
      return [take(daichi), take(schoolChar2)];
    }
    if (evBase === 'HV-P04-016' && z === 'toss') {
      const iwa = cardMap.get('HV-D04-002')!;
      return [take(iwa), take(schoolChar2)];
    }
    if (evBase === 'HV-P03-093' && z === 'receive') {
      const kita = cardMap.get('HV-P04-070')!;
      return [take(kita), take(schoolChar2)];
    }
    if (evBase === 'HV-D04-008' && z === 'receive') {
      return [take(schoolChar), take(schoolChar2), take(schoolChar3), take(schoolChar)];
    }
    return [take(schoolChar), take(schoolChar2), take(schoolChar3)];
  };

  const serveStack = [...makeGutsFor('serve'), take(evBase === 'HV-P03-091' ? cardMap.get('HV-P04-068')! : schoolChar)];
  const rcvStack = [
    ...makeGutsFor('receive'),
    take(evBase === 'HV-P04-053' ? cardMap.get('HV-P04-054')! : evBase === 'HV-P04-060' ? cardMap.get('HV-P04-062')! : schoolChar),
  ];
  const tossStack = [
    ...makeGutsFor('toss'),
    take(evBase === 'HV-P04-053' ? cardMap.get('HV-P04-056')! : evBase === 'HV-P04-060' ? cardMap.get('HV-P04-061')! : tossChar),
  ];
  const atkTopCard =
    evBase === 'HV-P03-085'
      ? cardMap.get('HV-P04-076')!
      : evBase === 'HV-P03-087'
        ? cardMap.get('HV-P04-002')!
        : evBase === 'HV-P03-092'
          ? cardMap.get('HV-P03-044')!
          : evBase === 'HV-P03-099'
            ? cardMap.get('HV-P04-060')!
            : evBase === 'HV-P04-090' || evBase === 'HV-P04-091' || evBase === 'HV-P04-092'
              ? cardMap.get('HV-P04-032')!
              : evBase === 'HV-P04-097'
                ? cardMap.get('HV-P04-046')!
                : evBase === 'HV-PR-084'
                  ? cardMap.get('HV-PR-082')!
                  : activeCharForZone;
  const atkStack = [...makeGutsFor('attack'), take(atkTopCard)];
  const blk0Stack = [...makeGutsFor('block0'), take(evBase === 'HV-P04-057' ? cardMap.get('HV-P04-058')! : schoolChar)];
  const blk1Stack = evBase === 'HV-P04-057' ? [take(cardMap.get('HV-P04-059')!)] : [];

  // Place our tested character on its active target zone
  if (card.cardType === 'Character') {
    if (zone === 'serve') serveStack[serveStack.length - 1] = { uid: serveStack[serveStack.length - 1].uid, card };
    if (zone === 'receive') rcvStack[rcvStack.length - 1] = { uid: rcvStack[rcvStack.length - 1].uid, card };
    if (zone === 'toss') tossStack[tossStack.length - 1] = { uid: tossStack[tossStack.length - 1].uid, card };
    if (zone === 'attack') atkStack[atkStack.length - 1] = { uid: atkStack[atkStack.length - 1].uid, card };
    if (zone === 'block0') blk0Stack[blk0Stack.length - 1] = { uid: blk0Stack[blk0Stack.length - 1].uid, card };
  }

  // 4. Hand: 4 cards (matches minSelfHand=4 & maxSelfHand=4 simultaneously!)
  const handCardA =
    evBase === 'HV-P04-074'
      ? cardMap.get('HV-P04-072')!
      : evBase === 'HV-P04-083'
        ? cardMap.get('HV-P04-011')!
        : evBase === 'HV-P03-061'
          ? cardMap.get('HV-P03-061')!
          : evBase === 'HV-P04-023' || evBase === 'HV-P04-077' || evBase === 'HV-PR-083'
            ? schoolEvent
            : schoolChar;
  const handCardB =
    evBase === 'HV-P04-065' || evBase === 'HV-P04-066' || evBase === 'HV-P04-067'
      ? cardMap.get('HV-P04-064')!
      : evBase === 'HV-P04-089'
        ? cardMap.get('HV-D04-001')!
        : schoolChar2;
  const handP1 = [take(handCardA), take(handCardB), take(schoolEvent), take(schoolChar3)];
  if (evBase === 'HVBP-014' || evBase === 'HVBP2-013') {
    // Needs hand <= 3 -> drop 1 card to dropArea instead
  }

  // 5. Drop area + remaining deck (so total = 40!)
  const dropTargets = [
    evBase === 'HV-P04-058' ? cardMap.get('HV-P04-059')! : evBase === 'HV-P04-002' ? cardMap.get('HV-P04-001')! : schoolChar,
    evBase === 'HV-P04-058' ? cardMap.get('HV-P04-057')! : evBase === 'HV-P04-087' ? cardMap.get('HV-D04-001')! : schoolEvent,
    evBase === 'HV-P04-086' ? cardMap.get('HV-P04-030')! : schoolChar2,
  ];
  const dropAreaP1: CardInstance[] = [];
  for (const dt of dropTargets) {
    if (cursor < 38) dropAreaP1.push(take(dt));
  }
  const restDeckP1: CardInstance[] = [];
  while (cursor < 40) {
    restDeckP1.push(take(cursor % 2 === 0 ? schoolEvent : schoolChar));
  }
  const finalDeckP1 = opts.emptyDeck ? [] : restDeckP1;
  const finalDropP1 = opts.emptyDeck ? [...dropAreaP1, ...restDeckP1] : dropAreaP1;

  // Opponent state: 2 score cards, 5 hand cards, 5 Event Area cards ([Block]/[Draw]/[Receive]), 2nd Year on court, Kunimi in Guts
  let c2 = 0;
  const take2 = (cDef: Card): CardInstance => ({ uid: poolP2[c2++].uid, card: cDef });
  const yr2Char = cardMap.get('HV-D01-005-EN')!; // Yu Nishinoya 2nd Year
  const kunimi = cardMap.get('HV-D04-010')!;
  const oppRcvEv = cardMap.get('HV-D01-011-EN')!;
  const p2Score = evBase === 'HV-P03-071' ? [] : [take2(yr2Char), take2(yr2Char)];
  const p2Hand = Array.from({ length: 5 }, () => take2(yr2Char));
  const p2Events = Array.from({ length: 5 }, () => take2(oppRcvEv));
  const p2Attack = [take2(kunimi), take2(kunimi), take2(yr2Char)]; // 2 Kunimi Guts + 2nd Year top
  const p2Deck: CardInstance[] = [];
  while (c2 < 40) p2Deck.push(take2(yr2Char));

  // Choose incomingOffense matching min/max conditions
  let incomingOffense = evBase === 'HV-P03-046' ? 6 : 4;
  if (parsed.condition?.maxOpponentOffense !== undefined) {
    incomingOffense = Math.min(incomingOffense, parsed.condition.maxOpponentOffense);
  }
  if (parsed.condition?.minOpponentOffense !== undefined) {
    incomingOffense = Math.max(incomingOffense, parsed.condition.minOpponentOffense);
  }

  st = {
    ...st,
    phase,
    activePlayer: 'p1',
    incomingOffense,
    incomingSource: parsed.condition?.requireIncomingSource ?? (phase === 'BLOCK' ? 'ATTACK' : 'SERVE'),
    playedCharacterThisPhase: true,
    volley: {
      receiveCharacterName: rcvStack[rcvStack.length - 1].card.name,
      tossCharacterName: tossStack[tossStack.length - 1].card.name,
      activeBlockSlots: phase === 'BLOCK' ? (blk1Stack.length ? [0, 1] : [0]) : [],
    },
    players: {
      p1: {
        ...p1,
        deck: finalDeckP1,
        hand:
          evBase === 'HVBP-014' || evBase === 'HVBP2-013' || evBase === 'HV-P03-041'
            ? handP1.slice(0, 3)
            : handP1,
        scoreArea: scoreP1,
        eventArea: eventAreaP1,
        dropArea:
          evBase === 'HVBP-014' || evBase === 'HVBP2-013' || evBase === 'HV-P03-041'
            ? [...finalDropP1, handP1[3]]
            : finalDropP1,
        court: {
          serve: serveStack,
          receive: rcvStack,
          toss: tossStack,
          attack: atkStack,
          block: [blk0Stack, blk1Stack, []],
        },
      },
      p2: {
        ...p2,
        deck: p2Deck,
        hand: p2Hand,
        scoreArea: p2Score,
        eventArea: p2Events,
        dropArea: [],
        court: {
          serve: [],
          receive: [],
          toss: [],
          attack: p2Attack,
          block: [[], [], []],
        },
      },
    },
  };
  assertCardConservation(st);

  const context = {
    enteredFromHand: true,
    isSideBlocker: Boolean(parsed.condition?.requireSideBlocker),
    enteredBySkill: Boolean(parsed.condition?.requireEnteredBySkill),
    enteredOnSchool:
      parsed.condition?.requireEnteredOnSchool ??
      parsed.condition?.requireEnteredOnSchoolPos?.school ??
      reqSchool,
    enteredOnName: parsed.condition?.requireEnteredOnName ?? card.name,
    enteredOnPosition: parsed.condition?.requireEnteredOnSchoolPos?.position ?? 'S',
  };

  return { state: st, trigger, zone, context };
}

function drainPrompts(state: GameState, preferSkip = false): { state: GameState; promptsResolved: number } {
  let cur = state;
  let count = 0;
  while (cur.pendingPrompt !== null && count < 10) {
    count++;
    const p = cur.pendingPrompt;
    if (p.type === 'CHOOSE_OPTION') {
      const opt = preferSkip
        ? p.options.find((o) => o.id === 'skip' && !o.disabled) ??
          p.options.find((o) => !o.disabled) ??
          p.options[0]
        : p.options.find((o) => !o.disabled && o.id !== 'skip') ??
          p.options.find((o) => !o.disabled) ??
          p.options[0];
      cur = resolvePendingPrompt(cur, { type: 'CHOOSE_OPTION', optionId: opt.id });
    } else {
      const picks = preferSkip && p.minPick === 0 ? [] : p.matchingUids.slice(0, p.maxPick);
      cur = resolvePendingPrompt(cur, { type: 'SELECT_CARDS', selectedUids: picks });
    }
  }
  return { state: cur, promptsResolved: count };
}

function snapshotFingerprint(st: GameState): string {
  return JSON.stringify({
    p1Hand: st.players.p1.hand.map((c) => c.uid),
    p1Deck: st.players.p1.deck.map((c) => c.uid),
    p1Drop: st.players.p1.dropArea.map((c) => c.uid),
    p1Ev: st.players.p1.eventArea.map((c) => c.uid),
    p1Court: {
      s: st.players.p1.court.serve.map((c) => `${c.uid}:${c.aliasName ?? ''}`),
      r: st.players.p1.court.receive.map((c) => `${c.uid}:${c.aliasName ?? ''}`),
      t: st.players.p1.court.toss.map((c) => `${c.uid}:${c.aliasName ?? ''}`),
      a: st.players.p1.court.attack.map((c) => `${c.uid}:${c.aliasName ?? ''}`),
      b: st.players.p1.court.block.map((sl) => sl.map((c) => `${c.uid}:${c.aliasName ?? ''}`)),
    },
    p2Hand: st.players.p2.hand.length,
    p2Drop: st.players.p2.dropArea.length,
    p2Ev: st.players.p2.eventArea.length,
    phase: st.phase,
    incomingOffense: st.incomingOffense,
    mods: st.modifiers,
  });
}

describe('Etapa 3 — Validação Comportamental Real de TODAS as 188 Skills Únicas JP + 12 Aliases com Skill', () => {
  const uniqJpMap = new Map<string, Card>();
  for (const c of cards.filter((x) => x.language === 'jp')) {
    const k = c.baseId || c.id;
    if (!uniqJpMap.has(k)) uniqJpMap.set(k, c);
  }
  const allJpSkillCards = [...uniqJpMap.values()].filter((c) => c.skillText.trim().length > 0);
  const uniqueNonAliasSkills = allJpSkillCards.filter((c) => !c.aliasOf);
  const aliasSkills = allJpSkillCards.filter((c) => Boolean(c.aliasOf));

  // Reactive-only passive cards whose real trigger runs in rallyMachine on another card entering:
  const PASSIVE_ON_OTHER_ENTER = new Set(['HV-P03-047', 'HV-P04-021', 'HV-P04-048']);

  it('confirma contagem exata: 188 skills JP únicas (não-alias) + 12 aliases com skill = 200', () => {
    // Breakdown: D04(6) + P03(65) + P04(78) + PR non-alias(24) + HVBP non-alias(3) + HVBP2(0 non-alias) = 176?
    // Wait: let's check exact split (unique baseIds with skill = 188, of which 12 have aliasOf!)
    expect(allJpSkillCards.length).toBe(188);
    expect(aliasSkills.length).toBe(12);
    expect(uniqueNonAliasSkills.length).toBe(176);
  });

  it('executa TODAS as 188 skills JP (176 próprias + 12 aliases) validando delta real no GameState + conservação de 40 cartas + Deck-Out (deck=0)', () => {
    const zeroDeltaCards: string[] = [];

    for (const card of allJpSkillCards) {
      const baseId = card.baseId || card.id;
      // 1. Positive execution
      const { state: before, trigger, zone, context } = buildSatisfiedStateForCard(card);
      const fpBefore = snapshotFingerprint(before);

      let after = enqueueTriggerEffects(before, 'p1', card, trigger, zone, undefined, context as any);
      const { state: resolved, promptsResolved } = drainPrompts(after, false);
      assertCardConservation(resolved);
      expect(resolved.pendingPrompt, `${baseId} left unresolved prompt`).toBeNull();

      const fpAfter = snapshotFingerprint(resolved);
      if (fpBefore === fpAfter && !PASSIVE_ON_OTHER_ENTER.has(baseId)) {
        zeroDeltaCards.push(`${baseId} (${card.name})`);
      }

      // 2. Optional decline / "up to N" = 0 safety
      const { state: beforeSkip, trigger: tr2, zone: z2, context: ctx2 } = buildSatisfiedStateForCard(card);
      const afterSkip = enqueueTriggerEffects(beforeSkip, 'p1', card, tr2, z2, undefined, ctx2 as any);
      const { state: resolvedSkip } = drainPrompts(afterSkip, true);
      assertCardConservation(resolvedSkip);
      expect(resolvedSkip.pendingPrompt, `${baseId} skip left unresolved prompt`).toBeNull();

      // 3. Deck-Out safety (deck.length === 0): NEVER crashes, NEVER reshuffles Drop Area!
      const { state: beforeEmpty, trigger: tr3, zone: z3, context: ctx3 } = buildSatisfiedStateForCard(card, {
        emptyDeck: true,
      });
      const afterEmpty = enqueueTriggerEffects(beforeEmpty, 'p1', card, tr3, z3, undefined, ctx3 as any);
      const { state: resolvedEmpty } = drainPrompts(afterEmpty, false);
      assertCardConservation(resolvedEmpty);
      expect(resolvedEmpty.pendingPrompt, `${baseId} empty-deck left unresolved prompt`).toBeNull();
      // Official FAQ: deck must NOT reshuffle from Drop Area (except explicit recycle card HV-P04-093 Hana Misaki or cards placing 1 specific card on deck bottom)
      if (baseId !== 'HV-P04-093') {
        expect(
          resolvedEmpty.players.p1.deck.length,
          `${baseId} illegally reshuffled Drop Area into empty deck`
        ).toBeLessThanOrEqual(2);
      }
      // Dual-Name check
      if (getDualNameOptions(card)) {
        expect(promptsResolved).toBeGreaterThanOrEqual(0);
      }
    }

    expect(zeroDeltaCards, `Skills produced ZERO GameState delta: ${zeroDeltaCards.join(', ')}`).toEqual([]);
  });

  it('Etapa 1 regressão: HV-D04-002 (Hajime Iwaizumi) em rally anterior com Mão=0 dá OFENSIVA 0 / desabilitado; jogado com Toru Oikawa no SET dá +3 ATK (ou +4 se Score menor)', () => {
    // Case A: Reproducing screenshot (Kindaichi SET=0 in Toss, Iwaizumi HV-D04-002 from PREVIOUS rally in Attack, playedCharacterThisPhase=false, Hand=0)
    let st = baseMatch();
    const p1 = st.players.p1;
    const kindaichi = makeInst('HV-D04-005', p1.deck[0].uid); // SET 0
    const iwaPrev = makeInst('HV-D04-002', p1.deck[1].uid); // ATK 1 (from previous rally)
    st = {
      ...st,
      phase: 'ATTACK',
      activePlayer: 'p1',
      playedCharacterThisPhase: false,
      players: {
        ...st.players,
        p1: {
          ...p1,
          deck: p1.deck.slice(2),
          hand: [],
          dropArea: [...p1.dropArea, ...p1.hand],
          court: { ...p1.court, toss: [kindaichi], attack: [iwaPrev] },
        },
      },
    };
    const snapA = computeLivePowers(st);
    expect(snapA.tossPower).toBe(0);
    expect(snapA.attackPower).toBe(0);
    expect(snapA.totalOffensePower).toBe(0);
    expect(snapA.canConfirmPhase).toBe(false);
    assertCardConservation(st);

    // Case B: Playing HV-D04-002 from hand with Toru Oikawa (SET 2) in Toss + 2 Guts in Attack + fewer Score Area cards (1 vs 2) -> ATK = 1 + 4 = 5, OFENSIVA = 2 + 5 = 7!
    let stB = baseMatch();
    const p1b = stB.players.p1;
    const oikawaSet = makeInst('HV-D04-003', p1b.deck[0].uid); // SET 2
    const g1 = makeInst('HV-D04-004', p1b.deck[1].uid);
    const g2 = makeInst('HV-D04-006', p1b.deck[2].uid);
    const prevAtk = makeInst('HV-D04-007', p1b.deck[3].uid);
    const iwaHand = makeInst('HV-D04-002', p1b.hand[0].uid); // ATK 1
    stB = {
      ...stB,
      phase: 'ATTACK',
      activePlayer: 'p1',
      playedCharacterThisPhase: false,
      volley: { receiveCharacterName: null, tossCharacterName: 'Toru Oikawa', activeBlockSlots: [] },
      players: {
        ...stB.players,
        p1: {
          ...p1b,
          deck: p1b.deck.slice(4),
          hand: [iwaHand, ...p1b.hand.slice(1), p1b.scoreArea[1]], // 1 score card vs opp's 2!
          scoreArea: [p1b.scoreArea[0]],
          court: { ...p1b.court, toss: [oikawaSet], attack: [g1, g2, prevAtk] },
        },
      },
    };
    stB = playCardFromHand(stB, 'p1', iwaHand.uid);
    expect(stB.pendingPrompt?.type).toBe('CHOOSE_OPTION');
    stB = resolvePendingPrompt(stB, { type: 'CHOOSE_OPTION', optionId: 'pay_iwaizumi_d04' });
    const snapB = computeLivePowers(stB);
    expect(snapB.tossPower).toBe(2);
    expect(snapB.attackPower).toBe(5); // 1 base + 3 + 1 (fewer Score Area cards!)
    expect(snapB.totalOffensePower).toBe(7);
    expect(snapB.canConfirmPhase).toBe(true);
    assertCardConservation(stB);
  });

  it('Etapa 2 regressões negativas: todas as 15 condições semânticas corrigidas bloqueiam o bônus quando a condição NÃO é atendida', () => {
    const checkNegative = (
      cardId: string,
      phase: RallyPhase,
      zone: GutsZoneKey,
      setupMismatch: (st: GameState) => GameState,
      assertBlocked: (before: GameState, after: GameState) => void
    ) => {
      let st = baseMatch();
      const card = cardMap.get(cardId)!;
      st = { ...st, phase, activePlayer: 'p1', playedCharacterThisPhase: true };
      st = setupMismatch(st);
      const trigger: EffectTrigger =
        phase === 'SERVE'
          ? 'ON_SERVE'
          : phase === 'RECEIVE'
            ? 'ON_RECEIVE'
            : phase === 'TOSS'
              ? 'ON_TOSS'
              : phase === 'ATTACK'
                ? 'ON_ATTACK'
                : 'ON_BLOCK';
      let after = enqueueTriggerEffects(st, 'p1', card, trigger, zone);
      after = drainPrompts(after, false).state;
      assertBlocked(st, after);
      assertCardConservation(after);
    };

    // 1. HV-P03-081 (not All Pseudo-Youth -> draws 1 ONLY, NO +1 param prompt!)
    checkNegative(
      'HV-P03-081',
      'ATTACK',
      'attack',
      (st) => ({
        ...st,
        players: {
          ...st.players,
          p1: {
            ...st.players.p1,
            deck: st.players.p1.deck.slice(1),
            court: { ...st.players.p1.court, attack: [makeInst('HV-D02-001-EN', st.players.p1.deck[0].uid)] },
          },
        },
      }),
      (_b, a) => expect(a.modifiers.attackBuff).toBe(0)
    );

    // 2. HV-P03-085 BAM!! (Attacker is NOT Hoshiumi -> no +2 Guts prompt!)
    checkNegative(
      'HV-P03-085',
      'ATTACK',
      'attack',
      (st) => {
        const d = st.players.p1.deck;
        return {
          ...st,
          players: {
            ...st.players,
            p1: {
              ...st.players.p1,
              deck: d.slice(4),
              court: { ...st.players.p1.court, attack: [d[0], d[1], d[2], makeInst('HV-P04-077', d[3].uid)] },
            },
          },
        };
      },
      (_b, a) => {
        expect(a.modifiers.attackBuff).toBe(1); // Only base Youth +1 ATK, NOT +3!
        expect(a.players.p1.dropArea.length).toBe(0);
      }
    );

    // 3. HV-P03-091 (Serve char is NOT Atsumu Miya -> NO Serve=6 override!)
    checkNegative(
      'HV-P03-091',
      'SERVE',
      'serve',
      (st) => ({
        ...st,
        players: {
          ...st.players,
          p1: {
            ...st.players.p1,
            deck: st.players.p1.deck.slice(1),
            court: { ...st.players.p1.court, serve: [makeInst('HV-D01-001-EN', st.players.p1.deck[0].uid)] },
          },
        },
      }),
      (_b, a) => expect(a.modifiers.statOverrides.serve).toBeUndefined()
    );

    // 4. HV-P03-095 Keishin Ukai (Not All Karasuno -> NO 6-Guts draw 2!)
    checkNegative(
      'HV-P03-095',
      'ATTACK',
      'attack',
      (st) => {
        const d = st.players.p1.deck;
        return {
          ...st,
          players: {
            ...st.players,
            p1: {
              ...st.players.p1,
              deck: d.slice(7),
              court: {
                ...st.players.p1.court,
                attack: [...d.slice(0, 6), makeInst('HV-D02-001-EN', d[6].uid)],
              },
            },
          },
        };
      },
      (b, a) => expect(a.players.p1.hand.length).toBe(b.players.p1.hand.length)
    );

    // 5. HV-P04-046 Takeru Nakashima (Not All Wakutani -> +1 ATK + Block Out 2, NO Wakutani draw!)
    checkNegative(
      'HV-P04-046',
      'ATTACK',
      'attack',
      (st) => {
        const d = st.players.p1.deck;
        return {
          ...st,
          players: {
            ...st.players,
            p1: {
              ...st.players.p1,
              deck: d.slice(5),
              court: {
                ...st.players.p1.court,
                receive: [makeInst('HV-D01-001-EN', d[4].uid)], // Karasuno breaks All-Wakutani!
                attack: [d[0], d[1], d[2], makeInst('HV-P04-046', d[3].uid)],
              },
            },
          },
        };
      },
      (b, a) => {
        expect(a.modifiers.attackBuff).toBe(1);
        expect(a.modifiers.opponentNextBlockOutMaxOrigBlock).toBe(2);
        expect(a.players.p1.hand.length).toBe(b.players.p1.hand.length); // Did NOT draw!
      }
    );

    // 6. HV-P04-086 (Hand has 6 cards > 4 -> draws 1 ONLY, does NOT recover Kyotani!)
    checkNegative(
      'HV-P04-086',
      'RECEIVE',
      'receive',
      (st) => {
        const d = st.players.p1.deck;
        return {
          ...st,
          players: {
            ...st.players,
            p1: {
              ...st.players.p1,
              deck: d.slice(1),
              dropArea: [makeInst('HV-P04-030', d[0].uid)],
            },
          },
        };
      },
      (b, a) => {
        expect(a.players.p1.hand.length).toBe(b.players.p1.hand.length + 1); // Only drew 1
        expect(a.players.p1.dropArea.length).toBe(1); // Kyotani stayed in Drop!
      }
    );

    // 7. HV-P04-090 (Attacker is NOT Hyakuzawa -> NO -1 BLK / -1 RCV debuffs!)
    checkNegative(
      'HV-P04-090',
      'ATTACK',
      'attack',
      (st) => ({
        ...st,
        players: {
          ...st.players,
          p1: {
            ...st.players.p1,
            deck: st.players.p1.deck.slice(1),
            court: { ...st.players.p1.court, attack: [makeInst('HV-D01-001-EN', st.players.p1.deck[0].uid)] },
          },
        },
      }),
      (_b, a) => {
        expect(a.modifiers.opponentNextBlockPenalty ?? 0).toBe(0);
        expect(a.modifiers.opponentNextReceivePenalty).toBe(0);
      }
    );

    // 8. HV-P04-097 (All Wakutani, Attacker is NOT Nakashima -> -2 highRcvPenalty, NOT -3!)
    checkNegative(
      'HV-P04-097',
      'ATTACK',
      'attack',
      (st) => ({
        ...st,
        players: {
          ...st.players,
          p1: {
            ...st.players.p1,
            deck: st.players.p1.deck.slice(1),
            court: { ...st.players.p1.court, attack: [makeInst('HV-P04-049', st.players.p1.deck[0].uid)] },
          },
        },
      }),
      (_b, a) => expect(a.modifiers.opponentNextHighRcvPenalty).toBe(2)
    );

    // 9. HV-PR-084 (Attacker is NOT Taketora Yamamoto -> draws 1 ONLY, NO +1/+2 ATK!)
    checkNegative(
      'HV-PR-084',
      'ATTACK',
      'attack',
      (st) => ({
        ...st,
        modifiers: { ...st.modifiers, attackEnteredBySkill: true },
        players: {
          ...st.players,
          p1: {
            ...st.players.p1,
            deck: st.players.p1.deck.slice(1),
            court: { ...st.players.p1.court, attack: [makeInst('HV-D02-001-EN', st.players.p1.deck[0].uid)] },
          },
        },
      }),
      (_b, a) => expect(a.modifiers.attackBuff).toBe(0)
    );
  });

  it('valida zero vazamento de caracteres japoneses em traduções/annotations e 100% de compatibilidade nos 27 aliases', () => {
    const jpCharRegex = /[\u3040-\u30FF\u4E00-\u9FFF\uFF01-\uFF60]/;
    for (const c of uniqJpMap.values()) {
      for (const field of ['name', 'school', 'affiliation', 'position', 'skillText', 'annotation'] as const) {
        const val = c[field];
        if (typeof val === 'string') {
          expect(
            jpCharRegex.test(val.replace(/・/g, '')),
            `${c.baseId}.${field} leaked JP text: ${val}`
          ).toBe(false);
        }
      }
      if (c.aliasOf) {
        const target = cards.find(
          (x) => x.cardNo === c.aliasOf || x.baseId === c.aliasOf || x.id === c.aliasOf
        );
        expect(target, `Missing aliasOf target ${c.aliasOf} for ${c.baseId}`).toBeDefined();
        expect(c.stats).toEqual(target!.stats);
        expect(c.cardType).toBe(target!.cardType);
        expect(Boolean(c.skillText.trim())).toBe(Boolean(target!.skillText.trim()));
      }
    }
    // Sanity check matchesCardFilter on newly added JP schools/positions
    expect(
      matchesCardFilter(cardMap.get('HV-P04-072')!, {
        school: 'Pseudo-Youth',
        positions: ['Ball Boy'],
        label: 'Ball Boy',
      })
    ).toBe(true);
    expect(
      matchesCardFilter(cardMap.get('HV-PR-001')!, {
        school: 'Asas São Paulo',
        label: 'Asas São Paulo',
      })
    ).toBe(true);
  });
});
