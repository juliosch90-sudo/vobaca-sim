import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Flag,
  Layers,
  RotateCcw,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Trophy,
  ZoomIn,
} from 'lucide-react';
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
import { getNetClashDisplay } from '../utils/courtDisplay';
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

/** Crisp white/blue/yellow Mikasa-style volleyball inline SVG (zero Unicode emojis) */
function VolleyballSvg({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
      <circle cx="18" cy="18" r="16" fill="#f8fafc" />
      <path
        d="M5 12.5A15.5 15.5 0 0 1 28.5 7.5C23 11 19 15 17 18c-4-1.5-8.5-3.2-12-5.5Z"
        fill="#2563eb"
      />
      <path
        d="M29.8 9.2A15.5 15.5 0 0 1 27 30.8c-2-5-4.5-9.5-9.5-12.5 3.6-3.8 7.6-6.8 12.3-9.1Z"
        fill="#facc15"
      />
      <path
        d="M4.2 14.5c4.5 2.4 9 4 13 5.2-1.8 4.4-2.5 9-1.8 13.8A15.5 15.5 0 0 1 4.2 14.5Z"
        fill="#facc15"
      />
      <circle
        cx="18"
        cy="18"
        r="15.5"
        fill="none"
        stroke="#0f172a"
        strokeWidth="1.6"
      />
      <path
        d="M4.6 13.4c5 2.6 9.5 4.2 13.4 5.2M18 18.6c-2.2 4.4-2.8 9.2-2.2 14.4M18 18.6c3.8-4 8-7.4 12.5-9.6"
        fill="none"
        stroke="#0f172a"
        strokeWidth="1.2"
      />
    </svg>
  );
}

