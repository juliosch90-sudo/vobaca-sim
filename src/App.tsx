import { useEffect } from 'react';
import { CardZoomModal } from './components/CardZoomModal';
import { CourtBoardView } from './components/CourtBoardView';
import { DatabaseView } from './components/DatabaseView';
import { DeckbuilderView } from './components/DeckbuilderView';
import { HomeLobbyView } from './components/HomeLobbyView';
import { SoundControl } from './components/SoundControl';
import { type AppTab, useGameStore } from './store/useGameStore';
import { soundEngine } from './utils/soundEngine';

export function App() {
  const activeTab = useGameStore((s) => s.activeTab);
  const setActiveTab = useGameStore((s) => s.setActiveTab);
  const game = useGameStore((s) => s.game);
  const totalCards = useGameStore((s) => s.cards.length);
  const deckCount = useGameStore((s) => s.decks.length);
  const catalogLoaded = useGameStore((s) => s.catalogLoaded);
  const catalogError = useGameStore((s) => s.catalogError);
  const loadCardCatalog = useGameStore((s) => s.loadCardCatalog);
  const tryAutoReconnectOnline = useGameStore((s) => s.tryAutoReconnectOnline);

  useEffect(() => {
    soundEngine.initUnlockListeners();
    void loadCardCatalog().then(() => {
      tryAutoReconnectOnline();
    });
  }, [loadCardCatalog, tryAutoReconnectOnline]);

  const isInActiveMatch = activeTab === 'PLAY' && game !== null;

  const navItems: { id: AppTab; label: string; badge?: string }[] = [
    { id: 'HOME', label: '🏐 Jogar (Lobby)' },
    { id: 'DECKBUILDER', label: '🃏 Deckbuilder', badge: String(deckCount) },
    { id: 'DATABASE', label: '📚 Base de Cartas', badge: String(totalCards) },
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#090d16] text-slate-100">
      {/* Global Navigation Bar (hidden during active match so Court uses a single integrated header) */}
      {!isInActiveMatch && (
        <header className="relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-orange-500/20 bg-[#0b101b]/95 px-4 shadow-[0_4px_20px_rgba(0,0,0,0.45)] backdrop-blur">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('HOME')}
              className="group flex items-center gap-2.5 text-left transition hover:opacity-95"
            >
              <span className="clip-slant-both flex h-8 w-9 items-center justify-center bg-gradient-to-br from-orange-500 to-amber-500 text-base shadow-[0_0_16px_rgba(249,115,22,0.35)]">
                🏐
              </span>
              <div>
                <h1 className="font-display text-lg font-extrabold italic leading-none tracking-wider text-white">
                  <span className="text-orange-500">VOBACA</span> SIM
                </h1>
                <p className="hidden text-[10px] font-medium tracking-wide text-slate-400 sm:block">
                  Simulador Haikyu!! Vobaca!! BREAK
                </p>
              </div>
            </button>

            <nav className="ml-2 flex items-center gap-1 rounded-xl border border-slate-800/90 bg-slate-900/90 p-1">
              {navItems.map((item) => {
                const isActive =
                  activeTab === item.id ||
                  (item.id === 'HOME' && activeTab === 'PLAY' && !game);
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`nav-tab-${item.id}`}
                    onClick={() => setActiveTab(item.id)}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      isActive
                        ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 shadow-[0_0_14px_rgba(249,115,22,0.35)]'
                        : 'text-slate-300 hover:bg-slate-800/90 hover:text-white'
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.badge && (
                      <span
                        className={`font-display rounded px-1.5 py-0.5 text-[11px] font-extrabold leading-none ${
                          isActive
                            ? 'bg-slate-950/20 text-slate-950'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}

              {game && activeTab !== 'PLAY' && (
                <button
                  type="button"
                  data-testid="nav-resume-match"
                  onClick={() => setActiveTab('PLAY')}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-extrabold text-emerald-300 ring-1 ring-emerald-500/40 transition hover:bg-emerald-500/30"
                >
                  <span>▶ Em Quadra</span>
                </button>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <SoundControl testId="header-sound-btn" />
            <span className="hidden rounded-md border border-slate-800 bg-slate-900/80 px-2.5 py-1 md:inline-block">
              Botão direito ou tecla{' '}
              <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-bold text-slate-200">
                Z
              </kbd>{' '}
              amplia a carta
            </span>
          </div>
        </header>
      )}

      {/* Active Workspace View */}
      <main className="min-h-0 flex-1 overflow-hidden">
        {!catalogLoaded ? (
          <div
            data-testid="catalog-loading"
            className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center"
          >
            {catalogError ? (
              <>
                <div className="text-3xl">⚠️</div>
                <p className="font-display text-xl font-extrabold uppercase text-rose-300">
                  Erro ao carregar catálogo de cartas
                </p>
                <p className="max-w-md text-xs text-slate-400">{catalogError}</p>
                <button
                  type="button"
                  onClick={() => void loadCardCatalog()}
                  className="clip-slant-both font-display mt-1 bg-orange-500 px-5 py-2 text-sm font-extrabold uppercase italic text-slate-950 hover:bg-orange-400"
                >
                  Tentar novamente
                </button>
              </>
            ) : (
              <>
                <div className="h-9 w-9 animate-spin rounded-full border-2 border-orange-500/30 border-t-orange-500" />
                <p className="font-display text-base font-extrabold uppercase tracking-widest text-slate-300">
                  Carregando catálogo VOBACA!! BREAK...
                </p>
              </>
            )}
          </div>
        ) : (
          <>
            {activeTab === 'HOME' && <HomeLobbyView />}
            {activeTab === 'PLAY' &&
              (game ? <CourtBoardView /> : <HomeLobbyView />)}
            {activeTab === 'DECKBUILDER' && <DeckbuilderView />}
            {activeTab === 'DATABASE' && <DatabaseView />}
          </>
        )}
      </main>

      {/* Global Centered Enlarged Card Zoom Modal */}
      <CardZoomModal />
    </div>
  );
}

export default App;
