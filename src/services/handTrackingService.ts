/**
 * J.A.R.V.I.S. — Real MediaPipe Hand & Gesture Control Service
 *
 * Uses `@mediapipe/tasks-vision` (HandLandmarker) over real `getUserMedia` webcam video.
 * Zero simulated landmarks or fake tracking: fails honestly if camera access or WASM assets are unavailable.
 * Supports instant hardware stream termination via `stop()` (Emergency Kill Switch / Escape).
 */

import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

export type HandGestureType = 'none' | 'cursor' | 'pinch_click' | 'open_palm' | 'two_hand_zoom';

export interface HandCalibrationConfig {
  pinchThreshold: number;
  smoothing: number;
  mirrorX: boolean;
  showSkeleton: boolean;
}

export interface HandTrackingFrame {
  active: boolean;
  initializing: boolean;
  handsDetected: number;
  gesture: HandGestureType;
  cursor: { x: number; y: number } | null;
  zoomDelta: number;
  pinchPressed: boolean;
  pinchClicked: boolean;
  openPalmTriggered: boolean;
  error: string | null;
  fps: number;
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const DEFAULT_CALIBRATION: HandCalibrationConfig = {
  pinchThreshold: 0.055,
  smoothing: 0.38,
  mirrorX: true,
  showSkeleton: true,
};

const INITIAL_FRAME: HandTrackingFrame = {
  active: false,
  initializing: false,
  handsDetected: 0,
  gesture: 'none',
  cursor: null,
  zoomDelta: 0,
  pinchPressed: false,
  pinchClicked: false,
  openPalmTriggered: false,
  error: null,
  fps: 0,
};

type FrameListener = (frame: HandTrackingFrame) => void;

class HandTrackingService {
  private landmarker: HandLandmarker | null = null;
  private stream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;
  private rafId: number | null = null;
  private calibration: HandCalibrationConfig = { ...DEFAULT_CALIBRATION };
  private state: HandTrackingFrame = { ...INITIAL_FRAME };
  private listeners = new Set<FrameListener>();

  private smoothedCursor: { x: number; y: number } | null = null;
  private wasPinching = false;
  private lastPinchClickAt = 0;
  private openPalmFrames = 0;
  private lastOpenPalmAt = 0;
  private prevTwoHandSpread: number | null = null;
  private lastVideoTime = -1;
  private fpsWindowStart = 0;
  private fpsCount = 0;
  private currentFps = 0;

  subscribe(listener: FrameListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => this.listeners.delete(listener);
  }

  getState(): HandTrackingFrame {
    return { ...this.state };
  }

  getCalibration(): HandCalibrationConfig {
    return { ...this.calibration };
  }

  updateCalibration(patch: Partial<HandCalibrationConfig>): HandCalibrationConfig {
    this.calibration = {
      ...this.calibration,
      ...patch,
      pinchThreshold: Math.max(0.025, Math.min(0.14, Number(patch.pinchThreshold ?? this.calibration.pinchThreshold))),
      smoothing: Math.max(0.1, Math.min(0.9, Number(patch.smoothing ?? this.calibration.smoothing))),
    };
    return { ...this.calibration };
  }

  bindPreviewCanvas(canvas: HTMLCanvasElement | null): void {
    this.previewCanvas = canvas;
  }