function StackCountCardBack({
  count,
  tone = 'deck',
  testId,
}: {
  count: number;
  tone?: 'deck' | 'score';
  testId?: string;
}) {
  const isScore = tone === 'score';
  return (
    <div
      data-testid={testId}
      className={`relative flex h-9 w-8 items-center justify-center rounded border shadow-inner 2xl:h-12 2xl:w-9 ${
        isScore
          ? 'border-amber-400/55 bg-gradient-to-br from-[#2b1d0d] via-[#1c140e] to-[#0f131c]'
          : 'border-sky-400/40 bg-gradient-to-br from-[#1b2234] via-[#131722] to-[#0c0f16]'
      }`}
    >
      {/* Subtle stacked depth edges */}
      {count > 1 && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -bottom-1 left-0.5 right-0.5 h-1 rounded-b border-x border-b ${
            isScore ? 'border-amber-500/40 bg-amber-950/70' : 'border-sky-400/30 bg-slate-900'
          }`}
        />
      )}
      <VolleyballSvg className="pointer-events-none h-5 w-5 opacity-20 2xl:h-6 2xl:w-6" />
      <span
        className={`font-display absolute rounded px-1.5 py-0.5 text-xl font-extrabold leading-none tracking-tight shadow-[0_2px_8px_rgba(0,0,0,0.85)] 2xl:text-2xl ${
          isScore
            ? count === 0
              ? 'bg-rose-950/90 text-rose-300 ring-1 ring-rose-500/50'
              : 'bg-[#0b0e14]/90 text-amber-300 ring-1 ring-amber-400/40'
            : 'bg-[#0b0e14]/90 text-white ring-1 ring-white/20'
        }`}
      >
        {count}
      </span>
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
  hasActiveBall?: boolean;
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
  hasActiveBall = false,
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
      className={`relative flex min-w-0 flex-col items-center justify-between rounded-lg border p-1.5 backdrop-blur-[2px] transition ${
        isTarget
          ? 'court-zone-active bg-black/45'
          : isActiveThisPhase
            ? 'border-violet-400/80 bg-violet-950/35 shadow-[0_0_14px_rgba(167,139,250,0.3)]'
            : 'border-white/12 bg-black/38 hover:border-white/25'
      }`}
    >
      {/* Inline SVG Volleyball Indicator on the active target slot */}
      {hasActiveBall && (
        <span
          data-testid="active-ball-indicator"
          data-ball-zone={zoneKey}
          title={`Bola ativa em ${label}`}
          className="pointer-events-none absolute -right-1.5 -top-1.5 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-[#0b0e14]/95 ring-1 ring-orange-400/80 shadow-[0_2px_10px_rgba(0,0,0,0.85)]"
        >
          <VolleyballSvg className="h-4 w-4" />
        </span>
      )}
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
              } ${compact ? 'h-[52px] w-[37px] 2xl:h-[66px] 2xl:w-[47px]' : 'h-[58px] w-[42px] 2xl:h-[78px] 2xl:w-[56px]'}`}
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
          className={`my-0.5 flex items-center justify-center rounded border border-dashed text-[11px] ${
            isTarget
              ? 'border-white/35 text-white/60'
              : 'border-white/15 text-white/25'
          } ${compact ? 'h-[52px] w-[37px] 2xl:h-[66px] 2xl:w-[47px]' : 'h-[58px] w-[42px] 2xl:h-[78px] 2xl:w-[56px]'}`}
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
  activeBallZone: GutsZoneKey | null;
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
  activeBallZone,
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
          hasActiveBall={activeBallZone === slot.key}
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

  const visualMiniCardCount = Math.min(visibleHandCount, 7);

  return (
    <div className="relative px-2 py-1">
      {/* High-visibility Hand & Guts telemetry strip */}
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 px-0.5 text-[10px] text-slate-300/90">
        <div className="flex items-center gap-2">
          <span
            style={{
              backgroundColor: isActivePlayer ? theme.primary : '#475569',
            }}
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              isActivePlayer ? 'animate-pulse' : ''
            }`}
          />
          <span className="font-semibold text-white/95">{player.name}</span>
          {player.isBot && (
            <span className="rounded bg-violet-500/25 px-1.5 py-0.5 text-[9px] font-bold text-violet-200">
              BOT
            </span>
          )}
          {player.connected === false && (
            <span className="rounded bg-rose-500/25 px-1.5 py-0.5 text-[9px] font-bold text-rose-200">
              OFFLINE
            </span>
          )}
        </div>

        <div
          data-testid={isTop ? 'opponent-hand-badge' : 'self-hand-badge'}
          className="flex items-center gap-2"
        >
          {isTop && (
            <div
              className="flex items-center gap-2 rounded border border-white/15 bg-[#0b0e14]/90 px-2 py-0.5 shadow"
              title={`Mão de ${player.name}: ${visibleHandCount} carta(s)`}
            >
              {visualMiniCardCount > 0 && (
                <div className="flex items-center" aria-hidden="true">
                  {Array.from({ length: visualMiniCardCount }).map((_, idx) => (
                    <span
                      key={idx}
                      className="-ml-1.5 inline-block h-4 w-3 rounded-[2px] border border-orange-400/65 bg-gradient-to-br from-[#2d1a14] to-[#111520] shadow first:ml-0"
                    />
                  ))}
                </div>
              )}
              <span className="font-display text-sm font-extrabold leading-none tracking-wider text-white">
                MÃO: {visibleHandCount}
              </span>
            </div>
          )}

          {!isTop && (
            <span className="font-display rounded border border-white/12 bg-[#0b0e14]/85 px-2 py-0.5 text-xs font-extrabold leading-none tracking-wider text-white">
              MÃO: {visibleHandCount}
            </span>
          )}

          <span
            data-testid={isTop ? 'opponent-guts-badge' : 'self-guts-badge'}
            className="font-display rounded border border-orange-500/40 bg-orange-500/15 px-2 py-0.5 text-xs font-extrabold leading-none tracking-wider text-orange-300"
          >
            GUTS: {totalCourtGuts}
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
              <span className="text-[10px] text-amber-200/80">
                {visibleScoreCount}/2
              </span>
            </div>
            <div className="mt-1 flex flex-col items-center justify-center">
              <StackCountCardBack
                count={visibleScoreCount}
                tone="score"
                testId={`score-count-${player.id}`}
              />
              {visibleScoreCount === 0 && (
                <span className="font-display mt-0.5 text-[9px] font-extrabold uppercase tracking-wider text-rose-400">
                  Último Set!
                </span>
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
                  hasActiveBall={activeBallZone === z.key}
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
              <span className="text-[10px] text-slate-400">DECK</span>
            </div>
            <div className="mt-1 flex items-center justify-center">
              <StackCountCardBack
                count={visibleDeckCount}
                tone="deck"
                testId={`deck-count-${player.id}`}
              />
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
      className="pointer-events-none relative mx-1 my-0 h-5 select-none overflow-hidden 2xl:my-0.5 2xl:h-7"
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

  const netClash = useMemo(
    () => (game && powers ? getNetClashDisplay(game, powers) : null),
    [game, powers]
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

  if (!game || !powers || !netClash || !controlledPlayer) {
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

  const modeSubtitle =
    game.mode === 'online'
      ? `ONLINE PvP · SALA ${onlineRoomCode ?? ''}`
      : game.mode === 'vs-bot'
        ? `SOLO vs BOT (${game.botDifficulty === 'easy' ? 'FÁCIL' : 'NORMAL'})`
        : 'SANDBOX / LOCAL 2P';

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden overflow-y-auto bg-[#0a0f18] lg:h-screen lg:flex-row lg:overflow-hidden">
      {/* MAIN COURT COLUMN */}
      <div
        className={`relative flex min-w-0 flex-1 flex-col overflow-x-hidden bg-[#0a0f18] lg:overflow-y-auto ${
          impactShake ? 'animate-micro-shake' : ''
        }`}
      >
        {/* 1. SINGLE INTEGRATED COMPACT MATCH HEADER (Zero emojis, thin lucide-react icons) */}
        <header className="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-white/[0.08] bg-[#0d1017] px-2.5 py-1 sm:h-11 sm:flex-nowrap sm:gap-2 sm:px-3 sm:py-0">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-orange-500/40 bg-orange-500/12">
              <VolleyballSvg className="h-4 w-4" />
            </span>
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="font-display text-base font-extrabold italic tracking-wider text-white">
                <span className="text-orange-500">VOBACA</span> SIM
              </span>
              <span className="hidden truncate text-[11px] text-slate-400 md:inline">
                · Haikyu!! Vobaca!! BREAK
              </span>
            </div>
            {isOnline && (
              <span
                className={`ml-1 inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10px] font-bold ${
                  onlineStatus === 'connected'
                    ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
                    : 'border-amber-500/35 bg-amber-500/12 text-amber-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    onlineStatus === 'connected'
                      ? 'bg-emerald-400'
                      : 'animate-pulse bg-amber-400'
                  }`}
                />
                {onlineStatus === 'connected'
                  ? 'Conectado'
                  : onlineStatus === 'reconnecting'
                    ? 'Reconectando...'
                    : 'Offline'}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="return-to-menu-btn"
              onClick={handleRequestReturnToMenu}
              className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-[#14171f] px-2 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-orange-500/60 hover:text-orange-300 sm:gap-1.5 sm:px-2.5 sm:text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span className="hidden sm:inline">Menu Principal</span>
              <span className="sm:hidden">Menu</span>
            </button>

            <SoundControl testId="court-sound-btn" />

            {isOnline ? (
              game.phase !== 'GAME_OVER' && (
                <button
                  type="button"
                  data-testid="online-forfeit-btn"
                  onClick={() => setForfeitConfirmOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/45 bg-rose-500/15 px-2 py-1 text-[11px] font-bold text-rose-200 transition hover:bg-rose-500/25 sm:gap-1.5 sm:px-2.5 sm:text-xs"
                >
                  <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Desistir</span>
                </button>
              )
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => startNewMatch()}
                  title="Reiniciar partida"
                  className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-[#14171f] px-2 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-orange-500/60 hover:text-orange-300 sm:gap-1.5 sm:px-2.5 sm:text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Reiniciar</span>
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
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-white/12 bg-[#14171f] text-slate-300 transition hover:border-orange-500/60 hover:text-orange-300"
                >
                  <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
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
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" strokeWidth={1.75} />
                <span>{onlineError}</span>
              </span>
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
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" strokeWidth={1.75} />
                  <span>
                    Oponente desconectou — aguardando reconexão (
                    <strong>{disconnectCountdown}s</strong> restantes antes de
                    vitória por W.O.).
                  </span>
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
              activeBallZone={
                netClash.activeBallOwner === topPlayerId
                  ? netClash.activeBallZone
                  : null
              }
              onHoverCard={setHoveredCard}
              onZoomCard={openZoomModal}
              onOpenPile={(title, cards) => setPileModal({ title, cards })}
            />
          </div>

          {/* CENTER VOLLEYBALL NET + GYM SCOREBOARD ATK/DEF + SINGLE-LINE RALLY HUD */}
          <div className="relative z-10 px-1.5">
            <VolleyballNetDivider />

            <div className="rounded-lg border border-orange-500/30 bg-[#0c1018]/92 px-2.5 py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.65)] backdrop-blur-sm">
              {/* Row 1: Skewed Phase Stepper + Side-by-Side ATK / DEF Gym Scoreboard Blocks */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-0.5 overflow-x-auto">
                  {RALLY_STEPS.map((step, i) => {
                    const isCurrent = game.phase === step.phase;
                    return (
                      <div key={step.phase} className="flex shrink-0 items-center gap-0.5">
                        <span
                          className={`clip-slant-both font-display px-2 py-0.5 text-[11px] font-extrabold italic tracking-wider transition ${
                            isCurrent
                              ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 shadow-[0_0_12px_rgba(249,115,22,0.5)]'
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

                {/* Live ATK / DEF Rectangular Gym Scoreboard Blocks */}
                <div
                  title={netClash.tooltip}
                  className="flex shrink-0 items-center gap-1.5"
                >
                  <div
                    data-testid="net-atk-block"
                    data-atk-value={netClash.atkValue}
                    className="flex items-center gap-2 rounded border border-orange-500/75 bg-[#0a0d14] px-2.5 py-0.5 shadow-inner"
                  >
                    <span className="font-display text-2xl font-extrabold leading-none text-orange-400">
                      {netClash.atkValue}
                    </span>
                    <div className="flex flex-col leading-none">
                      <span className="font-display text-[11px] font-extrabold tracking-widest text-orange-200">
                        ATK
                      </span>
                      <span className="max-w-[78px] truncate text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                        {netClash.atkSub}
                      </span>
                    </div>
                  </div>

                  <div
                    data-testid="net-def-block"
                    data-def-value={netClash.defValue}
                    className={`flex items-center gap-2 rounded border bg-[#0a0d14] px-2.5 py-0.5 shadow-inner ${
                      netClash.defSuccess
                        ? 'border-emerald-400/80'
                        : 'border-cyan-400/75'
                    }`}
                  >
                    <span
                      className={`font-display text-2xl font-extrabold leading-none ${
                        netClash.defSuccess
                          ? 'text-emerald-300'
                          : 'text-cyan-300'
                      }`}
                    >
                      {netClash.defValue}
                    </span>
                    <div className="flex flex-col leading-none">
                      <span
                        className={`font-display text-[11px] font-extrabold tracking-widest ${
                          netClash.defSuccess
                            ? 'text-emerald-200'
                            : 'text-cyan-200'
                        }`}
                      >
                        DEF
                      </span>
                      <span className="max-w-[78px] truncate text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                        {netClash.defSub}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Row 2: Turn Prompt + Single-Line High-Contrast Skewed Action Buttons */}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-1.5 lg:flex-nowrap">
                <div className="min-w-0 flex-1 truncate text-[11px] text-slate-300">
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
                              `Escolha RECEBER (compra 1 carta) ou BLOQUEAR (pula compra, BLK ≥ ${powers.incomingOffense}).`}
                            {game.phase === 'RECEIVE' &&
                              `Jogue um Character para igualar Recepção ≥ ${powers.incomingOffense}.`}
                            {game.phase === 'TOSS' &&
                              'Jogue um Levantador com nome diferente do Recebedor.'}
                            {game.phase === 'ATTACK' &&
                              'Jogue um Atacante com nome diferente do Levantador.'}
                            {game.phase === 'BLOCK' &&
                              `Jogue até ${powers.maxBlockersAllowed} Bloqueador(es) distintos para BLK ≥ ${powers.incomingOffense}.`}
                          </>
                        )}
                      </span>
                    </span>
                  )}
                </div>

                {canHumanInteract && (
                  <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                    {/* Manual Fallback STRICTLY disabled & hidden in Online PvP! */}
                    {!isOnline && (
                      <button
                        type="button"
                        data-testid="manual-fallback-btn"
                        onClick={() => setManualModalOpen(true)}
                        title="Ajuste manual de poder, Guts por área ou efeitos não mapeados"
                        className={`clip-slant-both inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold transition ${
                          game.lastUnmappedCard
                            ? 'animate-pulse bg-amber-500/30 text-amber-200'
                            : 'bg-slate-800/95 text-slate-200 hover:bg-slate-700 hover:text-amber-200'
                        }`}
                      >
                        <SlidersHorizontal className="h-3 w-3" strokeWidth={1.75} />
                        <span>Ajuste Manual</span>
                      </button>
                    )}

                    {game.phase === 'DEFENSE_CHOICE' ? (
                      <>
                        <button
                          type="button"
                          data-testid="choose-receive-btn"
                          onClick={() => chooseDefense('RECEIVE')}
                          className="clip-slant-both font-display inline-flex items-center gap-1 bg-emerald-500 px-3.5 py-1 text-xs font-extrabold uppercase italic tracking-wider text-slate-950 shadow transition hover:bg-emerald-400"
                        >
                          <Shield className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>Receber (Compra 1)</span>
                        </button>
                        <button
                          type="button"
                          data-testid="choose-block-btn"
                          onClick={() => chooseDefense('BLOCK')}
                          className="clip-slant-both font-display inline-flex items-center gap-1 bg-violet-500 px-3.5 py-1 text-xs font-extrabold uppercase italic tracking-wider text-white shadow transition hover:bg-violet-400"
                        >
                          <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>Bloquear (Pula compra)</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-testid="confirm-phase-btn"
                        disabled={!powers.canConfirmPhase}
                        onClick={confirmPhase}
                        className="clip-slant-both font-display bg-gradient-to-r from-orange-500 to-amber-500 px-3.5 py-1 text-xs font-extrabold uppercase italic tracking-wider text-slate-950 shadow-[0_0_16px_rgba(249,115,22,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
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
                      className={`clip-slant-both font-display px-3 py-1 text-xs font-extrabold uppercase italic tracking-wider transition ${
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
              activeBallZone={
                netClash.activeBallOwner === bottomPlayerId
                  ? netClash.activeBallZone
                  : null
              }
              onHoverCard={setHoveredCard}
              onZoomCard={openZoomModal}
              onOpenPile={(title, cards) => setPileModal({ title, cards })}
            />
          </div>
        </div>

        {/* 4. INTERACTIVE HAND TRAY */}
        <div className="shrink-0 px-2.5 pb-1.5 pt-1">
          <div className="rounded-xl border border-slate-800/90 bg-[#0d1320]/95 px-3 py-1.5 shadow-lg">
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

            <div className="flex gap-2 overflow-x-auto pb-0.5 pt-1.5 2xl:pt-2.5">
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
                      className={`relative flex w-[76px] shrink-0 flex-col overflow-hidden rounded-lg border bg-slate-950 text-left transition-transform duration-150 2xl:w-[92px] ${ringClass} ${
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
                              className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-orange-300 hover:bg-slate-700"
                            >
                              <ZoomIn className="h-3 w-3" strokeWidth={1.75} />
                              <span>Ampliar</span>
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
              <div className="mx-auto flex items-center justify-center gap-2 text-amber-400">
                <Trophy className="h-8 w-8" strokeWidth={1.75} />
                <VolleyballSvg className="h-8 w-8" />
              </div>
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
                <h3 className="font-display inline-flex items-center gap-2 text-xl font-extrabold uppercase text-white">
                  <SlidersHorizontal className="h-5 w-5 text-orange-400" strokeWidth={1.75} />
                  <span>Ajuste Manual de Poder & Efeitos</span>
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
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 font-bold text-emerald-200 hover:bg-emerald-500/25"
                >
                  <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Buscar Topo 3 (Karasuno)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualModalOpen(false);
                    triggerManualPrompt('search-top');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 font-bold text-sky-200 hover:bg-sky-500/25"
                >
                  <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Buscar Topo 3 (Livre)</span>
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
                      {d.isPrebuilt ? '[Pronto] ' : ''}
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
                      {d.isPrebuilt ? '[Pronto] ' : ''}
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
