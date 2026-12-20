export type BgmSourceMode = 'youtube' | 'local';

export interface BgmSnapshot {
  enabled: boolean;
  playing: boolean;
  volume: number; // 0..1
  sourceMode: BgmSourceMode;
  youtubeUrlOrId: string;
  youtubeVideoId: string | null;
  localFileName: string | null;
  hasLocalFile: boolean;
  usingDefaultFallback: boolean;
  inLobby: boolean;
  panelOpen: boolean;
  awaitingGesture: boolean;
  statusMessage: string | null;
}

const STORAGE_KEY = 'vobaca-sim-lobby-bgm-v1';
const DEFAULT_VOLUME = 0.32;
const FADE_DURATION_MS = 600;
const IDB_NAME = 'vobaca-sim-bgm-db';
const IDB_STORE = 'tracks';
const IDB_TRACK_KEY = 'lobby-custom-track';
const DEFAULT_AUDIO_PATH = '/audio/lobby-bgm.mp3';

interface PersistedBgmSettings {
  enabled: boolean;
  volume: number;
  sourceMode: BgmSourceMode;
  youtubeUrlOrId: string;
  localFileName: string | null;
  usingDefaultFallback: boolean;
}

interface StoredLocalTrack {
  name: string;
  type: string;
  blob: Blob;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(
      trimmed.startsWith('http') ? trimmed : `https://${trimmed}`
    );
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = url.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const v = url.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) =>
        ['embed', 'shorts', 'live', 'v'].includes(p)
      );
      if (markerIdx >= 0 && parts[markerIdx + 1]) {
        const candidate = parts[markerIdx + 1];
        return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_VOLUME;
  return Math.min(1, Math.max(0, Math.round(v * 100) / 100));
}

function loadPersisted(): PersistedBgmSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<PersistedBgmSettings>;
      return {
        enabled: p.enabled === true,
        volume: clampVolume(typeof p.volume === 'number' ? p.volume : DEFAULT_VOLUME),
        sourceMode: p.sourceMode === 'youtube' ? 'youtube' : 'local',
        youtubeUrlOrId: typeof p.youtubeUrlOrId === 'string' ? p.youtubeUrlOrId : '',
        localFileName: typeof p.localFileName === 'string' ? p.localFileName : null,
        usingDefaultFallback: p.usingDefaultFallback === true,
      };
    }
  } catch {
    // ignore storage failures
  }
  return {
    enabled: false,
    volume: DEFAULT_VOLUME,
    sourceMode: 'local',
    youtubeUrlOrId: '',
    localFileName: null,
    usingDefaultFallback: false,
  };
}

