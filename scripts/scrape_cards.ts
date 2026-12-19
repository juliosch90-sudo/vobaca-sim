import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page, type Response } from 'playwright';
import type { Card, CardStats, CardType } from '../src/types/card.ts';

const CARDLIST_URL =
  'https://www.takaratomy.co.jp/products/haikyuvobacabreak/english/cardlist/';
const CARD_IMAGE_BASE_URL =
  'https://www.takaratomy.co.jp/products/haikyuvobacabreak/english/cardlist/card/';

const TARGET_SETS = [
  'HV-D01-EN',
  'HV-D02-EN',
  'HV-D03-EN',
  'HV-P01-EN',
  'HV-P02-EN',
  'HV-PR-EN',
] as const;

const IMAGE_CONCURRENCY = 8;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_JSON_PATH = path.join(ROOT_DIR, 'src', 'data', 'cards.json');
const OUTPUT_IMAGES_DIR = path.join(ROOT_DIR, 'public', 'cards');

interface RawCardItem {
  ID: string;
  product_type: string;
  product_name: string;
  product_order: string;
  card_no: string;
  name: string;
  category: string;
  vobarity: string;
  voba_order: string;
  image_end: string;
  affiliation: string;
  position: string;
  skill: string;
  annotation: string;
  serve: string;
  block: string;
  receive: string;
  toss: string;
  attack: string;
  illustrator: string;
}

interface SearchApiResponse {
  items: RawCardItem[];
  count: number | string;
  prev: number;
  next: number;
}

function parseStat(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === '-') return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function normalizeCardType(rawCategory: string): CardType {
  const upper = (rawCategory ?? '').trim().toUpperCase();
  if (upper === 'EVENT') return 'Event';
  return 'Character';
}

function normalizeAffiliation(raw: string | null | undefined): {
  affiliation: string | null;
  school: string | null;
} {
  if (!raw) return { affiliation: null, school: null };
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return { affiliation: null, school: null };

  // Normalize fullwidth/halfwidth middle dots and slash spacing
  const cleanedAffiliation = trimmed
    .replace(/\s*[·･]\s*/g, ' · ')
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim();

  // Extract unique school names by splitting on "/" and taking the part before "·"
  const schoolParts = cleanedAffiliation
    .split('/')
    .map((segment) => segment.split('·')[0].trim())
    .filter(
      (part) =>
        part.length > 0 && !/^(1st|2nd|3rd)(\s+Year)?$/i.test(part)
    );

  const uniqueSchools = Array.from(new Set(schoolParts));
  const school = uniqueSchools.length > 0 ? uniqueSchools.join(' / ') : null;

  return { affiliation: cleanedAffiliation, school };
}

function normalizePosition(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === '-') return null;
  return cleaned;
}

function normalizeSkillText(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return '';
  return trimmed
    .replace(/\r\n/g, '\n')
    .replace(/\u3000/g, ' ')
    .replace(/\[=([^\]]+)\]/g, '[$1]')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function normalizeAnnotation(raw: string | null | undefined): string | null {
  const cleaned = normalizeSkillText(raw);
  return cleaned.length > 0 ? cleaned : null;
}

function isParallelRarity(rarity: string): boolean {
  const r = rarity.trim().toUpperCase();
  return r.length > 1 && r.endsWith('P');
}

async function launchBrowser(): Promise<Browser> {
  try {
    return await chromium.launch({ channel: 'chrome', headless: true });
  } catch {
    return await chromium.launch({ headless: true });
  }
}

async function waitForSearchResponse(
  page: Page,
  action: () => Promise<void>,
  expectedSet: string,
  expectedPage: number
): Promise<SearchApiResponse> {
  const responsePromise = page.waitForResponse(
    (res: Response) => {
      if (!res.url().includes('itemsearch.php') || res.status() !== 200) {
        return false;
      }
      const url = new URL(res.url());
      const ser = url.searchParams.get('ser') ?? '';
      const p = Number(url.searchParams.get('p') ?? '1');
      return ser === expectedSet && p === expectedPage;
    },
    { timeout: 30000 }
  );

  await action();
  const res = await responsePromise;
  const json = (await res.json()) as SearchApiResponse;
  // Wait for Vue to finish rendering the card grid
  await page.waitForTimeout(250);
  return json;
}

