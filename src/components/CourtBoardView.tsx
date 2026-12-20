import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  computeLivePowers,
  getCardPlayability,
  getOpponent,
  getZoneGutsCards,
  hasAnyLegalPlay,
} from '../../shared/engine/rallyMachine.js';
import {
  getVisibleDeckCount,
  getVisibleHandCount,
  getVisibleScoreCount,
} from '../../shared/engine/sanitizeState.js';
import { useGameStore } from '../store/useGameStore';
import type { Card } from '../../shared/types/card.js';
import type { PowerStatKey } from '../../shared/types/effects.js';
import type {
  CardInstance,
  GutsZoneKey,
  PlayerId,
  PlayerState,
  RallyPhase,
} from '../../shared/types/game.js';
import {
  detectSchoolThemeFromPlayer,
  type SchoolTheme,
} from '../utils/schoolThemes';
import { AnimeCallout } from './AnimeCallout';
import { CardZoomSidebar } from './CardZoomSidebar';
import { SchoolEmblem } from './SchoolEmblem';
import { SelectionModal } from './SelectionModal';
import { SoundControl } from './SoundControl';
import { useGameAudio } from '../hooks/useGameAudio';

const RALLY_STEPS: { phase: RallyPhase; label: string }[] = [
  { phase: 'SERVE', label: 'SAQUE' },
  { phase: 'RECEIVE', label: 'RECEPÇÃO' },
  { phase: 'TOSS', label: 'LEVANTAMENTO' },
  { phase: 'ATTACK', label: 'ATAQUE' },
  { phase: 'BLOCK', label: 'BLOQUEIO' },
];

const PHASE_NAMES_PT: Record<RallyPhase, string> = {
  SETUP: 'Preparação',
  MULLIGAN: 'Mulligan',
  SERVE: 'Saque',
  DEFENSE_CHOICE: 'Escolha de Defesa',
  RECEIVE: 'Recepção',
  TOSS: 'Levantamento',
  ATTACK: 'Ataque',
  BLOCK: 'Bloqueio',
  INTERVAL: 'Intervalo',
  GAME_OVER: 'Fim de Jogo',
};

function VolleyballIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle
        cx="16"
        cy="16"
        r="14"
        fill="#fef3c7"
        stroke="#f97316"
        strokeWidth="2"
      />
      <path
        d="M4 13c7-3 17-3 24 0M9 4.5c3.5 7 3.5 16 0 23M23 4.5c-3.5 7-3.5 16 0 23"
        fill="none"
        stroke="#ea580c"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function CardBack({
  small = false,
  label,
}: {
  small?: boolean;
  label?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded border border-orange-500/45 bg-gradient-to-br from-[#2a1712] via-[#1c1215] to-[#0f1420] shadow-inner ${
        small ? 'h-11 w-8' : 'h-16 w-11'
      }`}
    >
      <span className={small ? 'text-[10px]' : 'text-sm'}>🏐</span>
      {label && (
        <span className="font-display mt-0.5 text-[9px] font-extrabold leading-none tracking-wider text-orange-300">
          {label}
        </span>
      )}
    </div>
  );
}

function getZoneStatLabel(zone: GutsZoneKey, card: Card): string {
  if (zone === 'serve') return `SRV ${card.stats.serve ?? '-'}`;
  if (zone === 'receive') return `RCV ${card.stats.receive ?? '-'}`;
  if (zone === 'toss') return `SET ${card.stats.toss ?? '-'}`;
  if (zone === 'attack') return `ATK ${card.stats.attack ?? '-'}`;
  return `BLK ${card.stats.block ?? '-'}`;
}

interface ZoneStackSlotProps {
  label: string;
  zoneKey: GutsZoneKey;
  stack: CardInstance[];
  isTarget: boolean;
  isActiveThisPhase?: boolean;
  awaitingNewCard?: boolean;
  playerName: string;
  theme: SchoolTheme;
  compact?: boolean;
  onHoverCard: (card: Card | null) => void;
  onZoomCard: (card: Card) => void;
  onOpenPile: (title: string, cards: CardInstance[]) => void;
}

function ZoneStackSlot({
  label,
  zoneKey,
  stack,
  isTarget,
  isActiveThisPhase = false,
  awaitingNewCard = false,
  playerName,
  theme,
  compact = false,
  onHoverCard,
  onZoomCard,
  onOpenPile,
}: ZoneStackSlotProps) {
  const top = stack.length > 0 ? stack[stack.length - 1] : null;
  const gutsCards = stack.length > 1 ? stack.slice(0, -1) : [];
  const gutsCount = gutsCards.length;

  const activeStyle: CSSProperties | undefined = isTarget
    ? ({
        borderColor: theme.primary,
        '--zone-glow-ring': theme.border,
        '--zone-glow-color': theme.glow,
        '--zone-glow-inset': theme.glowInset,
      } as CSSProperties)
    : undefined;

  return (
    <div
      data-testid={`court-zone-${zoneKey}`}
      style={activeStyle}
      className={`flex min-w-0 flex-col items-center justify-between rounded-lg border p-1.5 backdrop-blur-[2px] transition ${
        isTarget
          ? 'court-zone-active bg-black/45'
          : isActiveThisPhase
            ? 'border-violet-400/80 bg-violet-950/35 shadow-[0_0_14px_rgba(167,139,250,0.3)]'
            : 'border-white/12 bg-black/38 hover:border-white/25'
      }`}
    >
      {/* Zone Header + GUTS badge */}
      <div className="flex w-full items-center justify-between gap-1">
        <span
          style={isTarget ? { color: theme.primary } : undefined}
          className={`font-display truncate text-[11px] font-extrabold uppercase leading-none tracking-wider ${
            isTarget ? '' : 'text-slate-200/90'
          }`}
        >
          {label}
        </span>

        <button
          type="button"
          data-testid={`guts-badge-${zoneKey}`}
          onClick={() =>
            onOpenPile(
              `${playerName} — Guts em ${label} (${gutsCount})`,
              gutsCards
            )
          }
          title={
            gutsCount > 0
              ? `Ver ${gutsCount} carta(s) de Guts empilhada(s) em ${label}`
              : `Nenhum Guts empilhado em ${label}`
          }
          className={`font-display shrink-0 rounded px-1 py-0.5 text-[10px] font-extrabold leading-none tracking-wide transition ${
            gutsCount > 0
              ? 'cursor-pointer bg-orange-500/30 text-orange-200 ring-1 ring-orange-400/60 hover:bg-orange-500/45'
              : 'cursor-default bg-slate-900/85 text-slate-500'
          }`}
        >
          GUTS {gutsCount}
        </button>
      </div>

      {/* Stacked Card Visual */}
      {top ? (
        <div className="my-1 flex flex-col items-center">
          <div
            onMouseEnter={() => onHoverCard(top.card)}
            onContextMenu={(e) => {
              e.preventDefault();
              onZoomCard(top.card);
            }}
            className="relative cursor-pointer transition hover:scale-105"
          >
            {gutsCount >= 2 && (
              <div className="pointer-events-none absolute -bottom-1.5 left-1 right-1 h-full rounded border border-orange-500/45 bg-orange-950/75" />
            )}
            {gutsCount >= 1 && (
              <div className="pointer-events-none absolute -bottom-0.5 left-0.5 right-0.5 h-full rounded border border-orange-400/65 bg-slate-900" />
            )}
            <img
              src={top.card.localImage}
              alt={top.card.name}
              className={`relative rounded border object-cover shadow-lg transition ${
                isActiveThisPhase
                  ? 'border-violet-400'
                  : awaitingNewCard
                    ? 'border-slate-600/70 opacity-60'
                    : 'border-slate-500/80'
              } ${compact ? 'h-[66px] w-[47px]' : 'h-[78px] w-[56px]'}`}
            />
            {awaitingNewCard && (
              <span
                data-testid={`previous-rally-badge-${zoneKey}`}
                title="Personagem de rally anterior — vira Guts ao jogar uma nova carta nesta fase"
                className="font-display pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 bg-slate-950/90 py-0.5 text-center text-[8px] font-extrabold uppercase tracking-wider text-amber-300 ring-1 ring-amber-400/50"
              >
                RALLY ANT.
              </span>
            )}
          </div>

          <div
            className={`font-display mt-1 rounded bg-slate-950/90 px-1.5 py-0.5 text-[10px] font-extrabold leading-none tracking-wider ring-1 ring-white/10 ${
              awaitingNewCard ? 'text-slate-400' : 'text-orange-300'
            }`}
          >
            {getZoneStatLabel(zoneKey, top.card)}
          </div>
        </div>
      ) : (
        <div
          className={`my-1 flex items-center justify-center rounded border border-dashed text-[11px] ${
            isTarget
              ? 'border-white/35 text-white/60'
              : 'border-white/15 text-white/25'
          } ${compact ? 'h-[66px] w-[47px]' : 'h-[78px] w-[56px]'}`}
        >
          —
        </div>
      )}

      <span className="max-w-full truncate text-[9px] font-medium text-slate-300/80">
        {top ? top.card.name : ''}
      </span>
    </div>
  );
}

interface CourtHalfProps {
  player: PlayerState;
  theme: SchoolTheme;
  isTop: boolean;
  isActivePlayer: boolean;
  playedCharacterThisPhase: boolean;
  phase: RallyPhase;
  activeBlockSlots: number[];
  onHoverCard: (card: Card | null) => void;
  onZoomCard: (card: Card) => void;
  onOpenPile: (title: string, cards: CardInstance[]) => void;
}

function CourtHalf({
  player,
  theme,
  isTop,
  isActivePlayer,
  playedCharacterThisPhase,
  phase,
  activeBlockSlots,
  onHoverCard,
  onZoomCard,
  onOpenPile,
}: CourtHalfProps) {
  const mainZones: {
    key: 'serve' | 'receive' | 'toss' | 'attack';
    label: string;
  }[] = isTop
    ? [
        { key: 'attack', label: 'Ataque' },
        { key: 'toss', label: 'Set / Lev.' },
        { key: 'receive', label: 'Recepção' },
        { key: 'serve', label: 'Saque' },
      ]
    : [
        { key: 'serve', label: 'Saque' },
        { key: 'receive', label: 'Recepção' },
        { key: 'toss', label: 'Set / Lev.' },
        { key: 'attack', label: 'Ataque' },
      ];

  const isPhaseTarget = (zone: GutsZoneKey): boolean => {
    if (!isActivePlayer) return false;
    if (phase === 'SERVE' && zone === 'serve') return true;
    if (phase === 'RECEIVE' && zone === 'receive') return true;
    if (phase === 'TOSS' && zone === 'toss') return true;
    if (phase === 'ATTACK' && zone === 'attack') return true;
    if (
      phase === 'BLOCK' &&
      (zone === 'block0' || zone === 'block1' || zone === 'block2')
    ) {
      return true;
    }
    return false;
  };

  const totalCourtGuts =
    getZoneGutsCards(player.court, 'serve').length +
    getZoneGutsCards(player.court, 'receive').length +
    getZoneGutsCards(player.court, 'toss').length +
    getZoneGutsCards(player.court, 'attack').length +
    getZoneGutsCards(player.court, 'block0').length +
    getZoneGutsCards(player.court, 'block1').length +
    getZoneGutsCards(player.court, 'block2').length;

  const blockSlotDefs: {
    key: 'block0' | 'block1' | 'block2';
    idx: number;
    label: string;
  }[] = [
    { key: 'block0', idx: 0, label: 'Blk Centro' },
    { key: 'block1', idx: 1, label: 'Blk Lat. 1' },
    { key: 'block2', idx: 2, label: 'Blk Lat. 2' },
  ];

  const visibleHandCount = getVisibleHandCount(player);
  const visibleDeckCount = getVisibleDeckCount(player);
  const visibleScoreCount = getVisibleScoreCount(player);

  const blockCluster = (
    <div className="grid grid-cols-3 gap-1">
      {blockSlotDefs.map((slot) => (
        <ZoneStackSlot
          key={slot.key}
          label={slot.label}
          zoneKey={slot.key}
          stack={player.court.block[slot.idx]}
          isTarget={
            isPhaseTarget(slot.key) && !activeBlockSlots.includes(slot.idx)
          }
          isActiveThisPhase={
            isActivePlayer &&
            phase === 'BLOCK' &&
            activeBlockSlots.includes(slot.idx)
          }
          playerName={player.name}
          theme={theme}
          compact
          onHoverCard={onHoverCard}
          onZoomCard={onZoomCard}
          onOpenPile={onOpenPile}
        />
      ))}
    </div>
  );

  return (
    <div className="relative px-2 py-1.5">
      {/* Compact corner micro-telemetry strip (Hand & total Guts) */}
      <div className="mb-1 flex items-center justify-between px-0.5 text-[10px] text-slate-300/85">
        <div className="flex items-center gap-2">
          <span
            style={{
              backgroundColor: isActivePlayer ? theme.primary : '#475569',
            }}
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              isActivePlayer ? 'animate-pulse' : ''
            }`}
          />
          <span className="font-semibold text-white/90">{player.name}</span>
          {player.isBot && (
            <span className="rounded bg-violet-500/25 px-1.5 py-0.2 font-bold text-violet-200">
              BOT
            </span>
          )}
          {player.connected === false && (
            <span className="rounded bg-rose-500/25 px-1.5 py-0.2 font-bold text-rose-200">
              OFFLINE
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span>
            Mão: <strong className="text-white">{visibleHandCount}</strong>
          </span>
          <span>
            Guts em Quadra:{' '}
            <strong className="text-orange-300">{totalCourtGuts}</strong>
          </span>
        </div>
      </div>

      {/* Main Court Row: Left (Score + Event) | Center (Main Zones + 3 Blockers) | Right (Deck + Drop) */}
      <div className="grid grid-cols-1 gap-1.5 xl:grid-cols-[96px_1fr_96px]">
        {/* Left Utilities: Score Area + Event Area */}
        <div className="grid grid-cols-2 gap-1.5 xl:grid-cols-1">
          <div className="rounded-lg border border-white/12 bg-black/45 p-1.5 backdrop-blur-[2px]">
            <div className="font-display flex items-center justify-between text-[11px] font-extrabold uppercase leading-none tracking-wider text-amber-300">
              <span>Placar</span>
              <span>{visibleScoreCount}/2</span>
            </div>
            <div className="mt-1 flex items-center justify-center gap-1">
              {visibleScoreCount === 0 ? (
                <span className="font-display py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-rose-400">
                  Último Set!
                </span>
              ) : (
                Array.from({ length: visibleScoreCount }).map((_, idx) => (
                  <CardBack key={idx} small label="PTS" />
                ))
              )}
            </div>
          </div>

          <button
            type="button"
            data-testid={`event-area-${player.id}`}
            onClick={() =>
              onOpenPile(
                `${player.name} — Área de Eventos (${player.eventArea.length})`,
                player.eventArea
              )
            }
            className="rounded-lg border border-fuchsia-400/30 bg-black/45 p-1.5 text-left backdrop-blur-[2px] transition hover:border-fuchsia-400/75"
          >
            <div className="font-display flex items-center justify-between text-[11px] font-extrabold uppercase leading-none tracking-wider text-fuchsia-300">
              <span>EVENT</span>
              <span className="rounded bg-fuchsia-500/25 px-1 text-fuchsia-100">
                {player.eventArea.length}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-center">
              {player.eventArea.length > 0 ? (
                <img
                  src={
                    player.eventArea[player.eventArea.length - 1].card
                      .localImage
                  }
                  alt="Área de Eventos"
                  onMouseEnter={() =>
                    onHoverCard(
                      player.eventArea[player.eventArea.length - 1].card
                    )
                  }
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onZoomCard(
                      player.eventArea[player.eventArea.length - 1].card
                    );
                  }}
                  className="h-11 w-8 rounded border border-fuchsia-400/60 object-cover"
                />
              ) : (
                <span className="py-1.5 text-[10px] text-slate-500">Vazia</span>
              )}
            </div>
          </button>
        </div>

        {/* Center Court Tactical Grid */}
        <div
          className={`grid gap-1.5 ${
            isTop
              ? 'grid-cols-1 lg:grid-cols-[1.25fr_2fr]'
              : 'grid-cols-1 lg:grid-cols-[2fr_1.25fr]'
          }`}
        >
          {isTop && blockCluster}

          <div className="grid grid-cols-4 gap-1.5">
            {mainZones.map((z) => {
              const target = isPhaseTarget(z.key);
              return (
                <ZoneStackSlot
                  key={z.key}
                  label={z.label}
                  zoneKey={z.key}
                  stack={player.court[z.key]}
                  isTarget={target}
                  awaitingNewCard={target && !playedCharacterThisPhase}
                  playerName={player.name}
                  theme={theme}
                  onHoverCard={onHoverCard}
                  onZoomCard={onZoomCard}
                  onOpenPile={onOpenPile}
                />
              );
            })}
          </div>

          {!isTop && blockCluster}
        </div>

        {/* Right Utilities: Deck + Drop Area */}
        <div className="grid grid-cols-2 gap-1.5 xl:grid-cols-1">
          <div className="rounded-lg border border-white/12 bg-black/45 p-1.5 backdrop-blur-[2px]">
            <div className="font-display flex items-center justify-between text-[11px] font-extrabold uppercase leading-none tracking-wider text-sky-300">
              <span>Baralho</span>
              <span>{visibleDeckCount}</span>
            </div>
            <div className="mt-1 flex items-center justify-center">
              <CardBack small label={String(visibleDeckCount)} />
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onOpenPile(
                `${player.name} — Descarte (${player.dropArea.length})`,
                player.dropArea
              )
            }
            className="rounded-lg border border-white/12 bg-black/45 p-1.5 text-left backdrop-blur-[2px] transition hover:border-white/30"
          >
            <div className="font-display flex items-center justify-between text-[11px] font-extrabold uppercase leading-none tracking-wider text-slate-300">
              <span>Descarte</span>
              <span>{player.dropArea.length}</span>
            </div>
            <div className="mt-1 flex items-center justify-center">
              {player.dropArea.length > 0 ? (
                <img
                  src={
                    player.dropArea[player.dropArea.length - 1].card.localImage
                  }
                  alt="Descarte"
                  onMouseEnter={() =>
                    onHoverCard(
                      player.dropArea[player.dropArea.length - 1].card
                    )
                  }
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onZoomCard(
                      player.dropArea[player.dropArea.length - 1].card
                    );
                  }}
                  className="h-11 w-8 rounded border border-slate-600 object-cover opacity-90"
                />
              ) : (
                <span className="py-1.5 text-[10px] text-slate-500">Vazio</span>
              )}
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}

