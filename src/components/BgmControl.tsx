import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { bgmEngine, DEFAULT_YOUTUBE_PRESET } from '../utils/bgmEngine';
import {
  CloseIcon,
  HeadphonesIcon,
  LinkIcon,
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
          host?: string;
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number }) => void;
            onError?: (e: { data: number }) => void;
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
  unMute: () => void;
  setVolume: (v: number) => void;
  getPlayerState: () => number;
  getIframe?: () => HTMLIFrameElement;
  loadVideoById: (opts: { videoId: string } | string) => void;
  destroy: () => void;
}

const YT_BLOCKED_MSG =
  'YouTube bloqueado ou indisponível — use um arquivo local (.mp3).';

const YT_API_TIMEOUT_MS = 2500;
let ytApiPromise: Promise<boolean> | null = null;
let ytApiFailed = false;

function loadYouTubeIframeApi(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.YT?.Player) return Promise.resolve(true);
  if (ytApiFailed) return Promise.resolve(false);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      if (!ok) {
        ytApiFailed = true;
      }
      resolve(ok);
    };

    const timeoutId = window.setTimeout(() => finish(false), YT_API_TIMEOUT_MS);

    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      try {
        prev?.();
      } catch {
        // ignore
      }
      finish(Boolean(window.YT?.Player));
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (existing) {
      existing.addEventListener('error', () => finish(false), { once: true });
    } else {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => finish(false);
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
  const isActive = bgm.enabled && (bgm.playing || bgm.awaitingGesture);

  return (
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
  );
}

/**
 * Mounted at root level in App.tsx so the YouTube player never unmounts abruptly
 * when entering CourtBoardView, allowing the 600ms fade-out + pauseVideo() and
 * fade-in resume on returning to Lobby to work seamlessly.
 */
