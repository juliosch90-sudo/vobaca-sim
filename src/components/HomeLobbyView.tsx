import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type SVGProps,
} from 'react';
import { X } from 'lucide-react';
import { DECK_SIZE, validateDeck } from '../../shared/engine/deckValidator.js';
import {
  getManualSkillCardsInDeck,
  isCardSkillManual,
} from '../../shared/engine/skillParser.js';
import type { Card } from '../../shared/types/card.js';
import type { BotDifficulty, DeckList, PlayerId } from '../../shared/types/game.js';
import { usePublicRooms } from '../hooks/usePublicRooms';
import {
  useServerStats,
  type ServerStatsStatus,
} from '../hooks/useServerStats';
import {
  fetchNewsFeed,
  getDismissedNewsVersion,
  getSeenNewsVersion,
  setDismissedNewsVersion,
  setSeenNewsVersion,
  type NewsFeed,
} from '../services/newsFeed';
import {
  PUBLIC_ROOM_TAGS,
  type PublicRoomTag,
  type PublicServerStats,
} from '../services/onlineSocket';
import { useGameStore } from '../store/useGameStore';
import { bgmEngine, DEFAULT_YOUTUBE_PRESET } from '../utils/bgmEngine';
import { detectSchoolThemeFromDeck } from '../utils/schoolThemes';
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  BookDatabaseIcon,
  BotIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  GlobeIcon,
  HeadphonesIcon,
  LayersIcon,
  LinkIcon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  ShuffleIcon,
  SwordsIcon,
  VolleyballIcon,
} from './LobbyIcons';
import { NewsModal } from './NewsModal';
import { SchoolEmblem } from './SchoolEmblem';

function formatPublicStatsSummary(
  stats: PublicServerStats | null,
  status: ServerStatsStatus
): { text: string; hasOpenTables: boolean } {
  if (!stats) {
    if (status === 'waking' || status === 'loading') {
      return { text: 'Acordando servidor...', hasOpenTables: false };
    }
    return { text: 'Status indisponível', hasOpenTables: false };
  }

  const publicOpen = stats.publicWaitingRooms ?? 0;
  if (publicOpen > 0) {
    const tablesLabel =
      publicOpen === 1 ? '1 mesa aberta' : `${publicOpen} mesas abertas`;
    return {
      text: `${tablesLabel} · ${stats.connectedSockets} online`,
      hasOpenTables: true,
    };
  }

  return {
    text: `${stats.connectedSockets} online · 0 mesas abertas`,
    hasOpenTables: false,
  };
}

function formatRelativeWaitTime(isoDate: string, nowMs: number): string {
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return 'agora';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return 'agora';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `há ${mins} min`;
  const hours = Math.floor(mins / 60);
  return `há ${hours}h`;
}

type LobbyMode = 'vs-bot' | 'local-2p' | 'online';

const NICKNAME_STORAGE_KEY = 'vobaca-sim-nickname-v1';

const HERO_KEY_VISUAL_SLOTS = [
  {
    id: 'HV-D01-001-EN',
    image: '/cards/HV-D01-001-EN.webp',
    alt: 'Shoyo Hinata — Karasuno',
    accent: '#f97316',
    bgFrom: '#431407',
    bgTo: '#c2410c',
  },
  {
    id: 'HV-D02-001-EN',
    image: '/cards/HV-D02-001-EN.webp',
    alt: 'Kenma Kozume — Nekoma',
    accent: '#dc2626',
    bgFrom: '#450a0a',
    bgTo: '#b91c1c',
  },
  {
    id: 'HV-D03-001-EN',
    image: '/cards/HV-D03-001-EN.webp',
    alt: 'Atsumu Miya — Inarizaki',
    accent: '#eab308',
    bgFrom: '#3f2c06',
    bgTo: '#ca8a04',
  },
  {
    id: 'HV-D04-001',
    image: '/cards/HV-D04-001.webp',
    alt: 'Toru Oikawa — Aoba Johsai',
    accent: '#14b8a6',
    bgFrom: '#042f2e',
    bgTo: '#0d9488',
  },
] as const;

function generateRandomNickname(): string {
  const suffix = 100 + Math.floor(Math.random() * 900);
  return `Jogador#${suffix}`;
}

