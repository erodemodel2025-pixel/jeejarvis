import { audioAnalyzer } from './audioAnalyzer';
import { FishVoiceOption } from '../types';

export interface TTSPlaybackCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: unknown) => void;
  onInterrupted?: () => void;
}

export const DEFAULT_FISH_VOICE_ID = '933563129e564b19a115bedd57b7406a';
const OLD_DEFAULT_VOICE_ID = '58b7fe5bbc584bd29d16f0a909114620';
const STORAGE_VOICE_ID_KEY = 'jeejarvis_fish_voice_id';
const STORAGE_CUSTOM_VOICES_KEY = 'jeejarvis_custom_fish_voices';
const STORAGE_MIGRATION_V2_KEY = 'jeejarvis_fish_voice_default_v2';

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

export function normalizeFishVoiceIdClient(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed || trimmed === 'default') return trimmed;
  const urlMatch = trimmed.match(/fish\.audio\/(?:m|model|voice)\/([A-Za-z0-9_-]+)/i);
  if (urlMatch?.[1]) return urlMatch[1];
  const queryMatch = trimmed.match(/[?&](?:model|id|reference_id)=([A-Za-z0-9_-]+)/i);
  if (queryMatch?.[1]) return queryMatch[1];
  return trimmed.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 128);
}

class FishAudioService {
  private currentAudio: HTMLAudioElement | null = null;
  private currentObjectUrl: string | null = null;
  private currentAbortController: AbortController | null = null;
  private isPlaying: boolean = false;
  private isPausedState: boolean = false;
  private volume: number = 1.0;
  private playbackRate: number = 1.0;
  private selectedVoiceId: string = DEFAULT_FISH_VOICE_ID;
  private activePlaySessionId: number = 0;
  private callbacks: TTSPlaybackCallbacks | null = null;
  private lastFallbackReason: string | null = null;

  private voicePresets: FishVoiceOption[] = [
    {
      id: DEFAULT_FISH_VOICE_ID,
      name: 'J.A.R.V.I.S. Core (Executive British)',
      description: 'Refined, calm, authoritative primary Fish Audio voice profile.',
      isDefault: true,
    },
    {
      id: '58b7fe5bbc584bd29d16f0a909114620',
      name: 'Fish Audio Primary (New JEEJARVIS Voice)',
      description: 'Alternate custom Fish Audio neural voice.',
    },
    {
      id: '0585ed24e8aa4074ab462a1ad78751e5',
      name: 'Fish Audio Persona 2',
      description: 'Alternate selected Fish Audio voice profile.',
    },
    {
      id: '2f31179be6774d7a8d45c3c68e6bbd4b',
      name: 'Fish Audio Persona 3',
      description: 'Custom Fish Audio voice model.',
    },
    {
      id: 'bf322df2096a46f18c579d0baa36f41d',
      name: 'J.A.R.V.I.S. Kinetic (Focused Scholar)',
      description: 'Energetic, precise technical delivery.',
    },
    {
      id: 'default',
      name: 'Fish Audio Universal Neural',
      description: 'Multilingual adaptive voice model (English, Tamil, Tanglish).',
    },
  ];

  constructor() {
    this.loadSavedPreferences();
  }

