import type { VoiceDiagnosticsTelemetry, VoiceInputMode, VoiceState } from '../types';
import { audioAnalyzer } from './audioAnalyzer';
import { speechRecognitionService, type TranscriptMetadata } from './speechRecognitionService';
import { voiceEngine } from './voiceEngine';

export interface VoiceSessionCallbacks {
  onInterimTranscript?: (text: string, meta?: { speakerLocked: boolean; distantNoiseRejected: boolean }) => void;
  onFinalTranscript: (text: string, meta?: TranscriptMetadata) => Promise<void> | void;
  onNotice?: (message: string | null) => void;
  onStateChange?: (state: VoiceState) => void;
}

type TelemetryListener = (telemetry: VoiceDiagnosticsTelemetry) => void;

class VoiceController {
  private state: VoiceState = 'idle';
  private inputMode: VoiceInputMode = 'push_to_talk';
  private classroomMode: boolean = false;
  private silenceThresholdMs: number = 1800;
  private isTransitioning: boolean = false;
  private lockedByOverlay: boolean = false;
  private activeSessionToken: number = 0;
  private lastTtsEndedAt: number = 0;
  private consecutiveNoSpeechCount: number = 0;
  private lastTranscriptSubmitted: { text: string; at: number } | null = null;

  private micPermission: string = 'unknown';
  private debugEvents: string[] = [];
  private stateListeners = new Set<(state: VoiceState) => void>();
  private telemetryListeners = new Set<TelemetryListener>();
  private telemetryTimer: number | null = null;
  private sessionCallbacks: VoiceSessionCallbacks | null = null;
  private wakeRestartTimer: number | null = null;
  private handsFreeTimer: number | null = null;
  private visibilityBound: boolean = false;

  constructor() {
    this.loadPreferences();
    this.syncVoiceEngineSubscription();
    this.bindLifecycleHandlers();
  }

  private loadPreferences() {
    if (typeof window === 'undefined') return;
    try {
      const savedMode = localStorage.getItem('jeejarvis_voice_input_mode');
      if (savedMode === 'push_to_talk' || savedMode === 'tap_to_talk' || savedMode === 'wake_word') {
        this.inputMode = savedMode;
      }
      const savedClassroom = localStorage.getItem('jeejarvis_classroom_mode');
      if (savedClassroom !== null) {
        this.classroomMode = savedClassroom === 'true';
        speechRecognitionService.setClassroomMode(this.classroomMode);
      }
      const savedSilence = Number(localStorage.getItem('jeejarvis_silence_timeout_ms'));
      if (Number.isFinite(savedSilence) && savedSilence >= 800 && savedSilence <= 3500) {
        this.silenceThresholdMs = savedSilence;
        speechRecognitionService.setSilenceTimeout(savedSilence);
      }
    } catch {
      // ignore
    }
  }

  private syncVoiceEngineSubscription() {
    voiceEngine.subscribe((engineState) => {
      if (engineState === 'speaking' || engineState === 'generating_voice') {
        // Strict self-listening lock: abort mic & wake-word immediately while AI audio plays
        speechRecognitionService.stopWakeWordListener();
        if (speechRecognitionService.getIsListening()) {
          speechRecognitionService.stopListening();
        }
        if (this.state !== 'speaking') {
          this.logEvent('TTS_START', `state=${engineState}`);
        }
        this.setState('speaking');
      } else if (engineState === 'thinking' || engineState === 'searching') {
        this.setState('processing');
      } else if (engineState === 'idle') {
        if (this.state === 'speaking') {
          this.lastTtsEndedAt = Date.now();
          this.logEvent('TTS_END');
          this.setState('idle');
          if (voiceEngine.getIsHandsFree() && !voiceEngine.getIsMuted() && !this.lockedByOverlay) {
            this.maybeResumeHandsFreeListening();
          } else {
            this.maybeArmWakeWord();
          }
        }
      } else if (engineState === 'error') {
        this.setState('error');
      }
    });
  }

