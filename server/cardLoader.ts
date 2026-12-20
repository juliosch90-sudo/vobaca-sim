import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Card, CardCatalogManifest } from '../shared/types/card.js';
import { buildCardMap } from '../shared/engine/deckValidator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function findDataDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'public', 'data'),
    path.resolve(process.cwd(), 'dist', 'data'),
    path.resolve(__dirname, '..', 'public', 'data'),
    path.resolve(__dirname, '..', 'dist', 'data'),
    path.resolve(__dirname, '..', '..', 'public', 'data'),
    path.resolve(__dirname, '..', '..', 'dist', 'data'),
  ];
  return (
    candidates.find((dir) =>
      fs.existsSync(path.join(dir, 'cards-manifest.json'))
    ) ?? null
  );
}

export function loadServerCardDatabase(): {
  cards: Card[];
  cardMap: Map<string, Card>;
  manifest?: CardCatalogManifest;
} {
  const dataDir = findDataDir();
  if (dataDir) {
    const manifestPath = path.join(dataDir, 'cards-manifest.json');
    const manifest = JSON.parse(
      fs.readFileSync(manifestPath, 'utf-8')
    ) as CardCatalogManifest;

    const cards: Card[] = [];
    const seenIds = new Set<string>();

    for (const col of manifest.collections) {
      const colPath = path.join(dataDir, col.file);
      if (!fs.existsSync(colPath)) continue;
      const colCards = JSON.parse(fs.readFileSync(colPath, 'utf-8')) as Card[];
      for (const card of colCards) {
        if (seenIds.has(card.id)) continue;
        seenIds.add(card.id);
        cards.push(card);
      }
    }

    return {
      cards,
      cardMap: buildCardMap(cards),
      manifest,
    };
  }

  // Fallback to legacy src/data/cards.json
  const legacyCandidates = [
    path.resolve(process.cwd(), 'src', 'data', 'cards.json'),
    path.resolve(__dirname, '..', 'src', 'data', 'cards.json'),
    path.resolve(__dirname, '..', '..', 'src', 'data', 'cards.json'),
  ];

  const foundPath = legacyCandidates.find((p) => fs.existsSync(p));
  if (!foundPath) {
    throw new Error(
      `Não foi possível localizar cards-manifest.json nem cards.json.`
    );
  }

  const raw = fs.readFileSync(foundPath, 'utf-8');
  const cards = JSON.parse(raw) as Card[];
  const cardMap = buildCardMap(cards);
  return { cards, cardMap };
}
