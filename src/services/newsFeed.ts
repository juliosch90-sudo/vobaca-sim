export interface NewsStripData {
  latestTag: string;
  latestDate: string;
  latestText: string;
  upcomingTag: string;
  upcomingText: string;
}

export interface NewsHighlightItem {
  id: string;
  date: string;
  title: string;
  description: string;
  cardIds?: string[];
}

export interface NewsRoadmapItem {
  id: string;
  title: string;
  eta: string;
  description: string;
}

export interface NewsFeed {
  version: string;
  strip: NewsStripData;
  highlights: NewsHighlightItem[];
  roadmap: NewsRoadmapItem[];
}

export const NEWS_DISMISSED_VERSION_KEY = 'vobaca_news_dismissed_version';
export const NEWS_SEEN_VERSION_KEY = 'vobaca_news_seen_version';

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

export function isValidNewsFeed(raw: unknown): raw is NewsFeed {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (!isNonEmptyString(obj.version)) return false;

  const strip = obj.strip as Record<string, unknown> | undefined;
  if (
    !strip ||
    typeof strip !== 'object' ||
    !isNonEmptyString(strip.latestTag) ||
    !isNonEmptyString(strip.latestDate) ||
    !isNonEmptyString(strip.latestText) ||
    !isNonEmptyString(strip.upcomingTag) ||
    !isNonEmptyString(strip.upcomingText)
  ) {
    return false;
  }

  if (!Array.isArray(obj.highlights) || !Array.isArray(obj.roadmap)) {
    return false;
  }

  for (const h of obj.highlights) {
    if (!h || typeof h !== 'object') return false;
    const item = h as Record<string, unknown>;
    if (
      !isNonEmptyString(item.id) ||
      !isNonEmptyString(item.date) ||
      !isNonEmptyString(item.title) ||
      !isNonEmptyString(item.description)
    ) {
      return false;
    }
    if (
      item.cardIds !== undefined &&
      (!Array.isArray(item.cardIds) ||
        !item.cardIds.every((id) => isNonEmptyString(id)))
    ) {
      return false;
    }
  }

  for (const r of obj.roadmap) {
    if (!r || typeof r !== 'object') return false;
    const item = r as Record<string, unknown>;
    if (
      !isNonEmptyString(item.id) ||
      !isNonEmptyString(item.title) ||
      !isNonEmptyString(item.eta) ||
      !isNonEmptyString(item.description)
    ) {
      return false;
    }
  }

  return true;
}

export async function fetchNewsFeed(): Promise<NewsFeed | null> {
  try {
    const resp = await fetch('/data/news.json', { cache: 'no-cache' });
    if (!resp.ok) return null;
    const json: unknown = await resp.json();
    if (!isValidNewsFeed(json)) return null;
    return json;
  } catch {
    return null;
  }
}

export function getDismissedNewsVersion(): string | null {
  try {
    return localStorage.getItem(NEWS_DISMISSED_VERSION_KEY);
  } catch {
    return null;
  }
}

export function setDismissedNewsVersion(version: string): void {
  try {
    localStorage.setItem(NEWS_DISMISSED_VERSION_KEY, version);
  } catch {
    // ignore storage errors
  }
}

export function getSeenNewsVersion(): string | null {
  try {
    return localStorage.getItem(NEWS_SEEN_VERSION_KEY);
  } catch {
    return null;
  }
}

export function setSeenNewsVersion(version: string): void {
  try {
    localStorage.setItem(NEWS_SEEN_VERSION_KEY, version);
  } catch {
    // ignore storage errors
  }
}
