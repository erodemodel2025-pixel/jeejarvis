/**
 * JEE JARVIS 3.0 — Phase 2: Voice Manager (Browser-Safe)
 *
 * Modular facade unifying speech recognition, speech synthesis, silence threshold /
 * interruption control, and microphone audio analysis.
 */

import { audioAnalyzer } from '../services/audioAnalyzer';
import { speechRecognitionService } from '../services/speechRecognitionService';
import { speechSynthesisService } from '../services/speechSynthesisService';
import { voiceController } from '../services/voiceController';
import { voiceEngine } from '../services/voiceEngine';

export class VoiceManager {
  static controller = voiceController;
  static engine = voiceEngine;
  static recognition = speechRecognitionService;
  static synthesis = speechSynthesisService;
  static audio = audioAnalyzer;

  static setClassroomMode(enabled: boolean): void {
    audioAnalyzer.setClassroomMode(enabled);
    voiceController.setClassroomMode(enabled);
  }

  static setSilenceThresholdMs(ms: number): void {
    voiceController.setSilenceThresholdMs(ms);
  }

  static setHandsFree(enabled: boolean): void {
    voiceController.setHandsFreeMode(enabled);
  }

  static getHandsFree(): boolean {
    return voiceController.getHandsFreeMode();
  }

  static stopAllSpeech(): void {
    voiceEngine.stopSpeaking();
    speechSynthesisService.stop();
  }

  static interruptSpeechAndResumeMic(reason: string = 'speech_interrupted'): void {
    voiceController.interruptAndListen(reason);
  }

  static getDiagnostics() {
    return voiceController.getTelemetrySnapshot();
  }
}