  private loadSavedPreferences() {
    if (typeof window === 'undefined') return;
    try {
      const migrated = localStorage.getItem(STORAGE_MIGRATION_V2_KEY);
      const savedVoice = localStorage.getItem(STORAGE_VOICE_ID_KEY);
      if (!migrated) {
        if (!savedVoice || savedVoice === OLD_DEFAULT_VOICE_ID) {
          this.selectedVoiceId = DEFAULT_FISH_VOICE_ID;
          localStorage.setItem(STORAGE_VOICE_ID_KEY, DEFAULT_FISH_VOICE_ID);
        } else {
          this.selectedVoiceId = normalizeFishVoiceIdClient(savedVoice) || DEFAULT_FISH_VOICE_ID;
        }
        localStorage.setItem(STORAGE_MIGRATION_V2_KEY, '1');
      } else if (savedVoice) {
        const normalizedSaved = normalizeFishVoiceIdClient(savedVoice) || DEFAULT_FISH_VOICE_ID;
        this.selectedVoiceId =
          normalizedSaved === 'b7e9fe06681074145b0227d3685b3b570'
            ? '65c3640b94a942c6abc56eb727740a64'
            : normalizedSaved;
        if (normalizedSaved === 'b7e9fe06681074145b0227d3685b3b570') {
          localStorage.setItem(STORAGE_VOICE_ID_KEY, this.selectedVoiceId);
        }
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
    const normalized = normalizeFishVoiceIdClient(voiceIdOrUrl) || DEFAULT_FISH_VOICE_ID;
    this.selectedVoiceId = normalized;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_VOICE_ID_KEY, normalized);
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
    const id = normalizeFishVoiceIdClient(voiceIdOrUrl);
    if (!id || id === 'default') return null;
    const option: FishVoiceOption = {
      id,
      name: (name && name.trim()) || `Custom Voice (${id.slice(0, 8)}...)`,
      description: 'User-added Fish Audio custom voice model.',
    };
    const existing = this.getCustomVoices().filter(v => v.id !== id);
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
   */
  public async generateSpeech(
    text: string,
    voiceId?: string,
    abortSignal?: AbortSignal
  ): Promise<Blob | null> {
    if (!text || !text.trim()) return null;

    if (!abortSignal) {
      if (this.currentAbortController) {
        this.currentAbortController.abort();
      }
      this.currentAbortController = new AbortController();
    }

    const signal = abortSignal || this.currentAbortController?.signal;
    const targetVoice = normalizeFishVoiceIdClient(voiceId) || this.selectedVoiceId || DEFAULT_FISH_VOICE_ID;
    logDebug('TTS request started', { textSnippet: text.slice(0, 45) + '...', voiceId: targetVoice });

    try {
      const response = await fetch('/api/tts', {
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

      if (!response.ok) {
        let errData: any = null;
        try {
          errData = await response.json();
        } catch {
          // non-json error
        }
        this.lastFallbackReason = `Voice service unavailable (HTTP ${response.status}).`;
        this.handleErrors(errData || `HTTP ${response.status}`, 'generateSpeech');
        return null;
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await response.json();
        if (data.fallback) {
          this.lastFallbackReason = data.message || 'Voice service is temporarily unavailable.';
          logDebug('Server signaled speech synthesis fallback:', this.lastFallbackReason);
          return null;
        }
      }

      const audioBlob = await response.blob();
      if (audioBlob.size > 200) {
        this.lastFallbackReason = null;
      }
      logDebug('TTS response received', { byteLength: audioBlob.size, type: audioBlob.type });
      return audioBlob;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        logDebug('TTS request cancelled by caller');
        return null;
      }
      this.lastFallbackReason = 'Voice service network request failed.';
      this.handleErrors(err, 'generateSpeech network');
      return null;
    } finally {
      if (!abortSignal) {
        this.currentAbortController = null;
      }
    }
  }

  /**
   * Plays the generated speech Blob through the Web Audio graph for real-time orb visualization.
   */
  public async playAudio(
    audioBlob: Blob,
    callbacks?: TTSPlaybackCallbacks
  ): Promise<boolean> {
    this.stopPlayerOnly();

    const sessionId = ++this.activePlaySessionId;
    this.callbacks = callbacks || null;

    try {
      const audioUrl = URL.createObjectURL(audioBlob);
      this.currentObjectUrl = audioUrl;

      const player = audioAnalyzer.getOrCreateAudioPlayer();
      this.currentAudio = player;

      player.volume = this.volume;
      player.playbackRate = this.playbackRate;
      player.src = audioUrl;

      return new Promise<boolean>((resolve) => {
        let hasEnded = false;

        const cleanupListeners = () => {
          player.removeEventListener('playing', onPlaying);
          player.removeEventListener('ended', onEnded);
          player.removeEventListener('error', onError);
        };

        const onPlaying = () => {
          if (sessionId !== this.activePlaySessionId) return;
          this.isPlaying = true;
          this.isPausedState = false;
          logDebug('audio started');
          callbacks?.onStart?.();
        };

        const onEnded = () => {
          if (hasEnded || sessionId !== this.activePlaySessionId) return;
          hasEnded = true;
          this.isPlaying = false;
          this.isPausedState = false;
          logDebug('audio ended');
          cleanupListeners();
          this.cleanupAudio();
          callbacks?.onEnd?.();
          resolve(true);
        };

        const onError = (e: Event) => {
          if (hasEnded || sessionId !== this.activePlaySessionId) return;
          hasEnded = true;
          this.isPlaying = false;
          this.isPausedState = false;
          logDebug('audio playback error', e);
          cleanupListeners();
          this.cleanupAudio();
          callbacks?.onError?.(e);
          resolve(false);
        };

        player.addEventListener('playing', onPlaying, { once: true });
        player.addEventListener('ended', onEnded, { once: true });
        player.addEventListener('error', onError, { once: true });

        player.play().catch((playErr) => {
          if (hasEnded || sessionId !== this.activePlaySessionId) {
            resolve(false);
            return;
          }
          hasEnded = true;
          logDebug('Browser play promise rejected:', playErr?.message);
          cleanupListeners();
          this.cleanupAudio();
          callbacks?.onError?.(playErr);
          resolve(false);
        });
      });
    } catch (err) {
      this.handleErrors(err, 'playAudio');
      this.cleanupAudio();
      callbacks?.onError?.(err);
      return false;
    }
  }

  private stopPlayerOnly() {
    this.activePlaySessionId++;
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
        this.currentAudio.src = '';
      } catch {
        // ignore
      }
    }
    this.isPlaying = false;
    this.isPausedState = false;
    this.cleanupAudio();
  }

  public cancelSpeech() {
    this.activePlaySessionId++;
    if (this.currentAbortController) {
      try {
        this.currentAbortController.abort();
      } catch {
        // ignore
      }
      this.currentAbortController = null;
    }

    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
        this.currentAudio.src = '';
      } catch {
        // ignore
      }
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
