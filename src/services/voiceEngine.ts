import type { FishTtsDiagnostics, FishVoiceOption, VoiceState } from '../types';
import { fishAudioService, DEFAULT_FISH_VOICE_ID, type FishDiagnosticsListener } from './fishAudioService';
import { audioAnalyzer } from './audioAnalyzer';
import { speechSynthesisService } from './speechSynthesisService';
import { SpeechFormatter } from '../engine/speechFormatter';
import { soundEffects } from './soundEffects';

export type VoiceEngineStateListener = (state: VoiceState, message?: string) => void;

class JEEJARVISVoiceEngine {
  private currentState: VoiceState = 'idle';
  private stateListeners: Set<VoiceEngineStateListener> = new Set();
  private isMuted: boolean = false;
  private isHandsFree: boolean = false;
  private speechSpeed: number = 1.0;
  private speechVolume: number = 1.0;
  private primaryVoiceId: string = DEFAULT_FISH_VOICE_ID;
  private fallbackVoiceURI: string | null = null;
  private isUnlocked: boolean = false;
  private currentUtteranceId: number = 0;
  private activeAbortController: AbortController | null = null;
  private statusMessage: string | null = null;
  private fallbackNotice: string | null = null;
  private isPausedState: boolean = false;
  private pauseListeners: Set<(paused: boolean) => void> = new Set();

  constructor() {
    this.loadPreferences();
  }

  private loadPreferences() {
    if (typeof window === 'undefined') return;
    try {
      const savedMute = localStorage.getItem('jeejarvis_voice_muted');
      if (savedMute !== null) {
        this.isMuted = savedMute === 'true';
      }
      const savedHandsFree = localStorage.getItem('jeejarvis_voice_handsfree');
      if (savedHandsFree !== null) {
        this.isHandsFree = savedHandsFree === 'true';
      }
      const savedSpeed = localStorage.getItem('jeejarvis_voice_speed');
      if (savedSpeed) {
        const parsedSpeed = parseFloat(savedSpeed);
        if (!isNaN(parsedSpeed)) this.speechSpeed = Math.max(0.7, Math.min(1.5, parsedSpeed));
      }
      const savedVol = localStorage.getItem('jeejarvis_voice_volume');
      if (savedVol) {
        const parsedVol = parseFloat(savedVol);
        if (!isNaN(parsedVol)) this.speechVolume = Math.max(0, Math.min(1, parsedVol));
      }
      // Keep synced with FishAudioService's migrated voice ID
      this.primaryVoiceId = fishAudioService.getSelectedVoiceId();
    } catch {
      // ignore
    }
  }

