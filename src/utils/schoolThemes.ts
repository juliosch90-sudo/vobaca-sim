import type { Card } from '../../shared/types/card.js';
import type { DeckList, PlayerState } from '../../shared/types/game.js';

export type SchoolKey =
  | 'karasuno'
  | 'nekoma'
  | 'inarizaki'
  | 'aobajohsai'
  | 'fukurodani'
  | 'shiratorizawa'
  | 'datetech'
  | 'neutral';

export interface SchoolTheme {
  key: SchoolKey;
  displayName: string;
  shortName: string;
  kanji: string;
  shortKanji: string;
  mottoJp: string;
  mottoPt: string;
  primary: string;
  secondary: string;
  border: string;
  glow: string;
  glowInset: string;
  textOnPrimary: string;
  bannerGradientLeft: string;
  bannerGradientRight: string;
  emblemType: SchoolKey;
}

export const SCHOOL_THEMES: Record<SchoolKey, SchoolTheme> = {
  karasuno: {
    key: 'karasuno',
    displayName: 'Karasuno High School',
    shortName: 'Karasuno',
    kanji: '烏野高校',
    shortKanji: '烏野',
    mottoJp: '飛べ',
    mottoPt: 'VOE',
    primary: '#f97316',
    secondary: '#111827',
    border: 'rgba(249, 115, 22, 0.8)',
    glow: 'rgba(249, 115, 22, 0.45)',
    glowInset: 'rgba(249, 115, 22, 0.22)',
    textOnPrimary: '#ffffff',
    bannerGradientLeft:
      'linear-gradient(100deg, #7c2d12 0%, #c2410c 46%, #f97316 100%)',
    bannerGradientRight:
      'linear-gradient(260deg, #7c2d12 0%, #c2410c 46%, #f97316 100%)',
    emblemType: 'karasuno',
  },
  nekoma: {
    key: 'nekoma',
    displayName: 'Nekoma High School',
    shortName: 'Nekoma',
    kanji: '音駒高校',
    shortKanji: '音駒',
    mottoJp: '繋げ',
    mottoPt: 'CONECTE',
    primary: '#dc2626',
    secondary: '#141414',
    border: 'rgba(220, 38, 38, 0.85)',
    glow: 'rgba(220, 38, 38, 0.45)',
    glowInset: 'rgba(220, 38, 38, 0.22)',
    textOnPrimary: '#ffffff',
    bannerGradientLeft:
      'linear-gradient(100deg, #450a0a 0%, #991b1b 48%, #dc2626 100%)',
    bannerGradientRight:
      'linear-gradient(260deg, #450a0a 0%, #991b1b 48%, #dc2626 100%)',
    emblemType: 'nekoma',
  },
  inarizaki: {
    key: 'inarizaki',
    displayName: 'Inarizaki High School',
    shortName: 'Inarizaki',
    kanji: '稲荷崎高校',
    shortKanji: '稲荷崎',
    mottoJp: '思い出なんかいらん',
    mottoPt: 'SEM MEMÓRIAS',
    primary: '#eab308',
    secondary: '#0f0f12',
    border: 'rgba(234, 179, 8, 0.85)',
    glow: 'rgba(234, 179, 8, 0.42)',
    glowInset: 'rgba(234, 179, 8, 0.2)',
    textOnPrimary: '#0f0f12',
    bannerGradientLeft:
      'linear-gradient(100deg, #18181b 0%, #713f12 52%, #ca8a04 100%)',
    bannerGradientRight:
      'linear-gradient(260deg, #18181b 0%, #713f12 52%, #ca8a04 100%)',
    emblemType: 'inarizaki',
  },
  aobajohsai: {
    key: 'aobajohsai',
    displayName: 'Aoba Johsai High School',
    shortName: 'Aoba Johsai',
    kanji: '青葉城西',
    shortKanji: '青葉城西',
    mottoJp: 'コートを制す',
    mottoPt: 'DOMINE A QUADRA',
    primary: '#14b8a6',
    secondary: '#ffffff',
    border: 'rgba(20, 184, 166, 0.85)',
    glow: 'rgba(20, 184, 166, 0.42)',
    glowInset: 'rgba(20, 184, 166, 0.2)',
    textOnPrimary: '#042f2e',
    bannerGradientLeft:
      'linear-gradient(100deg, #042f2e 0%, #0f766e 50%, #14b8a6 100%)',
    bannerGradientRight:
      'linear-gradient(260deg, #042f2e 0%, #0f766e 50%, #14b8a6 100%)',
    emblemType: 'aobajohsai',
  },
  fukurodani: {
    key: 'fukurodani',
    displayName: 'Fukurodani Academy',
    shortName: 'Fukurodani',
    kanji: '梟谷学園',
    shortKanji: '梟谷',
    mottoJp: '一球入魂',
    mottoPt: 'ALMA EM CADA BOLA',
    primary: '#facc15',
    secondary: '#1f2937',
    border: 'rgba(250, 204, 21, 0.85)',
    glow: 'rgba(250, 204, 21, 0.4)',
    glowInset: 'rgba(250, 204, 21, 0.18)',
    textOnPrimary: '#111827',
    bannerGradientLeft:
      'linear-gradient(100deg, #1f2937 0%, #6b5b16 55%, #eab308 100%)',
    bannerGradientRight:
      'linear-gradient(260deg, #1f2937 0%, #6b5b16 55%, #eab308 100%)',
    emblemType: 'fukurodani',
  },
  shiratorizawa: {
    key: 'shiratorizawa',
    displayName: 'Shiratorizawa Academy',
    shortName: 'Shiratorizawa',
    kanji: '白鳥沢学園',
    shortKanji: '白鳥沢',
    mottoJp: '強者であれ',
    mottoPt: 'SEJA FORTE',
    primary: '#9d174d',
    secondary: '#ffffff',
    border: 'rgba(190, 24, 93, 0.85)',
    glow: 'rgba(157, 23, 77, 0.5)',
    glowInset: 'rgba(157, 23, 77, 0.24)',
    textOnPrimary: '#ffffff',
    bannerGradientLeft:
      'linear-gradient(100deg, #3b0722 0%, #701a44 48%, #9d174d 100%)',
    bannerGradientRight:
      'linear-gradient(260deg, #3b0722 0%, #701a44 48%, #9d174d 100%)',
    emblemType: 'shiratorizawa',
  },
  datetech: {
    key: 'datetech',
    displayName: 'Date Tech High School',
    shortName: 'Date Tech',
    kanji: '伊達工業',
    shortKanji: '伊達工業',
    mottoJp: '伊達の鉄壁',
    mottoPt: 'MURALHA DE FERRO',
    primary: '#10b981',
    secondary: '#1f2937',
    border: 'rgba(16, 185, 129, 0.85)',
    glow: 'rgba(16, 185, 129, 0.42)',
    glowInset: 'rgba(16, 185, 129, 0.2)',
    textOnPrimary: '#022c22',
    bannerGradientLeft:
      'linear-gradient(100deg, #062a20 0%, #047857 50%, #10b981 100%)',
    bannerGradientRight:
      'linear-gradient(260deg, #062a20 0%, #047857 50%, #10b981 100%)',
    emblemType: 'datetech',
  },
  neutral: {
    key: 'neutral',
    displayName: 'Time Personalizado',
    shortName: 'Personalizado',
    kanji: '排球部',
    shortKanji: '排球部',
    mottoJp: '頂の景色',
    mottoPt: 'VISTA DO TOPO',
    primary: '#f97316',
    secondary: '#1e293b',
    border: 'rgba(249, 115, 22, 0.7)',
    glow: 'rgba(249, 115, 22, 0.35)',
    glowInset: 'rgba(249, 115, 22, 0.16)',
    textOnPrimary: '#ffffff',
    bannerGradientLeft:
      'linear-gradient(100deg, #0f172a 0%, #1e293b 55%, #334155 100%)',
    bannerGradientRight:
      'linear-gradient(260deg, #0f172a 0%, #1e293b 55%, #334155 100%)',
    emblemType: 'neutral',
  },
};

