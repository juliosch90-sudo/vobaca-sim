import { useEffect, type ComponentType, type SVGProps } from 'react';
import { BgmControl, BgmPanelHost } from './components/BgmControl';
import { CardZoomModal } from './components/CardZoomModal';
import { CourtBoardView } from './components/CourtBoardView';
import { DatabaseView } from './components/DatabaseView';
import { DeckbuilderView } from './components/DeckbuilderView';
import { HomeLobbyView } from './components/HomeLobbyView';
import {
  AlertTriangleIcon,
  BookDatabaseIcon,
  LayersIcon,
  PlayCircleIcon,
  PlayIcon,
  VolleyballIcon,
} from './components/LobbyIcons';
import { SoundControl } from './components/SoundControl';
import { type AppTab, useGameStore } from './store/useGameStore';
import { bgmEngine } from './utils/bgmEngine';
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

  const isInActiveMatch = activeTab === 'PLAY' && game !== null;

  useEffect(() => {
    soundEngine.initUnlockListeners();
    bgmEngine.init();
    void loadCardCatalog().then(() => {
      tryAutoReconnectOnline();
    });
  }, [loadCardCatalog, tryAutoReconnectOnline]);

  useEffect(() => {
    bgmEngine.setInLobby(!isInActiveMatch);
  }, [isInActiveMatch]);

  const navItems: {
    id: AppTab;
    label: string;
    icon: ComponentType<SVGProps<SVGSVGElement>>;
    badge?: string;
  }[] = [
    { id: 'HOME', label: 'Jogar (Lobby)', icon: PlayCircleIcon },
    {
      id: 'DECKBUILDER',
      label: 'Deckbuilder',
      icon: LayersIcon,
      badge: String(deckCount),
    },
    {
      id: 'DATABASE',
      label: 'Base de Cartas',
      icon: BookDatabaseIcon,
      badge: totalCards > 0 ? String(totalCards) : undefined,
    },
  ];

  return (
    <div
      className={
        isInActiveMatch
          ? 'flex min-h-screen flex-col overflow-x-hidden bg-[#0d0f14] text-slate-100 lg:h-screen lg:overflow-hidden'
          : 'flex h-screen flex-col overflow-hidden bg-[#0d0f14] text-slate-100'
      }
    >
      {/* Global Navigation Bar (hidden during active match so Court uses a single integrated header) */}
      {!isInActiveMatch && (
        <header className="relative z-30 flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-white/[0.08] bg-[#0d0f14]/95 px-2.5 py-1.5 backdrop-blur md:h-12 md:flex-nowrap md:px-4 md:py-0">
          <div className="order-1 flex min-w-0 items-center gap-3 md:gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('HOME')}
              className="group flex shrink-0 items-center gap-2 text-left transition hover:opacity-95 md:gap-2.5"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded border border-orange-500/35 bg-orange-500/12 text-orange-400">
                <VolleyballIcon className="h-4 w-4" />
              </span>
              <div className="leading-none">
                <h1 className="font-display text-[17px] font-extrabold italic leading-none tracking-wider text-white">
                  <span className="text-orange-500">VOBACA</span> SIM
                </h1>
                <p className="mt-0.5 hidden text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-500 sm:block">
                  Haikyu!! Vobaca!! BREAK
                </p>
              </div>
            </button>
          </div>

          <nav className="order-3 flex w-full items-center gap-0.5 border-t border-white/[0.06] pt-1 md:order-2 md:ml-2 md:h-12 md:w-auto md:flex-1 md:gap-1 md:border-t-0 md:pt-0">
            {navItems.map((item) => {
              const isActive =
                activeTab === item.id ||
                (item.id === 'HOME' && activeTab === 'PLAY' && !game);
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`nav-tab-${item.id}`}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative flex flex-1 items-center justify-center gap-1 rounded px-1.5 py-1.5 text-[11px] font-semibold transition md:h-full md:flex-none md:justify-start md:gap-1.5 md:rounded-none md:px-3 md:py-0 md:text-xs ${
                    isActive
                      ? 'bg-orange-500/[0.08] text-orange-300'
                      : 'text-slate-400 hover:bg-white/[0.03] hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                  {item.badge && (
                    <span
                      className={`font-display rounded px-1 py-0.5 text-[10px] font-bold leading-none md:px-1.5 md:text-[11px] ${
                        isActive
                          ? 'bg-orange-500/20 text-orange-200'
                          : 'bg-white/[0.06] text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-orange-500"
                    />
                  )}
                </button>
              );
            })}

            {game && activeTab !== 'PLAY' && (
              <button
                type="button"
                data-testid="nav-resume-match"
                onClick={() => setActiveTab('PLAY')}
                className="ml-1 flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/12 px-2 py-1 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500/20 md:gap-1.5 md:px-2.5 md:text-xs"
              >
                <PlayIcon className="h-3 w-3" />
                <span>Em Quadra</span>
              </button>
            )}
          </nav>

          <div className="order-2 flex shrink-0 items-center gap-1.5 md:order-3 md:gap-2">
            <SoundControl testId="header-sound-btn" />
            <BgmControl testId="header-bgm-btn" />
          </div>
        </header>
      )}

      {/* Active Workspace View */}
      <main
        className={
          isInActiveMatch
            ? 'min-h-0 flex-1 lg:overflow-hidden'
            : 'min-h-0 flex-1 overflow-hidden'
        }
      >
        {!catalogLoaded ? (
          <div
            data-testid="catalog-loading"
            className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center"
          >
            {catalogError ? (
              <>
                <AlertTriangleIcon className="h-8 w-8 text-rose-400" />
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
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-orange-500/30 border-t-orange-500" />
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

      {/* Persistent Lobby BGM Popover & Visible Mini-Dock (supports smooth 600ms court fade-out) */}
      <BgmPanelHost />

      {/* Global Centered Enlarged Card Zoom Modal */}
      <CardZoomModal />
    </div>
  );
}

export default App;
