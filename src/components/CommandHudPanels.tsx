import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { JarvisBrandLogo } from './JarvisBrandLogo';
import type {
  BackendConnectionState,
  HudIntensity,
  LanguageMode,
  VoiceInputMode,
  VoiceMode,
  VoiceState,
} from '../types';

interface BootSequenceOverlayProps {
  onComplete: () => void;
}

export const BootSequenceOverlay: React.FC<BootSequenceOverlayProps> = ({ onComplete }) => {
  const [stage, setStage] = useState<number>(0);

  useEffect(() => {
    const t1 = window.setTimeout(() => setStage(1), 260);
    const t2 = window.setTimeout(() => setStage(2), 540);
    const t3 = window.setTimeout(() => setStage(3), 850);
    const done = window.setTimeout(() => onComplete(), 1250);

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        onComplete();
      }
    };
    window.addEventListener('keydown', handleKey);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(done);
      window.removeEventListener('keydown', handleKey);
    };
  }, [onComplete]);

  return (
    <div
      onClick={onComplete}
      role="status"
      aria-label="JEE JARVIS initialization sequence. Click or press Escape to skip."
      className="fixed inset-0 z-50 bg-slate-50/95 dark:bg-[#03060d]/95 backdrop-blur-md flex flex-col items-center justify-center p-6 cursor-pointer select-none animate-fade-in"
    >
      <div className="w-full max-w-sm border border-slate-200 dark:border-cyan-500/25 bg-white/95 dark:bg-[#070d19]/90 rounded-2xl p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/[0.08] pb-3">
          <div className="flex items-center gap-2.5">
            <JarvisBrandLogo
              alt="JEE JARVIS Emblem"
              className="w-9 h-9 rounded-xl object-contain p-0.5 border border-sky-400/45 dark:border-cyan-400/45 shrink-0"
            />
            <span className="font-['Chakra_Petch'] text-sm font-semibold tracking-[0.24em] text-slate-900 dark:text-white">
              JEE JARVIS
            </span>
          </div>
          <span className="font-mono text-[10px] tracking-[0.18em] text-sky-600 dark:text-cyan-400">
            BOOT
          </span>
        </div>

        <div className="space-y-2 font-mono text-[11px] tracking-wider">
          <div className="flex items-center justify-between text-slate-700 dark:text-slate-300">
            <span>VOICE PIPELINE</span>
            <span className="text-emerald-600 dark:text-emerald-400">READY</span>
          </div>
          <div className={`flex items-center justify-between transition-opacity duration-200 ${stage >= 1 ? 'opacity-100 text-slate-700 dark:text-slate-300' : 'opacity-40 text-slate-400 dark:text-slate-500'}`}>
            <span>AI CORE ROUTER</span>
            <span className={stage >= 1 ? 'text-sky-600 dark:text-cyan-300' : 'text-slate-400 dark:text-slate-500'}>
              {stage >= 1 ? 'ACTIVE' : 'SYNCING'}
            </span>
          </div>
          <div className={`flex items-center justify-between transition-opacity duration-200 ${stage >= 2 ? 'opacity-100 text-slate-700 dark:text-slate-300' : 'opacity-40 text-slate-400 dark:text-slate-500'}`}>
            <span>INTELLIGENCE CORE</span>
            <span className={stage >= 2 ? 'text-sky-600 dark:text-cyan-300' : 'text-slate-400 dark:text-slate-500'}>
              {stage >= 2 ? 'LOADED' : 'STANDBY'}
            </span>
          </div>
          <div className={`flex items-center justify-between transition-opacity duration-200 ${stage >= 3 ? 'opacity-100 text-slate-900 dark:text-white' : 'opacity-40 text-slate-400 dark:text-slate-500'}`}>
            <span>COMMAND INTERFACE</span>
            <span className={stage >= 3 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}>
              {stage >= 3 ? 'ONLINE' : 'INIT'}
            </span>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-between text-[10px] font-mono text-slate-500">
          <span>VOICE · REASONING · TOOLS</span>
          <span className="text-sky-600 dark:text-cyan-400/80">TAP TO SKIP</span>
        </div>
      </div>
    </div>
  );
};

interface LeftHudMonitorProps {
  connectionState: BackendConnectionState;
  aiConnected: boolean | null;
  voiceServiceAvailable: boolean | null;
  isMuted: boolean;
  voiceInputMode: VoiceInputMode;
  classroomMode: boolean;
  hudIntensity: HudIntensity;
  onRetryConnection: () => void;
}

