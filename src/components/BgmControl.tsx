import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { bgmEngine } from '../utils/bgmEngine';
import {
  CloseIcon,
  HeadphonesIcon,
  PauseIcon,
  PlayIcon,
  TrashIcon,
  UploadIcon,
  YoutubeIcon,
} from './LobbyIcons';

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  setVolume: (v: number) => void;
  loadVideoById: (id: string) => void;
  destroy: () => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => resolve();
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

interface BgmControlProps {
  testId?: string;
}

export function BgmControl({ testId = 'header-bgm-btn' }: BgmControlProps) {
  const bgm = useSyncExternalStore(bgmEngine.subscribe, bgmEngine.getSnapshot);
  const [ytInput, setYtInput] = useState(bgm.youtubeUrlOrId);
  const [ytCollapsed, setYtCollapsed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const lastVideoIdRef = useRef<string | null>(null);

  useEffect(() => {
    setYtInput(bgm.youtubeUrlOrId);
  }, [bgm.youtubeUrlOrId]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (!bgm.panelOpen) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-bgm-trigger="true"]')) return;
      if (containerRef.current && !containerRef.current.contains(target)) {
        bgmEngine.setPanelOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [bgm.panelOpen]);

  // Mount YouTube IFrame API ONLY when user explicitly activates YouTube Radio with a valid videoId
  const shouldMountYouTube =
    bgm.sourceMode === 'youtube' && bgm.enabled && Boolean(bgm.youtubeVideoId);

  useEffect(() => {
    if (!shouldMountYouTube || !bgm.youtubeVideoId) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
        lastVideoIdRef.current = null;
        bgmEngine.registerYouTubeBridge(null);
      }
      return;
    }

    let cancelled = false;
    const videoId = bgm.youtubeVideoId;

    void loadYouTubeIframeApi().then(() => {
      if (cancelled || !window.YT?.Player || !ytHostRef.current) return;

      if (ytPlayerRef.current) {
        if (lastVideoIdRef.current !== videoId) {
          lastVideoIdRef.current = videoId;
          ytPlayerRef.current.loadVideoById(videoId);
        }
        return;
      }

      lastVideoIdRef.current = videoId;
      const player = new window.YT.Player(ytHostRef.current, {
        videoId,
        width: '100%',
        height: '150',
        playerVars: {
          autoplay: 1,
          loop: 1,
          playlist: videoId,
          rel: 0,
          modestbranding: 1,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            const target = e.target;
            target.setVolume(Math.round(bgmEngine.getSnapshot().volume * 100));
            bgmEngine.registerYouTubeBridge({
              play: () => {
                try {
                  target.playVideo();
                } catch {
                  // ignore
                }
              },
              pause: () => {
                try {
                  target.pauseVideo();
                } catch {
                  // ignore
                }
              },
              setVolumePercent: (pct) => {
                try {
                  target.setVolume(pct);
                } catch {
                  // ignore
                }
              },
            });
          },
          onStateChange: (e) => {
            if (cancelled) return;
            const states = window.YT?.PlayerState;
            if (!states) return;
            if (e.data === states.PLAYING) {
              bgmEngine.notifyYouTubePlaying(true);
            } else if (e.data === states.PAUSED || e.data === states.ENDED) {
              bgmEngine.notifyYouTubePlaying(false);
            }
          },
        },
      });
      ytPlayerRef.current = player;
    });

    return () => {
      cancelled = true;
    };
  }, [shouldMountYouTube, bgm.youtubeVideoId]);

  const volPercent = Math.round(bgm.volume * 100);
  const isActive = bgm.enabled && (bgm.playing || bgm.awaitingGesture);

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        data-testid={testId}
        data-bgm-trigger="true"
        onClick={() => bgmEngine.togglePanel()}
        title="Configurar Música do Lobby (BGM independente dos efeitos sonoros)"
        className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition ${
          isActive
            ? 'border-orange-500/45 bg-orange-500/12 text-orange-200 hover:bg-orange-500/20'
            : 'border-white/10 bg-[#14171f] text-slate-300 hover:border-white/20 hover:text-white'
        }`}
      >
        <HeadphonesIcon className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden sm:inline">Música do Lobby</span>
        {bgm.playing && (
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-emerald-400"
          />
        )}
      </button>

      {/* Popover panel — kept mounted with CSS visibility when YouTube is actively playing so audio continues when closed */}
      <div
        data-testid="lobby-bgm-popover"
        className={`absolute right-0 top-full z-50 mt-2 w-80 rounded-md border border-white/12 bg-[#14171f]/98 p-3.5 shadow-[0_18px_42px_rgba(0,0,0,0.72)] backdrop-blur ${
          bgm.panelOpen
            ? 'block'
            : shouldMountYouTube
              ? 'pointer-events-none fixed -left-[9999px] top-0 opacity-0'
              : 'hidden'
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/8 pb-2.5">
          <div className="flex items-center gap-2">
            <HeadphonesIcon className="h-4 w-4 text-orange-400" />
            <div>
              <h4 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                Trilha do Lobby (BGM)
              </h4>
              <p className="text-[10px] text-slate-400">
                Fade-out automático ao entrar em quadra
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar Trilha do Lobby"
            onClick={() => bgmEngine.setPanelOpen(false)}
            className="rounded p-1 text-slate-400 transition hover:bg-white/5 hover:text-white"
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Independent BGM Play/Pause + Volume */}
        <div className="mt-3 flex items-center gap-2.5 rounded border border-white/8 bg-[#0d0f14] p-2.5">
          <button
            type="button"
            data-testid="bgm-play-pause-btn"
            onClick={() => bgmEngine.togglePlayPause()}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded border transition ${
              bgm.enabled
                ? 'border-orange-500/60 bg-orange-500 text-slate-950 hover:bg-orange-400'
                : 'border-white/15 bg-[#1b202b] text-slate-200 hover:border-orange-500/50'
            }`}
            title={bgm.enabled ? 'Pausar trilha' : 'Tocar trilha'}
          >
            {bgm.enabled && bgm.playing ? (
              <PauseIcon className="h-3.5 w-3.5" />
            ) : (
              <PlayIcon className="h-3.5 w-3.5" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-200">
                Volume da Música
              </span>
              <span className="font-mono text-[10px] font-bold text-orange-300">
                {volPercent}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={volPercent}
              aria-label="Volume da música do Lobby"
              onChange={(e) => bgmEngine.setVolume(Number(e.target.value) / 100)}
              className="h-1.5 w-full cursor-pointer accent-orange-500"
            />
          </div>
        </div>

        {/* Source tabs */}
        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded border border-white/8 bg-[#0d0f14] p-1">
          <button
            type="button"
            data-testid="bgm-source-local-btn"
            onClick={() => bgmEngine.setSourceMode('local')}
            className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px] font-bold transition ${
              bgm.sourceMode === 'local'
                ? 'bg-[#1f2430] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <UploadIcon className="h-3.5 w-3.5" />
            <span>Arquivo Local</span>
          </button>
          <button
            type="button"
            data-testid="bgm-source-youtube-btn"
            onClick={() => bgmEngine.setSourceMode('youtube')}
            className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px] font-bold transition ${
              bgm.sourceMode === 'youtube'
                ? 'bg-[#1f2430] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <YoutubeIcon className="h-3.5 w-3.5" />
            <span>Rádio YouTube</span>
          </button>
        </div>

        {bgm.sourceMode === 'local' ? (
          <div className="mt-3 space-y-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void bgmEngine.setLocalFile(f);
                e.target.value = '';
              }}
            />

            <div className="rounded border border-white/8 bg-[#0d0f14] p-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-slate-200">
                  {bgm.localFileName || 'Nenhuma faixa selecionada'}
                </span>
                {bgm.hasLocalFile && (
                  <button
                    type="button"
                    onClick={() => void bgmEngine.clearLocalFile()}
                    title="Remover faixa salva"
                    className="rounded p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                Salvo localmente no navegador (IndexedDB). Aceita{' '}
                <code className="text-slate-300">.mp3</code>,{' '}
                <code className="text-slate-300">.ogg</code> e{' '}
                <code className="text-slate-300">.wav</code>.
              </p>
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                data-testid="bgm-upload-local-btn"
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded border border-orange-500/40 bg-orange-500/15 px-3 py-1.5 text-[11px] font-bold text-orange-200 transition hover:bg-orange-500/25"
              >
                <UploadIcon className="h-3.5 w-3.5" />
                <span>{bgm.hasLocalFile ? 'Trocar arquivo' : 'Escolher arquivo'}</span>
              </button>
              <button
                type="button"
                onClick={() => void bgmEngine.tryDefaultRoyaltyFreeTrack()}
                title="Carrega /audio/lobby-bgm.mp3 se hospedado no servidor"
                className="rounded border border-white/10 bg-[#1a1e28] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-white/20 hover:text-white"
              >
                Padrão
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-2.5">
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                URL ou ID do YouTube (Desligada por padrão)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  data-testid="bgm-youtube-input"
                  value={ytInput}
                  onChange={(e) => {
                    setYtInput(e.target.value);
                    bgmEngine.setYouTubeInput(e.target.value);
                  }}
                  placeholder="https://youtu.be/... ou ID"
                  className="min-w-0 flex-1 rounded border border-white/12 bg-[#0d0f14] px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-orange-500 focus:outline-none"
                />
                <button
                  type="button"
                  data-testid="bgm-youtube-activate-btn"
                  onClick={() => bgmEngine.activateYouTubeTrack(ytInput)}
                  className="rounded bg-orange-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 transition hover:bg-orange-400"
                >
                  Ativar
                </button>
              </div>
            </div>

            {shouldMountYouTube && (
              <div className="overflow-hidden rounded border border-white/10 bg-black">
                <div className="flex items-center justify-between border-b border-white/10 bg-[#0d0f14] px-2.5 py-1 text-[10px] text-slate-400">
                  <span>Player oficial YouTube</span>
                  <button
                    type="button"
                    onClick={() => setYtCollapsed((v) => !v)}
                    className="font-semibold text-orange-300 hover:underline"
                  >
                    {ytCollapsed ? 'Mostrar player' : 'Recolher'}
                  </button>
                </div>
                <div
                  className={
                    ytCollapsed
                      ? 'h-0 overflow-hidden opacity-0'
                      : 'h-[150px] w-full'
                  }
                >
                  <div ref={ytHostRef} className="h-full w-full" />
                </div>
              </div>
            )}
          </div>
        )}

        {bgm.awaitingGesture && bgm.enabled && (
          <p className="mt-2.5 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
            Clique em qualquer lugar da página ou em Play para iniciar o áudio
            (política de autoplay do navegador).
          </p>
        )}

        {bgm.statusMessage && (
          <p className="mt-2.5 rounded border border-white/10 bg-[#0d0f14] px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-300">
            {bgm.statusMessage}
          </p>
        )}
      </div>
    </div>
  );
}
