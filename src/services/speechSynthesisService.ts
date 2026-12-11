import { soundEffects } from './soundEffects';
import { audioAnalyzer } from './audioAnalyzer';

export interface TTSVoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
  isTamil: boolean;
  isDefault: boolean;
}

class SpeechSynthesisService {
  private synth: SpeechSynthesis | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private isSpeaking: boolean = false;
  private isPaused: boolean = false;
  private rate: number = 0.98;
  private pitch: number = 0.96;
  private volume: number = 1.0;
  private selectedVoiceURI: string | null = null;
  private sentenceQueue: Array<{
    text: string;
    languageHint: string;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (err: unknown) => void;
  }> = [];
  private isProcessingQueue: boolean = false;
  private resumeIntervalId: ReturnType<typeof setInterval> | null = null;
  private startTimeoutId: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.synth = window.speechSynthesis;
      this.loadVoices();
      if (this.synth.onvoiceschanged !== undefined) {
        this.synth.onvoiceschanged = () => this.loadVoices();
      }
    }
  }

  private loadVoices(): SpeechSynthesisVoice[] {
    if (!this.synth) return [];
    this.voices = this.synth.getVoices();
    return this.voices;
  }

  public getAvailableVoices(): TTSVoiceOption[] {
    const rawVoices = this.voices.length > 0 ? this.voices : (this.synth?.getVoices() || []);
    return rawVoices.map(v => ({
      voiceURI: v.voiceURI,
      name: v.name,
      lang: v.lang,
      isTamil: v.lang.toLowerCase().includes('ta') || v.name.toLowerCase().includes('tamil'),
      isDefault: v.default,
    }));
  }

  public setVoiceURI(uri: string | null) {
    this.selectedVoiceURI = uri;
  }

  public setRate(rate: number) {
    this.rate = Math.max(0.5, Math.min(2.0, rate));
  }

  public setPitch(pitch: number) {
    this.pitch = Math.max(0.5, Math.min(2.0, pitch));
  }

  public setVolume(volume: number) {
    this.volume = Math.max(0.0, Math.min(1.0, volume));
  }

  /**
   * Preprocesses text to make it natural for TTS
   * Removes markdown syntax, hashes, bullets, bolding
   */
  public cleanTextForSpeech(text: string): string {
    return text
      .replace(/\*\*(.*?)\*\*/g, '$1') // remove **bold**
      .replace(/\*(.*?)\*/g, '$1')     // remove *italics*
      .replace(/#{1,6}\s?/g, '')       // remove # headers
      .replace(/`{1,3}[^`]*`{1,3}/g, '') // remove code blocks
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // [link](url) -> link
      .replace(/[-*•]\s+/g, '')       // remove bullets
      .replace(/[_~]/g, '')           // remove stray underscores/tildes
      .replace(/\bLPA\b/g, 'Lakhs per annum')
      .replace(/\bkm\/s\b/g, 'kilometers per second')
      .replace(/\bm\/s\^2\b/g, 'meters per second squared')
      .replace(/\bm\/s\b/g, 'meters per second')
      .replace(/\bB\.Tech\b/gi, 'B-Tech')
      .replace(/\bM\.Tech\b/gi, 'M-Tech')
      .replace(/\s{2,}/g, ' ')        // collapse whitespace
      .trim();
  }

  /**
   * Speaks the provided text using optimal voice selection based on language
   */
  public speak(
    text: string,
    languageHint: string,
    onStart?: () => void,
    onEnd?: () => void,
    onError?: (err: unknown) => void
  ): Promise<void> {
    return new Promise((resolve) => {
      if (!this.synth) {
        console.warn('Speech synthesis unsupported in this environment.');
        onEnd?.();
        resolve();
        return;
      }

      this.stop();

      const cleanedText = this.cleanTextForSpeech(text);
      if (!cleanedText) {
        onEnd?.();
        resolve();
        return;
      }

      const utterance = new SpeechSynthesisUtterance(cleanedText);
      this.currentUtterance = utterance;

      utterance.rate = this.rate;
      utterance.pitch = this.pitch;
      utterance.volume = this.volume;

      // Select voice respecting languageHint ('ta', 'hi', etc.) before falling back to native English voices
      const voices = this.voices.length > 0 ? this.voices : this.synth.getVoices();
      const langNorm = (languageHint || 'en').toLowerCase();
      let chosenVoice: SpeechSynthesisVoice | undefined;

      if (langNorm === 'ta' || langNorm.startsWith('ta-')) {
        chosenVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ta') || /tamil/i.test(v.name));
      } else if (langNorm === 'hi' || langNorm.startsWith('hi-')) {
        chosenVoice = voices.find((v) => v.lang.toLowerCase().startsWith('hi') || /hindi/i.test(v.name));
      } else if (langNorm === 'te' || langNorm.startsWith('te-')) {
        chosenVoice = voices.find((v) => v.lang.toLowerCase().startsWith('te') || /telugu/i.test(v.name));
      } else if (langNorm === 'ml' || langNorm.startsWith('ml-')) {
        chosenVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ml') || /malayalam/i.test(v.name));
      } else if (langNorm === 'kn' || langNorm.startsWith('kn-')) {
        chosenVoice = voices.find((v) => v.lang.toLowerCase().startsWith('kn') || /kannada/i.test(v.name));
      } else if (langNorm === 'en-in' || langNorm === 'tanglish') {
        const indianEnglishPrefs = ['en-IN', 'Rishi', 'Microsoft Ravi', 'Microsoft Heera', 'Veena', 'Google English (India)'];
        for (const pref of indianEnglishPrefs) {
          chosenVoice = voices.find(
            (v) => v.lang.toLowerCase() === 'en-in' || v.name.toLowerCase().includes(pref.toLowerCase())
          );
          if (chosenVoice) break;
        }
      }

      const isIndicScriptLang =
        langNorm === 'ta' ||
        langNorm.startsWith('ta-') ||
        langNorm === 'hi' ||
        langNorm.startsWith('hi-') ||
        langNorm === 'te' ||
        langNorm.startsWith('te-') ||
        langNorm === 'ml' ||
        langNorm.startsWith('ml-') ||
        langNorm === 'kn' ||
        langNorm.startsWith('kn-');

      if (!chosenVoice && !isIndicScriptLang && this.selectedVoiceURI) {
        chosenVoice = voices.find(v => v.voiceURI === this.selectedVoiceURI);
      }

      if (!chosenVoice && !isIndicScriptLang) {
        const preferredNativeVoices = [
          'Google UK English Male',
          'Daniel',
          'Arthur',
          'Oliver',
          'George',
          'en-GB',
          'Google US English',
          'Samantha',
          'Alex',
          'Microsoft David',
          'en-US',
          'en'
        ];
        for (const name of preferredNativeVoices) {
          chosenVoice = voices.find(v => (v.name.includes(name) || v.lang.includes(name)) && v.lang.toLowerCase().startsWith('en'));
          if (chosenVoice) break;
        }

        if (!chosenVoice && voices.length > 0) {
          chosenVoice = voices.find(v => v.lang.toLowerCase().startsWith('en')) || voices[0];
        }
      }

      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang;
      } else if (langNorm === 'ta' || langNorm.startsWith('ta-')) {
        utterance.lang = 'ta-IN';
      } else if (langNorm === 'en-in' || langNorm === 'tanglish') {
        utterance.lang = 'en-IN';
      } else if (langNorm === 'hi' || langNorm.startsWith('hi-')) {
        utterance.lang = 'hi-IN';
      } else if (langNorm === 'te' || langNorm.startsWith('te-')) {
        utterance.lang = 'te-IN';
      } else if (langNorm === 'ml' || langNorm.startsWith('ml-')) {
        utterance.lang = 'ml-IN';
      } else if (langNorm === 'kn' || langNorm.startsWith('kn-')) {
        utterance.lang = 'kn-IN';
      } else {
        utterance.lang = 'en-IN';
      }

      const clearActiveTimers = () => {
        if (this.resumeIntervalId) {
          clearInterval(this.resumeIntervalId);
          this.resumeIntervalId = null;
        }
        if (this.startTimeoutId) {
          clearTimeout(this.startTimeoutId);
          this.startTimeoutId = null;
        }
      };

      utterance.onstart = () => {
        if (this.startTimeoutId) {
          clearTimeout(this.startTimeoutId);
          this.startTimeoutId = null;
        }
        this.isSpeaking = true;
        this.isPaused = false;
        soundEffects.playSpeechStart();
        audioAnalyzer.startSpeakingCadence();
        onStart?.();
      };

      utterance.onend = () => {
        clearActiveTimers();
        this.isSpeaking = false;
        this.isPaused = false;
        this.currentUtterance = null;
        audioAnalyzer.stopSpeakingCadence();
        onEnd?.();
        resolve();
      };

      utterance.onerror = (e) => {
        clearActiveTimers();
        console.warn('Speech synthesis utterance error:', e);
        this.isSpeaking = false;
        this.isPaused = false;
        this.currentUtterance = null;
        audioAnalyzer.stopSpeakingCadence();
        onError?.(e);
        resolve();
      };

      clearActiveTimers();
      this.resumeIntervalId = setInterval(() => {
        if (!this.isSpeaking) {
          clearActiveTimers();
        } else if (this.synth?.paused && !this.isPaused) {
          this.synth.resume();
        }
      }, 5000);

      try {
        if (this.synth.paused) {
          this.synth.resume();
        }
        this.synth.speak(utterance);

        this.startTimeoutId = setTimeout(() => {
          if (!this.isSpeaking && this.currentUtterance === utterance) {
            clearActiveTimers();
            console.warn('Speech synthesis utterance onstart timeout — auto-recovering');
            this.currentUtterance = null;
            onEnd?.();
            resolve();
          }
        }, 3000);
      } catch (e) {
        clearActiveTimers();
        console.error('Failed to invoke speech synthesis speak:', e);
        audioAnalyzer.stopSpeakingCadence();
        resolve();
      }
    });
  }

  public unlockAudio() {
    if (this.synth) {
      try {
        if (this.synth.paused) {
          this.synth.resume();
        }
      } catch {}
    }
  }

  public stop() {
    if (this.resumeIntervalId) {
      clearInterval(this.resumeIntervalId);
      this.resumeIntervalId = null;
    }
    if (this.startTimeoutId) {
      clearTimeout(this.startTimeoutId);
      this.startTimeoutId = null;
    }
    this.sentenceQueue = [];
    this.isProcessingQueue = false;
    if (this.synth) {
      try {
        this.synth.cancel();
      } catch {
        // ignore
      }
    }
    audioAnalyzer.stopSpeakingCadence();
    this.isSpeaking = false;
    this.isPaused = false;
    this.currentUtterance = null;
  }

  public pause(): boolean {
    if (this.synth && this.isSpeaking && !this.isPaused) {
      try {
        this.synth.pause();
        this.isPaused = true;
        audioAnalyzer.stopSpeakingCadence();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  public resume(): boolean {
    if (this.synth && this.isPaused) {
      try {
        this.isPaused = false;
        this.synth.resume();
        audioAnalyzer.startSpeakingCadence();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  public getIsPaused(): boolean {
    return this.isPaused;
  }

  public enqueue(
    sentence: string,
    languageHint: string,
    onStart?: () => void,
    onEnd?: () => void,
    onError?: (err: unknown) => void
  ) {
    const cleaned = this.cleanTextForSpeech(sentence);
    if (!cleaned) return;

    this.sentenceQueue.push({
      text: cleaned,
      languageHint,
      onStart,
      onEnd,
      onError,
    });

    if (!this.isSpeaking && !this.isProcessingQueue) {
      this.processQueue();
    }
  }

  private async processQueue() {
    if (this.sentenceQueue.length === 0) {
      this.isProcessingQueue = false;
      return;
    }

    this.isProcessingQueue = true;
    const item = this.sentenceQueue.shift();
    if (!item) {
      this.isProcessingQueue = false;
      return;
    }

    await this.speak(
      item.text,
      item.languageHint,
      item.onStart,
      () => {
        item.onEnd?.();
        if (this.sentenceQueue.length > 0) {
          setTimeout(() => {
            if (this.isProcessingQueue) this.processQueue();
          }, 90);
        } else {
          this.isProcessingQueue = false;
        }
      },
      (err) => {
        item.onError?.(err);
        this.processQueue();
      }
    );
  }

  public getIsSpeaking(): boolean {
    return this.isSpeaking || this.isProcessingQueue;
  }
}

export const speechSynthesisService = new SpeechSynthesisService();