export const LeftHudMonitor: React.FC<LeftHudMonitorProps> = ({
  connectionState,
  aiConnected,
  voiceServiceAvailable,
  isMuted,
  voiceInputMode,
  classroomMode,
  hudIntensity,
  onRetryConnection,
}) => {
  if (hudIntensity === 'minimal') return null;

  const systemLabel =
    connectionState === 'online'
      ? 'ONLINE'
      : connectionState === 'connecting'
      ? 'CONNECTING'
      : 'OFFLINE';
  const systemTone =
    connectionState === 'online'
      ? 'text-emerald-600 dark:text-emerald-400'
      : connectionState === 'connecting'
      ? 'text-amber-600 dark:text-amber-300'
      : 'text-rose-600 dark:text-rose-400';

  const voiceStatus = isMuted
    ? 'MUTED'
    : voiceServiceAvailable === true
    ? 'STUDIO TTS'
    : voiceServiceAvailable === false
    ? 'FALLBACK'
    : 'READY';

  const aiStatus =
    connectionState === 'offline'
      ? 'OFFLINE'
      : aiConnected === true
      ? 'CONNECTED'
      : aiConnected === false
      ? 'STANDBY'
      : 'SYNCING';

  return (
    <aside
      aria-label="System Telemetry Monitor"
      className="hidden lg:flex flex-col justify-center w-44 xl:w-48 shrink-0 pointer-events-auto"
    >
      <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-white/70 dark:bg-[#08101e]/75 backdrop-blur-md p-3.5 space-y-3 shadow-sm">
        <div className="border-b border-slate-200/80 dark:border-white/[0.08] pb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] tracking-[0.18em] text-slate-500 dark:text-slate-400">
            CORE MONITOR
          </span>
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              connectionState === 'online'
                ? 'bg-emerald-400'
                : connectionState === 'connecting'
                ? 'bg-amber-400'
                : 'bg-rose-400'
            }`}
          />
        </div>

        <dl className="space-y-2.5 font-mono text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500 dark:text-slate-400">SYSTEM</dt>
            <dd className={`font-medium ${systemTone}`}>{systemLabel}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500 dark:text-slate-400">AI</dt>
            <dd
              className={
                aiConnected
                  ? 'text-sky-700 dark:text-cyan-300 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }
            >
              {aiStatus}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500 dark:text-slate-400">VOICE</dt>
            <dd className={isMuted ? 'text-amber-600 dark:text-amber-300' : 'text-slate-800 dark:text-slate-200'}>
              {voiceStatus}
            </dd>
          </div>
          {hudIntensity === 'full' && (
            <>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-white/[0.06]">
                <dt className="text-slate-500 dark:text-slate-400">CAPTURE</dt>
                <dd className="text-slate-800 dark:text-slate-200">
                  {voiceInputMode === 'push_to_talk'
                    ? 'PTT HOLD'
                    : voiceInputMode === 'wake_word'
                    ? 'WAKE'
                    : 'TAP'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">NOISE GATE</dt>
                <dd className={classroomMode ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-300'}>
                  {classroomMode ? 'CLASSROOM' : 'STANDARD'}
                </dd>
              </div>
            </>
          )}
        </dl>

        {connectionState === 'offline' && (
          <button
            type="button"
            onClick={onRetryConnection}
            className="w-full min-h-[34px] rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-200 font-mono text-[10px] tracking-wider flex items-center justify-center gap-1.5 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            RETRY LINK
          </button>
        )}
      </div>
    </aside>
  );
};

interface RightHudMonitorProps {
  voiceMode: VoiceMode;
  languageMode: LanguageMode;
  voiceState: VoiceState;
  lastLatencyMs: number | null;
  turnCount: number;
  activeProviderName?: string | null;
  hudIntensity: HudIntensity;
}

export const RightHudMonitor: React.FC<RightHudMonitorProps> = ({
  voiceMode,
  languageMode,
  voiceState,
  lastLatencyMs,
  turnCount,
  activeProviderName,
  hudIntensity,
}) => {
  if (hudIntensity === 'minimal') return null;

  const isMicActive =
    voiceState === 'listening' ||
    voiceState === 'starting' ||
    voiceState === 'speechDetected' ||
    voiceState === 'endpointPending';

  const micLabel =
    voiceState === 'error'
      ? 'CHECK MIC'
      : voiceState === 'speechDetected'
      ? 'LOCKED'
      : isMicActive
      ? 'ACTIVE'
      : 'READY';

  const micTone =
    voiceState === 'error'
      ? 'text-rose-600 dark:text-rose-400'
      : voiceState === 'speechDetected'
      ? 'text-emerald-600 dark:text-emerald-400'
      : isMicActive
      ? 'text-sky-700 dark:text-cyan-300'
      : 'text-slate-800 dark:text-slate-200';

  const modeLabel = voiceMode.replace('_', ' ').toUpperCase();
  const langLabel = languageMode.toUpperCase();

  return (
    <aside
      aria-label="Session Telemetry Monitor"
      className="hidden lg:flex flex-col justify-center w-44 xl:w-48 shrink-0 pointer-events-auto"
    >
      <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-white/70 dark:bg-[#08101e]/75 backdrop-blur-md p-3.5 space-y-3 shadow-sm">
        <div className="border-b border-slate-200/80 dark:border-white/[0.08] pb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] tracking-[0.18em] text-slate-500 dark:text-slate-400">
            SESSION TELEMETRY
          </span>
        </div>

        <dl className="space-y-2.5 font-mono text-[11px] tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500 dark:text-slate-400">MODE</dt>
            <dd className="text-sky-700 dark:text-cyan-300 font-medium truncate">{modeLabel}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500 dark:text-slate-400">LANGUAGE</dt>
            <dd className="text-slate-800 dark:text-slate-200">{langLabel}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500 dark:text-slate-400">MIC</dt>
            <dd className={`font-medium ${micTone}`}>{micLabel}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500 dark:text-slate-400">LATENCY</dt>
            <dd className="text-slate-800 dark:text-slate-200">
              {lastLatencyMs !== null ? `${lastLatencyMs} ms` : '-- ms'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-slate-500 dark:text-slate-400">TURNS</dt>
            <dd className="text-slate-800 dark:text-slate-200">{turnCount}</dd>
          </div>
          {hudIntensity === 'full' && activeProviderName && (
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-white/[0.06]">
              <dt className="text-slate-500 dark:text-slate-400">ENGINE</dt>
              <dd className="text-slate-700 dark:text-slate-300 truncate max-w-[92px]">
                {activeProviderName}
              </dd>
            </div>
          )}
        </dl>
      </div>
    </aside>
  );
};
