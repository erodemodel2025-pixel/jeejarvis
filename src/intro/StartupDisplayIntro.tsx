import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DISPLAY_INTRO_AUDIO_DURATION_SEC,
  DISPLAY_INTRO_AUDIO_SRC,
  DISPLAY_INTRO_ORB_FADE_START_SEC,
  DISPLAY_INTRO_TOTAL_END_SEC,
  DISPLAY_INTRO_WAITING_TIMEOUT_MS,
  evaluateIntroVisualState,
} from './displayIntroTimeline';
import { DotTitleStage } from './DotTitleStage';
import { speechRecognitionService } from '../services/speechRecognitionService';

export type StartupIntroState =
  | 'waiting'
  | 'introPlaying'
  | 'transitioning'
  | 'errorFallback';

interface StartupDisplayIntroProps {
  isMuted?: boolean;
  reducedMotion?: boolean;
  onComplete: () => void;
}

interface IntroErrorBoundaryState {
  hasError: boolean;
}

class IntroErrorBoundary extends React.Component<
  { onRecover: () => void; children: React.ReactNode },
  IntroErrorBoundaryState
> {
  public state: IntroErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): IntroErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: unknown): void {
    if (import.meta.env.DEV) {
      console.error('[DisplayIntro] Caught runtime error in startup intro:', error);
    }
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          className="fixed inset-0 z-[100] w-full h-[100dvh] bg-black flex flex-col items-center justify-center gap-4 p-6 select-none"
          role="dialog"
          aria-modal="true"
          aria-label="J.A.R.V.I.S. Display Intro Recovery"
        >
          <p className="text-xs font-mono text-slate-400 text-center">
            Display Intro encountered a playback error.
          </p>
          <button
            type="button"
            onClick={this.props.onRecover}
            className="px-5 py-2.5 rounded-lg border border-white/20 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-mono text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            Return to JARVIS
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface HybridClockState {
  mode: 'audio' | 'monotonic';
  basePerf: number;
  baseSec: number;
  lastAudioSec: number;
  lastAudioProgressPerf: number;
}

const StartupDisplayIntroInner: React.FC<StartupDisplayIntroProps> = ({
  isMuted = false,
  reducedMotion = false,
  onComplete,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const hardTimeoutRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const triggeredRef = useRef<boolean>(false);
  const finishedRef = useRef<boolean>(false);
  const audioLoadErrorRef = useRef<boolean>(false);

  const clockRef = useRef<HybridClockState>({
    mode: 'monotonic',
    basePerf: 0,
    baseSec: 0,
    lastAudioSec: 0,
    lastAudioProgressPerf: 0,
  });

  const [introState, setIntroState] = useState<StartupIntroState>('waiting');
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [showWakeFallbackBtn, setShowWakeFallbackBtn] = useState<boolean>(false);
  const [audioBlockedNotice, setAudioBlockedNotice] = useState<boolean>(false);

  const visualState = useMemo(() => {
    try {
      return evaluateIntroVisualState(currentTimeSec, reducedMotion);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('[DisplayIntro] Timeline evaluation failed:', err);
      }
      return evaluateIntroVisualState(DISPLAY_INTRO_TOTAL_END_SEC, true);
    }
  }, [currentTimeSec, reducedMotion]);

  const stopAllTimersAndMedia = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (hardTimeoutRef.current !== null) {
      clearTimeout(hardTimeoutRef.current);
      hardTimeoutRef.current = null;
    }
    speechRecognitionService.stopWakeWordListener();
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // ignore
      }
    }
  }, []);

  const finishIntro = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    stopAllTimersAndMedia();
    try {
      onCompleteRef.current?.();
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('[DisplayIntro] onComplete callback failed:', err);
      }
    }
  }, [stopAllTimersAndMedia]);

  const startPlayback = useCallback(async () => {
    if (triggeredRef.current || finishedRef.current) return;
    triggeredRef.current = true;

    speechRecognitionService.stopWakeWordListener();
    setShowWakeFallbackBtn(false);
    setCurrentTimeSec(0);

    const now = performance.now();
    clockRef.current = {
      mode: 'monotonic',
      basePerf: now,
      baseSec: 0,
      lastAudioSec: 0,
      lastAudioProgressPerf: now,
    };

    setIntroState('introPlaying');

    const audio = audioRef.current;
    if (!audio || audioLoadErrorRef.current) {
      if (import.meta.env.DEV && audioLoadErrorRef.current) {
        console.warn('[DisplayIntro] Audio preload failed; running visual intro on monotonic clock.');
      }
      return;
    }

    try {
      audio.pause();
      audio.currentTime = 0;
      audio.volume = 1;
      audio.muted = isMuted;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        await playPromise;
      }
      if (finishedRef.current) return;

      // Audio started cleanly: hand master timeline to real audio clock while keeping stall protection
      const startedPerf = performance.now();
      clockRef.current = {
        mode: 'audio',
        basePerf: startedPerf,
        baseSec: audio.currentTime || 0,
        lastAudioSec: audio.currentTime || 0,
        lastAudioProgressPerf: startedPerf,
      };
      setAudioBlockedNotice(false);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('[DisplayIntro] Audio autoplay blocked or failed; continuing with monotonic clock:', err);
      }
      // Do NOT leave the timeline stuck at 0: keep monotonic clock running from elapsed time
      const blockedPerf = performance.now();
      const elapsedSec = Math.max(
        0,
        clockRef.current.baseSec + (blockedPerf - clockRef.current.basePerf) / 1000
      );
      clockRef.current = {
        mode: 'monotonic',
        basePerf: blockedPerf,
        baseSec: elapsedSec,
        lastAudioSec: elapsedSec,
        lastAudioProgressPerf: blockedPerf,
      };
      if (!isMuted && !audioLoadErrorRef.current) {
        setAudioBlockedNotice(true);
      }
    }
  }, [isMuted]);

  const handleEnableBlockedAudio = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || audioLoadErrorRef.current || finishedRef.current) {
      setAudioBlockedNotice(false);
      return;
    }
    try {
      const now = performance.now();
      const elapsed =
        clockRef.current.mode === 'monotonic'
          ? clockRef.current.baseSec + (now - clockRef.current.basePerf) / 1000
          : audio.currentTime;

      if (elapsed < DISPLAY_INTRO_AUDIO_DURATION_SEC - 0.15) {
        audio.currentTime = Math.max(0, elapsed);
        audio.muted = isMuted;
        await audio.play();
        const resumedPerf = performance.now();
        clockRef.current = {
          mode: 'audio',
          basePerf: resumedPerf,
          baseSec: audio.currentTime,
          lastAudioSec: audio.currentTime,
          lastAudioProgressPerf: resumedPerf,
        };
      }
      setAudioBlockedNotice(false);
    } catch {
      setAudioBlockedNotice(false);
    }
  }, [isMuted]);

  // Synchronize mute state dynamically without restarting audio
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = isMuted;
    }
  }, [isMuted]);

  // Waiting phase: pure black screen listening once for "Hey JARVIS" + 30s fallback
  useEffect(() => {
    if (introState !== 'waiting') return;

    const timeoutId = window.setTimeout(() => {
      setShowWakeFallbackBtn(true);
    }, DISPLAY_INTRO_WAITING_TIMEOUT_MS);

    let cancelled = false;
    // Brief yield ensures parent App's voiceController.setOverlayLocked(true) settles before arming wake listener
    const armTimer = window.setTimeout(() => {
      const armWake = async () => {
        if (cancelled || triggeredRef.current || finishedRef.current) return;
        if (!speechRecognitionService.isSupported()) {
          setShowWakeFallbackBtn(true);
          return;
        }
        const perm = await speechRecognitionService.checkMicrophonePermission();
        if (cancelled || triggeredRef.current || finishedRef.current) return;
        if (perm === 'denied') {
          setShowWakeFallbackBtn(true);
          return;
        }
        speechRecognitionService.startWakeWordListener(
          () => {
            if (!cancelled) {
              void startPlayback();
            }
          },
          (reason) => {
            if (cancelled) return;
            if (import.meta.env.DEV) {
              console.warn('[DisplayIntro] Wake-word listener unavailable:', reason);
            }
            setShowWakeFallbackBtn(true);
          }
        );
      };
      void armWake();
    }, 80);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      clearTimeout(armTimer);
      speechRecognitionService.stopWakeWordListener();
    };
  }, [introState, startPlayback]);

  // Playback & transition master loop + hard completion watchdog
  useEffect(() => {
    if (introState !== 'introPlaying' && introState !== 'transitioning') {
      return;
    }

    // Hard timeout guarantee so throttled background tabs or media stalls can never trap the app black
    if (hardTimeoutRef.current === null) {
      hardTimeoutRef.current = window.setTimeout(() => {
        if (!finishedRef.current) {
          if (import.meta.env.DEV) {
            console.warn('[DisplayIntro] Safety completion watchdog restored main UI.');
          }
          finishIntro();
        }
      }, Math.ceil((DISPLAY_INTRO_TOTAL_END_SEC + 1.5) * 1000));
    }

    const step = (now: number) => {
      if (finishedRef.current) return;

      const audio = audioRef.current;
      const clock = clockRef.current;
      let t = 0;

      if (clock.mode === 'audio' && audio && !audioLoadErrorRef.current) {
        if (audio.ended) {
          // MP3 concluded naturally: finish remaining fade smoothly on monotonic clock
          const endAnchor = Math.max(
            clock.lastAudioSec,
            Number.isFinite(audio.duration) && audio.duration > 0
              ? audio.duration
              : DISPLAY_INTRO_AUDIO_DURATION_SEC
          );
          clockRef.current = {
            mode: 'monotonic',
            basePerf: now,
            baseSec: endAnchor,
            lastAudioSec: endAnchor,
            lastAudioProgressPerf: now,
          };
          t = endAnchor;
        } else if (audio.paused) {
          // Audio paused unexpectedly or stalled before playback began -> fall back cleanly
          if (now - clock.lastAudioProgressPerf > 450) {
            const resumeSec = Math.max(clock.lastAudioSec, audio.currentTime || 0);
            clockRef.current = {
              mode: 'monotonic',
              basePerf: now,
              baseSec: resumeSec,
              lastAudioSec: resumeSec,
              lastAudioProgressPerf: now,
            };
            if (!isMuted) setAudioBlockedNotice(true);
            t = resumeSec;
          } else {
            t = clock.lastAudioSec;
          }
        } else {
          const audioTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
          if (audioTime > clock.lastAudioSec + 0.005) {
            clock.lastAudioSec = audioTime;
            clock.lastAudioProgressPerf = now;
            t = audioTime;
          } else if (now - clock.lastAudioProgressPerf > 750) {
            // Audio element stuck without advancing currentTime -> fall back to monotonic clock
            if (import.meta.env.DEV) {
              console.warn('[DisplayIntro] Audio clock stalled; switching to monotonic fallback clock.');
            }
            clockRef.current = {
              mode: 'monotonic',
              basePerf: now,
              baseSec: clock.lastAudioSec,
              lastAudioSec: clock.lastAudioSec,
              lastAudioProgressPerf: now,
            };
            if (!isMuted) setAudioBlockedNotice(true);
            t = clock.lastAudioSec;
          } else {
            t = clock.lastAudioSec;
          }
        }
      } else {
        t = clock.baseSec + Math.max(0, (now - clock.basePerf) / 1000);
      }

      setCurrentTimeSec(t);

      // Smoothly attenuate intro music during the final ~1s so the ~5.45s ending never cuts abruptly
      if (audio && !isMuted && !audioLoadErrorRef.current) {
        try {
          const stepState = evaluateIntroVisualState(t, reducedMotion);
          audio.volume = stepState.audioFadeMultiplier;
        } catch {
          // ignore
        }
      }

      if (t >= DISPLAY_INTRO_ORB_FADE_START_SEC) {
        setIntroState((prev) => (prev === 'introPlaying' ? 'transitioning' : prev));
      }

      if (t >= DISPLAY_INTRO_TOTAL_END_SEC) {
        finishIntro();
        return;
      }

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [introState, isMuted, reducedMotion, finishIntro]);

  // Final cleanup on unmount
  useEffect(() => {
    return () => {
      stopAllTimersAndMedia();
    };
  }, [stopAllTimersAndMedia]);

  // Smooth fade-out of the black overlay during 4.90s -> 5.45s revealing the real app & orb underneath
  const overlayOpacity =
    introState === 'introPlaying' || introState === 'transitioning'
      ? Math.max(0, 1 - visualState.orbOpacity)
      : 1;

  return (
    <div
      style={{ opacity: overlayOpacity }}
      className={`fixed inset-0 z-[100] w-full h-[100dvh] bg-black overflow-hidden flex items-center justify-center select-none ${
        introState === 'transitioning' ? 'pointer-events-none' : ''
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="J.A.R.V.I.S. Display Intro"
    >
      <audio
        ref={audioRef}
        src={DISPLAY_INTRO_AUDIO_SRC}
        preload="auto"
        onError={() => {
          audioLoadErrorRef.current = true;
          if (import.meta.env.DEV) {
            console.warn('[DisplayIntro] Failed to load intro soundtrack.');
          }
          if (
            (introState === 'introPlaying' || introState === 'transitioning') &&
            clockRef.current.mode === 'audio'
          ) {
            const now = performance.now();
            const resumeSec = Math.max(clockRef.current.lastAudioSec, currentTimeSec);
            clockRef.current = {
              mode: 'monotonic',
              basePerf: now,
              baseSec: resumeSec,
              lastAudioSec: resumeSec,
              lastAudioProgressPerf: now,
            };
          }
        }}
      />

      {introState === 'waiting' && (
        <div className="relative w-full h-full bg-black flex items-center justify-center p-6">
          {showWakeFallbackBtn && (
            <button
              type="button"
              onClick={() => void startPlayback()}
              className="px-5 py-2.5 rounded-lg border border-white/25 bg-white/[0.06] hover:bg-white/[0.14] text-slate-100 font-sans text-sm font-medium tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              Wake JARVIS
            </button>
          )}
        </div>
      )}

      {(introState === 'introPlaying' || introState === 'transitioning') && (
        <div className="relative w-full h-full bg-black">
          <DotTitleStage visualState={visualState} />

          {introState === 'introPlaying' && audioBlockedNotice && !isMuted && (
            <button
              type="button"
              onClick={() => void handleEnableBlockedAudio()}
              className="absolute bottom-6 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-lg border border-white/20 bg-black/85 hover:bg-white/10 text-xs font-mono text-slate-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              Tap to Enable Sound
            </button>
          )}

          {introState === 'introPlaying' && (
            <button
              type="button"
              onClick={finishIntro}
              className="absolute top-4 right-4 px-3 py-1.5 rounded-lg border border-white/10 bg-black/60 hover:bg-white/10 text-[11px] font-mono text-slate-400 hover:text-slate-100 opacity-45 hover:opacity-100 transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              Skip
            </button>
          )}
        </div>
      )}

      {introState === 'errorFallback' && (
        <div className="relative w-full h-full bg-black flex flex-col items-center justify-center gap-4 p-6">
          <p className="text-xs font-mono text-slate-400 text-center">
            Display Intro could not continue.
          </p>
          <button
            type="button"
            onClick={finishIntro}
            className="px-5 py-2.5 rounded-lg border border-white/20 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-mono text-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            Return to JARVIS
          </button>
        </div>
      )}
    </div>
  );
};

export const StartupDisplayIntro: React.FC<StartupDisplayIntroProps> = (props) => {
  return (
    <IntroErrorBoundary onRecover={props.onComplete}>
      <StartupDisplayIntroInner {...props} />
    </IntroErrorBoundary>
  );
};
