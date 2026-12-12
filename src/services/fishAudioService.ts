import { audioAnalyzer } from './audioAnalyzer';
import { FishVoiceOption } from '../types';
import {
  DEFAULT_FISH_VOICE_ID,
  FISH_VOICE_PRESETS,
  REMOVED_LEGACY_FISH_VOICE_IDS,
  normalizeFishVoiceId,
} from '../config/voiceConfig';

export { DEFAULT_FISH_VOICE_ID };
export const normalizeFishVoiceIdClient = normalizeFishVoiceId;

export interface TTSPlaybackCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: unknown) => void;
  onInterrupted?: () => void;
}

const STORAGE_VOICE_ID_KEY = 'jeejarvis_fish_voice_id';
const STORAGE_CUSTOM_VOICES_KEY = 'jeejarvis_custom_fish_voices';
const STORAGE_MIGRATION_V3_KEY = 'jeejarvis_fish_voice_default_v3';

const IS_DEV = process.env.NODE_ENV !== 'production';

function logDebug(message: string, detail?: unknown) {
  if (IS_DEV) {
    if (detail !== undefined) {
      console.log(`%c[FishAudioService]%c ${message}`, 'color: #00f0ff; font-weight: bold;', 'color: #94a3b8;', detail);
    } else {
      console.log(`%c[FishAudioService]%c ${message}`, 'color: #00f0ff; font-weight: bold;', 'color: #94a3b8;');
    }
  }
}

class FishAudioService {
  private currentAudio: HTMLAudioElement | null = null;
  private currentObjectUrl: string | null = null;
  private currentAbortController: AbortController | null = null;
  private activeCleanupListeners: (() => void) | null = null;
  private isPlaying: boolean = false;
  private isPausedState: boolean = false;
  private volume: number = 1.0;
  private playbackRate: number = 1.0;
  private selectedVoiceId: string = DEFAULT_FISH_VOICE_ID;
  private activePlaySessionId: number = 0;
  private callbacks: TTSPlaybackCallbacks | null = null;
  private lastFallbackReason: string | null = null;
  private hardUnavailable: boolean = false;
  private synthesisQueue: Promise<void> = Promise.resolve();

  private voicePresets: FishVoiceOption[] = [...FISH_VOICE_PRESETS];

  constructor() {
    this.loadSavedPreferences();
  }

  private loadSavedPreferences() {
    if (typeof window === 'undefined') return;
    try {
      const migrated = localStorage.getItem(STORAGE_MIGRATION_V3_KEY);
      const savedVoice = localStorage.getItem(STORAGE_VOICE_ID_KEY);
      const customIds = new Set(this.getCustomVoices().map((v) => v.id));
      const normalizedSaved = normalizeFishVoiceId(savedVoice);

      if (!migrated || !normalizedSaved || (REMOVED_LEGACY_FISH_VOICE_IDS.has(normalizedSaved) && !customIds.has(normalizedSaved))) {
        if (normalizedSaved && !REMOVED_LEGACY_FISH_VOICE_IDS.has(normalizedSaved)) {
          this.selectedVoiceId = normalizedSaved;
        } else {
          this.selectedVoiceId = DEFAULT_FISH_VOICE_ID;
          localStorage.setItem(STORAGE_VOICE_ID_KEY, DEFAULT_FISH_VOICE_ID);
        }
        localStorage.setItem(STORAGE_MIGRATION_V3_KEY, '1');
      } else {
        this.selectedVoiceId = normalizedSaved;
      }

      const savedVol = localStorage.getItem('jeejarvis_voice_volume');
      if (savedVol) {
        const parsedVol = parseFloat(savedVol);
        if (!isNaN(parsedVol)) this.volume = Math.max(0, Math.min(1, parsedVol));
      }
      const savedRate = localStorage.getItem('jeejarvis_voice_speed');
      if (savedRate) {
        const parsedRate = parseFloat(savedRate);
        if (!isNaN(parsedRate)) this.playbackRate = Math.max(0.7, Math.min(1.5, parsedRate));
      }
    } catch {
      // ignore storage errors
    }
  }

  public getSelectedVoiceId(): string {
    return this.selectedVoiceId;
  }

