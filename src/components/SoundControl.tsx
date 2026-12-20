import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { soundEngine } from '../utils/soundEngine';

interface SoundControlProps {
  compact?: boolean;
  testId?: string;
}

export function SoundControl({
  compact = false,
  testId = 'sound-control-btn',
}: SoundControlProps) {
  const settings = useSyncExternalStore(
    soundEngine.subscribe,
    soundEngine.getSnapshot
  );
  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hoverCloseTimer = useRef<number | null>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setPopoverOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const clearHoverTimer = () => {
    if (hoverCloseTimer.current !== null) {
      window.clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
  };

  const handleMouseEnter = () => {
    clearHoverTimer();
    setPopoverOpen(true);
  };

  const handleMouseLeave = () => {
    clearHoverTimer();
    hoverCloseTimer.current = window.setTimeout(() => {
      setPopoverOpen(false);
    }, 220);
  };

  const isMuted = settings.muted || settings.volume === 0;
  const volPercent = Math.round(settings.volume * 100);
  const statusLabel = isMuted ? 'Som desligado' : 'Som ligado';

  return (
    <div
      ref={containerRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="relative inline-flex items-center"
    >
      <button
        type="button"
        data-testid={testId}
        aria-label={statusLabel}
        title={`${statusLabel} (${volPercent}%) — Clique para alternar · Passe o mouse ou clique direito para volume`}
        onClick={() => soundEngine.toggleMuted()}
        onContextMenu={(e) => {
          e.preventDefault();
          setPopoverOpen((v) => !v);
        }}
        className={`flex items-center gap-1.5 rounded-md border font-semibold transition ${
          compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-xs'
        } ${
          isMuted
            ? 'border-white/10 bg-[#14171f] text-slate-400 hover:border-white/20 hover:text-slate-200'
            : 'border-white/12 bg-[#14171f] text-slate-200 hover:border-orange-500/45 hover:text-white'
        }`}
      >
        {isMuted ? (
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 shrink-0 text-slate-400"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <line x1="23" y1="9" x2="17" y2="15" />
            <line x1="17" y1="9" x2="23" y2="15" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 shrink-0 text-orange-400"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            {settings.volume >= 0.4 && (
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            )}
          </svg>
        )}
        {!compact && <span className="hidden sm:inline">{statusLabel}</span>}
      </button>

      {popoverOpen && (
        <div
          data-testid="sound-volume-popover"
          className="absolute right-0 top-full z-50 mt-1.5 w-48 rounded-md border border-white/12 bg-[#14171f]/98 p-3 shadow-2xl backdrop-blur"
        >
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="font-extrabold text-white">{statusLabel}</span>
            <span className="font-mono font-bold text-orange-300">
              {isMuted ? '0%' : `${volPercent}%`}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={isMuted ? 0 : volPercent}
            aria-label="Volume dos efeitos sonoros"
            onChange={(e) => {
              const pct = Number(e.target.value);
              soundEngine.setVolume(pct / 100);
            }}
            className="h-1.5 w-full cursor-pointer accent-orange-500"
          />

          <div className="mt-2.5 flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => soundEngine.toggleMuted()}
              className="flex-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-bold text-slate-200 hover:bg-slate-700"
            >
              {isMuted ? 'Ligar som' : 'Silenciar'}
            </button>
            <button
              type="button"
              disabled={isMuted}
              onClick={() => soundEngine.play('cardPlay')}
              className="rounded-md bg-orange-500/20 px-2 py-1 text-[10px] font-extrabold text-orange-300 ring-1 ring-orange-500/40 hover:bg-orange-500/30 disabled:opacity-40"
            >
              Testar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
