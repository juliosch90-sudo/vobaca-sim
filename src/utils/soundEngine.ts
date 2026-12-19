export type SoundEffectName =
  | 'draw'
  | 'cardPlay'
  | 'attack'
  | 'blockSuccess'
  | 'skillTrigger'
  | 'gutsOrTrash'
  | 'yourTurn'
  | 'pointLost'
  | 'setEnd';

export interface SoundSettings {
  muted: boolean;
  volume: number; // 0.0 .. 1.0
}

const AUDIO_STORAGE_KEY = 'vobaca-sim-audio-v1';
const DEFAULT_VOLUME = 0.45;
const THROTTLE_WINDOW_MS = 40;
const MAX_IDENTICAL_IN_WINDOW = 2;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function loadSettings(): SoundSettings {
  try {
    const raw = localStorage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return { muted: false, volume: DEFAULT_VOLUME };
    const parsed = JSON.parse(raw) as Partial<SoundSettings>;
    return {
      muted: Boolean(parsed.muted),
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? clamp(parsed.volume, 0, 1)
          : DEFAULT_VOLUME,
    };
  } catch {
    return { muted: false, volume: DEFAULT_VOLUME };
  }
}

function saveSettings(settings: SoundSettings): void {
  try {
    localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

class VobacaSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private unlocked = false;
  private unlockListenersBound = false;
  private settings: SoundSettings = loadSettings();
  private listeners = new Set<() => void>();
  private recentPlays = new Map<string, number[]>();

  initUnlockListeners(): void {
    if (typeof window === 'undefined' || this.unlockListenersBound) return;
    this.unlockListenersBound = true;

    const unlock = () => {
      this.ensureUnlockedFromGesture();
      if (this.unlocked) {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        window.removeEventListener('touchstart', unlock, true);
      }
    };

    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
    window.addEventListener('touchstart', unlock, { capture: true, passive: true });
  }

  private ensureUnlockedFromGesture(): void {
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return;
    try {
      if (!this.ctx) {
        this.ctx = new Ctor();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx);
      }
      this.unlocked = true;
    } catch {
      // Never throw or emit console errors on restricted environments
    }
  }

  private createWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private emitChange(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SoundSettings => {
    return this.settings;
  };

  setMuted(muted: boolean): void {
    if (this.settings.muted === muted) return;
    this.settings = { ...this.settings, muted };
    saveSettings(this.settings);
    this.emitChange();
  }

  toggleMuted(): boolean {
    const nextMuted = !this.settings.muted;
    this.setMuted(nextMuted);
    if (!nextMuted) {
      this.ensureUnlockedFromGesture();
      this.play('cardPlay');
    }
    return nextMuted;
  }

  setVolume(volume: number): void {
    const clamped = clamp(Math.round(volume * 100) / 100, 0, 1);
    const muted = clamped === 0 ? true : this.settings.muted && clamped === 0;
    this.settings = {
      volume: clamped,
      muted: clamped > 0 ? false : muted,
    };
    saveSettings(this.settings);
    this.emitChange();
  }

  /** ±4% subtle pitch jitter for repetitive tactile card SFX */
  private jitter(amount = 0.04): number {
    return 1 + (Math.random() * 2 - 1) * amount;
  }

  private canPlayThrottled(key: string): { allowed: boolean; offsetSec: number } {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const list = (this.recentPlays.get(key) ?? []).filter(
      (t) => now - t < THROTTLE_WINDOW_MS
    );
    if (list.length >= MAX_IDENTICAL_IN_WINDOW) {
      this.recentPlays.set(key, list);
      return { allowed: false, offsetSec: 0 };
    }
    const offsetSec = list.length * 0.022;
    list.push(now);
    this.recentPlays.set(key, list);
    return { allowed: true, offsetSec };
  }

  private getReadyContext(): AudioContext | null {
    if (this.settings.muted || this.settings.volume <= 0) return null;
    if (!this.unlocked || !this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      // Do not trigger console autoplay warnings if browser still suspends it
      return null;
    }
    if (!this.noiseBuffer) {
      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx);
    }
    return this.ctx;
  }

  play(
    sound: SoundEffectName,
    options?: { delayMs?: number; won?: boolean }
  ): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const throttleKey =
      sound === 'setEnd' ? `setEnd:${options?.won ? 'w' : 'l'}` : sound;
    const { allowed, offsetSec } = this.canPlayThrottled(throttleKey);
    if (!allowed) return;

    const startTime =
      ctx.currentTime + (options?.delayMs ? options.delayMs / 1000 : 0) + offsetSec;
    const vol = this.settings.volume;

    try {
      switch (sound) {
        case 'draw':
          this.synthDraw(ctx, startTime, vol);
          break;
        case 'cardPlay':
          this.synthCardPlay(ctx, startTime, vol);
          break;
        case 'attack':
          this.synthAttack(ctx, startTime, vol);
          break;
        case 'blockSuccess':
          this.synthBlockSuccess(ctx, startTime, vol);
          break;
        case 'skillTrigger':
          this.synthSkillTrigger(ctx, startTime, vol);
          break;
        case 'gutsOrTrash':
          this.synthGutsOrTrash(ctx, startTime, vol);
          break;
        case 'yourTurn':
          this.synthYourTurn(ctx, startTime, vol);
          break;
        case 'pointLost':
          this.synthPointLost(ctx, startTime, vol);
          break;
        case 'setEnd':
          this.synthSetEnd(ctx, startTime, vol, options?.won ?? true);
          break;
      }
    } catch {
      // Fail-safe: audio errors must never impact gameplay
    }
  }

  /** Fast papery slide (~60ms filtered noise burst with ±4% pitch variation) */
  private synthDraw(ctx: AudioContext, t: number, vol: number): void {
    if (!this.noiseBuffer) return;
    const pitch = this.jitter(0.04);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.setValueAtTime(pitch, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2100 * pitch, t);
    filter.frequency.exponentialRampToValueAtTime(3400 * pitch, t + 0.055);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.26 * vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.062);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.07);
  }

  /** Dry tactile card slap on tabletop (~80ms) */
  private synthCardPlay(ctx: AudioContext, t: number, vol: number): void {
    const pitch = this.jitter(0.04);

    // 1. Crisp tabletop snap (filtered noise)
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1150 * pitch, t);
      filter.Q.value = 0.9;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, t);
      nGain.gain.linearRampToValueAtTime(0.32 * vol, t + 0.004);
      nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.065);
    }

    // 2. Short woody body thud
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(88 * pitch, t + 0.075);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.0001, t);
    oGain.gain.linearRampToValueAtTime(0.28 * vol, t + 0.004);
    oGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);

    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.085);
  }

  /** Firmer, sharper slap for Serve / Attack (~100ms) */
  private synthAttack(ctx: AudioContext, t: number, vol: number): void {
    const pitch = this.jitter(0.03);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1750 * pitch, t);
      filter.Q.value = 1.1;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, t);
      nGain.gain.linearRampToValueAtTime(0.4 * vol, t + 0.003);
      nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.08);
    }

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(110 * pitch, t + 0.095);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.0001, t);
    oGain.gain.linearRampToValueAtTime(0.36 * vol, t + 0.003);
    oGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);

    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.105);
  }

  /** Deep, closed impact for successful Block returning 0 (~120ms) */
  private synthBlockSuccess(ctx: AudioContext, t: number, vol: number): void {
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(680, t);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, t);
      nGain.gain.linearRampToValueAtTime(0.34 * vol, t + 0.005);
      nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.1);
    }

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.exponentialRampToValueAtTime(58, t + 0.115);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.0001, t);
    oGain.gain.linearRampToValueAtTime(0.45 * vol, t + 0.005);
    oGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.125);

    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  /** Subtle crystalline two-note chime for Event / Skill activation */
  private synthSkillTrigger(ctx: AudioContext, t: number, vol: number): void {
    const notes = [659.25, 987.77]; // E5 -> B5
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.048;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.14 * vol, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.095);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.1);
    });
  }

  /** Short crisp card flick for Guts pay / discard / Drop Area (±4% jitter) */
  private synthGutsOrTrash(ctx: AudioContext, t: number, vol: number): void {
    const pitch = this.jitter(0.04);
    if (!this.noiseBuffer) return;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.playbackRate.setValueAtTime(pitch, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2400 * pitch, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.24 * vol, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(t);
    noise.stop(t + 0.05);
  }

  /** Discreet soft ping when it becomes your turn in Online PvP */
  private synthYourTurn(ctx: AudioContext, t: number, vol: number): void {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t); // A5

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.13 * vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  /** Soft two-tone court whistle/scoreboard cue on Lost / rally point end */
  private synthPointLost(ctx: AudioContext, t: number, vol: number): void {
    const notes = [783.99, 587.33]; // G5 -> D5
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.085;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.18 * vol, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.1);
    });
  }

  /** Short celebratory chord (win) or mellow descending cadence (loss) */
  private synthSetEnd(
    ctx: AudioContext,
    t: number,
    vol: number,
    won: boolean
  ): void {
    const notes = won
      ? [523.25, 659.25, 783.99, 1046.5] // C5 E5 G5 C6
      : [329.63, 261.63, 220.0]; // E4 C4 A3

    notes.forEach((freq, idx) => {
      const start = t + idx * (won ? 0.055 : 0.085);
      const dur = won ? 0.18 : 0.2;
      const osc = ctx.createOscillator();
      osc.type = won ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.18 * vol, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  }
}

export const soundEngine = new VobacaSoundEngine();