function loadNickname(): string {
  try {
    const saved = localStorage.getItem(NICKNAME_STORAGE_KEY)?.trim();
    if (saved) return saved;
    const generated = generateRandomNickname();
    localStorage.setItem(NICKNAME_STORAGE_KEY, generated);
    return generated;
  } catch {
    return generateRandomNickname();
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

function getDeckDisplayInfo(deck: DeckList, cardMap: Map<string, Card>) {
  let coverImage: string | null = null;
  const setCounts = new Map<string, number>();

  for (const entry of deck.entries) {
    if (entry.count <= 0) continue;
    const card = cardMap.get(entry.cardId);
    if (!card) continue;
    if (!coverImage && card.cardType === 'Character') {
      coverImage = card.localImage;
    }
    const cleanSet = (card.set || '').replace(/-EN$/i, '');
    if (cleanSet) {
      setCounts.set(cleanSet, (setCounts.get(cleanSet) ?? 0) + entry.count);
    }
  }

  if (!coverImage && deck.entries.length > 0) {
    coverImage = cardMap.get(deck.entries[0].cardId)?.localImage ?? null;
  }

  const nameSetMatch = deck.name.match(/\((HV-[A-Z0-9]+)\)/i);
  let setLabel: string;
  if (deck.category === 'meta') {
    setLabel = deck.badge ?? 'META 4弾';
  } else if (nameSetMatch) {
    setLabel = nameSetMatch[1].toUpperCase();
  } else if (setCounts.size === 1) {
    setLabel = Array.from(setCounts.keys())[0];
  } else {
    setLabel = deck.isPrebuilt ? 'Starter' : 'Custom';
  }

  let displayName = deck.name;
  if (deck.isPrebuilt && deck.category !== 'meta') {
    displayName = deck.name
      .replace(/\s*\(HV-[A-Z0-9-]+\)\s*$/i, '')
      .replace(/\s+High School$/i, '')
      .replace(/\s+Academy$/i, '')
      .trim();
  }

  return { coverImage, setLabel, displayName };
}

interface DeckSelectorColumnProps {
  title: string;
  selectedDeckId: string;
  onSelectDeck: (deckId: string) => void;
  decks: DeckList[];
  cardMap: Map<string, Card>;
  onEditDeck: (deckId: string) => void;
  onCopyToBuilder: (deckId: string) => void;
  onCreateNewDeck: () => void;
  testIdPrefix: string;
}

function DeckSelectorColumn({
  title,
  selectedDeckId,
  onSelectDeck,
  decks,
  cardMap,
  onEditDeck,
  onCopyToBuilder,
  onCreateNewDeck,
  testIdPrefix,
}: DeckSelectorColumnProps) {
  const starterDecks = useMemo(
    () => decks.filter((d) => d.isPrebuilt && d.category !== 'meta'),
    [decks]
  );
  const customDecks = useMemo(
    () => decks.filter((d) => !d.isPrebuilt),
    [decks]
  );
  const metaDecks = useMemo(
    () => decks.filter((d) => d.category === 'meta'),
    [decks]
  );

  const selectedDeckIsMeta = useMemo(
    () => metaDecks.some((d) => d.id === selectedDeckId),
    [metaDecks, selectedDeckId]
  );

  const [deckGroup, setDeckGroup] = useState<'starters' | 'meta'>(() =>
    selectedDeckIsMeta ? 'meta' : 'starters'
  );

  const visibleDecks =
    deckGroup === 'meta' ? metaDecks : [...starterDecks, ...customDecks];

  return (
    <div className="flex flex-col rounded-md border border-white/[0.08] bg-[#14171f]/95 p-2.5">
      {/* Perfectly aligned horizontal header */}
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="font-display truncate text-[15px] font-bold uppercase tracking-wider text-white">
            {title}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onEditDeck(selectedDeckId)}
            className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#0d0f14] px-2 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-white/25 hover:text-white"
          >
            <PencilIcon className="h-3 w-3 text-slate-400" />
            <span>Editar no Deckbuilder</span>
          </button>
          <button
            type="button"
            onClick={onCreateNewDeck}
            className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#0d0f14] px-2 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-orange-500/50 hover:text-orange-300"
          >
            <PlusIcon className="h-3 w-3 text-orange-400" />
            <span>Criar Novo Deck</span>
          </button>
        </div>
      </div>

      {/* Compact Preset Group Tabs: STARTERS (4) / META 4弾 (5) */}
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="inline-flex rounded border border-white/[0.08] bg-[#0d0f14] p-0.5">
          <button
            type="button"
            data-testid={`${testIdPrefix}-tab-starters`}
            onClick={() => setDeckGroup('starters')}
            className={`font-display rounded px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider transition ${
              deckGroup === 'starters'
                ? 'bg-orange-500/20 text-orange-300 ring-1 ring-orange-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            STARTERS ({starterDecks.length}
            {customDecks.length > 0 ? ` + ${customDecks.length}` : ''})
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-tab-meta`}
            onClick={() => setDeckGroup('meta')}
            className={`font-display rounded px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider transition ${
              deckGroup === 'meta'
                ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/45'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            META 4弾 ({metaDecks.length})
          </button>
        </div>
        {deckGroup === 'meta' && (
          <span className="hidden text-[10px] font-medium text-slate-500 sm:inline">
            Vobaca-1 GP 2026
          </span>
        )}
      </div>

      {/* 2x2 Grid of clean editorial deck cards */}
      <div className="grid max-h-[172px] grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
        {visibleDecks.map((deck) => {
          const val = validateDeck(deck.entries, cardMap);
          const { coverImage, setLabel, displayName } = getDeckDisplayInfo(
            deck,
            cardMap
          );
          const theme = detectSchoolThemeFromDeck(deck, cardMap);
          const isSelected = deck.id === selectedDeckId;
          const isMeta = deck.category === 'meta';

          return (
            <div
              key={deck.id}
              role="button"
              tabIndex={0}
              data-testid={`${testIdPrefix}-deck-${deck.id}`}
              onClick={() => onSelectDeck(deck.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectDeck(deck.id);
                }
              }}
              style={{
                borderColor: isSelected ? theme.primary : undefined,
                boxShadow: isSelected
                  ? `0 0 0 1px ${theme.primary}, 0 6px 20px -6px ${theme.glow}`
                  : undefined,
              }}
              className={`group relative flex min-h-[76px] cursor-pointer items-center gap-2.5 overflow-hidden rounded border p-1.5 text-left transition ${
                isSelected
                  ? 'bg-[#1a1f2b]'
                  : 'border-white/[0.08] bg-[#10131a] hover:border-white/20 hover:bg-[#171b24]'
              }`}
            >
              {/* Thin vertical school color accent stripe */}
              <div
                aria-hidden="true"
                style={{ backgroundColor: theme.primary }}
                className="pointer-events-none absolute inset-y-0 left-0 w-1 opacity-90"
              />

              {/* Subtle short school kanji watermark (clean, unobstructed) */}
              <span
                aria-hidden="true"
                style={{ color: theme.primary }}
                className="font-display pointer-events-none absolute bottom-0.5 right-2 select-none text-[24px] font-extrabold leading-none tracking-wider opacity-[0.18]"
              >
                {theme.shortKanji}
              </span>

              {/* Sharp real .webp card cover */}
              <div className="relative ml-1 h-[60px] w-[43px] shrink-0 overflow-hidden rounded border border-white/15 bg-[#0d0f14]">
                {coverImage ? (
                  <img
                    src={coverImage}
                    alt={displayName}
                    className="h-full w-full object-cover object-top transition duration-200 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-slate-600">
                    <VolleyballIcon className="h-4 w-4" />
                  </div>
                )}
              </div>

              <div className="relative flex min-w-0 flex-1 flex-col justify-between self-stretch py-0.5">
                <div className="flex items-start justify-between gap-1">
                  <span className="font-display truncate text-[15px] font-bold leading-tight tracking-wide text-white">
                    {displayName}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {isMeta && (
                      <span
                        data-testid={`${testIdPrefix}-meta-badge-${deck.id}`}
                        className="font-display rounded border border-amber-400/45 bg-amber-500/15 px-1 py-0.5 text-[9px] font-extrabold uppercase leading-none tracking-wider text-amber-200"
                      >
                        META
                      </span>
                    )}
                    <SchoolEmblem
                      school={theme.key}
                      className="h-3.5 w-3.5 shrink-0 opacity-90"
                    />
                  </div>
                </div>

                <div className="mt-1 flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[10px] font-medium text-slate-400">
                    {setLabel} · {val.totalCards} · {val.eventCount} Ev.
                  </span>
                  {!val.isValid ? (
                    <span
                      title={val.errors.join(' | ')}
                      className="shrink-0 rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-rose-300 ring-1 ring-rose-500/40"
                    >
                      Inválido
                    </span>
                  ) : isMeta ? (
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-copy-meta-${deck.id}`}
                      title="Copiar esta lista Meta para editar no Deckbuilder"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCopyToBuilder(deck.id);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-white/12 bg-[#0d0f14]/90 px-1.5 py-0.5 text-[9px] font-semibold text-slate-300 transition hover:border-orange-500/50 hover:text-orange-200"
                    >
                      <CopyIcon className="h-2.5 w-2.5" />
                      <span>Copiar</span>
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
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
  const onlineRoomIsPublic = useGameStore((s) => s.onlineRoomIsPublic);
  const onlineRoomName = useGameStore((s) => s.onlineRoomName);
  const onlineRoomTag = useGameStore((s) => s.onlineRoomTag);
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
  const duplicateDeck = useGameStore((s) => s.duplicateDeck);
  const createCustomDeck = useGameStore((s) => s.createCustomDeck);
  const setActiveTab = useGameStore((s) => s.setActiveTab);
  const startNewMatch = useGameStore((s) => s.startNewMatch);
  const exitMatchToLobby = useGameStore((s) => s.exitMatchToLobby);
  const openDatabaseWithCardIds = useGameStore(
    (s) => s.openDatabaseWithCardIds
  );
  const connectOnlineServer = useGameStore((s) => s.connectOnlineServer);
  const createOnlineRoom = useGameStore((s) => s.createOnlineRoom);
  const cancelOnlineRoom = useGameStore((s) => s.cancelOnlineRoom);
  const joinOnlineRoom = useGameStore((s) => s.joinOnlineRoom);
  const joinPublicOnlineRoom = useGameStore((s) => s.joinPublicOnlineRoom);
  const clearOnlineError = useGameStore((s) => s.clearOnlineError);

  const bgm = useSyncExternalStore(bgmEngine.subscribe, bgmEngine.getSnapshot);

  const urlRoomCode = useMemo(() => readRoomCodeFromUrl(), []);

  const [lobbyMode, setLobbyMode] = useState<LobbyMode>(
    urlRoomCode || onlineWaitingForOpponent ? 'online' : selectedMode
  );
  const [firstServer, setFirstServer] = useState<PlayerId | 'random'>('p1');
  const [startError, setStartError] = useState<string | null>(null);

  const [nickname, setNickname] = useState<string>(loadNickname);
  const [roomIsPublic, setRoomIsPublic] = useState<boolean>(true);
  const [roomNameInput, setRoomNameInput] = useState<string>('');
  const [roomTag, setRoomTag] = useState<PublicRoomTag>('Casual');
  const [joinRoomCode, setJoinRoomCode] = useState<string>(urlRoomCode ?? '');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [clockNow, setClockNow] = useState<number>(() => Date.now());

  const [news, setNews] = useState<NewsFeed | null>(null);
  const [newsModalOpen, setNewsModalOpen] = useState(false);
  const [dismissedNewsVersion, setDismissedNewsVersionState] = useState<
    string | null
  >(() => getDismissedNewsVersion());
  const [seenNewsVersion, setSeenNewsVersionState] = useState<string | null>(
    () => getSeenNewsVersion()
  );

  useEffect(() => {
    let active = true;
    void fetchNewsFeed().then((loaded) => {
      if (active && loaded) {
        setNews(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const showUpdateStrip =
    news !== null && dismissedNewsVersion !== news.version;
  const hasUnreadNews = news !== null && seenNewsVersion !== news.version;

  const handleOpenNewsModal = () => {
    if (!news) return;
    setNewsModalOpen(true);
    setSeenNewsVersion(news.version);
    setSeenNewsVersionState(news.version);
  };

  const handleDismissUpdateStrip = () => {
    if (!news) return;
    setDismissedNewsVersion(news.version);
    setDismissedNewsVersionState(news.version);
  };

  const { stats: serverStats, status: serverStatsStatus } = useServerStats(true);
  const statsDisplay = formatPublicStatsSummary(serverStats, serverStatsStatus);

  const {
    rooms: publicRooms,
    status: publicRoomsStatus,
    refresh: refreshPublicRooms,
  } = usePublicRooms(lobbyMode === 'online' && !onlineWaitingForOpponent);

  useEffect(() => {
    if (lobbyMode !== 'online') return;
    const id = window.setInterval(() => setClockNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [lobbyMode]);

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
      return `${total} CARTAS · 100% AUTOMATIZADAS`;
    }
    return `${automated}/${total} CARTAS AUTOMATIZADAS`;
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

  const p1Theme = useMemo(
    () => detectSchoolThemeFromDeck(p1Deck, cardMap),
    [p1Deck, cardMap]
  );
  const p2Theme = useMemo(
    () => detectSchoolThemeFromDeck(p2Deck, cardMap),
    [p2Deck, cardMap]
  );
  const p1Display = useMemo(
    () => getDeckDisplayInfo(p1Deck, cardMap),
    [p1Deck, cardMap]
  );
  const p2Display = useMemo(
    () => getDeckDisplayInfo(p2Deck, cardMap),
    [p2Deck, cardMap]
  );

  const canStartLocalOrBot =
    lobbyMode !== 'online' && p1Validation.isValid && p2Validation.isValid;

  const handleSelectLobbyMode = (mode: LobbyMode) => {
    setLobbyMode(mode);
    setStartError(null);
    if (mode !== 'online') {
      setSelectedMode(mode);
    }
  };

  const handleStartMatch = () => {
    if (lobbyMode === 'online') return;
    setStartError(null);
    const chosenFirst: PlayerId =
      firstServer === 'random'
        ? Math.random() < 0.5
          ? 'p1'
          : 'p2'
        : firstServer;

    const result = startNewMatch({
      mode: lobbyMode,
      botDifficulty: selectedBotDifficulty,
      p1DeckId: p1Deck.id,
      p2DeckId: p2Deck.id,
      firstServer: chosenFirst,
    });

    if (!result.ok) {
      setStartError(result.error ?? 'Não foi possível iniciar a partida.');
    }
  };

  const handleCreateNewDeck = () => {
    createCustomDeck();
    setActiveTab('DECKBUILDER');
  };

  const handleSaveNickname = (val: string) => {
    setNickname(val);
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, val);
    } catch {
      // ignore
    }
  };

  const handleCopyRoomCode = async () => {
    if (!onlineRoomCode) return;
    try {
      await navigator.clipboard.writeText(onlineRoomCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyRoomLink = async () => {
    if (!onlineRoomCode) return;
    const shareUrl = `${window.location.origin}/?room=${onlineRoomCode}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  const modeCards: {
    id: LobbyMode;
    icon: ComponentType<SVGProps<SVGSVGElement>>;
    title: string;
    badge: string;
    desc: string;
  }[] = [
    {
      id: 'vs-bot',
      icon: BotIcon,
      title: 'VS BOT',
      badge: 'SOLO',
      desc: 'Enfrente a IA (Fácil ou Normal) 100% offline no navegador.',
    },
    {
      id: 'local-2p',
      icon: SwordsIcon,
      title: 'LOCAL / SANDBOX',
      badge: '2 JOGADORES',
      desc: 'Controle os dois lados na mesma tela com ajustes manuais.',
    },
    {
      id: 'online',
      icon: GlobeIcon,
      title: 'ONLINE (PVP)',
      badge: 'SERVIDOR OFICIAL',
      desc: 'Partidas em tempo real com regras autoritativas no servidor.',
    },
  ];

  const connectionBadge =
    onlineStatus === 'connected'
      ? {
          dot: 'bg-emerald-400',
          cls: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300',
          label: 'Conectado',
        }
      : onlineStatus === 'connecting' || onlineStatus === 'reconnecting'
        ? {
            dot: 'bg-amber-400 animate-pulse',
            cls: 'border-amber-500/40 bg-amber-500/12 text-amber-300',
            label:
              onlineStatus === 'reconnecting'
                ? 'Reconectando...'
                : 'Conectando...',
          }
        : {
            dot: 'bg-rose-400',
            cls: 'border-rose-500/40 bg-rose-500/12 text-rose-300',
            label: 'Offline',
          };

  const bgmShortcutLabel =
    bgm.enabled && bgm.playing
      ? bgm.sourceMode === 'youtube'
        ? bgm.isDefaultPreset
          ? `Trilha: ${DEFAULT_YOUTUBE_PRESET.title}`
          : 'Trilha: YouTube'
        : `Trilha: ${bgm.localFileName ? bgm.localFileName.slice(0, 16) : 'Ativa'}`
      : 'Trilha do Lobby';

  return (
    <div
      data-testid="home-lobby"
      className="relative h-full overflow-y-auto bg-[#0d0f14]"
    >
      {/* Matte charcoal perspective court geometry + subtle halftone */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="bg-halftone-matte absolute inset-0 opacity-70" />
        <svg
          viewBox="0 0 1440 900"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-[0.06]"
        >
          <polygon
            points="240,860 1200,860 1040,180 400,180"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.25"
          />
          <line
            x1="335"
            y1="470"
            x2="1105"
            y2="470"
            stroke="#f97316"
            strokeWidth="1.5"
          />
          <line
            x1="362"
            y1="340"
            x2="1078"
            y2="340"
            stroke="#ffffff"
            strokeWidth="1"
            strokeDasharray="6 6"
          />
          <line
            x1="296"
            y1="620"
            x2="1144"
            y2="620"
            stroke="#ffffff"
            strokeWidth="1"
            strokeDasharray="6 6"
          />
        </svg>
      </div>

      <div className="relative mx-auto flex max-w-[1220px] flex-col gap-2 px-4 pb-16 pt-2.5 sm:pb-2.5">
        {/* Active match resume banner (if user clicked Lobby while match exists) */}
        {game && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/35 bg-emerald-950/35 px-3.5 py-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-100">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span>
                Partida em andamento (Set {game.setNumber} ·{' '}
                {game.players.p1.setsWon}–{game.players.p2.setsWon})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('PLAY')}
                className="rounded bg-emerald-500 px-3 py-1 font-bold text-slate-950 hover:bg-emerald-400"
              >
                Voltar à Quadra
              </button>
              <button
                type="button"
                onClick={() => exitMatchToLobby()}
                className="rounded border border-white/15 bg-[#14171f] px-2.5 py-1 font-semibold text-slate-300 hover:bg-white/5"
              >
                Encerrar
              </button>
            </div>
          </div>
        )}

        {/* 1. Compact Editorial Hero Banner with Real .webp Diagonal Key Visual */}
        <section className="relative overflow-hidden rounded-md border border-white/[0.08] bg-[#14171f]">
          <div className="grid min-h-[134px] grid-cols-1 md:grid-cols-[minmax(0,1fr)_440px] lg:grid-cols-[minmax(0,1fr)_520px]">
            {/* Left content */}
            <div className="relative z-10 flex flex-col justify-center px-5 py-2.5">
              <h2 className="font-display text-[30px] font-extrabold italic leading-none tracking-wide text-white sm:text-[34px]">
                VOBACA!! <span className="text-orange-500">BREAK</span>
              </h2>
              <p className="mt-1 text-xs font-medium text-slate-300 sm:text-[13px]">
                Duelos táticos de vôlei — escolha seu colégio e entre em quadra.
              </p>

              {/* Single dynamic catalog badge (clickable to open Novidades & Roadmap) */}
              <div className="mt-1.5">
                <button
                  type="button"
                  data-testid="lobby-catalog-count-badge"
                  onClick={handleOpenNewsModal}
                  disabled={!news}
                  title={
                    news
                      ? 'Abrir Novidades & Roadmap'
                      : undefined
                  }
                  className={`font-display inline-flex items-center gap-1.5 rounded border border-white/[0.1] bg-[#0d0f14] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-200 transition ${
                    news
                      ? 'cursor-pointer hover:border-orange-500/45 hover:text-white'
                      : 'cursor-default'
                  }`}
                >
                  {hasUnreadNews && (
                    <span
                      data-testid="news-unread-dot"
                      aria-label="Novidades não lidas"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500"
                    />
                  )}
                  <span>{catalogBadgeText}</span>
                </button>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('DECKBUILDER')}
                  className="inline-flex items-center gap-1.5 rounded border border-white/[0.14] bg-[#0d0f14]/80 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-orange-500/60 hover:text-white"
                >
                  <LayersIcon className="h-3.5 w-3.5 text-orange-400" />
                  <span>Abrir Deckbuilder</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('DATABASE')}
                  className="inline-flex items-center gap-1.5 rounded border border-white/[0.14] bg-[#0d0f14]/80 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-orange-500/60 hover:text-white"
                >
                  <BookDatabaseIcon className="h-3.5 w-3.5 text-slate-400" />
                  <span>Explorar Cartas</span>
                </button>
              </div>
            </div>

            {/* Right real .webp diagonal key visual */}
            <div className="relative hidden overflow-hidden md:block">
              <div className="absolute inset-0 flex -skew-x-12 items-stretch pl-6 pr-2">
                {HERO_KEY_VISUAL_SLOTS.map((slot) => (
                  <div
                    key={slot.id}
                    style={{
                      background: `linear-gradient(180deg, ${slot.bgTo} 0%, ${slot.bgFrom} 100%)`,
                      borderLeft: `2px solid ${slot.accent}`,
                    }}
                    className="relative -mr-1.5 flex-1 overflow-hidden border-r border-black/50"
                  >
                    <img
                      src={slot.image}
                      alt={slot.alt}
                      className="h-full w-full skew-x-12 scale-[1.58] object-cover object-[50%_14%] brightness-95"
                    />
                    <div
                      aria-hidden="true"
                      style={{
                        background: `linear-gradient(180deg, ${slot.accent}20 0%, transparent 32%, rgba(13,15,20,0.45) 72%, rgba(13,15,20,0.92) 100%)`,
                      }}
                      className="pointer-events-none absolute inset-0"
                    />
                  </div>
                ))}
              </div>

              {/* Left smooth charcoal blend */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[#14171f] via-[#14171f]/80 to-transparent"
              />
              {/* Bottom charcoal fade to keep slices crisp */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#14171f]/90 to-transparent"
              />
              {/* Subtle manga watermark */}
              <span
                aria-hidden="true"
                className="font-display pointer-events-none absolute bottom-1.5 right-4 select-none text-[40px] font-extrabold italic leading-none tracking-widest text-white/[0.34] drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
              >
                春高バレー
              </span>
            </div>
          </div>
        </section>

        {/* 1.5. Compact Update Strip (fed by public/data/news.json) */}
        {showUpdateStrip && news && (
          <section
            data-testid="lobby-update-strip"
            aria-label="Novidades e próximas coleções"
            className="flex flex-col gap-1.5 rounded border border-[#2f3746] border-l-2 border-l-[#f97316] bg-[#181c23] px-3 py-1.5 text-xs md:min-h-[38px] md:flex-row md:items-center md:justify-between md:gap-3"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1 lg:flex-row lg:items-center lg:gap-2.5">
              {/* Latest update */}
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-display shrink-0 rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-extrabold uppercase leading-none tracking-[0.12em] text-orange-300 ring-1 ring-orange-500/40">
                  {news.strip.latestTag}
                </span>
                <p className="min-w-0 truncate text-[11px] font-medium text-slate-200">
                  <span className="font-semibold text-white">
                    {news.strip.latestDate}
                  </span>
                  <span className="mx-1 text-slate-500">—</span>
                  <span>{news.strip.latestText}</span>
                </p>
              </div>

              {/* Subtle vertical divider */}
              <span
                aria-hidden="true"
                className="hidden h-3.5 w-px shrink-0 bg-white/[0.14] lg:block"
              />

              {/* Upcoming release */}
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-display shrink-0 rounded bg-slate-600/35 px-1.5 py-0.5 text-[10px] font-extrabold uppercase leading-none tracking-[0.12em] text-sky-200 ring-1 ring-slate-400/30">
                  {news.strip.upcomingTag}
                </span>
                <p className="min-w-0 truncate text-[11px] font-medium text-slate-300">
                  {news.strip.upcomingText}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-1.5">
              <button
                type="button"
                data-testid="news-open-modal-btn"
                onClick={handleOpenNewsModal}
                className="rounded border border-white/[0.15] bg-[#0d0f14]/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-200 transition hover:border-orange-500/60 hover:text-white"
              >
                Ver notas
              </button>
              <button
                type="button"
                data-testid="news-dismiss-strip-btn"
                aria-label="Dispensar faixa de novidades"
                title="Dispensar faixa"
                onClick={handleDismissUpdateStrip}
                className="flex h-6 w-6 items-center justify-center rounded border border-transparent text-slate-400 transition hover:border-white/[0.12] hover:bg-white/[0.05] hover:text-white"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </section>
        )}

        {/* 2. Compact 3-Mode Selector Row */}
        <section className="grid gap-2 md:grid-cols-3">
          {modeCards.map((card) => {
            const active = lobbyMode === card.id;
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                data-testid={`mode-card-${card.id}`}
                onClick={() => handleSelectLobbyMode(card.id)}
                className={`group relative flex flex-col justify-start overflow-hidden rounded-md border px-3 py-2 text-left transition ${
                  active
                    ? 'border-orange-500/70 bg-gradient-to-r from-orange-500/[0.11] via-[#18171c] to-[#14171f]'
                    : 'border-white/[0.08] bg-[#14171f]/90 hover:border-white/20 hover:bg-[#181c26]'
                }`}
              >
                {/* Thin vertical left active indicator */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 left-0 w-[3px] transition ${
                    active ? 'bg-orange-500' : 'bg-transparent'
                  }`}
                />

                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active
                          ? 'text-orange-400'
                          : 'text-slate-400 group-hover:text-slate-200'
                      }`}
                    />
                    <h4 className="font-display text-[17px] font-bold uppercase tracking-wide text-white">
                      {card.title}
                    </h4>
                  </div>
                  <span
                    className={`font-display shrink-0 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest ${
                      active
                        ? 'bg-orange-500/20 text-orange-300 ring-1 ring-orange-500/40'
                        : 'bg-white/[0.06] text-slate-400'
                    }`}
                  >
                    {card.badge}
                  </span>
                </div>

                <p className="mt-1 text-[11px] leading-snug text-slate-400">
                  {card.desc}
                </p>

                {/* Sole live /api/stats display in the Lobby */}
                {card.id === 'online' && (
                  <div
                    data-testid="mode-card-online-stats"
                    data-connected-sockets={serverStats?.connectedSockets ?? ''}
                    data-active-rooms={serverStats?.activeRooms ?? ''}
                    data-waiting-rooms={serverStats?.waitingRooms ?? ''}
                    data-public-waiting-rooms={
                      serverStats?.publicWaitingRooms ?? ''
                    }
                    data-playing-rooms={serverStats?.playingRooms ?? ''}
                    data-players-in-rooms={serverStats?.playersInRooms ?? ''}
                    className="mt-auto flex items-center gap-1.5 border-t border-white/[0.06] pt-1.5 text-[11px] font-medium"
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        statsDisplay.hasOpenTables
                          ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                          : serverStats
                            ? 'bg-emerald-400/75'
                            : serverStatsStatus === 'waking' ||
                                serverStatsStatus === 'loading'
                              ? 'animate-pulse bg-amber-400'
                              : 'bg-slate-500'
                      }`}
                    />
                    <span
                      className={
                        statsDisplay.hasOpenTables
                          ? 'font-semibold text-emerald-300'
                          : serverStats
                            ? 'text-slate-300'
                            : serverStatsStatus === 'waking' ||
                                serverStatsStatus === 'loading'
                              ? 'text-amber-200/90'
                              : 'text-slate-500'
                      }
                    >
                      {statsDisplay.text}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </section>

        {/* 3. Mode-Specific Setup */}
        {lobbyMode === 'online' ? (
          <section
            data-testid="online-lobby-panel"
            className="rounded-md border border-white/[0.08] bg-[#14171f]/95 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3">
              <div className="flex items-center gap-2.5">
                <GlobeIcon className="h-5 w-5 text-orange-400" />
                <div>
                  <h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">
                    Online PvP — Servidor Autoritativo
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Baralhos embaralhados com RNG seguro no servidor, Fog of War
                    ativo e reconexão automática.
                  </p>
                </div>
              </div>
              <div
                data-testid="online-connection-badge"
                className={`inline-flex items-center gap-2 rounded border px-2.5 py-1 text-xs font-semibold ${connectionBadge.cls}`}
              >
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${connectionBadge.dot}`}
                />
                <span>Servidor: {connectionBadge.label}</span>
              </div>
            </div>

            {onlineStatus === 'offline' && (
              <div className="mt-3 rounded border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-100">
                <strong>Servidor offline:</strong> para jogar Online localmente,
                inicie com{' '}
                <code className="rounded bg-[#0d0f14] px-1.5 py-0.5 text-orange-300">
                  npm run dev:full
                </code>{' '}
                (ou{' '}
                <code className="rounded bg-[#0d0f14] px-1.5 py-0.5 text-orange-300">
                  npm start
                </code>
                ). Os modos <strong>VS BOT</strong> e{' '}
                <strong>LOCAL / SANDBOX</strong> funcionam 100% offline.
              </div>
            )}

            {onlineError && (
              <div
                data-testid="online-error-banner"
                className="mt-3 flex items-center justify-between gap-2 rounded border border-rose-500/45 bg-rose-950/45 px-3 py-2 text-xs text-rose-200"
              >
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangleIcon className="h-4 w-4 shrink-0 text-rose-400" />
                  <span>{onlineError}</span>
                </span>
                <button
                  type="button"
                  onClick={clearOnlineError}
                  className="rounded bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold hover:bg-rose-500/30"
                >
                  OK
                </button>
              </div>
            )}

            {onlineWaitingForOpponent && onlineRoomCode ? (
              <div
                data-testid="waiting-room-panel"
                className="mt-4 flex flex-col items-center rounded border border-orange-500/35 bg-[#0d0f14] p-5 text-center"
              >
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <span
                    data-testid="waiting-room-visibility-badge"
                    className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                      onlineRoomIsPublic
                        ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                        : 'border-slate-600 bg-slate-800/80 text-slate-300'
                    }`}
                  >
                    {onlineRoomIsPublic ? (
                      <GlobeIcon className="h-3 w-3" />
                    ) : (
                      <LockIcon className="h-3 w-3" />
                    )}
                    <span>{onlineRoomIsPublic ? 'PÚBLICA' : 'PRIVADA'}</span>
                  </span>
                  {onlineRoomTag && onlineRoomIsPublic && (
                    <span className="rounded border border-white/10 bg-[#14171f] px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                      {onlineRoomTag}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 rounded bg-orange-500/15 px-2.5 py-0.5 text-[11px] font-bold text-orange-300">
                    <span className="h-1.5 w-1.5 animate-ping rounded-full bg-orange-400" />
                    Aguardando oponente...
                  </span>
                </div>

                {onlineRoomIsPublic && onlineRoomName && (
                  <p className="mt-2 text-sm font-semibold text-white">
                    {onlineRoomName}
                  </p>
                )}

                <div className="mt-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">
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
                    className="inline-flex items-center gap-1.5 rounded border border-white/12 bg-[#14171f] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5"
                  >
                    {copiedCode ? (
                      <CheckIcon className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <CopyIcon className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>
                      {copiedCode ? 'Código Copiado' : 'Copiar Código'}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="copy-room-link-btn"
                    onClick={handleCopyRoomLink}
                    className="clip-slant-both inline-flex items-center gap-1.5 bg-orange-500 px-5 py-2 text-xs font-extrabold text-slate-950 hover:bg-orange-400"
                  >
                    {copiedLink ? (
                      <CheckIcon className="h-3.5 w-3.5" />
                    ) : (
                      <LinkIcon className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedLink ? 'Link Copiado' : 'Copiar Link'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="cancel-room-btn"
                    onClick={cancelOnlineRoom}
                    className="rounded border border-rose-500/40 bg-rose-500/12 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
                  >
                    Cancelar sala
                  </button>
                </div>

                <p className="mt-3 text-xs text-slate-400">
                  {onlineRoomIsPublic
                    ? 'Sua mesa já está visível na lista pública do Lobby. Você também pode enviar o link direto: '
                    : 'Compartilhe o link privado: '}
                  <code className="rounded bg-[#14171f] px-1.5 py-0.5 text-orange-300">
                    {window.location.origin}/?room={onlineRoomCode}
                  </code>
                </p>
              </div>
            ) : (
              <>
                <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
                  {/* Left: Create Room (Public/Private) + Private Code Join */}
                  <div className="flex flex-col gap-3">
                    <div className="space-y-2.5 rounded border border-white/[0.08] bg-[#0d0f14] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-xs font-bold uppercase tracking-wider text-white">
                          Criar Sala
                        </span>
                        {/* Public / Private toggle */}
                        <div className="inline-flex rounded border border-white/10 bg-[#14171f] p-0.5">
                          <button
                            type="button"
                            data-testid="room-visibility-public-btn"
                            onClick={() => setRoomIsPublic(true)}
                            className={`inline-flex items-center gap-1 rounded-sm px-2.5 py-1 text-[11px] font-semibold transition ${
                              roomIsPublic
                                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/45'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <GlobeIcon className="h-3 w-3" />
                            <span>Pública</span>
                          </button>
                          <button
                            type="button"
                            data-testid="room-visibility-private-btn"
                            onClick={() => setRoomIsPublic(false)}
                            className={`inline-flex items-center gap-1 rounded-sm px-2.5 py-1 text-[11px] font-semibold transition ${
                              !roomIsPublic
                                ? 'bg-orange-500/20 text-orange-300 ring-1 ring-orange-500/45'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <LockIcon className="h-3 w-3" />
                            <span>Privada</span>
                          </button>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-400">
                        {roomIsPublic
                          ? 'Pública aparece na lista do Lobby para entrada em 1 clique.'
                          : 'Privada exige código de 6 caracteres ou link de convite.'}
                      </p>

                      <div className="grid gap-2 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Seu apelido
                          </label>
                          <input
                            type="text"
                            data-testid="online-nickname-input"
                            value={nickname}
                            onChange={(e) => handleSaveNickname(e.target.value)}
                            placeholder="Ex: Hinata#10"
                            maxLength={24}
                            className="w-full rounded border border-white/12 bg-[#14171f] px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-orange-500 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Nome da sala (opcional)
                          </label>
                          <input
                            type="text"
                            data-testid="online-room-name-input"
                            value={roomNameInput}
                            onChange={(e) => setRoomNameInput(e.target.value)}
                            placeholder="Duelo casual"
                            maxLength={32}
                            className="w-full rounded border border-white/12 bg-[#14171f] px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-orange-500 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Etiqueta
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {PUBLIC_ROOM_TAGS.map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              data-testid={`online-room-tag-${tag}`}
                              onClick={() => setRoomTag(tag)}
                              className={`rounded border px-2.5 py-1 text-[11px] font-semibold transition ${
                                roomTag === tag
                                  ? 'border-orange-500/60 bg-orange-500/18 text-orange-200'
                                  : 'border-white/10 bg-[#14171f] text-slate-400 hover:border-white/20 hover:text-slate-200'
                              }`}
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        data-testid="create-room-btn"
                        disabled={!p1Validation.isValid}
                        onClick={() =>
                          createOnlineRoom(nickname, p1Deck.id, {
                            isPublic: roomIsPublic,
                            roomName: roomNameInput.trim() || undefined,
                            tag: roomTag,
                          })
                        }
                        className="clip-slant-both font-display inline-flex w-full items-center justify-center gap-1.5 bg-orange-500 px-4 py-2 text-base font-extrabold uppercase italic tracking-wider text-slate-950 transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <PlusIcon className="h-4 w-4" />
                        <span>
                          {roomIsPublic
                            ? 'Criar Mesa Pública'
                            : 'Criar Sala Privada'}
                        </span>
                      </button>
                    </div>

                    {/* Private room code join */}
                    <div className="rounded border border-white/[0.08] bg-[#0d0f14] p-3">
                      <div className="mb-1.5 flex items-center gap-1.5">
                        <LockIcon className="h-3.5 w-3.5 text-slate-400" />
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                          Entrar por Código (Privada)
                        </label>
                      </div>
                      <div className="flex gap-2">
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
                          placeholder="EX: 7K4P2M"
                          maxLength={6}
                          className="min-w-0 flex-1 rounded border border-white/12 bg-[#14171f] px-3 py-1.5 font-mono text-xs uppercase tracking-widest text-white placeholder-slate-500 focus:border-orange-500 focus:outline-none"
                        />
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
                          className="clip-slant-both font-display inline-flex shrink-0 items-center gap-1 border border-emerald-500/45 bg-emerald-500/18 px-4 py-1.5 text-sm font-extrabold uppercase italic tracking-wider text-emerald-200 transition hover:bg-emerald-500/28 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <span>Entrar</span>
                          <ArrowRightIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Right: Live Open Public Tables List */}
                  <div
                    data-testid="public-rooms-panel"
                    className="flex flex-col rounded border border-white/[0.08] bg-[#0d0f14] p-3"
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/[0.07] pb-2">
                      <div className="flex items-center gap-2">
                        <GlobeIcon className="h-4 w-4 text-emerald-400" />
                        <h4 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                          Mesas Abertas
                        </h4>
                        <span
                          data-testid="public-rooms-count"
                          className="font-display rounded bg-white/[0.06] px-1.5 py-0.5 text-[11px] font-bold text-slate-300"
                        >
                          {publicRooms.length}
                        </span>
                      </div>
                      <button
                        type="button"
                        data-testid="refresh-public-rooms-btn"
                        onClick={refreshPublicRooms}
                        title="Atualizar lista de mesas abertas"
                        className="inline-flex items-center gap-1 rounded border border-white/10 bg-[#14171f] px-2 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-white/25 hover:text-white"
                      >
                        <RefreshCwIcon
                          className={`h-3 w-3 ${
                            publicRoomsStatus === 'loading'
                              ? 'animate-spin text-orange-400'
                              : ''
                          }`}
                        />
                        <span>Atualizar</span>
                      </button>
                    </div>

                    {publicRooms.length === 0 ? (
                      <div
                        data-testid="public-rooms-empty"
                        className="flex flex-1 flex-col items-center justify-center rounded border border-dashed border-white/[0.08] bg-[#14171f]/50 px-4 py-8 text-center"
                      >
                        <GlobeIcon className="h-6 w-6 text-slate-600" />
                        <p className="mt-2 text-xs text-slate-400">
                          Nenhuma mesa pública aberta — crie uma acima ou entre
                          por código.
                        </p>
                      </div>
                    ) : (
                      <div className="flex max-h-[268px] flex-col gap-2 overflow-y-auto pr-0.5">
                        {publicRooms.map((room) => (
                          <div
                            key={room.publicId}
                            data-testid="public-room-item"
                            data-public-id={room.publicId}
                            className="flex items-center justify-between gap-3 rounded border border-white/[0.08] bg-[#14171f] px-3 py-2.5 transition hover:border-white/20"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-bold text-white">
                                  {room.roomName}
                                </span>
                                <span className="rounded border border-orange-500/35 bg-orange-500/12 px-1.5 py-0.5 text-[10px] font-bold text-orange-200">
                                  {room.tag}
                                </span>
                                <span className="rounded border border-white/10 bg-[#0d0f14] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                                  {room.deckType === 'preset'
                                    ? 'Preset'
                                    : 'Custom'}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-2.5 text-[11px] text-slate-400">
                                <span className="truncate">
                                  Host:{' '}
                                  <strong className="font-semibold text-slate-200">
                                    {room.hostName}
                                  </strong>
                                </span>
                                <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-slate-500">
                                  <ClockIcon className="h-3 w-3" />
                                  {formatRelativeWaitTime(
                                    room.createdAt,
                                    clockNow
                                  )}
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              data-testid="join-public-room-btn"
                              disabled={!p1Validation.isValid}
                              onClick={() =>
                                joinPublicOnlineRoom(
                                  room.publicId,
                                  nickname,
                                  p1Deck.id
                                )
                              }
                              className="clip-slant-both font-display inline-flex shrink-0 items-center gap-1 bg-orange-500 px-3.5 py-1.5 text-sm font-extrabold uppercase italic tracking-wider text-slate-950 transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <span>Entrar</span>
                              <ArrowRightIcon className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {!p1Validation.isValid && (
                  <p className="mt-2.5 text-xs font-semibold text-rose-300">
                    Selecione um deck válido ({DECK_SIZE} cartas e máx. 8
                    Eventos) abaixo para criar ou entrar em uma sala.
                  </p>
                )}

                {p1ManualSkillCards.length > 0 && (
                  <div
                    data-testid="online-manual-skills-warning"
                    className="mt-2.5 rounded border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-xs text-amber-200"
                  >
                    <p className="flex items-center gap-1.5 font-bold text-amber-300">
                      <AlertTriangleIcon className="h-3.5 w-3.5" />
                      <span>
                        Deck contém {p1ManualSkillCards.length} carta(s) com
                        Skill Manual
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-amber-100/90">
                      No modo Online o ajuste manual fica desativado por
                      segurança:{' '}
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

                <div className="mt-3">
                  <DeckSelectorColumn
                    title="SEU DECK PARA PARTIDA ONLINE"
                    selectedDeckId={p1Deck.id}
                    onSelectDeck={setSelectedP1DeckId}
                    decks={decks}
                    cardMap={cardMap}
                    onEditDeck={openDeckInBuilder}
                    onCopyToBuilder={(deckId) => {
                      const copyId = duplicateDeck(deckId);
                      openDeckInBuilder(copyId);
                    }}
                    onCreateNewDeck={handleCreateNewDeck}
                    testIdPrefix="online-p1"
                  />
                </div>
              </>
            )}
          </section>
        ) : (
          <>
            {/* Two Aligned Deck Columns */}
            <section className="grid gap-2.5 lg:grid-cols-2">
              <DeckSelectorColumn
                title="SEU DECK (JOGADOR 1)"
                selectedDeckId={p1Deck.id}
                onSelectDeck={setSelectedP1DeckId}
                decks={decks}
                cardMap={cardMap}
                onEditDeck={openDeckInBuilder}
                onCopyToBuilder={(deckId) => {
                  const copyId = duplicateDeck(deckId);
                  openDeckInBuilder(copyId);
                }}
                onCreateNewDeck={handleCreateNewDeck}
                testIdPrefix="p1"
              />

              <DeckSelectorColumn
                title={
                  lobbyMode === 'vs-bot'
                    ? 'DECK DO BOT (OPONENTE)'
                    : 'DECK DO OPONENTE (JOGADOR 2)'
                }
                selectedDeckId={p2Deck.id}
                onSelectDeck={setSelectedP2DeckId}
                decks={decks}
                cardMap={cardMap}
                onEditDeck={openDeckInBuilder}
                onCopyToBuilder={(deckId) => {
                  const copyId = duplicateDeck(deckId);
                  openDeckInBuilder(copyId);
                }}
                onCreateNewDeck={handleCreateNewDeck}
                testIdPrefix="p2"
              />
            </section>

            {/* 4. Bottom Matchup VS Bar (above the fold at 1280x720) */}
            <section
              data-testid="lobby-matchup-bar"
              className="rounded-md border border-white/[0.08] bg-[#14171f]/95 px-4 py-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Left: Selected Duel Thumbnails + Exact School Kanji */}
                <div className="flex items-center gap-3">
                  <div>
                    <div className="font-display text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                      DUELO SELECIONADO
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div
                        style={{ borderColor: p1Theme.primary }}
                        className="h-8 w-6 overflow-hidden rounded border bg-[#0d0f14]"
                      >
                        {p1Display.coverImage && (
                          <img
                            src={p1Display.coverImage}
                            alt={p1Display.displayName}
                            className="h-full w-full object-cover object-top"
                          />
                        )}
                      </div>
                      <span
                        data-testid="duel-p1-kanji"
                        title={p1Display.displayName}
                        className="font-display text-[15px] font-bold tracking-wider text-white"
                      >
                        {p1Theme.shortKanji}
                      </span>

                      <span className="font-display px-0.5 text-sm font-extrabold italic text-orange-400">
                        VS
                      </span>

                      <div
                        style={{ borderColor: p2Theme.primary }}
                        className="h-8 w-6 overflow-hidden rounded border bg-[#0d0f14]"
                      >
                        {p2Display.coverImage && (
                          <img
                            src={p2Display.coverImage}
                            alt={p2Display.displayName}
                            className="h-full w-full object-cover object-top"
                          />
                        )}
                      </div>
                      <span
                        data-testid="duel-p2-kanji"
                        title={p2Display.displayName}
                        className="font-display text-[15px] font-bold tracking-wider text-white"
                      >
                        {p2Theme.shortKanji}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Center: Flat Segmented Controls + Discreet Lobby BGM Trigger */}
                <div className="flex flex-wrap items-end gap-3.5">
                  {lobbyMode === 'vs-bot' && (
                    <div>
                      <div className="font-display mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        DIFICULDADE DO BOT
                      </div>
                      <div className="inline-flex rounded border border-white/[0.1] bg-[#0d0f14] p-0.5">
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
                            className={`rounded-sm px-2.5 py-1 text-[11px] font-semibold transition ${
                              selectedBotDifficulty === diff.id
                                ? 'bg-orange-500/20 text-orange-300 ring-1 ring-orange-500/45'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {diff.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="font-display mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      PRIMEIRO SACADOR (SET 1)
                    </div>
                    <div className="inline-flex rounded border border-white/[0.1] bg-[#0d0f14] p-0.5">
                      {(
                        [
                          { id: 'p1', label: 'Jogador 1' },
                          {
                            id: 'p2',
                            label:
                              lobbyMode === 'vs-bot' ? 'Bot' : 'Jogador 2',
                          },
                          { id: 'random', label: 'Aleatório', icon: ShuffleIcon },
                        ] as {
                          id: PlayerId | 'random';
                          label: string;
                          icon?: ComponentType<SVGProps<SVGSVGElement>>;
                        }[]
                      ).map((opt) => {
                        const OptIcon = opt.icon;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setFirstServer(opt.id)}
                            className={`inline-flex items-center gap-1 rounded-sm px-2.5 py-1 text-[11px] font-semibold transition ${
                              firstServer === opt.id
                                ? 'bg-teal-500/20 text-teal-200 ring-1 ring-teal-500/45'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {OptIcon && <OptIcon className="h-3 w-3" />}
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="lobby-bgm-shortcut-btn"
                    data-bgm-trigger="true"
                    onClick={() => bgmEngine.togglePanel()}
                    className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      bgm.enabled && bgm.playing
                        ? 'border-orange-500/40 bg-orange-500/12 text-orange-200'
                        : 'border-white/[0.1] bg-[#0d0f14] text-slate-400 hover:border-white/25 hover:text-slate-200'
                    }`}
                  >
                    <HeadphonesIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="max-w-[140px] truncate">
                      {bgmShortcutLabel}
                    </span>
                  </button>
                </div>

                {/* Right: High-Contrast Slanted CTA */}
                <div className="flex flex-col items-end gap-1">
                  <button
                    type="button"
                    data-testid="start-match-btn"
                    disabled={!canStartLocalOrBot}
                    onClick={handleStartMatch}
                    className="clip-slant-both font-display inline-flex items-center gap-2 bg-orange-500 px-8 py-2 text-xl font-extrabold uppercase italic tracking-wider text-slate-950 transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span>JOGAR</span>
                    <ArrowRightIcon className="h-4 w-4 stroke-[2.5]" />
                  </button>
                  {!canStartLocalOrBot && (
                    <span
                      data-testid="invalid-deck-warning"
                      className="text-[10px] font-semibold text-rose-400"
                    >
                      Corrija o deck inválido ({DECK_SIZE} cartas · máx. 8
                      Eventos)
                    </span>
                  )}
                  {startError && (
                    <span className="text-[10px] font-semibold text-rose-400">
                      {startError}
                    </span>
                  )}
                </div>
              </div>
            </section>
          </>
        )}
      </div>

      <NewsModal
        open={newsModalOpen}
        news={news}
        onClose={() => setNewsModalOpen(false)}
        onExploreCards={(cardIds, label) => {
          openDatabaseWithCardIds(cardIds, label);
        }}
      />
    </div>
  );
}
