import type { DeckList } from '../types/game.js';

export const PREBUILT_DECKS: DeckList[] = [
  {
    id: 'prebuilt-karasuno-d01',
    name: 'Karasuno High School (HV-D01)',
    description:
      'Starter Deck HV-D01-EN — Ataque rápido com Hinata & Kageyama, recepções fortes de Nishinoya e saques de Yamaguchi.',
    isPrebuilt: true,
    entries: [
      { cardId: 'HV-D01-001-EN', count: 4 },
      { cardId: 'HV-D01-002-EN', count: 4 },
      { cardId: 'HV-D01-003-EN', count: 4 },
      { cardId: 'HV-D01-004-EN', count: 3 },
      { cardId: 'HV-D01-005-EN', count: 4 },
      { cardId: 'HV-D01-006-EN', count: 3 },
      { cardId: 'HV-D01-007-EN', count: 3 },
      { cardId: 'HV-D01-008-EN', count: 3 },
      { cardId: 'HV-D01-009-EN', count: 3 },
      { cardId: 'HV-D01-010-EN', count: 3 },
      { cardId: 'HV-D01-011-EN', count: 3 },
      { cardId: 'HV-D01-012-EN', count: 3 },
    ],
  },
  {
    id: 'prebuilt-nekoma-d02',
    name: 'Nekoma High School (HV-D02)',
    description:
      'Starter Deck HV-D02-EN — Defesa incansável e controle tático com Kenma, bloqueios de Kuroo, Yaku/Shibayama e busca no topo.',
    isPrebuilt: true,
    entries: [
      { cardId: 'HV-D02-001-EN', count: 4 },
      { cardId: 'HV-D02-002-EN', count: 4 },
      { cardId: 'HV-D02-003-EN', count: 4 },
      { cardId: 'HV-D02-004-EN', count: 4 },
      { cardId: 'HV-D02-005-EN', count: 3 },
      { cardId: 'HV-D02-006-EN', count: 3 },
      { cardId: 'HV-D02-007-EN', count: 3 },
      { cardId: 'HV-D02-008-EN', count: 3 },
      { cardId: 'HV-D02-009-EN', count: 3 },
      { cardId: 'HV-D02-010-EN', count: 3 },
      { cardId: 'HV-D02-011-EN', count: 3 },
      { cardId: 'HV-D02-012-EN', count: 3 },
    ],
  },
  {
    id: 'prebuilt-inarizaki-d03',
    name: 'Inarizaki High School (HV-D03)',
    description:
      'Starter Deck HV-D03-EN — Pressão ofensiva dos Gêmeos Miya (Atsumu & Osamu), saques explosivos, Suna, Aran e defesas sólidas de Kita e Akagi.',
    isPrebuilt: true,
    entries: [
      { cardId: 'HV-D03-001-EN', count: 3 },
      { cardId: 'HV-D03-002-EN', count: 3 },
      { cardId: 'HV-D03-003-EN', count: 3 },
      { cardId: 'HV-D03-004-EN', count: 3 },
      { cardId: 'HV-D03-005-EN', count: 3 },
      { cardId: 'HV-D03-006-EN', count: 4 },
      { cardId: 'HV-D03-007-EN', count: 3 },
      { cardId: 'HV-D03-008-EN', count: 3 },
      { cardId: 'HV-D03-009-EN', count: 3 },
      { cardId: 'HV-D03-010-EN', count: 3 },
      { cardId: 'HV-D03-011-EN', count: 3 },
      { cardId: 'HV-D03-012-EN', count: 3 },
      { cardId: 'HV-D03-013-EN', count: 3 },
    ],
  },
  {
    id: 'prebuilt-aobajohsai-d04',
    name: 'Aoba Johsai High School (HV-D04)',
    description:
      'Starter Deck HV-D04 (JP · Unofficial EN) — Saque letal de Toru Oikawa, ataque de virada de Hajime Iwaizumi, Stuffed(6) de Kindaichi e controle de quadra de Aoba Johsai.',
    isPrebuilt: true,
    entries: [
      { cardId: 'HV-D04-001', count: 3 },
      { cardId: 'HV-D04-002', count: 3 },
      { cardId: 'HV-D04-003', count: 3 },
      { cardId: 'HV-D04-004', count: 3 },
      { cardId: 'HV-D04-005', count: 3 },
      { cardId: 'HV-D04-006', count: 4 },
      { cardId: 'HV-D04-007', count: 3 },
      { cardId: 'HV-D04-008', count: 3 },
      { cardId: 'HV-D04-009', count: 3 },
      { cardId: 'HV-D04-010', count: 3 },
      { cardId: 'HV-D04-011', count: 3 },
      { cardId: 'HV-D04-012', count: 3 },
      { cardId: 'HV-D04-013', count: 3 },
    ],
  },
  // =========================================================================
  // META 4弾 / VOBACA-1 GP 2026 PRESET DECKS
  // =========================================================================
  {
    id: 'META-NEKOMA',
    name: 'Nekoma Física (Vobaca-1 GP)',
    school: 'Nekoma',
    category: 'meta',
    badge: 'META 4弾',
    description:
      'Campeã do Vobaca-1 GP — Motor de busca física (13 cartas de Lev + Inuoka), Kenma 1頂 (SR/SEC), Yaku 1S, Kuroo 1頂, Kai, bloqueio Deflection(2) e fechamento T2/A3 com Hoshiumi/Sugawara.',
    isPrebuilt: true,
    entries: [
      { cardId: 'HV-P01-018-EN', count: 3 }, // 1頂/SR Kenma Kozume (Set +1 & debuff)
      { cardId: 'HV-P01-017-EN', count: 3 }, // 1頂/SEC Kenma Kozume (S2 R2 T2 A1 B2)
      { cardId: 'HV-P01-023-EN', count: 3 }, // 1S/R Morisuke Yaku (RCV 5 + reativo +2 RCV)
      { cardId: 'HV-P01-020-EN', count: 3 }, // 1頂/SEC Tetsuro Kuroo (S5 R2 A3 B2)
      { cardId: 'HV-PR-044-EN', count: 3 }, // P So Inuoka (R4 A2 B1, Evento Nekoma → Event Area)
      { cardId: 'HV-P03-036', count: 4 }, // 3R Lev Haiba (B3 Deflection(2))
      { cardId: 'HV-P03-038', count: 3 }, // 3N So Inuoka (A3 B2 +3 BLK)
      { cardId: 'HV-P01-026-EN', count: 3 }, // 1C Lev Haiba (S2 R3 A3 B3 — 13 Lev+Inuoka no total)
      { cardId: 'HV-P01-027-EN', count: 3 }, // 1UC Nobuyuki Kai (R4 T1 A3)
      { cardId: 'HV-P03-025', count: 2 }, // 3R Korai Hoshiumi (T2 A3 B2)
      { cardId: 'HV-D01-009-EN', count: 2 }, // D Koushi Sugawara (T2 A3 B1)
      { cardId: 'HV-P01-032-EN', count: 2 }, // 1R/UC Tamahiko Teshiro (S3 T1 silencia RCV/SET)
      { cardId: 'HV-D02-012-EN', count: 3 }, // Evento Físico (busca Lev/Inuoka)
      { cardId: 'HV-PR-030-EN', count: 2 }, // Evento Chō-meiyo (+2 RCV Nekoma)
      { cardId: 'HV-P03-088', count: 1 }, // Evento Akane & Alisa (recupera 2 Guts Nekoma)
    ],
  },
  {
    id: 'META-SEIJOH',
    name: 'Aoba Johsai (Controle 1弾+4弾)',
    school: 'Aoba Johsai',
    category: 'meta',
    badge: 'META 4弾',
    description:
      'Controle 1弾+4弾 — Pressão de saque com Oikawa (1頂/1R/4頂), Iwaizumi 4頂/4R/1S com trava de bloqueio, base sólida de Watari/Hanamaki/Yahaba/Kunimi e Donpisha!!!.',
    isPrebuilt: true,
    entries: [
      { cardId: 'HV-P04-017', count: 3 }, // 4頂/ULT Toru Oikawa (S5 T2 B2)
      { cardId: 'HV-P04-016', count: 2 }, // 4頂/UT Toru Oikawa (reativo Iwaizumi ATK 4)
      { cardId: 'HV-P01-033-EN', count: 2 }, // 1頂/SR Toru Oikawa (S5 T1 +2 parâmetro)
      { cardId: 'HV-P01-034-EN', count: 2 }, // 1R/UC Toru Oikawa (S5 +1 SRV + debuff)
      { cardId: 'HV-P04-021', count: 3 }, // 4R Hajime Iwaizumi (S4 A3 proteção contra redução)
      { cardId: 'HV-P04-020', count: 2 }, // 4頂/UT Hajime Iwaizumi (R5 +4 ATK + trava Block)
      { cardId: 'HV-P01-035-EN', count: 3 }, // 1S/R Hajime Iwaizumi (A2 B3 +2 ATK + trava busca)
      { cardId: 'HV-P04-027', count: 4 }, // 4R Shinji Watari (R6)
      { cardId: 'HV-P01-039-EN', count: 2 }, // 1N/C Shinji Watari (R5 T1 +2 RCV vs Ofensiva ≥ 6)
      { cardId: 'HV-P04-029', count: 4 }, // 4R Akira Kunimi (S2 R5 A3)
      { cardId: 'HV-D04-007', count: 3 }, // D Takahiro Hanamaki (R5 T1 A2)
      { cardId: 'HV-P01-040-EN', count: 3 }, // 1C Shigeru Yahaba (S2 R3 T2 A2 B1)
      { cardId: 'HV-P04-024', count: 2 }, // 4C Issei Matsukawa (T1 A3 B3)
      { cardId: 'HV-P04-088', count: 3 }, // Evento SPOT ON!!! (Donpisha!!! +1 ATK & -1 RCV)
      { cardId: 'HV-P04-089', count: 2 }, // Evento Thank You for These 3 Years!!! (+1 RCV)
    ],
  },
  {
    id: 'META-KARASUNO',
    name: 'Karasuno (Open / Sugawara)',
    school: 'Karasuno',
    category: 'meta',
    badge: 'META 4弾',
    description:
      'Top 3 do Vobaca-1 GP — Ataque sincronizado com Sugawara 4頂, dupla Hinata/Kageyama, defesa forte de Nishinoya/Sawamura, saque anti-Líbero de Yamaguchi 4S e loop Open/Broad/Orikō-san.',
    isPrebuilt: true,
    entries: [
      { cardId: 'HV-P04-011', count: 4 }, // 4頂/UT Koshi Sugawara (Synchronized Attack Karasuno 3)
      { cardId: 'HV-P04-010', count: 3 }, // 4頂/SEC Koshi Sugawara (S3 R3 T2 A1 B1)
      { cardId: 'HV-P04-002', count: 3 }, // 4頂/SR Tobio Kageyama (reativo Hinata)
      { cardId: 'HV-P03-048', count: 2 }, // 3頂/ULT Tobio Kageyama (S1 T2 A2 B3)
      { cardId: 'HV-P02-001-EN', count: 3 }, // 2S/R Shoyo Hinata (S2 A3 B2)
      { cardId: 'HV-PR-003-EN', count: 3 }, // P Shoyo Hinata (descarta 1 → +2 ATK)
      { cardId: 'HV-PR-074', count: 3 }, // P Shoyo Hinata (S2 R5 A3)
      { cardId: 'HV-PR-022-EN', count: 4 }, // P Daichi Sawamura (R5)
      { cardId: 'HV-P01-011-EN', count: 4 }, // 1UC Yu Nishinoya (R6)
      { cardId: 'HV-P04-004', count: 2 }, // 4S Tadashi Yamaguchi (S5 anti-Li)
      { cardId: 'HV-P01-013-EN', count: 2 }, // 1N/C Chikara Ennoshita (Mão +2 RCV)
      { cardId: 'HV-P01-078-EN', count: 3 }, // Evento FOUR SET (Open Attack)
      { cardId: 'HV-D01-012-EN', count: 2 }, // Evento SLIDE ATTACK (Broad Attack)
      { cardId: 'HV-P03-086', count: 2 }, // Evento Orikō-san (SET = 2 + recicla Evento de Ataque)
    ],
  },
  {
    id: 'META-YOUTH',
    name: 'All-Japan Youth (Midrange)',
    school: 'All-Japan Youth',
    category: 'meta',
    badge: 'META 4弾',
    description:
      'Midrange de Eventos Youth — Hoshiumi 3頂, Sakusa 3S/4S/P reciclando a Área de Eventos, Atsumu 3頂, Kageyama Youth, Komori 3S e Chigaya 3R.',
    isPrebuilt: true,
    entries: [
      { cardId: 'HV-P03-023', count: 4 }, // 3頂/UT Korai Hoshiumi (Event→Drop +3 parâmetro)
      { cardId: 'HV-P03-025', count: 3 }, // 3R Korai Hoshiumi (S1 T2 A3 B2)
      { cardId: 'HV-P03-020', count: 3 }, // 3頂/UT Tobio Kageyama (Karasuno/Youth reativo)
      { cardId: 'HV-P04-075', count: 2 }, // 4R Tobio Kageyama (S4 T2 A3 Youth)
      { cardId: 'HV-P03-021', count: 3 }, // 3頂/UT Atsumu Miya (SET +2 + recupera Evento Youth)
      { cardId: 'HV-P03-022', count: 3 }, // 3R Atsumu Miya (S1 T2 A2 B3)
      { cardId: 'HV-P03-028', count: 4 }, // 3S/SR Motoya Komori (R5 Youth)
      { cardId: 'HV-P03-030', count: 3 }, // 3R Eikichi Chigaya (A3 B3 anti-Ofensiva ≥ 8)
      { cardId: 'HV-P03-026', count: 2 }, // 3S/SR Kiyoomi Sakusa (A3 B2 Event→Drop +2 BLK)
      { cardId: 'HV-P04-077', count: 3 }, // 4S/SR Kiyoomi Sakusa (R4 A1 B2 +3 parâmetro)
      { cardId: 'HV-PR-081', count: 2 }, // P Kiyoomi Sakusa (S4 R2 A2 B1 Block Out)
      { cardId: 'HV-P03-084', count: 3 }, // Evento Fuki Hibarida (Youth +1 RCV)
      { cardId: 'HV-P03-085', count: 3 }, // Evento BAM!! (Don!! Youth +1 ATK / Hoshiumi +2)
      { cardId: 'HV-P03-087', count: 2 }, // Evento Pulled Up by the Skill Around You (Mawari)
    ],
  },
  {
    id: 'META-FUKURODANI',
    name: 'Fukurodani (Odd-Guts Bokuto)',
    school: 'Fukurodani',
    category: 'meta',
    badge: 'META 4弾',
    description:
      'Explosão de Guts ímpares — Bokuto 1頂 (+5 ATK com Guts ímpares no Ataque), dupla Akaashi 1S/1R, paredão defensivo de Komi/Konoha e 5× Sono Shunkan.',
    isPrebuilt: true,
    entries: [
      { cardId: 'HV-P01-043-EN', count: 5 }, // 1頂/SR Kotaro Bokuto (Odd-Guts +5 ATK)
      { cardId: 'HV-P01-045-EN', count: 6 }, // 1S/R Keiji Akaashi (paga 4 Guts Set+Ataque)
      { cardId: 'HV-P01-046-EN', count: 5 }, // 1R/UC Keiji Akaashi (S1 R3 T2 A1 B2)
      { cardId: 'HV-P01-050-EN', count: 4 }, // 1C Haruki Komi (R6)
      { cardId: 'HV-PR-047-EN', count: 3 }, // P Haruki Komi (R5 descarta 1 → +2 RCV)
      { cardId: 'HV-P01-047-EN', count: 3 }, // 1UC Akinori Konoha (R5 reativo Ataque)
      { cardId: 'HV-P01-049-EN', count: 3 }, // 1C Yamato Sarukui (S1 T1 A3 B3)
      { cardId: 'HV-P01-051-EN', count: 3 }, // 1C Tatsuki Washio (S3 B3)
      { cardId: 'HV-P03-062', count: 2 }, // 3N/C Akinori Konoha (S3 R5 A2)
      { cardId: 'HV-PR-006-EN', count: 1 }, // P Kotaro Bokuto (S3 R2 A3 B3)
      { cardId: 'HV-P01-090-EN', count: 5 }, // Evento THAT MOMENT (Sono Shunkan — compra até 7 no Lost)
    ],
  },
];

export const PRESET_DECKS: DeckList[] = PREBUILT_DECKS;
