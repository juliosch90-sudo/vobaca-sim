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
  const tryAutoReconnectOnline = useGameStore((s) => s.tryAutoReconnectOnline);

  useEffect(() => {
    soundEngine.initUnlockListeners();
    tryAutoReconnectOnline();
  }, [tryAutoReconnectOnline]);

  const navItems: { id: AppTab; label: string; badge?: string }[] = [
    { id: 'HOME', label: '🏐 Jogar (Lobby)' },
    { id: 'DECKBUILDER', label: '🃏 Deckbuilder', badge: String(deckCount) },
    { id: 'DATABASE', label: '📚 Base de Cartas', badge: String(totalCards) },
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Navigation Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-950/95 px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('HOME')}
            className="flex items-center gap-2 text-left transition hover:opacity-90"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-amber-500 text-base shadow">
              🏐
            </span>
            <div>
              <h1 className="text-sm font-black tracking-tight text-white">
                <span className="text-orange-500">VOBACA</span> SIM
              </h1>
              <p className="hidden text-[10px] text-slate-400 sm:block">
                Simulador Haikyu!! Vobaca!! BREAK
              </p>
            </div>
          </button>

          <nav className="ml-2 flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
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
                      ? 'bg-orange-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.badge && (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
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
          <span className="hidden rounded-md border border-slate-800 bg-slate-900 px-2 py-1 md:inline-block">
            Botão direito ou tecla{' '}
            <kbd className="rounded bg-slate-800 px-1 text-slate-200">Z</kbd>{' '}
            amplia a carta
          </span>
        </div>
      </header>

      {/* Active Workspace View */}
      <main className="min-h-0 flex-1 overflow-hidden">
        {activeTab === 'HOME' && <HomeLobbyView />}
        {activeTab === 'PLAY' && (game ? <CourtBoardView /> : <HomeLobbyView />)}
        {activeTab === 'DECKBUILDER' && <DeckbuilderView />}
        {activeTab === 'DATABASE' && <DatabaseView />}
      </main>

      {/* Global Centered Enlarged Card Zoom Modal */}
      <CardZoomModal />
    </div>
  );
}

export default App;
