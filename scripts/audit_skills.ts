import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCardSkillManual } from '../shared/engine/skillParser.js';
import type { Card } from '../shared/types/card.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const cardsPath = path.join(ROOT, 'src', 'data', 'cards.json');
const publicDir = path.join(ROOT, 'public');

const cards = JSON.parse(fs.readFileSync(cardsPath, 'utf-8')) as Card[];

interface SetStats {
  total: number;
  withSkill: number;
  automated: number;
  partialOrManual: number;
  unmappedCards: Array<{
    id: string;
    cardNo: string;
    name: string;
    cardType: string;
    skillText: string;
  }>;
}

const bySet = new Map<string, SetStats>();
const seenBaseCardNo = new Set<string>();
const uniqueStats = {
  total: 0,
  withSkill: 0,
  automated: 0,
  partialOrManual: 0,
  unmapped: [] as Array<{
    set: string;
    cardNo: string;
    name: string;
    cardType: string;
    skillText: string;
  }>,
};

let allTotal = 0;
let allWithSkill = 0;
let allAutomated = 0;
let allPartial = 0;

const missingImages: Array<{ id: string; localImage: string }> = [];
const emptyImages: Array<{ id: string; localImage: string }> = [];

for (const card of cards) {
  allTotal++;

  // Validate image file exists in public/cards/
  const relImg = card.localImage.replace(/^\/+/, '');
  const absImg = path.join(publicDir, relImg);
  if (!fs.existsSync(absImg)) {
    missingImages.push({ id: card.id, localImage: card.localImage });
  } else {
    const stat = fs.statSync(absImg);
    if (stat.size === 0) {
      emptyImages.push({ id: card.id, localImage: card.localImage });
    }
  }

  let s = bySet.get(card.set);
  if (!s) {
    s = {
      total: 0,
      withSkill: 0,
      automated: 0,
      partialOrManual: 0,
      unmappedCards: [],
    };
    bySet.set(card.set, s);
  }
  s.total++;

  const hasSkill = Boolean(card.skillText && card.skillText.trim().length > 0);
  const isUniqueBase = !seenBaseCardNo.has(card.cardNo);
  if (isUniqueBase) {
    seenBaseCardNo.add(card.cardNo);
    uniqueStats.total++;
  }

  if (!hasSkill) continue;

  allWithSkill++;
  s.withSkill++;
  if (isUniqueBase) uniqueStats.withSkill++;

  const fullyAuto = !isCardSkillManual(card);

  if (fullyAuto) {
    allAutomated++;
    s.automated++;
    if (isUniqueBase) uniqueStats.automated++;
  } else {
    allPartial++;
    s.partialOrManual++;
    s.unmappedCards.push({
      id: card.id,
      cardNo: card.cardNo,
      name: card.name,
      cardType: card.cardType,
      skillText: card.skillText!,
    });
    if (isUniqueBase) {
      uniqueStats.partialOrManual++;
      uniqueStats.unmapped.push({
        set: card.set,
        cardNo: card.cardNo,
        name: card.name,
        cardType: card.cardType,
        skillText: card.skillText!,
      });
    }
  }
}

console.log('============================================================');
console.log('VOBACA SIM — AUDITORIA DE SKILLS & IMAGENS');
console.log('============================================================');
console.log(
  `Total entradas em cards.json: ${allTotal} (${uniqueStats.total} cartas base únicas)`
);
console.log(
  `Cartas com skillText (todas): ${allWithSkill} | 100% Automatizadas: ${allAutomated} (${((allAutomated / allWithSkill) * 100).toFixed(1)}%) | Parciais/Manuais: ${allPartial}`
);
console.log(
  `Cartas com skillText (únicas): ${uniqueStats.withSkill} | 100% Automatizadas: ${uniqueStats.automated} (${((uniqueStats.automated / uniqueStats.withSkill) * 100).toFixed(1)}%) | Parciais/Manuais: ${uniqueStats.partialOrManual}`
);
console.log('');
console.log('--- Cobertura por Set ---');
for (const [setCode, st] of bySet.entries()) {
  const pct =
    st.withSkill > 0
      ? ((st.automated / st.withSkill) * 100).toFixed(1)
      : '100.0';
  console.log(
    `  ${setCode.padEnd(10)} | Total: ${String(st.total).padStart(3)} | Skills: ${String(st.withSkill).padStart(3)} | Auto: ${String(st.automated).padStart(3)} (${pct.padStart(5)}%) | Pend.: ${st.partialOrManual}`
  );
}

console.log('');
console.log('--- Verificação de Imagens (public/cards/) ---');
console.log(`Imagens faltando: ${missingImages.length}`);
console.log(`Imagens vazias (0 bytes): ${emptyImages.length}`);

const starterSets = ['HV-D01-EN', 'HV-D02-EN', 'HV-D03-EN'];
let starterFail = false;
console.log('');
console.log('--- Starter Decks (Alvo: 100% automatizados) ---');
for (const code of starterSets) {
  const st = bySet.get(code);
  if (!st) {
    console.log(`  ${code}: não encontrado em cards.json`);
    continue;
  }
  console.log(
    `  ${code}: ${st.automated}/${st.withSkill} (${st.withSkill ? ((st.automated / st.withSkill) * 100).toFixed(1) : '100.0'}%)`
  );
  if (st.partialOrManual > 0) {
    starterFail = true;
    for (const u of st.unmappedCards) {
      console.log(`    [PENDENTE] ${u.cardNo} (${u.name}): ${u.skillText}`);
    }
  }
}

console.log('');
console.log(
  `--- Cartas Únicas de Booster/Promo ainda pendentes (${uniqueStats.unmapped.length}) ---`
);
for (const u of uniqueStats.unmapped.slice(0, 40)) {
  const snippet = u.skillText.replace(/\s+/g, ' ').slice(0, 110);
  console.log(`  [${u.set}] ${u.cardNo} ${u.name} (${u.cardType}): ${snippet}`);
}
if (uniqueStats.unmapped.length > 40) {
  console.log(`  ... e mais ${uniqueStats.unmapped.length - 40} cartas.`);
}

if (missingImages.length > 0 || emptyImages.length > 0) {
  process.exitCode = 1;
}
if (starterFail) {
  console.error('\n[ERRO] Nem todas as cartas de Starter Deck estão 100% automatizadas!');
  process.exitCode = 1;
}
