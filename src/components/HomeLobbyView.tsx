import { useEffect, useMemo, useState } from 'react';
import { DECK_SIZE, validateDeck } from '../../shared/engine/deckValidator.js';
import { getManualSkillCardsInDeck } from '../../shared/engine/skillParser.js';
import type { Card } from '../../shared/types/card.js';
import type { BotDifficulty, DeckList, PlayerId } from '../../shared/types/game.js';
import { useGameStore } from '../store/useGameStore';

type LobbyMode = 'vs-bot' | 'local-2p' | 'online';

const NICKNAME_STORAGE_KEY = 'vobaca-sim-nickname-v1';

function loadNickname(): string {
  try {
    return localStorage.getItem(NICKNAME_STORAGE_KEY) || 'Jogador#10';
  } catch {
    return 'Jogador#10';
  }
}

function readRoomCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room')?.trim().toUpperCase();
    if (code && /^[A-Z0-9]{6}$/.test(code)) return code;
    return null;
  } catch {
    return null;
  }
}

function getDeckSummaryMeta(deck: DeckList, cardMap: Map<string, Card>) {
  const schoolCounts = new Map<string, number>();
  let coverImage: string | null = null;

  for (const entry of deck.entries) {
    if (entry.count <= 0) continue;
    const card = cardMap.get(entry.cardId);
    if (!card) continue;
    if (!coverImage && card.cardType === 'Character') {
      coverImage = card.localImage;
    }
    if (card.school) {
      schoolCounts.set(
        card.school,
        (schoolCounts.get(card.school) ?? 0) + entry.count
      );
    }
  }

  if (!coverImage && deck.entries.length > 0) {
    coverImage = cardMap.get(deck.entries[0].cardId)?.localImage ?? null;
  }

  const sortedSchools = Array.from(schoolCounts.entries()).sort(
    (a, b) => b[1] - a[1]
  );

  let schoolLabel = 'Sem escola';
  if (sortedSchools.length === 1) {
    schoolLabel = sortedSchools[0][0];
  } else if (sortedSchools.length > 1) {
    const totalWithSchool = sortedSchools.reduce((s, [, c]) => s + c, 0);
    if (sortedSchools[0][1] / totalWithSchool >= 0.7) {
      schoolLabel = sortedSchools[0][0];
    } else {
      schoolLabel = `${sortedSchools[0][0]} / Misto`;
    }
  }

  return { schoolLabel, coverImage };
}

interface DeckSelectorColumnProps {
  title: string;
  subtitle: string;
  selectedDeckId: string;
  onSelectDeck: (deckId: string) => void;
  decks: DeckList[];
  cardMap: Map<string, Card>;
  onEditDeck: (deckId: string) => void;
  onCreateNewDeck: () => void;
  testIdPrefix: string;
}

