import { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import { useGameStore } from '../store/useGameStore';
import type { CardInstance } from '../types/game';

export function SelectionModal() {
  const prompt = useGameStore((s) => s.game?.pendingPrompt ?? null);
  const resolvePrompt = useGameStore((s) => s.resolvePrompt);
  const setHoveredCard = useGameStore((s) => s.setHoveredCard);
  const openZoomModal = useGameStore((s) => s.openZoomModal);
  const playerName = useGameStore((s) =>
    s.game?.pendingPrompt
      ? s.game.players[s.game.pendingPrompt.playerId].name
      : ''
  );

  const [selectedUids, setSelectedUids] = useState<string[]>([]);

  useEffect(() => {
    setSelectedUids([]);
  }, [prompt?.promptId]);

  if (!prompt) return null;

  const uniqueByName =
    prompt.type === 'SELECT_FROM_DROP' && Boolean(prompt.uniqueByName);

  const handleToggleCard = (
    uid: string,
    maxPick: number,
    cardName?: string,
    allCards?: CardInstance[]
  ) => {
    setSelectedUids((prev) => {
      if (prev.includes(uid)) {
        return prev.filter((id) => id !== uid);
      }
      if (maxPick === 1) {
        return [uid];
      }
      let base = prev;
      if (uniqueByName && cardName && allCards) {
        const targetLower = cardName.toLowerCase();
        const byUid = new Map(allCards.map((c) => [c.uid, c]));
        base = prev.filter(
          (id) => byUid.get(id)?.card.name.toLowerCase() !== targetLower
        );
      }
      if (base.length >= maxPick) {
        return base;
      }
      return [...base, uid];
    });
  };

  // RENDER: CHOOSE_OPTION MODAL
  if (prompt.type === 'CHOOSE_OPTION') {
    return (
      <div
        data-testid="selection-modal"
        data-prompt-type="CHOOSE_OPTION"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      >
        <div className="w-full max-w-2xl rounded-2xl border border-orange-500/50 bg-slate-900 p-5 shadow-2xl">
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="flex shrink-0 flex-col items-center sm:w-40">
              <img
                src={prompt.sourceCard.localImage}
                alt={prompt.sourceCard.name}
                onMouseEnter={() => setHoveredCard(prompt.sourceCard)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openZoomModal(prompt.sourceCard);
                }}
                className="aspect-[63/88] w-36 cursor-pointer rounded-xl border border-slate-700 object-cover shadow-lg"
              />
              <span className="mt-1.5 text-center text-[11px] font-bold text-slate-300">
                {prompt.sourceCard.name}
              </span>
            </div>

            <div className="flex min-w-0 flex-1 flex-col justify-between">
              <div>
                <span className="rounded bg-orange-500/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-orange-300">
                  Escolha de Efeito · {playerName}
                </span>
                <h2 className="mt-1.5 text-lg font-extrabold text-white">
                  {prompt.title}
                </h2>
                <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-300">
                  {prompt.description}
                </p>
              </div>

              <div className="mt-4 space-y-2">
                {prompt.options.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() =>
                      resolvePrompt({
                        type: 'CHOOSE_OPTION',
                        optionId: opt.id,
                      })
                    }
                    className={`flex w-full flex-col rounded-xl border p-3 text-left transition ${
                      opt.disabled
                        ? 'cursor-not-allowed border-slate-800 bg-slate-950/60 opacity-45'
                        : opt.id === 'skip'
                          ? 'border-slate-700 bg-slate-800/80 hover:border-slate-500 hover:bg-slate-800'
                          : 'border-orange-500/50 bg-orange-500/10 hover:border-orange-400 hover:bg-orange-500/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-white">
                        {opt.id !== 'skip' && (
                          <Zap
                            className="h-3.5 w-3.5 shrink-0 text-amber-300"
                            strokeWidth={1.75}
                          />
                        )}
                        <span>{opt.label}</span>
                      </span>
                      {opt.disabledReason && (
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                          {opt.disabledReason}
                        </span>
                      )}
                    </div>
                    {opt.description && (
                      <span className="mt-1 text-xs text-slate-300">
                        {opt.description}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // RENDER: CARD SELECTION MODALS (SEARCH_TOP_DECK / SELECT_FROM_HAND / SELECT_FROM_DROP / SELECT_FROM_EVENT_AREA)
  const cardsToShow: CardInstance[] =
    prompt.type === 'SEARCH_TOP_DECK'
      ? prompt.revealedCards
      : prompt.candidateCards;

  const matchingSet = new Set(prompt.matchingUids);
  const canConfirm =
    selectedUids.length >= prompt.minPick &&
    selectedUids.length <= prompt.maxPick;

  const badgeLabel =
    prompt.type === 'SEARCH_TOP_DECK'
      ? 'BUSCA NO TOPO'
      : prompt.type === 'SELECT_FROM_HAND'
        ? 'SELECIONAR DA MÃO'
        : prompt.type === 'SELECT_FROM_EVENT_AREA'
          ? 'ÁREA DE EVENTOS'
          : 'SELECIONAR DO DESCARTE';

  const selectedBadgeText =
    prompt.type === 'SEARCH_TOP_DECK'
      ? 'PARA MÃO'
      : prompt.type === 'SELECT_FROM_HAND'
        ? prompt.destination === 'drop'
          ? 'DESCARTE'
          : prompt.destination === 'event-area'
            ? 'EVENTOS'
            : prompt.destination === 'deck-bottom'
              ? 'FUNDO'
              : 'PARA GUTS'
        : prompt.type === 'SELECT_FROM_EVENT_AREA'
          ? prompt.destination === 'drop'
            ? 'DESCARTE'
            : prompt.destination === 'deck-bottom'
              ? 'FUNDO'
              : 'PARA MÃO'
          : prompt.type === 'SELECT_FROM_DROP' &&
              prompt.destination === 'side-blocker'
            ? 'SIDE BLOCKER'
            : 'PARA MÃO';

  const nonMatchLabel =
    prompt.type === 'SEARCH_TOP_DECK'
      ? prompt.restDestination === 'drop'
        ? '→ Descarte'
        : '→ Fundo'
      : 'Inelegível';

  return (
    <div
      data-testid="selection-modal"
      data-prompt-type={prompt.type}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-orange-500/50 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/70 px-5 py-4">
          <div className="flex items-center gap-3">
            <img
              src={prompt.sourceCard.localImage}
              alt={prompt.sourceCard.name}
              onMouseEnter={() => setHoveredCard(prompt.sourceCard)}
              onContextMenu={(e) => {
                e.preventDefault();
                openZoomModal(prompt.sourceCard);
              }}
              className="h-14 w-10 cursor-pointer rounded-lg border border-slate-700 object-cover shadow"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-orange-500/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-orange-300">
                  {badgeLabel} · {playerName}
                </span>
                {prompt.filterLabel && (
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-emerald-500/30">
                    Filtro: {prompt.filterLabel}
                  </span>
                )}
              </div>
              <h2 className="mt-1 text-base font-extrabold text-white">
                {prompt.title}
              </h2>
              <p className="text-xs text-slate-400">{prompt.description}</p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-center text-xs">
            <div className="text-[10px] uppercase text-slate-400">
              Selecionadas
            </div>
            <div className="font-extrabold text-orange-400">
              {selectedUids.length} / {prompt.maxPick}
            </div>
          </div>
        </div>

        {/* Cards Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {prompt.matchingUids.length === 0 && (
            <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              Nenhuma carta revelada bate com o filtro ({prompt.filterLabel}).
              Confirme para mover as cartas restantes para{' '}
              {prompt.type === 'SEARCH_TOP_DECK' &&
              prompt.restDestination === 'drop'
                ? 'o Descarte'
                : 'o fundo do baralho'}
              .
            </div>
          )}

          <div className="flex flex-wrap items-stretch justify-center gap-4">
            {cardsToShow.map((inst) => {
              const isMatch = matchingSet.has(inst.uid);
              const isSelected = selectedUids.includes(inst.uid);

              return (
                <button
                  key={inst.uid}
                  type="button"
                  disabled={!isMatch}
                  data-testid="prompt-card"
                  data-match={isMatch ? 'true' : 'false'}
                  data-selected={isSelected ? 'true' : 'false'}
                  onClick={() =>
                    isMatch &&
                    handleToggleCard(
                      inst.uid,
                      prompt.maxPick,
                      inst.card.name,
                      cardsToShow
                    )
                  }
                  onMouseEnter={() => setHoveredCard(inst.card)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openZoomModal(inst.card);
                  }}
                  className={`group relative flex w-36 flex-col overflow-hidden rounded-xl border text-left transition duration-150 ${
                    isSelected
                      ? '-translate-y-1.5 border-emerald-400 bg-emerald-950/30 ring-2 ring-emerald-400/70 shadow-[0_0_24px_rgba(16,185,129,0.28)]'
                      : isMatch
                        ? 'cursor-pointer border-orange-400/80 bg-slate-950 ring-1 ring-orange-400/40 hover:-translate-y-1 hover:border-emerald-400'
                        : 'cursor-not-allowed border-slate-800 bg-slate-950/60 opacity-40 grayscale-[45%]'
                  }`}
                >
                  <div className="relative aspect-[63/88] w-full overflow-hidden">
                    <img
                      src={inst.card.localImage}
                      alt={inst.card.name}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div
                    className={`px-2 py-1 text-center text-[10px] font-black ${
                      isSelected
                        ? 'bg-emerald-500 text-slate-950'
                        : isMatch
                          ? 'bg-orange-500/20 text-orange-300'
                          : 'bg-slate-900 text-slate-500'
                    }`}
                  >
                    {isSelected
                      ? `✓ ${selectedBadgeText}`
                      : isMatch
                        ? 'COMPATÍVEL'
                        : nonMatchLabel}
                  </div>
                  <div className="p-2">
                    <p className="truncate text-xs font-bold text-white">
                      {inst.card.name}
                    </p>
                    <p className="truncate text-[10px] text-slate-400">
                      {inst.card.school ?? inst.card.cardType} · {inst.card.id}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/70 px-5 py-3">
          <span className="text-[11px] text-slate-400">
            Botão direito em qualquer carta abre o zoom ampliado.
          </span>
          <div className="flex items-center gap-2">
            {prompt.minPick === 0 && (
              <button
                type="button"
                onClick={() =>
                  resolvePrompt({ type: 'SELECT_CARDS', selectedUids: [] })
                }
                className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
              >
                Nenhuma
              </button>
            )}
            <button
              type="button"
              data-testid="prompt-confirm-btn"
              disabled={!canConfirm}
              onClick={() =>
                resolvePrompt({ type: 'SELECT_CARDS', selectedUids })
              }
              className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 shadow transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Confirmar Seleção ({selectedUids.length}) →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
