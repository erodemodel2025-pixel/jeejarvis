import { soundEffects } from './soundEffects';
import { audioAnalyzer } from './audioAnalyzer';
import { correctTamilTranscript } from '../intelligence/tamilTextCorrector';

interface SpeechRecognitionErrorEvent extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionResultItem {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultList {
  length: number;
  item(index: number): SpeechRecognitionResult;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  item(index: number): SpeechRecognitionResultItem;
  [index: number]: SpeechRecognitionResultItem;
}

interface SpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface ISpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onaudiostart: ((this: ISpeechRecognition, ev: Event) => void) | null;
  onspeechstart: ((this: ISpeechRecognition, ev: Event) => void) | null;
  onspeechend: ((this: ISpeechRecognition, ev: Event) => void) | null;
  onerror: ((this: ISpeechRecognition, ev: SpeechRecognitionErrorEvent) => void) | null;
  onresult: ((this: ISpeechRecognition, ev: SpeechRecognitionEvent) => void) | null;
  onstart: ((this: ISpeechRecognition, ev: Event) => void) | null;
  onend: ((this: ISpeechRecognition, ev: Event) => void) | null;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => ISpeechRecognition;
    webkitSpeechRecognition?: new () => ISpeechRecognition;
  }
}

export type RecognitionErrorCode =
  | 'permission_denied'
  | 'not_supported'
  | 'no_microphone'
  | 'no_speech'
  | 'network_error'
  | 'aborted'
  | 'timeout'
  | 'unknown';

export interface TranscriptMetadata {
  originalTranscript: string;
  correctedTranscript: string;
  correctionApplied: boolean;
  correctionReason?: string;
  source?: 'webspeech' | 'server_stt';
}

export interface StartListeningOptions {
  pushToTalk?: boolean;
  classroomMode?: boolean;
  maxUtteranceMs?: number;
  idleNoSpeechMs?: number;
  silenceEndpointMs?: number;
}

export interface RecognitionCallbacks {
  onStart: () => void;
  onSpeechStart?: () => void;
  onSpeechEnd?: () => void;
  onEndpointPending?: (remainingMs: number) => void;
  onTranscribing?: () => void;
  onInterimResult: (
    transcript: string,
    meta?: { speakerLocked: boolean; distantNoiseRejected: boolean; confidence: number | null }
  ) => void;
  onFinalResult: (transcript: string, confidence: number | null, meta?: TranscriptMetadata) => void;
  onError: (errorCode: RecognitionErrorCode, message: string) => void;
  onEnd: () => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to encode audio recording'));
    reader.readAsDataURL(blob);
  });
}

class SpeechRecognitionService {
  private recognition: ISpeechRecognition | null = null;
  private wakeRecognition: ISpeechRecognition | null = null;
  private isListening: boolean = false;
  private isStarting: boolean = false;
  private activeSessionId: number = 0;
  private currentStream: MediaStream | null = null;
  private callbacks: RecognitionCallbacks | null = null;
  private currentLang: string = 'en-IN';
  private preferredLanguageMode: string = 'auto';

  // Hybrid MediaRecorder backup for unsupported browsers or Tamil/Tanglish server transcription
  private mediaRecorder: MediaRecorder | null = null;
  private mediaRecorderChunks: Blob[] = [];
  private mediaRecorderMime: string = 'audio/webm';
  private recorderOnlyMode: boolean = false;
  private recorderAutoEndpointTimer: number | null = null;
  private hadSignificantAudioEnergy: boolean = false;

  // Timers (all cleared deterministically on stop/end/abort)
  private startWatchdogTimer: number | null = null;
  private silenceTimer: number | null = null;
  private monitorTimer: number | null = null;
  private maxUtteranceTimer: number | null = null;
  private idleNoSpeechTimer: number | null = null;
  private endpointPendingTimer: number | null = null;

  private confirmedTranscript: string = '';
  private currentInterim: string = '';
  private rawUnfilteredFallback: string = '';
  private lastConfidence: number | null = null;

  // Adaptive VAD + Endpointing state (1.5s–2.5s natural speech pause default 1.8s)
  private classroomMode: boolean = false;
  private pushToTalkMode: boolean = true;
  private SILENCE_TIMEOUT_MS: number = 1800;
  private MAX_UTTERANCE_MS: number = 18000;
  private IDLE_NO_SPEECH_MS: number = 8000;

  private listeningStartedAt: number = 0;
  private silenceDeadlineAt: number = 0;
  private speechOnsetAccumMs: number = 0;
  private speechDetected: boolean = false;
  private primarySpeakerAnchorRms: number = 0;
  private lastPrimarySpeechAt: number = 0;
  private hasAnchoredPrimarySpeaker: boolean = false;
  private isCommittingManual: boolean = false;

  private wakeWordWanted: boolean = false;
  private wakeRestartTimer: number | null = null;
  private wakeRestartAttempts: number = 0;
  private onWakeDetectedCallback: (() => void) | null = null;
  private onWakeUnavailableCallback: ((reason: string) => void) | null = null;

