#!/usr/bin/env node
/**
 * Reusable Takara Tomy JP Official Catalog Scraper for Haikyu!! Vobaca!! BREAK
 *
 * Fetches official JP sets (HV-D04, HV-P03, HV-P04, HV-PR, HVBP, HVBP2) from
 * https://www.takaratomy.co.jp/products/haikyuvobacabreak/cardlist/itemsearch.php
 * caches raw JSON locally under scripts/.cache/ (gitignored), and downloads
 * official WebP card artwork to public/cards/ without touching existing EN cards.
 *
 * Usage:
 *   node scripts/import-jp-cards.mjs [--refresh] [--no-images] [--sets=HV-D04,HV-P03,...]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const CACHE_DIR = path.join(ROOT, 'scripts', '.cache');
const RAW_CACHE_FILE = path.join(CACHE_DIR, 'jp-raw.json');
const EN_CATALOG_PATH = path.join(ROOT, 'public', 'data', 'cards-en.json');
const CARDS_IMG_DIR = path.join(ROOT, 'public', 'cards');

const API_BASE =
  'https://www.takaratomy.co.jp/products/haikyuvobacabreak/cardlist/itemsearch.php';
const IMG_BASE =
  'https://www.takaratomy.co.jp/products/haikyuvobacabreak/cardlist/card/';

const DEFAULT_SETS = ['HV-D04', 'HV-P03', 'HV-P04', 'HV-PR', 'HVBP', 'HVBP2'];
const PAGE_DELAY_MS = 220;
const IMG_CONCURRENCY = 4;
const IMG_DELAY_MS = 60;

const args = process.argv.slice(2);
const forceRefresh = args.includes('--refresh');
const skipImages = args.includes('--no-images');
const setsArg = args.find((a) => a.startsWith('--sets='));
const targetSets = setsArg
  ? setsArg
      .slice('--sets='.length)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  : DEFAULT_SETS;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function mapJpRarity(rawVobarity) {
  const r = String(rawVobarity ?? '').trim();
  const map = {
    極: 'ULT',
    極P: 'ULTP',
    秘: 'SEC',
    秘P: 'SECP',
    秘A: 'SECA',
    頂: 'UT',
    頂P: 'UTP',
    頂A: 'UTA',
    S: 'SR',
    SP: 'SRP',
    SA: 'SRA',
    R: 'R',
    RP: 'RP',
    RA: 'RA',
    N: 'C',
    NP: 'CP',
    NA: 'CA',
    D: 'D',
    DP: 'DP',
    P: 'P',
  };
  return map[r] ?? r;
}

export function getJpVariant(rawVobarity, imageEnd) {
  const code = String(imageEnd || rawVobarity || '').trim().toUpperCase();
  if (code.length > 1 && code.endsWith('A')) return 'Art';
  if (code.length > 1 && code.endsWith('P')) return 'Parallel';
  return 'Standard';
}

async function fetchJsonWithRetry(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'VobacaSim-CatalogImporter/1.0 (+https://vobaca.gt.tc)',
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(500 * attempt);
    }
  }
}

async function fetchSetRaw(setCode) {
  const p1Url = `${API_BASE}?ser=${encodeURIComponent(setCode)}&p=1`;
  const p1 = await fetchJsonWithRetry(p1Url);
  const totalCount = Number(p1.count) || 0;
  const perPage = Math.max(1, p1.items?.length || 20);
  const totalPages = totalCount > 0 ? Math.ceil(totalCount / perPage) : 1;

  const items = [...(p1.items || [])];
  console.log(
    `[Import JP] ${setCode}: page 1/${totalPages} (${items.length}/${totalCount})`
  );

  for (let page = 2; page <= totalPages; page++) {
    await sleep(PAGE_DELAY_MS);
    const url = `${API_BASE}?ser=${encodeURIComponent(setCode)}&p=${page}`;
    const data = await fetchJsonWithRetry(url);
    const pageItems = data.items || [];
    items.push(...pageItems);
    console.log(
      `[Import JP] ${setCode}: page ${page}/${totalPages} (+${pageItems.length}, total ${items.length}/${totalCount})`
    );
  }

  return items;
}

async function downloadWebp(imageUrl, destPath) {
  if (fs.existsSync(destPath)) {
    const stat = fs.statSync(destPath);
    if (stat.size > 500) {
      return { status: 'cached', size: stat.size };
    }
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(imageUrl, {
        headers: {
          'User-Agent': 'VobacaSim-CatalogImporter/1.0 (+https://vobaca.gt.tc)',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 500) throw new Error(`Empty/corrupt image (${buf.length} B)`);
      // Verify WebP header (RIFF....WEBP)
      if (
        buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
        buf.subarray(8, 12).toString('ascii') !== 'WEBP'
      ) {
        throw new Error('Downloaded file is not valid WebP');
      }
      fs.writeFileSync(destPath, buf);
      return { status: 'downloaded', size: buf.length };
    } catch (err) {
      if (attempt === 3) {
        return { status: 'error', error: err.message };
      }
      await sleep(400 * attempt);
    }
  }
}

async function runPool(items, concurrency, worker) {
  let idx = 0;
  const results = [];
  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (idx < items.length) {
        const myIdx = idx++;
        results[myIdx] = await worker(items[myIdx], myIdx);
        await sleep(IMG_DELAY_MS);
      }
    }
  );
  await Promise.all(runners);
  return results;
}

function buildNormalizedEntries(rawBySet, existingEnBaseIds) {
  const entries = [];
  const seenKey = new Set();

  for (const [setCode, rawItems] of Object.entries(rawBySet)) {
    // Deduplicate (card_no, image_end) pairs within set
    const deduped = [];
    for (const item of rawItems) {
      const cardNo = String(item.card_no || '').trim();
      const imageEnd = String(item.image_end || item.vobarity || '').trim();
      const k = `${cardNo}__${imageEnd}`;
      if (!cardNo || seenKey.has(k)) continue;
      // Skip JP promos that already exist in EN catalog!
      if (setCode === 'HV-PR' && existingEnBaseIds.has(cardNo)) continue;
      seenKey.add(k);
      deduped.push(item);
    }

    // Group by cardNo to pick primary printing (lowest voba_order among Standard printings)
    const byCardNo = new Map();
    for (const item of deduped) {
      const cn = item.card_no.trim();
      if (!byCardNo.has(cn)) byCardNo.set(cn, []);
      byCardNo.get(cn).push(item);
    }

    const primaryKeyByCardNo = new Map();
    for (const [cn, list] of byCardNo.entries()) {
      const standards = list.filter(
        (x) => getJpVariant(x.vobarity, x.image_end) === 'Standard'
      );
      const candidates = standards.length > 0 ? standards : list;
      candidates.sort(
        (a, b) => Number(a.voba_order || 99) - Number(b.voba_order || 99)
      );
      const primary = candidates[0];
      primaryKeyByCardNo.set(
        cn,
        `${primary.card_no.trim()}__${String(primary.image_end || primary.vobarity).trim()}`
      );
    }

    for (const item of deduped) {
      const cardNo = item.card_no.trim();
      const imageEnd = String(item.image_end || item.vobarity || '').trim();
      const k = `${cardNo}__${imageEnd}`;
      const isPrimary = primaryKeyByCardNo.get(cardNo) === k;
      const safeSuffix = imageEnd.replace(/[^A-Za-z0-9_-]/g, '');
      const id = isPrimary ? cardNo : `${cardNo}-${safeSuffix}`;
      const variant = isPrimary
        ? 'Standard'
        : getJpVariant(item.vobarity, imageEnd);

      entries.push({
        id,
        baseId: cardNo,
        cardNo,
        set: setCode,
        setNameJa: String(item.product_name || '').trim(),
        rarityRaw: String(item.vobarity || '').trim(),
        rarity: mapJpRarity(item.vobarity),
        variant,
        isParallel: !isPrimary,
        nameJa: String(item.name || '').trim(),
        nameRuby: String(item.name_ruby || '').trim(),
        category: String(item.category || '').trim().toUpperCase(),
        affiliationJa: String(item.affiliation || '').trim(),
        positionJa: String(item.position || '').trim(),
        serve: String(item.serve ?? '-').trim(),
        block: String(item.block ?? '-').trim(),
        receive: String(item.receive ?? '-').trim(),
        toss: String(item.toss ?? '-').trim(),
        attack: String(item.attack ?? '-').trim(),
        skillJa: String(item.skill || '')
          .replace(/\r\n/g, '\n')
          .trim(),
        noteJa: String(item.annotation || '')
          .replace(/\r\n/g, '\n')
          .trim(),
        illustrator: String(item.illustrator || '').trim() || null,
        imageEnd,
        imageUrl: `${IMG_BASE}${cardNo}-${imageEnd}.webp`,
        localImage: `/cards/${id}.webp`,
      });
    }
  }

  return entries;
}

async function main() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(CARDS_IMG_DIR, { recursive: true });

  const enCards = JSON.parse(fs.readFileSync(EN_CATALOG_PATH, 'utf-8'));
  const existingEnBaseIds = new Set(
    enCards.map((c) => c.baseId || c.cardNo.replace(/-EN$/i, ''))
  );
  console.log(
    `[Import JP] Existing EN catalog: ${enCards.length} entries (${existingEnBaseIds.size} unique baseIds)`
  );

  let rawBySet = {};
  if (!forceRefresh && fs.existsSync(RAW_CACHE_FILE)) {
    const cached = JSON.parse(fs.readFileSync(RAW_CACHE_FILE, 'utf-8'));
    rawBySet = cached.rawBySet || {};
    console.log('[Import JP] Loaded existing local cache from scripts/.cache/jp-raw.json');
  }

  let fetchedAny = false;
  for (const setCode of targetSets) {
    if (!forceRefresh && Array.isArray(rawBySet[setCode]) && rawBySet[setCode].length > 0) {
      console.log(`[Import JP] Using cached ${setCode} (${rawBySet[setCode].length} raw items)`);
      continue;
    }
    rawBySet[setCode] = await fetchSetRaw(setCode);
    fetchedAny = true;
    await sleep(PAGE_DELAY_MS);
  }

  const normalized = buildNormalizedEntries(rawBySet, existingEnBaseIds);

  if (fetchedAny || !fs.existsSync(RAW_CACHE_FILE)) {
    fs.writeFileSync(
      RAW_CACHE_FILE,
      JSON.stringify(
        {
          fetchedAt: new Date().toISOString(),
          rawBySet,
          normalized,
        },
        null,
        2
      )
    );
  }

  // Summary per set
  console.log('\n=== COLLECTED JP SUMMARY (excluding existing EN baseIds) ===');
  for (const setCode of targetSets) {
    const list = normalized.filter((x) => x.set === setCode);
    const uniq = new Set(list.map((x) => x.baseId)).size;
    console.log(
      `  ${setCode.padEnd(8)} | Entries: ${String(list.length).padStart(3)} | Unique baseIds: ${String(uniq).padStart(3)}`
    );
  }
  const totalUniq = new Set(normalized.map((x) => x.baseId)).size;
  console.log(`  TOTAL    | Entries: ${normalized.length} | Unique baseIds: ${totalUniq}`);

  if (!skipImages) {
    console.log(`\n[Import JP] Syncing ${normalized.length} WebP images to public/cards/...`);
    const results = await runPool(normalized, IMG_CONCURRENCY, async (entry) => {
      const dest = path.join(CARDS_IMG_DIR, `${entry.id}.webp`);
      const res = await downloadWebp(entry.imageUrl, dest);
      return { id: entry.id, ...res };
    });
    const downloaded = results.filter((r) => r.status === 'downloaded').length;
    const cachedCount = results.filter((r) => r.status === 'cached').length;
    const failed = results.filter((r) => r.status === 'error');
    console.log(
      `[Import JP] Images complete: ${downloaded} downloaded, ${cachedCount} already cached, ${failed.length} failed`
    );
    if (failed.length > 0) {
      console.error('Failed images:', failed.slice(0, 15));
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error('[Import JP] Fatal error:', err);
  process.exit(1);
});
