import type { Card, CardCatalogManifest } from '../../shared/types/card.js';
import { buildCardMap } from '../../shared/engine/deckValidator.js';

export interface LoadedCardCatalog {
  cards: Card[];
  cardMap: Map<string, Card>;
  manifest: CardCatalogManifest;
}

let inMemoryCatalog: LoadedCardCatalog | null = null;
let inflightPromise: Promise<LoadedCardCatalog> | null = null;

export async function fetchCardCatalog(): Promise<LoadedCardCatalog> {
  if (inMemoryCatalog) return inMemoryCatalog;
  if (inflightPromise) return inflightPromise;

  inflightPromise = (async () => {
    const manifestRes = await fetch('/data/cards-manifest.json', {
      cache: 'no-cache',
    });
    if (!manifestRes.ok) {
      throw new Error(
        `Falha ao carregar /data/cards-manifest.json (HTTP ${manifestRes.status})`
      );
    }
    const manifest = (await manifestRes.json()) as CardCatalogManifest;
    const versionSuffix = manifest.version
      ? `?v=${encodeURIComponent(manifest.version)}`
      : '';

    const collectionLists = await Promise.all(
      manifest.collections.map(async (col) => {
        if (col.count === 0) return [] as Card[];
        const res = await fetch(`/data/${col.file}${versionSuffix}`);
        if (!res.ok) {
          throw new Error(
            `Falha ao carregar /data/${col.file} (HTTP ${res.status})`
          );
        }
        return (await res.json()) as Card[];
      })
    );

    const cards: Card[] = [];
    const seenIds = new Set<string>();
    for (const list of collectionLists) {
      for (const card of list) {
        if (seenIds.has(card.id)) continue;
        seenIds.add(card.id);
        cards.push(card);
      }
    }

    const loaded: LoadedCardCatalog = {
      cards,
      cardMap: buildCardMap(cards),
      manifest,
    };
    inMemoryCatalog = loaded;
    return loaded;
  })().finally(() => {
    inflightPromise = null;
  });

  return inflightPromise;
}
