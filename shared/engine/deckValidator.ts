import type { Card } from '../types/card.js';
import type { DeckEntry, DeckList, DeckValidationResult } from '../types/game.js';

export const DECK_SIZE = 40;
export const MAX_EVENTS_PER_DECK = 8;

export function buildCardMap(cards: Card[]): Map<string, Card> {
  return new Map(cards.map((c) => [c.id, c]));
}

/**
 * Official Haikyu!! Vobaca!! BREAK Deck Rules:
 * - Exactly 40 cards total.
 * - Maximum 8 Event cards.
 * - No per-name / per-card copy limit (any number of copies allowed).
 * - Every card ID must exist in cards.json.
 */
export function validateDeck(
  entries: DeckEntry[],
  cardMap: Map<string, Card>
): DeckValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let totalCards = 0;
  let characterCount = 0;
  let eventCount = 0;

  for (const entry of entries) {
    if (!Number.isInteger(entry.count) || entry.count < 0) {
      errors.push(`Quantidade inválida para carta ${entry.cardId}.`);
      continue;
    }
    if (entry.count === 0) continue;
    const card = cardMap.get(entry.cardId);
    if (!card) {
      errors.push(`Código de carta desconhecido: ${entry.cardId}`);
      continue;
    }

    totalCards += entry.count;
    if (card.cardType === 'Event') {
      eventCount += entry.count;
    } else {
      characterCount += entry.count;
    }
  }

  if (totalCards !== DECK_SIZE) {
    errors.push(
      `O deck deve ter exatamente ${DECK_SIZE} cartas (atual: ${totalCards}).`
    );
  }

  if (eventCount > MAX_EVENTS_PER_DECK) {
    errors.push(
      `Máximo de ${MAX_EVENTS_PER_DECK} cartas Event permitidas (atual: ${eventCount}).`
    );
  }

  if (totalCards === DECK_SIZE && characterCount < 32) {
    warnings.push(
      'Poucos Characters no deck podem dificultar a consistência dos rallies.'
    );
  }

  return {
    isValid: errors.length === 0,
    totalCards,
    characterCount,
    eventCount,
    errors,
    warnings,
  };
}

export function exportDeckAsText(
  deck: DeckList,
  cardMap: Map<string, Card>
): string {
  const lines = [`# ${deck.name}`];
  for (const entry of deck.entries) {
    if (entry.count <= 0) continue;
    const card = cardMap.get(entry.cardId);
    const label = card ? `${card.name} (${card.cardType})` : 'Unknown';
    lines.push(`${entry.count}x ${entry.cardId} # ${label}`);
  }
  return lines.join('\n');
}

export function exportDeckAsJson(deck: DeckList): string {
  return JSON.stringify(
    {
      name: deck.name,
      description: deck.description ?? '',
      entries: deck.entries.filter((e) => e.count > 0),
    },
    null,
    2
  );
}

export function parseImportedDeck(
  rawInput: string,
  cardMap: Map<string, Card>
): { name?: string; entries: DeckEntry[]; errors: string[] } {
  const trimmed = rawInput.trim();
  const errors: string[] = [];

  if (!trimmed) {
    return { entries: [], errors: ['Entrada vazia.'] };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const rawEntries: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.entries)
          ? parsed.entries
          : [];
      const merged = new Map<string, number>();

      for (const item of rawEntries) {
        if (
          typeof item === 'object' &&
          item !== null &&
          'cardId' in item &&
          'count' in item
        ) {
          const cardId = String((item as { cardId: string }).cardId).trim();
          const count = Number((item as { count: number }).count);
          if (!cardMap.has(cardId)) {
            errors.push(`Carta não encontrada: ${cardId}`);
            continue;
          }
          if (!Number.isInteger(count) || count <= 0) {
            errors.push(`Quantidade inválida para ${cardId}: ${count}`);
            continue;
          }
          merged.set(cardId, (merged.get(cardId) ?? 0) + count);
        }
      }

      const entries: DeckEntry[] = Array.from(merged.entries()).map(
        ([cardId, count]) => ({ cardId, count })
      );

      return {
        name:
          !Array.isArray(parsed) && typeof parsed.name === 'string'
            ? parsed.name.trim()
            : undefined,
        entries,
        errors,
      };
    } catch {
      return { entries: [], errors: ['Sintaxe JSON inválida.'] };
    }
  }

  let parsedName: string | undefined;
  const merged = new Map<string, number>();

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#') || line.startsWith('//')) {
      if (!parsedName) {
        parsedName = line.replace(/^(#|\/\/)\s*/, '').trim();
      }
      continue;
    }

    const withoutComment = line.split('#')[0].trim();
    const match = withoutComment.match(/^(\d+)\s*x?\s+([A-Za-z0-9-]+)$/);
    if (!match) {
      errors.push(`Não foi possível ler a linha: "${line}"`);
      continue;
    }

    const count = Number(match[1]);
    let cardId = match[2].toUpperCase();

    if (!cardMap.has(cardId) && cardMap.has(`${cardId}-EN`)) {
      cardId = `${cardId}-EN`;
    }

    if (!cardMap.has(cardId)) {
      errors.push(`Carta não encontrada: ${match[2]}`);
      continue;
    }
    if (!Number.isInteger(count) || count <= 0) {
      errors.push(`Quantidade inválida na linha: "${line}"`);
      continue;
    }
    merged.set(cardId, (merged.get(cardId) ?? 0) + count);
  }

  const entries: DeckEntry[] = Array.from(merged.entries()).map(
    ([cardId, count]) => ({ cardId, count })
  );

  return { name: parsedName, entries, errors };
}