  public subscribe(listener: VoiceEngineStateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.currentState, this.statusMessage || undefined);
    return () => this.stateListeners.delete(listener);
  }

  public getState(): VoiceState {
    return this.currentState;
  }

  public getStatusMessage(): string | null {
    return this.statusMessage;
  }

  public getFallbackNotice(): string | null {
    return this.fallbackNotice;
  }

  public setState(state: VoiceState, message?: string) {
    this.currentState = state;
    this.statusMessage = message || null;
    if (state !== 'speaking' && state !== 'generating_voice' && this.isPausedState) {
      this.setPausedState(false);
    }
    this.stateListeners.forEach((fn) => {
      try {
        fn(state, message);
      } catch (err) {
        console.error('[VoiceEngine] Listener error:', err);
      }
    });
  }

  private setPausedState(paused: boolean) {
    if (this.isPausedState === paused) return;
    this.isPausedState = paused;
    this.pauseListeners.forEach((fn) => {
      try {
        fn(paused);
      } catch {
        // ignore
      }
    });
  }

  public subscribePause(listener: (paused: boolean) => void): () => void {
    this.pauseListeners.add(listener);
    listener(this.isPausedState);
    return () => this.pauseListeners.delete(listener);
  }

  public getIsPaused(): boolean {
    return this.isPausedState;
  }

  public pauseSpeaking(): boolean {
    const pausedFish = fishAudioService.pausePlayback();
    const pausedBrowser = speechSynthesisService.pause();
    if (pausedFish || pausedBrowser || this.currentState === 'speaking') {
      this.setPausedState(true);
      return true;
    }
    return false;
  }

  public resumeSpeaking(): boolean {
    const resumedFish = fishAudioService.resumePlayback();
    const resumedBrowser = speechSynthesisService.resume();
    if (resumedFish || resumedBrowser || this.isPausedState) {
      this.setPausedState(false);
      return true;
    }
    return false;
  }

  public togglePauseSpeaking(): boolean {
    if (this.isPausedState) {
      this.resumeSpeaking();
      return false;
    }
    this.pauseSpeaking();
    return true;
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (muted && (this.currentState === 'speaking' || this.currentState === 'generating_voice')) {
      this.stopSpeaking();
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('jeejarvis_voice_muted', String(muted));
      } catch {
        // ignore
      }
    }
  }

  public getIsHandsFree(): boolean {
    return this.isHandsFree;
  }

  public setHandsFree(enabled: boolean) {
    this.isHandsFree = enabled;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('jeejarvis_voice_handsfree', String(enabled));
      } catch {
        // ignore
      }
    }
  }

  public getSpeechSpeed(): number {
    return this.speechSpeed;
  }

  public setSpeechSpeed(speed: number) {
    this.speechSpeed = speed;
    fishAudioService.setPlaybackRate(speed);
    speechSynthesisService.setRate(speed);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('jeejarvis_voice_speed', String(speed));
      } catch {
        // ignore
      }
    }
  }

  public getSpeechVolume(): number {
    return this.speechVolume;
  }

  public setSpeechVolume(vol: number) {
    this.speechVolume = vol;
    fishAudioService.setVolume(vol);
    speechSynthesisService.setVolume(vol);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('jeejarvis_voice_volume', String(vol));
      } catch {
        // ignore
      }
    }
  }

  public getSelectedVoiceId(): string {
    this.primaryVoiceId = fishAudioService.getSelectedVoiceId();
    return this.primaryVoiceId;
  }

  public setSelectedVoiceId(voiceId: string): string {
    const normalized = fishAudioService.setSelectedVoiceId(voiceId);
    this.primaryVoiceId = normalized;
    return normalized;
  }

  public addCustomVoice(voiceIdOrUrl: string, name?: string): FishVoiceOption | null {
    const added = fishAudioService.addCustomVoice(voiceIdOrUrl, name);
    if (added) {
      this.primaryVoiceId = added.id;
    }
    return added;
  }

  public setFallbackVoiceURI(uri: string | null) {
    this.fallbackVoiceURI = uri;
    speechSynthesisService.setVoiceURI(uri);
  }

  public async getAvailableVoices(): Promise<FishVoiceOption[]> {
    const voices = await fishAudioService.getAvailableVoices();
    this.primaryVoiceId = fishAudioService.getSelectedVoiceId();
    return voices;
  }

  public getDiagnostics(): FishTtsDiagnostics {
    return fishAudioService.getDiagnostics();
  }

  public subscribeDiagnostics(listener: FishDiagnosticsListener): () => void {
    return fishAudioService.subscribeDiagnostics(listener);
  }

  public async testVoiceSample(
    voiceId: string,
    voiceName?: string,
    sampleText?: string
  ): Promise<{ ok: boolean; usedFallback: boolean; error?: string; diagnostics: FishTtsDiagnostics }> {
    this.stopSpeaking();
    this.unlockAudio();
    const utteranceId = ++this.currentUtteranceId;
    this.setState('generating_voice', `Testing ${voiceName || voiceId.slice(0, 8)}...`);
    const result = await fishAudioService.testVoiceSample(voiceId, voiceName, sampleText, {
      onStart: () => {
        if (utteranceId === this.currentUtteranceId) {
          this.setState('speaking');
        }
      },
      onEnd: () => {
        if (utteranceId === this.currentUtteranceId) {
          this.setState('idle');
        }
      },
      onError: () => {
        if (utteranceId === this.currentUtteranceId) {
          this.setState('idle');
        }
      },
      onInterrupted: () => {
        if (utteranceId === this.currentUtteranceId) {
          this.setState('idle');
        }
      },
    });
    if (!result.ok && utteranceId === this.currentUtteranceId) {
      this.setState('idle');
    }
    return result;
  }

  public unlockAudio() {
    this.isUnlocked = true;
    audioAnalyzer.unlock();
    speechSynthesisService.unlockAudio();
    soundEffects.initAudio();
  }

  private cancelInflightSynthesis() {
    if (this.activeAbortController) {
      try {
        this.activeAbortController.abort();
      } catch {
        // ignore
      }
      this.activeAbortController = null;
    }
    this.activeStream = null;
  }

  private activeStream: {
    utteranceId: number;
    languageHint: string;
    abortController: AbortController;
    buffer: string;
    queue: Array<{ text: string; blobPromise: Promise<Blob | null> }>;
    ended: boolean;
    startedSpeaking: boolean;
    fallbackActive: boolean;
    onComplete?: () => void;
    wakeConsumer: (() => void) | null;
    consumerPromise: Promise<void>;
  } | null = null;

  public interrupt() {
    this.currentUtteranceId++;
    this.cancelInflightSynthesis();
    fishAudioService.cancelSpeech();
    speechSynthesisService.stop();
    this.setPausedState(false);
    if (this.currentState === 'speaking' || this.currentState === 'generating_voice') {
      soundEffects.playErrorPulse();
      this.setState('interrupted', 'Speech interrupted');
    }
  }

  public stopSpeaking() {
    this.currentUtteranceId++;
    this.cancelInflightSynthesis();
    fishAudioService.cancelSpeech();
    speechSynthesisService.stop();
    this.setPausedState(false);
    if (this.currentState === 'speaking' || this.currentState === 'generating_voice') {
      this.setState('idle');
    }
  }

  /**
   * Begins an incremental sentence-level TTS streaming session.
   * Audio synthesis starts immediately as soon as each sentence completes in the AI stream.
   */
  public startStreamingSession(languageHint: string = 'en', onComplete?: () => void): number {
    this.currentUtteranceId++;
    this.cancelInflightSynthesis();
    fishAudioService.cancelSpeech();
    speechSynthesisService.stop();

    const utteranceId = this.currentUtteranceId;
    if (this.isMuted) {
      this.setState('idle');
      return utteranceId;
    }

    const abortController = new AbortController();
    this.activeAbortController = abortController;
    this.fallbackNotice = null;

    const streamObj: NonNullable<typeof this.activeStream> = {
      utteranceId,
      languageHint,
      abortController,
      buffer: '',
      queue: [],
      ended: false,
      startedSpeaking: false,
      fallbackActive: false,
      onComplete,
      wakeConsumer: null,
      consumerPromise: Promise.resolve(),
    };

    this.activeStream = streamObj;
    streamObj.consumerPromise = this.runStreamConsumer(streamObj);
    return utteranceId;
  }

  public updateStreamingLanguage(utteranceId: number | null | undefined, languageHint: string) {
    const stream = this.activeStream;
    if (!stream || !languageHint) return;
    if (utteranceId !== undefined && utteranceId !== null && stream.utteranceId !== utteranceId) return;
    stream.languageHint = languageHint;
  }

  public pushStreamingText(delta: string, utteranceId?: number) {
    const stream = this.activeStream;
    if (!stream || this.isMuted) return;
    if (utteranceId !== undefined && stream.utteranceId !== utteranceId) return;
    if (stream.utteranceId !== this.currentUtteranceId) return;

    stream.buffer += delta;

    // Auto-detect Tamil Unicode in streamed chunks if initial hint was English/auto
    if (/[\u0B80-\u0BFF]/.test(delta) && stream.languageHint !== 'ta') {
      stream.languageHint = 'ta';
    }

    // Do not split inside an unclosed triple-backtick code fence
    const fenceCount = (stream.buffer.match(/```/g) || []).length;
    if (fenceCount % 2 === 1) {
      return;
    }

    // Dispatch first complete sentence promptly (~65+ chars) to minimize TTS startup latency,
    // then buffer fuller blocks (~240+ chars) so studio prosody remains smooth.
    const isFirstSegment = !stream.startedSpeaking && stream.queue.length === 0;
    const minBuffer = isFirstSegment ? 65 : 240;
    const minSentence = isFirstSegment ? 50 : 120;
    if (stream.buffer.length >= minBuffer) {
      const match = stream.buffer.match(/^([\s\S]*?(?:[^\d][.!?।]|[\r\n]{2,}))(?:\s+)([\s\S]*)$/);
      if (match && match[1].trim().length >= minSentence) {
        const rawBlock = match[1].trim();
        stream.buffer = match[2];
        this.enqueueStreamSentence(stream, rawBlock);
      }
    }
  }

  public async endStreamingSession(languageHint?: string, utteranceId?: number): Promise<void> {
    const stream = this.activeStream;
    if (!stream) {
      if (this.isMuted) {
        this.setState('idle');
      }
      return;
    }
    if (utteranceId !== undefined && stream.utteranceId !== utteranceId) return;
    if (languageHint) stream.languageHint = languageHint;

    const leftover = stream.buffer.trim();
    stream.buffer = '';
    if (leftover) {
      for (const seg of this.splitIntoSpeechSegments(leftover)) {
        this.enqueueStreamSentence(stream, seg);
      }
    }
    stream.ended = true;
    stream.wakeConsumer?.();
    stream.wakeConsumer = null;

    await stream.consumerPromise;
  }

  private enqueueStreamSentence(stream: NonNullable<typeof this.activeStream>, rawSentence: string) {
    if (!rawSentence || stream.utteranceId !== this.currentUtteranceId) return;
    const formatted = SpeechFormatter.formatForSpeech(rawSentence, false);
    if (!formatted || !/[A-Za-z0-9\u0B80-\u0BFF\u0900-\u097F]/.test(formatted)) return;

    if (!stream.startedSpeaking && this.currentState !== 'speaking' && this.currentState !== 'generating_voice') {
      this.setState('generating_voice', 'Preparing Fish Audio voice...');
    }

    const activeVoice = fishAudioService.getSelectedVoiceId();
    this.primaryVoiceId = activeVoice;

    const blobPromise = fishAudioService.generateSpeech(
      formatted,
      activeVoice,
      stream.abortController.signal
    );
    stream.queue.push({ text: formatted, blobPromise });
    stream.wakeConsumer?.();
    stream.wakeConsumer = null;
  }

  private async runStreamConsumer(stream: NonNullable<typeof this.activeStream>): Promise<void> {
    try {
      while (stream.utteranceId === this.currentUtteranceId) {
        if (stream.queue.length === 0) {
          if (stream.ended) break;
          await new Promise<void>((resolve) => {
            stream.wakeConsumer = resolve;
          });
          continue;
        }

        const item = stream.queue.shift()!;
        if (stream.utteranceId !== this.currentUtteranceId) return;

        if (stream.fallbackActive) {
          await this.speakSingleFallbackSegment(item.text, stream.languageHint, stream.utteranceId);
          continue;
        }

        const audioBlob = await item.blobPromise;
        if (stream.utteranceId !== this.currentUtteranceId) return;

        if (audioBlob && audioBlob.size > 200) {
          this.fallbackNotice = null;
          if (!stream.startedSpeaking) {
            stream.startedSpeaking = true;
            this.setState('speaking');
            soundEffects.playSpeechStart();
          }

          let failedWithPlaybackErr = false;
          const played = await fishAudioService.playAudio(audioBlob, {
            onStart: () => {
              if (stream.utteranceId === this.currentUtteranceId) {
                this.setState('speaking');
              }
            },
            onError: () => {
              failedWithPlaybackErr = true;
            },
          });

          if (stream.utteranceId !== this.currentUtteranceId) return;

          if (!played || failedWithPlaybackErr) {
            this.fallbackNotice = 'Audio playback fallback used for this segment.';
            await this.speakSingleFallbackSegment(item.text, stream.languageHint, stream.utteranceId);
          }
        } else {
          if (fishAudioService.isHardUnavailable()) {
            stream.fallbackActive = true;
          }
          this.fallbackNotice = fishAudioService.getLastFallbackReason() || 'Voice service is temporarily unavailable.';
          await this.speakSingleFallbackSegment(item.text, stream.languageHint, stream.utteranceId);
        }
      }

      if (stream.utteranceId === this.currentUtteranceId) {
        this.setState('idle');
        stream.onComplete?.();
      }
    } finally {
      if (this.activeAbortController === stream.abortController) {
        this.activeAbortController = null;
      }
      if (this.activeStream === stream) {
        this.activeStream = null;
      }
    }
  }

  private async speakSingleFallbackSegment(
    speechText: string,
    languageHint: string,
    utteranceId: number
  ): Promise<void> {
    if (utteranceId !== this.currentUtteranceId || !speechText) return;
    this.setState('speaking', 'Voice service temporarily unavailable • Fallback active');
    try {
      await speechSynthesisService.speak(
        speechText,
        languageHint,
        () => {
          if (utteranceId === this.currentUtteranceId) {
            this.setState('speaking', 'Fallback voice active');
          }
        },
        undefined,
        (err) => console.warn('[VoiceEngine] Fallback segment error:', err)
      );
    } catch {
      // ignore
    }
  }

  /**
   * Splits longer text into natural 1-2 sentence segments so Fish Audio starts speaking
   * quickly without waiting for a huge paragraph to synthesize all at once.
   */
  private splitIntoSpeechSegments(text: string): string[] {
    const cleaned = text.trim();
    if (cleaned.length <= 560) return [cleaned];

    const rawSentences = cleaned.match(/[^.!?।]+[.!?।]+(?:\s|$)|[^.!?।]+$/g) || [cleaned];
    const segments: string[] = [];
    let buffer = '';

    for (const raw of rawSentences) {
      const sentence = raw.trim();
      if (!sentence) continue;
      if (!buffer) {
        buffer = sentence;
      } else if (buffer.length + sentence.length + 1 <= 500) {
        buffer += ' ' + sentence;
      } else {
        segments.push(buffer);
        buffer = sentence;
      }
    }
    if (buffer) {
      segments.push(buffer);
    }

    return segments.length > 0 ? segments : [cleaned];
  }

  /**
   * Primary voice output pipeline:
   * Stop any previous speech -> Format text -> Fish Audio TTS -> Audio Playback -> Orb SPEAKING.
   * Automatically falls back to browser speech synthesis only if Fish Audio API is unavailable.
   */
  public async speakAIResponse(
    rawText: string,
    languageHint: string = 'en',
    onComplete?: () => void
  ): Promise<void> {
    // Guarantee zero overlapping audio streams before starting a new response
    this.currentUtteranceId++;
    this.cancelInflightSynthesis();
    fishAudioService.cancelSpeech();
    speechSynthesisService.stop();

    if (this.isMuted || !rawText || !rawText.trim()) {
      this.setState('idle');
      onComplete?.();
      return;
    }

    const utteranceId = this.currentUtteranceId;
    const speechText = SpeechFormatter.formatForSpeech(rawText, true);

    if (!speechText) {
      this.setState('idle');
      onComplete?.();
      return;
    }

    const abortController = new AbortController();
    this.activeAbortController = abortController;
    this.fallbackNotice = null;
    this.setState('generating_voice', 'Preparing Fish Audio voice...');

    const segments = this.splitIntoSpeechSegments(speechText);

    const activeVoice = fishAudioService.getSelectedVoiceId();
    this.primaryVoiceId = activeVoice;

    try {
      // Prefetch queue: fetch segment 0 immediately, prefetch next segment while previous plays
      let nextBlobPromise: Promise<Blob | null> | null = fishAudioService.generateSpeech(
        segments[0],
        activeVoice,
        abortController.signal
      );

      for (let i = 0; i < segments.length; i++) {
        if (utteranceId !== this.currentUtteranceId) return;

        const audioBlob = await nextBlobPromise;

        if (utteranceId !== this.currentUtteranceId) return;

        // Prefetch the next segment immediately while playing current segment
        if (i + 1 < segments.length) {
          nextBlobPromise = fishAudioService.generateSpeech(
            segments[i + 1],
            activeVoice,
            abortController.signal
          );
        } else {
          nextBlobPromise = null;
        }

        if (audioBlob && audioBlob.size > 200) {
          this.fallbackNotice = null;
          if (i === 0) {
            this.setState('speaking');
            soundEffects.playSpeechStart();
          }

          let failedWithPlaybackErr = false;
          const played = await fishAudioService.playAudio(audioBlob, {
            onStart: () => {
              if (utteranceId === this.currentUtteranceId) {
                this.setState('speaking');
              }
            },
            onError: () => {
              failedWithPlaybackErr = true;
            },
            onInterrupted: () => {
              // handled by interrupt()
            },
          });

          if (utteranceId !== this.currentUtteranceId) return;

          if (!played || failedWithPlaybackErr) {
            const remainingText = segments.slice(i).join(' ');
            this.fallbackNotice = 'Voice service is temporarily unavailable. Using browser voice fallback.';
            await this.executeFallbackVoice(remainingText, languageHint, onComplete, utteranceId);
            return;
          }
        } else {
          // Fish Audio returned null / unavailable -> fallback gracefully for remaining segments
          if (utteranceId !== this.currentUtteranceId) return;
          const remainingText = segments.slice(i).join(' ');
          this.fallbackNotice = fishAudioService.getLastFallbackReason() || 'Voice service is temporarily unavailable.';
          await this.executeFallbackVoice(remainingText, languageHint, onComplete, utteranceId);
          return;
        }
      }

      if (utteranceId === this.currentUtteranceId) {
        this.setState('idle');
        onComplete?.();
      }
    } catch (err) {
      if (utteranceId !== this.currentUtteranceId) return;
      console.warn('[VoiceEngine] Fish Audio pipeline exception, using fallback voice:', err);
      this.fallbackNotice = 'Voice service is temporarily unavailable.';
      await this.executeFallbackVoice(speechText, languageHint, onComplete, utteranceId);
    } finally {
      if (this.activeAbortController === abortController) {
        this.activeAbortController = null;
      }
    }
  }

  /**
   * Graceful fallback to browser speech synthesis when Fish Audio is temporarily unavailable
   */
  private async executeFallbackVoice(
    speechText: string,
    languageHint: string,
    onComplete?: () => void,
    expectedUtteranceId?: number
  ): Promise<void> {
    const utteranceId = expectedUtteranceId ?? this.currentUtteranceId;
    if (utteranceId !== this.currentUtteranceId) return;

    this.setState('speaking', 'Voice service temporarily unavailable • Fallback active');
    fishAudioService.reportBrowserFallbackPlayback(this.fallbackNotice || undefined);

    try {
      await speechSynthesisService.speak(
        speechText,
        languageHint,
        () => {
          if (utteranceId === this.currentUtteranceId) {
            this.setState('speaking', 'Fallback voice active');
          }
        },
        () => {
          if (utteranceId === this.currentUtteranceId) {
            this.setState('idle');
            onComplete?.();
          }
        },
        (err) => {
          console.warn('[VoiceEngine] Fallback speech error:', err);
          if (utteranceId === this.currentUtteranceId) {
            this.setState('idle');
            onComplete?.();
          }
        }
      );
    } catch {
      if (utteranceId === this.currentUtteranceId) {
        this.setState('idle');
        onComplete?.();
      }
    }
  }
}

export const voiceEngine = new JEEJARVISVoiceEngine();
