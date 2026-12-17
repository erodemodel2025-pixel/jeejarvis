import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Compass,
  FolderKanban,
  ImagePlus,
  Mic,
  Minimize2,
  Monitor,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { getScopedAuthHeaders } from '../services/gmailAuthService';
import type {
  ProjectWorkspaceRecord,
  UniversalCommandResult,
  VisualInspectionReport,
  WidgetId,
} from '../types';

export type FloatingOrbState =
  | 'idle'
  | 'listening'
  | 'understanding'
  | 'thinking'
  | 'researching'
  | 'working'
  | 'waiting_for_permission'
  | 'speaking'
  | 'completed'
  | 'error'
  | 'offline';

interface EverywhereFloatingAssistantProps {
  visible: boolean;
  onToggleVisible: (next: boolean) => void;
  sessionId: string;
  orbState: FloatingOrbState;
  activeProjectId: string | null;
  onChangeActiveProject: (projectId: string | null) => void;
  onOpenWidget: (id: WidgetId) => void;
  onTriggerMic: () => void;
}

const ORB_POS_STORAGE_KEY = 'jee_jarvis_everywhere_pos_v1';

const STATE_RING_STYLES: Record<FloatingOrbState, string> = {
  idle: 'border-cyan-400/70 bg-gradient-to-br from-sky-500/90 to-indigo-600/90 shadow-[0_0_24px_rgba(34,211,238,0.45)]',
  listening: 'border-emerald-400 bg-gradient-to-br from-emerald-500 to-teal-600 shadow-[0_0_28px_rgba(16,185,129,0.75)] animate-pulse',
  understanding: 'border-sky-300 bg-gradient-to-br from-sky-500 to-cyan-600 shadow-[0_0_24px_rgba(56,189,248,0.65)]',
  thinking: 'border-indigo-300 bg-gradient-to-br from-indigo-500 to-violet-600 shadow-[0_0_24px_rgba(129,140,248,0.65)]',
  researching: 'border-cyan-300 bg-gradient-to-br from-cyan-500 to-blue-600 shadow-[0_0_26px_rgba(6,182,212,0.7)]',
  working: 'border-blue-300 bg-gradient-to-br from-blue-600 to-indigo-700 shadow-[0_0_26px_rgba(37,99,235,0.7)]',
  waiting_for_permission: 'border-amber-400 bg-gradient-to-br from-amber-500 to-orange-600 shadow-[0_0_26px_rgba(245,158,11,0.7)]',
  speaking: 'border-violet-300 bg-gradient-to-br from-cyan-400 to-violet-600 shadow-[0_0_28px_rgba(167,139,250,0.75)]',
  completed: 'border-emerald-400 bg-gradient-to-br from-emerald-500 to-cyan-600 shadow-[0_0_22px_rgba(16,185,129,0.6)]',
  error: 'border-rose-400 bg-gradient-to-br from-rose-600 to-red-700 shadow-[0_0_22px_rgba(244,63,94,0.65)]',
  offline: 'border-slate-400 bg-slate-700 shadow-lg',
};

