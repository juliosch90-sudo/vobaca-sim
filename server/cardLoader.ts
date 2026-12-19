import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Card } from '../shared/types/card.js';
import { buildCardMap } from '../shared/engine/deckValidator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function loadServerCardDatabase(): {
  cards: Card[];
  cardMap: Map<string, Card>;
} {
  const candidates = [
    path.resolve(process.cwd(), 'src', 'data', 'cards.json'),
    path.resolve(__dirname, '..', 'src', 'data', 'cards.json'),
    path.resolve(__dirname, '..', '..', 'src', 'data', 'cards.json'),
  ];

  const foundPath = candidates.find((p) => fs.existsSync(p));
  if (!foundPath) {
    throw new Error(
      `Não foi possível localizar cards.json. Caminhos testados: ${candidates.join(', ')}`
    );
  }

  const raw = fs.readFileSync(foundPath, 'utf-8');
  const cards = JSON.parse(raw) as Card[];
  const cardMap = buildCardMap(cards);
  return { cards, cardMap };
}
