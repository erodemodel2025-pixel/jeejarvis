import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Volume2, VolumeX, SkipForward } from 'lucide-react';
import { DotTitleStage } from './DotTitleStage';
import {
  DISPLAY_INTRO_AUDIO_DURATION_SEC,
  DISPLAY_INTRO_AUDIO_SRC,
  DISPLAY_INTRO_TOTAL_END_SEC,
  evaluateIntroVisualState,
  type IntroVisualState,
} from './displayIntroTimeline';
import { markIntroPlayedThisSession } from './displayIntroPreference';

interface StartupDisplayIntroProps {
  isMuted?: boolean;
  onToggleMute?: () => void;
  reducedMotion?: boolean;
  onComplete: () => void;
}

class IntroErrorBoundary extends React.Component<
  { onRecover: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  public state = { hasError: false };

  public static getDerivedStateFromError() {
    return { hasError: true };
  }

  public componentDidCatch() {
    // Recover cleanly without blocking user entry
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          className="fixed inset-0 z-[100] w-full h-[100dvh] bg-black flex flex-col items-center justify-center gap-4 p-6 select-none"
          role="dialog"
          aria-modal="true"
          aria-label="JEE JARVIS Startup Recovery"
        >
          <p className="text-xs font-mono text-slate-400 text-center">
            Startup intro skipped cleanly.
          </p>
          <button
            type="button"
            onClick={this.props.onRecover}
            className="min-h-[42px] px-5 py-2.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs font-mono text-cyan-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            Enter JEE JARVIS
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const StartupDisplayIntroInner: React.FC<StartupDisplayIntroProps> = ({
  isMuted = false,
  onToggleMute,
  reducedMotion = false,
  onComplete,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const finishedRef = useRef<boolean>(false);
  const currentTimeRef = useRef<number>(reducedMotion ? 16.5 : 0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [localMuted, setLocalMuted] = useState<boolean>(isMuted);
  const effectiveMuted = onToggleMute ? isMuted : localMuted;

  const [currentTimeSec, setCurrentTimeSec] = useState<number>(() => (reducedMotion ? 16.5 : 0));
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);
  const [audioLoadError, setAudioLoadError] = useState<boolean>(false);

  const visualState: IntroVisualState = useMemo(
    () => evaluateIntroVisualState(currentTimeSec, reducedMotion),
    [currentTimeSec, reducedMotion]
  );

  const stopAudio = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
      } catch {
        // ignore audio pause errors
      }
    }
  }, []);

  const finishIntro = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    markIntroPlayedThisSession();
    stopAudio();
    onCompleteRef.current?.();
  }, [stopAudio]);

  // Sync mute state cleanly to <audio>
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.muted = effectiveMuted;
    }
  }, [effectiveMuted]);

  // Attempt BGM playback on mount + run audio-synced master RAF clock with performance.now() fallback
  useEffect(() => {
    const audio = audioRef.current;
    let cancelled = false;

    if (audio && !reducedMotion) {
      audio.muted = effectiveMuted;
      audio.volume = 1;
      try {
        audio.currentTime = currentTimeRef.current;
      } catch {
        // ignore seek before metadata loaded
      }
      audio.play().catch(() => {
        if (!cancelled) {
          setAutoplayBlocked(true);
        }
      });
    }

    let fallbackStartPerf: number | null = null;
    let fallbackBaseSec = currentTimeRef.current;

    const tick = (now: number) => {
      if (cancelled || finishedRef.current) return;
      const el = audioRef.current;
      let t = currentTimeRef.current;

      if (el && !el.ended && !el.paused && !reducedMotion) {
        t = el.currentTime;
        fallbackStartPerf = null;
        if (!effectiveMuted) {
          try {
            const st = evaluateIntroVisualState(t, reducedMotion);
            el.volume = st.audioFadeMultiplier;
          } catch {
            // ignore volume adjustment errors
          }
        }
      } else {
        if (fallbackStartPerf === null) {
          fallbackStartPerf = now;
          fallbackBaseSec =
            el && el.ended
              ? Math.max(currentTimeRef.current, el.duration || DISPLAY_INTRO_AUDIO_DURATION_SEC)
              : currentTimeRef.current;
        }
        t = fallbackBaseSec + (now - fallbackStartPerf) / 1000;
      }

      currentTimeRef.current = t;
      setCurrentTimeSec(t);

      if (t >= DISPLAY_INTRO_TOTAL_END_SEC) {
        finishIntro();
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        finishIntro();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
      stopAudio();
    };
    // Run clock once per mount; mute updates flow through audio.muted effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishIntro, reducedMotion, stopAudio]);

  const handleEnableAudio = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      if (onToggleMute && isMuted) {
        onToggleMute();
      } else if (!onToggleMute && localMuted) {
        setLocalMuted(false);
      }
      audio.muted = false;
      audio.currentTime = Math.min(currentTimeRef.current, DISPLAY_INTRO_AUDIO_DURATION_SEC - 0.5);
      await audio.play();
      setAutoplayBlocked(false);
    } catch {
      setAutoplayBlocked(true);
    }
  }, [isMuted, localMuted, onToggleMute]);

  const handleMuteClick = useCallback(() => {
    if (onToggleMute) {
      onToggleMute();
    } else {
      setLocalMuted((prev) => !prev);
    }
  }, [onToggleMute]);

  // Smooth crossfade out into main JEE JARVIS orb between 18.5s and 20.0s
  const overlayOpacity = Math.max(0, Math.min(1, 1 - visualState.orbOpacity));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="JEE JARVIS Cinematic Intro"
      style={{ opacity: overlayOpacity }}
      className="fixed inset-0 z-[100] w-full h-[100dvh] bg-black overflow-hidden select-none transition-opacity duration-150"
    >
      <audio
        ref={audioRef}
        src={DISPLAY_INTRO_AUDIO_SRC}
        preload="auto"
        onError={() => setAudioLoadError(true)}
      />

      {/* Restored Rajini-style glowing blue LED dot-matrix stage */}
      <DotTitleStage visualState={visualState} className="w-full h-full" />

      {/* Minimal unobtrusive controls (Mute / Unmute + Enable Audio if blocked + Skip Intro) */}
      <div className="fixed top-4 right-4 z-20 flex items-center gap-2">
        {autoplayBlocked && !audioLoadError && !reducedMotion && !effectiveMuted && (
          <button
            type="button"
            onClick={() => void handleEnableAudio()}
            className="min-h-[38px] px-3.5 rounded-full border border-cyan-400/50 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs font-medium text-cyan-200 inline-flex items-center gap-1.5 backdrop-blur-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Enable Audio</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleMuteClick}
          aria-label={effectiveMuted ? 'Unmute intro music' : 'Mute intro music'}
          title={effectiveMuted ? 'Unmute intro music' : 'Mute intro music'}
          className="min-h-[38px] px-3 rounded-full border border-white/15 bg-black/60 hover:bg-white/10 text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 backdrop-blur-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 whitespace-nowrap"
        >
          {effectiveMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{effectiveMuted ? 'Unmute' : 'Mute'}</span>
        </button>

        <button
          type="button"
          onClick={finishIntro}
          className="min-h-[38px] px-3.5 rounded-full border border-white/15 bg-black/60 hover:bg-white/15 text-xs font-medium text-slate-200 hover:text-white inline-flex items-center gap-1.5 backdrop-blur-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 whitespace-nowrap"
        >
          <span>Skip Intro</span>
          <SkipForward className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export const StartupDisplayIntro: React.FC<StartupDisplayIntroProps> = (props) => {
  return (
    <IntroErrorBoundary onRecover={() => {
      markIntroPlayedThisSession();
      props.onComplete();
    }}>
      <StartupDisplayIntroInner {...props} />
    </IntroErrorBoundary>
  );
};