/** Stylized horizontal volleyball net divider with translucent mesh, white tape, and red/white antennas */
function VolleyballNetDivider() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative mx-1 my-0.5 h-8 select-none overflow-hidden"
    >
      <svg
        viewBox="0 0 1200 44"
        preserveAspectRatio="none"
        className="h-full w-full"
      >
        <defs>
          <pattern
            id="vballNetMesh"
            width="14"
            height="10"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 14 0 L 0 0 0 10"
              fill="none"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        {/* Net shadow on hardwood */}
        <rect x="28" y="34" width="1144" height="8" fill="rgba(0,0,0,0.45)" />
        {/* Mesh body */}
        <rect x="34" y="9" width="1132" height="27" fill="url(#vballNetMesh)" />
        {/* Crisp white top tape */}
        <rect x="32" y="6" width="1136" height="5" rx="1" fill="#f8fafc" />
        {/* Subtle bottom cable */}
        <line
          x1="32"
          y1="36"
          x2="1168"
          y2="36"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="1.5"
        />
        {/* Left net post */}
        <rect x="18" y="4" width="10" height="38" rx="2" fill="#1e3a8a" />
        <rect x="20" y="4" width="3" height="38" fill="#3b82f6" opacity="0.6" />
        {/* Right net post */}
        <rect x="1172" y="4" width="10" height="38" rx="2" fill="#1e3a8a" />
        <rect x="1174" y="4" width="3" height="38" fill="#3b82f6" opacity="0.6" />
        {/* Left red/white striped antenna */}
        <rect x="82" y="0" width="4" height="38" fill="#f8fafc" />
        <rect x="82" y="0" width="4" height="6" fill="#ef4444" />
        <rect x="82" y="12" width="4" height="6" fill="#ef4444" />
        <rect x="82" y="24" width="4" height="6" fill="#ef4444" />
        {/* Right red/white striped antenna */}
        <rect x="1114" y="0" width="4" height="38" fill="#f8fafc" />
        <rect x="1114" y="0" width="4" height="6" fill="#ef4444" />
        <rect x="1114" y="12" width="4" height="6" fill="#ef4444" />
        <rect x="1114" y="24" width="4" height="6" fill="#ef4444" />
      </svg>
    </div>
  );
}

