import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import { loadServerCardDatabase } from '../../server/cardLoader.js';
import { createVobacaServer } from '../../server/index.js';
import type { PlayerId } from '../../shared/types/game.js';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'test-artifacts');
fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });

interface PageTelemetry {
  consoleErrors: string[];
  pageErrors: string[];
  failedResponses: string[];
  wsFrames: string[];
}

function attachTelemetry(page: Page, label: string): PageTelemetry {
  const tel: PageTelemetry = {
    consoleErrors: [],
    pageErrors: [],
    failedResponses: [],
    wsFrames: [],
  };

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      tel.consoleErrors.push(`[${label}] console.error: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    tel.pageErrors.push(`[${label}] pageerror: ${err.message}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      tel.failedResponses.push(
        `[${label}] HTTP ${res.status()} ${res.url()}`
      );
    }
  });
  page.on('websocket', (ws) => {
    ws.on('framereceived', (frame) => {
      if (typeof frame.payload === 'string') {
        tel.wsFrames.push(frame.payload);
      }
    });
  });

  return tel;
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`E2E ASSERTION FAILED: ${msg}`);
  }
}

async function run() {
  const srv = createVobacaServer({
    serveStatic: true,
    quiet: true,
    rateLimitMax: 500,
  });
  const port = await srv.listen(0);
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[E2E] Servidor de teste iniciado em ${baseUrl}`);

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch {
    try {
      browser = await chromium.launch({ headless: true, channel: 'chrome' });
    } catch {
      browser = await chromium.launch({ headless: true, channel: 'msedge' });
    }
  }
  const allTelemetries: PageTelemetry[] = [];
  let passedChecks = 0;

  try {
    // =========================================================================
    // TEST 1: LOBBY INICIAL (SEM AUTO-START, SEM MULLIGAN AUTOMÁTICO)
    // =========================================================================
    const ctx1 = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page1 = await ctx1.newPage();
    const tel1 = attachTelemetry(page1, 'Solo/Lobby');
    allTelemetries.push(tel1);

    await page1.goto(baseUrl, { waitUntil: 'networkidle' });
    await page1.waitForSelector('[data-testid="home-lobby"]', { timeout: 10000 });
    assert(
      (await page1.locator('[data-testid="mulligan-modal"]').count()) === 0,
      'Modal de Mulligan NÃO deve abrir automaticamente ao carregar /'
    );
    assert(
      (await page1.locator('[data-testid="mode-card-vs-bot"]').isVisible()) &&
      (await page1.locator('[data-testid="mode-card-local-2p"]').isVisible()) &&
      (await page1.locator('[data-testid="mode-card-online"]').isVisible()),
      'Os 3 modos de jogo (vs Bot, Local, Online) devem estar visíveis no Lobby'
    );
    const catalogBadge = await page1
      .locator('[data-testid="lobby-catalog-count-badge"]')
      .innerText();
    assert(
      catalogBadge.includes('745') && !catalogBadge.includes('344'),
      `Badge do catálogo no Lobby deve refletir 745 cartas dinamicamente (encontrado: ${catalogBadge})`
    );

    await page1.screenshot({
      path: path.join(ARTIFACTS_DIR, '01-lobby.png'),
      fullPage: false,
    });
    console.log('[E2E] ✔ 1. Lobby inicial validado + screenshot 01-lobby.png');
    passedChecks++;

    // =========================================================================
    // TEST 2: DECKBUILDER (>4 CÓPIAS OK, 9 EVENTOS INVÁLIDO, 40/40 PERSISTIDO)
    // =========================================================================
    await page1.locator('[data-testid="nav-tab-DECKBUILDER"]').click();
    await page1.waitForSelector('input[placeholder*="Buscar nome"]', {
      timeout: 5000,
    });

    // Create a brand new empty custom deck
    await page1.getByRole('button', { name: '+ Novo' }).click();
    const nameInput = page1.locator('input[type="text"]').nth(1);
    await nameInput.fill('QA Custom Karasuno');
    const searchInput = page1.locator('input[placeholder*="Buscar nome"]');

    // Verify ALL new JP set filters (HV-D04, HV-P03, HV-P04, HV-PR, HVBP, HVBP2) + JP · Unofficial EN badge + Ver texto JP toggle!
    const setSelect = page1.locator('select').nth(2);
    for (const jpSet of ['HV-D04', 'HV-P03', 'HV-P04', 'HV-PR', 'HVBP', 'HVBP2']) {
      await setSelect.selectOption(jpSet);
      await page1.waitForTimeout(80);
      const visibleCards = await page1.locator('div.group.relative.flex.cursor-pointer').count();
      assert(visibleCards > 0, `Filtro de set ${jpSet} deve exibir cartas no Deckbuilder`);
    }
    // Hover a HV-P04 card with skill -> verify JP · Unofficial EN badge and Ver texto JP toggle!
    await setSelect.selectOption('HV-P04');
    await searchInput.fill('HV-P04-001');
    await page1.waitForTimeout(120);
    await page1.locator('div.group.relative.flex.cursor-pointer').first().hover();
    await page1.waitForSelector('[data-testid="jp-translation-badge"]', { timeout: 3000 });
    const jpToggleBtn = page1.locator('[data-testid="toggle-jp-text-btn"]');
    assert(await jpToggleBtn.isVisible(), 'Toggle "Ver texto JP" deve aparecer no Inspetor para cartas JP');
    await jpToggleBtn.click();
    const inspectorTextJa = await page1.locator('aside').last().innerText();
    assert(
      inspectorTextJa.includes('アタックエリア') || inspectorTextJa.includes('烏野'),
      'Clicar em "Ver texto JP" deve exibir o texto japonês original (skillJa)'
    );
    await jpToggleBtn.click(); // back to EN
    await setSelect.selectOption('ALL');

    // Filter to HV-P01-060-EN (Booster card [Deflection (2)]) -> now 100% automated (0 Skill Manual badges)!
    await searchInput.fill('HV-P01-060-EN');
    await page1.waitForTimeout(150);
    assert(
      (await page1.locator('[data-testid="manual-skill-badge"]').count()) === 0,
      'Todas as cartas do catálogo devem estar automatizadas (0 badges Skill Manual)'
    );
    await page1.locator('div.group.relative.flex.cursor-pointer').first().click();

    // Filter to HV-D01-001-EN (Shoyo Hinata Character) and add 6 copies (>4 copies allowed!)
    await searchInput.fill('HV-D01-001-EN');
    await page1.waitForTimeout(150);
    const hinataCard = page1.locator('div.group.relative.flex.cursor-pointer').first();
    for (let i = 0; i < 6; i++) {
      await hinataCard.click();
    }
    const badge6 = await hinataCard.innerText();
    assert(
      badge6.includes('×6'),
      `Deve permitir adicionar >4 cópias da mesma carta (encontrado: ${badge6})`
    );

    // Filter to HV-D01-011-EN (Event) and add 9 copies -> MUST mark Invalid & disable Play!
    await searchInput.fill('HV-D01-011-EN');
    await page1.waitForTimeout(150);
    const eventCard = page1.locator('div.group.relative.flex.cursor-pointer').first();
    for (let i = 0; i < 9; i++) {
      await eventCard.click();
    }
    const bodyText9Ev = await page1.locator('body').innerText();
    assert(
      bodyText9Ev.includes('9/8') || bodyText9Ev.includes('8 Eventos'),
      'Deckbuilder deve alertar quando há 9 Eventos (limite oficial é 8)'
    );
    const playDeckBtn = page1.getByRole('button', { name: /Jogar Deck/i });
    assert(
      await playDeckBtn.isDisabled(),
      'Botão "Jogar Deck" deve ficar bloqueado quando o deck é inválido (9 Eventos)'
    );

    // Verify Lobby also marks this custom deck as Inválido and blocks Iniciar Partida!
    await page1.locator('[data-testid="nav-tab-HOME"]').click();
    await page1.waitForSelector('[data-testid="home-lobby"]');
    await page1.getByText('QA Custom Karasuno').first().click();
    assert(
      await page1.locator('[data-testid="start-match-btn"]').isDisabled(),
      'Lobby deve bloquear "Iniciar Partida" quando deck com 9 Eventos está selecionado'
    );

    // Go back to Deckbuilder, remove 1 Event (9 -> 8) and add 26 Characters (total 6+8+26 = 40!)
    await page1.locator('[data-testid="nav-tab-DECKBUILDER"]').click();
    await page1.waitForSelector('input[placeholder*="Buscar nome"]');

    // Click minus button on the Event row in the deck list (Event is listed after Characters)
    const minusButtons = page1.locator('button:has-text("−"), button:has-text("-")');
    await minusButtons.last().click();

    await page1.locator('input[placeholder*="Buscar nome"]').fill('HV-D01-008-EN');
    await page1.waitForTimeout(150);
    const daichiCard = page1.locator('div.group.relative.flex.cursor-pointer').first();
    for (let i = 0; i < 25; i++) {
      await daichiCard.click();
    }

    assert(
      !(await page1.getByRole('button', { name: /Jogar Deck/i }).isDisabled()),
      'Deck 40/40 com 8 Eventos e >4 cópias repetidas deve ser Válido!'
    );

    // Verify HV-PR-101 is classified as Event (official override), counts toward 8-Event limit, and all 7 new promo WebPs load + open zoom!
    await page1.locator('[data-testid="nav-tab-DATABASE"]').click();
    await page1.waitForSelector('input[placeholder*="Buscar nome"]', { timeout: 5000 });
    const dbSearch = page1.locator('input[placeholder*="Buscar nome"]');
    const dbTypeSelect = page1.locator('select').nth(1);
    await dbTypeSelect.selectOption('Event');
    await dbSearch.fill('HV-PR-101');
    await page1.waitForTimeout(200);
    const pr101Img = page1.locator('img[src="/cards/HV-PR-101.webp"]').first();
    assert(
      await pr101Img.isVisible(),
      'HV-PR-101 deve aparecer filtrada como Event na Base de Cartas'
    );
    await dbTypeSelect.selectOption('ALL');
    for (const newId of [
      'HV-PR-097',
      'HV-PR-097-PR',
      'HV-PR-098',
      'HV-PR-099',
      'HV-PR-100',
      'HV-PR-101',
      'HV-PR-106',
    ]) {
      await dbSearch.fill(newId);
      await page1.waitForTimeout(150);
      const img = page1.locator(`img[src="/cards/${newId}.webp"]`).first();
      await img.waitFor({ state: 'visible', timeout: 5000 });
      const loaded = await img.evaluate(
        (el: HTMLImageElement) => el.complete && el.naturalWidth > 0
      );
      assert(loaded, `Imagem /cards/${newId}.webp não carregou na Base de Cartas`);
      if (newId === 'HV-PR-097-PR' || newId === 'HV-PR-101') {
        await img.click();
        await page1.waitForSelector('[data-testid="card-zoom-modal"]', { timeout: 3000 });
        await page1.keyboard.press('Escape');
        await page1.waitForTimeout(150);
      }
    }

    // Back to Deckbuilder and verify HV-PR-101 counts toward the 8-Event limit
    await page1.locator('[data-testid="nav-tab-DECKBUILDER"]').click();
    await page1.waitForSelector('input[placeholder*="Buscar nome"]', { timeout: 5000 });
    await page1.getByRole('button', { name: '+ Novo' }).click();
    const ev101Search = page1.locator('input[placeholder*="Buscar nome"]');
    await ev101Search.fill('HV-PR-101');
    await page1.waitForTimeout(150);
    const pr101DeckCard = page1.locator('div.group.relative.flex.cursor-pointer').first();
    for (let i = 0; i < 9; i++) {
      await pr101DeckCard.click();
    }
    const pr101DeckBody = await page1.locator('body').innerText();
    assert(
      pr101DeckBody.includes('9/8') || pr101DeckBody.includes('8 Eventos'),
      'HV-PR-101 deve contar no limite oficial de 8 Eventos no Deckbuilder'
    );
    await page1.getByRole('button', { name: 'Excluir' }).click();

    // Reload page and confirm custom deck persisted in localStorage AND triggers Online Skill Manual warning!
    await page1.reload({ waitUntil: 'networkidle' });
    await page1.waitForSelector('[data-testid="home-lobby"]');
    const persistedDeckBtn = page1.getByText('QA Custom Karasuno').first();
    assert(
      await persistedDeckBtn.isVisible(),
      'Deck customizado salvo deve persistir no localStorage após reload'
    );
    await persistedDeckBtn.click();
    await page1.locator('[data-testid="mode-card-online"]').click();
    await page1.waitForSelector('[data-testid="online-lobby-panel"]', {
      timeout: 5000,
    });
    assert(
      (await page1.locator('[data-testid="online-manual-skills-warning"]').count()) === 0,
      'Com 100% das cartas automatizadas, nenhum aviso de Skill Manual deve aparecer no Lobby Online'
    );
    console.log(
      '[E2E] ✔ 2. Deckbuilder validado (>4 cópias, bloqueio 9 Eventos, 40/40 persistido, 100% cartas automatizadas)'
    );
    passedChecks++;

    // =========================================================================
    // TEST 3: PARTIDA VS BOT COM PRESET HV-D04 AOBA JOHSAI (MULLIGAN ZOOM, RALLIES, AUDIO, PT-BR)
    // =========================================================================
    await page1.locator('[data-testid="mode-card-vs-bot"]').click();
    await page1.locator('[data-testid="p1-deck-prebuilt-aobajohsai-d04"]').click();
    await page1.locator('[data-testid="p2-deck-prebuilt-nekoma-d02"]').click();
    await page1.locator('[data-testid="start-match-btn"]').click();

    // Mulligan modal MUST open only after clicking Iniciar Partida
    await page1.waitForSelector('[data-testid="mulligan-modal"]', { timeout: 5000 });
    const mulliganCards = page1.locator('[data-testid="mulligan-card"]');
    assert((await mulliganCards.count()) === 6, 'Mulligan deve mostrar 6 cartas');

    // Hover a card -> updates live preview strip
    await mulliganCards.first().hover();
    const previewText = await page1.locator('[data-testid="mulligan-preview"]').innerText();
    assert(
      previewText.includes('HV-'),
      'Hover no modal de Mulligan deve exibir preview da carta'
    );

    // Right-click a card -> opens central CardZoomModal
    await mulliganCards.first().click({ button: 'right' });
    await page1.waitForSelector('[data-testid="card-zoom-modal"]', { timeout: 3000 });
    await page1.screenshot({
      path: path.join(ARTIFACTS_DIR, '02-mulligan-zoom.png'),
      fullPage: false,
    });
    // Close zoom modal (press Escape or click close)
    await page1.keyboard.press('Escape');
    if ((await page1.locator('[data-testid="card-zoom-modal"]').count()) > 0) {
      await page1.locator('[data-testid="card-zoom-modal"] button').first().click();
    }

    // Confirm Mulligan (keep hand)
    await page1
      .locator('[data-testid="mulligan-modal"] button')
      .filter({ hasText: /Manter|Trocar|Confirmar/i })
      .last()
      .click();
    await page1.waitForSelector('[data-testid="mulligan-modal"]', {
      state: 'detached',
      timeout: 5000,
    });

    // Check Event Area, GUTS badges, unobstructed hand art vs stat strip, and PT-BR button label!
    assert(
      await page1.locator('[data-testid="event-area-p1"]').isVisible(),
      'Event Area do P1 deve estar visível na quadra'
    );
    assert(
      await page1.locator('[data-testid="guts-badge-attack"]').first().isVisible(),
      'Badge de Guts por zona deve estar visível'
    );

    // Check unobstructed hand card artwork (img bottom <= stat strip top)
    const handCardCheck = await page1.evaluate(() => {
      const card = document.querySelector('[data-testid="hand-card"]');
      if (!card) return { ok: false, reason: 'no hand-card' };
      const img = card.querySelector('img');
      const divs = card.querySelectorAll('div');
      if (!img || divs.length < 2) return { ok: false, reason: 'missing children' };
      const imgRect = img.getBoundingClientRect();
      const stripRect = divs[1].getBoundingClientRect();
      return {
        ok: imgRect.bottom <= stripRect.top + 1,
        imgBottom: imgRect.bottom,
        stripTop: stripRect.top,
      };
    });
    assert(
      handCardCheck.ok,
      `Faixa de atributos da mão não pode cobrir a arte da carta (${JSON.stringify(handCardCheck)})`
    );

    // Play rallies until Set 2 (at least 1 full set completed!)
    let setFinished = false;
    for (let step = 0; step < 90; step++) {
      const bodyText = await page1.locator('body').innerText();
      if (bodyText.includes('Set 2') || bodyText.includes('Fim de Jogo') || bodyText.includes('Venceu a Partida')) {
        setFinished = true;
        break;
      }

      // Check PT-BR standardization (no stray "(LOST)" button)
      const passBtn = page1.locator('[data-testid="pass-concede-btn"]');
      if ((await passBtn.count()) > 0 && (await passBtn.isVisible())) {
        const txt = await passBtn.innerText();
        assert(
          !txt.includes('(LOST)'),
          `Botão de passar deve estar padronizado em PT-BR sem "(LOST)" (encontrado: ${txt})`
        );
      }

      // If SelectionModal is open, pick valid option / confirm
      const modal = page1.locator('[data-testid="selection-modal"]');
      if ((await modal.count()) > 0 && (await modal.isVisible())) {
        const confirmPrompt = page1.locator('[data-testid="prompt-confirm-btn"]');
        if ((await confirmPrompt.count()) > 0) {
          if (await confirmPrompt.isDisabled()) {
            const clickableCards = modal.locator('[data-testid="prompt-card"]:not([disabled])');
            if ((await clickableCards.count()) > 0) {
              await clickableCards.first().click();
            }
          }
          if (!(await confirmPrompt.isDisabled())) {
            await confirmPrompt.click();
          }
        } else {
          // CHOOSE_OPTION modal: click last enabled button (skip or option)
          const enabledOpts = modal.locator('button:not([disabled])');
          if ((await enabledOpts.count()) > 0) {
            await enabledOpts.first().click();
          }
        }
        await page1.waitForTimeout(150);
        continue;
      }

      // If DEFENSE_CHOICE buttons visible, alternate/click Receive
      const rcvBtn = page1.locator('[data-testid="choose-receive-btn"]');
      if ((await rcvBtn.count()) > 0 && (await rcvBtn.isVisible())) {
        await rcvBtn.click();
        await page1.waitForTimeout(200);
        continue;
      }

      // If confirm phase is enabled, click it!
      const confirmBtn = page1.locator('[data-testid="confirm-phase-btn"]');
      if (
        (await confirmBtn.count()) > 0 &&
        (await confirmBtn.isVisible()) &&
        !(await confirmBtn.isDisabled())
      ) {
        await confirmBtn.click();
        await page1.waitForTimeout(250);
        continue;
      }

      // Otherwise try clicking a playable hand card (one with cursor-pointer)
      const playableCards = page1.locator('[data-testid="hand-card"].cursor-pointer');
      if ((await playableCards.count()) > 0) {
        await playableCards.first().click();
        await page1.waitForTimeout(200);
        continue;
      }

      // If no playable card and pass button visible, concede point to advance set!
      if ((await passBtn.count()) > 0 && (await passBtn.isVisible())) {
        await passBtn.click();
        await page1.waitForTimeout(300);
        continue;
      }

      await page1.waitForTimeout(250);
    }
    assert(setFinished, 'Partida vs Bot deveria completar pelo menos 1 set');
    console.log('[E2E] ✔ 3. Partida vs Bot validada (Mulligan zoom, 1+ set completo, UI PT-BR, arte livre)');
    passedChecks++;

    await ctx1.close();

    // =========================================================================
    // TEST 4: PARTIDA ONLINE REAL (2 CONTEXTOS ISOLADOS A & B + F5 + WS AUDIT)
    // =========================================================================
    const ctxA = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const ctxB = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    const telA = attachTelemetry(pageA, 'Online-A');
    const telB = attachTelemetry(pageB, 'Online-B');
    allTelemetries.push(telA, telB);

    // Context A opens Lobby -> Online -> Creates room with Karasuno
    await pageA.goto(baseUrl, { waitUntil: 'networkidle' });
    await pageA.locator('[data-testid="mode-card-online"]').click();
    await pageA.waitForSelector('[data-testid="online-lobby-panel"]');
    await pageA.waitForFunction(() => {
      const el = document.querySelector('[data-testid="online-connection-badge"]');
      return el && el.textContent && el.textContent.includes('Conectado');
    }, { timeout: 8000 });

    await pageA.locator('[data-testid="online-nickname-input"]').fill('HinataA');
    await pageA.locator('[data-testid="online-p1-deck-prebuilt-karasuno-d01"]').click();
    await pageA.locator('[data-testid="create-room-btn"]').click();

    await pageA.waitForSelector('[data-testid="generated-room-code"]', {
      timeout: 5000,
    });
    const roomCode = (
      await pageA.locator('[data-testid="generated-room-code"]').innerText()
    ).trim();
    assert(/^[A-Z0-9]{6}$/.test(roomCode), `Código de sala inválido: ${roomCode}`);

    // Context B opens direct invite link `/?room=XXXXXX`!
    await pageB.goto(`${baseUrl}/?room=${roomCode}`, {
      waitUntil: 'networkidle',
    });
    await pageB.waitForSelector('[data-testid="online-lobby-panel"]', {
      timeout: 8000,
    });
    const prefilled = await pageB
      .locator('[data-testid="join-room-input"]')
      .inputValue();
    assert(
      prefilled === roomCode,
      `Link ?room=${roomCode} deveria preencher automaticamente o código (valor: ${prefilled})`
    );
    await pageB.waitForFunction(() => {
      const el = document.querySelector('[data-testid="online-connection-badge"]');
      return el && el.textContent && el.textContent.includes('Conectado');
    }, { timeout: 8000 });

    await pageB.locator('[data-testid="online-nickname-input"]').fill('KenmaB');
    await pageB.locator('[data-testid="online-p1-deck-prebuilt-nekoma-d02"]').click();
    await pageB.locator('[data-testid="join-room-btn"]').click();

    // Both enter Mulligan
    await Promise.all([
      pageA.waitForSelector('[data-testid="mulligan-modal"]', { timeout: 8000 }),
      pageB.waitForSelector('[data-testid="mulligan-modal"]', { timeout: 8000 }),
    ]);

    // Confirm Mulligan on both A and B
    await pageA
      .locator('[data-testid="mulligan-modal"] button')
      .filter({ hasText: /Manter|Trocar|Confirmar/i })
      .last()
      .click();
    await pageB
      .locator('[data-testid="mulligan-modal"] button')
      .filter({ hasText: /Manter|Trocar|Confirmar/i })
      .last()
      .click();

    await Promise.all([
      pageA.waitForSelector('[data-testid="mulligan-modal"]', {
        state: 'detached',
        timeout: 8000,
      }),
      pageB.waitForSelector('[data-testid="mulligan-modal"]', {
        state: 'detached',
        timeout: 8000,
      }),
    ]);

    // Inspect authoritative server room so we can orchestrate a deterministic full rally:
    // Serve -> Receive (with SEARCH_TOP_DECK screenshot!) -> Set -> Attack -> Choose Block -> Block (screenshot!) -> Receive Offense 0 + F5 reload!
    const room = srv.roomManager.getRoom(roomCode)!;
    assert(room && room.state, 'Sala ativa deve existir no servidor');

    const serverSeat: PlayerId = room.state.activePlayer;
    const defSeat: PlayerId = serverSeat === 'p1' ? 'p2' : 'p1';
    const srvPage = serverSeat === 'p1' ? pageA : pageB;
    const defPage = defSeat === 'p1' ? pageA : pageB;

    // Collect card catalog from both decks to place deterministic playable cards in hand (conserving 40 cards)
    const cardsById = new Map<string, (typeof room.state.players.p1.hand)[0]['card']>();
    for (const p of [room.state.players.p1, room.state.players.p2]) {
      for (const c of [...p.hand, ...p.deck, ...p.scoreArea]) {
        cardsById.set(c.card.id, c.card);
      }
    }
    const setHand = (seat: PlayerId, ids: string[]) => {
      const p = room.state!.players[seat];
      ids.forEach((id, i) => {
        p.hand[i] = { uid: p.hand[i].uid, card: cardsById.get(id)! };
      });
    };

    // Prepare serverSeat with Serve (Yamaguchi SRV 5) + Blockers (Tsukishima BLK 3, Hinata BLK 2)
    // Prepare defSeat with Search Event (HV-D02-012-EN) + Receive (Kai RCV 5) + Set (Kenma TOS 1) + Attack (Inuoka ATK 3)
    setHand(serverSeat, ['HV-D01-004-EN', 'HV-D01-003-EN', 'HV-D01-001-EN']);
    setHand(defSeat, [
      'HV-D02-012-EN',
      'HV-D02-005-EN',
      'HV-D02-001-EN',
      'HV-D02-008-EN',
    ]);
    // Push updated hands to clients cleanly by triggering a benign broadcast via roomManager or reloading
    // Actually easiest & cleanest: trigger F5 reload on BOTH right before Serve? No — even better: broadcast directly via srv.io!
    for (const sObj of [room.seats.p1, room.seats.p2]) {
      if (sObj?.socketId) {
        const sanitized = srv.roomManager.getSanitizedStateForSeat(room, sObj.seat);
        srv.io.to(sObj.socketId).emit('room_state', {
          roomCode,
          seat: sObj.seat,
          state: sanitized,
          opponentDisconnectedUntil: null,
        });
      }
    }
    await pageA.waitForTimeout(300);

    // 1. SERVE: srvPage clicks Yamaguchi (HV-D01-004-EN) and clicks Confirm Serve!
    await srvPage
      .locator('[data-testid="hand-card"][data-card-id="HV-D01-004-EN"]')
      .first()
      .click();
    await srvPage.locator('[data-testid="confirm-phase-btn"]').click();

    // 2. RECEIVE: defPage plays Search Event HV-D02-012-EN -> opens SEARCH_TOP_DECK modal -> screenshot 04!
    await defPage.waitForSelector(
      '[data-testid="hand-card"][data-card-id="HV-D02-012-EN"].cursor-pointer',
      { timeout: 5000 }
    );
    await defPage
      .locator('[data-testid="hand-card"][data-card-id="HV-D02-012-EN"]')
      .first()
      .click();
    await defPage.waitForSelector('[data-testid="selection-modal"]', {
      timeout: 5000,
    });
    await defPage.screenshot({
      path: path.join(ARTIFACTS_DIR, '04-search-modal.png'),
      fullPage: false,
    });
    // Confirm search modal (pick 0 or 1 matching card)
    const matchCards = defPage.locator(
      '[data-testid="selection-modal"] [data-testid="prompt-card"]:not([disabled])'
    );
    if ((await matchCards.count()) > 0) {
      await matchCards.first().click();
    }
    await defPage.locator('[data-testid="prompt-confirm-btn"]').click();
    await defPage.waitForSelector('[data-testid="selection-modal"]', {
      state: 'detached',
      timeout: 5000,
    });

    // Play Kai (RCV 5 >= 5) -> Confirm Receive -> TOSS
    await defPage
      .locator('[data-testid="hand-card"][data-card-id="HV-D02-005-EN"]')
      .first()
      .click();
    await defPage.locator('[data-testid="confirm-phase-btn"]').click();

    // 3. SET: Play Kenma (TOS 1) -> Confirm Set -> ATTACK
    await defPage.waitForSelector(
      '[data-testid="hand-card"][data-card-id="HV-D02-001-EN"].cursor-pointer',
      { timeout: 5000 }
    );
    await defPage
      .locator('[data-testid="hand-card"][data-card-id="HV-D02-001-EN"]')
      .first()
      .click();
    await defPage.locator('[data-testid="confirm-phase-btn"]').click();

    // 4. ATTACK: Play Inuoka (ATK 3 -> total Offense 4) -> Confirm Attack -> DEFENSE_CHOICE!
    await defPage.waitForSelector(
      '[data-testid="hand-card"][data-card-id="HV-D02-008-EN"].cursor-pointer',
      { timeout: 5000 }
    );
    await defPage
      .locator('[data-testid="hand-card"][data-card-id="HV-D02-008-EN"]')
      .first()
      .click();
    await defPage.locator('[data-testid="confirm-phase-btn"]').click();

    // 5. F5 RELOAD MID-RALLY ON CONTEXT A!
    await pageA.reload({ waitUntil: 'networkidle' });
    // Context A MUST auto-reconnect seamlessly into the active match without returning to Lobby!
    await pageA.waitForSelector('[data-testid="return-to-menu-btn"]', {
      timeout: 10000,
    });
    assert(
      (await pageA.locator('[data-testid="home-lobby"]').count()) === 0,
      'Contexto A deveria reconectar automaticamente à partida após F5 (reload)'
    );

    // 6. DEFENSE_CHOICE -> Choose BLOCK -> Play Tsukishima (BLK 3) + Hinata (BLK 2) -> Screenshot 03 -> Confirm Block!
    await srvPage.waitForSelector('[data-testid="choose-block-btn"]', {
      timeout: 8000,
    });
    await srvPage.locator('[data-testid="choose-block-btn"]').click();

    await srvPage.waitForSelector(
      '[data-testid="hand-card"][data-card-id="HV-D01-003-EN"].cursor-pointer',
      { timeout: 5000 }
    );
    await srvPage
      .locator('[data-testid="hand-card"][data-card-id="HV-D01-003-EN"]')
      .first()
      .click();
    await srvPage.waitForTimeout(200);
    await srvPage
      .locator('[data-testid="hand-card"][data-card-id="HV-D01-001-EN"]')
      .first()
      .click();
    await srvPage.waitForTimeout(250);

    // Capture screenshot of Court during active Attack vs Block!
    await srvPage.screenshot({
      path: path.join(ARTIFACTS_DIR, '03-court-attack-block.png'),
      fullPage: false,
    });

    await srvPage.locator('[data-testid="confirm-phase-btn"]').click();

    // Verify ball returned to defPage in RECEIVE with Offense Point = 0!
    await defPage.waitForFunction(() => {
      const txt = document.body.innerText;
      return txt.includes('Recepção ≥ 0');
    }, { timeout: 6000 });

    assert(
      room.state.phase === 'RECEIVE' &&
      room.state.incomingOffense === 0 &&
      room.state.incomingSource === 'BLOCK_STUFF',
      `Após Bloqueio bem-sucedido, bola deve voltar para RECEIVE com Offense = 0 (atual: ${room.state.phase}, ${room.state.incomingOffense})`
    );

    // 7. AUDIT ALL INTERCEPTED WEBSOCKET FRAMES FOR FOG OF WAR LEAKS!
    const assertNoWsLeak = (
      seat: PlayerId,
      frames: string[],
      label: string
    ) => {
      const opp: PlayerId = seat === 'p1' ? 'p2' : 'p1';
      const roomStateFrames = frames.filter((f) => f.includes('"room_state"'));
      assert(
        roomStateFrames.length > 0,
        `${label} deve ter recebido frames WebSocket room_state`
      );
      const lastFrame = roomStateFrames[roomStateFrames.length - 1];
      // Extract JSON array after Socket.IO packet prefix (e.g. `42["room_state",{...}]`)
      const jsonStart = lastFrame.indexOf('[');
      const [, payload] = JSON.parse(lastFrame.slice(jsonStart)) as [
        string,
        { state: typeof room.state },
      ];
      assert(
        payload.state.players[opp].hand.length === 0,
        `[${label}] WS leak: opponent hand não está vazia!`
      );
      assert(
        payload.state.players[seat].deck.length === 0 &&
        payload.state.players[opp].deck.length === 0,
        `[${label}] WS leak: decks não estão vazios!`
      );
      assert(
        payload.state.players[seat].scoreArea.length === 0 &&
        payload.state.players[opp].scoreArea.length === 0,
        `[${label}] WS leak: scoreArea não está vazia!`
      );
      for (const hiddenCard of [
        ...room.state!.players[opp].hand,
        ...room.state!.players[seat].scoreArea,
        ...room.state!.players[opp].scoreArea,
        ...room.state!.players[opp].deck,
      ]) {
        assert(
          !lastFrame.includes(hiddenCard.uid),
          `[${label}] WS leak: UID oculto ${hiddenCard.uid} vazou no frame WebSocket!`
        );
      }
    };

    assertNoWsLeak('p1', telA.wsFrames, 'Context A (p1)');
    assertNoWsLeak('p2', telB.wsFrames, 'Context B (p2)');

    // 8. INTERACTIVE HV-P02-089-EN DROP SELECTION + F5 MID-PROMPT RELOAD IN ONLINE PVP!
    {
      const { cardMap } = loadServerCardDatabase();
      const dropActor: PlayerId = room.state.activePlayer;
      const actorPage = dropActor === 'p1' ? pageA : pageB;
      const ev89 = cardMap.get('HV-P02-089-EN')!;
      const atsumu = cardMap.get('HV-D03-001-EN')!;
      const osamu = cardMap.get('HV-D03-002-EN')!;
      const twins = cardMap.get('HV-P02-077-EN')!;
      const extra = cardMap.get('HV-D01-003-EN')!;
      room.state.phase = 'RECEIVE';
      room.state.playedCharacterThisPhase = false;
      room.state.pendingPrompt = null;
      room.state.actionQueue = [];
      room.state.players[dropActor].hand = [
        { uid: 'e2e-ev89', card: ev89 },
        { uid: 'e2e-extra', card: extra },
      ];
      room.state.players[dropActor].dropArea = [
        { uid: 'e2e-atsumu', card: atsumu },
        { uid: 'e2e-osamu', card: osamu },
        { uid: 'e2e-twins', card: twins },
      ];
      for (const s of [room.seats.p1, room.seats.p2]) {
        if (s?.socketId) {
          srv.io.to(s.socketId).emit('room_state', {
            roomCode: room.roomCode,
            seat: s.seat,
            state: srv.roomManager.getSanitizedStateForSeat(room, s.seat)!,
            opponentDisconnectedUntil: null,
          });
        }
      }
      await actorPage.waitForTimeout(250);
      await actorPage
        .locator('[data-testid="hand-card"][data-card-id="HV-P02-089-EN"]')
        .first()
        .click();
      await actorPage.waitForSelector(
        '[data-testid="selection-modal"][data-prompt-type="SELECT_FROM_DROP"]',
        { timeout: 6000 }
      );
      // F5 reload right in the middle of the interactive SELECT_FROM_DROP prompt!
      await actorPage.reload({ waitUntil: 'networkidle' });
      await actorPage.waitForSelector(
        '[data-testid="selection-modal"][data-prompt-type="SELECT_FROM_DROP"]',
        { timeout: 10000 }
      );
      const dropChoices = actorPage.locator(
        '[data-testid="selection-modal"] [data-testid="prompt-card"][data-match="true"]'
      );
      assert(
        (await dropChoices.count()) === 3,
        'HV-P02-089-EN deve exibir 3 opções elegíveis no Drop Area após F5'
      );
      // Pick all 3 -> must trigger mandatory SELECT_FROM_HAND discard prompt
      await dropChoices.nth(0).click();
      await dropChoices.nth(1).click();
      await dropChoices.nth(2).click();
      await actorPage.locator('[data-testid="prompt-confirm-btn"]').click();
      await actorPage.waitForSelector(
        '[data-testid="selection-modal"][data-prompt-type="SELECT_FROM_HAND"]',
        { timeout: 6000 }
      );
      await actorPage
        .locator('[data-testid="selection-modal"] [data-testid="prompt-card"][data-match="true"]')
        .first()
        .click();
      await actorPage.locator('[data-testid="prompt-confirm-btn"]').click();
      await actorPage.waitForSelector('[data-testid="selection-modal"]', {
        state: 'detached',
        timeout: 6000,
      });
    }

    console.log(
      '[E2E] ✔ 4. Partida Online 2-contextos validada (link ?room=, rally completo Serve→Receive→Set→Attack→Block→Offense 0, F5 reconexão + F5 mid-prompt HV-P02-089-EN, WS Fog of War zero leaks) + screenshots 03 e 04'
    );
    passedChecks++;

    await ctxA.close();
    await ctxB.close();

    // =========================================================================
    // 5. RESPONSIVIDADE BASE DE CARTAS & DECKBUILDER (< 1024px e >= 1024px)
    // =========================================================================
    const responsiveViewports = [
      { name: '390x844', width: 390, height: 844 },
      { name: '844x390', width: 844, height: 390 },
      { name: '768x1024', width: 768, height: 1024 },
      { name: '1024x768', width: 1024, height: 768 },
      { name: '1280x720', width: 1280, height: 720 },
    ];
    for (const vp of responsiveViewports) {
      const rCtx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const rPage = await rCtx.newPage();
      const rTel = attachTelemetry(rPage, `Resp-${vp.name}`);
      allTelemetries.push(rTel);

      await rPage.goto(baseUrl, { waitUntil: 'networkidle' });
      await rPage.waitForSelector('[data-testid="start-match-btn"]', {
        timeout: 15000,
      });

      // Base de Cartas: grid tall & first card image clickable (not covered by aside)
      await rPage.getByRole('button', { name: /Base de Cartas/i }).click();
      await rPage.waitForTimeout(350);
      const dbMetrics = await rPage.evaluate(() => {
        const overflow =
          document.documentElement.scrollWidth - window.innerWidth;
        const img = document.querySelector<HTMLImageElement>(
          'img[src*="/cards/"]'
        );
        const r = img?.getBoundingClientRect();
        let topTag = 'none';
        if (r && r.width > 0 && r.height > 0) {
          img?.scrollIntoView({ block: 'center' });
          const r2 = img!.getBoundingClientRect();
          const el = document.elementFromPoint(
            r2.left + r2.width / 2,
            r2.top + r2.height / 2
          );
          topTag = el ? el.tagName : 'outside';
        }
        return { overflow, cardH: r ? Math.round(r.height) : 0, topTag };
      });
      assert(
        dbMetrics.overflow <= 1 &&
          dbMetrics.cardH >= 120 &&
          dbMetrics.topTag === 'IMG',
        `Base de Cartas quebrada em ${vp.name}: ${JSON.stringify(dbMetrics)}`
      );

      // Deckbuilder: card pool tall & clickable
      await rPage.getByRole('button', { name: /Deckbuilder/i }).click();
      await rPage.waitForTimeout(350);
      const deckMetrics = await rPage.evaluate(() => {
        const overflow =
          document.documentElement.scrollWidth - window.innerWidth;
        const img = document.querySelector<HTMLImageElement>(
          'img[src*="/cards/"]'
        );
        const scrollBox = img?.closest('.overflow-y-auto');
        const boxH = scrollBox
          ? Math.round(scrollBox.getBoundingClientRect().height)
          : 0;
        let topTag = 'none';
        if (img) {
          img.scrollIntoView({ block: 'center' });
          const r2 = img.getBoundingClientRect();
          const el = document.elementFromPoint(
            r2.left + r2.width / 2,
            r2.top + r2.height / 2
          );
          topTag = el ? el.tagName : 'outside';
        }
        return { overflow, boxH, topTag };
      });
      assert(
        deckMetrics.overflow <= 1 &&
          deckMetrics.boxH >= 150 &&
          deckMetrics.topTag === 'IMG',
        `Deckbuilder quebrado em ${vp.name}: ${JSON.stringify(deckMetrics)}`
      );

      await rCtx.close();
    }
    console.log(
      '[E2E] ✔ 5. Responsividade Base de Cartas & Deckbuilder validada em 390×844, 844×390, 768×1024, 1024×768 e 1280×720'
    );
    passedChecks++;

    // =========================================================================
    // 6. UPDATE STRIP, MODAL NOVIDADES & ROADMAP, FILTRO DE CARTAS & DISMISS
    // =========================================================================
    {
      const newsViewports = [
        { name: '1280x720', width: 1280, height: 720 },
        { name: '390x844', width: 390, height: 844 },
        { name: '844x390', width: 844, height: 390 },
        { name: '768x1024', width: 768, height: 1024 },
      ];
      for (const vp of newsViewports) {
        const nCtx = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
        });
        const nPage = await nCtx.newPage();
        const nTel = attachTelemetry(nPage, `News-${vp.name}`);
        allTelemetries.push(nTel);

        await nPage.goto(baseUrl, { waitUntil: 'networkidle' });
        await nPage.waitForSelector('[data-testid="lobby-update-strip"]', {
          timeout: 10000,
        });
        await nPage.waitForSelector('[data-testid="start-match-btn"]', {
          timeout: 10000,
        });

        const layout = await nPage.evaluate(() => {
          const overflow =
            document.documentElement.scrollWidth - window.innerWidth;
          const btn = document.querySelector('[data-testid="start-match-btn"]');
          const rect = btn?.getBoundingClientRect();
          return {
            overflow,
            btnTop: rect ? Math.round(rect.top) : -1,
            btnBottom: rect ? Math.round(rect.bottom) : 9999,
            vh: window.innerHeight,
          };
        });
        assert(
          layout.overflow <= 1,
          `Update Strip causou overflow horizontal em ${vp.name}: ${JSON.stringify(layout)}`
        );
        if (vp.name === '1280x720') {
          assert(
            layout.btnTop >= 0 && layout.btnBottom <= layout.vh,
            `Botão JOGAR → deveria caber 100% no viewport 1280×720 sem scroll: ${JSON.stringify(layout)}`
          );

          // Open modal via "Ver notas", verify Esc closes
          await nPage.locator('[data-testid="news-open-modal-btn"]').click();
          await nPage.waitForSelector('[data-testid="news-modal"]', {
            timeout: 5000,
          });
          await nPage.keyboard.press('Escape');
          await nPage.waitForSelector('[data-testid="news-modal"]', {
            state: 'detached',
            timeout: 5000,
          });

          // Reopen via "Ver notas" -> click "Explorar cartas novas" -> 7 cards -> clear back to full catalog
          await nPage.locator('[data-testid="news-open-modal-btn"]').click();
          await nPage.waitForSelector('[data-testid="news-explore-cards-btn"]', {
            timeout: 5000,
          });
          await nPage.locator('[data-testid="news-explore-cards-btn"]').click();
          await nPage.waitForSelector('[data-testid="database-card-id-filter-chip"]', {
            timeout: 5000,
          });
          const filteredCount = (
            await nPage.locator('[data-testid="database-filtered-count"]').innerText()
          ).trim();
          assert(
            filteredCount === '7',
            `Explorar cartas novas deveria filtrar exatamente 7 cartas (atual: ${filteredCount})`
          );
          await nPage.locator('[data-testid="clear-card-id-filter-btn"]').click();
          await nPage.waitForSelector('[data-testid="database-card-id-filter-chip"]', {
            state: 'detached',
            timeout: 5000,
          });
          const restoredCount = Number(
            (
              await nPage.locator('[data-testid="database-filtered-count"]').innerText()
            ).trim()
          );
          assert(
            restoredCount >= 745,
            `Limpar filtro deveria restaurar o catálogo completo (atual: ${restoredCount})`
          );

          // Return to Lobby -> dismiss strip with X -> reload -> strip stays hidden -> hero badge reopens modal
          await nPage.locator('[data-testid="nav-tab-HOME"]').click();
          await nPage.waitForSelector('[data-testid="news-dismiss-strip-btn"]', {
            timeout: 5000,
          });
          await nPage.locator('[data-testid="news-dismiss-strip-btn"]').click();
          await nPage.waitForSelector('[data-testid="lobby-update-strip"]', {
            state: 'detached',
            timeout: 5000,
          });
          await nPage.reload({ waitUntil: 'networkidle' });
          await nPage.waitForSelector('[data-testid="lobby-catalog-count-badge"]', {
            timeout: 10000,
          });
          await nPage.waitForTimeout(350);
          assert(
            (await nPage.locator('[data-testid="lobby-update-strip"]').count()) === 0,
            'Faixa de novidades dispensada com X deveria permanecer oculta após reload'
          );
          await nPage.locator('[data-testid="lobby-catalog-count-badge"]').click();
          await nPage.waitForSelector('[data-testid="news-modal"]', {
            timeout: 5000,
          });
        }
        await nCtx.close();
      }
      console.log(
        '[E2E] ✔ 6. Update Strip + Modal Novidades & Roadmap + filtro 7 cartas + dismiss persistente validados (1280×720 sem scroll, 390×844, 844×390, 768×1024)'
      );
      passedChecks++;
    }

    // =========================================================================
    // GLOBAL ZERO-ERROR CHECK (CONSOLE, PAGEERROR, HTTP >= 400)
    // =========================================================================
    const allConsoleErrors = allTelemetries.flatMap((t) => t.consoleErrors);
    const allPageErrors = allTelemetries.flatMap((t) => t.pageErrors);
    const allFailedResponses = allTelemetries.flatMap((t) => t.failedResponses);

    assert(
      allConsoleErrors.length === 0,
      `Erros de console encontrados:\n${allConsoleErrors.join('\n')}`
    );
    assert(
      allPageErrors.length === 0,
      `Exceções de página (pageerror) encontradas:\n${allPageErrors.join('\n')}`
    );
    assert(
      allFailedResponses.length === 0,
      `Requests quebrados (HTTP >= 400) encontrados:\n${allFailedResponses.join('\n')}`
    );

    console.log(
      `\n============================================================\nE2E COMPLETO: ${passedChecks}/6 suítes aprovadas | 0 console errors | 0 pageerrors | 0 HTTP>=400\n============================================================`
    );
  } finally {
    await browser.close();
    await srv.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