  public setLanguage(lang?: string) {
    this.preferredLanguageMode = (lang || 'auto').trim();
    let mapped = 'en-IN';
    if (lang === 'ta') mapped = 'ta-IN';
    else if (lang === 'auto' || lang === 'en-IN' || lang === 'tanglish') mapped = 'en-IN';
    else if (lang === 'en') mapped = 'en-US';
    else if (lang === 'hi') mapped = 'hi-IN';
    else if (lang === 'te') mapped = 'te-IN';
    else if (lang === 'ml') mapped = 'ml-IN';
    else if (lang === 'kn') mapped = 'kn-IN';
    else mapped = 'en-IN';
    this.currentLang = mapped;
    if (this.recognition) {
      this.recognition.lang = mapped;
    }
  }

  public getLanguageCode(): string {
    return this.currentLang;
  }

  public getSilenceTimeout(): number {
    return this.SILENCE_TIMEOUT_MS;
  }

  public setSilenceTimeout(ms: number) {
    this.SILENCE_TIMEOUT_MS = Math.max(800, Math.min(3500, Math.round(ms)));
  }

  public setClassroomMode(enabled: boolean) {
    this.classroomMode = enabled;
    audioAnalyzer.setClassroomMode(enabled);
  }

  public getTelemetrySnapshot() {
    const now = Date.now();
    return {
      speechDetected: this.speechDetected,
      lastConfidence: this.lastConfidence,
      listeningDurationMs: this.isListening && this.listeningStartedAt > 0 ? now - this.listeningStartedAt : 0,
      endpointRemainingMs:
        this.isListening && this.silenceDeadlineAt > now ? Math.max(0, this.silenceDeadlineAt - now) : 0,
      vadState: !this.isListening
        ? 'idle'
        : this.silenceDeadlineAt > now
        ? 'endpointPending'
        : this.speechDetected
        ? 'speechDetected'
        : 'waitingForSpeech',
      silenceThresholdMs: this.SILENCE_TIMEOUT_MS,
      activeTrackCount: this.currentStream
        ? this.currentStream.getTracks().filter((t) => t.readyState === 'live').length
        : audioAnalyzer.getActiveTrackCount(),
      audioInputActive: this.isListening && audioAnalyzer.isAudioInputActive(),
    };
  }

