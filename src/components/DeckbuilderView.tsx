import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  DECK_SIZE,
  exportDeckAsJson,
  exportDeckAsText,
  MAX_EVENTS_PER_DECK,
  parseImportedDeck,
  validateDeck,
} from '../engine/deckValidator';
import {
  getManualSkillCardsInDeck,
  isCardSkillManual,
} from '../engine/skillParser';
import { useGameStore } from '../store/useGameStore';
import { CardZoomSidebar } from './CardZoomSidebar';

export function DeckbuilderView() {
  const cards = useGameStore((s) => s.cards);
  const cardMap = useGameStore((s) => s.cardMap);
  const decks = useGameStore((s) => s.decks);
  const editingDeckId = useGameStore((s) => s.editingDeckId);
  const selectEditingDeck = useGameStore((s) => s.selectEditingDeck);
  const createCustomDeck = useGameStore((s) => s.createCustomDeck);
  const duplicateDeck = useGameStore((s) => s.duplicateDeck);
  const deleteDeck = useGameStore((s) => s.deleteDeck);
  const renameEditingDeck = useGameStore((s) => s.renameEditingDeck);
  const addCardToEditingDeck = useGameStore((s) => s.addCardToEditingDeck);
  const removeCardFromEditingDeck = useGameStore(
    (s) => s.removeCardFromEditingDeck
  );
  const setEditingDeckEntries = useGameStore((s) => s.setEditingDeckEntries);
  const setHoveredCard = useGameStore((s) => s.setHoveredCard);
  const openZoomModal = useGameStore((s) => s.openZoomModal);
  const startNewMatch = useGameStore((s) => s.startNewMatch);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSet, setSelectedSet] = useState('ALL');
  const [selectedType, setSelectedType] = useState('ALL');
  const [selectedSchool, setSelectedSchool] = useState('ALL');
  const [showParallels, setShowParallels] = useState(false);

  const [ioModalOpen, setIoModalOpen] = useState(false);
  const [ioMode, setIoMode] = useState<'export-text' | 'export-json' | 'import'>(
    'export-text'
  );
  const [importInput, setImportInput] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);

  const editingDeck = decks.find((d) => d.id === editingDeckId) ?? decks[0];

  const validation = useMemo(
    () => validateDeck(editingDeck.entries, cardMap),
    [editingDeck.entries, cardMap]
  );

  const manualSkillCardsInDeck = useMemo(
    () => getManualSkillCardsInDeck(editingDeck.entries, cardMap),
    [editingDeck.entries, cardMap]
  );

  const countByCardId = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of editingDeck.entries) {
      map.set(e.cardId, e.count);
    }
    return map;
  }, [editingDeck.entries]);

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

  const filteredPool = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((card) => {
      if (!showParallels && card.isParallel) return false;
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
    searchQuery,
    selectedSet,
    selectedType,
    selectedSchool,
    showParallels,
  ]);

  const sortedDeckEntries = useMemo(() => {
    return [...editingDeck.entries]
      .filter((e) => e.count > 0)
      .sort((a, b) => {
        const ca = cardMap.get(a.cardId);
        const cb = cardMap.get(b.cardId);
        if (!ca || !cb) return 0;
        if (ca.cardType !== cb.cardType) {
          return ca.cardType === 'Character' ? -1 : 1;
        }
        return ca.id.localeCompare(cb.id);
      });
  }, [editingDeck.entries, cardMap]);

  const exportString = useMemo(() => {
    if (ioMode === 'export-json') return exportDeckAsJson(editingDeck);
    return exportDeckAsText(editingDeck, cardMap);
  }, [ioMode, editingDeck, cardMap]);

  function handleCopyExport() {
    navigator.clipboard.writeText(exportString);
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 1800);
  }

  function handleImportSubmit() {
    const res = parseImportedDeck(importInput, cardMap);
    if (res.errors.length > 0) {
      setImportErrors(res.errors);
      if (res.entries.length === 0) return;
    } else {
      setImportErrors([]);
    }
    setEditingDeckEntries(res.entries, res.name);
    setImportInput('');
    if (res.errors.length === 0) {
      setIoModalOpen(false);
    }
  }

  function handlePlayDeck() {
    setPlayError(null);
    const res = startNewMatch({ p1DeckId: editingDeck.id });
    if (!res.ok) {
      setPlayError(res.error ?? 'O deck não é válido para jogar.');
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto lg:h-[calc(100vh-56px)] lg:flex-row lg:overflow-hidden">
      {/* LEFT: Card Pool */}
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
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
            <span>
              Mostrando{' '}
              <strong className="text-white">{filteredPool.length}</strong>{' '}
              cartas — Clique esquerdo adiciona (+1), botão direito amplia
            </span>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedSet('ALL');
                setSelectedType('ALL');
                setSelectedSchool('ALL');
              }}
              className="text-orange-400 hover:text-orange-300"
            >
              Limpar filtros
            </button>
          </div>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-3 lg:max-h-none lg:flex-1">
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6">
            {filteredPool.map((card) => {
              const inDeck = countByCardId.get(card.id) ?? 0;
              const isManualSkill = isCardSkillManual(card);

              return (
                <div
                  key={card.id}
                  onClick={() => addCardToEditingDeck(card.id)}
                  onMouseEnter={() => setHoveredCard(card)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openZoomModal(card);
                  }}
                  className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-slate-900 transition hover:-translate-y-0.5 ${
                    inDeck > 0
                      ? 'border-orange-500/70 ring-1 ring-orange-500/30'
                      : 'border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="relative aspect-[63/88] w-full overflow-hidden bg-slate-950">
                    <img
                      src={card.localImage}
                      alt={card.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                    {inDeck > 0 && (
                      <div className="absolute right-1 top-1 rounded-md bg-orange-500 px-1.5 py-0.5 text-xs font-extrabold text-slate-950 shadow">
                        ×{inDeck}
                      </div>
                    )}
                  </div>
                  <div className="border-t border-slate-800 bg-slate-950/90 px-1.5 py-0.5 text-center text-[9px] font-bold text-slate-300">
                    {card.cardType === 'Event'
                      ? 'EVENTO'
                      : `S${card.stats.serve ?? '-'} R${card.stats.receive ?? '-'} T${card.stats.toss ?? '-'} A${card.stats.attack ?? '-'} B${card.stats.block ?? '-'}`}
                  </div>
                  <div className="p-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <p className="truncate text-[11px] font-bold text-white">
                        {card.name}
                      </p>
                      {isManualSkill && (
                        <span
                          data-testid="manual-skill-badge"
                          title="Esta carta possui habilidade específica ainda não automatizada (requer ajuste manual em partidas locais)."
                          className="shrink-0 rounded bg-amber-500/20 px-1 py-0.5 text-[8px] font-extrabold uppercase tracking-tight text-amber-300 ring-1 ring-amber-500/40"
                        >
                          Skill Manual
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[10px] text-slate-400">
                      {card.id}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* CENTER-RIGHT: Active Deck Editor Panel */}
      <div className="flex w-full shrink-0 flex-col border-t border-slate-800 bg-slate-900/60 lg:w-80 lg:border-l lg:border-t-0 xl:w-96">
        <div className="space-y-2.5 border-b border-slate-800 p-3">
          <div className="flex items-center justify-between gap-2">
            <select
              value={editingDeck.id}
              onChange={(e) => selectEditingDeck(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-white focus:border-orange-500 focus:outline-none"
            >
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => createCustomDeck('Novo Deck')}
              className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              + Novo
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {editingDeck.isPrebuilt ? (
              <div className="flex flex-1 items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200">
                <span>Deck Pronto (editar cria cópia)</span>
                <button
                  type="button"
                  onClick={() => duplicateDeck(editingDeck.id)}
                  className="font-bold text-amber-300 underline hover:text-white"
                >
                  Clonar
                </button>
              </div>
            ) : (
              <>
                <input
                  type="text"
                  value={editingDeck.name}
                  onChange={(e) => renameEditingDeck(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-semibold text-white focus:border-orange-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => deleteDeck(editingDeck.id)}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                >
                  Excluir
                </button>
              </>
            )}
          </div>

          {/* Official Validation Summary */}
          <div className="grid grid-cols-3 gap-1.5 text-center text-xs">
            <div
              className={`rounded-lg border px-2 py-1.5 ${
                validation.totalCards === DECK_SIZE
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
              }`}
            >
              <div className="text-[10px] uppercase opacity-75">Total</div>
              <div className="font-extrabold">
                {validation.totalCards}/{DECK_SIZE}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-2 py-1.5 text-sky-300">
              <div className="text-[10px] uppercase opacity-75">Pers.</div>
              <div className="font-extrabold">{validation.characterCount}</div>
            </div>
            <div
              className={`rounded-lg border px-2 py-1.5 ${
                validation.eventCount <= MAX_EVENTS_PER_DECK
                  ? 'border-slate-800 bg-slate-950/70 text-fuchsia-300'
                  : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
              }`}
            >
              <div className="text-[10px] uppercase opacity-75">Eventos</div>
              <div className="font-extrabold">
                {validation.eventCount}/{MAX_EVENTS_PER_DECK}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1 text-[10px] text-slate-400">
            Regra oficial: <strong className="text-slate-200">40 cartas</strong>, máx.{' '}
            <strong className="text-slate-200">8 Eventos</strong>, cópias repetidas{' '}
            <strong className="text-emerald-300">ilimitadas</strong>.
          </div>

          {validation.errors.length > 0 && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-2 text-[11px] text-rose-200">
              {validation.errors.map((err, i) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
          )}

          {manualSkillCardsInDeck.length > 0 && (
            <div
              data-testid="deckbuilder-manual-skill-note"
              className="rounded-lg border border-amber-500/35 bg-amber-950/30 p-2 text-[10px] text-amber-200"
            >
              <AlertTriangle
                className="mr-1 inline h-3.5 w-3.5 shrink-0 align-text-bottom text-amber-300"
                strokeWidth={1.75}
              />
              Contém{' '}
              <strong>{manualSkillCardsInDeck.length} carta(s)</strong> com{' '}
              <strong>Skill Manual</strong> (no modo Online o ajuste manual é
              desativado).
            </div>
          )}

          {playError && (
            <div className="rounded-lg border border-rose-500 bg-rose-950/70 p-2 text-[11px] text-rose-200">
              {playError}
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setIoMode('export-text');
                setImportErrors([]);
                setIoModalOpen(true);
              }}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              Importar / Exportar
            </button>
            <button
              type="button"
              onClick={handlePlayDeck}
              disabled={!validation.isValid}
              className="flex-1 rounded-lg bg-orange-500 px-2.5 py-1.5 text-xs font-extrabold text-slate-950 transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Jogar Deck →
            </button>
          </div>
        </div>

        {/* Deck Card List */}
        <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {sortedDeckEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
              Clique nas cartas à esquerda para montar seu deck de 40 cartas.
            </div>
          ) : (
            sortedDeckEntries.map((entry) => {
              const card = cardMap.get(entry.cardId);
              if (!card) return null;

              return (
                <div
                  key={entry.cardId}
                  onMouseEnter={() => setHoveredCard(card)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openZoomModal(card);
                  }}
                  className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/80 p-1.5 hover:border-slate-700"
                >
                  <img
                    src={card.localImage}
                    alt={card.name}
                    className="h-10 w-7 shrink-0 rounded object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span
                        className={`rounded px-1 text-[9px] font-bold ${
                          card.cardType === 'Event'
                            ? 'bg-fuchsia-500/20 text-fuchsia-300'
                            : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {card.cardType === 'Event'
                          ? 'EVT'
                          : card.position ?? 'CHR'}
                      </span>
                      <p className="truncate text-xs font-bold text-white">
                        {card.name}
                      </p>
                      {isCardSkillManual(card) && (
                        <span
                          title="Habilidade ainda não automatizada"
                          className="shrink-0 rounded bg-amber-500/20 px-1 py-0.5 text-[8px] font-extrabold uppercase text-amber-300 ring-1 ring-amber-500/35"
                        >
                          Skill Manual
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[10px] text-slate-400">
                      {card.id}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => removeCardFromEditingDeck(entry.cardId)}
                      className="flex h-6 w-6 items-center justify-center rounded bg-slate-800 text-xs font-bold text-slate-200 hover:bg-rose-600"
                    >
                      −
                    </button>
                    <span className="w-6 text-center text-xs font-extrabold text-orange-400">
                      {entry.count}
                    </span>
                    <button
                      type="button"
                      onClick={() => addCardToEditingDeck(entry.cardId)}
                      className="flex h-6 w-6 items-center justify-center rounded bg-slate-800 text-xs font-bold text-slate-200 hover:bg-emerald-600"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT: Card Inspector */}
      <CardZoomSidebar />

      {/* Import / Export Modal */}
      {ioModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setIoModalOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">
                Importar / Exportar Deck
              </h3>
              <button
                type="button"
                onClick={() => setIoModalOpen(false)}
                className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700"
              >
                Fechar
              </button>
            </div>

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setIoMode('export-text')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  ioMode === 'export-text'
                    ? 'bg-orange-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                Exportar Texto
              </button>
              <button
                type="button"
                onClick={() => setIoMode('export-json')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  ioMode === 'export-json'
                    ? 'bg-orange-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                Exportar JSON
              </button>
              <button
                type="button"
                onClick={() => setIoMode('import')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  ioMode === 'import'
                    ? 'bg-orange-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                Importar Texto / JSON
              </button>
            </div>

            {ioMode !== 'import' ? (
              <div className="mt-3 space-y-3">
                <textarea
                  readOnly
                  value={exportString}
                  rows={12}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleCopyExport}
                    className="rounded-lg bg-orange-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-orange-400"
                  >
                    {copyFeedback ? 'Copiado!' : 'Copiar'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-slate-400">
                  Cole um deck em JSON ou formato texto (ex:{' '}
                  <code className="text-orange-300">6x HV-D01-001-EN</code> por
                  linha):
                </p>
                <textarea
                  value={importInput}
                  onChange={(e) => setImportInput(e.target.value)}
                  rows={10}
                  placeholder={`# Meu Deck Karasuno\n6x HV-D01-001-EN\n6x HV-D01-002-EN\n...`}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-200 placeholder-slate-600 focus:border-orange-500 focus:outline-none"
                />
                {importErrors.length > 0 && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-2.5 text-xs text-rose-200">
                    {importErrors.map((err, i) => (
                      <div key={i}>• {err}</div>
                    ))}
                  </div>
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleImportSubmit}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    Importar para o Deck
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