async function scrapeSet(page: Page, setCode: string): Promise<RawCardItem[]> {
  console.log(`\n[Set ${setCode}] Selecting set...`);

  const setSelect = page.locator('#app .card_search_box select').first();
  const page1Data = await waitForSearchResponse(
    page,
    async () => {
      await setSelect.selectOption(setCode);
      await page.locator('#button_search').click();
    },
    setCode,
    1
  );

  const totalCount = Number(page1Data.count) || 0;
  const perPage = 20;
  const totalPages = Math.max(1, Math.ceil(totalCount / perPage));
  console.log(
    `[Set ${setCode}] Page 1/${totalPages}: ${page1Data.items.length} items (total reported: ${totalCount})`
  );

  const collected: RawCardItem[] = [...page1Data.items];

  for (let currentPage = 2; currentPage <= totalPages; currentPage++) {
    const pageData = await waitForSearchResponse(
      page,
      async () => {
        await page.locator('.pagenavi_group .pagenavi .next').first().click();
      },
      setCode,
      currentPage
    );

    console.log(
      `[Set ${setCode}] Page ${currentPage}/${totalPages}: ${pageData.items.length} items`
    );
    collected.push(...pageData.items);
  }

  if (collected.length !== totalCount) {
    console.warn(
      `[Set ${setCode}] Warning: collected ${collected.length}, expected ${totalCount}`
    );
  }

  return collected;
}

