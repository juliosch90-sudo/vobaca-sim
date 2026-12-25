import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useGameStore } from '../store/useGameStore';
import { CardZoomSidebar } from './CardZoomSidebar';

export function DatabaseView() {
  const cards = useGameStore((s) => s.cards);
  const setHoveredCard = useGameStore((s) => s.setHoveredCard);
  const openZoomModal = useGameStore((s) => s.openZoomModal);
  const databaseCardIdFilter = useGameStore((s) => s.databaseCardIdFilter);
  const databaseCardIdFilterLabel = useGameStore(
    (s) => s.databaseCardIdFilterLabel
  );
  const clearDatabaseCardIdFilter = useGameStore(
    (s) => s.clearDatabaseCardIdFilter
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSet, setSelectedSet] = useState('ALL');
  const [selectedType, setSelectedType] = useState('ALL');
  const [selectedSchool, setSelectedSchool] = useState('ALL');
  const [showParallels, setShowParallels] = useState(true);

  const sets = useMemo(
    () => Array.from(new Set(cards.map((c) => c.set))),
    [cards]
  );
  const schools = useMemo(() => {
    const tokens = new Set<string>();
    for (const c of cards) {
      if (!c.school) continue;
      for (const part of c.school.split('/')) {
        const trimmed = part.trim();
        if (trimmed) tokens.add(trimmed);
      }
    }
    return Array.from(tokens).sort();
  }, [cards]);

  const activeIdSet = useMemo(
    () =>
      databaseCardIdFilter && databaseCardIdFilter.length > 0
        ? new Set(databaseCardIdFilter)
        : null,
    [databaseCardIdFilter]
  );

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((card) => {
      if (activeIdSet && !activeIdSet.has(card.id)) return false;
      if (!activeIdSet && !showParallels && card.isParallel) return false;
      if (selectedSet !== 'ALL' && card.set !== selectedSet) return false;
      if (selectedType !== 'ALL' && card.cardType !== selectedType) return false;
      if (selectedSchool !== 'ALL') {
        const cardSchools = (card.school ?? '')
          .split('/')
          .map((s) => s.trim().toLowerCase());
        if (!cardSchools.includes(selectedSchool.toLowerCase())) return false;
      }
      if (!q) return true;
      return (
        card.name.toLowerCase().includes(q) ||
        (card.nameJa?.toLowerCase().includes(q) ?? false) ||
        card.id.toLowerCase().includes(q) ||
        card.cardNo.toLowerCase().includes(q) ||
        card.skillText.toLowerCase().includes(q) ||
        (card.skillJa?.toLowerCase().includes(q) ?? false) ||
        (card.affiliation?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    cards,
    activeIdSet,
    searchQuery,
    selectedSet,
    selectedType,
    selectedSchool,
    showParallels,
  ]);

  return (
    <div className="flex h-full flex-col overflow-y-auto lg:h-[calc(100vh-56px)] lg:flex-row lg:overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col lg:overflow-hidden">
        <div className="border-b border-slate-800 bg-slate-900/80 p-3">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar nome, código, habilidade..."
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-orange-500 focus:outline-none sm:col-span-2"
            />
            <select
              value={selectedSchool}
              onChange={(e) => setSelectedSchool(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-orange-500 focus:outline-none"
            >
              <option value="ALL">Todas as Escolas</option>
              {schools.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-orange-500 focus:outline-none"
            >
              <option value="ALL">Todos os Tipos</option>
              <option value="Character">Character</option>
              <option value="Event">Event</option>
            </select>
            <select
              value={selectedSet}
              onChange={(e) => setSelectedSet(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-orange-500 focus:outline-none"
            >
              <option value="ALL">Todos os Sets</option>
              {sets.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-300">
              <span>Paralelas</span>
              <input
                type="checkbox"
                checked={showParallels}
                onChange={(e) => setShowParallels(e.target.checked)}
                className="accent-orange-500"
              />
            </label>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div>
              Mostrando{' '}
              <strong
                data-testid="database-filtered-count"
                className="text-orange-400"
              >
                {filteredCards.length}
              </strong>{' '}
              / {cards.length} cartas — Clique ou botão direito para ampliar no
              centro
            </div>
            {activeIdSet && (
              <div
                data-testid="database-card-id-filter-chip"
                className="inline-flex items-center gap-2 rounded border border-orange-500/45 bg-orange-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-orange-200"
              >
                <span>
                  Filtro: {databaseCardIdFilterLabel ?? 'Cartas selecionadas'} (
                  {activeIdSet.size})
                </span>
                <button
                  type="button"
                  data-testid="clear-card-id-filter-btn"
                  onClick={clearDatabaseCardIdFilter}
                  className="inline-flex items-center gap-1 rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-bold text-orange-100 transition hover:bg-orange-500/35"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                  <span>Limpar filtro ({cards.length})</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 p-3 lg:overflow-y-auto">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6">
            {filteredCards.map((card) => (
              <div
                key={card.id}
                onMouseEnter={() => setHoveredCard(card)}
                onClick={() => openZoomModal(card)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openZoomModal(card);
                }}
                className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 transition hover:-translate-y-0.5 hover:border-orange-500/70"
              >
                <div className="aspect-[63/88] w-full overflow-hidden bg-slate-950">
                  <img
                    src={card.localImage}
                    alt={card.name}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                </div>
                <div className="p-2">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span className="truncate">{card.id}</span>
                    <span className="font-bold text-amber-400">
                      {card.rarity}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs font-bold text-white">
                    {card.name}
                  </p>
                  <p className="truncate text-[10px] text-slate-400">
                    {card.affiliation ?? card.cardType}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <CardZoomSidebar />
    </div>
  );
}
