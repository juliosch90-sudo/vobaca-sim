import { useEffect, useRef, useState } from 'react';
import type { GameState, PlayerId, RallyPhase } from '../../shared/types/game.js';

interface CalloutBanner {
  id: number;
  title: string;
  subtitle?: string;
  accent: 'orange' | 'emerald' | 'sky' | 'rose' | 'violet' | 'amber';
}

interface SnapshotBaseline {
  phase: RallyPhase;
  setNumber: number;
  p1Sets: number;
  p2Sets: number;
  winner: PlayerId | null;
  incomingSource: GameState['incomingSource'];
}

const ACCENT_STYLES: Record<
  CalloutBanner['accent'],
  { bg: string; border: string; text: string; speedline: string }
> = {
  orange: {
    bg: 'from-orange-600/95 via-amber-500/95 to-orange-500/95',
    border: 'border-amber-200/80',
    text: 'text-slate-950',
    speedline: '#fb923c',
  },
  emerald: {
    bg: 'from-emerald-600/95 via-emerald-500/95 to-teal-500/95',
    border: 'border-emerald-200/80',
    text: 'text-slate-950',
    speedline: '#34d399',
  },
  sky: {
    bg: 'from-sky-600/95 via-sky-500/95 to-cyan-400/95',
    border: 'border-sky-100/80',
    text: 'text-slate-950',
    speedline: '#38bdf8',
  },
  rose: {
    bg: 'from-rose-700/95 via-red-600/95 to-orange-600/95',
    border: 'border-rose-200/80',
    text: 'text-white',
    speedline: '#fb7185',
  },
  violet: {
    bg: 'from-violet-700/95 via-purple-600/95 to-indigo-600/95',
    border: 'border-violet-200/80',
    text: 'text-white',
    speedline: '#a78bfa',
  },
  amber: {
    bg: 'from-amber-500/95 via-yellow-400/95 to-orange-500/95',
    border: 'border-yellow-100/90',
    text: 'text-slate-950',
    speedline: '#facc15',
  },
};

interface AnimeCalloutProps {
  game: GameState;
  onImpactShake?: () => void;
}