function transformCards(rawItems: RawCardItem[]): Card[] {
  // Deduplicate exact (card_no, vobarity) pairs just in case
  const uniqueMap = new Map<string, RawCardItem>();
  for (const item of rawItems) {
    const key = `${item.card_no}__${item.vobarity}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, item);
    }
  }

  const deduped = Array.from(uniqueMap.values());

  // Group by card_no to decide the primary (base) printing vs alternate/parallel printings
  const groupsByCardNo = new Map<string, RawCardItem[]>();
  for (const item of deduped) {
    const list = groupsByCardNo.get(item.card_no) ?? [];
    list.push(item);
    groupsByCardNo.set(item.card_no, list);
  }

  const primaryKeyByCardNo = new Map<string, string>();
  for (const [cardNo, list] of groupsByCardNo.entries()) {
    const nonParallel = list.filter((x) => !isParallelRarity(x.vobarity));
    const candidates = nonParallel.length > 0 ? nonParallel : list;
    // Highest voba_order corresponds to the standard/base rarity (e.g. UC over UT, R over UT, D over DP)
    candidates.sort((a, b) => Number(b.voba_order) - Number(a.voba_order));
    const primary = candidates[0];
    primaryKeyByCardNo.set(cardNo, `${primary.card_no}__${primary.vobarity}`);
  }

  const cards: Card[] = deduped.map((item) => {
    const uniqueKey = `${item.card_no}__${item.vobarity}`;
    const isPrimary = primaryKeyByCardNo.get(item.card_no) === uniqueKey;
    const rarity = item.vobarity.trim();
    const id = isPrimary ? item.card_no.trim() : `${item.card_no.trim()}-${rarity}`;
    const imageFileName = `${id}.webp`;
    const imageUrl = `${CARD_IMAGE_BASE_URL}${item.card_no.trim()}-${item.image_end.trim()}.webp`;
    const localImage = `/cards/${imageFileName}`;

    const { affiliation, school } = normalizeAffiliation(item.affiliation);
    const stats: CardStats = {
      serve: parseStat(item.serve),
      receive: parseStat(item.receive),
      toss: parseStat(item.toss),
      attack: parseStat(item.attack),
      block: parseStat(item.block),
    };

    return {
      id,
      cardNo: item.card_no.trim(),
      name: item.name.trim(),
      set: item.product_type.trim(),
      setName: item.product_name.trim(),
      rarity,
      isParallel: !isPrimary,
      cardType: normalizeCardType(item.category),
      school,
      affiliation,
      position: normalizePosition(item.position),
      stats,
      skillText: normalizeSkillText(item.skill),
      annotation: normalizeAnnotation(item.annotation),
      illustrator: item.illustrator?.trim() || null,
      imageUrl,
      localImage,
    };
  });

  // Sort deterministically by target set order, then cardNo, then base before parallel
  const setOrder = new Map<string, number>(
    TARGET_SETS.map((code, idx) => [code, idx])
  );
  cards.sort((a, b) => {
    const setDiff =
      (setOrder.get(a.set) ?? 999) - (setOrder.get(b.set) ?? 999);
    if (setDiff !== 0) return setDiff;
    const noDiff = a.cardNo.localeCompare(b.cardNo, undefined, {
      numeric: true,
    });
    if (noDiff !== 0) return noDiff;
    if (a.isParallel !== b.isParallel) return a.isParallel ? 1 : -1;
    return a.id.localeCompare(b.id);
  });

  return cards;
}

async function downloadImageWithRetry(
  url: string,
  destPath: string,
  retries = 3
): Promise<'downloaded' | 'skipped'> {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) {
    return 'skipped';
  }

  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          Referer: CARDLIST_URL,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      const arrayBuffer = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (buffer.length === 0) {
        throw new Error(`Empty image body for ${url}`);
      }
      fs.writeFileSync(destPath, buffer);
      return 'downloaded';
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
      }
    }
  }
  throw lastError;
}

async function downloadAllImages(cards: Card[]): Promise<{
  downloaded: number;
  skipped: number;
  failed: string[];
}> {
  fs.mkdirSync(OUTPUT_IMAGES_DIR, { recursive: true });

  let downloaded = 0;
  let skipped = 0;
  const failed: string[] = [];
  let cursor = 0;

  async function worker() {
    while (cursor < cards.length) {
      const idx = cursor++;
      const card = cards[idx];
      const fileName = path.basename(card.localImage);
      const destPath = path.join(OUTPUT_IMAGES_DIR, fileName);

      try {
        const result = await downloadImageWithRetry(card.imageUrl, destPath);
        if (result === 'downloaded') {
          downloaded++;
        } else {
          skipped++;
        }
        const done = downloaded + skipped + failed.length;
        if (done % 40 === 0 || done === cards.length) {
          console.log(
            `[Images] Progress: ${done}/${cards.length} (downloaded: ${downloaded}, skipped: ${skipped}, failed: ${failed.length})`
          );
        }
      } catch (err) {
        failed.push(`${card.id}: ${(err as Error).message}`);
        console.error(`[Images] Failed ${card.id}: ${(err as Error).message}`);
      }
    }
  }

  const workers = Array.from({ length: IMAGE_CONCURRENCY }, () => worker());
  await Promise.all(workers);

  return { downloaded, skipped, failed };
}

async function main() {
  console.log('=== Vobaca Sim — Official English Cardlist Scraper ===');
  console.log(`Target URL: ${CARDLIST_URL}`);

  const browser = await launchBrowser();
  const rawItems: RawCardItem[] = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();

    console.log('Opening cardlist page...');
    await page.goto(CARDLIST_URL, {
      waitUntil: 'networkidle',
      timeout: 60000,
    });

    // Wait for sets select to be populated by master.php
    await page.waitForFunction(() => {
      const sel = document.querySelector('#app .card_search_box select') as HTMLSelectElement | null;
      return sel !== null && sel.options.length > 1;
    });

    // Discover available sets from dropdown and verify all target sets are covered
    const availableSets = await page.evaluate(() => {
      const sel = document.querySelector('#app .card_search_box select') as HTMLSelectElement | null;
      if (!sel) return [];
      return Array.from(sel.options)
        .map((o) => o.value.trim())
        .filter((v) => v.length > 0);
    });

    console.log('Available sets on page:', availableSets.join(', '));

    // Order with TARGET_SETS first, plus any additional sets found on the page
    const setsToScrape = [
      ...TARGET_SETS.filter((s) => availableSets.includes(s)),
      ...availableSets.filter(
        (s) => !(TARGET_SETS as readonly string[]).includes(s)
      ),
    ];

    for (const setCode of setsToScrape) {
      const setItems = await scrapeSet(page, setCode);
      rawItems.push(...setItems);
    }
  } finally {
    await browser.close();
  }

  const cards = transformCards(rawItems);

  // Save cards.json
  fs.mkdirSync(path.dirname(OUTPUT_JSON_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_JSON_PATH, JSON.stringify(cards, null, 2), 'utf-8');
  console.log(`\nSaved ${cards.length} cards to ${OUTPUT_JSON_PATH}`);

  // Download all images
  console.log(`\nDownloading images to ${OUTPUT_IMAGES_DIR}...`);
  const imgResult = await downloadAllImages(cards);

  // Print summary
  const bySet: Record<string, { total: number; base: number; parallel: number }> =
    {};
  for (const card of cards) {
    if (!bySet[card.set]) {
      bySet[card.set] = { total: 0, base: 0, parallel: 0 };
    }
    bySet[card.set].total++;
    if (card.isParallel) {
      bySet[card.set].parallel++;
    } else {
      bySet[card.set].base++;
    }
  }

  console.log('\n=== SUMMARY ===');
  console.log(`Total cards extracted: ${cards.length}`);
  console.log(
    `Unique card numbers (base): ${cards.filter((c) => !c.isParallel).length}`
  );
  console.log(
    `Parallel / alternate printings: ${cards.filter((c) => c.isParallel).length}`
  );
  console.log('Breakdown by set:');
  for (const [setCode, counts] of Object.entries(bySet)) {
    console.log(
      `  - ${setCode}: ${counts.total} total (${counts.base} base, ${counts.parallel} parallel/alt)`
    );
  }
  console.log(
    `Images: ${imgResult.downloaded} downloaded, ${imgResult.skipped} skipped, ${imgResult.failed.length} failed`
  );

  if (imgResult.failed.length > 0) {
    console.error('\nFailed image downloads:');
    for (const f of imgResult.failed) console.error('  -', f);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Fatal scraper error:', err);
  process.exit(1);
});