export function detectSchoolKeyFromText(text?: string | null): SchoolKey | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  if (lower.includes('karasuno') || lower.includes('d01')) return 'karasuno';
  if (lower.includes('nekoma') || lower.includes('d02')) return 'nekoma';
  if (lower.includes('inarizaki') || lower.includes('d03')) return 'inarizaki';
  if (lower.includes('aoba') || lower.includes('johsai') || lower.includes('seijoh')) {
    return 'aobajohsai';
  }
  if (lower.includes('fukurodani') || lower.includes('fukurōdani')) {
    return 'fukurodani';
  }
  if (lower.includes('shiratorizawa')) return 'shiratorizawa';
  if (lower.includes('date tech') || lower.includes('dateko') || lower.includes('date kogyo')) {
    return 'datetech';
  }
  return null;
}

export function detectSchoolThemeFromDeck(
  deck: DeckList,
  cardMap: Map<string, Card>
): SchoolTheme {
  const counts = new Map<SchoolKey, number>();
  let total = 0;

  for (const entry of deck.entries) {
    if (entry.count <= 0) continue;
    const card = cardMap.get(entry.cardId);
    if (!card) continue;
    const key =
      detectSchoolKeyFromText(card.school) ??
      detectSchoolKeyFromText(card.affiliation);
    if (key) {
      counts.set(key, (counts.get(key) ?? 0) + entry.count);
      total += entry.count;
    }
  }

  if (counts.size > 0 && total > 0) {
    const [topKey, topCount] = Array.from(counts.entries()).sort(
      (a, b) => b[1] - a[1]
    )[0];
    if (topCount / total >= 0.45) {
      return SCHOOL_THEMES[topKey];
    }
  }

  const byText =
    detectSchoolKeyFromText(deck.name) ?? detectSchoolKeyFromText(deck.id);
  if (byText) return SCHOOL_THEMES[byText];

  return SCHOOL_THEMES.neutral;
}

export function detectSchoolThemeFromPlayer(
  player: PlayerState,
  fallbackDeckName?: string
): SchoolTheme {
  const fromName =
    detectSchoolKeyFromText(player.name) ??
    detectSchoolKeyFromText(fallbackDeckName);
  if (fromName) return SCHOOL_THEMES[fromName];

  const counts = new Map<SchoolKey, number>();
  const allVisible = [
    ...player.court.serve,
    ...player.court.receive,
    ...player.court.toss,
    ...player.court.attack,
    ...player.court.block[0],
    ...player.court.block[1],
    ...player.court.block[2],
    ...player.eventArea,
    ...player.dropArea,
    ...player.hand,
    ...player.deck,
  ];

  for (const inst of allVisible) {
    const key =
      detectSchoolKeyFromText(inst.card.school) ??
      detectSchoolKeyFromText(inst.card.affiliation);
    if (key) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  if (counts.size > 0) {
    const [topKey] = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
    return SCHOOL_THEMES[topKey];
  }

  return SCHOOL_THEMES.neutral;
}
