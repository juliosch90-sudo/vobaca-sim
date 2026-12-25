import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadServerCardDatabase } from '../../server/cardLoader.js';
import { isValidNewsFeed, type NewsFeed } from '../../src/services/newsFeed.js';

describe('public/data/news.json schema & catalog integrity', () => {
  const newsPath = path.resolve(process.cwd(), 'public/data/news.json');
  const raw = JSON.parse(fs.readFileSync(newsPath, 'utf-8')) as unknown;

  it('satisfies NewsFeed schema with non-empty strip, highlights, and roadmap', () => {
    expect(isValidNewsFeed(raw)).toBe(true);
    const feed = raw as NewsFeed;
    expect(feed.version).toBe('2026-12-25.1');
    expect(feed.strip.latestTag).toBe('NOVO');
    expect(feed.strip.upcomingTag).toBe('PRÓXIMA');
    expect(feed.highlights.length).toBeGreaterThanOrEqual(3);
    expect(feed.roadmap.length).toBeGreaterThanOrEqual(2);
  });

  it('references only valid cardIds that exist in the card catalog', () => {
    const { cardMap } = loadServerCardDatabase();
    const feed = raw as NewsFeed;
    const allReferencedIds = feed.highlights.flatMap((h) => h.cardIds ?? []);
    expect(allReferencedIds.length).toBe(7);
    for (const cardId of allReferencedIds) {
      expect(cardMap.has(cardId), `Missing cardId in catalog: ${cardId}`).toBe(
        true
      );
    }
  });

  it('rejects malformed payloads safely in isValidNewsFeed', () => {
    expect(isValidNewsFeed(null)).toBe(false);
    expect(isValidNewsFeed({})).toBe(false);
    expect(isValidNewsFeed({ version: '', strip: {}, highlights: [], roadmap: [] })).toBe(
      false
    );
    expect(
      isValidNewsFeed({
        ...(raw as NewsFeed),
        highlights: [
          {
            id: 'bad',
            date: '01/01',
            title: 'Bad',
            description: 'Bad',
            cardIds: [123],
          },
        ],
      })
    ).toBe(false);
  });
});
