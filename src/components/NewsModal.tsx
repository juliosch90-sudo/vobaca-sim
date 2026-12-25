import { useEffect } from 'react';
import { ArrowUpRight, Calendar, Layers, Sparkles, X } from 'lucide-react';
import type { NewsFeed } from '../services/newsFeed';

interface NewsModalProps {
  open: boolean;
  news: NewsFeed | null;
  onClose: () => void;
  onExploreCards: (cardIds: string[], label: string) => void;
}

export function NewsModal({
  open,
  news,
  onClose,
  onExploreCards,
}: NewsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !news) return null;

  return (
    <div
      data-testid="news-modal-backdrop"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-xs sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="news-modal-title"
        data-testid="news-modal"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-md border border-[#2f3746] bg-[#14171f] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0f1218] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-orange-500/35 bg-orange-500/12 text-orange-400">
              <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <h2
                id="news-modal-title"
                className="font-display truncate text-xl font-extrabold uppercase italic leading-none tracking-wider text-white"
              >
                Novidades &amp; Roadmap
              </h2>
              <p className="mt-0.5 text-[11px] font-medium text-slate-400">
                Notas de atualização · v{news.version}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="news-modal-close-btn"
            aria-label="Fechar novidades"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-white/[0.1] bg-[#181c23] text-slate-400 transition hover:border-white/25 hover:text-white"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Atualizações recentes */}
          <section>
            <div className="mb-2.5 flex items-center gap-2">
              <span className="font-display rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-orange-300 ring-1 ring-orange-500/40">
                {news.strip.latestTag}
              </span>
              <h3 className="font-display text-sm font-bold uppercase tracking-[0.14em] text-slate-200">
                Atualizações recentes
              </h3>
            </div>

            <div className="space-y-2.5">
              {news.highlights.map((item) => (
                <article
                  key={item.id}
                  data-testid={`news-highlight-${item.id}`}
                  className="rounded border border-[#2f3746]/80 border-l-2 border-l-[#f97316] bg-[#181c23] p-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h4 className="font-display text-base font-bold tracking-wide text-white">
                      {item.title}
                    </h4>
                    <span className="font-display shrink-0 rounded border border-white/[0.08] bg-[#0d0f14] px-2 py-0.5 text-[11px] font-bold tracking-wider text-slate-400">
                      {item.date}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    {item.description}
                  </p>
                  {item.cardIds && item.cardIds.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="news-explore-cards-btn"
                        onClick={() => {
                          onClose();
                          onExploreCards(item.cardIds!, item.title);
                        }}
                        className="inline-flex items-center gap-1.5 rounded border border-orange-500/45 bg-orange-500/12 px-2.5 py-1 text-xs font-semibold text-orange-200 transition hover:border-orange-400 hover:bg-orange-500/20 hover:text-white"
                      >
                        <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>
                          Explorar cartas novas ({item.cardIds.length})
                        </span>
                        <ArrowUpRight
                          className="h-3.5 w-3.5"
                          strokeWidth={1.75}
                        />
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>

          {/* Roadmap */}
          <section>
            <div className="mb-2.5 flex items-center gap-2">
              <span className="font-display rounded bg-slate-500/25 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-sky-200 ring-1 ring-slate-400/35">
                {news.strip.upcomingTag}
              </span>
              <h3 className="font-display text-sm font-bold uppercase tracking-[0.14em] text-slate-200">
                Roadmap
              </h3>
            </div>

            <div className="space-y-2.5">
              {news.roadmap.map((item) => (
                <article
                  key={item.id}
                  data-testid={`news-roadmap-${item.id}`}
                  className="rounded border border-[#2f3746]/80 bg-[#10131a] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display text-base font-bold tracking-wide text-slate-100">
                      {item.title}
                    </h4>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-200">
                      <Calendar className="h-3 w-3" strokeWidth={1.75} />
                      <span>{item.eta}</span>
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    {item.description}
                  </p>
                </article>
              ))}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] bg-[#0f1218] px-4 py-2.5 text-[11px] text-slate-500 sm:px-5">
          <span>Pressione Esc ou clique fora para fechar</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-white/[0.12] bg-[#181c23] px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:text-white"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
