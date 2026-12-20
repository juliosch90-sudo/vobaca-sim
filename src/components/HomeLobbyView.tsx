import { useEffect, useMemo, useState } from 'react';
import { DECK_SIZE, validateDeck } from '../../shared/engine/deckValidator.js';
import {
  getManualSkillCardsInDeck,
  isCardSkillManual,
} from '../../shared/engine/skillParser.js';
import type { Card } from '../../shared/types/card.js';
import type { BotDifficulty, DeckList, PlayerId } from '../../shared/types/game.js';
import { useGameStore } from '../store/useGameStore';
import {
  useServerStats,
  type ServerStatsStatus,
} from '../hooks/useServerStats';
import type { PublicServerStats } from '../services/onlineSocket';
import { detectSchoolThemeFromDeck } from '../utils/schoolThemes';
import { SchoolEmblem } from './SchoolEmblem';

function formatPublicStatsSummary(
  stats: PublicServerStats | null,
  status: ServerStatsStatus
): string {
  if (!stats) {
    if (status === 'waking' || status === 'loading') {
      return 'Acordando servidor...';
    }
    return 'Status indisponível';
  }

  if (stats.connectedSockets === 0 && stats.activeRooms === 0) {
    return 'Online agora: 0 · 0 salas abertas';
  }

  const waitingLabel =
    stats.waitingRooms === 1 ? '1 sala aguardando' : `${stats.waitingRooms} salas aguardando`;
  const playingLabel =
    stats.playingRooms === 1 ? '1 partida' : `${stats.playingRooms} partidas`;

  return `${stats.connectedSockets} online · ${playingLabel} (${stats.playersInRooms} jogando) · ${waitingLabel}`;
}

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
    <div className="relative overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0e1422]/90 p-4 shadow-xl backdrop-blur">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
        <div className="flex items-center gap-2">
          <span className="h-5 w-1 rounded-full bg-orange-500" />
          <div>
            <h3 className="font-display text-lg font-extrabold uppercase leading-none tracking-wide text-white">
              {title}
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onEditDeck(selectedDeckId)}
            className="rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-[11px] font-bold text-slate-200 transition hover:border-orange-500/60 hover:text-orange-300"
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

      <div className="grid max-h-[310px] gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
        {decks.map((deck) => {
          const val = validateDeck(deck.entries, cardMap);
          const { schoolLabel, coverImage } = getDeckSummaryMeta(deck, cardMap);
          const theme = detectSchoolThemeFromDeck(deck, cardMap);
          const isSelected = deck.id === selectedDeckId;

          return (
            <button
              key={deck.id}
              type="button"
              data-testid={`${testIdPrefix}-deck-${deck.id}`}
              onClick={() => onSelectDeck(deck.id)}
              style={{
                borderColor: isSelected ? theme.primary : undefined,
                boxShadow: isSelected
                  ? `0 0 0 1px ${theme.border}, 0 8px 24px ${theme.glow}`
                  : undefined,
              }}
              className={`group relative flex items-center gap-3 overflow-hidden rounded-xl border p-2.5 text-left transition ${
                isSelected
                  ? 'bg-slate-900/95'
                  : 'border-slate-800 bg-slate-950/80 hover:border-slate-600 hover:bg-slate-900/80'
              }`}
            >
              {/* Diagonal school accent ribbon */}
              <div
                aria-hidden="true"
                style={{ backgroundColor: theme.primary }}
                className="clip-slant-r pointer-events-none absolute inset-y-0 left-0 w-2 opacity-90 transition group-hover:w-2.5"
              />

              {/* Subtle background school kanji watermark */}
              <span
                aria-hidden="true"
                className="font-display pointer-events-none absolute -bottom-1 right-2 select-none text-3xl font-extrabold tracking-widest text-white/[0.045]"
              >
                {theme.kanji}
              </span>

              {/* Prominent Card Cover */}
              <div className="relative ml-1.5 h-[68px] w-[49px] shrink-0 overflow-hidden rounded-lg border border-slate-700/90 bg-slate-900 shadow-md">
                {coverImage ? (
                  <img
                    src={coverImage}
                    alt={deck.name}
                    className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-base opacity-40">
                    🏐
                  </div>
                )}
              </div>

              <div className="relative min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <SchoolEmblem school={theme.key} className="h-4 w-4 shrink-0" />
                  <span className="font-display truncate text-[15px] font-extrabold leading-tight tracking-wide text-white">
                    {deck.name}
                  </span>
                </div>

                {/* School motto & type */}
                <div className="mt-1 flex items-center gap-1 text-[10px]">
                  <span
                    style={{
                      backgroundColor: `${theme.primary}22`,
                      color: theme.primary,
                      borderColor: `${theme.primary}55`,
                    }}
                    title={`${theme.mottoJp} · ${theme.mottoPt}`}
                    className="min-w-0 truncate rounded border px-1.5 py-0.5 font-bold"
                  >
                    {theme.mottoJp} · {theme.mottoPt}
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-bold ${
                      deck.isPrebuilt
                        ? 'bg-sky-500/15 text-sky-300'
                        : 'bg-fuchsia-500/15 text-fuchsia-300'
                    }`}
                  >
                    {deck.isPrebuilt ? 'Pronto' : 'Custom'}
                  </span>
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px]">
                  <span className="truncate font-semibold text-slate-400">
                    {schoolLabel} · {val.totalCards}/{DECK_SIZE} •{' '}
                    {val.eventCount} Eventos
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-black uppercase ${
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
  const cards = useGameStore((s) => s.cards);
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

  const { stats: serverStats, status: serverStatsStatus } = useServerStats(true);
  const statsSummaryText = formatPublicStatsSummary(
    serverStats,
    serverStatsStatus
  );

  // Lazily connect Socket.IO only when Online tab is active (so Bot/Local work 100% offline!)
  useEffect(() => {
    if (lobbyMode === 'online') {
      connectOnlineServer();
    }
  }, [lobbyMode, connectOnlineServer]);

  const catalogBadgeText = useMemo(() => {
    const total = cards.length;
    if (total === 0) return 'Carregando catálogo...';
    const automated = cards.reduce(
      (acc, card) => acc + (isCardSkillManual(card) ? 0 : 1),
      0
    );
    if (automated === total) {
      return `${total} Cartas · 100% Automatizadas`;
    }
    return `${automated}/${total} Cartas Automatizadas`;
  }, [cards]);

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
      badge: 'SOLO',
      desc: 'Enfrente a IA (Fácil ou Normal) 100% offline no navegador.',
    },
    {
      id: 'local-2p',
      icon: '⚔️',
      title: 'Sandbox / Local (2 Jogadores)',
      badge: '2 LADOS',
      desc: 'Controle os dois lados na mesma tela com ajustes manuais liberados.',
    },
    {
      id: 'online',
      icon: '🌐',
      title: 'Online (PvP)',
      badge: 'SERVIDOR OFICIAL',
      desc: 'Partida PvP em tempo real com embaralhamento e regras 100% validados no servidor.',
    },
  ];

  return (
    <div
      data-testid="home-lobby"
      className="relative h-[calc(100vh-56px)] overflow-y-auto bg-[#080c15]"
    >
      {/* Subtle Spring High perspective volleyball court lines + halftone background */}
      <div
        aria-hidden="true"
        className="bg-halftone pointer-events-none fixed inset-0 top-14 opacity-50"
      />
      <svg
        viewBox="0 0 1440 800"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 top-14 h-[calc(100vh-56px)] w-full opacity-[0.09]"
      >
        <defs>
          <linearGradient id="courtLineFade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f97316" stopOpacity="0.1" />
            <stop offset="50%" stopColor="#fb923c" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#f97316" stopOpacity="0.1" />
          </linearGradient>
        </defs>
        <polygon
          points="320,120 1120,120 1380,760 60,760"
          fill="none"
          stroke="url(#courtLineFade)"
          strokeWidth="3"
        />
        <line
          x1="210"
          y1="390"
          x2="1230"
          y2="390"
          stroke="#f97316"
          strokeWidth="3"
          strokeDasharray="10 8"
        />
        <line
          x1="265"
          y1="255"
          x2="1175"
          y2="255"
          stroke="#ffffff"
          strokeWidth="1.5"
          opacity="0.5"
        />
        <line
          x1="150"
          y1="540"
          x2="1290"
          y2="540"
          stroke="#ffffff"
          strokeWidth="1.5"
          opacity="0.5"
        />
        <line
          x1="720"
          y1="120"
          x2="720"
          y2="760"
          stroke="#ffffff"
          strokeWidth="1"
          opacity="0.25"
        />
      </svg>

      <div className="relative z-10 mx-auto flex max-w-6xl flex-col gap-5 px-4 py-5">
        {game && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-950/35 px-4 py-2.5 text-xs backdrop-blur">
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
                className="clip-slant-both bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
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

        {/* Spring High Compact Tournament Hero Banner */}
        <section className="relative overflow-hidden rounded-2xl border border-orange-500/35 bg-gradient-to-r from-[#111827] via-[#1c1312] to-[#0f172a] shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
          {/* Left diagonal orange-dark sport stripe */}
          <div
            aria-hidden="true"
            className="clip-slant-r pointer-events-none absolute inset-y-0 left-0 w-3 bg-gradient-to-b from-orange-400 via-orange-500 to-amber-600"
          />
          <div
            aria-hidden="true"
            className="bg-halftone-orange pointer-events-none absolute inset-y-0 right-0 w-72 opacity-60"
          />
          <span
            aria-hidden="true"
            className="font-display pointer-events-none absolute -bottom-3 right-6 hidden select-none text-7xl font-extrabold italic tracking-widest text-white/[0.04] lg:block"
          >
            春高バレー
          </span>

          <div className="relative flex flex-wrap items-center justify-between gap-4 py-4 pl-7 pr-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="clip-slant-both inline-flex items-center gap-1.5 bg-orange-500 px-3 py-0.5 text-[10px] font-black uppercase tracking-widest text-slate-950">
                  <span>🏐</span>
                  <span>SPRING HIGH · ARENA</span>
                </span>
                <span
                  data-testid="lobby-catalog-count-badge"
                  className="font-display text-xs font-bold uppercase tracking-[0.2em] text-orange-300/90"
                >
                  {catalogBadgeText}
                </span>
                <span
                  data-testid="lobby-server-stats-badge"
                  data-connected-sockets={serverStats?.connectedSockets ?? ''}
                  data-active-rooms={serverStats?.activeRooms ?? ''}
                  data-waiting-rooms={serverStats?.waitingRooms ?? ''}
                  data-playing-rooms={serverStats?.playingRooms ?? ''}
                  data-players-in-rooms={serverStats?.playersInRooms ?? ''}
                  title="Estatísticas públicas em tempo real do servidor Online PvP"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                    serverStats
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                      : serverStatsStatus === 'waking' ||
                          serverStatsStatus === 'loading'
                        ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                        : 'border-slate-700 bg-slate-900/80 text-slate-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      serverStats
                        ? 'bg-emerald-400'
                        : serverStatsStatus === 'waking' ||
                            serverStatsStatus === 'loading'
                          ? 'animate-pulse bg-amber-400'
                          : 'bg-slate-500'
                    }`}
                  />
                  <span>{statsSummaryText}</span>
                </span>
              </div>
              <h2 className="font-display mt-1.5 text-3xl font-extrabold italic leading-none tracking-wide text-white sm:text-4xl">
                <span className="text-orange-400">VOBACA!!</span> BREAK{' '}
                <span className="text-slate-300">— LOBBY DE PARTIDA</span>
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-300 sm:text-[13px]">
                Escolha o modo de jogo, monte seu duelo de colégios com decks
                prontos ou personalizados e entre em quadra!
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('DECKBUILDER')}
                className="rounded-xl border border-slate-700/90 bg-slate-900/90 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-orange-500/70 hover:text-orange-300"
              >
                🃏 Abrir Deckbuilder
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('DATABASE')}
                className="rounded-xl border border-slate-700/90 bg-slate-900/90 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-orange-500/70 hover:text-orange-300"
              >
                📚 Explorar Cartas
              </button>
            </div>
          </div>
        </section>

        {/* Step 1: Game Mode Selector */}
        <section>
          <div className="mb-2 flex items-center gap-2">
            <span className="font-display rounded bg-orange-500/20 px-2 py-0.5 text-xs font-extrabold italic text-orange-400">
              01
            </span>
            <h3 className="font-display text-sm font-extrabold uppercase tracking-widest text-slate-300">
              Escolha o Modo de Jogo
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
                  className={`group relative flex flex-col overflow-hidden rounded-xl border p-4 text-left transition ${
                    active
                      ? 'border-orange-500 bg-gradient-to-br from-orange-500/15 via-[#131929] to-[#0f1624] ring-1 ring-orange-500/60 shadow-[0_0_28px_rgba(249,115,22,0.16)]'
                      : 'border-slate-800/90 bg-[#0e1422]/85 hover:border-slate-600'
                  }`}
                >
                  {/* Diagonal athletic top corner accent */}
                  <div
                    aria-hidden="true"
                    className={`clip-slant-r pointer-events-none absolute inset-y-0 left-0 w-1.5 transition ${
                      active
                        ? 'bg-gradient-to-b from-orange-400 to-amber-500'
                        : 'bg-slate-700 group-hover:bg-slate-500'
                    }`}
                  />
                  <div className="ml-1.5 flex items-center justify-between">
                    <span className="text-2xl">{card.icon}</span>
                    <span
                      className={`clip-slant-both font-display px-2.5 py-0.5 text-[11px] font-extrabold tracking-widest ${
                        active
                          ? 'bg-orange-500 text-slate-950'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {card.badge}
                    </span>
                  </div>
                  <h4 className="font-display ml-1.5 mt-2 text-xl font-extrabold uppercase italic tracking-wide text-white">
                    {card.title}
                  </h4>
                  <p className="ml-1.5 mt-0.5 text-xs leading-relaxed text-slate-400">
                    {card.desc}
                  </p>
                  {card.id === 'online' && (
                    <div
                      data-testid="mode-card-online-stats"
                      className="ml-1.5 mt-2.5 flex items-center gap-1.5 border-t border-slate-800/80 pt-2 text-[11px] font-semibold"
                    >
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          serverStats
                            ? serverStats.connectedSockets > 0 ||
                              serverStats.activeRooms > 0
                              ? 'bg-emerald-400'
                              : 'bg-sky-400'
                            : serverStatsStatus === 'waking' ||
                                serverStatsStatus === 'loading'
                              ? 'animate-pulse bg-amber-400'
                              : 'bg-slate-500'
                        }`}
                      />
                      <span
                        className={
                          serverStats
                            ? 'text-slate-200'
                            : serverStatsStatus === 'waking' ||
                                serverStatsStatus === 'loading'
                              ? 'text-amber-200/90'
                              : 'text-slate-500'
                        }
                      >
                        {statsSummaryText}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2: Mode-specific Setup */}
        {lobbyMode === 'online' ? (
          <section
            data-testid="online-lobby-panel"
            className="rounded-2xl border border-slate-800/90 bg-[#0e1422]/90 p-5 shadow-xl backdrop-blur"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-extrabold uppercase italic tracking-wide text-white">
                  🌐 Online PvP (Server-Authoritative)
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Baralhos embaralhados com RNG seguro no servidor, Fog of War
                  ativo e reconexão automática.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  data-testid="online-panel-stats"
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/90 bg-slate-950/80 px-3 py-1 text-[11px] font-bold text-slate-200"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      serverStats
                        ? 'bg-emerald-400'
                        : serverStatsStatus === 'waking' ||
                            serverStatsStatus === 'loading'
                          ? 'animate-pulse bg-amber-400'
                          : 'bg-slate-500'
                    }`}
                  />
                  <span>{statsSummaryText}</span>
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
                className="mt-5 flex flex-col items-center rounded-2xl border border-orange-500/40 bg-slate-950/85 p-6 text-center"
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
                  className="font-display mt-1 text-5xl font-extrabold tracking-[0.25em] text-white"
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
                    className="clip-slant-both bg-orange-500 px-5 py-2 text-xs font-extrabold text-slate-950 hover:bg-orange-400"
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
                  <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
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
                      className="clip-slant-both font-display w-full bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2.5 text-base font-extrabold uppercase italic tracking-wider text-slate-950 transition hover:from-orange-400 hover:to-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      + Criar Sala
                    </button>
                  </div>

                  <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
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
                            e.target.value
                              .toUpperCase()
                              .replace(/[^A-Z0-9]/g, '')
                              .slice(0, 6)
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
                        !p1Validation.isValid ||
                        joinRoomCode.trim().length !== 6
                      }
                      onClick={() =>
                        joinOnlineRoom(joinRoomCode, nickname, p1Deck.id)
                      }
                      className="clip-slant-both font-display w-full border border-emerald-500/50 bg-emerald-500/20 px-4 py-2.5 text-base font-extrabold uppercase italic tracking-wider text-emerald-200 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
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
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-display rounded bg-orange-500/20 px-2 py-0.5 text-xs font-extrabold italic text-orange-400">
                    02
                  </span>
                  <h3 className="font-display text-sm font-extrabold uppercase tracking-widest text-slate-300">
                    Selecione os Decks (40 Cartas · Máx. 8 Eventos)
                  </h3>
                </div>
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

            {/* Bottom Match Launch Bar */}
            <section className="rounded-2xl border border-slate-800/90 bg-[#0e1422]/90 p-4 shadow-xl backdrop-blur">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  {lobbyMode === 'vs-bot' && (
                    <div>
                      <div className="font-display mb-1 text-[11px] font-bold uppercase tracking-widest text-slate-400">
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
                    <div className="font-display mb-1 text-[11px] font-bold uppercase tracking-widest text-slate-400">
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
                    className="clip-slant-both font-display bg-gradient-to-r from-orange-500 via-amber-500 to-orange-500 px-9 py-3 text-xl font-extrabold uppercase italic tracking-wider text-slate-950 shadow-[0_8px_28px_rgba(249,115,22,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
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
