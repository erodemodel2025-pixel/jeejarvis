import React, { useCallback, useEffect, useState } from 'react';
import { X, Play, Database, ShieldAlert, CheckCircle2, XCircle, RefreshCw, RotateCcw } from 'lucide-react';
import type { VoiceDiagnosticsTelemetry } from '../types';
import { voiceController } from '../services/voiceController';

interface DevTestResult {
  id: string;
  name: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
  error?: string;
}

import { speechRecognitionService } from '../services/speechRecognitionService';

export interface ClientDiagnosticsSnapshot {
  voiceState: string;
  voiceId: string;
  isMuted: boolean;
  lastRequest?: string;
  lastResponseStatus?: string;
  backendStatus: 'online' | 'degraded' | 'offline';
  clientErrors: string[];
}

interface DeveloperTestDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  diagnostics?: ClientDiagnosticsSnapshot;
}

const TEST_SUITES = [
  { id: 'all', label: 'Run All Server & Pipeline Tests' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'groq', label: 'Groq LPU' },
  { id: 'cerebras', label: 'Cerebras Cloud' },
  { id: 'claude', label: 'Anthropic Claude' },
  { id: 'grok', label: 'xAI Grok' },
  { id: 'gpt', label: 'OpenAI GPT' },
  { id: 'web_retrieval', label: 'Web Retrieval' },
  { id: 'source_verification', label: 'Source Verification' },
  { id: 'database', label: 'Database R/W' },
  { id: 'fish_tts', label: 'Fish Audio TTS' },
  { id: 'fallback_gemini_unavailable', label: 'Failover: Gemini Off' },
  { id: 'fallback_gpt_unavailable', label: 'Failover: GPT Off' },
  { id: 'fallback_web_failure', label: 'Failover: Web Off' },
];