  private emit(next?: Partial<HandTrackingFrame>): void {
    if (next) {
      this.state = { ...this.state, ...next };
    }
    const snap = { ...this.state };
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {
        // ignore listener failure
      }
    });
  }

  private async ensureLandmarker(): Promise<HandLandmarker> {
    if (this.landmarker) return this.landmarker;
    const vision = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm'
    );
    const modelAssetPath =
      'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 2,
      });
    } catch {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 2,
      });
    }
    return this.landmarker;
  }

  async start(videoEl: HTMLVideoElement, previewCanvas?: HTMLCanvasElement | null): Promise<{ ok: boolean; error?: string }> {
    if (this.state.active) {
      if (previewCanvas !== undefined) this.previewCanvas = previewCanvas;
      return { ok: true };
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const err = 'Webcam access is not supported in this browser.';
      this.emit({ active: false, initializing: false, error: err });
      return { ok: false, error: err };
    }

    this.emit({ initializing: true, error: null });
    if (previewCanvas !== undefined) this.previewCanvas = previewCanvas;

    let acquiredStream: MediaStream | null = null;
    try {
      acquiredStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      this.stream = acquiredStream;
      this.videoEl = videoEl;
      videoEl.srcObject = acquiredStream;
      videoEl.muted = true;
      videoEl.playsInline = true;
      await videoEl.play();

      await this.ensureLandmarker();

      this.smoothedCursor = null;
      this.wasPinching = false;
      this.openPalmFrames = 0;
      this.prevTwoHandSpread = null;
      this.lastVideoTime = -1;
      this.fpsWindowStart = performance.now();
      this.fpsCount = 0;
      this.currentFps = 0;

      this.emit({
        active: true,
        initializing: false,
        error: null,
        handsDetected: 0,
        gesture: 'none',
      });

      this.loop();
      return { ok: true };
    } catch (err: any) {
      if (acquiredStream) {
        acquiredStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
      }
      this.stream = null;
      if (this.videoEl) {
        this.videoEl.srcObject = null;
      }
      const message =
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow webcam access to enable hand control.'
          : err?.name === 'NotFoundError'
          ? 'No webcam detected on this device.'
          : err?.message || 'Unable to initialize MediaPipe Hand Landmarker.';
      this.emit({ ...INITIAL_FRAME, active: false, initializing: false, error: message });
      return { ok: false, error: message };
    }
  }

  stop(noticeError: string | null = null): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      this.stream = null;
    }
    if (this.videoEl) {
      try {
        this.videoEl.pause();
      } catch {
        // ignore
      }
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
    if (this.previewCanvas) {
      const ctx = this.previewCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, this.previewCanvas.width, this.previewCanvas.height);
      }
    }
    this.smoothedCursor = null;
    this.wasPinching = false;
    this.openPalmFrames = 0;
    this.prevTwoHandSpread = null;
    this.emit({ ...INITIAL_FRAME, error: noticeError });
  }

  private isOpenPalm(landmarks: Array<{ x: number; y: number; z?: number }>): boolean {
    if (landmarks.length < 21) return false;
    const indexExt = landmarks[8].y < landmarks[6].y - 0.03;
    const middleExt = landmarks[12].y < landmarks[10].y - 0.03;
    const ringExt = landmarks[16].y < landmarks[14].y - 0.025;
    const pinkyExt = landmarks[20].y < landmarks[18].y - 0.02;
    const thumbSpread = Math.abs(landmarks[4].x - landmarks[5].x) > 0.075;
    return indexExt && middleExt && ringExt && pinkyExt && thumbSpread;
  }

  private drawPreview(landmarksList: Array<Array<{ x: number; y: number }>>): void {
    const canvas = this.previewCanvas;
    const video = this.videoEl;
    if (!canvas || !video || video.readyState < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width || 320;
    const h = canvas.height || 180;
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    if (this.calibration.mirrorX) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, w, h);
    ctx.restore();

    if (!this.calibration.showSkeleton || landmarksList.length === 0) return;

    const mapX = (x: number) => (this.calibration.mirrorX ? 1 - x : x) * w;
    const mapY = (y: number) => y * h;

    landmarksList.forEach((hand) => {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
      ctx.lineWidth = 1.6;
      for (const [a, b] of HAND_CONNECTIONS) {
        const p1 = hand[a];
        const p2 = hand[b];
        if (!p1 || !p2) continue;
        ctx.beginPath();
        ctx.moveTo(mapX(p1.x), mapY(p1.y));
        ctx.lineTo(mapX(p2.x), mapY(p2.y));
        ctx.stroke();
      }
      hand.forEach((pt, idx) => {
        ctx.beginPath();
        ctx.arc(mapX(pt.x), mapY(pt.y), idx === 8 || idx === 4 ? 4 : 2.2, 0, Math.PI * 2);
        ctx.fillStyle = idx === 8 ? '#38bdf8' : idx === 4 ? '#f59e0b' : '#e2e8f0';
        ctx.fill();
      });
    });
  }

  private loop = (): void => {
    if (!this.state.active || !this.videoEl || !this.landmarker) return;

    const video = this.videoEl;
    if (video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = video.currentTime;
      const now = performance.now();

      this.fpsCount += 1;
      if (now - this.fpsWindowStart >= 1000) {
        this.currentFps = Math.round((this.fpsCount * 1000) / Math.max(1, now - this.fpsWindowStart));
        this.fpsCount = 0;
        this.fpsWindowStart = now;
      }

      try {
        const result = this.landmarker.detectForVideo(video, now);
        const hands = Array.isArray(result?.landmarks) ? result.landmarks : [];
        this.drawPreview(hands);

        if (hands.length === 0) {
          this.prevTwoHandSpread = null;
          this.openPalmFrames = 0;
          this.wasPinching = false;
          this.emit({
            handsDetected: 0,
            gesture: 'none',
            zoomDelta: 0,
            pinchPressed: false,
            pinchClicked: false,
            openPalmTriggered: false,
            fps: this.currentFps,
          });
        } else {
          const primary = hands[0];
          const rawX = this.calibration.mirrorX ? 1 - primary[8].x : primary[8].x;
          const rawY = primary[8].y;
          const alpha = this.calibration.smoothing;
          if (!this.smoothedCursor) {
            this.smoothedCursor = { x: rawX, y: rawY };
          } else {
            this.smoothedCursor = {
              x: this.smoothedCursor.x * (1 - alpha) + rawX * alpha,
              y: this.smoothedCursor.y * (1 - alpha) + rawY * alpha,
            };
          }

          const pinchDist = Math.hypot(primary[4].x - primary[8].x, primary[4].y - primary[8].y);
          const pinching = pinchDist < this.calibration.pinchThreshold;
          let pinchClicked = false;
          if (pinching && !this.wasPinching && now - this.lastPinchClickAt > 480) {
            pinchClicked = true;
            this.lastPinchClickAt = now;
          }
          this.wasPinching = pinching;

          let openPalmTriggered = false;
          if (!pinching && this.isOpenPalm(primary)) {
            this.openPalmFrames += 1;
            if (this.openPalmFrames >= 5 && now - this.lastOpenPalmAt > 1800) {
              openPalmTriggered = true;
              this.lastOpenPalmAt = now;
              this.openPalmFrames = 0;
            }
          } else {
            this.openPalmFrames = 0;
          }

          let zoomDelta = 0;
          if (hands.length >= 2) {
            const h1 = hands[0][9];
            const h2 = hands[1][9];
            const spread = Math.hypot(h1.x - h2.x, h1.y - h2.y);
            if (this.prevTwoHandSpread !== null) {
              const diff = spread - this.prevTwoHandSpread;
              if (Math.abs(diff) > 0.008) {
                zoomDelta = Math.round(diff * 600);
              }
            }
            this.prevTwoHandSpread = spread;
          } else {
            this.prevTwoHandSpread = null;
          }

          const gesture: HandGestureType =
            hands.length >= 2 && Math.abs(zoomDelta) > 2
              ? 'two_hand_zoom'
              : pinching
              ? 'pinch_click'
              : this.openPalmFrames >= 2 || openPalmTriggered
              ? 'open_palm'
              : 'cursor';

          this.emit({
            handsDetected: hands.length,
            gesture,
            cursor: { ...this.smoothedCursor },
            zoomDelta,
            pinchPressed: pinching,
            pinchClicked,
            openPalmTriggered,
            fps: this.currentFps,
          });
        }
      } catch (err: any) {
        this.emit({
          error: err?.message || 'Hand tracking frame failed.',
        });
      }
    }

    this.rafId = requestAnimationFrame(this.loop);
  };
}

export const handTrackingService = new HandTrackingService();