  public setSelectedVoiceId(voiceIdOrUrl: string): string {
    const normalized = normalizeFishVoiceId(voiceIdOrUrl) || DEFAULT_FISH_VOICE_ID;
    this.selectedVoiceId = normalized;
    this.hardUnavailable = false;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_VOICE_ID_KEY, normalized);
        localStorage.setItem(STORAGE_MIGRATION_V3_KEY, '1');
      } catch {
        // ignore
      }
    }
    return normalized;
  }

  public getCustomVoices(): FishVoiceOption[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM_VOICES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  public addCustomVoice(voiceIdOrUrl: string, name?: string): FishVoiceOption | null {
    const id = normalizeFishVoiceId(voiceIdOrUrl);
    if (!id) return null;
    const option: FishVoiceOption = {
      id,
      name: (name && name.trim()) || `Custom Voice (${id.slice(0, 8)}...)`,
      description: 'User-added Fish Audio custom voice model.',
    };
    const existing = this.getCustomVoices().filter((v) => v.id !== id);
    const updated = [option, ...existing].slice(0, 10);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_CUSTOM_VOICES_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    this.setSelectedVoiceId(id);
    return option;
  }

  public getLastFallbackReason(): string | null {
    return this.lastFallbackReason;
  }

  public isHardUnavailable(): boolean {
    return this.hardUnavailable;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.currentAudio) {
      this.currentAudio.volume = this.volume;
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('jeejarvis_voice_volume', String(this.volume));
      } catch {
        // ignore
      }
    }
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  public setPlaybackRate(rate: number) {
    this.playbackRate = Math.max(0.7, Math.min(1.5, rate));
    if (this.currentAudio) {
      this.currentAudio.playbackRate = this.playbackRate;
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('jeejarvis_voice_speed', String(this.playbackRate));
      } catch {
        // ignore
      }
    }
  }

  public async getAvailableVoices(): Promise<FishVoiceOption[]> {
    const custom = this.getCustomVoices();
    let serverVoices: FishVoiceOption[] = this.voicePresets;
    try {
      const res = await fetch('/api/tts/status');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.voices) && data.voices.length > 0) {
          serverVoices = data.voices;
        }
      }
    } catch {
      // fallback to local presets
    }

    const merged: FishVoiceOption[] = [];
    const seen = new Set<string>();
    for (const v of [...serverVoices, ...custom]) {
      if (!v?.id || seen.has(v.id)) continue;
      seen.add(v.id);
      merged.push(v);
    }

    // Ensure selectedVoiceId matches a valid available voice if it wasn't explicitly added as custom
    if (merged.length > 0 && !merged.some((v) => v.id === this.selectedVoiceId)) {
      const fallbackDefault = merged.find((v) => v.isDefault)?.id || merged[0].id;
      this.setSelectedVoiceId(fallbackDefault);
    }

    return merged;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getIsPaused(): boolean {
    return this.isPausedState;
  }

  public pausePlayback(): boolean {
    if (this.currentAudio && this.isPlaying && !this.currentAudio.paused) {
      try {
        this.currentAudio.pause();
        this.isPausedState = true;
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  public resumePlayback(): boolean {
    if (this.currentAudio && this.isPausedState) {
      try {
        this.isPausedState = false;
        void this.currentAudio.play();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  /**
   * Generates speech by calling the secure server-side Fish Audio proxy (/api/tts).
   * Serializes requests cleanly so concurrent streaming segments never collide on Fish Audio rate limits.
   */
  public async generateSpeech(
    text: string,
    voiceId?: string,
    abortSignal?: AbortSignal
  ): Promise<Blob | null> {
    if (!text || !text.trim()) return null;
    if (abortSignal?.aborted) return null;

    if (!abortSignal) {
      if (this.currentAbortController) {
        this.currentAbortController.abort();
      }
      this.currentAbortController = new AbortController();
    }

    const signal = abortSignal || this.currentAbortController?.signal;
    const targetVoice = normalizeFishVoiceId(voiceId) || this.selectedVoiceId || DEFAULT_FISH_VOICE_ID;

    let releaseQueue!: () => void;
    const prevQueue = this.synthesisQueue;
    this.synthesisQueue = new Promise<void>((resolve) => {
      releaseQueue = resolve;
    });

    await prevQueue;
    if (signal?.aborted) {
      releaseQueue();
      return null;
    }

    logDebug('TTS request started', { textSnippet: text.slice(0, 45) + '...', voiceId: targetVoice });

    const executeRequest = async (): Promise<Response> =>
      fetch('/api/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          voiceId: targetVoice,
          format: 'mp3',
        }),
        signal,
      });

    try {
      let response = await executeRequest();

      if (!response.ok && (response.status === 429 || response.status >= 500) && !signal?.aborted) {
        await new Promise((r) => setTimeout(r, 250));
        if (!signal?.aborted) {
          response = await executeRequest();
        }
      }

      if (!response.ok) {
        let errData: any = null;
        try {
          errData = await response.json();
        } catch {
          // non-json error
        }
        this.hardUnavailable = response.status === 401 || response.status === 403;
        this.lastFallbackReason = `Voice service unavailable (HTTP ${response.status}).`;
        this.handleErrors(errData || `HTTP ${response.status}`, 'generateSpeech');
        return null;
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await response.json();
        if (data.fallback) {
          this.hardUnavailable = /not configured/i.test(String(data.message || ''));
          this.lastFallbackReason = data.message || 'Voice service is temporarily unavailable.';
          logDebug('Server signaled speech synthesis fallback:', this.lastFallbackReason);
          return null;
        }
      }

      const audioBlob = await response.blob();
      if (audioBlob.size <= 200) {
        this.lastFallbackReason = 'Received empty audio from Fish Audio.';
        return null;
      }

      this.hardUnavailable = false;
      this.lastFallbackReason = null;
      logDebug('TTS response received', { byteLength: audioBlob.size, type: audioBlob.type, voiceId: targetVoice });
      return audioBlob;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        logDebug('TTS request cancelled by caller');
        return null;
      }
      this.hardUnavailable = false;
      this.lastFallbackReason = 'Voice service network request failed.';
      this.handleErrors(err, 'generateSpeech network');
      return null;
    } finally {
      if (!abortSignal) {
        this.currentAbortController = null;
      }
      releaseQueue();
    }
  }

  private playOnElement(
    player: HTMLAudioElement,
    audioUrl: string,
    sessionId: number,
    callbacks?: TTSPlaybackCallbacks,
    useCadenceFallback: boolean = false
  ): Promise<{ ok: boolean; error?: unknown }> {
    return new Promise((resolve) => {
      let settled = false;

      const cleanupListeners = () => {
        player.removeEventListener('playing', onPlaying);
        player.removeEventListener('ended', onEnded);
        player.removeEventListener('error', onError);
        if (this.activeCleanupListeners === cleanupListeners) {
          this.activeCleanupListeners = null;
        }
      };
      this.activeCleanupListeners = cleanupListeners;

      const onPlaying = () => {
        if (sessionId !== this.activePlaySessionId) return;
        this.isPlaying = true;
        this.isPausedState = false;
        if (useCadenceFallback) {
          audioAnalyzer.startSpeakingCadence();
        }
        logDebug('audio started');
        callbacks?.onStart?.();
      };

      const onEnded = () => {
        if (settled || sessionId !== this.activePlaySessionId) return;
        settled = true;
        this.isPlaying = false;
        this.isPausedState = false;
        if (useCadenceFallback) {
          audioAnalyzer.stopSpeakingCadence();
        }
        logDebug('audio ended');
        cleanupListeners();
        this.cleanupAudio();
        callbacks?.onEnd?.();
        resolve({ ok: true });
      };

      const onError = (e: Event) => {
        if (settled || sessionId !== this.activePlaySessionId) return;
        settled = true;
        this.isPlaying = false;
        this.isPausedState = false;
        if (useCadenceFallback) {
          audioAnalyzer.stopSpeakingCadence();
        }
        logDebug('audio playback error', e);
        cleanupListeners();
        resolve({ ok: false, error: e });
      };

      player.addEventListener('playing', onPlaying, { once: true });
      player.addEventListener('ended', onEnded, { once: true });
      player.addEventListener('error', onError, { once: true });

      player.volume = this.volume;
      player.playbackRate = this.playbackRate;
      player.src = audioUrl;

      player.play().catch((playErr) => {
        if (settled || sessionId !== this.activePlaySessionId) {
          cleanupListeners();
          resolve({ ok: false, error: playErr });
          return;
        }
        settled = true;
        this.isPlaying = false;
        this.isPausedState = false;
        if (useCadenceFallback) {
          audioAnalyzer.stopSpeakingCadence();
        }
        logDebug('Browser play promise rejected:', playErr?.message);
        cleanupListeners();
        resolve({ ok: false, error: playErr });
      });
    });
  }

  /**
   * Plays the generated speech Blob through the Web Audio graph for real-time orb visualization,
   * automatically retrying on a clean unrouted HTMLAudioElement if WebAudio routing rejects.
   */
  public async playAudio(
    audioBlob: Blob,
    callbacks?: TTSPlaybackCallbacks
  ): Promise<boolean> {
    this.stopPlayerOnly();

    const sessionId = ++this.activePlaySessionId;
    this.callbacks = callbacks || null;

    try {
      await audioAnalyzer.ensureResumed();
      if (sessionId !== this.activePlaySessionId) return false;

      const audioUrl = URL.createObjectURL(audioBlob);
      this.currentObjectUrl = audioUrl;

      const routedPlayer = audioAnalyzer.getOrCreateAudioPlayer();
      this.currentAudio = routedPlayer;

      const routedResult = await this.playOnElement(routedPlayer, audioUrl, sessionId, callbacks, false);
      if (routedResult.ok) {
        return true;
      }
      if (sessionId !== this.activePlaySessionId) {
        this.cleanupAudio();
        return false;
      }

      // Retry once with a clean standalone HTMLAudioElement before giving up on Fish Audio
      logDebug('Retrying playback on unrouted HTMLAudioElement', routedResult.error);
      const plainPlayer = new Audio();
      plainPlayer.preload = 'auto';
      this.currentAudio = plainPlayer;

      const plainResult = await this.playOnElement(plainPlayer, audioUrl, sessionId, callbacks, true);
      if (plainResult.ok) {
        return true;
      }

      this.cleanupAudio();
      callbacks?.onError?.(plainResult.error || routedResult.error);
      return false;
    } catch (err) {
      this.handleErrors(err, 'playAudio');
      this.cleanupAudio();
      callbacks?.onError?.(err);
      return false;
    }
  }

  private resetAudioElement(audio: HTMLAudioElement) {
    if (this.activeCleanupListeners) {
      try {
        this.activeCleanupListeners();
      } catch {
        // ignore
      }
      this.activeCleanupListeners = null;
    }
    try {
      audio.pause();
      audio.currentTime = 0;
      audio.removeAttribute('src');
      audio.load();
    } catch {
      // ignore
    }
  }

  private stopPlayerOnly() {
    this.activePlaySessionId++;
    audioAnalyzer.stopSpeakingCadence();
    if (this.currentAudio) {
      this.resetAudioElement(this.currentAudio);
    }
    this.isPlaying = false;
    this.isPausedState = false;
    this.cleanupAudio();
  }

  public cancelSpeech() {
    this.activePlaySessionId++;
    audioAnalyzer.stopSpeakingCadence();
    if (this.currentAbortController) {
      try {
        this.currentAbortController.abort();
      } catch {
        // ignore
      }
      this.currentAbortController = null;
    }

    if (this.currentAudio) {
      this.resetAudioElement(this.currentAudio);
    }

    if (this.isPlaying) {
      logDebug('audio interrupted');
      this.isPlaying = false;
      this.isPausedState = false;
      this.callbacks?.onInterrupted?.();
    }
    this.isPausedState = false;

    this.cleanupAudio();
  }

  public cleanupAudio() {
    if (this.currentObjectUrl) {
      try {
        URL.revokeObjectURL(this.currentObjectUrl);
      } catch {
        // ignore
      }
      this.currentObjectUrl = null;
    }
    this.currentAudio = null;
    this.callbacks = null;
  }

  public handleErrors(error: unknown, context: string = 'general') {
    const errorMsg = error instanceof Error ? error.message : typeof error === 'string' ? error : JSON.stringify(error);
    logDebug(`[Fish Audio Warning] (${context}): ${errorMsg}`);
  }
}

export const fishAudioService = new FishAudioService();