function savePersisted(s: PersistedBgmSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

function openTrackDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetTrack(): Promise<StoredLocalTrack | null> {
  const db = await openTrackDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_TRACK_KEY);
      req.onsuccess = () => {
        const val = req.result as StoredLocalTrack | undefined;
        resolve(val && val.blob instanceof Blob ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSaveTrack(track: StoredLocalTrack): Promise<void> {
  const db = await openTrackDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(track, IDB_TRACK_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDeleteTrack(): Promise<void> {
  const db = await openTrackDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_TRACK_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export interface YouTubePlayerBridge {
  play: () => void;
  pause: () => void;
  setVolumePercent: (pct: number) => void;
}

class LobbyBgmEngine {
  private snapshot: BgmSnapshot;
  private listeners = new Set<() => void>();
  private audioEl: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private fadeTimer: number | null = null;
  private ytBridge: YouTubePlayerBridge | null = null;
  private hasGesture = false;
  private initialized = false;

  constructor() {
    const p = loadPersisted();
    this.snapshot = {
      enabled: p.enabled,
      playing: false,
      volume: p.volume,
      sourceMode: p.sourceMode,
      youtubeUrlOrId: p.youtubeUrlOrId,
      youtubeVideoId: extractYouTubeVideoId(p.youtubeUrlOrId),
      localFileName: p.localFileName,
      hasLocalFile: false,
      usingDefaultFallback: p.usingDefaultFallback,
      inLobby: true,
      panelOpen: false,
      awaitingGesture: false,
      statusMessage: null,
    };
  }

  public init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    const onGesture = () => {
      this.hasGesture = true;
      if (
        this.snapshot.awaitingGesture &&
        this.snapshot.enabled &&
        this.snapshot.inLobby
      ) {
        this.update({ awaitingGesture: false });
        void this.startActiveSource(true);
      }
    };

    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });

    // Restore saved local file from IndexedDB without making network requests
    void idbGetTrack().then((track) => {
      if (!track) {
        if (this.snapshot.localFileName && !this.snapshot.usingDefaultFallback) {
          this.update({ localFileName: null, hasLocalFile: false }, true);
        }
        return;
      }
      this.attachLocalBlob(track.blob, track.name, false);
      if (
        this.snapshot.enabled &&
        this.snapshot.inLobby &&
        this.snapshot.sourceMode === 'local'
      ) {
        if (this.hasGesture) {
          void this.startActiveSource(true);
        } else {
          this.update({ awaitingGesture: true });
        }
      }
    });
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): BgmSnapshot => this.snapshot;

  private emit(): void {
    for (const l of this.listeners) l();
  }

  private update(patch: Partial<BgmSnapshot>, persist = false): void {
    this.snapshot = { ...this.snapshot, ...patch };
    if (persist) {
      savePersisted({
        enabled: this.snapshot.enabled,
        volume: this.snapshot.volume,
        sourceMode: this.snapshot.sourceMode,
        youtubeUrlOrId: this.snapshot.youtubeUrlOrId,
        localFileName: this.snapshot.localFileName,
        usingDefaultFallback: this.snapshot.usingDefaultFallback,
      });
    }
    this.emit();
  }

  private ensureAudioEl(): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.audioEl) {
      const el = new Audio();
      el.loop = true;
      el.preload = 'metadata';
      el.volume = this.snapshot.volume;
      el.addEventListener('play', () => {
        if (this.snapshot.sourceMode === 'local') {
          this.update({ playing: true, awaitingGesture: false });
        }
      });
      el.addEventListener('pause', () => {
        if (this.snapshot.sourceMode === 'local') {
          this.update({ playing: false });
        }
      });
      el.addEventListener('error', () => {
        if (this.snapshot.usingDefaultFallback) {
          this.update({
            playing: false,
            enabled: false,
            usingDefaultFallback: false,
            statusMessage:
              'Nenhum arquivo encontrado em /audio/lobby-bgm.mp3. Envie um arquivo local (.mp3/.ogg/.wav) ou use a Rádio YouTube.',
          }, true);
        }
      });
      this.audioEl = el;
    }
    return this.audioEl;
  }

  private attachLocalBlob(blob: Blob, name: string, persist: boolean): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.objectUrl = URL.createObjectURL(blob);
    const el = this.ensureAudioEl();
    if (el) {
      el.src = this.objectUrl;
      el.volume = this.snapshot.volume;
    }
    this.update(
      {
        localFileName: name,
        hasLocalFile: true,
        usingDefaultFallback: false,
        statusMessage: null,
      },
      persist
    );
  }

  private clearFade(): void {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  private fadeAudioVolume(
    from: number,
    to: number,
    durationMs: number,
    onDone?: () => void
  ): void {
    this.clearFade();
    const steps = Math.max(1, Math.round(durationMs / 30));
    let step = 0;

    const applyVol = (val: number) => {
      const clamped = Math.min(1, Math.max(0, val));
      if (this.audioEl) {
        this.audioEl.volume = clamped;
      }
      if (this.ytBridge) {
        this.ytBridge.setVolumePercent(Math.round(clamped * 100));
      }
    };

    applyVol(from);
    this.fadeTimer = window.setInterval(() => {
      step += 1;
      const t = Math.min(1, step / steps);
      applyVol(from + (to - from) * t);
      if (t >= 1) {
        this.clearFade();
        onDone?.();
      }
    }, 30);
  }

  public registerYouTubeBridge(bridge: YouTubePlayerBridge | null): void {
    this.ytBridge = bridge;
    if (bridge) {
      bridge.setVolumePercent(Math.round(this.snapshot.volume * 100));
      if (
        this.snapshot.enabled &&
        this.snapshot.inLobby &&
        this.snapshot.sourceMode === 'youtube' &&
        this.snapshot.youtubeVideoId
      ) {
        bridge.play();
        this.update({ playing: true, awaitingGesture: false });
      }
    }
  }

  public notifyYouTubePlaying(isPlaying: boolean): void {
    if (this.snapshot.sourceMode === 'youtube') {
      this.update({ playing: isPlaying });
    }
  }

  public setPanelOpen(open: boolean): void {
    if (this.snapshot.panelOpen !== open) {
      this.update({ panelOpen: open });
    }
  }

  public togglePanel(): void {
    this.update({ panelOpen: !this.snapshot.panelOpen });
  }

  public setSourceMode(mode: BgmSourceMode): void {
    if (this.snapshot.sourceMode === mode) return;
    this.stopCurrentPlaybackImmediate();
    this.update({ sourceMode: mode, playing: false, statusMessage: null }, true);
    if (this.snapshot.enabled && this.snapshot.inLobby) {
      void this.startActiveSource(false);
    }
  }

  public setVolume(volume: number): void {
    const v = clampVolume(volume);
    this.clearFade();
    if (this.audioEl) this.audioEl.volume = v;
    if (this.ytBridge) this.ytBridge.setVolumePercent(Math.round(v * 100));
    this.update({ volume: v }, true);
  }

  public async setLocalFile(file: File): Promise<void> {
    this.hasGesture = true;
    await idbSaveTrack({ name: file.name, type: file.type, blob: file });
    this.stopCurrentPlaybackImmediate();
    this.attachLocalBlob(file, file.name, true);
    this.update({ sourceMode: 'local', enabled: true }, true);
    if (this.snapshot.inLobby) {
      await this.startActiveSource(true);
    }
  }

  public async clearLocalFile(): Promise<void> {
    this.stopCurrentPlaybackImmediate();
    await idbDeleteTrack();
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    if (this.audioEl) {
      this.audioEl.removeAttribute('src');
      this.audioEl.load();
    }
    this.update(
      {
        localFileName: null,
        hasLocalFile: false,
        usingDefaultFallback: false,
        playing: false,
        enabled: this.snapshot.sourceMode === 'local' ? false : this.snapshot.enabled,
        statusMessage: null,
      },
      true
    );
  }

  public async tryDefaultRoyaltyFreeTrack(): Promise<void> {
    this.hasGesture = true;
    this.stopCurrentPlaybackImmediate();
    const el = this.ensureAudioEl();
    if (!el) return;
    el.src = DEFAULT_AUDIO_PATH;
    el.volume = this.snapshot.volume;
    this.update(
      {
        sourceMode: 'local',
        usingDefaultFallback: true,
        localFileName: 'lobby-bgm.mp3 (padrão)',
        enabled: true,
        statusMessage: null,
      },
      true
    );
    if (this.snapshot.inLobby) {
      await this.startActiveSource(true);
    }
  }

  public setYouTubeInput(raw: string): boolean {
    const id = extractYouTubeVideoId(raw);
    this.update(
      {
        youtubeUrlOrId: raw,
        youtubeVideoId: id,
        statusMessage:
          raw.trim().length > 0 && !id
            ? 'Link ou ID do YouTube inválido. Cole uma URL completa ou o ID de 11 caracteres.'
            : null,
      },
      true
    );
    return id !== null;
  }

  public activateYouTubeTrack(raw?: string): void {
    this.hasGesture = true;
    const input = raw !== undefined ? raw : this.snapshot.youtubeUrlOrId;
    const id = extractYouTubeVideoId(input);
    if (!id) {
      this.update({
        youtubeUrlOrId: input,
        youtubeVideoId: null,
        statusMessage:
          'Cole uma URL válida do YouTube ou um ID de 11 caracteres para iniciar a rádio.',
      });
      return;
    }
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    this.update(
      {
        sourceMode: 'youtube',
        youtubeUrlOrId: input,
        youtubeVideoId: id,
        enabled: true,
        awaitingGesture: false,
        statusMessage: null,
      },
      true
    );
    if (this.snapshot.inLobby && this.ytBridge) {
      this.ytBridge.setVolumePercent(Math.round(this.snapshot.volume * 100));
      this.ytBridge.play();
      this.update({ playing: true });
    }
  }

  public togglePlayPause(): void {
    this.hasGesture = true;
    if (this.snapshot.enabled) {
      this.fadeOutAndPause(true);
      return;
    }
    const canPlayLocal =
      this.snapshot.sourceMode === 'local' &&
      (this.snapshot.hasLocalFile || this.snapshot.usingDefaultFallback);
    const canPlayYt =
      this.snapshot.sourceMode === 'youtube' && Boolean(this.snapshot.youtubeVideoId);

    if (!canPlayLocal && !canPlayYt) {
      this.update({
        panelOpen: true,
        statusMessage:
          this.snapshot.sourceMode === 'youtube'
            ? 'Cole um link do YouTube para ligar a música do Lobby.'
            : 'Selecione um arquivo local (.mp3/.ogg/.wav) ou use a Rádio YouTube.',
      });
      return;
    }

    this.update({ enabled: true, statusMessage: null }, true);
    if (this.snapshot.inLobby) {
      void this.startActiveSource(true);
    }
  }

  public setInLobby(inLobby: boolean): void {
    if (this.snapshot.inLobby === inLobby) return;
    this.update({ inLobby });

    if (!inLobby) {
      // Entering the court: smooth ~600ms fade-out without changing persisted `enabled`
      this.fadeOutAndPause(false);
    } else if (this.snapshot.enabled) {
      // Returned to Lobby: smoothly resume if user had BGM enabled
      void this.startActiveSource(true);
    }
  }

  private stopCurrentPlaybackImmediate(): void {
    this.clearFade();
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    if (this.ytBridge) {
      this.ytBridge.pause();
    }
  }

  private fadeOutAndPause(disablePersisted: boolean): void {
    const startVol = this.snapshot.volume;
    if (disablePersisted) {
      this.update({ enabled: false, awaitingGesture: false }, true);
    }
    const hasActiveAudio =
      (this.audioEl && !this.audioEl.paused) ||
      (this.snapshot.sourceMode === 'youtube' && this.snapshot.playing);

    if (!hasActiveAudio) {
      this.update({ playing: false });
      return;
    }

    this.fadeAudioVolume(startVol, 0, FADE_DURATION_MS, () => {
      if (this.audioEl) {
        this.audioEl.pause();
        this.audioEl.volume = this.snapshot.volume;
      }
      if (this.ytBridge) {
        this.ytBridge.pause();
        this.ytBridge.setVolumePercent(Math.round(this.snapshot.volume * 100));
      }
      this.update({ playing: false });
    });
  }

  private async startActiveSource(fadeIn: boolean): Promise<void> {
    if (!this.snapshot.enabled || !this.snapshot.inLobby) return;

    if (this.snapshot.sourceMode === 'youtube') {
      if (!this.snapshot.youtubeVideoId) return;
      if (this.ytBridge) {
        if (fadeIn) {
          this.ytBridge.setVolumePercent(0);
          this.ytBridge.play();
          this.fadeAudioVolume(0, this.snapshot.volume, FADE_DURATION_MS);
        } else {
          this.ytBridge.setVolumePercent(Math.round(this.snapshot.volume * 100));
          this.ytBridge.play();
        }
        this.update({ playing: true, awaitingGesture: false });
      }
      return;
    }

    // Local audio element
    const el = this.ensureAudioEl();
    if (!el) return;
    if (!this.snapshot.hasLocalFile && !this.snapshot.usingDefaultFallback) {
      return;
    }
    if (!el.src) {
      if (this.objectUrl) {
        el.src = this.objectUrl;
      } else if (this.snapshot.usingDefaultFallback) {
        el.src = DEFAULT_AUDIO_PATH;
      } else {
        return;
      }
    }

    try {
      el.volume = fadeIn ? 0 : this.snapshot.volume;
      await el.play();
      if (fadeIn) {
        this.fadeAudioVolume(0, this.snapshot.volume, FADE_DURATION_MS);
      }
      this.update({ playing: true, awaitingGesture: false, statusMessage: null });
    } catch {
      // Browser autoplay restriction: wait cleanly for next user click with zero console.error
      this.update({ playing: false, awaitingGesture: true });
    }
  }
}

export const bgmEngine = new LobbyBgmEngine();
