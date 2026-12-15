/**
 * Audio Analyser with isolated Microphone (non-routed) & TTS Playback (conditioned) graphs.
 * Supports adaptive AudioWorklet RMS measurement (with AnalyserNode fallback),
 * hardware-aware mic constraints, and strict resource cleanup on stop/blur/unmount.
 */

export interface MicSpeechMetrics {
  rms: number;
  vocalBandEnergy: number;
  ambientNoiseFloor: number;
  isSpeechFrame: boolean;
}

const VAD_WORKLET_CODE = `
class JarvisVadProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const samples = input[0];
      let sq = 0;
      for (let i = 0; i < samples.length; i++) {
        sq += samples[i] * samples[i];
      }
      const rms = Math.sqrt(sq / samples.length);
      this.port.postMessage(rms);
    }
    return true;
  }
}
registerProcessor('jarvis-vad-processor', JarvisVadProcessor);
`;

class AudioAnalyzerService {
  private audioContext: AudioContext | null = null;

  // Isolated TTS playback analyser
  private ttsAnalyser: AnalyserNode | null = null;
  private ttsDataArray: Uint8Array<ArrayBuffer> | null = null;
  private audioElement: HTMLAudioElement | null = null;
  private audioElementSource: MediaElementAudioSourceNode | null = null;
  private isAudioElementPlaying: boolean = false;

  // Isolated Microphone analyser (NEVER connected to audioContext.destination!)
  private micAnalyser: AnalyserNode | null = null;
  private micFreqData: Uint8Array<ArrayBuffer> | null = null;
  private micTimeData: Float32Array<ArrayBuffer> | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private vadWorkletNode: AudioWorkletNode | null = null;
  private workletLoaded: boolean = false;
  private workletRms: number | null = null;
  private activeStream: MediaStream | null = null;

  private isListeningActive: boolean = false;
  private classroomMode: boolean = false;
  private ambientNoiseFloor: number = 0.012;

  private isSpeakingActive: boolean = false;
  private speechSimulationValue: number = 0;
  private speechSimulationTimer: number | null = null;

  public setClassroomMode(enabled: boolean) {
    this.classroomMode = enabled;
  }

  public getClassroomMode(): boolean {
    return this.classroomMode;
  }

  /**
   * Builds hardware-supported audio constraints with classroom noise suppression.
   * Uses autoGainControl: false in classroom mode (or strict foreground lock) so distant
   * 2-meter speakers are not amplified during silences.
   */
  public getSupportedAudioConstraints(classroomMode: boolean): MediaTrackConstraints {
    const supported =
      typeof navigator !== 'undefined' && navigator.mediaDevices?.getSupportedConstraints
        ? navigator.mediaDevices.getSupportedConstraints()
        : {};

    const constraints: MediaTrackConstraints = {};
    if (supported.echoCancellation !== false) constraints.echoCancellation = true;
    if (supported.noiseSuppression !== false) constraints.noiseSuppression = true;
    if (supported.autoGainControl !== false) {
      // Keep AGC disabled in both classroom and foreground modes so quiet room noise is not amplified between utterances.
      constraints.autoGainControl = false;
    }
    if (supported.channelCount !== false) constraints.channelCount = 1;
    return constraints;
  }

