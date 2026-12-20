import { useEffect, useState } from 'react';
import { useGameStore } from '../store/useGameStore';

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
              className="mx-0.5 inline-block rounded bg-orange-500/20 px-1.5 py-0.5 text-xs font-bold text-orange-300 ring-1 ring-orange-500/40"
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

export function CardZoomModal() {
  const card = useGameStore((s) => s.zoomModalCard);
  const openZoomModal = useGameStore((s) => s.openZoomModal);
  const [showJpText, setShowJpText] = useState(false);

  useEffect(() => {
    setShowJpText(false);
  }, [card?.id]);

  useEffect(() => {
    if (!card) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        openZoomModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [card, openZoomModal]);

  if (!card) return null;

  const statItems = [
    { label: 'SRV', val: card.stats.serve, cls: 'text-amber-400' },
    { label: 'RCV', val: card.stats.receive, cls: 'text-emerald-400' },
    { label: 'SET', val: card.stats.toss, cls: 'text-sky-400' },
    { label: 'ATK', val: card.stats.attack, cls: 'text-rose-400' },
    { label: 'BLK', val: card.stats.block, cls: 'text-violet-400' },
  ];

  return (
    <div
      data-testid="card-zoom-modal"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={() => openZoomModal(null)}
    >
      <div
        className="relative grid max-h-[92vh] w-full max-w-3xl gap-6 overflow-y-auto rounded-2xl border border-orange-500/50 bg-slate-900 p-6 shadow-2xl md:grid-cols-[280px_1fr]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => openZoomModal(null)}
          className="absolute right-4 top-4 rounded-lg bg-slate-800 px-3 py-1 text-xs font-bold text-slate-300 hover:bg-slate-700"
        >
          Fechar (ESC)
        </button>

        {/* High-res Artwork */}
        <div className="flex flex-col items-center">
          <img
            src={card.localImage}
            alt={card.name}
            className="w-full max-w-[280px] rounded-xl border border-slate-700 object-contain shadow-xl"
          />
          {card.illustrator && (
            <span className="mt-2 text-[11px] text-slate-500">
              Ilustração: {card.illustrator}
            </span>
          )}
        </div>

        {/* Full Card Details */}
        <div className="flex flex-col gap-4 pt-2 md:pt-0">
          <div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
              <span className="rounded bg-orange-500/20 px-2 py-0.5 text-orange-300">
                {card.id}
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                {card.set}
              </span>
              <span className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-300">
                {card.rarity}
              </span>
              <span className="rounded bg-sky-500/20 px-2 py-0.5 text-sky-300">
                {card.cardType}
              </span>
              {card.isParallel && (
                <span className="rounded bg-fuchsia-500/20 px-2 py-0.5 text-fuchsia-300">
                  Paralela / Alt
                </span>
              )}
              {card.language === 'jp' && (
                <span className="rounded bg-fuchsia-500/20 px-2 py-0.5 text-fuchsia-300 ring-1 ring-fuchsia-500/40">
                  JP · Unofficial EN
                </span>
              )}
            </div>

            <h2 className="mt-2 text-2xl font-black leading-tight text-white">
              {showJpText && card.nameJa ? card.nameJa : card.name}
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              {[
                showJpText && card.affiliationJa
                  ? card.affiliationJa
                  : (card.affiliation ?? card.school),
                card.position,
              ]
                .filter(Boolean)
                .join(' • ') || '—'}
            </p>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {statItems.map((st) => (
              <div
                key={st.label}
                className="flex flex-col items-center rounded-xl border border-slate-800 bg-slate-950/90 py-2"
              >
                <span className="text-[10px] font-bold tracking-wider text-slate-400">
                  {st.label}
                </span>
                <span
                  className={`text-lg font-black ${st.val !== null ? st.cls : 'text-slate-600'}`}
                >
                  {st.val ?? '-'}
                </span>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {card.language === 'jp'
                  ? showJpText
                    ? 'Habilidade / Texto Original (JP)'
                    : 'Habilidade / Tradução Unofficial (EN)'
                  : 'Habilidade / Texto Oficial (EN)'}
              </div>
              {card.language === 'jp' && (card.skillJa || card.noteJa) && (
                <button
                  type="button"
                  onClick={() => setShowJpText((v) => !v)}
                  className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-orange-300 hover:bg-slate-700"
                >
                  {showJpText ? 'Ver tradução EN' : 'Ver texto JP'}
                </button>
              )}
            </div>
            <div className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-100">
              <FormattedSkillText
                text={showJpText && card.skillJa ? card.skillJa : card.skillText}
              />
            </div>
            {(showJpText ? card.noteJa : card.annotation) && (
              <div className="mt-3 whitespace-pre-line border-t border-slate-800 pt-2 text-xs leading-relaxed text-slate-400">
                {showJpText ? card.noteJa : card.annotation}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