export const DeveloperTestDrawer: React.FC<DeveloperTestDrawerProps> = ({ isOpen, onClose, diagnostics }) => {
  const [authorized, setAuthorized] = useState<boolean>(false);
  const [micPermission, setMicPermission] = useState<string>('checking');
  const [voiceTelemetry, setVoiceTelemetry] = useState<VoiceDiagnosticsTelemetry | null>(null);
  const [healthData, setHealthData] = useState<any>(null);
  const [diagReport, setDiagReport] = useState<any>(null);
  const [authToken, setAuthToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem('jarvis_dev_token') || '';
    } catch {
      return '';
    }
  });
  const [authError, setAuthError] = useState<string | null>(null);
  const [statusData, setStatusData] = useState<any>(null);
  const [results, setResults] = useState<DevTestResult[]>([]);
  const [runningSuite, setRunningSuite] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);

  const appendLog = useCallback((line: string) => {
    const ts = new Date().toLocaleTimeString('en-US', { hour12: false });
    setLogs((prev) => [`[${ts}] ${line}`, ...prev].slice(0, 30));
  }, []);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken.trim()) {
      h.Authorization = `Bearer ${authToken.trim()}`;
    }
    return h;
  }, [authToken]);

  const fetchDevStatus = useCallback(async () => {
    speechRecognitionService.checkMicrophonePermission().then(setMicPermission).catch(() => setMicPermission('unknown'));
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setHealthData(d))
      .catch(() => setHealthData(null));
    fetch('/api/diagnostics')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setDiagReport(d))
      .catch(() => setDiagReport(null));

    try {
      const res = await fetch('/api/dev/status', { headers: authHeaders() });
      if (res.status === 403) {
        setAuthorized(false);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setAuthorized(true);
        setAuthError(null);
        setStatusData(data);
      }
    } catch (err: any) {
      appendLog(`Status error: ${err?.message || 'failed'}`);
    }
  }, [authHeaders, appendLog]);

  useEffect(() => {
    if (!isOpen) return;
    fetchDevStatus();
    const unsubTelemetry = voiceController.subscribeTelemetry((snap) => {
      setVoiceTelemetry(snap);
    });
    return () => unsubTelemetry();
  }, [isOpen, fetchDevStatus]);

  const handleAuthenticate = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await fetch('/api/dev/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: authToken }),
      });
      const data = await res.json();
      if (data.authorized) {
        try {
          sessionStorage.setItem('jarvis_dev_token', authToken);
        } catch {
          // ignore
        }
        setAuthorized(true);
        fetchDevStatus();
      } else {
        setAuthError(data.error || 'Invalid developer token.');
      }
    } catch {
      setAuthError('Unable to reach developer auth endpoint.');
    }
  };

  const runClientSpeechCheck = (): DevTestResult => {
    const t0 = Date.now();
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const hasSynth = typeof window !== 'undefined' && 'speechSynthesis' in window;
    const ok = Boolean(SpeechRec);
    return {
      id: 'speech_recognition',
      name: 'Browser Speech Recognition & Audio Fallback',
      ok,
      latencyMs: Date.now() - t0,
      detail: ok
        ? `Web Speech API active; SpeechSynthesis fallback ${hasSynth ? 'available' : 'unavailable'}.`
        : 'SpeechRecognition interface unavailable in this browser runtime.',
      error: ok ? undefined : 'SpeechRecognition API not supported here',
    };
  };

  const handleRunSuite = async (suiteId: string) => {
    setRunningSuite(suiteId);
    appendLog(`Starting diagnostic suite: ${suiteId}`);
    try {
      const res = await fetch('/api/dev/test', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ suite: suiteId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        appendLog(`Suite failed (${res.status}): ${err?.error || 'Unauthorized'}`);
        return;
      }
      const data = await res.json();
      const serverResults: DevTestResult[] = Array.isArray(data.results) ? data.results : [];
      const merged = suiteId === 'all' ? [runClientSpeechCheck(), ...serverResults] : serverResults;

      if (suiteId === 'all') {
        setResults(merged);
      } else {
        setResults((prev) => {
          const map = new Map(prev.map((r) => [r.id, r]));
          for (const r of merged) map.set(r.id, r);
          return Array.from(map.values());
        });
      }

      if (data.database) {
        setStatusData((prev: any) => (prev ? { ...prev, database: data.database } : prev));
      }
      const passCount = merged.filter((r) => r.ok).length;
      appendLog(`Completed ${suiteId}: ${passCount}/${merged.length} passed.`);
    } catch (err: any) {
      appendLog(`Suite exception: ${err?.message || 'Network error'}`);
    } finally {
      setRunningSuite(null);
    }
  };

  const handleBackupDb = async () => {
    try {
      const res = await fetch('/api/dev/db/backup', { method: 'POST', headers: authHeaders() });
      const data = await res.json();
      if (res.ok) {
        appendLog(`Database snapshot created: ${data.backupPath}`);
      } else {
        appendLog(`Backup failed: ${data.error || res.status}`);
      }
    } catch (err: any) {
      appendLog(`Backup error: ${err?.message}`);
    }
  };

  const handleInvalidateCache = async () => {
    try {
      const res = await fetch('/api/dev/db/invalidate', { method: 'POST', headers: authHeaders() });
      const data = await res.json();
      if (res.ok) {
        appendLog(`Invalidated ${data.invalidated} cached knowledge entries.`);
        fetchDevStatus();
      }
    } catch (err: any) {
      appendLog(`Invalidate error: ${err?.message}`);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-xl bg-[#070b16] border border-cyan-500/30 p-5 text-xs font-mono text-slate-200 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-cyan-400" />
            <span className="font-bold tracking-widest text-white uppercase">Developer Diagnostics & Voice Telemetry</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => voiceController.forceReset('dev_drawer_reset')}
              className="px-2.5 py-1 rounded bg-rose-950/40 border border-rose-500/40 text-rose-300 hover:text-white flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Force Voice Reset</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-white px-2 py-1"
              aria-label="Close Developer Mode"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Voice Pipeline Telemetry (Developer Only) */}
        <div className="bg-[#040711] border border-slate-800 rounded p-3 space-y-2.5 text-[11px]">
          <div className="text-cyan-400 font-semibold tracking-wider uppercase">Live Voice Pipeline Telemetry</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <span className="text-slate-500 block">MIC PERMISSION</span>
              <span className="text-slate-100">{voiceTelemetry?.micPermission || micPermission}</span>
            </div>
            <div>
              <span className="text-slate-500 block">AUDIO INPUT / TRACKS</span>
              <span className={voiceTelemetry?.audioInputActive ? 'text-emerald-400' : 'text-slate-300'}>
                {voiceTelemetry?.audioInputActive ? 'ACTIVE' : 'CLOSED'} · {voiceTelemetry?.activeTrackCount ?? 0} track(s)
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">VOICE / VAD STATE</span>
              <span className="text-cyan-300">
                {voiceTelemetry?.voiceState || diagnostics?.voiceState || 'idle'} ({voiceTelemetry?.vadState || 'idle'})
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">MODE / CLASSROOM</span>
              <span className="text-slate-200">
                {voiceTelemetry?.inputMode || 'push_to_talk'} · {voiceTelemetry?.classroomMode ? 'CLASSROOM' : 'NORMAL'}
              </span>
            </div>

            <div>
              <span className="text-slate-500 block">AUDIO LEVEL / NOISE FLOOR</span>
              <span className="text-slate-200">
                {(voiceTelemetry?.audioLevel ?? 0).toFixed(3)} / {(voiceTelemetry?.noiseFloor ?? 0).toFixed(3)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">SPEECH DETECTED</span>
              <span className={voiceTelemetry?.speechDetected ? 'text-emerald-400' : 'text-slate-400'}>
                {voiceTelemetry?.speechDetected ? 'TRUE' : 'FALSE'} (band {(voiceTelemetry?.vocalBandEnergy ?? 0).toFixed(2)})
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">LISTEN / ENDPOINT / SILENCE</span>
              <span className="text-slate-200">
                {voiceTelemetry?.listeningDurationMs ?? 0}ms / {voiceTelemetry?.endpointRemainingMs ?? 0}ms / {voiceTelemetry?.silenceThresholdMs ?? 1200}ms
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">CONFIDENCE / TTS</span>
              <span className="text-slate-200">
                {voiceTelemetry?.transcriptConfidence ?? 'n/a'} · {diagnostics?.isMuted ? 'muted' : 'active'}
              </span>
            </div>
          </div>

          {voiceTelemetry?.debugEvents && voiceTelemetry.debugEvents.length > 0 && (
            <div className="border-t border-slate-800/80 pt-2">
              <div className="text-slate-500 mb-1">VOICE LIFECYCLE EVENTS:</div>
              <div className="max-h-24 overflow-y-auto space-y-0.5 text-[10px] text-slate-300">
                {voiceTelemetry.debugEvents.slice(0, 14).map((ev, idx) => (
                  <div key={idx}>{ev}</div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Always-Visible Client Runtime Diagnostics (zero API keys exposed) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#040711] border border-slate-800 rounded p-3 text-[11px]">
          <div>
            <span className="text-slate-500 block">SPEECH REC API</span>
            <span className="text-slate-200">
              {speechRecognitionService.isSupported() ? 'Supported' : 'Unsupported'}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">BACKEND / API STATUS</span>
            <span className={healthData?.status === 'online' ? 'text-emerald-400' : 'text-amber-400'}>
              {healthData?.status || diagnostics?.backendStatus || 'unknown'} · Gemini:{healthData?.providers?.gemini || '?'}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">LAST RESPONSE STATUS</span>
            <span className="text-slate-200 truncate block">{diagnostics?.lastResponseStatus || 'None yet'}</span>
          </div>
          <div>
            <span className="text-slate-500 block">LAST REQUEST</span>
            <span className="text-slate-200 truncate block">{diagnostics?.lastRequest || 'None yet'}</span>
          </div>
          {diagReport?.modelRouter?.config && (
            <>
              <div>
                <span className="text-slate-500 block">PRIMARY / FALLBACK MODEL</span>
                <span className="text-cyan-300 truncate block">
                  {diagReport.modelRouter.config.primaryGeminiModel} → {diagReport.modelRouter.config.fallbackGeminiModel}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">FREE-ONLY GUARD</span>
                <span className={diagReport.modelRouter.config.freeOnlyMode ? 'text-emerald-400' : 'text-amber-400'}>
                  {diagReport.modelRouter.config.freeOnlyMode ? 'ENFORCED' : 'RELAXED'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">DAILY REQUEST BUDGET</span>
                <span className="text-slate-200">
                  {diagReport.usageSummary?.budget?.geminiRequestsToday ?? 0} / {diagReport.usageSummary?.budget?.dailyRequestBudget ?? 0}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">DAILY TOKEN ESTIMATE</span>
                <span className="text-slate-200">
                  {diagReport.usageSummary?.budget?.geminiTokensToday ?? 0} / {diagReport.usageSummary?.budget?.dailyTokenBudget ?? 0}
                </span>
              </div>
            </>
          )}
          {diagnostics?.clientErrors && diagnostics.clientErrors.length > 0 && (
            <div className="col-span-2 sm:col-span-4 border-t border-slate-800/70 pt-2 text-rose-400 space-y-0.5">
              <div>RECENT CLIENT LOGS:</div>
              {diagnostics.clientErrors.slice(0, 3).map((e, i) => (
                <div key={i} className="truncate">{e}</div>
              ))}
            </div>
          )}
        </div>

        {!authorized ? (
          <form onSubmit={handleAuthenticate} className="space-y-3 py-2">
            <p className="text-slate-300">
              Server diagnostics & test suites require DEV_ADMIN_TOKEN in this environment:
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={authToken}
                onChange={(e) => setAuthToken(e.target.value)}
                placeholder="DEV_ADMIN_TOKEN"
                className="flex-1 bg-[#04060d] border border-slate-700 rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded bg-cyan-600/30 border border-cyan-500/50 text-cyan-200 hover:bg-cyan-600/40"
              >
                Unlock
              </button>
            </div>
            {authError && <p className="text-rose-400">{authError}</p>}
          </form>
        ) : (
          <div className="space-y-4">
            {statusData && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-[#040711] border border-slate-800 rounded p-3 text-[11px]">
                <div>
                  <span className="text-slate-500 block">GEMINI MODEL</span>
                  <span className="text-cyan-300 truncate block">{statusData.models?.gemini}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">GROQ MODEL</span>
                  <span className="text-cyan-300 truncate block">{statusData.models?.groq}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">CEREBRAS MODEL</span>
                  <span className="text-cyan-300 truncate block">{statusData.models?.cerebras}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">OPENAI MODEL</span>
                  <span className="text-cyan-300 truncate block">{statusData.models?.openai}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">CLAUDE MODEL</span>
                  <span className="text-cyan-300 truncate block">{statusData.models?.claude || 'claude-3-5-haiku-latest'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">GROK MODEL</span>
                  <span className="text-cyan-300 truncate block">{statusData.models?.grok || 'grok-3-mini'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">VERIFIED FACTS DB</span>
                  <span className="text-slate-200">
                    {statusData.database?.verifiedKnowledgeCount ?? 0} entries / {statusData.database?.sourcesCount ?? 0} sources
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">USER MEMORY</span>
                  <span className="text-slate-200">{statusData.database?.userMemoryCount ?? 0} saved facts</span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {TEST_SUITES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  disabled={runningSuite !== null}
                  onClick={() => handleRunSuite(s.id)}
                  className="px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-cyan-500/30 text-cyan-200 flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Play className="w-3 h-3" />
                  <span>{runningSuite === s.id ? 'Running...' : s.label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={handleBackupDb}
                className="px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1.5"
              >
                <Database className="w-3 h-3" />
                <span>Backup DB</span>
              </button>
              <button
                type="button"
                onClick={handleInvalidateCache}
                className="px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Invalidate Cache</span>
              </button>
            </div>

            {results.length > 0 && (
              <div className="space-y-1.5">
                {results.map((r) => (
                  <div
                    key={r.id}
                    className={`p-2.5 rounded border ${
                      r.ok ? 'bg-emerald-950/20 border-emerald-500/30' : 'bg-rose-950/25 border-rose-500/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-white">
                        {r.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className="w-3.5 h-3.5 text-rose-400" />}
                        {r.name}
                      </span>
                      <span className="text-slate-400">{r.latencyMs}ms</span>
                    </div>
                    <p className="text-slate-300 mt-1 break-words">{r.detail}</p>
                    {r.error && <p className="text-rose-400 mt-0.5 break-words">Error: {r.error}</p>}
                  </div>
                ))}
              </div>
            )}

            {logs.length > 0 && (
              <div className="bg-[#03050c] border border-slate-800 rounded p-2.5 max-h-28 overflow-y-auto text-[11px] text-slate-400 space-y-0.5">
                {logs.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
