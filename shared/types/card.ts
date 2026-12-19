export type CardType = 'Character' | 'Event';

export interface CardStats {
  serve: number | null;
  receive: number | null;
  toss: number | null;
  attack: number | null;
  block: number | null;
}

export interface Card {
  id: string;
  cardNo: string;
  name: string;
  set: string;
  setName: string;
  rarity: string;
  isParallel: boolean;
  cardType: CardType;
  school: string | null;
  affiliation: string | null;
  position: string | null;
  stats: CardStats;
  skillText: string;
  annotation: string | null;
  illustrator: string | null;
  imageUrl: string;
  localImage: string;
}
