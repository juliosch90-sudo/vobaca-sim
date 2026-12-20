#!/usr/bin/env node
/**
 * Builds public/data/cards-*.json and public/data/cards-manifest.json
 * from scripts/.cache/jp-raw.json + scripts/jp-translations.mjs.
 *
 * Usage:
 *   node scripts/build-jp-catalog.mjs [--sets=HV-D04]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALIAS_OF_BY_BASE_ID,
  CHARACTER_NAME_EN,
  EVENT_NAME_EN,
  SET_NAME_EN,
  SKILL_EN_BY_BASE_ID,
  translateAffiliation,
  translateAnnotation,
  translatePosition,
} from './jp-translations.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const DATA_DIR = path.join(ROOT, 'public', 'data');
const RAW_CACHE_FILE = path.join(ROOT, 'scripts', '.cache', 'jp-raw.json');

const SET_TO_COLLECTION = {
  'HV-D04': 'cards-d04.json',
  'HV-P03': 'cards-p03.json',
  'HV-P04': 'cards-p04.json',
  'HV-PR': 'cards-pr-jp.json',
  HVBP: 'cards-hvbp.json',
  HVBP2: 'cards-hvbp.json',
};

const args = process.argv.slice(2);
const setsArg = args.find((a) => a.startsWith('--sets='));
const requestedSets = setsArg
  ? new Set(
      setsArg
        .slice('--sets='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  : null;

function parseStat(raw) {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === '-') return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function convertRawEntry(entry) {
  const isEvent = entry.category === 'EVENT';
  const nameEn = isEvent
    ? (EVENT_NAME_EN[entry.baseId] ?? entry.nameJa)
    : (CHARACTER_NAME_EN[entry.nameJa] ?? entry.nameJa);

  const { affiliation, school, year } = translateAffiliation(
    entry.affiliationJa
  );
  const hasSkillJa = Boolean(entry.skillJa && entry.skillJa !== '-');
  const translatedSkill = hasSkillJa
    ? (SKILL_EN_BY_BASE_ID[entry.baseId] ?? '')
    : '';

  if (hasSkillJa && !translatedSkill) {
    throw new Error(
      `Missing English skill translation for ${entry.baseId} (${nameEn}): ${entry.skillJa}`
    );
  }

  const aliasOf = ALIAS_OF_BY_BASE_ID[entry.baseId] ?? undefined;

  return {
    id: entry.id,
    baseId: entry.baseId,
    ...(aliasOf ? { aliasOf } : {}),
    cardNo: entry.cardNo,
    name: nameEn,
    nameJa: entry.nameJa,
    set: entry.set,
    setName: SET_NAME_EN[entry.set] ?? entry.setNameJa,
    rarity: entry.rarity,
    variant: entry.variant,
    isParallel: entry.isParallel,
    cardType: isEvent ? 'Event' : 'Character',
    school,
    affiliation,
    affiliationJa: entry.affiliationJa || null,
    year,
    position: translatePosition(entry.positionJa),
    stats: {
      serve: parseStat(entry.serve),
      receive: parseStat(entry.receive),
      toss: parseStat(entry.toss),
      attack: parseStat(entry.attack),
      block: parseStat(entry.block),
    },
    skillText: translatedSkill,
    skillJa: hasSkillJa ? entry.skillJa : null,
    annotation: translateAnnotation(entry.noteJa),
    noteJa: entry.noteJa && entry.noteJa !== '-' ? entry.noteJa : null,
    illustrator: entry.illustrator,
    imageUrl: entry.imageUrl,
    localImage: entry.localImage,
    language: 'jp',
    translationSource: 'unofficial-en',
  };
}

function main() {
  const rawCache = JSON.parse(fs.readFileSync(RAW_CACHE_FILE, 'utf-8'));
  const normalized = rawCache.normalized || [];

  // Group requested entries by target file
  const filesToWrite = new Map();
  for (const entry of normalized) {
    if (requestedSets && !requestedSets.has(entry.set)) continue;
    const targetFile = SET_TO_COLLECTION[entry.set];
    if (!targetFile) continue;
    if (!filesToWrite.has(targetFile)) filesToWrite.set(targetFile, []);
    filesToWrite.get(targetFile).push(convertRawEntry(entry));
  }

  for (const [fileName, cards] of filesToWrite.entries()) {
    const outPath = path.join(DATA_DIR, fileName);
    fs.writeFileSync(outPath, JSON.stringify(cards, null, 2) + '\n');
    const uniq = new Set(cards.map((c) => c.baseId)).size;
    console.log(`[Build JP] Wrote ${fileName}: ${cards.length} entries (${uniq} unique baseIds)`);
  }

  // Rebuild cards-manifest.json from actual files in public/data/
  const collectionDefs = [
    { id: 'en', label: 'EN Official (D01-D03, P01-P02, PR-EN)', file: 'cards-en.json', language: 'en' },
    { id: 'd04', label: 'HV-D04 Aoba Johsai (JP)', file: 'cards-d04.json', language: 'jp' },
    { id: 'p03', label: 'HV-P03 Youth Training Camp (JP)', file: 'cards-p03.json', language: 'jp' },
    { id: 'p04', label: 'HV-P04 Talent and Sense (JP)', file: 'cards-p04.json', language: 'jp' },
    { id: 'pr-jp', label: 'HV-PR Promos (JP)', file: 'cards-pr-jp.json', language: 'jp' },
    { id: 'hvbp', label: 'HVBP / HVBP2 Donpisha Decks (JP)', file: 'cards-hvbp.json', language: 'jp' },
  ];

  let totalCards = 0;
  const collections = collectionDefs.map((def) => {
    const fp = path.join(DATA_DIR, def.file);
    const list = fs.existsSync(fp)
      ? JSON.parse(fs.readFileSync(fp, 'utf-8'))
      : [];
    const uniq = new Set(list.map((c) => c.baseId || c.cardNo)).size;
    totalCards += list.length;
    return {
      ...def,
      count: list.length,
      uniqueBaseCount: uniq,
    };
  });

  const manifest = {
    version: `2026.12.20.${totalCards}`,
    updatedAt: new Date().toISOString(),
    totalCards,
    collections,
  };

  fs.writeFileSync(
    path.join(DATA_DIR, 'cards-manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n'
  );
  console.log(`[Build JP] Updated cards-manifest.json: ${totalCards} total cards across ${collections.filter((c) => c.count > 0).length} populated collections.`);
}

main();