  public isWebSpeechSupported(): boolean {
    return Boolean(typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition));
  }

  public isSupported(): boolean {
    const hasMediaRecorder =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';
    return this.isWebSpeechSupported() || hasMediaRecorder;
  }

  public async checkMicrophonePermission(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unknown';
    try {
      const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
      return 'unknown';
    } catch {
      return 'unknown';
    }
  }

  private clearAllTimers() {
    if (this.startWatchdogTimer) {
      clearTimeout(this.startWatchdogTimer);
      this.startWatchdogTimer = null;
    }
    if (this.endpointPendingTimer) {
      clearTimeout(this.endpointPendingTimer);
      this.endpointPendingTimer = null;
    }
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.monitorTimer) {
      clearInterval(this.monitorTimer);
      this.monitorTimer = null;
    }
    if (this.maxUtteranceTimer) {
      clearTimeout(this.maxUtteranceTimer);
      this.maxUtteranceTimer = null;
    }
    if (this.idleNoSpeechTimer) {
      clearTimeout(this.idleNoSpeechTimer);
      this.idleNoSpeechTimer = null;
    }
    if (this.recorderAutoEndpointTimer) {
      clearTimeout(this.recorderAutoEndpointTimer);
      this.recorderAutoEndpointTimer = null;
    }
    this.silenceDeadlineAt = 0;
  }

  private startMediaRecorderBackup(stream: MediaStream) {
    this.mediaRecorderChunks = [];
    if (typeof MediaRecorder === 'undefined') return;
    try {
      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      let chosenType = '';
      if (typeof MediaRecorder.isTypeSupported === 'function') {
        chosenType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      }
      const mr = chosenType ? new MediaRecorder(stream, { mimeType: chosenType }) : new MediaRecorder(stream);
      this.mediaRecorderMime = mr.mimeType || chosenType || 'audio/webm';
      mr.ondataavailable = (evt: BlobEvent) => {
        if (evt.data && evt.data.size > 0) {
          this.mediaRecorderChunks.push(evt.data);
        }
      };
      mr.start(250);
      this.mediaRecorder = mr;
    } catch {
      this.mediaRecorder = null;
      this.mediaRecorderChunks = [];
    }
  }

  private stopAndCollectAudioBlob(): Promise<{ blob: Blob; mimeType: string } | null> {
    const mr = this.mediaRecorder;
    const mimeType = this.mediaRecorderMime || 'audio/webm';
    if (!mr) return Promise.resolve(null);
    this.mediaRecorder = null;

    if (mr.state === 'inactive') {
      const chunks = this.mediaRecorderChunks.splice(0);
      if (chunks.length === 0) return Promise.resolve(null);
      return Promise.resolve({ blob: new Blob(chunks, { type: mimeType }), mimeType });
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        const chunks = this.mediaRecorderChunks.splice(0);
        if (chunks.length === 0) {
          resolve(null);
        } else {
          resolve({ blob: new Blob(chunks, { type: mimeType }), mimeType });
        }
      };
      const safety = window.setTimeout(finish, 450);
      mr.onstop = () => {
        clearTimeout(safety);
        finish();
      };
      try {
        mr.stop();
      } catch {
        clearTimeout(safety);
        finish();
      }
    });
  }

  private async tryServerAudioTranscription(
    audioData: { blob: Blob; mimeType: string } | null,
    sessionId: number
  ): Promise<TranscriptMetadata | null> {
    if (!audioData || audioData.blob.size < 1400) return null;
    if (sessionId !== this.activeSessionId) return null;
    try {
      this.callbacks?.onTranscribing?.();
      const base64 = await blobToBase64(audioData.blob);
      if (!base64 || sessionId !== this.activeSessionId) return null;

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 14000);
      try {
        const res = await fetch('/api/stt/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            audioBase64: base64,
            mimeType: audioData.mimeType,
            languageHint: this.preferredLanguageMode || 'auto',
          }),
        });
        if (!res.ok) return null;
        const json = await res.json();
        const raw = String(json?.originalTranscript || json?.correctedTranscript || '').trim();
        const corrected = String(json?.correctedTranscript || raw).trim();
        if (!corrected || corrected.length < 2) return null;
        return {
          originalTranscript: raw || corrected,
          correctedTranscript: corrected,
          correctionApplied: Boolean(json?.correctionApplied && raw !== corrected),
          correctionReason: Array.isArray(json?.corrections) ? json.corrections[0]?.reason : undefined,
          source: 'server_stt',
        };
      } finally {
        clearTimeout(timeoutId);
      }
    } catch {
      return null;
    }
  }

  private finalizeWithTranscript(rawText: string, confidence: number | null, metaOverride?: TranscriptMetadata) {
    const correction = correctTamilTranscript(rawText);
    const meta: TranscriptMetadata = metaOverride || {
      originalTranscript: correction.originalText || rawText.trim(),
      correctedTranscript: correction.correctedText || rawText.trim(),
      correctionApplied: correction.correctionApplied,
      correctionReason: correction.corrections[0]?.reason,
      source: 'webspeech',
    };
    const finalText = meta.correctedTranscript || rawText.trim();
    this.callbacks?.onFinalResult(finalText, confidence, meta);
  }

  private startPrimarySpeakerMonitor(sessionId: number) {
    if (this.monitorTimer) clearInterval(this.monitorTimer);
    this.primarySpeakerAnchorRms = 0;
    this.lastPrimarySpeechAt = 0;
    this.hasAnchoredPrimarySpeaker = false;
    this.speechDetected = false;
    this.hadSignificantAudioEnergy = false;
    this.speechOnsetAccumMs = 0;

    const minOnsetDurationMs = this.classroomMode ? 175 : this.pushToTalkMode ? 65 : 110;
    const hangoverMs = this.classroomMode ? 520 : 680;

    this.monitorTimer = window.setInterval(() => {
      if (!this.isListening || sessionId !== this.activeSessionId) return;
      const { rms, vocalBandEnergy, ambientNoiseFloor } = audioAnalyzer.getMicSpeechMetrics();

      const floorMult = this.classroomMode ? 2.65 : this.pushToTalkMode ? 1.5 : 1.95;
      const minRms = this.classroomMode ? 0.022 : this.pushToTalkMode ? 0.007 : 0.012;
      const minVocal = this.classroomMode ? 0.075 : this.pushToTalkMode ? 0.028 : 0.045;
      const closeMicFloor = Math.max(minRms, ambientNoiseFloor * floorMult);

      if (rms >= minRms) {
        this.hadSignificantAudioEnergy = true;
      }

      if (!this.hasAnchoredPrimarySpeaker) {
        if (rms >= closeMicFloor && vocalBandEnergy >= minVocal) {
          this.speechOnsetAccumMs += 55;
          if (this.speechOnsetAccumMs >= minOnsetDurationMs) {
            this.hasAnchoredPrimarySpeaker = true;
            this.speechDetected = true;
            this.hadSignificantAudioEnergy = true;
            this.primarySpeakerAnchorRms = rms;
            this.lastPrimarySpeechAt = Date.now();
            this.clearIdleNoSpeechTimer();
            this.callbacks?.onSpeechStart?.();

            if (this.recorderOnlyMode && !this.pushToTalkMode) {
              this.resetSilenceTimer(sessionId);
            }
          }
        } else {
          this.speechOnsetAccumMs = Math.max(0, this.speechOnsetAccumMs - 30);
        }
      } else {
        const anchorRatio = this.classroomMode ? 0.52 : 0.42;
        const gateThreshold = Math.max(closeMicFloor, this.primarySpeakerAnchorRms * anchorRatio);
        if (rms >= gateThreshold && vocalBandEnergy >= minVocal * 0.9) {
          this.lastPrimarySpeechAt = Date.now();
          if (!this.speechDetected) {
            this.speechDetected = true;
            this.callbacks?.onSpeechStart?.();
          }
          if (this.recorderOnlyMode && !this.pushToTalkMode) {
            this.resetSilenceTimer(sessionId);
          }
          this.primarySpeakerAnchorRms =
            rms > this.primarySpeakerAnchorRms
              ? this.primarySpeakerAnchorRms * 0.65 + rms * 0.35
              : this.primarySpeakerAnchorRms * 0.96 + rms * 0.04;
        } else if (this.speechDetected && Date.now() - this.lastPrimarySpeechAt > hangoverMs) {
          this.speechDetected = false;
          this.callbacks?.onSpeechEnd?.();
        }
      }
    }, 55);
  }

  private clearIdleNoSpeechTimer() {
    if (this.idleNoSpeechTimer) {
      clearTimeout(this.idleNoSpeechTimer);
      this.idleNoSpeechTimer = null;
    }
  }

  private isClassroomDistantNoise(confidence: number | null): boolean {
    if (!this.classroomMode) return false;
    if (!audioAnalyzer.isAudioInputActive()) return false;
    const { rms, ambientNoiseFloor } = audioAnalyzer.getMicSpeechMetrics();
    if (rms <= 0) return false;
    const isNearNoiseFloor = rms < Math.max(0.015, ambientNoiseFloor * 1.25);
    const isLowConfidence = confidence !== null && confidence > 0 && confidence < 0.45;
    return isNearNoiseFloor && isLowConfidence && !this.hasAnchoredPrimarySpeaker;
  }

  private validateTranscript(raw: string, confidence: number | null): string | null {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    const meaningful = cleaned.replace(/[\s.,!?;:'"()\-_]+/g, '');
    if (meaningful.length < 2) return null;
    if (/^(?:uh+|um+|hmm+|hm+|ah+|er+|mm+|oh+|huh+|mhm+)\W*$/i.test(cleaned)) {
      return null;
    }
    if (confidence !== null && confidence > 0 && confidence < 0.22 && cleaned.split(/\s+/).length <= 2) {
      return null;
    }
    return cleaned;
  }

  private resetSilenceTimer(sessionId: number) {
    if (this.pushToTalkMode) {
      return;
    }
    if (this.endpointPendingTimer) {
      clearTimeout(this.endpointPendingTimer);
      this.endpointPendingTimer = null;
    }
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    const timeoutMs = this.SILENCE_TIMEOUT_MS;
    this.silenceDeadlineAt = Date.now() + timeoutMs;

    const pauseDelayMs = Math.min(450, Math.floor(timeoutMs * 0.4));
    this.endpointPendingTimer = window.setTimeout(() => {
      if (sessionId !== this.activeSessionId || !this.isListening) return;
      const remaining = Math.max(0, this.silenceDeadlineAt - Date.now());
      if (remaining > 0) {
        this.callbacks?.onEndpointPending?.(remaining);
      }
    }, pauseDelayMs);

    this.silenceTimer = window.setTimeout(() => {
      if (sessionId !== this.activeSessionId || !this.isListening) return;
      if (this.recorderOnlyMode) {
        this.commitSpeech();
        return;
      }
      const valid = this.validateTranscript(this.getBestTranscript(), this.lastConfidence);
      if (valid) {
        this.commitSpeech();
      } else {
        void this.handleQuietOrFallbackEnd(sessionId, 'no_speech', 'No clear speech detected. Tap the orb or Mic to try again.');
      }
    }, timeoutMs);
  }

  private async handleQuietOrFallbackEnd(
    sessionId: number,
    fallbackErrCode: RecognitionErrorCode,
    fallbackMsg: string
  ) {
    const audioData = await this.stopAndCollectAudioBlob();
    this.stopListeningInternal(false);

    if (sessionId !== this.activeSessionId) return;

    const shouldTryServerStt =
      Boolean(audioData && audioData.blob.size >= 1600) &&
      (this.recorderOnlyMode ||
        this.hadSignificantAudioEnergy ||
        this.preferredLanguageMode === 'ta' ||
        this.preferredLanguageMode === 'tanglish');

    if (shouldTryServerStt) {
      const serverRes = await this.tryServerAudioTranscription(audioData, sessionId);
      if (serverRes && sessionId === this.activeSessionId) {
        this.finalizeWithTranscript(serverRes.correctedTranscript, null, serverRes);
        return;
      }
    }

    if (sessionId === this.activeSessionId) {
      this.callbacks?.onError(fallbackErrCode, fallbackMsg);
    }
  }

  private getBestTranscript(): string {
    const gated = [this.confirmedTranscript, this.currentInterim].filter(Boolean).join(' ').trim();
    if (gated.length >= 2) return gated;
    if (this.rawUnfilteredFallback.trim().length >= 2) {
      return this.rawUnfilteredFallback.trim();
    }
    return '';
  }

  private appendConfirmedSegment(newSegment: string) {
    const clean = newSegment.trim();
    if (!clean) return;
    if (!this.confirmedTranscript) {
      this.confirmedTranscript = clean;
      return;
    }
    const existingLower = this.confirmedTranscript.toLowerCase();
    const newLower = clean.toLowerCase();
    if (existingLower === newLower || existingLower.endsWith(` ${newLower}`)) {
      return;
    }
    this.confirmedTranscript = `${this.confirmedTranscript} ${clean}`.trim();
  }

  private attachRecognitionHandlers(rec: ISpeechRecognition, sessionId: number) {
    rec.onstart = () => {
      if (sessionId !== this.activeSessionId) return;
      if (this.startWatchdogTimer) {
        clearTimeout(this.startWatchdogTimer);
        this.startWatchdogTimer = null;
      }
      this.isStarting = false;
      this.isListening = true;
      this.isCommittingManual = false;
      this.listeningStartedAt = Date.now();
      this.confirmedTranscript = '';
      this.currentInterim = '';
      this.rawUnfilteredFallback = '';
      this.lastConfidence = null;
      soundEffects.playListeningStart();
      this.startPrimarySpeakerMonitor(sessionId);

      // Hard max utterance safety cap (never remains listening forever)
      this.maxUtteranceTimer = window.setTimeout(() => {
        if (sessionId !== this.activeSessionId || !this.isListening) return;
        const best = this.getBestTranscript();
        if (best.length >= 2) {
          this.commitSpeech();
        } else {
          void this.handleQuietOrFallbackEnd(sessionId, 'timeout', 'Listening timed out cleanly. Tap Speak to try again.');
        }
      }, this.MAX_UTTERANCE_MS);

      // Idle no-speech safety timeout (in Tap-to-Talk / Wake-word)
      if (!this.pushToTalkMode) {
        this.idleNoSpeechTimer = window.setTimeout(() => {
          if (sessionId !== this.activeSessionId || !this.isListening) return;
          if (!this.speechDetected && this.getBestTranscript().length < 2) {
            void this.handleQuietOrFallbackEnd(sessionId, 'no_speech', 'No speech detected. Hold or tap Mic when ready.');
          }
        }, this.IDLE_NO_SPEECH_MS);
      }

      this.callbacks?.onStart();
    };

    rec.onresult = (event: SpeechRecognitionEvent) => {
      if (sessionId !== this.activeSessionId) return;

      let newFinal = '';
      let newInterim = '';
      let confSum = 0;
      let confCount = 0;

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const alt = event.results[i][0];
        const transcript = alt?.transcript || '';
        if (typeof alt?.confidence === 'number' && alt.confidence > 0) {
          confSum += alt.confidence;
          confCount += 1;
        }
        if (event.results[i].isFinal) {
          newFinal += (newFinal ? ' ' : '') + transcript.trim();
        } else {
          newInterim += transcript;
        }
      }

      if (confCount > 0) {
        this.lastConfidence = Math.round((confSum / confCount) * 100) / 100;
      }

      const rawCombined = [newFinal, newInterim].filter(Boolean).join(' ').trim();
      if (rawCombined) {
        this.rawUnfilteredFallback = rawCombined;
      }

      // Only suppress clear low-confidence background chatter in Classroom Mode
      if (this.isClassroomDistantNoise(this.lastConfidence)) {
        const existing = [this.confirmedTranscript, this.currentInterim].filter(Boolean).join(' ').trim();
        this.callbacks?.onInterimResult(existing, {
          speakerLocked: this.hasAnchoredPrimarySpeaker,
          distantNoiseRejected: true,
          confidence: this.lastConfidence,
        });
        return;
      }

      if (newFinal) {
        this.appendConfirmedSegment(newFinal);
      }
      this.currentInterim = newInterim.trim();

      const combined = [this.confirmedTranscript, this.currentInterim].filter(Boolean).join(' ').trim();
      if (combined) {
        this.speechDetected = true;
        this.hadSignificantAudioEnergy = true;
        this.clearIdleNoSpeechTimer();
        const previewCorrected = correctTamilTranscript(combined).correctedText;
        this.callbacks?.onInterimResult(previewCorrected, {
          speakerLocked: this.hasAnchoredPrimarySpeaker,
          distantNoiseRejected: false,
          confidence: this.lastConfidence,
        });
        this.resetSilenceTimer(sessionId);
      }
    };

    rec.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (sessionId !== this.activeSessionId) return;
      this.isStarting = false;
      if (this.startWatchdogTimer) {
        clearTimeout(this.startWatchdogTimer);
        this.startWatchdogTimer = null;
      }

      const combined = this.validateTranscript(this.getBestTranscript(), this.lastConfidence);
      if ((event.error === 'no-speech' || event.error === 'aborted') && combined && !this.isCommittingManual) {
        this.commitSpeech();
        return;
      }

      // If Web Speech failed (e.g. network error or no-speech despite recorded audio), try server STT fallback
      if (
        (event.error === 'network' || event.error === 'no-speech') &&
        this.mediaRecorder &&
        (this.hadSignificantAudioEnergy || this.pushToTalkMode)
      ) {
        void this.handleQuietOrFallbackEnd(
          sessionId,
          event.error === 'network' ? 'network_error' : 'no_speech',
          event.error === 'network'
            ? 'Speech recognition network error. Type below or retry.'
            : 'No clear speech detected. Tap the orb or Mic to try again.'
        );
        return;
      }

      let code: RecognitionErrorCode = 'unknown';
      let message = 'Speech recognition error occurred.';

      switch (event.error) {
        case 'not-allowed':
        case 'service-not-allowed':
          code = 'permission_denied';
          message = 'Microphone permission blocked. Allow mic access or type below.';
          break;
        case 'audio-capture':
          code = 'no_microphone';
          message = 'No microphone detected. Type your question below.';
          break;
        case 'no-speech':
          code = 'no_speech';
          message = 'No clear speech detected. Try speaking closer to the microphone.';
          break;
        case 'network':
          code = 'network_error';
          message = 'Speech recognition network error. Type below or retry.';
          break;
        case 'aborted':
          code = 'aborted';
          message = 'Listening stopped.';
          break;
        default:
          message = event.message || event.error || 'Speech error';
      }

      this.isListening = false;
      this.clearAllTimers();
      void this.stopAndCollectAudioBlob();
      this.cleanupAudio();
      this.detachHandlers(rec);
      if (code !== 'aborted') {
        soundEffects.playErrorPulse();
      }
      this.callbacks?.onError(code, message);
    };

    rec.onend = () => {
      if (sessionId !== this.activeSessionId) {
        this.detachHandlers(rec);
        return;
      }
      this.isStarting = false;
      this.clearAllTimers();
      this.detachHandlers(rec);

      if (this.isCommittingManual) {
        this.isListening = false;
        void this.stopAndCollectAudioBlob();
        this.cleanupAudio();
        return;
      }

      const combined = this.validateTranscript(this.getBestTranscript(), this.lastConfidence);
      const wasListening = this.isListening;
      this.isListening = false;

      if (wasListening && combined) {
        const finalConf = this.lastConfidence;
        this.confirmedTranscript = '';
        this.currentInterim = '';
        this.rawUnfilteredFallback = '';
        void this.stopAndCollectAudioBlob();
        this.cleanupAudio();
        this.finalizeWithTranscript(combined, finalConf);
      } else if (wasListening && this.mediaRecorder && this.hadSignificantAudioEnergy) {
        void this.handleQuietOrFallbackEnd(sessionId, 'no_speech', 'No clear speech detected. Tap the orb or Mic to try again.');
      } else {
        void this.stopAndCollectAudioBlob();
        this.cleanupAudio();
        this.callbacks?.onEnd();
      }
    };
  }

  private detachHandlers(rec: ISpeechRecognition | null) {
    if (!rec) return;
    rec.onstart = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
  }

  public commitSpeech() {
    const sessionId = this.activeSessionId;
    this.clearAllTimers();
    const conf = this.lastConfidence;
    const valid = this.validateTranscript(this.getBestTranscript(), conf);

    if (valid && !this.recorderOnlyMode) {
      this.isCommittingManual = true;
      this.confirmedTranscript = '';
      this.currentInterim = '';
      this.rawUnfilteredFallback = '';
      void this.stopAndCollectAudioBlob();
      this.stopListeningInternal(false);
      this.finalizeWithTranscript(valid, conf);
      return;
    }

    if (this.recorderOnlyMode || (this.mediaRecorder && this.hadSignificantAudioEnergy)) {
      this.isCommittingManual = true;
      void (async () => {
        const audioData = await this.stopAndCollectAudioBlob();
        this.stopListeningInternal(false);
        if (sessionId !== this.activeSessionId) return;
        const serverRes = await this.tryServerAudioTranscription(audioData, sessionId);
        if (serverRes && sessionId === this.activeSessionId) {
          this.finalizeWithTranscript(serverRes.correctedTranscript, null, serverRes);
        } else if (sessionId === this.activeSessionId) {
          this.callbacks?.onError('no_speech', 'No clear speech detected. Tap the orb or Mic to try again.');
        }
      })();
      return;
    }

    this.isCommittingManual = false;
    this.stopListening();
    this.callbacks?.onEnd();
  }

  public async startListening(callbacks: RecognitionCallbacks, opts: StartListeningOptions = {}): Promise<boolean> {
    if (!this.isSupported()) {
      callbacks.onError('not_supported', 'Voice input is unsupported in this browser. Type your question below.');
      return false;
    }

    this.stopWakeWordListener();

    if (this.isListening || this.isStarting) {
      this.stopListening();
      await new Promise((r) => setTimeout(r, 80));
    }

    const sessionId = ++this.activeSessionId;
    this.isStarting = true;
    this.isCommittingManual = false;
    this.callbacks = callbacks;
    this.confirmedTranscript = '';
    this.currentInterim = '';
    this.rawUnfilteredFallback = '';
    this.lastConfidence = null;
    this.speechDetected = false;
    this.hadSignificantAudioEnergy = false;
    this.recorderOnlyMode = !this.isWebSpeechSupported();

    this.classroomMode = Boolean(opts.classroomMode);
    this.pushToTalkMode = Boolean(opts.pushToTalk);
    if (opts.silenceEndpointMs !== undefined) {
      this.SILENCE_TIMEOUT_MS = Math.max(800, Math.min(3500, Math.round(opts.silenceEndpointMs)));
    }
    this.MAX_UTTERANCE_MS = opts.maxUtteranceMs ?? (this.classroomMode ? 12000 : 18000);
    this.IDLE_NO_SPEECH_MS = opts.idleNoSpeechMs ?? 8000;
    audioAnalyzer.setClassroomMode(this.classroomMode);

    // Acquire hardware-constrained microphone stream with safe fallback on restricted devices
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const preferredConstraints = audioAnalyzer.getSupportedAudioConstraints(this.classroomMode);
        try {
          this.currentStream = await navigator.mediaDevices.getUserMedia({ audio: preferredConstraints });
        } catch (constraintErr: any) {
          if (constraintErr?.name === 'OverconstrainedError' || constraintErr?.name === 'ConstraintNotSatisfiedError') {
            this.currentStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          } else {
            throw constraintErr;
          }
        }

        if (sessionId !== this.activeSessionId) {
          this.cleanupAudio();
          this.isStarting = false;
          return false;
        }
        await audioAnalyzer.attachMicrophoneStream(this.currentStream);
        this.startMediaRecorderBackup(this.currentStream);
      }
    } catch (micErr: any) {
      this.isStarting = false;
      this.cleanupAudio();
      if (micErr?.name === 'NotFoundError' || micErr?.name === 'DevicesNotFoundError') {
        callbacks.onError('no_microphone', 'No microphone detected. Type your question below.');
      } else {
        callbacks.onError('permission_denied', 'Microphone access required. Allow permission or type below.');
      }
      return false;
    }

    // Fallback Recorder-Only mode when browser lacks SpeechRecognition (e.g. Firefox/Safari variants)
    if (this.recorderOnlyMode) {
      this.isStarting = false;
      this.isListening = true;
      this.listeningStartedAt = Date.now();
      soundEffects.playListeningStart();
      this.startPrimarySpeakerMonitor(sessionId);

      this.maxUtteranceTimer = window.setTimeout(() => {
        if (sessionId !== this.activeSessionId || !this.isListening) return;
        this.commitSpeech();
      }, this.MAX_UTTERANCE_MS);

      if (!this.pushToTalkMode) {
        this.idleNoSpeechTimer = window.setTimeout(() => {
          if (sessionId !== this.activeSessionId || !this.isListening) return;
          if (!this.speechDetected && !this.hadSignificantAudioEnergy) {
            this.stopListening();
            this.callbacks?.onError('no_speech', 'No speech detected. Tap the orb or Mic when ready.');
          }
        }, this.IDLE_NO_SPEECH_MS);
      }

      this.callbacks?.onStart();
      return true;
    }

    try {
      const SpeechRecClass = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRecClass) {
        this.isStarting = false;
        this.cleanupAudio();
        callbacks.onError('not_supported', 'Speech recognition unsupported in this browser.');
        return false;
      }

      if (this.recognition) {
        this.detachHandlers(this.recognition);
        try {
          this.recognition.abort();
        } catch {
          // ignore
        }
      }

      const rec = new SpeechRecClass();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.lang = this.currentLang;
      this.attachRecognitionHandlers(rec, sessionId);
      this.recognition = rec;

      // Guard against browser SpeechRecognition hanging in "starting" without firing onstart/onerror
      this.startWatchdogTimer = window.setTimeout(() => {
        if (sessionId !== this.activeSessionId || !this.isStarting) return;
        this.isStarting = false;
        this.stopListening();
        this.callbacks?.onError('timeout', 'Microphone took too long to start. Tap the orb or Mic to try again.');
      }, 4500);

      rec.start();
      return true;
    } catch {
      this.isStarting = false;
      this.clearAllTimers();
      void this.stopAndCollectAudioBlob();
      this.cleanupAudio();
      callbacks.onError('unknown', 'Could not initialize speech listener.');
      return false;
    }
  }

  private stopListeningInternal(incrementSession: boolean) {
    if (incrementSession) {
      this.activeSessionId++;
    }
    this.isStarting = false;
    this.speechDetected = false;
    this.clearAllTimers();

    if (this.recognition) {
      const rec = this.recognition;
      this.detachHandlers(rec);
      try {
        rec.stop();
      } catch {
        try {
          rec.abort();
        } catch {
          // ignore
        }
      }
      this.recognition = null;
    }
    this.isListening = false;
    this.cleanupAudio();
  }

  public stopListening() {
    void this.stopAndCollectAudioBlob();
    this.stopListeningInternal(true);
  }

  /**
   * Optional low-footprint Wake-Word listener ("Hey JEE JARVIS" / "JEE JARVIS") when idle in wake_word mode.
   * Automatically re-arms after browser idle timeouts (max 8 quiet cycles before pausing cleanly).
   */
  public startWakeWordListener(
    onWakeDetected: () => void,
    onUnavailable?: (reason: string) => void
  ) {
    if (!this.isWebSpeechSupported()) {
      onUnavailable?.('not_supported');
      return;
    }
    if (this.isListening || this.isStarting) {
      return;
    }
    const SpeechRecClass = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecClass) {
      onUnavailable?.('not_supported');
      return;
    }

    this.wakeWordWanted = true;
    this.onWakeDetectedCallback = onWakeDetected;
    this.onWakeUnavailableCallback = onUnavailable ?? null;

    if (this.wakeRecognition) {
      return;
    }

    try {
      const wakeRec = new SpeechRecClass();
      wakeRec.continuous = true;
      wakeRec.interimResults = true;
      wakeRec.lang = 'en-IN';
      wakeRec.onresult = (evt: SpeechRecognitionEvent) => {
        this.wakeRestartAttempts = 0;
        for (let i = evt.resultIndex; i < evt.results.length; i++) {
          const text = (evt.results[i][0]?.transcript || '').toLowerCase();
          if (/\b(?:hey[,\s]+(?:jee[,\s]+)?jarvis|ok[,\s]+(?:jee[,\s]+)?jarvis|jee[,\s]+jarvis|jarvis)\b/.test(text)) {
            const cb = this.onWakeDetectedCallback;
            this.stopWakeWordListener();
            cb?.();
            break;
          }
        }
      };
      wakeRec.onerror = (evt: SpeechRecognitionErrorEvent) => {
        if (evt.error === 'not-allowed' || evt.error === 'service-not-allowed' || evt.error === 'audio-capture') {
          const unavailableCb = this.onWakeUnavailableCallback;
          this.stopWakeWordListener();
          unavailableCb?.(evt.error);
          return;
        }
        this.wakeRecognition = null;
      };
      wakeRec.onend = () => {
        this.wakeRecognition = null;
        if (
          this.wakeWordWanted &&
          !this.isListening &&
          !this.isStarting &&
          (typeof document === 'undefined' || document.visibilityState !== 'hidden')
        ) {
          if (this.wakeRestartAttempts < 8) {
            this.wakeRestartAttempts += 1;
            const backoffMs = Math.min(6000, 900 * this.wakeRestartAttempts);
            if (this.wakeRestartTimer) clearTimeout(this.wakeRestartTimer);
            this.wakeRestartTimer = window.setTimeout(() => {
              if (this.wakeWordWanted && this.onWakeDetectedCallback) {
                this.startWakeWordListener(
                  this.onWakeDetectedCallback,
                  this.onWakeUnavailableCallback ?? undefined
                );
              }
            }, backoffMs);
          } else {
            const unavailableCb = this.onWakeUnavailableCallback;
            this.stopWakeWordListener();
            unavailableCb?.('wake_restart_exhausted');
          }
        }
      };
      this.wakeRecognition = wakeRec;
      wakeRec.start();
    } catch {
      const unavailableCb = this.onWakeUnavailableCallback;
      this.wakeRecognition = null;
      this.wakeWordWanted = false;
      this.onWakeDetectedCallback = null;
      this.onWakeUnavailableCallback = null;
      unavailableCb?.('wake_start_failed');
    }
  }

  public stopWakeWordListener() {
    this.wakeWordWanted = false;
    this.wakeRestartAttempts = 0;
    this.onWakeDetectedCallback = null;
    this.onWakeUnavailableCallback = null;
    if (this.wakeRestartTimer) {
      clearTimeout(this.wakeRestartTimer);
      this.wakeRestartTimer = null;
    }
    if (this.wakeRecognition) {
      const rec = this.wakeRecognition;
      this.detachHandlers(rec);
      try {
        rec.abort();
      } catch {
        // ignore
      }
      this.wakeRecognition = null;
    }
  }

  private cleanupAudio() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        // ignore
      }
      this.mediaRecorder = null;
    }
    audioAnalyzer.detachMicrophone();
    if (this.currentStream) {
      try {
        this.currentStream.getTracks().forEach((t) => {
          if (t.readyState === 'live') t.stop();
        });
      } catch {
        // ignore
      }
      this.currentStream = null;
    }
  }

  public getIsListening(): boolean {
    return this.isListening;
  }
}

export const speechRecognitionService = new SpeechRecognitionService();