export function AnimeCallout({ game, onImpactShake }: AnimeCalloutProps) {
  const [banner, setBanner] = useState<CalloutBanner | null>(null);
  const prevRef = useRef<SnapshotBaseline | null>(null);
  const seqRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const curr: SnapshotBaseline = {
      phase: game.phase,
      setNumber: game.setNumber,
      p1Sets: game.players.p1.setsWon,
      p2Sets: game.players.p2.setsWon,
      winner: game.winner,
      incomingSource: game.incomingSource,
    };

    const prev = prevRef.current;
    prevRef.current = curr;

    // Silent baseline on initial mount or F5 reconnect
    if (!prev) return;

    let next: Omit<CalloutBanner, 'id'> | null = null;
    let triggerShake = false;

    if (curr.phase === 'GAME_OVER' && prev.phase !== 'GAME_OVER') {
      const winnerName = curr.winner ? game.players[curr.winner].name : '';
      next = {
        title: 'FIM DE JOGO!',
        subtitle: winnerName ? `${winnerName} vence a partida!` : undefined,
        accent: 'amber',
      };
      triggerShake = true;
    } else if (
      curr.p1Sets !== prev.p1Sets ||
      curr.p2Sets !== prev.p2Sets ||
      curr.setNumber > prev.setNumber
    ) {
      const setWinner = game.lastInterval
        ? game.players[game.lastInterval.winner].name
        : undefined;
      next = {
        title: curr.setNumber > prev.setNumber ? `SET ${curr.setNumber}!` : 'PONTO!',
        subtitle: setWinner ? `Ponto de ${setWinner}` : undefined,
        accent: 'amber',
      };
      triggerShake = true;
    } else if (curr.phase !== prev.phase) {
      if (prev.phase === 'SERVE' && curr.phase === 'RECEIVE') {
        next = {
          title: 'SAQUE!',
          subtitle: `PODER ${game.incomingOffense}`,
          accent: 'orange',
        };
      } else if (prev.phase === 'RECEIVE' && curr.phase === 'TOSS') {
        next = {
          title: 'RECEPÇÃO!',
          subtitle: 'CONECTOU!',
          accent: 'emerald',
        };
      } else if (prev.phase === 'TOSS' && curr.phase === 'ATTACK') {
        next = {
          title: 'LEVANTAMENTO!',
          subtitle: 'BOLA NO ALTO!',
          accent: 'sky',
        };
      } else if (prev.phase === 'ATTACK' && curr.phase === 'DEFENSE_CHOICE') {
        next = {
          title: 'ATAQUE!',
          subtitle: `OFENSIVA ${game.incomingOffense}`,
          accent: 'rose',
        };
        triggerShake = true;
      } else if (prev.phase === 'BLOCK' && curr.phase === 'RECEIVE') {
        next = {
          title: 'BLOQUEIO!',
          subtitle:
            curr.incomingSource === 'BLOCK_STUFF'
              ? 'PAREDE FECHADA!'
              : undefined,
          accent: 'violet',
        };
        triggerShake = true;
      }
    }

    if (!next) return;

    seqRef.current += 1;
    const bannerId = seqRef.current;
    setBanner({ id: bannerId, ...next });

    if (triggerShake && onImpactShake) {
      onImpactShake();
    }

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setBanner((currBanner) =>
        currBanner && currBanner.id === bannerId ? null : currBanner
      );
    }, 800);
  }, [
    game.phase,
    game.setNumber,
    game.players.p1.setsWon,
    game.players.p2.setsWon,
    game.winner,
    game.incomingSource,
    game.incomingOffense,
    game.lastInterval,
    game.players,
    onImpactShake,
  ]);

  if (!banner) return null;

  const palette = ACCENT_STYLES[banner.accent];

  return (
    <div
      key={banner.id}
      data-testid="anime-callout"
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center overflow-hidden"
    >
      {/* Radial manga speedlines */}
      <svg
        viewBox="0 0 800 320"
        preserveAspectRatio="none"
        className="animate-speedlines absolute h-64 w-full max-w-4xl opacity-60"
        aria-hidden="true"
      >
        <g stroke={palette.speedline} strokeWidth="2.5" strokeLinecap="round" opacity="0.65">
          <line x1="0" y1="20" x2="220" y2="120" />
          <line x1="0" y1="90" x2="200" y2="145" />
          <line x1="0" y1="160" x2="180" y2="160" />
          <line x1="0" y1="230" x2="205" y2="175" />
          <line x1="0" y1="300" x2="230" y2="200" />
          <line x1="800" y1="20" x2="580" y2="120" />
          <line x1="800" y1="90" x2="600" y2="145" />
          <line x1="800" y1="160" x2="620" y2="160" />
          <line x1="800" y1="230" x2="595" y2="175" />
          <line x1="800" y1="300" x2="570" y2="200" />
          <line x1="160" y1="0" x2="310" y2="95" />
          <line x1="640" y1="0" x2="490" y2="95" />
          <line x1="160" y1="320" x2="310" y2="225" />
          <line x1="640" y1="320" x2="490" y2="225" />
        </g>
      </svg>

      {/* Diagonal Manga Banner */}
      <div
        className={`animate-callout-slash relative border-y-2 ${palette.border} bg-gradient-to-r ${palette.bg} px-12 py-2.5 shadow-[0_14px_40px_rgba(0,0,0,0.65)]`}
      >
        <div className="bg-halftone pointer-events-none absolute inset-0 opacity-35" />
        <div className="relative flex flex-col items-center text-center">
          <span
            className={`font-display text-4xl font-extrabold italic leading-none tracking-wider drop-shadow-sm sm:text-5xl ${palette.text}`}
          >
            {banner.title}
          </span>
          {banner.subtitle && (
            <span
              className={`font-display mt-0.5 text-sm font-bold uppercase tracking-[0.22em] opacity-90 ${palette.text}`}
            >
              {banner.subtitle}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
