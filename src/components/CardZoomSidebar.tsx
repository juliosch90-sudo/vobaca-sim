import { useEffect, useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import type { Card } from '../types/card';
import type { RallyLogEntry } from '../types/game';

const EMPTY_LOGS: RallyLogEntry[] = [];

function StatCell({
  label,
  value,
  accent,
}: {
  label: string;
  value: number | null;
  accent?: string;
}) {
  return (
    <div className="flex flex-col items-center rounded border border-slate-800/90 bg-slate-950/90 py-1">
      <span className="font-display text-[10px] font-bold tracking-wider text-slate-400">
        {label}
      </span>
      <span
        className={`font-display text-base font-extrabold leading-tight ${value !== null ? (accent ?? 'text-orange-400') : 'text-slate-600'}`}
      >
        {value ?? '-'}
      </span>
    </div>
  );
}

function FormattedSkillText({ text }: { text: string }) {
  if (!text) {
    return (
      <span className="italic text-slate-500">Sem texto de habilidade.</span>
    );
  }
  const parts = text.split(/(\[[^\]]+\])/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('[') && part.endsWith(']')) {
          return (
            <span
              key={idx}
              className="mx-0.5 inline-block rounded bg-orange-500/20 px-1.5 py-0.5 text-[11px] font-bold text-orange-300 ring-1 ring-orange-500/40"
            >
              {part}
            </span>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}

export function CardZoomSidebar({ showLog = false }: { showLog?: boolean }) {
  const hoveredCard = useGameStore((s) => s.hoveredCard);
  const pinnedCard = useGameStore((s) => s.pinnedCard);
  const zoomModalCard = useGameStore((s) => s.zoomModalCard);
  const setPinnedCard = useGameStore((s) => s.setPinnedCard);
  const openZoomModal = useGameStore((s) => s.openZoomModal);
  const logs = useGameStore((s) => s.game?.logs ?? EMPTY_LOGS);

  // Collapsed by default so the Card Inspector gets full prominence!
  const [logExpanded, setLogExpanded] = useState(false);
  const [lastSeenLogCount, setLastSeenLogCount] = useState(0);
  const [showJpText, setShowJpText] = useState(false);

  const activeCard: Card | null = hoveredCard ?? pinnedCard;

  useEffect(() => {
    setShowJpText(false);
  }, [activeCard?.id]);

  useEffect(() => {
    if (logExpanded) {
      setLastSeenLogCount(logs.length);
    }
  }, [logExpanded, logs.length]);

  const unreadLogs = logExpanded ? 0 : Math.max(0, logs.length - lastSeenLogCount);

  // Keyboard shortcut: press "Z" to toggle enlarged Card Zoom Modal for inspected card
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (
        e.key.toLowerCase() === 'z' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        if (zoomModalCard) {
          openZoomModal(null);
        } else if (activeCard) {
          openZoomModal(activeCard);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCard, zoomModalCard, openZoomModal]);

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-800/90 bg-[#0c111b] lg:w-76 xl:w-[320px]">
      {/* EXPANDED CARD INSPECTOR */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
        <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
          <div className="flex items-center gap-2">
            <span className="h-3.5 w-1 rounded-full bg-orange-500" />
            <span className="font-display text-sm font-extrabold uppercase tracking-widest text-slate-200">
              Inspetor de Carta
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {activeCard && (
              <button
                type="button"
                data-testid="inspector-zoom-btn"
                onClick={() => openZoomModal(activeCard)}
                className="rounded bg-orange-500/20 px-2 py-0.5 text-[10px] font-extrabold text-orange-300 ring-1 ring-orange-500/40 transition hover:bg-orange-500/35"
                title="Abrir carta ampliada no centro (atalho Z)"
              >
                🔍 Ampliar (Z)
              </button>
            )}
            {pinnedCard && !hoveredCard && (
              <button
                type="button"
                onClick={() => setPinnedCard(null)}
                className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-slate-700"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        {activeCard ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5">
            {/* Large, sharp official card artwork */}
            <button
              type="button"
              onClick={() => openZoomModal(activeCard)}
              title="Clique para ampliar no centro (ou pressione Z)"
              className="group relative mx-auto w-full max-w-[238px] shrink-0 overflow-hidden rounded-xl border border-slate-700/90 bg-slate-950 shadow-[0_12px_28px_rgba(0,0,0,0.65)] transition hover:border-orange-400"
            >
              <img
                src={activeCard.localImage}
                alt={activeCard.name}
                className="aspect-[63/88] w-full object-cover"
              />
            </button>

            {/* Identity & Metadata */}
            <div>
              <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-orange-300 ring-1 ring-orange-500/30">
                  {activeCard.id}
                </span>
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                  {activeCard.rarity}
                </span>
                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                  {activeCard.cardType}
                </span>
                {activeCard.language === 'jp' && (
                  <span
                    data-testid="jp-translation-badge"
                    className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-fuchsia-300 ring-1 ring-fuchsia-500/40"
                    title="Carta do catálogo JP com tradução padronizada para inglês (não oficial)"
                  >
                    JP · Unofficial EN
                  </span>
                )}
              </div>
              <h3 className="font-display mt-1.5 text-xl font-extrabold leading-tight tracking-wide text-white">
                {showJpText && activeCard.nameJa
                  ? activeCard.nameJa
                  : activeCard.name}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {[
                  showJpText && activeCard.affiliationJa
                    ? activeCard.affiliationJa
                    : (activeCard.affiliation ?? activeCard.school),
                  activeCard.position,
                ]
                  .filter(Boolean)
                  .join(' • ') || activeCard.set}
              </p>
            </div>

            {/* 5 Condensed Stat Cells */}
            <div className="grid grid-cols-5 gap-1">
              <StatCell
                label="SRV"
                value={activeCard.stats.serve}
                accent="text-amber-400"
              />
              <StatCell
                label="RCV"
                value={activeCard.stats.receive}
                accent="text-emerald-400"
              />
              <StatCell
                label="SET"
                value={activeCard.stats.toss}
                accent="text-sky-400"
              />
              <StatCell
                label="ATK"
                value={activeCard.stats.attack}
                accent="text-rose-400"
              />
              <StatCell
                label="BLK"
                value={activeCard.stats.block}
                accent="text-violet-400"
              />
            </div>

            {/* Official/Unofficial English Skill Text (+ optional JP original toggle) */}
            <div className="min-h-[76px] flex-1 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/85 p-2.5 text-xs leading-relaxed text-slate-200">
              {activeCard.language === 'jp' &&
                (activeCard.skillJa || activeCard.noteJa) && (
                  <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-slate-800/80 pb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {showJpText ? 'Texto Original (JP)' : 'Tradução EN'}
                    </span>
                    <button
                      type="button"
                      data-testid="toggle-jp-text-btn"
                      onClick={() => setShowJpText((v) => !v)}
                      className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-orange-300 transition hover:bg-slate-700"
                    >
                      {showJpText ? 'Ver tradução EN' : 'Ver texto JP'}
                    </button>
                  </div>
                )}
              <div className="whitespace-pre-line">
                <FormattedSkillText
                  text={
                    showJpText && activeCard.skillJa
                      ? activeCard.skillJa
                      : activeCard.skillText
                  }
                />
              </div>
              {(showJpText ? activeCard.noteJa : activeCard.annotation) && (
                <div className="mt-2 whitespace-pre-line border-t border-slate-800 pt-1.5 text-[11px] text-slate-400">
                  {showJpText ? activeCard.noteJa : activeCard.annotation}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-halftone flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800/90 bg-slate-950/50 px-5 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-orange-500/30 bg-orange-500/10 text-2xl shadow-inner">
              🏐
            </div>
            <p className="font-display mt-3 text-base font-bold uppercase tracking-wider text-slate-300">
              Passe o mouse sobre uma carta
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              A arte em alta resolução e os atributos aparecem aqui. Clique com o
              botão direito ou pressione{' '}
              <kbd className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] font-bold text-slate-200">
                Z
              </kbd>{' '}
              para ampliar no centro.
            </p>
          </div>
        )}
      </div>

      {/* COLLAPSIBLE MATCH LOG FOOTER (collapsed by default!) */}
      {showLog && (
        <div className="shrink-0 border-t border-slate-800/90 bg-[#0a0f18]">
          <button
            type="button"
            data-testid="battle-log-toggle"
            aria-expanded={logExpanded}
            onClick={() => setLogExpanded((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-slate-800/50"
          >
            <div className="flex items-center gap-2">
              <span className="font-display text-xs font-extrabold uppercase tracking-widest text-slate-300">
                Log de Partida
              </span>
              {unreadLogs > 0 && !logExpanded && (
                <span className="h-2 w-2 animate-pulse rounded-full bg-orange-400" />
              )}
            </div>

            <div className="flex items-center gap-2">
              <span
                data-testid="battle-log-badge"
                className={`font-display rounded px-2 py-0.5 text-xs font-extrabold leading-none ${
                  unreadLogs > 0
                    ? 'bg-orange-500/25 text-orange-300 ring-1 ring-orange-500/50'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {logs.length}
              </span>
              <svg
                viewBox="0 0 20 20"
                fill="currentColor"
                className={`h-4 w-4 text-slate-400 transition-transform duration-150 ${
                  logExpanded ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
          </button>

          {logExpanded && (
            <div
              data-testid="battle-log-drawer"
              className="max-h-60 space-y-1.5 overflow-y-auto border-t border-slate-800/80 px-3 py-2.5"
            >
              {logs.length === 0 ? (
                <p className="py-4 text-center text-[11px] text-slate-500">
                  Nenhum registro ainda.
                </p>
              ) : (
                logs.map((entry) => {
                  const isEffect =
                    entry.message.startsWith('[Efeito]') ||
                    entry.message.startsWith('[Busca]') ||
                    entry.message.startsWith('[Escolha]') ||
                    entry.message.startsWith('[Custo]') ||
                    entry.message.startsWith('[Mão]') ||
                    entry.message.startsWith('[Descarte]') ||
                    entry.message.startsWith('[Eventos]');
                  const isManual =
                    entry.message.startsWith('[Ajuste Manual]') ||
                    entry.message.startsWith('[Fallback Manual]');

                  return (
                    <div
                      key={entry.id}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug ${
                        isManual
                          ? 'border-amber-500/40 bg-amber-950/30 text-amber-100'
                          : isEffect
                            ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
                            : entry.actor === 'system'
                              ? 'border-slate-800 bg-slate-950/60 text-slate-300'
                              : entry.actor === 'p1'
                                ? 'border-orange-500/25 bg-orange-950/20 text-orange-100'
                                : 'border-rose-500/25 bg-rose-950/20 text-rose-100'
                      }`}
                    >
                      <div className="mb-0.5 flex items-center justify-between text-[10px] opacity-70">
                        <span className="font-bold">
                          Set {entry.setNumber} · {entry.phase}
                        </span>
                        <span>{entry.timestamp}</span>
                      </div>
                      <p>{entry.message}</p>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