export const EverywhereFloatingAssistant: React.FC<EverywhereFloatingAssistantProps> = ({
  visible,
  onToggleVisible,
  sessionId,
  orbState,
  activeProjectId,
  onChangeActiveProject,
  onOpenWidget,
  onTriggerMic,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [commandInput, setCommandInput] = useState('');
  const [localState, setLocalState] = useState<FloatingOrbState | null>(null);
  const [projects, setProjects] = useState<ProjectWorkspaceRecord[]>([]);
  const [lastResult, setLastResult] = useState<UniversalCommandResult | null>(null);
  const [visualReport, setVisualReport] = useState<VisualInspectionReport | null>(null);
  const [showTrace, setShowTrace] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{ base64: string; mimeType: string; source: 'upload' | 'screen_capture' } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    try {
      const raw = localStorage.getItem(ORB_POS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
          return parsed;
        }
      }
    } catch {
      // fallback default
    }
    if (typeof window !== 'undefined') {
      return { x: Math.max(20, window.innerWidth - 78), y: Math.max(80, window.innerHeight - 150) };
    }
    return { x: 24, y: 200 };
  });

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const clampPos = useCallback((x: number, y: number) => {
    if (typeof window === 'undefined') return { x, y };
    return {
      x: Math.max(12, Math.min(window.innerWidth - 68, x)),
      y: Math.max(64, Math.min(window.innerHeight - 76, y)),
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.altKey && e.key.toLowerCase() === 'j') || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'j')) {
        e.preventDefault();
        if (!visible) onToggleVisible(true);
        setExpanded((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, onToggleVisible]);

  useEffect(() => {
    if (!expanded) return;
    fetch('/api/projects', { headers: getScopedAuthHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.projects)) setProjects(data.projects);
      })
      .catch(() => null);
  }, [expanded]);

  const handlePointerDown = (e: React.PointerEvent) => {
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    const clamped = clampPos(dragRef.current.origX + dx, dragRef.current.origY + dy);
    setPos(clamped);
  };

  const handlePointerUp = () => {
    if (!dragRef.current) return;
    const moved = dragRef.current.moved;
    dragRef.current = null;
    try {
      localStorage.setItem(ORB_POS_STORAGE_KEY, JSON.stringify(pos));
    } catch {
      // ignore storage quota
    }
    if (!moved) {
      setExpanded((v) => !v);
    }
  };

  const runUniversalCommand = async (confirmedApproval = false) => {
    const clean = commandInput.trim();
    if (!clean && !pendingAttachment) return;
    setLocalState('working');
    setVisualReport(null);
    try {
      const res = await fetch('/api/universal-command', {
        method: 'POST',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          command: clean || 'Inspect attached visual frame',
          sessionId,
          projectId: activeProjectId,
          confirmedApproval,
          visualAttachment: pendingAttachment
            ? {
                imageBase64: pendingAttachment.base64,
                mimeType: pendingAttachment.mimeType,
                captureSource: pendingAttachment.source,
                saveToProject: Boolean(activeProjectId),
              }
            : null,
        }),
      });
      const data: UniversalCommandResult = await res.json();
      setLastResult(data);
      if (data.matchedProject?.id) {
        onChangeActiveProject(data.matchedProject.id);
      }
      if (data.visualReport) {
        setVisualReport(data.visualReport);
      }
      setLocalState(
        data.requiresConfirmation ? 'waiting_for_permission' : data.ok ? 'completed' : 'error'
      );
      if (data.ok && !data.requiresConfirmation) {
        setCommandInput('');
        setPendingAttachment(null);
      }
    } catch {
      setLocalState('error');
    }
  };

  const handleCaptureScreen = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setLocalState('error');
      return;
    }
    setLocalState('waiting_for_permission');
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => setTimeout(r, 150));
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
      const base64 = canvas.toDataURL('image/png').split(',')[1] || '';

      setLocalState('working');
      const res = await fetch('/api/vision/screen-analyze', {
        method: 'POST',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: 'image/png',
          captureSource: 'screen_capture',
          prompt: commandInput.trim() || 'See what I see: identify what is visible, errors, and next steps.',
          projectId: activeProjectId,
          saveToProject: Boolean(activeProjectId),
        }),
      });
      const report: VisualInspectionReport = await res.json();
      setVisualReport(report);
      setLocalState(report.ok ? 'completed' : 'error');
    } catch {
      setLocalState('idle');
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
    }
  };

  if (!visible) return null;

  const effectiveState = localState || orbState;
  const panelLeft = typeof window !== 'undefined' ? Math.max(12, Math.min(window.innerWidth - 372, pos.x - 300)) : 20;
  const panelTop = typeof window !== 'undefined' ? Math.max(64, Math.min(window.innerHeight - 480, pos.y - 420)) : 80;

  return (
    <>
      {expanded && (
        <section
          aria-label="Everywhere JEE JARVIS Mini Assistant"
          style={{ left: panelLeft, top: panelTop }}
          className="fixed z-50 w-[356px] max-w-[calc(100vw-24px)] max-h-[470px] flex flex-col rounded-2xl border border-cyan-500/35 bg-white/95 dark:bg-[#070d1c]/95 backdrop-blur-xl shadow-2xl text-slate-900 dark:text-slate-100 text-xs overflow-hidden"
        >
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 bg-slate-50/90 dark:bg-white/[0.03]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse" />
              <span className="font-semibold tracking-wide">EVERYWHERE JARVIS</span>
              <span className="font-mono text-[10px] uppercase text-sky-600 dark:text-cyan-300">
                {effectiveState.replace(/_/g, ' ')}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label="Minimize Everywhere assistant"
                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-white/10"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onToggleVisible(false)}
                aria-label="Hide floating orb"
                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="px-3 py-2 border-b border-slate-200/70 dark:border-white/[0.07] flex items-center gap-1.5 flex-wrap">
            <select
              value={activeProjectId || ''}
              onChange={(e) => onChangeActiveProject(e.target.value || null)}
              aria-label="Select active project"
              className="flex-1 min-w-[130px] px-2 py-1 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324] text-[11px]"
            >
              <option value="">Stateless (No Project)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  Project: {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onOpenWidget('mission_control')}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1 text-[11px]"
            >
              <Bot className="w-3 h-3 text-cyan-400" /> Missions
            </button>
            <button
              type="button"
              onClick={() => onOpenWidget('project_continuity')}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1 text-[11px]"
            >
              <FolderKanban className="w-3 h-3 text-cyan-400" /> Projects
            </button>
            <button
              type="button"
              onClick={() => onOpenWidget('feature_explorer')}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1 text-[11px]"
            >
              <Compass className="w-3 h-3 text-cyan-400" /> 1000
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-[150px]">
            {visualReport && (
              <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/5 p-2.5 space-y-1.5">
                <div className="font-semibold text-sky-700 dark:text-cyan-300">
                  See What I See ({visualReport.ocrEngineUsed})
                </div>
                <p className="text-[11px]">{visualReport.analysisSummary}</p>
                {visualReport.observedFacts.length > 0 && (
                  <div className="text-[10.5px]">
                    <strong>Observed Facts:</strong>
                    <ul className="list-disc ml-4">
                      {visualReport.observedFacts.map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {visualReport.detectedErrors.length > 0 && (
                  <div className="text-[10.5px] text-rose-600 dark:text-rose-300">
                    <strong>Detected Errors:</strong> {visualReport.detectedErrors.join(' | ')}
                  </div>
                )}
                <div className="text-[10px] text-slate-500">{visualReport.limitations}</div>
              </div>
            )}

            {lastResult && (
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                  <span>{lastResult.intent} · {lastResult.executionMode}</span>
                  <button
                    type="button"
                    onClick={() => setShowTrace((v) => !v)}
                    className="text-sky-600 dark:text-cyan-300 hover:underline"
                  >
                    {showTrace ? 'Hide Trace' : 'Trace'}
                  </button>
                </div>
                <div className="whitespace-pre-wrap leading-relaxed text-[11.5px]">{lastResult.summary}</div>
                {lastResult.requiresConfirmation && (
                  <div className="flex items-center gap-2 pt-1">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <button
                      type="button"
                      onClick={() => void runUniversalCommand(true)}
                      className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] font-medium"
                    >
                      Approve Action
                    </button>
                  </div>
                )}
                {showTrace && (
                  <div className="pt-1.5 border-t border-slate-200/70 dark:border-white/10 space-y-1 font-mono text-[10px]">
                    {lastResult.technicalTrace.map((t, i) => (
                      <div key={i}>
                        [{t.status}] {t.stage}: {t.detail}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {!lastResult && !visualReport && (
              <div className="text-center text-slate-400 py-4 space-y-1.5">
                <Sparkles className="w-5 h-5 mx-auto text-cyan-400/80" />
                <p>Universal Command &amp; See What I See ready.</p>
                <p className="text-[10.5px]">Shortcut: Alt+J · Try &quot;Continue my previous project&quot; or share a screen frame.</p>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runUniversalCommand(false);
            }}
            className="p-2.5 border-t border-slate-200 dark:border-white/10 flex items-center gap-1.5"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  const res = String(reader.result || '');
                  const b64 = res.split(',')[1] || '';
                  if (b64) setPendingAttachment({ base64: b64, mimeType: file.type || 'image/png', source: 'upload' });
                };
                reader.readAsDataURL(file);
                e.currentTarget.value = '';
              }}
            />
            <button
              type="button"
              onClick={onTriggerMic}
              aria-label="Quick voice mic"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <Mic className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-300" />
            </button>
            <button
              type="button"
              onClick={() => void handleCaptureScreen()}
              aria-label="See What I See screen capture"
              title="Explicitly share a screen frame"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <Monitor className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-300" />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach screenshot"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <ImagePlus className="w-3.5 h-3.5 text-sky-600 dark:text-cyan-300" />
            </button>
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder={pendingAttachment ? 'Describe what to check in image...' : 'Universal Command...'}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40"
            />
            <button
              type="submit"
              aria-label="Run Universal Command"
              className="p-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </section>
      )}

      {/* Draggable Floating Orb */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{ left: pos.x, top: pos.y }}
        aria-label="Open Everywhere JEE JARVIS Floating Assistant (Alt+J)"
        title={`Everywhere JEE JARVIS (${effectiveState}) — Drag to move, click or press Alt+J`}
        className={`fixed z-50 w-12 h-12 rounded-full border-2 flex items-center justify-center text-white cursor-grab active:cursor-grabbing select-none touch-none transition-shadow ${STATE_RING_STYLES[effectiveState]}`}
      >
        <Sparkles className="w-5 h-5" />
      </button>
    </>
  );
};