  private bindLifecycleHandlers() {
    if (typeof window === 'undefined' || this.visibilityBound) return;
    this.visibilityBound = true;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        this.forceReset('visibility_hidden');
      }
    };
    const handlePageHide = () => {
      this.forceReset('pagehide');
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
  }

  public logEvent(event: string, detail?: string) {
    const ts = new Date().toLocaleTimeString('en-US', { hour12: false });
    const entry = `[${ts}] ${event}${detail ? ` · ${detail}` : ''}`;
    this.debugEvents = [entry, ...this.debugEvents].slice(0, 40);
    this.emitTelemetry();
  }

  private setState(next: VoiceState) {
    if (this.state === next) return;
    this.state = next;
    this.stateListeners.forEach((fn) => {
      try {
        fn(next);
      } catch {
        // ignore
      }
    });
    this.sessionCallbacks?.onStateChange?.(next);
    this.emitTelemetry();
  }

  public getState(): VoiceState {
    return this.state;
  }

  public getInputMode(): VoiceInputMode {
    return this.inputMode;
  }

  public setInputMode(mode: VoiceInputMode) {
    if (this.inputMode === mode) return;
    this.inputMode = mode;
    try {
      localStorage.setItem('jeejarvis_voice_input_mode', mode);
    } catch {
      // ignore
    }
    speechRecognitionService.stopWakeWordListener();
    this.logEvent('VOICE_MODE', mode);
    if (mode === 'wake_word' && this.state === 'idle') {
      this.maybeArmWakeWord();
    }
    this.emitTelemetry();
  }

  public getClassroomMode(): boolean {
    return this.classroomMode;
  }

  public setClassroomMode(enabled: boolean) {
    this.classroomMode = enabled;
    speechRecognitionService.setClassroomMode(enabled);
    try {
      localStorage.setItem('jeejarvis_classroom_mode', String(enabled));
    } catch {
      // ignore
    }
    this.logEvent('CLASSROOM_MODE', enabled ? 'ON' : 'OFF');
    this.emitTelemetry();
  }

  public getSilenceThresholdMs(): number {
    return this.silenceThresholdMs;
  }

  public setSilenceThresholdMs(ms: number) {
    const clamped = Math.max(800, Math.min(3500, Math.round(ms)));
    this.silenceThresholdMs = clamped;
    speechRecognitionService.setSilenceTimeout(clamped);
    try {
      localStorage.setItem('jeejarvis_silence_timeout_ms', String(clamped));
    } catch {
      // ignore
    }
    this.logEvent('SILENCE_THRESHOLD', `${clamped}ms`);
    this.emitTelemetry();
  }

  public getHandsFreeMode(): boolean {
    return voiceEngine.getIsHandsFree();
  }

  public setHandsFreeMode(enabled: boolean) {
    voiceEngine.setHandsFree(enabled);
    if (!enabled && this.handsFreeTimer) {
      clearTimeout(this.handsFreeTimer);
      this.handsFreeTimer = null;
    }
    this.logEvent('HANDS_FREE', enabled ? 'ON' : 'OFF');
    this.emitTelemetry();
  }

  public setOverlayLocked(locked: boolean) {
    this.lockedByOverlay = locked;
    if (locked) {
      this.forceReset('overlay_lock');
    } else if (this.inputMode === 'wake_word' && this.state === 'idle') {
      this.maybeArmWakeWord();
    }
  }

  public registerCallbacks(callbacks: VoiceSessionCallbacks) {
    this.sessionCallbacks = callbacks;
  }

  public subscribeState(listener: (state: VoiceState) => void): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => this.stateListeners.delete(listener);
  }

  public subscribeTelemetry(listener: TelemetryListener): () => void {
    this.telemetryListeners.add(listener);
    void this.refreshPermission();
    listener(this.getTelemetrySnapshot());

    if (!this.telemetryTimer && typeof window !== 'undefined') {
      this.telemetryTimer = window.setInterval(() => {
        if (this.telemetryListeners.size > 0) {
          this.emitTelemetry();
        }
      }, 150);
    }

    return () => {
      this.telemetryListeners.delete(listener);
      if (this.telemetryListeners.size === 0 && this.telemetryTimer) {
        clearInterval(this.telemetryTimer);
        this.telemetryTimer = null;
      }
    };
  }

  public async refreshPermission() {
    this.micPermission = await speechRecognitionService.checkMicrophonePermission();
    this.emitTelemetry();
  }

  public getTelemetrySnapshot(): VoiceDiagnosticsTelemetry {
    const micMetrics = audioAnalyzer.getMicSpeechMetrics();
    const recTel = speechRecognitionService.getTelemetrySnapshot();
    return {
      micPermission: this.micPermission,
      audioInputActive: recTel.audioInputActive,
      audioLevel: Math.round(micMetrics.rms * 1000) / 1000,
      noiseFloor: Math.round(micMetrics.ambientNoiseFloor * 1000) / 1000,
      vocalBandEnergy: Math.round(micMetrics.vocalBandEnergy * 1000) / 1000,
      speechDetected: recTel.speechDetected,
      vadState: recTel.vadState,
      listeningDurationMs: recTel.listeningDurationMs,
      endpointRemainingMs: recTel.endpointRemainingMs,
      silenceThresholdMs: this.silenceThresholdMs,
      transcriptConfidence: recTel.lastConfidence,
      voiceState: this.state,
      inputMode: this.inputMode,
      classroomMode: this.classroomMode,
      activeTrackCount: recTel.activeTrackCount,
      debugEvents: this.debugEvents,
    };
  }

  private emitTelemetry() {
    if (this.telemetryListeners.size === 0) return;
    const snap = this.getTelemetrySnapshot();
    this.telemetryListeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {
        // ignore
      }
    });
  }

  private maybeArmWakeWord() {
    if (this.wakeRestartTimer) {
      clearTimeout(this.wakeRestartTimer);
      this.wakeRestartTimer = null;
    }
    if (this.inputMode !== 'wake_word' || this.lockedByOverlay || this.state !== 'idle') return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    const elapsedSinceTts = Date.now() - this.lastTtsEndedAt;
    const delayMs = Math.max(500, 520 - elapsedSinceTts);

    this.wakeRestartTimer = window.setTimeout(() => {
      const engState = voiceEngine.getState();
      if (
        this.inputMode === 'wake_word' &&
        this.state === 'idle' &&
        !this.lockedByOverlay &&
        engState !== 'speaking' &&
        engState !== 'generating_voice'
      ) {
        speechRecognitionService.startWakeWordListener(() => {
          this.logEvent('WAKE_WORD_TRIGGERED', 'Hey JEE JARVIS');
          void this.startListening('wake_word');
        });
      }
    }, delayMs);
  }

  private maybeResumeHandsFreeListening() {
    if (this.handsFreeTimer) {
      clearTimeout(this.handsFreeTimer);
      this.handsFreeTimer = null;
    }
    if (this.consecutiveNoSpeechCount >= 2) {
      this.logEvent('HANDS_FREE_PAUSED', 'no_speech_limit');
      return;
    }
    if (!voiceEngine.getIsHandsFree() || voiceEngine.getIsMuted() || this.lockedByOverlay || this.state !== 'idle') return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    this.handsFreeTimer = window.setTimeout(() => {
      this.handsFreeTimer = null;
      const engState = voiceEngine.getState();
      if (
        voiceEngine.getIsHandsFree() &&
        !voiceEngine.getIsMuted() &&
        !this.lockedByOverlay &&
        this.state === 'idle' &&
        engState !== 'speaking' &&
        engState !== 'generating_voice'
      ) {
        this.logEvent('HANDS_FREE_RESUME', 'tap_to_talk');
        void this.startListening('tap_to_talk');
      }
    }, 480);
  }

  public async startListening(triggerSource: 'push_to_talk' | 'tap_to_talk' | 'wake_word' | 'orb' = 'tap_to_talk'): Promise<boolean> {
    if (this.lockedByOverlay) {
      this.sessionCallbacks?.onNotice?.('Voice locked during active Mock Exam.');
      return false;
    }
    if (this.isTransitioning || this.state === 'starting') {
      return false;
    }

    this.isTransitioning = true;
    const token = ++this.activeSessionToken;
    const isPushToTalk = triggerSource === 'push_to_talk';

    try {
      voiceEngine.unlockAudio();
      if (voiceEngine.getState() === 'speaking' || voiceEngine.getState() === 'generating_voice') {
        voiceEngine.interrupt();
        await new Promise((r) => setTimeout(r, 90));
      }

      if (token !== this.activeSessionToken) {
        return false;
      }

      this.setState('starting');
      this.logEvent('VOICE_START', `mode=${triggerSource}, classroom=${this.classroomMode}`);
      this.sessionCallbacks?.onNotice?.(null);

      const ok = await speechRecognitionService.startListening(
        {
          onStart: () => {
            if (token !== this.activeSessionToken) return;
            this.setState('listening');
            void this.refreshPermission();
          },
          onSpeechStart: () => {
            if (token !== this.activeSessionToken) return;
            this.logEvent('SPEECH_START');
            this.setState('speechDetected');
          },
          onSpeechEnd: () => {
            if (token !== this.activeSessionToken) return;
            this.logEvent('SPEECH_END');
            if (this.state === 'speechDetected') {
              this.setState('listening');
            }
          },
          onEndpointPending: (remainingMs) => {
            if (token !== this.activeSessionToken) return;
            this.logEvent('ENDPOINT', `${remainingMs}ms`);
            this.setState('endpointPending');
          },
          onTranscribing: () => {
            if (token !== this.activeSessionToken) return;
            this.logEvent('TRANSCRIPTION_START', 'server_stt');
            this.setState('processing');
            this.sessionCallbacks?.onNotice?.('Transcribing speech...');
          },
          onInterimResult: (transcript, meta) => {
            if (token !== this.activeSessionToken) return;
            this.sessionCallbacks?.onInterimTranscript?.(transcript, meta);
          },
          onFinalResult: (transcript, confidence, meta) => {
            if (token !== this.activeSessionToken) return;
            this.consecutiveNoSpeechCount = 0;
            const norm = transcript.trim().toLowerCase();
            if (
              this.lastTranscriptSubmitted &&
              this.lastTranscriptSubmitted.text === norm &&
              Date.now() - this.lastTranscriptSubmitted.at < 1500
            ) {
              this.logEvent('TRANSCRIPT_DEDUPED', 'ignored_duplicate');
              this.setState('idle');
              this.maybeArmWakeWord();
              return;
            }
            this.lastTranscriptSubmitted = { text: norm, at: Date.now() };
            this.logEvent('RECORDING_STOP', 'final_captured');
            this.logEvent('TRANSCRIPTION_COMPLETE', `len=${transcript.length}, conf=${confidence ?? 'n/a'}`);

            // Voice-first control phrases: stop speaking / stop listening
            if (/^(?:jarvis,?\s+)?(?:stop\s+speaking|stop\s+talking|be\s+quiet|shut\s+up|mute\s+voice)$/i.test(norm)) {
              voiceEngine.stopSpeaking();
              this.sessionCallbacks?.onNotice?.('Voice output stopped.');
              this.setState('idle');
              this.maybeArmWakeWord();
              return;
            }
            if (/^(?:jarvis,?\s+)?(?:stop\s+listening|pause\s+listening|mic\s+off|turn\s+off\s+mic)$/i.test(norm)) {
              this.setHandsFreeMode(false);
              this.forceReset('voice_stop_listening');
              this.sessionCallbacks?.onNotice?.('Listening paused.');
              return;
            }

            this.sessionCallbacks?.onNotice?.(null);
            this.setState('processing');
            this.logEvent('AI_REQUEST_START');
            Promise.resolve(this.sessionCallbacks?.onFinalTranscript(transcript, meta))
              .catch(() => {})
              .finally(() => {
                this.logEvent('AI_REQUEST_END');
                if (this.state === 'processing') {
                  this.setState('idle');
                  this.maybeArmWakeWord();
                }
              });
          },
          onError: (code, msg) => {
            if (token !== this.activeSessionToken) return;
            this.logEvent('RECORDING_STOP', `error=${code}`);
            if (code === 'no_speech' || code === 'timeout') {
              this.consecutiveNoSpeechCount += 1;
            }
            if (code === 'permission_denied' || code === 'no_microphone' || code === 'not_supported') {
              this.setState('error');
            } else {
              this.setState('idle');
              this.maybeArmWakeWord();
            }
            this.sessionCallbacks?.onNotice?.(msg);
          },
          onEnd: () => {
            if (token !== this.activeSessionToken) return;
            this.logEvent('RECORDING_STOP', 'ended_quiet');
            if (
              this.state === 'listening' ||
              this.state === 'speechDetected' ||
              this.state === 'endpointPending' ||
              this.state === 'starting'
            ) {
              this.setState('idle');
              this.maybeArmWakeWord();
            }
          },
        },
        {
          pushToTalk: isPushToTalk,
          classroomMode: this.classroomMode,
          silenceEndpointMs: this.silenceThresholdMs,
        }
      );

      if (!ok && token === this.activeSessionToken && this.getState() === 'starting') {
        this.setState('idle');
      }
      return ok;
    } finally {
      this.isTransitioning = false;
    }
  }

  public stopAndTranscribe() {
    if (
      this.state === 'listening' ||
      this.state === 'speechDetected' ||
      this.state === 'endpointPending' ||
      this.state === 'starting'
    ) {
      this.logEvent('ENDPOINT', 'manual_stop_commit');
      speechRecognitionService.commitSpeech();
    }
  }

  public handlePushToTalkDown() {
    if (this.inputMode !== 'push_to_talk') return;
    if (this.state === 'speaking' || this.state === 'processing') {
      this.forceReset('ptt_interrupt');
    }
    void this.startListening('push_to_talk');
  }

  public handlePushToTalkUp() {
    if (this.inputMode !== 'push_to_talk') return;
    if (
      this.state === 'starting' ||
      this.state === 'listening' ||
      this.state === 'speechDetected' ||
      this.state === 'endpointPending'
    ) {
      this.stopAndTranscribe();
    }
  }

  public interruptAndListen(reason: string = 'barge_in'): void {
    this.forceReset(reason);
    void this.startListening(this.inputMode === 'push_to_talk' ? 'tap_to_talk' : this.inputMode);
  }

  public handleOrbOrTapMic() {
    voiceEngine.unlockAudio();
    if (
      this.state === 'listening' ||
      this.state === 'speechDetected' ||
      this.state === 'endpointPending'
    ) {
      this.stopAndTranscribe();
      return;
    }
    if (this.state === 'speaking' && voiceEngine.getIsHandsFree()) {
      this.interruptAndListen('hands_free_barge_in');
      return;
    }
    if (this.state === 'processing' || this.state === 'speaking' || this.state === 'starting') {
      this.forceReset('user_stop');
      return;
    }
    void this.startListening(this.inputMode === 'push_to_talk' ? 'tap_to_talk' : this.inputMode);
  }

  public forceReset(reason: string = 'manual_reset') {
    this.activeSessionToken++;
    this.isTransitioning = false;
    if (this.wakeRestartTimer) {
      clearTimeout(this.wakeRestartTimer);
      this.wakeRestartTimer = null;
    }
    if (this.handsFreeTimer) {
      clearTimeout(this.handsFreeTimer);
      this.handsFreeTimer = null;
    }
    speechRecognitionService.stopWakeWordListener();
    speechRecognitionService.stopListening();
    voiceEngine.stopSpeaking();
    audioAnalyzer.detachMicrophone();
    this.logEvent('VOICE_RESET', reason);
    this.setState('idle');
  }
}

export const voiceController = new VoiceController();
