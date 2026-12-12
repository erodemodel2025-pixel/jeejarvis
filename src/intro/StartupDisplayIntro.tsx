import React, { useCallback, useEffect, useRef, useState } from 'react';
import jarvisGuardianLogo from '../assets/images/jarvis_guardian_logo.png';

export type StartupIntroStage = 'initializing' | 'ready' | 'fading';

interface StartupDisplayIntroProps {
  isMuted?: boolean;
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
    // Recover gracefully without trapping startup UI
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          className="fixed inset-0 z-[100] w-full h-[100dvh] bg-[#030712] flex flex-col items-center justify-center gap-4 p-6 select-none"
          role="dialog"
          aria-modal="true"
          aria-label="JEE JARVIS Startup Recovery"
        >
          <p className="text-xs font-mono text-slate-400 text-center">
            Startup animation skipped.
          </p>
          <button
            type="button"
            onClick={this.props.onRecover}
            className="min-h-[42px] px-5 py-2.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs font-mono text-cyan-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            Continue to JEE JARVIS
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const StartupDisplayIntroInner: React.FC<StartupDisplayIntroProps> = ({
  reducedMotion = false,
  onComplete,
}) => {
  const [stage, setStage] = useState<StartupIntroStage>('initializing');
  const [progress, setProgress] = useState<number>(reducedMotion ? 100 : 12);
  const finishedRef = useRef<boolean>(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const finishIntro = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onCompleteRef.current?.();
  }, []);

  useEffect(() => {
    const readyMs = reducedMotion ? 120 : 850;
    const fadeMs = reducedMotion ? 220 : 1550;
    const doneMs = reducedMotion ? 320 : 1820;

    const pTimer = window.setTimeout(() => setProgress(62), reducedMotion ? 40 : 280);
    const readyTimer = window.setTimeout(() => {
      setStage('ready');
      setProgress(100);
    }, readyMs);
    const fadeTimer = window.setTimeout(() => {
      setStage('fading');
    }, fadeMs);
    const doneTimer = window.setTimeout(() => {
      finishIntro();
    }, doneMs);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        finishIntro();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(pTimer);
      clearTimeout(readyTimer);
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [finishIntro, reducedMotion]);

  const greetingText =
    stage === 'initializing'
      ? 'Initializing JEE JARVIS...'
      : 'Your intelligent assistant is ready.';

  return (
    <div
      onClick={finishIntro}
      role="dialog"
      aria-modal="true"
      aria-label="JEE JARVIS Startup Introduction"
      className={`fixed inset-0 z-[100] w-full h-[100dvh] bg-[#030712] text-slate-100 flex flex-col items-center justify-center p-6 overflow-hidden select-none cursor-pointer transition-all duration-300 ${
        stage === 'fading' ? 'opacity-0 scale-[1.015] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle Blue & Cyan Ambient Lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(14,165,233,0.20)_0%,rgba(29,78,216,0.10)_32%,rgba(3,7,18,0)_68%)]"
      />

      {/* Instant Skip Button */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          finishIntro();
        }}
        className="absolute top-4 right-4 z-20 min-h-[42px] px-4 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.12] text-xs font-mono text-slate-300 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        Skip
      </button>

      <div className="relative z-10 w-full max-w-md flex flex-col items-center text-center gap-6">
        {/* Glowing Futuristic AI Orb + Guardian Emblem */}
        <div className="relative w-36 h-36 sm:w-44 sm:h-44 flex items-center justify-center">
          {!reducedMotion && (
            <>
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-full border border-cyan-400/35 animate-[spin_10s_linear_infinite] shadow-[0_0_50px_rgba(34,211,238,0.22)]"
              />
              <div
                aria-hidden="true"
                className="absolute inset-3 rounded-full border border-blue-400/30 border-dashed animate-[spin_14s_linear_infinite_reverse]"
              />
            </>
          )}
          <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-[radial-gradient(circle_at_35%_30%,rgba(56,189,248,0.35),rgba(15,23,42,0.92)_72%)] border border-cyan-300/45 shadow-[0_0_42px_rgba(56,189,248,0.38)] flex items-center justify-center overflow-hidden">
            <img
              src={jarvisGuardianLogo}
              alt="JEE JARVIS Emblem"
              referrerPolicy="no-referrer"
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover"
            />
          </div>
        </div>

        {/* Official Brand Title & Subtitle */}
        <div className="space-y-2">
          <h1 className="font-brand text-3xl sm:text-4xl font-bold tracking-[0.22em] text-white">
            JEE JARVIS
          </h1>
          <p className="font-mono text-[11px] sm:text-xs tracking-[0.24em] text-cyan-300/90 uppercase">
            THE INTELLIGENT PERSONAL AI ASSISTANT
          </p>
        </div>

        {/* Dynamic Initialization Sequence */}
        <div className="w-full max-w-xs space-y-2.5">
          <p
            aria-live="polite"
            className={`text-sm font-medium transition-colors duration-200 ${
              stage === 'ready' ? 'text-cyan-200' : 'text-slate-300'
            }`}
          >
            {greetingText}
          </p>

          <div className="w-full h-1 rounded-full bg-slate-800/90 overflow-hidden">
            <div
              style={{ width: `${progress}%` }}
              className="h-full bg-gradient-to-r from-blue-500 via-cyan-400 to-sky-300 transition-all duration-500 ease-out"
            />
          </div>

          <div className="flex items-center justify-center gap-2 text-[11px] font-mono text-slate-500 tabular-nums">
            <span>{stage === 'initializing' ? 'Core Sync' : 'Systems Ready'}</span>
            <span aria-hidden="true">·</span>
            <span>Tap anywhere to enter</span>
          </div>
        </div>
      </div>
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