function DeckSelectorColumn({
  title,
  subtitle,
  selectedDeckId,
  onSelectDeck,
  decks,
  cardMap,
  onEditDeck,
  onCreateNewDeck,
  testIdPrefix,
}: DeckSelectorColumnProps) {
  return (
    <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-black text-white">{title}</h3>
          <p className="text-[11px] text-slate-400">{subtitle}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onEditDeck(selectedDeckId)}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-200 transition hover:border-orange-500/60 hover:text-orange-300"
          >
            Editar no Deckbuilder
          </button>
          <button
            type="button"
            onClick={onCreateNewDeck}
            className="rounded-lg bg-orange-500/15 px-2.5 py-1 text-[11px] font-extrabold text-orange-300 ring-1 ring-orange-500/40 transition hover:bg-orange-500/25"
          >
            + Criar Novo Deck
          </button>
        </div>
      </div>

      <div className="grid max-h-[300px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
        {decks.map((deck) => {
          const val = validateDeck(deck.entries, cardMap);
          const { schoolLabel, coverImage } = getDeckSummaryMeta(deck, cardMap);
          const isSelected = deck.id === selectedDeckId;

          return (
            <button
              key={deck.id}
              type="button"
              data-testid={`${testIdPrefix}-deck-${deck.id}`}
              onClick={() => onSelectDeck(deck.id)}
              className={`group flex items-center gap-3 rounded-xl border p-2.5 text-left transition ${
                isSelected
                  ? 'border-orange-500 bg-orange-500/10 ring-1 ring-orange-500/50'
                  : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
              }`}
            >
              <div className="h-14 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-700 bg-slate-900">
                {coverImage ? (
                  <img
                    src={coverImage}
                    alt={deck.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-sm opacity-40">
                    🏐
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <span className="block truncate text-xs font-extrabold text-white">
                  {deck.name}
                </span>

                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-semibold text-slate-300">
                    {schoolLabel}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-bold ${
                      deck.isPrebuilt
                        ? 'bg-sky-500/15 text-sky-300'
                        : 'bg-fuchsia-500/15 text-fuchsia-300'
                    }`}
                  >
                    {deck.isPrebuilt ? 'Pronto' : 'Personalizado'}
                  </span>
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px]">
                  <span className="font-semibold text-slate-400">
                    {val.totalCards}/{DECK_SIZE} • {val.eventCount} Eventos
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-black uppercase ${
                      val.isValid
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                    title={val.errors.join(' | ')}
                  >
                    {val.isValid ? 'Válido' : 'Inválido'}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function HomeLobbyView() {
  const decks = useGameStore((s) => s.decks);
  const cardMap = useGameStore((s) => s.cardMap);
  const selectedMode = useGameStore((s) => s.selectedMode);
  const selectedBotDifficulty = useGameStore((s) => s.selectedBotDifficulty);
  const selectedP1DeckId = useGameStore((s) => s.selectedP1DeckId);
  const selectedP2DeckId = useGameStore((s) => s.selectedP2DeckId);
  const game = useGameStore((s) => s.game);

  const onlineStatus = useGameStore((s) => s.onlineStatus);
  const onlineRoomCode = useGameStore((s) => s.onlineRoomCode);
  const onlineWaitingForOpponent = useGameStore(
    (s) => s.onlineWaitingForOpponent
  );
  const onlineError = useGameStore((s) => s.onlineError);

  const setSelectedMode = useGameStore((s) => s.setSelectedMode);
  const setSelectedBotDifficulty = useGameStore(
    (s) => s.setSelectedBotDifficulty
  );
  const setSelectedP1DeckId = useGameStore((s) => s.setSelectedP1DeckId);
  const setSelectedP2DeckId = useGameStore((s) => s.setSelectedP2DeckId);
  const openDeckInBuilder = useGameStore((s) => s.openDeckInBuilder);
  const createCustomDeck = useGameStore((s) => s.createCustomDeck);
  const setActiveTab = useGameStore((s) => s.setActiveTab);
  const startNewMatch = useGameStore((s) => s.startNewMatch);
  const exitMatchToLobby = useGameStore((s) => s.exitMatchToLobby);
  const connectOnlineServer = useGameStore((s) => s.connectOnlineServer);
  const createOnlineRoom = useGameStore((s) => s.createOnlineRoom);
  const cancelOnlineRoom = useGameStore((s) => s.cancelOnlineRoom);
  const joinOnlineRoom = useGameStore((s) => s.joinOnlineRoom);
  const clearOnlineError = useGameStore((s) => s.clearOnlineError);

  const urlRoomCode = useMemo(() => readRoomCodeFromUrl(), []);

  const [lobbyMode, setLobbyMode] = useState<LobbyMode>(
    urlRoomCode || onlineWaitingForOpponent ? 'online' : selectedMode
  );
  const [firstServer, setFirstServer] = useState<PlayerId | 'random'>('p1');
  const [startError, setStartError] = useState<string | null>(null);

  const [nickname, setNickname] = useState<string>(loadNickname);
  const [joinRoomCode, setJoinRoomCode] = useState<string>(urlRoomCode ?? '');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Lazily connect Socket.IO only when Online tab is active (so Bot/Local work 100% offline!)
  useEffect(() => {
    if (lobbyMode === 'online') {
      connectOnlineServer();
    }
  }, [lobbyMode, connectOnlineServer]);

  const p1Deck = decks.find((d) => d.id === selectedP1DeckId) ?? decks[0];
  const p2Deck =
    decks.find((d) => d.id === selectedP2DeckId) ?? decks[1] ?? decks[0];

  const p1Validation = useMemo(
    () => validateDeck(p1Deck.entries, cardMap),
    [p1Deck.entries, cardMap]
  );
  const p2Validation = useMemo(
    () => validateDeck(p2Deck.entries, cardMap),
    [p2Deck.entries, cardMap]
  );
  const p1ManualSkillCards = useMemo(
    () => getManualSkillCardsInDeck(p1Deck.entries, cardMap),
    [p1Deck.entries, cardMap]
  );

  const canStartLocalOrBot = p1Validation.isValid && p2Validation.isValid;

  function handleSelectLobbyMode(mode: LobbyMode) {
    setLobbyMode(mode);
    setStartError(null);
    clearOnlineError();
    if (mode === 'vs-bot' || mode === 'local-2p' || mode === 'online') {
      setSelectedMode(mode);
    }
  }

  function handleCreateNewDeck() {
    const newId = createCustomDeck('Novo Deck Customizado');
    openDeckInBuilder(newId);
  }

  function handleStartMatch() {
    if (lobbyMode === 'online') return;
    setStartError(null);
    const res = startNewMatch({
      mode: lobbyMode,
      botDifficulty: selectedBotDifficulty,
      p1DeckId: p1Deck.id,
      p2DeckId: p2Deck.id,
      firstServer,
    });
    if (!res.ok) {
      setStartError(
        res.error ?? 'Verifique se os decks selecionados são válidos.'
      );
    }
  }

  function handleSaveNickname(val: string) {
    setNickname(val);
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, val);
    } catch {
      // ignore
    }
  }

  function handleCopyRoomCode() {
    if (!onlineRoomCode) return;
    navigator.clipboard.writeText(onlineRoomCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1600);
  }

  function handleCopyRoomLink() {
    if (!onlineRoomCode) return;
    const shareUrl = `${window.location.origin}/?room=${onlineRoomCode}`;
    navigator.clipboard.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  const connectionBadge = (() => {
    if (onlineStatus === 'connected') {
      return {
        label: 'Conectado',
        cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
        dot: 'bg-emerald-400',
      };
    }
    if (onlineStatus === 'connecting' || onlineStatus === 'reconnecting') {
      return {
        label:
          onlineStatus === 'reconnecting' ? 'Reconectando...' : 'Conectando...',
        cls: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
        dot: 'animate-pulse bg-amber-400',
      };
    }
    return {
      label: 'Offline',
      cls: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
      dot: 'bg-rose-400',
    };
  })();

  const modeCards: {
    id: LobbyMode;
    icon: string;
    title: string;
    badge: string;
    desc: string;
  }[] = [
    {
      id: 'vs-bot',
      icon: '🤖',
      title: 'vs Bot',
      badge: 'Solo',
      desc: 'Enfrente a IA (Fácil ou Normal) 100% offline no navegador.',
    },
    {
      id: 'local-2p',
      icon: '⚔️',
      title: 'Sandbox / Local (2 Jogadores)',
      badge: '2 Lados',
      desc: 'Controle os dois lados na mesma tela com ajustes manuais liberados.',
    },
    {
      id: 'online',
      icon: '🌐',
      title: 'Online (PvP)',
      badge: 'Servidor Oficial',
      desc: 'Partida PvP em tempo real com embaralhamento e regras 100% validados no servidor.',
    },
  ];

  return (
    <div
      data-testid="home-lobby"
      className="h-[calc(100vh-56px)] overflow-y-auto bg-gradient-to-b from-slate-950 via-slate-950 to-slate-900"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6">
        {game && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
              <span className="text-emerald-100">
                <strong className="text-emerald-300">
                  Partida em andamento
                </strong>{' '}
                — Set {game.setNumber} · Placar{' '}
                <strong>
                  {game.players.p1.setsWon}–{game.players.p2.setsWon}
                </strong>{' '}
                ({game.players.p1.name} vs {game.players.p2.name})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('PLAY')}
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
              >
                🏐 Retomar Partida
              </button>
              <button
                type="button"
                onClick={exitMatchToLobby}
                className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-500/25"
              >
                Encerrar
              </button>
            </div>
          </div>
        )}

        {/* Hero / Lobby Header */}
        <section className="relative overflow-hidden rounded-2xl border border-orange-500/30 bg-gradient-to-r from-slate-900 via-orange-950/25 to-slate-900 p-5 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-orange-500/40 bg-orange-500/15 px-3 py-0.5 text-[11px] font-extrabold text-orange-300">
                <span>🏐</span>
                <span>HAIKYU!! VOBACA!! BREAK — SIMULADOR</span>
              </div>
              <h2 className="mt-2 text-2xl font-black tracking-tight text-white sm:text-3xl">
                Lobby de Partida
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-300 sm:text-sm">
                Escolha o modo de jogo, selecione os decks (pré-montados ou
                salvos no seu Deckbuilder) e entre em quadra!
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('DECKBUILDER')}
                className="rounded-xl border border-slate-700 bg-slate-800/90 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-orange-500/60 hover:text-white"
              >
                🃏 Abrir Deckbuilder
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('DATABASE')}
                className="rounded-xl border border-slate-700 bg-slate-800/90 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-orange-500/60 hover:text-white"
              >
                📚 Explorar Cartas
              </button>
            </div>
          </div>
        </section>

        {/* Step 1: Game Mode Selector */}
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
              1. Escolha o Modo de Jogo
            </h3>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {modeCards.map((card) => {
              const active = lobbyMode === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  data-testid={`mode-card-${card.id}`}
                  onClick={() => handleSelectLobbyMode(card.id)}
                  className={`flex flex-col rounded-2xl border p-4 text-left transition ${
                    active
                      ? 'border-orange-500 bg-orange-500/10 ring-1 ring-orange-500/60 shadow-[0_0_24px_rgba(249,115,22,0.12)]'
                      : 'border-slate-800 bg-slate-900/70 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-2xl">{card.icon}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                        active
                          ? 'bg-orange-500 text-slate-950'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {card.badge}
                    </span>
                  </div>
                  <h4 className="mt-2.5 text-base font-black text-white">
                    {card.title}
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {card.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2: Mode-specific Setup */}
        {lobbyMode === 'online' ? (
          <section
            data-testid="online-lobby-panel"
            className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-white">
                  🌐 Online PvP (Server-Authoritative)
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Baralhos embaralhados com RNG seguro no servidor, Fog of War
                  ativo e reconexão automática.
                </p>
              </div>
              <div
                data-testid="online-connection-badge"
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-extrabold ${connectionBadge.cls}`}
              >
                <span
                  className={`inline-block h-2 w-2 rounded-full ${connectionBadge.dot}`}
                />
                <span>Servidor: {connectionBadge.label}</span>
              </div>
            </div>

            {onlineStatus === 'offline' && (
              <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-100">
                <strong>Servidor offline:</strong> para jogar Online localmente,
                inicie o app com{' '}
                <code className="rounded bg-slate-950 px-1.5 py-0.5 text-orange-300">
                  npm run dev:full
                </code>{' '}
                (ou{' '}
                <code className="rounded bg-slate-950 px-1.5 py-0.5 text-orange-300">
                  npm start
                </code>
                ). Os modos <strong>vs Bot</strong> e{' '}
                <strong>Sandbox Local</strong> continuam funcionando 100% no
                navegador.
              </div>
            )}

            {onlineError && (
              <div
                data-testid="online-error-banner"
                className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-rose-500/50 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200"
              >
                <span>⚠️ {onlineError}</span>
                <button
                  type="button"
                  onClick={clearOnlineError}
                  className="rounded bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold hover:bg-rose-500/30"
                >
                  OK
                </button>
              </div>
            )}

            {/* WAITING FOR OPPONENT SCREEN */}
            {onlineWaitingForOpponent && onlineRoomCode ? (
              <div
                data-testid="waiting-room-panel"
                className="mt-5 flex flex-col items-center rounded-2xl border border-orange-500/40 bg-slate-950/80 p-6 text-center"
              >
                <span className="inline-flex items-center gap-2 rounded-full bg-orange-500/20 px-3 py-1 text-xs font-extrabold text-orange-300">
                  <span className="h-2 w-2 animate-ping rounded-full bg-orange-400" />
                  Aguardando oponente entrar na sala...
                </span>

                <div className="mt-4 text-[11px] font-bold uppercase tracking-widest text-slate-400">
                  Código da Sala
                </div>
                <div
                  data-testid="generated-room-code"
                  className="mt-1 font-mono text-4xl font-black tracking-[0.25em] text-white"
                >
                  {onlineRoomCode}
                </div>

                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyRoomCode}
                    className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
                  >
                    {copiedCode ? '✓ Código Copiado!' : '📋 Copiar Código'}
                  </button>
                  <button
                    type="button"
                    data-testid="copy-room-link-btn"
                    onClick={handleCopyRoomLink}
                    className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-orange-400"
                  >
                    {copiedLink ? '✓ Link Copiado!' : '🔗 Copiar Link'}
                  </button>
                  <button
                    type="button"
                    data-testid="cancel-room-btn"
                    onClick={cancelOnlineRoom}
                    className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25"
                  >
                    Cancelar Sala
                  </button>
                </div>

                <p className="mt-4 text-xs text-slate-400">
                  Envie o link{' '}
                  <code className="rounded bg-slate-900 px-1.5 py-0.5 text-orange-300">
                    {window.location.origin}/?room={onlineRoomCode}
                  </code>{' '}
                  para o seu adversário (ou abra em uma janela anônima para
                  testar!).
                </p>
              </div>
            ) : (
              <>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-300">
                        Seu Apelido
                      </label>
                      <input
                        type="text"
                        data-testid="online-nickname-input"
                        value={nickname}
                        onChange={(e) => handleSaveNickname(e.target.value)}
                        placeholder="Ex: Hinata#10"
                        maxLength={28}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-orange-500 focus:outline-none"
                      />
                    </div>

                    <button
                      type="button"
                      data-testid="create-room-btn"
                      disabled={!p1Validation.isValid}
                      onClick={() => createOnlineRoom(nickname, p1Deck.id)}
                      className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2.5 text-xs font-black text-slate-950 transition hover:from-orange-400 hover:to-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      + Criar Sala
                    </button>
                  </div>

                  <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-300">
                        Entrar em Sala Existente (6 caracteres)
                      </label>
                      <input
                        type="text"
                        data-testid="join-room-input"
                        value={joinRoomCode}
                        onChange={(e) =>
                          setJoinRoomCode(
                            e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
                          )
                        }
                        placeholder="Ex: 7K4P2M"
                        maxLength={6}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-sm uppercase tracking-widest text-white placeholder-slate-500 focus:border-orange-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      data-testid="join-room-btn"
                      disabled={
                        !p1Validation.isValid || joinRoomCode.trim().length !== 6
                      }
                      onClick={() =>
                        joinOnlineRoom(joinRoomCode, nickname, p1Deck.id)
                      }
                      className="w-full rounded-xl border border-emerald-500/50 bg-emerald-500/20 px-4 py-2.5 text-xs font-extrabold text-emerald-200 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Entrar em Sala →
                    </button>
                  </div>
                </div>

                {!p1Validation.isValid && (
                  <p className="mt-3 text-xs font-semibold text-rose-300">
                    Selecione um deck válido (40 cartas e máx. 8 Eventos) abaixo
                    para criar ou entrar em uma sala.
                  </p>
                )}

                {p1ManualSkillCards.length > 0 && (
                  <div
                    data-testid="online-manual-skills-warning"
                    className="mt-3 rounded-xl border border-amber-500/40 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-200"
                  >
                    <p className="font-extrabold text-amber-300">
                      ⚠️ Aviso — Deck contém {p1ManualSkillCards.length}{' '}
                      carta(s) com Skill Manual
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-amber-100/90">
                      No modo Online (PvP) o ajuste manual fica desativado por
                      segurança, portanto essas habilidades não poderão ser
                      resolvidas manualmente:{' '}
                      <strong className="text-white">
                        {p1ManualSkillCards
                          .slice(0, 4)
                          .map((c) => `${c.name} (${c.cardNo})`)
                          .join(', ')}
                        {p1ManualSkillCards.length > 4
                          ? ` e mais ${p1ManualSkillCards.length - 4}`
                          : ''}
                      </strong>
                      .
                    </p>
                  </div>
                )}

                <div className="mt-4">
                  <DeckSelectorColumn
                    title="Seu Deck para Partida Online"
                    subtitle="O servidor validará este deck (40 cartas, máx. 8 Eventos) antes de iniciar"
                    selectedDeckId={p1Deck.id}
                    onSelectDeck={setSelectedP1DeckId}
                    decks={decks}
                    cardMap={cardMap}
                    onEditDeck={openDeckInBuilder}
                    onCreateNewDeck={handleCreateNewDeck}
                    testIdPrefix="online-p1"
                  />
                </div>
              </>
            )}
          </section>
        ) : (
          <>
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                  2. Selecione os Decks (40 Cartas · Máx. 8 Eventos)
                </h3>
                <span className="text-[11px] text-slate-500">
                  {decks.length} deck(s) disponíveis (
                  {decks.filter((d) => d.isPrebuilt).length} prontos,{' '}
                  {decks.filter((d) => !d.isPrebuilt).length} customizados)
                </span>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <DeckSelectorColumn
                  title="Seu Deck (Jogador 1)"
                  subtitle="Deck que você controlará na parte inferior da quadra"
                  selectedDeckId={p1Deck.id}
                  onSelectDeck={setSelectedP1DeckId}
                  decks={decks}
                  cardMap={cardMap}
                  onEditDeck={openDeckInBuilder}
                  onCreateNewDeck={handleCreateNewDeck}
                  testIdPrefix="p1"
                />

                <DeckSelectorColumn
                  title={
                    lobbyMode === 'vs-bot'
                      ? 'Deck do Bot (Oponente)'
                      : 'Deck do Jogador 2'
                  }
                  subtitle={
                    lobbyMode === 'vs-bot'
                      ? 'Deck controlado automaticamente pela IA'
                      : 'Deck controlado por você na parte superior (Local 2P)'
                  }
                  selectedDeckId={p2Deck.id}
                  onSelectDeck={setSelectedP2DeckId}
                  decks={decks}
                  cardMap={cardMap}
                  onEditDeck={openDeckInBuilder}
                  onCreateNewDeck={handleCreateNewDeck}
                  testIdPrefix="p2"
                />
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  {lobbyMode === 'vs-bot' && (
                    <div>
                      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Dificuldade do Bot
                      </div>
                      <div className="flex gap-1.5">
                        {(
                          [
                            { id: 'easy', label: 'Fácil' },
                            { id: 'normal', label: 'Normal' },
                          ] as { id: BotDifficulty; label: string }[]
                        ).map((diff) => (
                          <button
                            key={diff.id}
                            type="button"
                            onClick={() => setSelectedBotDifficulty(diff.id)}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                              selectedBotDifficulty === diff.id
                                ? 'border-orange-500 bg-orange-500/20 text-orange-300'
                                : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {diff.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Primeiro Sacador (Set 1)
                    </div>
                    <div className="flex gap-1.5">
                      {(
                        [
                          { id: 'p1', label: 'Jogador 1' },
                          {
                            id: 'p2',
                            label:
                              lobbyMode === 'vs-bot' ? 'Bot' : 'Jogador 2',
                          },
                          { id: 'random', label: '🎲 Aleatório' },
                        ] as { id: PlayerId | 'random'; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setFirstServer(opt.id)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                            firstServer === opt.id
                              ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                              : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1.5">
                  <button
                    type="button"
                    data-testid="start-match-btn"
                    disabled={!canStartLocalOrBot}
                    onClick={handleStartMatch}
                    className="rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-7 py-3 text-sm font-black text-slate-950 shadow-lg shadow-orange-500/20 transition hover:from-orange-400 hover:to-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    🏐 Iniciar Partida →
                  </button>
                  {!canStartLocalOrBot && (
                    <span
                      data-testid="invalid-deck-warning"
                      className="text-[11px] font-semibold text-rose-300"
                    >
                      Selecione decks válidos (40 cartas e máx. 8 Eventos) para
                      iniciar.
                    </span>
                  )}
                  {startError && (
                    <span className="text-[11px] font-semibold text-rose-300">
                      {startError}
                    </span>
                  )}
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