export function BgmPanelHost() {
  const bgm = useSyncExternalStore(bgmEngine.subscribe, bgmEngine.getSnapshot);
  const [ytInput, setYtInput] = useState(bgm.youtubeUrlOrId);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [ytHost, setYtHost] = useState<
    'https://www.youtube-nocookie.com' | 'https://www.youtube.com'
  >('https://www.youtube-nocookie.com');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const lastVideoIdRef = useRef<string | null>(null);
  const lastHostRef = useRef<string | null>(null);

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

  // Mount YouTube IFrame API when YouTube mode is active (enabled or popover open in YouTube tab)
  const shouldMountYouTube =
    bgm.sourceMode === 'youtube' &&
    Boolean(bgm.youtubeVideoId) &&
    (bgm.enabled || bgm.panelOpen);

  useEffect(() => {
    if (!shouldMountYouTube || !bgm.youtubeVideoId) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        if (ytHostRef.current) ytHostRef.current.innerHTML = '';
        ytPlayerRef.current = null;
        lastVideoIdRef.current = null;
        lastHostRef.current = null;
        bgmEngine.registerYouTubeBridge(null);
      }
      return;
    }

    let cancelled = false;
    let readyWatchdog: number | null = null;
    const videoId = bgm.youtubeVideoId;

    void loadYouTubeIframeApi().then((loaded) => {
      if (cancelled) return;
      if (!loaded || !window.YT?.Player || !ytHostRef.current) {
        bgmEngine.notifyYouTubeError(YT_BLOCKED_MSG);
        return;
      }

      // If host changed (fallback from youtube-nocookie to youtube.com), rebuild player cleanly
      if (ytPlayerRef.current && lastHostRef.current !== ytHost) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        if (ytHostRef.current) ytHostRef.current.innerHTML = '';
        ytPlayerRef.current = null;
        lastVideoIdRef.current = null;
        bgmEngine.registerYouTubeBridge(null);
      }

      if (ytPlayerRef.current) {
        if (lastVideoIdRef.current !== videoId) {
          lastVideoIdRef.current = videoId;
          try {
            ytPlayerRef.current.loadVideoById({ videoId });
            if (!bgmEngine.getSnapshot().enabled || !bgmEngine.hasUserGesture()) {
              ytPlayerRef.current.pauseVideo();
            }
          } catch {
            bgmEngine.notifyYouTubeError(YT_BLOCKED_MSG);
          }
        }
        return;
      }

      lastVideoIdRef.current = videoId;
      lastHostRef.current = ytHost;

      try {
        // Create an imperative child node so YT.Player replacing it never breaks React reconciliation
        const mountEl = document.createElement('div');
        ytHostRef.current.innerHTML = '';
        ytHostRef.current.appendChild(mountEl);

        // Short watchdog: if the embed iframe is blocked/aborted so onReady never fires, fail cleanly without retries
        readyWatchdog = window.setTimeout(() => {
          readyWatchdog = null;
          if (!cancelled) {
            bgmEngine.notifyYouTubeError(YT_BLOCKED_MSG);
          }
        }, YT_API_TIMEOUT_MS);

        const player = new window.YT.Player(mountEl, {
          host: ytHost,
          videoId,
          width: '100%',
          height: '96',
          playerVars: {
            autoplay: 0,
            loop: 1,
            playlist: videoId,
            controls: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (readyWatchdog !== null) {
                window.clearTimeout(readyWatchdog);
                readyWatchdog = null;
              }
              if (cancelled) return;
              const target = e.target;
              try {
                const iframeEl =
                  target.getIframe?.() ??
                  ytHostRef.current?.querySelector('iframe');
                if (iframeEl) {
                  iframeEl.setAttribute('allow', 'autoplay; encrypted-media');
                }
              } catch {
                // ignore
              }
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
                unMute: () => {
                  try {
                    target.unMute();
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
                isPlaying: () => {
                  try {
                    const playingCode = window.YT?.PlayerState?.PLAYING ?? 1;
                    return target.getPlayerState() === playingCode;
                  } catch {
                    return false;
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
              } else if (e.data === states.PAUSED) {
                bgmEngine.notifyYouTubePlaying(false);
              } else if (e.data === states.ENDED) {
                // Guarantee single-track loop even if YT player stops at end
                if (
                  bgmEngine.getSnapshot().enabled &&
                  bgmEngine.getSnapshot().inLobby
                ) {
                  try {
                    ytPlayerRef.current?.playVideo();
                  } catch {
                    // ignore
                  }
                } else {
                  bgmEngine.notifyYouTubePlaying(false);
                }
              }
            },
            onError: () => {
              if (cancelled) return;
              if (ytHost === 'https://www.youtube-nocookie.com') {
                setYtHost('https://www.youtube.com');
                return;
              }
              bgmEngine.notifyYouTubeError(YT_BLOCKED_MSG);
            },
          },
        });
        ytPlayerRef.current = player;
      } catch {
        bgmEngine.notifyYouTubeError(YT_BLOCKED_MSG);
      }
    });

    return () => {
      cancelled = true;
      if (readyWatchdog !== null) {
        window.clearTimeout(readyWatchdog);
        readyWatchdog = null;
      }
    };
  }, [shouldMountYouTube, bgm.youtubeVideoId, ytHost]);

  const volPercent = Math.round(bgm.volume * 100);
  const showDockedMiniPlayer =
    !bgm.panelOpen && shouldMountYouTube && bgm.enabled && bgm.inLobby;
  const keepAliveHiddenInMatch =
    !bgm.panelOpen && shouldMountYouTube && bgm.enabled && !bgm.inLobby;

  const activeTrackTitle =
    bgm.sourceMode === 'youtube'
      ? bgm.isDefaultPreset
        ? DEFAULT_YOUTUBE_PRESET.title
        : `YouTube (${bgm.youtubeVideoId ?? '—'})`
      : bgm.localFileName || 'Arquivo local';

  if (!bgm.panelOpen && !showDockedMiniPlayer && !keepAliveHiddenInMatch) {
    return null;
  }

  const isCompactDock = showDockedMiniPlayer && !dockExpanded;

  return (
    <div
      ref={containerRef}
      data-testid={
        bgm.panelOpen ? 'lobby-bgm-popover' : 'lobby-bgm-mini-dock'
      }
      data-dock-mode={
        bgm.panelOpen ? 'popover' : dockExpanded ? 'expanded' : 'compact'
      }
      className={
        bgm.panelOpen
          ? 'fixed right-3 top-14 z-50 w-[min(336px,calc(100vw-24px))] rounded-md border border-white/12 bg-[#14171f]/98 p-3.5 shadow-[0_18px_42px_rgba(0,0,0,0.75)] backdrop-blur sm:right-4'
          : showDockedMiniPlayer
            ? dockExpanded
              ? 'fixed bottom-3 right-3 z-40 w-[216px] rounded-md border border-white/12 bg-[#14171f]/95 p-2 shadow-[0_14px_32px_rgba(0,0,0,0.7)] backdrop-blur md:right-[256px]'
              : 'fixed bottom-3 right-4 z-40 flex h-[34px] items-center gap-1.5 rounded-md border border-white/12 bg-[#14171f]/95 px-2 py-1 shadow-[0_10px_26px_rgba(0,0,0,0.65)] backdrop-blur'
            : 'pointer-events-none fixed bottom-0 left-0 z-0 h-px w-px overflow-hidden opacity-0'
      }
    >
          {/* Compact / Expanded Bottom-Right Dock Header when popover is closed */}
          {showDockedMiniPlayer && (
            <div
              className={
                dockExpanded
                  ? 'mb-1.5 flex items-center justify-between gap-1.5'
                  : 'flex items-center gap-1.5'
              }
            >
              <button
                type="button"
                data-bgm-pause="true"
                onClick={() => bgmEngine.togglePlayPause()}
                title={bgm.playing ? 'Pausar' : 'Tocar'}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-orange-500/45 bg-orange-500/15 text-orange-300 hover:bg-orange-500/25"
              >
                {bgm.playing ? (
                  <PauseIcon className="h-3 w-3" />
                ) : (
                  <PlayIcon className="h-3 w-3" />
                )}
              </button>
              <button
                type="button"
                onClick={() => bgmEngine.setPanelOpen(true)}
                className={
                  dockExpanded
                    ? 'min-w-0 flex-1 truncate text-left text-[11px] font-semibold text-slate-200 hover:text-orange-300'
                    : 'max-w-[132px] truncate text-left text-[11px] font-semibold text-slate-200 hover:text-orange-300'
                }
              >
                {activeTrackTitle}
              </button>
              <button
                type="button"
                data-testid="bgm-dock-toggle-btn"
                aria-label={
                  dockExpanded ? 'Recolher player' : 'Expandir player'
                }
                title={dockExpanded ? 'Recolher player' : 'Expandir player'}
                onClick={() => setDockExpanded((v) => !v)}
                className="rounded px-1 py-0.5 text-[10px] font-bold text-slate-400 hover:bg-white/5 hover:text-white"
              >
                {dockExpanded ? '▾' : '▴'}
              </button>
              <button
                type="button"
                data-bgm-pause="true"
                aria-label="Parar música do Lobby"
                onClick={() => bgmEngine.pauseAndPersist()}
                className="rounded p-1 text-slate-400 hover:bg-white/5 hover:text-white"
              >
                <CloseIcon className="h-3 w-3" />
              </button>
            </div>
          )}

          {/* Full Popover Controls */}
          {bgm.panelOpen && (
            <>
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

              {/* Independent Play/Pause + Volume */}
              <div className="mt-3 flex items-center gap-2.5 rounded border border-white/8 bg-[#0d0f14] p-2.5">
                <button
                  type="button"
                  data-testid="bgm-play-pause-btn"
                  data-bgm-pause="true"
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
                    <span className="truncate font-semibold text-slate-200">
                      {activeTrackTitle}
                    </span>
                    <span className="ml-2 shrink-0 font-mono text-[10px] font-bold text-orange-300">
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
                    onChange={(e) =>
                      bgmEngine.setVolume(Number(e.target.value) / 100)
                    }
                    className="h-1.5 w-full cursor-pointer accent-orange-500"
                  />
                </div>
              </div>

              {/* Source tabs */}
              <div className="mt-3 grid grid-cols-2 gap-1.5 rounded border border-white/8 bg-[#0d0f14] p-1">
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
                  <span>YouTube</span>
                </button>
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
              </div>
            </>
          )}

          {/* YouTube Source Section & Persistent Visible IFrame Host */}
          {bgm.sourceMode === 'youtube' && (
            <div
              className={
                bgm.panelOpen
                  ? 'mt-3 space-y-2.5'
                  : isCompactDock
                    ? 'order-first shrink-0'
                    : ''
              }
            >
              {bgm.panelOpen && (
                <>
                  {/* Default Preset Card + Transparent Credit */}
                  <div className="rounded border border-white/10 bg-[#0d0f14] p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-display text-xs font-bold uppercase tracking-wider text-orange-300">
                            {DEFAULT_YOUTUBE_PRESET.title}
                          </span>
                          {bgm.isDefaultPreset && (
                            <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-orange-300">
                              Preset
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {DEFAULT_YOUTUBE_PRESET.subtitle} · Loop contínuo
                        </p>
                      </div>
                      {!bgm.isDefaultPreset && (
                        <button
                          type="button"
                          onClick={() => bgmEngine.resetToDefaultPreset(true)}
                          className="shrink-0 rounded border border-orange-500/35 bg-orange-500/12 px-2 py-1 text-[10px] font-bold text-orange-200 hover:bg-orange-500/20"
                        >
                          Usar Preset
                        </button>
                      )}
                    </div>

                    <a
                      href={DEFAULT_YOUTUBE_PRESET.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="bgm-credit-link"
                      className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 underline decoration-white/20 underline-offset-2 transition hover:text-orange-300"
                    >
                      <LinkIcon className="h-2.5 w-2.5 shrink-0" />
                      <span>{DEFAULT_YOUTUBE_PRESET.creditText}</span>
                    </a>
                  </div>

                  {/* Custom YouTube URL/ID Input */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Outro link ou ID do YouTube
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
                        Tocar
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* Visible YouTube IFrame Embed (kept mounted without display:none while active) */}
              {shouldMountYouTube && !bgm.ytError && (
                <div
                  data-testid="bgm-youtube-player-wrap"
                  className={
                    isCompactDock
                      ? 'h-[22px] w-[40px] shrink-0 overflow-hidden rounded-sm border border-white/15 bg-black'
                      : 'overflow-hidden rounded border border-white/10 bg-black'
                  }
                >
                  <div
                    ref={ytHostRef}
                    className={
                      isCompactDock
                        ? 'h-[22px] w-[40px] [&_iframe]:h-full [&_iframe]:w-full'
                        : 'h-[96px] w-full [&_iframe]:h-full [&_iframe]:w-full'
                    }
                  />
                </div>
              )}

              {bgm.ytError && (bgm.panelOpen || dockExpanded) && (
                <p
                  data-testid="bgm-youtube-error"
                  className="rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-amber-200"
                >
                  {bgm.ytError}
                </p>
              )}
            </div>
          )}

          {/* Local Audio File Tab */}
          {bgm.panelOpen && bgm.sourceMode === 'local' && (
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
                  <span>
                    {bgm.hasLocalFile ? 'Trocar arquivo' : 'Escolher arquivo'}
                  </span>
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
          )}

          {bgm.panelOpen && bgm.awaitingGesture && bgm.enabled && (
            <p className="mt-2.5 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
              Clique em Play para iniciar a trilha (política de autoplay do
              navegador).
            </p>
          )}

          {bgm.panelOpen && bgm.statusMessage && (
            <p className="mt-2.5 rounded border border-white/10 bg-[#0d0f14] px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-300">
              {bgm.statusMessage}
            </p>
          )}
    </div>
  );
}