  public init() {
    if (typeof window === 'undefined') return;
    if (!this.audioContext) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.audioContext = new AudioCtx();

        // TTS analyser graph
        this.ttsAnalyser = this.audioContext.createAnalyser();
        this.ttsAnalyser.fftSize = 64;
        this.ttsAnalyser.smoothingTimeConstant = 0.8;
        this.ttsDataArray = new Uint8Array(this.ttsAnalyser.frequencyBinCount);

        // Separate Mic analyser graph (never connected to destination!)
        this.micAnalyser = this.audioContext.createAnalyser();
        this.micAnalyser.fftSize = 256;
        this.micAnalyser.smoothingTimeConstant = 0.55;
        this.micFreqData = new Uint8Array(this.micAnalyser.frequencyBinCount);
        this.micTimeData = new Float32Array(this.micAnalyser.fftSize);
      }
    }
    if (this.audioContext && this.audioContext.state === 'suspended') {
      this.audioContext.resume().catch(() => {});
    }
  }

  public unlock() {
    this.init();
    if (this.audioContext && this.audioContext.state === 'suspended') {
      this.audioContext.resume().catch(() => {});
    }
  }

  public async ensureResumed(): Promise<void> {
    this.init();
    if (this.audioContext && this.audioContext.state === 'suspended') {
      try {
        await Promise.race([
          this.audioContext.resume(),
          new Promise<void>((resolve) => setTimeout(resolve, 120)),
        ]);
      } catch {
        // ignore resume errors
      }
    }
  }

  public canPlayRoutedAudio(): boolean {
    return Boolean(this.audioContext && this.audioContext.state === 'running');
  }

  private async ensureVadWorkletLoaded(): Promise<boolean> {
    if (!this.audioContext || !('audioWorklet' in this.audioContext)) return false;
    if (this.workletLoaded) return true;
    try {
      const blob = new Blob([VAD_WORKLET_CODE], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      try {
        await this.audioContext.audioWorklet.addModule(url);
        this.workletLoaded = true;
        return true;
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      return false;
    }
  }

  /**
   * Singleton HTMLAudioElement routed through subtle studio EQ + dynamics compressor.
   */
  public getOrCreateAudioPlayer(): HTMLAudioElement {
    this.init();
    if (!this.audioElement && typeof window !== 'undefined') {
      const audio = new Audio();
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';

      if (this.audioContext && this.ttsAnalyser) {
        try {
          this.audioElementSource = this.audioContext.createMediaElementSource(audio);

          const highPass = this.audioContext.createBiquadFilter();
          highPass.type = 'highpass';
          highPass.frequency.value = 75;

          const lowPass = this.audioContext.createBiquadFilter();
          lowPass.type = 'lowpass';
          lowPass.frequency.value = 11500;
          lowPass.Q.value = 0.7;

          const compressor = this.audioContext.createDynamicsCompressor();
          compressor.threshold.value = -18;
          compressor.knee.value = 18;
          compressor.ratio.value = 2.5;
          compressor.attack.value = 0.008;
          compressor.release.value = 0.18;

          this.audioElementSource.connect(highPass);
          highPass.connect(lowPass);
          lowPass.connect(compressor);
          compressor.connect(this.ttsAnalyser);
          this.ttsAnalyser.connect(this.audioContext.destination);
        } catch (e) {
          console.warn('[AudioAnalyzer] Could not attach TTS filter chain:', e);
        }
      }

      audio.addEventListener('play', () => {
        this.isAudioElementPlaying = true;
        this.isSpeakingActive = true;
      });
      audio.addEventListener('pause', () => {
        this.isAudioElementPlaying = false;
        this.isSpeakingActive = false;
      });
      audio.addEventListener('ended', () => {
        this.isAudioElementPlaying = false;
        this.isSpeakingActive = false;
      });

      this.audioElement = audio;
    }
    return this.audioElement!;
  }

  public async attachMicrophoneStream(stream: MediaStream) {
    this.init();
    if (!this.audioContext || !this.micAnalyser) return;

    try {
      this.detachMicrophone();
      this.activeStream = stream;
      this.ambientNoiseFloor = this.classroomMode ? 0.018 : 0.012;
      this.workletRms = null;
      this.micSource = this.audioContext.createMediaStreamSource(stream);
      // Connect ONLY to micAnalyser — NEVER to audioContext.destination
      this.micSource.connect(this.micAnalyser);

      // Optional AudioWorkletNode for sample-accurate low-latency RMS
      const workletOk = await this.ensureVadWorkletLoaded();
      if (workletOk && this.micSource && this.isListeningActive !== undefined) {
        try {
          this.vadWorkletNode = new AudioWorkletNode(this.audioContext, 'jarvis-vad-processor');
          this.vadWorkletNode.port.onmessage = (evt: MessageEvent<number>) => {
            if (typeof evt.data === 'number' && Number.isFinite(evt.data)) {
              this.workletRms = evt.data;
            }
          };
          this.micSource.connect(this.vadWorkletNode);
        } catch {
          this.vadWorkletNode = null;
        }
      }

      this.isListeningActive = true;
    } catch (e) {
      console.warn('Could not attach mic stream to audio analyser:', e);
    }
  }

  public detachMicrophone() {
    this.isListeningActive = false;
    this.workletRms = null;

    if (this.vadWorkletNode) {
      try {
        this.vadWorkletNode.port.onmessage = null;
        this.vadWorkletNode.disconnect();
      } catch {
        // ignore
      }
      this.vadWorkletNode = null;
    }

    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore
      }
      this.micSource = null;
    }

    if (this.activeStream) {
      try {
        this.activeStream.getTracks().forEach((t) => {
          if (t.readyState === 'live') t.stop();
        });
      } catch {
        // ignore
      }
      this.activeStream = null;
    }
  }

  public getActiveTrackCount(): number {
    if (!this.activeStream) return 0;
    return this.activeStream.getTracks().filter((t) => t.readyState === 'live').length;
  }

  public isAudioInputActive(): boolean {
    return this.isListeningActive && this.getActiveTrackCount() > 0;
  }

  /**
   * Computes live microphone RMS + vocal-band energy (250Hz–3400Hz) for
   * primary-speaker proximity gating and adaptive ambient noise floor tracking.
   */
  public getMicSpeechMetrics(): MicSpeechMetrics {
    if (!this.isListeningActive || !this.micAnalyser || !this.micTimeData || !this.micFreqData || !this.audioContext) {
      return { rms: 0, vocalBandEnergy: 0, ambientNoiseFloor: this.ambientNoiseFloor, isSpeechFrame: false };
    }

    let rms = 0;
    if (this.workletRms !== null) {
      rms = this.workletRms;
    } else {
      this.micAnalyser.getFloatTimeDomainData(this.micTimeData);
      let sqSum = 0;
      for (let i = 0; i < this.micTimeData.length; i++) {
        const s = this.micTimeData[i];
        sqSum += s * s;
      }
      rms = Math.sqrt(sqSum / this.micTimeData.length);
    }

    this.micAnalyser.getByteFrequencyData(this.micFreqData);
    const binHz = this.audioContext.sampleRate / this.micAnalyser.fftSize;
    const minBin = Math.max(1, Math.floor(250 / binHz));
    const maxBin = Math.min(this.micFreqData.length - 1, Math.ceil(3400 / binHz));
    let bandSum = 0;
    let count = 0;
    for (let b = minBin; b <= maxBin; b++) {
      bandSum += this.micFreqData[b];
      count++;
    }
    const vocalBandEnergy = count > 0 ? bandSum / (count * 255) : 0;

    // Adapt ambient noise floor slowly during non-speech frames
    if (rms < this.ambientNoiseFloor) {
      this.ambientNoiseFloor = this.ambientNoiseFloor * 0.86 + rms * 0.14;
    } else if (rms < this.ambientNoiseFloor * 1.7) {
      this.ambientNoiseFloor = this.ambientNoiseFloor * 0.97 + rms * 0.03;
    }
    this.ambientNoiseFloor = Math.max(0.004, Math.min(0.07, this.ambientNoiseFloor));

    const multiplier = this.classroomMode ? 2.65 : 2.1;
    const minVocal = this.classroomMode ? 0.078 : 0.055;
    const minRmsFloor = this.classroomMode ? 0.022 : 0.013;
    const isSpeechFrame = rms >= Math.max(minRmsFloor, this.ambientNoiseFloor * multiplier) && vocalBandEnergy >= minVocal;

    return {
      rms,
      vocalBandEnergy,
      ambientNoiseFloor: this.ambientNoiseFloor,
      isSpeechFrame,
    };
  }

  public startSpeakingCadence() {
    this.isSpeakingActive = true;
    if (this.speechSimulationTimer) clearInterval(this.speechSimulationTimer);
    this.speechSimulationTimer = window.setInterval(() => {
      if (!this.isSpeakingActive) return;
      this.speechSimulationValue = 0.3 + Math.random() * 0.65;
    }, 110);
  }

  public stopSpeakingCadence() {
    this.isSpeakingActive = false;
    this.speechSimulationValue = 0;
    if (this.speechSimulationTimer) {
      clearInterval(this.speechSimulationTimer);
      this.speechSimulationTimer = null;
    }
  }

  public getAmplitude(): number {
    if (this.isListeningActive) {
      const { rms } = this.getMicSpeechMetrics();
      return Math.min(1.0, rms * 6.5);
    }

    if (this.isAudioElementPlaying && this.ttsAnalyser && this.ttsDataArray) {
      this.ttsAnalyser.getByteFrequencyData(this.ttsDataArray);
      let sum = 0;
      for (let i = 0; i < this.ttsDataArray.length; i++) {
        sum += this.ttsDataArray[i];
      }
      const avg = sum / this.ttsDataArray.length;
      return Math.min(1.0, (avg / 128) * 1.4);
    }

    if (this.isSpeakingActive) {
      return this.speechSimulationValue;
    }

    return 0;
  }

  /**
   * Returns normalized [0..1] radial spectrum bins from live microphone or TTS playback.
   */
  public getFrequencyBins(binCount: number = 40): number[] {
    const bins = new Array<number>(binCount).fill(0);

    if (this.isListeningActive && this.micAnalyser && this.micFreqData) {
      this.micAnalyser.getByteFrequencyData(this.micFreqData);
      const usableBins = Math.min(this.micFreqData.length, 64);
      for (let i = 0; i < binCount; i++) {
        const idx = Math.min(usableBins - 1, Math.floor((i / binCount) * usableBins));
        bins[i] = Math.min(1, (this.micFreqData[idx] / 255) * 1.25);
      }
      return bins;
    }

    if (this.isAudioElementPlaying && this.ttsAnalyser && this.ttsDataArray) {
      this.ttsAnalyser.getByteFrequencyData(this.ttsDataArray);
      const len = this.ttsDataArray.length;
      for (let i = 0; i < binCount; i++) {
        const idx = Math.min(len - 1, Math.floor((i / binCount) * len));
        bins[i] = Math.min(1, (this.ttsDataArray[idx] / 255) * 1.35);
      }
      return bins;
    }

    if (this.isSpeakingActive) {
      const t = performance.now() * 0.008;
      const base = this.speechSimulationValue;
      for (let i = 0; i < binCount; i++) {
        const harmonic = 0.5 + 0.5 * Math.sin(t + i * 0.55) * Math.cos(t * 0.6 - i * 0.25);
        bins[i] = Math.min(1, base * (0.45 + harmonic * 0.65));
      }
      return bins;
    }

    return bins;
  }
}

export const audioAnalyzer = new AudioAnalyzerService();
