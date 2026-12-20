export type CardType = 'Character' | 'Event';
export type CardLanguage = 'en' | 'jp';
export type CardTranslationSource = 'official-en' | 'unofficial-en';
export type CardVariant = 'Standard' | 'Parallel' | 'Art';

export interface CardStats {
  serve: number | null;
  receive: number | null;
  toss: number | null;
  attack: number | null;
  block: number | null;
}

export interface Card {
  id: string;
  baseId?: string;
  cardNo: string;
  name: string;
  nameJa?: string | null;
  set: string;
  setName: string;
  rarity: string;
  variant?: CardVariant;
  isParallel: boolean;
  cardType: CardType;
  school: string | null;
  affiliation: string | null;
  affiliationJa?: string | null;
  year?: string | null;
  position: string | null;
  stats: CardStats;
  skillText: string;
  skillJa?: string | null;
  annotation: string | null;
  noteJa?: string | null;
  illustrator: string | null;
  imageUrl: string;
  localImage: string;
  language?: CardLanguage;
  translationSource?: CardTranslationSource;
  aliasOf?: string | null;
}

export interface CardCatalogCollection {
  id: string;
  label: string;
  file: string;
  language: CardLanguage;
  count: number;
  uniqueBaseCount: number;
}

export interface CardCatalogManifest {
  version: string;
  updatedAt: string;
  totalCards: number;
  collections: CardCatalogCollection[];
}
