import { useEffect } from 'react';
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
    <div className="flex flex-col items-center rounded-lg border border-slate-800 bg-slate-950/80 py-1.5">
      <span className="text-[10px] font-bold tracking-wider text-slate-400">
        {label}
      </span>
      <span
        className={`text-sm font-extrabold ${value !== null ? (accent ?? 'text-orange-400') : 'text-slate-600'}`}
      >
        {value ?? '-'}
      </span>
    </div>
  );
}

function FormattedSkillText({ text }: { text: string }) {
  if (!text) {
    return <span className="italic text-slate-500">Sem texto de habilidade.</span>;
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

  const activeCard: Card | null = hoveredCard ?? pinnedCard;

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
      if (e.key.toLowerCase() === 'z' && !e.ctrlKey && !e.metaKey && !e.altKey) {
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
    <aside className="flex h-full w-full flex-col border-l border-slate-800 bg-slate-900/95 lg:w-80 xl:w-[340px]">
      {/* Inspetor de Carta */}
      <div className="flex flex-col border-b border-slate-800 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Inspetor de Carta
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {activeCard && (
              <button
                type="button"
                data-testid="inspector-zoom-btn"
                onClick={() => openZoomModal(activeCard)}
                className="rounded bg-orange-500/20 px-2 py-0.5 text-[10px] font-extrabold text-orange-300 ring-1 ring-orange-500/40 hover:bg-orange-500/30"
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
          <div className="flex flex-col gap-2.5">
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => openZoomModal(activeCard)}
                title="Clique para ampliar no centro"
                className="w-[126px] shrink-0 overflow-hidden rounded-lg border border-slate-700 bg-slate-950 shadow-lg transition hover:border-orange-400"
              >
                <img
                  src={activeCard.localImage}
                  alt={activeCard.name}
                  className="aspect-[63/88] w-full object-cover"
                />
              </button>

              <div className="flex min-w-0 flex-1 flex-col justify-between">
                <div>
                  <div className="flex flex-wrap gap-1 text-[10px] font-bold">
                    <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-orange-300">
                      {activeCard.id}
                    </span>
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                      {activeCard.rarity}
                    </span>
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-300">
                      {activeCard.cardType}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-extrabold leading-tight text-white">
                    {activeCard.name}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    {[
                      activeCard.affiliation ?? activeCard.school,
                      activeCard.position,
                    ]
                      .filter(Boolean)
                      .join(' • ') || '—'}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-500">
                    {activeCard.set}
                  </p>
                </div>
              </div>
            </div>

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

            <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-xs leading-relaxed text-slate-200">
              <div className="whitespace-pre-line">
                <FormattedSkillText text={activeCard.skillText} />
              </div>
              {activeCard.annotation && (
                <div className="mt-2 whitespace-pre-line border-t border-slate-800 pt-1.5 text-[11px] text-slate-400">
                  {activeCard.annotation}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex h-52 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 text-center text-xs text-slate-500">
            <span className="text-2xl opacity-60">🏐</span>
            <p className="mt-2 font-medium text-slate-400">
              Passe o mouse sobre uma carta
            </p>
            <p className="mt-1 text-[11px]">
              Clique com o botão direito ou pressione <kbd className="rounded bg-slate-800 px-1 text-slate-200">Z</kbd> para ampliar no centro.
            </p>
          </div>
        )}
      </div>

      {/* Log de Partida (Battle Log) */}
      {showLog && (
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Log de Partida
            </span>
            <span className="text-[10px] text-slate-500">
              {logs.length} registros
            </span>
          </div>
          <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
            {logs.map((entry) => {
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
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
