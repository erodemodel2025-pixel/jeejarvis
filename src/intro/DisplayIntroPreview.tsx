import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DISPLAY_INTRO_AUDIO_DURATION_SEC,
  DISPLAY_INTRO_AUDIO_SRC,
  DISPLAY_INTRO_TIMELINE,
  DISPLAY_INTRO_TOTAL_END_SEC,
  DISPLAY_INTRO_WAITING_TIMEOUT_MS,
  evaluateIntroVisualState,
  IntroVisualState,
} from './displayIntroTimeline';
import { DotTitleStage } from './DotTitleStage';

type PreviewScreenMode = 'waiting' | 'intro' | 'orb_mockup';

/**
 * Isolated Local Preview for JEE JARVIS Display Intro
 * ---------------------------------------------------
 * Completely standalone harness (accessible via ?preview=display-intro)
 * so the production orb, Settings, and homepage remain untouched until approved.
 */
export const DisplayIntroPreview: React.FC = () => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const wakeTriggeredRef = useRef<boolean>(false);

  const [screenMode, setScreenMode] = useState<PreviewScreenMode>('intro');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      : false
  );
  const [audioError, setAudioError] = useState<string | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);
  const [audioReady, setAudioReady] = useState<boolean>(false);

  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const currentTimeRef = useRef<number>(0);
  const [waitingElapsedMs, setWaitingElapsedMs] = useState<number>(0);
  const [showWakeFallbackBtn, setShowWakeFallbackBtn] = useState<boolean>(false);
  const [showDebugPanel, setShowDebugPanel] = useState<boolean>(true);

  const visualState: IntroVisualState = useMemo(
    () => evaluateIntroVisualState(currentTimeSec, reducedMotion),
    [currentTimeSec, reducedMotion]
  );

  // Stop audio & animation frames cleanly
  const stopAudioAndLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
      } catch {
        // ignore
      }
    }
    setIsPlaying(false);
  }, []);

  // Real 30-second waiting timeout timer (while waiting screen is active)
  useEffect(() => {
    if (screenMode !== 'waiting') {
      setWaitingElapsedMs(0);
      setShowWakeFallbackBtn(false);
      wakeTriggeredRef.current = false;
      return;
    }

    const startedAt = Date.now();
    const tick = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      setWaitingElapsedMs(elapsed);
      if (elapsed >= DISPLAY_INTRO_WAITING_TIMEOUT_MS) {
        setShowWakeFallbackBtn(true);
      }
    }, 100);

    const fallbackTimer = window.setTimeout(() => {
      setShowWakeFallbackBtn(true);
      setWaitingElapsedMs(DISPLAY_INTRO_WAITING_TIMEOUT_MS);
    }, DISPLAY_INTRO_WAITING_TIMEOUT_MS);

    return () => {
      clearInterval(tick);
      clearTimeout(fallbackTimer);
    };
  }, [screenMode]);

  // Master-clock loop: reads <audio>.currentTime every animation frame while active (with smooth fade + monotonic tail)
  useEffect(() => {
    if (screenMode !== 'intro' || !isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    let fallbackStartPerf: number | null = null;
    let fallbackBaseSec = currentTimeRef.current;

    const step = (now: number) => {
      const audio = audioRef.current;
      let t = currentTimeRef.current;

      if (audio && !audio.ended && !audio.paused) {
        t = audio.currentTime;
        fallbackStartPerf = null;
        if (!isMuted) {
          try {
            const st = evaluateIntroVisualState(t, reducedMotion);
            audio.volume = st.audioFadeMultiplier;
          } catch {
            // ignore
          }
        }
      } else {
        if (fallbackStartPerf === null) {
          fallbackStartPerf = now;
          fallbackBaseSec =
            audio && audio.ended
              ? Math.max(currentTimeRef.current, audio.duration || DISPLAY_INTRO_AUDIO_DURATION_SEC)
              : currentTimeRef.current;
        }
        t = fallbackBaseSec + (now - fallbackStartPerf) / 1000;
      }

      currentTimeRef.current = t;
      setCurrentTimeSec(t);

      if (t >= DISPLAY_INTRO_TOTAL_END_SEC) {
        stopAudioAndLoop();
        setScreenMode('orb_mockup');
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
  }, [screenMode, isPlaying, isMuted, reducedMotion, stopAudioAndLoop]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopAudioAndLoop();
    };
  }, [stopAudioAndLoop]);

  const startIntroFromBeginning = useCallback(async () => {
    if (wakeTriggeredRef.current && screenMode === 'waiting') return;
    wakeTriggeredRef.current = true;
    setAudioError(null);
    setAutoplayBlocked(false);
    setScreenMode('intro');

    const audio = audioRef.current;
    if (!audio) return;

    try {
      audio.pause();
      audio.currentTime = 0;
      audio.volume = 1;
      audio.muted = isMuted;
      currentTimeRef.current = 0;
      setCurrentTimeSec(0);
      await audio.play();
      setIsPlaying(true);
    } catch {
      setAutoplayBlocked(true);
      setIsPlaying(true);
    }
  }, [isMuted, screenMode]);

  const handleTogglePlayPause = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (screenMode !== 'intro') {
      await startIntroFromBeginning();
      return;
    }

    if (isPlaying) {
      audio.pause();
      currentTimeRef.current = audio.currentTime;
      setCurrentTimeSec(audio.currentTime);
      setIsPlaying(false);
    } else {
      try {
        setAutoplayBlocked(false);
        if (currentTimeRef.current >= DISPLAY_INTRO_AUDIO_DURATION_SEC) {
          audio.currentTime = 0;
          currentTimeRef.current = 0;
          setCurrentTimeSec(0);
        }
        await audio.play();
        setIsPlaying(true);
      } catch {
        setAutoplayBlocked(true);
      }
    }
  }, [isPlaying, screenMode, startIntroFromBeginning]);

  const handleRestart = useCallback(async () => {
    wakeTriggeredRef.current = false;
    await startIntroFromBeginning();
  }, [startIntroFromBeginning]);

  const handleToggleMute = useCallback(() => {
    const next = !isMuted;
    setIsMuted(next);
    if (audioRef.current) {
      audioRef.current.muted = next;
    }
  }, [isMuted]);

  const handleSeekTo = useCallback((sec: number) => {
    const clamped = Math.max(0, Math.min(DISPLAY_INTRO_TOTAL_END_SEC - 0.05, sec));
    setScreenMode('intro');
    currentTimeRef.current = clamped;
    setCurrentTimeSec(clamped);
    const audio = audioRef.current;
    if (audio && clamped < DISPLAY_INTRO_AUDIO_DURATION_SEC) {
      audio.currentTime = clamped;
    }
  }, []);

  const handleSkipToOrb = useCallback(() => {
    stopAudioAndLoop();
    currentTimeRef.current = DISPLAY_INTRO_TOTAL_END_SEC;
    setCurrentTimeSec(DISPLAY_INTRO_TOTAL_END_SEC);
    setScreenMode('orb_mockup');
  }, [stopAudioAndLoop]);

  const handleReturnToWaiting = useCallback(() => {
    stopAudioAndLoop();
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
    wakeTriggeredRef.current = false;
    setAutoplayBlocked(false);
    currentTimeRef.current = 0;
    setCurrentTimeSec(0);
    setScreenMode('waiting');
  }, [stopAudioAndLoop]);

  const handleSimulateTimeoutFast = useCallback(() => {
    setScreenMode('waiting');
    setWaitingElapsedMs(DISPLAY_INTRO_WAITING_TIMEOUT_MS);
    setShowWakeFallbackBtn(true);
  }, []);

  const remainingTimeoutSec = Math.max(
    0,
    (DISPLAY_INTRO_WAITING_TIMEOUT_MS - waitingElapsedMs) / 1000
  );

  return (
    <div className="min-h-[100dvh] w-full bg-[#05070d] text-slate-100 flex flex-col font-sans select-none">
      {/* Real HTML5 Audio Master Clock (exact uploaded MP3, zero alteration) */}
      <audio
        ref={audioRef}
        src={DISPLAY_INTRO_AUDIO_SRC}
        preload="auto"
        onCanPlayThrough={() => setAudioReady(true)}
        onError={() => {
          setAudioError(
            'Unable to load intro audio (/assets/aistudio/Super_Star_Rajini_Intro_Theme_Music_4201e944.mp3).'
          );
          setIsPlaying(false);
        }}
      />

      {/* Primary Preview Viewport */}
      <div className="relative flex-1 min-h-[360px] w-full bg-black overflow-hidden flex items-center justify-center">
        {/* 1. Waiting Screen Preview State */}
        {screenMode === 'waiting' && (
          <div className="relative w-full h-full min-h-[360px] bg-black flex flex-col items-center justify-center p-6">
            {/* Discreet Close / Exit button for future Stage 2 behavior */}
            <button
              type="button"
              onClick={handleSkipToOrb}
              className="absolute top-4 right-4 px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-xs font-mono text-slate-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              Exit
            </button>

            <div className="flex flex-col items-center gap-4 text-center max-w-sm">
              {showWakeFallbackBtn ? (
                <button
                  type="button"
                  onClick={() => void startIntroFromBeginning()}
                  className="px-6 py-3 rounded-lg border border-sky-400/60 bg-sky-500/15 hover:bg-sky-500/25 text-sky-100 font-display text-sm tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  Wake JEE JARVIS
                </button>
              ) : (
                <div className="space-y-3">
                  <p className="font-mono text-xs text-slate-400 tracking-wider uppercase">
                    Waiting for &ldquo;HEY JEE JARVIS&rdquo; ({remainingTimeoutSec.toFixed(1)}s)
                  </p>
                  <button
                    type="button"
                    onClick={() => void startIntroFromBeginning()}
                    className="px-4 py-2 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/[0.12] text-xs font-mono text-slate-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                  >
                    Simulate &ldquo;Hey JEE JARVIS&rdquo; Wake
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. Pure Reference-Matched Dot Intro Stage + End Crossfade into Orb Mockup */}
        {screenMode === 'intro' && (
          <div className="relative w-full h-full min-h-[360px] bg-black">
            <DotTitleStage visualState={visualState} />

            {/* Crossfade Preview Orb Mockup appearing smoothly during 4.90s..5.45s */}
            {visualState.orbOpacity > 0.005 && (
              <div
                style={{ opacity: visualState.orbOpacity }}
                className="absolute inset-0 bg-[#05070c] flex flex-col items-center justify-center gap-4 pointer-events-none"
              >
                <div className="w-40 h-40 rounded-full border border-sky-400/45 bg-[radial-gradient(circle_at_38%_35%,#1d4ed8_0%,#0b1f3a_62%,#050914_100%)] shadow-[0_0_55px_rgba(37,99,235,0.45)] flex items-center justify-center">
                  <div className="w-16 h-16 rounded-full border border-cyan-300/60 flex items-center justify-center">
                    <div className="w-3 h-3 rounded-full bg-cyan-100" />
                  </div>
                </div>
                <div className="font-display text-lg tracking-wide text-white">
                  JEE JARVIS <span className="text-sky-400">ONLINE</span>
                </div>
              </div>
            )}

            {/* Start / Autoplay prompt shown cleanly before playback starts */}
            {(!isPlaying && currentTimeSec === 0) || autoplayBlocked ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/55">
                <button
                  type="button"
                  onClick={() => void startIntroFromBeginning()}
                  className="px-6 py-3 rounded-lg border border-sky-400/65 bg-sky-500/20 hover:bg-sky-500/30 text-white font-display text-sm tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  {autoplayBlocked ? 'Tap to Enable Audio & Start Intro' : 'Start Display Intro Preview'}
                </button>
                <span className="font-mono text-[11px] text-slate-400">
                  Optimized Intro · {DISPLAY_INTRO_TOTAL_END_SEC.toFixed(2)}s · {audioReady ? 'MP3 Ready' : 'Preloading MP3...'}
                </span>
              </div>
            ) : null}

            {audioError && (
              <div
                role="alert"
                className="absolute bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg bg-rose-950/90 border border-rose-500/50 text-rose-100 text-xs flex items-center gap-3"
              >
                <span>{audioError}</span>
                <button
                  type="button"
                  onClick={handleSkipToOrb}
                  className="px-2.5 py-1 rounded bg-rose-500/30 hover:bg-rose-500/45 text-white font-mono text-[11px]"
                >
                  Skip to Orb
                </button>
              </div>
            )}
          </div>
        )}

        {/* 3. Preview-Only Orb Mockup End State (Production Orb Untouched) */}
        {screenMode === 'orb_mockup' && (
          <div className="w-full h-full min-h-[360px] bg-[#05070c] flex flex-col items-center justify-center gap-5 p-6 text-center">
            <div className="w-44 h-44 rounded-full border border-sky-400/45 bg-[radial-gradient(circle_at_38%_35%,#1d4ed8_0%,#0b1f3a_62%,#050914_100%)] shadow-[0_0_60px_rgba(37,99,235,0.45)] flex items-center justify-center">
              <div className="w-20 h-20 rounded-full border border-cyan-300/60 flex items-center justify-center">
                <div className="w-3.5 h-3.5 rounded-full bg-cyan-100" />
              </div>
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-xl tracking-wide text-white">
                JEE JARVIS <span className="text-sky-400">ONLINE</span>
              </h2>
              <p className="text-xs font-mono text-slate-400">
                Preview-Only Orb Mockup (Production orb &amp; Settings untouched until preview approval)
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void handleRestart()}
                className="px-4 py-2 rounded-lg border border-sky-400/50 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-mono text-sky-100 transition-colors"
              >
                Replay Intro
              </button>
              <button
                type="button"
                onClick={handleReturnToWaiting}
                className="px-4 py-2 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-xs font-mono text-slate-200 transition-colors"
              >
                Return to Waiting Screen
              </button>
            </div>
          </div>
        )}

        {/* Toggle Debug Bar Visibility */}
        <button
          type="button"
          onClick={() => setShowDebugPanel((p) => !p)}
          className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded border border-white/15 bg-black/75 hover:bg-black/95 text-[11px] font-mono text-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          {showDebugPanel ? 'Hide Preview Controls' : 'Show Preview Controls'}
        </button>
      </div>

      {/* Preview Controls & Synchronized Timeline Debugger */}
      {showDebugPanel && (
        <aside
          aria-label="Display Intro Preview Controls"
          className="border-t border-white/10 bg-[#090d16] px-4 py-3 space-y-3"
        >
          {/* Transport & Screen Mode Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void startIntroFromBeginning()}
                className="px-3 py-1.5 rounded-lg border border-sky-400/50 bg-sky-500/20 hover:bg-sky-500/30 text-xs font-mono text-sky-100 transition-colors"
              >
                Start / Replay
              </button>
              <button
                type="button"
                onClick={() => void handleTogglePlayPause()}
                disabled={screenMode !== 'intro'}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-mono text-slate-100 transition-colors"
              >
                {isPlaying ? 'Pause' : 'Resume'}
              </button>
              <button
                type="button"
                onClick={() => void handleRestart()}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/[0.12] text-xs font-mono text-slate-100 transition-colors"
              >
                Restart
              </button>
              <button
                type="button"
                onClick={handleToggleMute}
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors ${
                  isMuted
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                    : 'border-white/15 bg-white/[0.05] hover:bg-white/[0.12] text-slate-100'
                }`}
              >
                {isMuted ? 'Unmute' : 'Mute'}
              </button>
              <button
                type="button"
                onClick={handleSkipToOrb}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/[0.12] text-xs font-mono text-slate-100 transition-colors"
              >
                Skip to Orb Mockup
              </button>
              <button
                type="button"
                onClick={handleReturnToWaiting}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/[0.12] text-xs font-mono text-slate-100 transition-colors"
              >
                Return to Waiting Screen
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleSimulateTimeoutFast}
                className="px-3 py-1.5 rounded-lg border border-indigo-400/40 bg-indigo-500/15 hover:bg-indigo-500/25 text-xs font-mono text-indigo-200 transition-colors"
              >
                Test 30s Timeout Now
              </button>
              <button
                type="button"
                onClick={() => setReducedMotion((prev) => !prev)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors ${
                  reducedMotion
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/15 bg-white/[0.05] text-slate-300'
                }`}
              >
                Reduced Motion: {reducedMotion ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Interactive Timeline Scrubber + Telemetry */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
              <span>
                Clock: <strong className="text-sky-300">{currentTimeSec.toFixed(2)}s</strong> /{' '}
                {DISPLAY_INTRO_TOTAL_END_SEC.toFixed(2)}s · Phase:{' '}
                <strong className="text-white">{screenMode === 'intro' ? visualState.phase : screenMode}</strong>
              </span>
              <span>
                R1: {Math.round(visualState.row1Progress * 100)}% · R2:{' '}
                {Math.round(visualState.row2Progress * 100)}% · Glow:{' '}
                {Math.round(visualState.glowSurge * 100)}% · Sub:{' '}
                {Math.round(visualState.subtitleOpacity * 100)}% · Title Alpha:{' '}
                {Math.round(visualState.titleOpacity * 100)}%
              </span>
            </div>

            <input
              type="range"
              aria-label="Intro audio timeline scrubber"
              min={0}
              max={DISPLAY_INTRO_TOTAL_END_SEC}
              step={0.05}
              value={Math.min(DISPLAY_INTRO_TOTAL_END_SEC, currentTimeSec)}
              onChange={(e) => handleSeekTo(parseFloat(e.target.value))}
              className="w-full accent-sky-400 cursor-pointer"
            />
          </div>

          {/* Clickable Timeline Event Markers */}
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {DISPLAY_INTRO_TIMELINE.map((ev) => {
              const isActive =
                screenMode === 'intro' &&
                currentTimeSec >= ev.startSec &&
                currentTimeSec <= ev.endSec;
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => handleSeekTo(ev.startSec)}
                  title={`${ev.audioCue} -> ${ev.visualAction}`}
                  className={`px-2 py-1 rounded border text-[10.5px] font-mono transition-colors ${
                    isActive
                      ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                      : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-slate-400'
                  }`}
                >
                  {ev.startSec.toFixed(2)}s {ev.label}
                </button>
              );
            })}
          </div>
        </aside>
      )}
    </div>
  );
};