export function CourtBoardView() {
  const game = useGameStore((s) => s.game);
  const decks = useGameStore((s) => s.decks);
  const selectedMode = useGameStore((s) => s.selectedMode);
  const selectedP1DeckId = useGameStore((s) => s.selectedP1DeckId);
  const selectedP2DeckId = useGameStore((s) => s.selectedP2DeckId);
  const showIntervalToast = useGameStore((s) => s.showIntervalToast);
  const onlineStatus = useGameStore((s) => s.onlineStatus);
  const onlineRoomCode = useGameStore((s) => s.onlineRoomCode);
  const onlineSeat = useGameStore((s) => s.onlineSeat);
  const onlineError = useGameStore((s) => s.onlineError);
  const opponentDisconnectedUntil = useGameStore(
    (s) => s.opponentDisconnectedUntil
  );

  const setHoveredCard = useGameStore((s) => s.setHoveredCard);
  const openZoomModal = useGameStore((s) => s.openZoomModal);
  const startNewMatch = useGameStore((s) => s.startNewMatch);
  const exitMatchToLobby = useGameStore((s) => s.exitMatchToLobby);
  const forfeitOnlineMatch = useGameStore((s) => s.forfeitOnlineMatch);
  const clearOnlineError = useGameStore((s) => s.clearOnlineError);
  const submitMulligan = useGameStore((s) => s.submitMulligan);
  const chooseDefense = useGameStore((s) => s.chooseDefense);
  const playCard = useGameStore((s) => s.playCard);
  const confirmPhase = useGameStore((s) => s.confirmPhase);
  const concedeActivePoint = useGameStore((s) => s.concedeActivePoint);
  const stepBot = useGameStore((s) => s.stepBot);
  const dismissIntervalToast = useGameStore((s) => s.dismissIntervalToast);
  const manualAdjustPower = useGameStore((s) => s.manualAdjustPower);
  const manualDrawCard = useGameStore((s) => s.manualDrawCard);
  const manualAddGutsToZone = useGameStore((s) => s.manualAddGutsToZone);
  const triggerManualPrompt = useGameStore((s) => s.triggerManualPrompt);

  const [mulliganSelected, setMulliganSelected] = useState<string[]>([]);
  const [mulliganPreviewCard, setMulliganPreviewCard] = useState<Card | null>(
    null
  );
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [forfeitConfirmOpen, setForfeitConfirmOpen] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualGutsZone, setManualGutsZone] = useState<GutsZoneKey>('attack');
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [draftMode, setDraftMode] = useState<'vs-bot' | 'local-2p'>(
    selectedMode === 'local-2p' ? 'local-2p' : 'vs-bot'
  );
  const [draftP1Deck, setDraftP1Deck] = useState(selectedP1DeckId);
  const [draftP2Deck, setDraftP2Deck] = useState(selectedP2DeckId);
  const [draftFirstServer, setDraftFirstServer] = useState<PlayerId>('p1');
  const [setupError, setSetupError] = useState<string | null>(null);
  const [disconnectCountdown, setDisconnectCountdown] = useState<number | null>(
    null
  );
  const [pileModal, setPileModal] = useState<{
    title: string;
    cards: CardInstance[];
  } | null>(null);

  // Short micro-shake state on heavy impact (Attack / Block / Point)
  const [impactShake, setImpactShake] = useState(false);
  const shakeTimerRef = useRef<number | null>(null);

  const triggerImpactShake = useCallback(() => {
    setImpactShake(false);
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
    }
    window.requestAnimationFrame(() => {
      setImpactShake(true);
      shakeTimerRef.current = window.setTimeout(() => {
        setImpactShake(false);
      }, 280);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
    };
  }, []);

  const audioPerspectiveSeat: PlayerId =
    game?.mode === 'online' ? (onlineSeat ?? 'p1') : 'p1';
  useGameAudio(game, audioPerspectiveSeat);

  useEffect(() => {
    setMulliganSelected([]);
    setMulliganPreviewCard(null);
  }, [game?.phase, game?.activePlayer, game?.setNumber]);

  // Countdown timer when online opponent disconnects
  useEffect(() => {
    if (!opponentDisconnectedUntil) {
      setDisconnectCountdown(null);
      return;
    }
    const tick = () => {
      const secs = Math.max(
        0,
        Math.ceil((opponentDisconnectedUntil - Date.now()) / 1000)
      );
      setDisconnectCountdown(secs);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [opponentDisconnectedUntil]);

  const isBotTurn =
    game !== null &&
    game.mode === 'vs-bot' &&
    game.phase !== 'GAME_OVER' &&
    game.phase !== 'SETUP' &&
    game.pendingPrompt === null &&
    ((game.phase === 'MULLIGAN' &&
      game.players.p1.mulliganDone &&
      !game.players.p2.mulliganDone &&
      game.players.p2.isBot) ||
      (game.phase !== 'MULLIGAN' && game.players[game.activePlayer].isBot));

  useEffect(() => {
    if (!isBotTurn) return;
    const timer = window.setTimeout(() => {
      stepBot();
    }, 650);
    return () => window.clearTimeout(timer);
  }, [isBotTurn, game, stepBot]);

  const powers = useMemo(
    () => (game ? computeLivePowers(game) : null),
    [game]
  );

  const isOnline = game?.mode === 'online';
  const bottomPlayerId: PlayerId = isOnline ? onlineSeat ?? 'p1' : 'p1';
  const topPlayerId: PlayerId = getOpponent(bottomPlayerId);

  const p1DeckName = useMemo(
    () => decks.find((d) => d.id === selectedP1DeckId)?.name,
    [decks, selectedP1DeckId]
  );
  const p2DeckName = useMemo(
    () => decks.find((d) => d.id === selectedP2DeckId)?.name,
    [decks, selectedP2DeckId]
  );

  const bottomTheme = useMemo(() => {
    if (!game) return detectSchoolThemeFromPlayer({} as PlayerState);
    const fallback = !isOnline
      ? bottomPlayerId === 'p1'
        ? p1DeckName
        : p2DeckName
      : undefined;
    return detectSchoolThemeFromPlayer(game.players[bottomPlayerId], fallback);
  }, [game, bottomPlayerId, isOnline, p1DeckName, p2DeckName]);

  const topTheme = useMemo(() => {
    if (!game) return detectSchoolThemeFromPlayer({} as PlayerState);
    const fallback = !isOnline
      ? topPlayerId === 'p1'
        ? p1DeckName
        : p2DeckName
      : undefined;
    return detectSchoolThemeFromPlayer(game.players[topPlayerId], fallback);
  }, [game, topPlayerId, isOnline, p1DeckName, p2DeckName]);

  const controlledPlayerId: PlayerId = !game
    ? 'p1'
    : game.mode === 'online'
      ? onlineSeat ?? 'p1'
      : game.mode === 'vs-bot'
        ? 'p1'
        : game.activePlayer;
  const controlledPlayer = game ? game.players[controlledPlayerId] : null;
  const canHumanInteract =
    game !== null &&
    controlledPlayer !== null &&
    game.phase !== 'MULLIGAN' &&
    game.phase !== 'GAME_OVER' &&
    game.pendingPrompt === null &&
    !game.opponentPendingPrompt &&
    game.activePlayer === controlledPlayerId &&
    !controlledPlayer.isBot;

  const activeHasLegalPlay = useMemo(
    () =>
      game && canHumanInteract
        ? hasAnyLegalPlay(game, controlledPlayerId)
        : true,
    [canHumanInteract, game, controlledPlayerId]
  );

  if (!game || !powers || !controlledPlayer) {
    return null;
  }

  const bottomPlayer = game.players[bottomPlayerId];
  const topPlayer = game.players[topPlayerId];
  const isMatchPoint =
    game.phase !== 'GAME_OVER' &&
    (bottomPlayer.setsWon === 2 || topPlayer.setsWon === 2);

  function handleRequestReturnToMenu() {
    if (!game || game.phase === 'GAME_OVER') {
      exitMatchToLobby();
      return;
    }
    setExitConfirmOpen(true);
  }

  function handleToggleMulliganCard(uid: string) {
    setMulliganSelected((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }

  function handleHandCardClick(inst: CardInstance, playable: boolean) {
    if (!playable || !canHumanInteract) return;
    playCard(controlledPlayerId, inst.uid);
  }

  function handleStartMatchSubmit() {
    setSetupError(null);
    const res = startNewMatch({
      mode: draftMode,
      p1DeckId: draftP1Deck,
      p2DeckId: draftP2Deck,
      firstServer: draftFirstServer,
    });
    if (!res.ok) {
      setSetupError(res.error ?? 'Não foi possível iniciar a partida.');
      return;
    }
    setSetupModalOpen(false);
  }

  const currentGame = game;
  const currentPowers = powers;

  function getConfirmButtonLabel(): string {
    if (currentGame.phase === 'SERVE')
      return `Enviar Saque (PODER ${currentPowers.servePower})`;
    if (currentGame.phase === 'RECEIVE') return `Confirmar Recepção → Set`;
    if (currentGame.phase === 'TOSS')
      return `Confirmar Lev. (SET ${currentPowers.tossPower}) → Ataque`;
    if (currentGame.phase === 'ATTACK')
      return `Enviar Ataque (OFENSIVA ${currentPowers.totalOffensePower})`;
    if (currentGame.phase === 'BLOCK') {
      const retVal = currentGame.modifiers.stuffedOverride ?? 0;
      return currentPowers.isStuffBlock
        ? `Confirmar Bloqueio! (Devolver ${retVal})`
        : `Bloqueio (${currentPowers.blockPower}/${currentPowers.incomingOffense})`;
    }
    return 'Continuar →';
  }

  function getHandStatPill(card: Card): string {
    if (card.cardType === 'Event') return 'EVENTO';
    if (currentGame.phase === 'SERVE') return `SRV ${card.stats.serve ?? '-'}`;
    if (currentGame.phase === 'RECEIVE') return `REC ${card.stats.receive ?? '-'}`;
    if (currentGame.phase === 'TOSS') return `SET ${card.stats.toss ?? '-'}`;
    if (currentGame.phase === 'ATTACK') return `ATQ ${card.stats.attack ?? '-'}`;
    if (currentGame.phase === 'BLOCK') return `BLK ${card.stats.block ?? '-'}`;
    return `ATQ ${card.stats.attack ?? '-'} · REC ${card.stats.receive ?? '-'}`;
  }

  const incomingLabel =
    game.incomingSource === 'SERVE'
      ? 'SAQUE'
      : game.incomingSource === 'BLOCK_STUFF'
        ? 'RETORNO BLK'
        : 'ATAQUE';

  const modeSubtitle =
    game.mode === 'online'
      ? `ONLINE PvP · SALA ${onlineRoomCode ?? ''}`
      : game.mode === 'vs-bot'
        ? `SOLO vs BOT (${game.botDifficulty === 'easy' ? 'FÁCIL' : 'NORMAL'})`
        : 'SANDBOX / LOCAL 2P';

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0a0f18] lg:flex-row">
      {/* MAIN COURT COLUMN */}
      <div
        className={`relative flex min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden bg-[#0a0f18] ${
          impactShake ? 'animate-micro-shake' : ''
        }`}
      >
        {/* 1. SINGLE INTEGRATED COMPACT MATCH HEADER (No double bar!) */}
        <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-slate-800/90 bg-[#0b101b] px-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-gradient-to-br from-orange-500 to-amber-500 text-xs shadow">
              🏐
            </span>
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="font-display text-base font-extrabold italic tracking-wider text-white">
                <span className="text-orange-500">VOBACA</span> SIM
              </span>
              <span className="hidden truncate text-[11px] text-slate-400 md:inline">
                · Simulador Haikyu!! Vobaca!! BREAK
              </span>
            </div>
            {isOnline && (
              <span
                className={`ml-1 rounded px-2 py-0.5 text-[10px] font-extrabold ${
                  onlineStatus === 'connected'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {onlineStatus === 'connected'
                  ? '● Conectado'
                  : onlineStatus === 'reconnecting'
                    ? '◌ Reconectando...'
                    : '● Offline'}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="return-to-menu-btn"
              onClick={handleRequestReturnToMenu}
              className="rounded-lg border border-slate-700/90 bg-slate-800/90 px-2.5 py-1 text-xs font-bold text-slate-200 transition hover:border-orange-500/60 hover:text-orange-300"
            >
              ← Menu Principal
            </button>

            <SoundControl testId="court-sound-btn" />

            {isOnline ? (
              game.phase !== 'GAME_OVER' && (
                <button
                  type="button"
                  data-testid="online-forfeit-btn"
                  onClick={() => setForfeitConfirmOpen(true)}
                  className="rounded-lg border border-rose-500/50 bg-rose-500/15 px-2.5 py-1 text-xs font-extrabold text-rose-200 transition hover:bg-rose-500/25"
                >
                  🏳 Desistir
                </button>
              )
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => startNewMatch()}
                  className="rounded-lg border border-slate-700/90 bg-slate-800/90 px-2.5 py-1 text-xs font-bold text-slate-200 transition hover:border-orange-500/60 hover:text-orange-300"
                >
                  ↻ Reiniciar
                </button>
                <button
                  type="button"
                  title="Configurar Partida / Modo"
                  aria-label="Configurar Partida / Modo"
                  onClick={() => {
                    setDraftMode(
                      game.mode === 'local-2p' ? 'local-2p' : 'vs-bot'
                    );
                    setDraftP1Deck(selectedP1DeckId);
                    setDraftP2Deck(selectedP2DeckId);
                    setSetupError(null);
                    setSetupModalOpen(true);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700/90 bg-slate-800/90 text-sm text-slate-300 transition hover:border-orange-500/60 hover:text-orange-300"
                >
                  ⚙
                </button>
              </>
            )}
          </div>
        </header>

        {/* 2. JAPANESE GYM FLIP SCOREBOARD */}
        <section
          data-testid="gym-scoreboard"
          className="relative grid shrink-0 grid-cols-1 border-b border-slate-800 bg-[#0b101b] sm:grid-cols-[1fr_216px_1fr]"
        >
          {/* LEFT BANNER: Bottom Player (Self / P1) */}
          <div
            style={{ background: bottomTheme.bannerGradientLeft }}
            className="relative flex items-center justify-between gap-2 overflow-hidden px-3 py-1.5"
          >
            <div className="bg-halftone pointer-events-none absolute inset-0 opacity-30" />
            <div className="relative flex min-w-0 items-center gap-2.5">
              <SchoolEmblem
                school={bottomTheme.key}
                className="h-9 w-9 shrink-0 drop-shadow-md"
              />
              <div className="min-w-0">
                <div className="font-display truncate text-xl font-extrabold leading-none tracking-wider text-white drop-shadow">
                  {bottomTheme.kanji}
                </div>
                <div className="truncate text-[10px] font-bold uppercase tracking-wider text-white/85">
                  {bottomPlayer.name}
                </div>
              </div>
            </div>

            {/* Official School Motto aligned toward center */}
            <div className="relative hidden shrink-0 flex-col items-end pr-2 text-right md:flex">
              <span className="font-display text-xl font-extrabold leading-none tracking-widest text-white drop-shadow">
                {bottomTheme.mottoJp}
              </span>
              <span className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-white/80">
                {bottomTheme.mottoPt}
              </span>
            </div>
          </div>

          {/* CENTER FLIP SCOREBOARD */}
          <div className="relative z-10 flex flex-col items-center justify-center border-x border-slate-700/80 bg-[#0e1524] px-2 py-1 shadow-[0_6px_20px_rgba(0,0,0,0.6)]">
            {/* Top row: Set win dots + SET X badge */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    style={
                      i < bottomPlayer.setsWon
                        ? {
                            backgroundColor: bottomTheme.primary,
                            boxShadow: `0 0 8px ${bottomTheme.glow}`,
                          }
                        : undefined
                    }
                    className={`h-2 w-2 rounded-full border ${
                      i < bottomPlayer.setsWon
                        ? 'border-white/70'
                        : 'border-slate-600 bg-slate-900'
                    }`}
                  />
                ))}
              </div>

              <span className="clip-slant-both font-display bg-gradient-to-r from-orange-500 to-amber-500 px-3 py-0.5 text-xs font-extrabold italic leading-none tracking-wider text-slate-950 shadow">
                SET {game.setNumber}
              </span>

              <div className="flex items-center gap-1">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    style={
                      i < topPlayer.setsWon
                        ? {
                            backgroundColor: topTheme.primary,
                            boxShadow: `0 0 8px ${topTheme.glow}`,
                          }
                        : undefined
                    }
                    className={`h-2 w-2 rounded-full border ${
                      i < topPlayer.setsWon
                        ? 'border-white/70'
                        : 'border-slate-600 bg-slate-900'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Center Flip Digits */}
            <div className="mt-1 flex items-center gap-2">
              <div className="flip-plate flex h-9 w-12 items-center justify-center rounded border border-slate-700/80">
                <span className="font-display text-3xl font-extrabold leading-none text-white">
                  {bottomPlayer.setsWon}
                </span>
              </div>
              <span className="font-display text-xl font-extrabold text-slate-400">
                :
              </span>
              <div className="flip-plate flex h-9 w-12 items-center justify-center rounded border border-slate-700/80">
                <span className="font-display text-3xl font-extrabold leading-none text-white">
                  {topPlayer.setsWon}
                </span>
              </div>
            </div>

            {/* Subtle Mode Subtitle (preserves exact "Set X" casing for E2E even with log collapsed!) */}
            <div className="mt-0.5 flex items-center gap-1.5 text-[9px] font-bold tracking-wider text-slate-400">
              <span>Set {game.setNumber}</span>
              <span>·</span>
              <span className="truncate">{modeSubtitle}</span>
              {isMatchPoint && (
                <span className="rounded bg-rose-500/25 px-1 text-[8px] font-black text-rose-300 ring-1 ring-rose-500/50">
                  MATCH POINT
                </span>
              )}
            </div>
          </div>

          {/* RIGHT BANNER: Top Player (Bot / Opponent) */}
          <div
            style={{ background: topTheme.bannerGradientRight }}
            className="relative flex items-center justify-between gap-2 overflow-hidden px-3 py-1.5"
          >
            <div className="bg-halftone pointer-events-none absolute inset-0 opacity-30" />
            {/* Official School Motto aligned toward center */}
            <div className="relative hidden shrink-0 flex-col items-start pl-2 text-left md:flex">
              <span className="font-display text-xl font-extrabold leading-none tracking-widest text-white drop-shadow">
                {topTheme.mottoJp}
              </span>
              <span className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-white/80">
                {topTheme.mottoPt}
              </span>
            </div>

            <div className="relative ml-auto flex min-w-0 items-center gap-2.5 text-right">
              <div className="min-w-0">
                <div className="font-display truncate text-xl font-extrabold leading-none tracking-wider text-white drop-shadow">
                  {topTheme.kanji}
                </div>
                <div className="truncate text-[10px] font-bold uppercase tracking-wider text-white/85">
                  {topPlayer.name}
                </div>
              </div>
              <SchoolEmblem
                school={topTheme.key}
                className="h-9 w-9 shrink-0 drop-shadow-md"
              />
            </div>
          </div>
        </section>

        {/* Inline Alerts (Online Error, Disconnect Grace, Interval Summary) */}
        <div className="px-2.5 pt-1.5">
          {onlineError && (
            <div
              data-testid="online-action-error"
              className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-rose-500/50 bg-rose-950/70 px-3 py-1.5 text-xs text-rose-100"
            >
              <span>⚠️ {onlineError}</span>
              <button
                type="button"
                onClick={clearOnlineError}
                className="rounded bg-rose-500/25 px-2 py-0.5 text-[11px] font-bold hover:bg-rose-500/40"
              >
                OK
              </button>
            </div>
          )}

          {isOnline &&
            disconnectCountdown !== null &&
            game.phase !== 'GAME_OVER' && (
              <div className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/50 bg-amber-950/50 px-3 py-1.5 text-xs text-amber-100">
                <span>
                  ⚠️ Oponente desconectou — aguardando reconexão (
                  <strong>{disconnectCountdown}s</strong> restantes antes de
                  vitória por W.O.).
                </span>
              </div>
            )}

          {showIntervalToast && game.lastInterval && (
            <div className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/45 bg-amber-950/40 px-3 py-1.5 text-xs text-amber-100">
              <div>
                <strong className="text-amber-300">
                  Set {game.lastInterval.setNumber} encerrado!
                </strong>{' '}
                {game.players[game.lastInterval.winner].name} venceu o set (
                {game.lastInterval.p1SetsWon}–{game.lastInterval.p2SetsWon}).{' '}
                {game.lastInterval.scoreCardTaken
                  ? `${game.players[game.lastInterval.loser].name} pegou 1 carta do Placar para a mão. `
                  : ''}
                Ambos compraram até 6 cartas.{' '}
                <strong>
                  {game.players[game.lastInterval.winner].name} saca no Set{' '}
                  {game.setNumber}!
                </strong>
              </div>
              <button
                type="button"
                onClick={dismissIntervalToast}
                className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200 hover:bg-amber-500/30"
              >
                OK
              </button>
            </div>
          )}
        </div>

        {/* 3. DARK HARDWOOD GYMNASIUM COURT + CENTRAL VOLLEYBALL NET */}
        <div className="bg-gym-wood relative mx-2.5 flex flex-1 flex-col justify-between overflow-hidden rounded-xl border border-amber-700/30 shadow-[inset_0_0_50px_rgba(0,0,0,0.65)]">
          {/* Painted white volleyball court perspective lines & 3m attack lines */}
          <svg
            viewBox="0 0 1200 560"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.18]"
          >
            {/* Outer court trapezoid boundary */}
            <polygon
              points="180,22 1020,22 1140,538 60,538"
              fill="none"
              stroke="#ffffff"
              strokeWidth="3"
            />
            {/* Top 3-meter attack line */}
            <line
              x1="145"
              y1="175"
              x2="1055"
              y2="175"
              stroke="#ffffff"
              strokeWidth="2.2"
            />
            {/* Center line under net */}
            <line
              x1="120"
              y1="280"
              x2="1080"
              y2="280"
              stroke="#ffffff"
              strokeWidth="2"
              strokeDasharray="10 8"
            />
            {/* Bottom 3-meter attack line */}
            <line
              x1="96"
              y1="385"
              x2="1104"
              y2="385"
              stroke="#ffffff"
              strokeWidth="2.2"
            />
          </svg>

          {/* TOP COURT HALF (Opponent / Bot) */}
          <div className="relative z-10">
            <CourtHalf
              player={topPlayer}
              theme={topTheme}
              isTop
              isActivePlayer={
                game.activePlayer === topPlayerId && game.phase !== 'MULLIGAN'
              }
              playedCharacterThisPhase={
                game.activePlayer === topPlayerId &&
                game.playedCharacterThisPhase
              }
              phase={game.phase}
              activeBlockSlots={
                game.activePlayer === topPlayerId
                  ? game.volley.activeBlockSlots
                  : []
              }
              onHoverCard={setHoveredCard}
              onZoomCard={openZoomModal}
              onOpenPile={(title, cards) => setPileModal({ title, cards })}
            />
          </div>

          {/* CENTER VOLLEYBALL NET + TILTED SPORT RALLY HUD */}
          <div className="relative z-10 px-1.5">
            <VolleyballNetDivider />

            <div className="rounded-xl border border-orange-500/35 bg-[#0c111d]/90 px-3 py-2 shadow-[0_8px_24px_rgba(0,0,0,0.65)] backdrop-blur-sm">
              {/* Row 1: Skewed Phase Stepper + Condensed Power Clash + Volleyball Turn Icon */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {RALLY_STEPS.map((step, i) => {
                    const isCurrent = game.phase === step.phase;
                    return (
                      <div key={step.phase} className="flex items-center gap-1">
                        <span
                          className={`clip-slant-both font-display px-2.5 py-0.5 text-xs font-extrabold italic tracking-wider transition ${
                            isCurrent
                              ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 shadow-[0_0_14px_rgba(249,115,22,0.55)]'
                              : 'bg-slate-800/90 text-slate-400'
                          }`}
                        >
                          {step.label}
                        </span>
                        {i < RALLY_STEPS.length - 1 && (
                          <span className="text-[10px] font-bold text-slate-600">
                            →
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Live Power Display + Turn Ball */}
                <div className="flex flex-wrap items-center gap-2">
                  {game.phase === 'SERVE' && (
                    <span className="clip-slant-both font-display border border-amber-500/45 bg-amber-500/15 px-3 py-0.5 text-sm font-extrabold italic tracking-wider text-amber-300">
                      PODER DO SAQUE: {powers.servePower}
                    </span>
                  )}

                  {game.phase === 'RECEIVE' && (
                    <div className="flex items-center gap-1.5">
                      <span className="clip-slant-both font-display bg-rose-500/20 px-2.5 py-0.5 text-sm font-extrabold italic tracking-wider text-rose-300">
                        {incomingLabel}: {powers.incomingOffense}
                      </span>
                      <span className="font-display text-xs font-bold italic text-slate-400">
                        VS
                      </span>
                      <span
                        className={`clip-slant-both font-display px-2.5 py-0.5 text-sm font-extrabold italic tracking-wider ${
                          powers.canConfirmPhase
                            ? 'bg-emerald-500/25 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        RECEPÇÃO: {powers.receivePower}{' '}
                        {powers.canConfirmPhase
                          ? '✓'
                          : `(${powers.receivePower}/${powers.incomingOffense})`}
                      </span>
                    </div>
                  )}

                  {game.phase === 'TOSS' && (
                    <span className="clip-slant-both font-display bg-sky-500/20 px-3 py-0.5 text-sm font-extrabold italic tracking-wider text-sky-300">
                      LEVANTAMENTO (SET): {powers.tossPower}
                    </span>
                  )}

                  {game.phase === 'ATTACK' && (
                    <span className="clip-slant-both font-display bg-rose-500/20 px-3 py-0.5 text-sm font-extrabold italic tracking-wider text-rose-300">
                      OFENSIVA: SET {powers.tossPower} + ATQ{' '}
                      {powers.attackPower} = {powers.totalOffensePower}
                      {game.pendingDebuffs[game.activePlayer].attackPenalty >
                        0 && (
                        <span className="ml-1 text-xs text-amber-300">
                          (-
                          {game.pendingDebuffs[game.activePlayer].attackPenalty}
                          )
                        </span>
                      )}
                    </span>
                  )}

                  {game.phase === 'DEFENSE_CHOICE' && (
                    <span className="clip-slant-both font-display bg-rose-500/20 px-3 py-0.5 text-sm font-extrabold italic tracking-wider text-rose-300">
                      ATAQUE: {powers.incomingOffense} — ESCOLHA RECEBER OU
                      BLOQUEAR!
                    </span>
                  )}

                  {game.phase === 'BLOCK' && (
                    <div className="flex items-center gap-1.5">
                      <span className="clip-slant-both font-display bg-rose-500/20 px-2.5 py-0.5 text-sm font-extrabold italic tracking-wider text-rose-300">
                        ATQ: {powers.incomingOffense}
                      </span>
                      <span className="font-display text-xs font-bold italic text-slate-400">
                        VS
                      </span>
                      <span
                        className={`clip-slant-both font-display px-2.5 py-0.5 text-sm font-extrabold italic tracking-wider ${
                          powers.isStuffBlock
                            ? 'bg-emerald-500/25 text-emerald-300'
                            : 'bg-violet-500/25 text-violet-200'
                        }`}
                      >
                        BLK: {powers.blockPower}
                        {powers.isStuffBlock
                          ? ` — FECHADO! (Devolve ${game.modifiers.stuffedOverride ?? 0})`
                          : ` (${powers.blockPower}/${powers.incomingOffense})`}
                      </span>
                    </div>
                  )}

                  <span
                    title={`Vez de ${game.players[game.activePlayer].name}`}
                    className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-500/15 ring-1 ring-orange-400/50"
                  >
                    <VolleyballIcon className="h-4 w-4" />
                  </span>
                </div>
              </div>

              {/* Row 2: Turn Prompt + High-Contrast Skewed Action Buttons */}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-1.5">
                <div className="text-xs text-slate-300">
                  {isBotTurn ? (
                    <span className="inline-flex items-center gap-2 font-semibold text-violet-300">
                      <span className="h-2 w-2 animate-ping rounded-full bg-violet-400" />
                      {game.players.p2.name} está jogando (
                      {PHASE_NAMES_PT[game.phase]})...
                    </span>
                  ) : game.pendingPrompt ? (
                    <span className="font-bold text-orange-300">
                      Fila de Efeitos Pausada — Resolva a escolha no modal...
                    </span>
                  ) : game.opponentPendingPrompt ? (
                    <span className="inline-flex items-center gap-2 font-semibold text-amber-300">
                      <span className="h-2 w-2 animate-ping rounded-full bg-amber-400" />
                      Aguardando o oponente resolver um efeito...
                    </span>
                  ) : isOnline &&
                    game.phase !== 'MULLIGAN' &&
                    game.phase !== 'GAME_OVER' &&
                    game.activePlayer !== bottomPlayerId ? (
                    <span className="inline-flex items-center gap-2 font-semibold text-sky-300">
                      <span className="h-2 w-2 animate-pulse rounded-full bg-sky-400" />
                      Aguardando jogada de {topPlayer.name} (
                      {PHASE_NAMES_PT[game.phase]})...
                    </span>
                  ) : game.phase === 'MULLIGAN' ? (
                    <span className="font-semibold text-amber-300">
                      Fase de Mulligan — Escolha cartas para devolver ou
                      mantenha sua mão inicial.
                    </span>
                  ) : game.phase === 'GAME_OVER' ? (
                    <span className="font-bold text-emerald-300">
                      Partida encerrada! Vencedor:{' '}
                      {game.winner ? game.players[game.winner].name : '—'}
                    </span>
                  ) : (
                    <span>
                      Vez de:{' '}
                      <strong className="text-orange-300">
                        {game.players[game.activePlayer].name}
                      </strong>
                      {' · '}
                      <span className="text-slate-300">
                        {!powers.canConfirmPhase &&
                        game.phase !== 'DEFENSE_CHOICE' &&
                        !hasAnyLegalPlay(game, game.activePlayer) ? (
                          <span className="font-semibold text-rose-300">
                            Sem carta jogável nesta fase — clique em Passar /
                            Conceder Ponto.
                          </span>
                        ) : (
                          <>
                            {game.phase === 'SERVE' &&
                              'Jogue um Character na área de Saque e envie o saque.'}
                            {game.phase === 'DEFENSE_CHOICE' &&
                              `Escolha RECEBER (compra 1 carta) ou BLOQUEAR (pula compra, precisa BLK ≥ ${powers.incomingOffense}).`}
                            {game.phase === 'RECEIVE' &&
                              `Jogue um Character para igualar Recepção ≥ ${powers.incomingOffense} (use Eventos/habilidades se precisar).`}
                            {game.phase === 'TOSS' &&
                              'Jogue um Levantador com nome diferente do Recebedor.'}
                            {game.phase === 'ATTACK' &&
                              'Jogue um Atacante com nome diferente do Levantador.'}
                            {game.phase === 'BLOCK' &&
                              `Jogue até ${powers.maxBlockersAllowed} Bloqueador(es) de nomes distintos para igualar BLK ≥ ${powers.incomingOffense}.`}
                          </>
                        )}
                      </span>
                    </span>
                  )}
                </div>

                {canHumanInteract && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Manual Fallback STRICTLY disabled & hidden in Online PvP! */}
                    {!isOnline && (
                      <button
                        type="button"
                        data-testid="manual-fallback-btn"
                        onClick={() => setManualModalOpen(true)}
                        title="Ajuste manual de poder, Guts por área ou efeitos não mapeados"
                        className={`clip-slant-both px-3 py-1 text-xs font-bold transition ${
                          game.lastUnmappedCard
                            ? 'animate-pulse bg-amber-500/30 text-amber-200'
                            : 'bg-slate-800/95 text-slate-200 hover:bg-slate-700 hover:text-amber-200'
                        }`}
                      >
                        ⚙ Ajuste Manual
                      </button>
                    )}

                    {game.phase === 'DEFENSE_CHOICE' ? (
                      <>
                        <button
                          type="button"
                          data-testid="choose-receive-btn"
                          onClick={() => chooseDefense('RECEIVE')}
                          className="clip-slant-both font-display bg-emerald-500 px-4 py-1 text-sm font-extrabold uppercase italic tracking-wider text-slate-950 shadow transition hover:bg-emerald-400"
                        >
                          🛡 Receber (Compra 1 carta)
                        </button>
                        <button
                          type="button"
                          data-testid="choose-block-btn"
                          onClick={() => chooseDefense('BLOCK')}
                          className="clip-slant-both font-display bg-violet-500 px-4 py-1 text-sm font-extrabold uppercase italic tracking-wider text-white shadow transition hover:bg-violet-400"
                        >
                          🧱 Bloquear (Pula compra)
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-testid="confirm-phase-btn"
                        disabled={!powers.canConfirmPhase}
                        onClick={confirmPhase}
                        className="clip-slant-both font-display bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-1 text-sm font-extrabold uppercase italic tracking-wider text-slate-950 shadow-[0_0_16px_rgba(249,115,22,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        {getConfirmButtonLabel()}
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="pass-concede-btn"
                      onClick={() =>
                        concedeActivePoint(
                          `passou / concedeu na fase de ${PHASE_NAMES_PT[game.phase]}`
                        )
                      }
                      className={`clip-slant-both font-display px-4 py-1 text-sm font-extrabold uppercase italic tracking-wider transition ${
                        !activeHasLegalPlay
                          ? 'animate-pulse bg-rose-600 text-white shadow-lg'
                          : 'bg-rose-700/85 text-rose-50 hover:bg-rose-600'
                      }`}
                    >
                      Passar / Conceder Ponto
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* BOTTOM COURT HALF (Self / P1) */}
          <div className="relative z-10">
            <CourtHalf
              player={bottomPlayer}
              theme={bottomTheme}
              isTop={false}
              isActivePlayer={
                game.activePlayer === bottomPlayerId &&
                game.phase !== 'MULLIGAN'
              }
              playedCharacterThisPhase={
                game.activePlayer === bottomPlayerId &&
                game.playedCharacterThisPhase
              }
              phase={game.phase}
              activeBlockSlots={
                game.activePlayer === bottomPlayerId
                  ? game.volley.activeBlockSlots
                  : []
              }
              onHoverCard={setHoveredCard}
              onZoomCard={openZoomModal}
              onOpenPile={(title, cards) => setPileModal({ title, cards })}
            />
          </div>
        </div>

        {/* 4. INTERACTIVE HAND TRAY */}
        <div className="shrink-0 px-2.5 pb-2 pt-1.5">
          <div className="rounded-xl border border-slate-800/90 bg-[#0d1320]/95 px-3 py-2 shadow-lg">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-extrabold uppercase tracking-wider text-white">
                  Mão de {controlledPlayer.name}
                </span>
                <span className="font-display rounded bg-slate-800 px-1.5 py-0.5 text-xs font-extrabold leading-none text-orange-300">
                  {controlledPlayer.hand.length}
                </span>
                {game.mode === 'local-2p' && (
                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                    Local 2P — Controlando Jogador Ativo
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[10px] font-semibold text-slate-400">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
                  Suficiente
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-amber-400" />
                  Bônus / Evento
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-sky-400" />
                  Ofensiva
                </span>
              </div>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1 pt-3">
              {controlledPlayer.hand.length === 0 ? (
                <div className="w-full py-5 text-center text-xs text-slate-500">
                  Mão vazia.
                </div>
              ) : (
                controlledPlayer.hand.map((inst) => {
                  const playInfo = getCardPlayability(
                    game,
                    controlledPlayerId,
                    inst
                  );
                  const isClickable = canHumanInteract && playInfo.playable;

                  let ringClass =
                    'border-slate-800 opacity-45 saturate-50 hover:opacity-80';
                  if (canHumanInteract && playInfo.playable) {
                    if (playInfo.hint === 'sufficient') {
                      ringClass =
                        'border-emerald-400 ring-2 ring-emerald-500/50 cursor-pointer hover:-translate-y-2.5 hover:scale-[1.06] hover:z-20 hover:shadow-[0_10px_24px_rgba(16,185,129,0.35)]';
                    } else if (
                      playInfo.hint === 'needs-boost' ||
                      playInfo.hint === 'event'
                    ) {
                      ringClass =
                        'border-amber-400 ring-2 ring-amber-500/45 cursor-pointer hover:-translate-y-2.5 hover:scale-[1.06] hover:z-20 hover:shadow-[0_10px_24px_rgba(245,158,11,0.35)]';
                    } else {
                      ringClass =
                        'border-sky-400 ring-2 ring-sky-500/45 cursor-pointer hover:-translate-y-2.5 hover:scale-[1.06] hover:z-20 hover:shadow-[0_10px_24px_rgba(56,189,248,0.35)]';
                    }
                  }

                  return (
                    <button
                      key={inst.uid}
                      type="button"
                      data-testid="hand-card"
                      data-card-id={inst.card.id}
                      title={playInfo.reason ?? inst.card.name}
                      onClick={() =>
                        handleHandCardClick(inst, playInfo.playable)
                      }
                      onMouseEnter={() => setHoveredCard(inst.card)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openZoomModal(inst.card);
                      }}
                      className={`relative flex w-[92px] shrink-0 flex-col overflow-hidden rounded-lg border bg-slate-950 text-left transition-transform duration-150 ${ringClass} ${
                        !isClickable ? 'cursor-default' : ''
                      }`}
                    >
                      {/* Clean unobstructed card artwork (divs[0]) */}
                      <div className="aspect-[63/88] w-full overflow-hidden bg-slate-950">
                        <img
                          src={inst.card.localImage}
                          alt={inst.card.name}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      {/* Dedicated tilted phase stat strip strictly BELOW the artwork (divs[1]) */}
                      <div
                        className={`font-display w-full border-t border-slate-800 px-1 py-1 text-center text-xs font-extrabold italic leading-none tracking-wider ${
                          inst.card.cardType === 'Event'
                            ? 'bg-fuchsia-950/95 text-fuchsia-200'
                            : playInfo.hint === 'sufficient'
                              ? 'bg-emerald-950/95 text-emerald-300'
                              : 'bg-slate-900 text-orange-300'
                        }`}
                      >
                        {getHandStatPill(inst.card)}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* ANIME IMPACT CALLOUTS OVERLAY (pointer-events-none, silent on mount/F5) */}
        <AnimeCallout game={game} onImpactShake={triggerImpactShake} />

        {/* MULLIGAN OVERLAY */}
        {game.phase === 'MULLIGAN' &&
          (() => {
            const mulliganActor: PlayerId = isOnline
              ? bottomPlayerId
              : game.activePlayer;
            const actorPlayer = game.players[mulliganActor];
            if (actorPlayer.isBot) return null;

            if (isOnline && actorPlayer.mulliganDone) {
              return (
                <div
                  data-testid="mulligan-waiting-modal"
                  className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
                >
                  <div className="w-full max-w-md rounded-2xl border border-orange-500/40 bg-slate-900 p-6 text-center shadow-2xl">
                    <div className="inline-flex items-center gap-2 rounded-full bg-orange-500/20 px-3 py-1 text-xs font-extrabold text-orange-300">
                      <span className="h-2 w-2 animate-ping rounded-full bg-orange-400" />
                      Mulligan confirmado!
                    </div>
                    <h3 className="font-display mt-3 text-xl font-extrabold uppercase tracking-wide text-white">
                      Aguardando {topPlayer.name} concluir o Mulligan...
                    </h3>
                  </div>
                </div>
              );
            }

            return (
              <div
                data-testid="mulligan-modal"
                className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
              >
                <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-y-auto rounded-2xl border border-orange-500/40 bg-[#0e1422] p-5 shadow-2xl">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="clip-slant-both font-display inline-block bg-orange-500 px-3 py-0.5 text-xs font-extrabold italic tracking-widest text-slate-950">
                        PREPARAÇÃO INICIAL — MULLIGAN
                      </span>
                      <h2 className="font-display mt-1.5 text-2xl font-extrabold uppercase tracking-wide text-white">
                        {actorPlayer.name} — Mão Inicial (6 Cartas)
                      </h2>
                      <p className="text-xs text-slate-400">
                        Clique nas cartas que deseja trocar. Passe o mouse para
                        ver o texto abaixo ou clique com o{' '}
                        <strong className="text-slate-200">
                          botão direito
                        </strong>{' '}
                        para ampliar a carta em tela cheia.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleRequestReturnToMenu}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-300 hover:bg-slate-700"
                    >
                      ← Voltar ao Menu
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
                    {actorPlayer.hand.map((inst) => {
                      const selected = mulliganSelected.includes(inst.uid);
                      return (
                        <button
                          key={inst.uid}
                          type="button"
                          data-testid="mulligan-card"
                          onClick={() => handleToggleMulliganCard(inst.uid)}
                          onMouseEnter={() => {
                            setHoveredCard(inst.card);
                            setMulliganPreviewCard(inst.card);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            openZoomModal(inst.card);
                          }}
                          className={`group relative flex flex-col overflow-hidden rounded-xl border bg-slate-950 text-left transition ${
                            selected
                              ? 'scale-95 border-rose-400 ring-2 ring-rose-500/60'
                              : 'border-slate-700 hover:-translate-y-1 hover:border-orange-400'
                          }`}
                        >
                          <div className="relative aspect-[63/88] w-full overflow-hidden">
                            <img
                              src={inst.card.localImage}
                              alt={inst.card.name}
                              className={`h-full w-full object-cover ${
                                selected ? 'opacity-45' : ''
                              }`}
                            />
                            {selected && (
                              <div className="absolute inset-0 flex items-center justify-center bg-rose-950/40">
                                <span className="clip-slant-both font-display bg-rose-600 px-2.5 py-0.5 text-xs font-extrabold italic tracking-wider text-white shadow">
                                  TROCAR
                                </span>
                              </div>
                            )}
                          </div>
                          <div className="font-display border-t border-slate-800 px-1.5 py-1 text-center text-[10px] font-bold tracking-wide text-slate-300">
                            {inst.card.cardType === 'Event'
                              ? 'EVENTO'
                              : `S${inst.card.stats.serve ?? '-'} R${inst.card.stats.receive ?? '-'} T${inst.card.stats.toss ?? '-'} A${inst.card.stats.attack ?? '-'} B${inst.card.stats.block ?? '-'}`}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Live Hover Preview Strip inside Mulligan Modal */}
                  <div
                    data-testid="mulligan-preview"
                    className="mt-4 rounded-xl border border-slate-800 bg-slate-950/80 p-3"
                  >
                    {mulliganPreviewCard ? (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                        <img
                          src={mulliganPreviewCard.localImage}
                          alt={mulliganPreviewCard.name}
                          onClick={() => openZoomModal(mulliganPreviewCard)}
                          className="h-28 w-20 shrink-0 cursor-pointer rounded-lg border border-slate-700 object-cover hover:border-orange-400"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-display text-lg font-extrabold text-white">
                                {mulliganPreviewCard.name}
                              </span>
                              <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-bold text-orange-300">
                                {mulliganPreviewCard.id}
                              </span>
                              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                                {mulliganPreviewCard.cardType}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => openZoomModal(mulliganPreviewCard)}
                              className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-orange-300 hover:bg-slate-700"
                            >
                              🔍 Ampliar
                            </button>
                          </div>
                          <div className="mt-1 flex flex-wrap gap-2 text-[11px] font-bold text-slate-300">
                            <span>
                              SRV: {mulliganPreviewCard.stats.serve ?? '-'}
                            </span>
                            <span>
                              RCV: {mulliganPreviewCard.stats.receive ?? '-'}
                            </span>
                            <span>
                              SET: {mulliganPreviewCard.stats.toss ?? '-'}
                            </span>
                            <span>
                              ATK: {mulliganPreviewCard.stats.attack ?? '-'}
                            </span>
                            <span>
                              BLK: {mulliganPreviewCard.stats.block ?? '-'}
                            </span>
                          </div>
                          <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-300">
                            {mulliganPreviewCard.skillText ||
                              'Sem texto de habilidade.'}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="py-3 text-center text-xs text-slate-500">
                        Passe o mouse sobre uma das 6 cartas acima para ver seus
                        stats e habilidade completa antes de decidir o Mulligan.
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => submitMulligan(mulliganActor, [])}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
                    >
                      Manter Todas as 6 Cartas
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        submitMulligan(mulliganActor, mulliganSelected)
                      }
                      className="clip-slant-both font-display bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-2 text-base font-extrabold uppercase italic tracking-wider text-slate-950 hover:brightness-110"
                    >
                      {mulliganSelected.length > 0
                        ? `Trocar ${mulliganSelected.length} Carta(s) e Iniciar`
                        : 'Confirmar Mão e Iniciar'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

        {/* GAME OVER OVERLAY */}
        {game.phase === 'GAME_OVER' && game.winner && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border border-orange-500/50 bg-[#0e1422] p-6 text-center shadow-2xl">
              <div className="text-4xl">🏆🏐</div>
              <h2 className="font-display mt-2 text-3xl font-extrabold uppercase italic tracking-wide text-white">
                {game.players[game.winner].name} Venceu!
              </h2>
              <p className="mt-1 text-sm text-slate-300">
                Placar Final:{' '}
                <strong className="text-orange-400">
                  {game.players.p1.setsWon}
                </strong>
                {' – '}
                <strong className="text-rose-400">
                  {game.players.p2.setsWon}
                </strong>
              </p>
              {game.lastInterval && (
                <p className="mt-2 text-xs text-slate-400">
                  Set {game.lastInterval.setNumber}:{' '}
                  {game.players[game.lastInterval.loser].name}{' '}
                  {game.lastInterval.reason}.
                </p>
              )}
              <div className="mt-5 flex justify-center gap-2">
                {!isOnline && (
                  <button
                    type="button"
                    onClick={() => startNewMatch()}
                    className="clip-slant-both font-display bg-orange-500 px-5 py-2 text-base font-extrabold uppercase italic tracking-wider text-slate-950 hover:bg-orange-400"
                  >
                    Revanche
                  </button>
                )}
                <button
                  type="button"
                  onClick={exitMatchToLobby}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
                >
                  Voltar ao Menu Principal
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ONLINE FORFEIT ("DESISTIR") CONFIRMATION MODAL */}
      {forfeitConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setForfeitConfirmOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-rose-500/40 bg-slate-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-xl font-extrabold uppercase text-white">
              Desistir da Partida Online?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Ao desistir, seu oponente vence a partida imediatamente por W.O.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setForfeitConfirmOpen(false)}
                className="rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-300 hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="confirm-forfeit-btn"
                onClick={() => {
                  setForfeitConfirmOpen(false);
                  forfeitOnlineMatch();
                }}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-rose-500"
              >
                Confirmar Desistência
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXIT TO MENU CONFIRMATION MODAL */}
      {exitConfirmOpen && (
        <div
          data-testid="exit-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setExitConfirmOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-xl font-extrabold uppercase text-white">
              Voltar ao Menu Principal?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              A partida atual será encerrada e você retornará ao Lobby para
              escolher outro modo ou deck.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExitConfirmOpen(false)}
                className="rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-300 hover:bg-slate-700"
              >
                Continuar Jogando
              </button>
              <button
                type="button"
                data-testid="confirm-exit-menu-btn"
                onClick={() => {
                  setExitConfirmOpen(false);
                  exitMatchToLobby();
                }}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-rose-500"
              >
                Sair para o Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RIGHT SIDEBAR: Expanded Card Inspector + Collapsed Battle Log Footer */}
      <CardZoomSidebar showLog />

      {/* AUTOMATIC EFFECT SELECTION MODAL */}
      <SelectionModal />

      {/* MANUAL FALLBACK MODAL */}
      {manualModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setManualModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-amber-500/40 bg-slate-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-xl font-extrabold uppercase text-white">
                  ⚙ Ajuste Manual de Poder & Efeitos
                </h3>
                <p className="text-xs text-slate-400">
                  Fallback manual para efeitos específicos — aplicado a{' '}
                  <strong className="text-orange-300">
                    {game.players[game.activePlayer].name}
                  </strong>
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700"
              >
                Fechar
              </button>
            </div>

            {game.lastUnmappedCard && (
              <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-950/30 p-2.5 text-xs text-amber-100">
                <div className="font-bold text-amber-300">
                  Última carta com texto específico:{' '}
                  {game.lastUnmappedCard.name}
                </div>
                <p className="mt-1 whitespace-pre-line text-[11px] opacity-90">
                  {game.lastUnmappedCard.skillText}
                </p>
              </div>
            )}

            <div className="mt-4">
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Modificadores de Poder (Fase Atual)
              </div>
              <div className="grid grid-cols-5 gap-1.5 text-center text-xs">
                {(
                  [
                    {
                      key: 'serve',
                      label: 'SRV',
                      val: game.modifiers.serveBuff,
                    },
                    {
                      key: 'receive',
                      label: 'RCV',
                      val: game.modifiers.receiveBuff,
                    },
                    { key: 'toss', label: 'SET', val: game.modifiers.tossBuff },
                    {
                      key: 'attack',
                      label: 'ATK',
                      val: game.modifiers.attackBuff,
                    },
                    {
                      key: 'block',
                      label: 'BLK',
                      val: game.modifiers.blockBuff,
                    },
                  ] as { key: PowerStatKey; label: string; val: number }[]
                ).map((item) => (
                  <div
                    key={item.key}
                    className="rounded-lg border border-slate-800 bg-slate-950 p-2"
                  >
                    <div className="text-[10px] font-bold text-slate-400">
                      {item.label}
                    </div>
                    <div className="my-1 font-extrabold text-orange-400">
                      {item.val >= 0 ? `+${item.val}` : item.val}
                    </div>
                    <div className="flex justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => manualAdjustPower(item.key, -1)}
                        className="h-6 w-6 rounded bg-slate-800 font-bold text-slate-200 hover:bg-rose-600"
                      >
                        −
                      </button>
                      <button
                        type="button"
                        onClick={() => manualAdjustPower(item.key, 1)}
                        className="h-6 w-6 rounded bg-slate-800 font-bold text-slate-200 hover:bg-emerald-600"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Guts por Área (Empilhar abaixo do Character)
              </div>
              <div className="flex gap-2">
                <select
                  value={manualGutsZone}
                  onChange={(e) =>
                    setManualGutsZone(e.target.value as GutsZoneKey)
                  }
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="serve">Área de Saque</option>
                  <option value="receive">Área de Recepção</option>
                  <option value="toss">Área de Levantamento (Set)</option>
                  <option value="attack">Área de Ataque</option>
                  <option value="block0">Bloqueio Central</option>
                </select>
                <button
                  type="button"
                  onClick={() => manualAddGutsToZone(manualGutsZone)}
                  className="rounded-lg border border-orange-500/40 bg-orange-500/15 px-3 py-1.5 text-xs font-bold text-orange-200 hover:bg-orange-500/25"
                >
                  +1 Guts (Topo Baralho)
                </button>
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Ações Manuais de Zonas & Baralho
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => manualDrawCard(1)}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 font-bold text-slate-200 hover:bg-slate-700"
                >
                  + Comprar 1 Carta
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualModalOpen(false);
                    triggerManualPrompt('hand-to-guts', {
                      targetZone: manualGutsZone,
                    });
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 font-bold text-orange-300 hover:bg-slate-700"
                >
                  Mão → Guts da Área
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualModalOpen(false);
                    triggerManualPrompt('search-top', {
                      filterSchool: 'Karasuno',
                    });
                  }}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 font-bold text-emerald-200 hover:bg-emerald-500/25"
                >
                  🔍 Buscar Topo 3 (Karasuno)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualModalOpen(false);
                    triggerManualPrompt('search-top');
                  }}
                  className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 font-bold text-sky-200 hover:bg-sky-500/25"
                >
                  🔍 Buscar Topo 3 (Livre)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualModalOpen(false);
                    triggerManualPrompt('hand-to-drop');
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 font-bold text-slate-200 hover:bg-slate-700"
                >
                  Descartar da Mão
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualModalOpen(false);
                    triggerManualPrompt('drop-to-hand');
                  }}
                  className="rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-2 font-bold text-violet-200 hover:bg-violet-500/25"
                >
                  Descarte → Mão
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualModalOpen(false);
                    triggerManualPrompt('event-to-hand');
                  }}
                  className="col-span-2 rounded-lg border border-fuchsia-500/40 bg-fuchsia-500/15 px-3 py-2 font-bold text-fuchsia-200 hover:bg-fuchsia-500/25"
                >
                  Recuperar da Área de Eventos → Mão
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MATCH SETUP MODAL */}
      {setupModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setSetupModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-xl font-extrabold uppercase text-white">
              Configurar Nova Partida
            </h3>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-bold text-slate-400">
                  Modo de Jogo
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDraftMode('vs-bot')}
                    className={`rounded-lg border py-2 font-bold ${
                      draftMode === 'vs-bot'
                        ? 'border-orange-500 bg-orange-500/20 text-orange-300'
                        : 'border-slate-700 bg-slate-950 text-slate-400'
                    }`}
                  >
                    Solo vs Bot
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftMode('local-2p')}
                    className={`rounded-lg border py-2 font-bold ${
                      draftMode === 'local-2p'
                        ? 'border-orange-500 bg-orange-500/20 text-orange-300'
                        : 'border-slate-700 bg-slate-950 text-slate-400'
                    }`}
                  >
                    Local 2P (2 Lados)
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-bold text-slate-400">
                  Deck do Jogador 1
                </label>
                <select
                  value={draftP1Deck}
                  onChange={(e) => setDraftP1Deck(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.isPrebuilt ? '★ ' : ''}
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-bold text-slate-400">
                  {draftMode === 'vs-bot' ? 'Deck do Bot' : 'Deck do Jogador 2'}
                </label>
                <select
                  value={draftP2Deck}
                  onChange={(e) => setDraftP2Deck(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.isPrebuilt ? '★ ' : ''}
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-bold text-slate-400">
                  Primeiro Sacador (Set 1)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDraftFirstServer('p1')}
                    className={`rounded-lg border py-1.5 font-bold ${
                      draftFirstServer === 'p1'
                        ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                        : 'border-slate-700 bg-slate-950 text-slate-400'
                    }`}
                  >
                    Jogador 1 Saca
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftFirstServer('p2')}
                    className={`rounded-lg border py-1.5 font-bold ${
                      draftFirstServer === 'p2'
                        ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                        : 'border-slate-700 bg-slate-950 text-slate-400'
                    }`}
                  >
                    {draftMode === 'vs-bot' ? 'Bot Saca' : 'Jogador 2 Saca'}
                  </button>
                </div>
              </div>

              {setupError && (
                <div className="rounded-lg border border-rose-500/50 bg-rose-950/60 p-2 text-rose-200">
                  {setupError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSetupModalOpen(false)}
                  className="rounded-lg bg-slate-800 px-3 py-2 font-bold text-slate-300 hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleStartMatchSubmit}
                  className="clip-slant-both font-display bg-orange-500 px-4 py-2 text-sm font-extrabold uppercase italic tracking-wider text-slate-950 hover:bg-orange-400"
                >
                  Iniciar Partida
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PILE INSPECTOR MODAL (Drop / Event Area / Zone Guts) */}
      {pileModal && (
        <div
          data-testid="pile-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setPileModal(null)}
        >
          <div
            className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold uppercase tracking-wide text-white">
                {pileModal.title}
              </h3>
              <button
                type="button"
                onClick={() => setPileModal(null)}
                className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700"
              >
                Fechar
              </button>
            </div>
            {pileModal.cards.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Nenhuma carta nesta área no momento.
              </p>
            ) : (
              <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-6">
                {pileModal.cards.map((inst) => (
                  <div
                    key={inst.uid}
                    onMouseEnter={() => setHoveredCard(inst.card)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openZoomModal(inst.card);
                    }}
                    className="cursor-pointer overflow-hidden rounded-lg border border-slate-700 bg-slate-950 transition hover:border-orange-400"
                  >
                    <img
                      src={inst.card.localImage}
                      alt={inst.card.name}
                      className="aspect-[63/88] w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
