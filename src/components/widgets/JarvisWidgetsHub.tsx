import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Calculator,
  Calendar,
  Check,
  CheckSquare,
  Clock,
  CloudSun,
  Code2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderKanban,
  Globe,
  GitBranch,
  Hand,
  Layers,
  MessageSquareText,
  Pin,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { FloatingWidgetWindow } from './FloatingWidgetWindow';
import {
  CalendarWidgetBody,
  HandControlWidgetBody,
  ImageStudioWidgetBody,
} from './AdvancedHudWidgets';
import {
  FlowAutomationWidgetBody,
  KnowledgeGraphWidgetBody,
  SystemCenterWidgetBody,
  WorkspaceTasksWidgetBody,
} from './EvolutionHudWidgets';
import {
  FeatureExplorerWidgetBody,
  MissionControlWidgetBody,
  ProjectContinuityWidgetBody,
} from './UltimateFiveWidgets';
import { getScopedAuthHeaders } from '../../services/gmailAuthService';
import type {
  HandCalibrationConfig,
  HandTrackingFrame,
} from '../../services/handTrackingService';
import type { WidgetBounds, WidgetDefinition, WidgetWindowState } from './widgetTypes';
import type {
  AgentRunRecord,
  BackendConnectionState,
  CodeArtifactPayload,
  ConversationSummaryRecord,
  DocumentAnalysisResult,
  IntelligenceMode,
  KnowledgeChunkMatch,
  KnowledgeDocRecord,
  ProductivityNoteRecord,
  ProductivityTaskRecord,
  ResearchReport,
  ResearchSessionRecord,
  WidgetId,
} from '../../types';

export const JARVIS_WIDGET_CATALOG: Array<{
  id: Exclude<WidgetId, 'email_workspace'>;
  label: string;
  description: string;
}> = [
  { id: 'clock', label: 'World Clock & Timer', description: 'Live timezones, stopwatch, and timer' },
  { id: 'calculator', label: 'Scientific Calculator', description: 'Expression & math evaluator' },
  { id: 'weather', label: 'Live Weather', description: 'Real-time weather via Open-Meteo' },
  { id: 'calendar', label: 'Google Calendar', description: 'Today agenda, availability, create & cancel events' },
  { id: 'tasks_notes', label: 'Tasks & Notes', description: 'Persistent tasks and pinned notes' },
  { id: 'image_studio', label: 'Image Studio', description: 'Generate & manage AI images (Nano Banana / Flash Image)' },
  { id: 'hand_control', label: 'Hand & Gesture', description: 'Real-time MediaPipe webcam gesture control' },
  { id: 'code_preview', label: 'Code & Live Preview', description: 'Syntax view, copy/download & sandboxed HTML/SVG preview' },
  { id: 'research_viewer', label: 'Research Inspector', description: 'Claims, consensus status, verified sources & history' },
  { id: 'document_viewer', label: 'Document & RAG Studio', description: 'KB upload, hybrid vector search, study notes & comparison' },
  { id: 'system_status', label: 'System Status', description: 'Live provider health, agent telemetry & runtime status' },
  { id: 'conversation_summary', label: 'Session Summary', description: 'Active conversation topic & memory digest' },
  { id: 'data_chart', label: 'Data Chart Builder', description: 'SVG bar/line visualizer from JSON or CSV' },
  { id: 'workspace_tasks', label: 'Autonomous Tasks', description: 'Multi-step goal execution, pause/resume & Markdown export' },
  { id: 'flow_automation', label: 'Workflow Flows', description: 'Visual DAG workflow automation & dry-run inspector' },
  { id: 'knowledge_graph', label: 'Knowledge Graph', description: 'Concepts, dependencies, Data Science & Model Eval Lab' },
  { id: 'system_center', label: 'System Center', description: 'Digital Twin telemetry, incidents, self-heal & plugins' },
  { id: 'mission_control', label: 'Mission Control', description: '20-agent DAG orchestrator, approval gates & deliverables' },
  { id: 'project_continuity', label: 'Project Continuity', description: 'Infinite multi-project memory, timelines & exports' },
  { id: 'feature_explorer', label: '1,000-Feature Explorer', description: 'Browse & filter all 100 JEEJARVIS X categories (1,000 specs)' },
];

export const JARVIS_WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    id: 'clock',
    title: 'World Clock & Timer',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, vw - 430), y: 74, width: 390, height: Math.min(440, vh - 120) }),
  },
  {
    id: 'calculator',
    title: 'Scientific Calculator',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, vw - 420), y: 88, width: 380, height: Math.min(480, vh - 130) }),
  },
  {
    id: 'weather',
    title: 'Live Weather',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, vw - 430), y: 92, width: 390, height: Math.min(430, vh - 130) }),
  },
  {
    id: 'calendar',
    title: 'Google Calendar',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, vw - 470), y: 76, width: 430, height: Math.min(540, vh - 120) }),
  },
  {
    id: 'tasks_notes',
    title: 'Tasks & Notes',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, vw - 490), y: 76, width: 450, height: Math.min(540, vh - 120) }),
  },
  {
    id: 'image_studio',
    title: 'Image Studio',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, Math.round(vw * 0.22)), y: 74, width: Math.min(500, vw - 48), height: Math.min(560, vh - 120) }),
  },
  {
    id: 'hand_control',
    title: 'Hand & Gesture Control',
    defaultBounds: (vw, vh) => ({ x: 32, y: 80, width: Math.min(420, vw - 48), height: Math.min(540, vh - 120) }),
  },
  {
    id: 'code_preview',
    title: 'Code & Live Preview',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, Math.round(vw * 0.18)), y: 72, width: Math.min(700, vw - 64), height: Math.min(540, vh - 120) }),
  },
  {
    id: 'research_viewer',
    title: 'Research Inspector',
    defaultBounds: (vw, vh) => ({ x: 36, y: 84, width: Math.min(520, vw - 64), height: Math.min(500, vh - 120) }),
  },
  {
    id: 'document_viewer',
    title: 'Document & RAG Studio',
    defaultBounds: (vw, vh) => ({ x: 48, y: 92, width: Math.min(540, vw - 64), height: Math.min(540, vh - 120) }),
  },
  {
    id: 'system_status',
    title: 'System Status',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, vw - 450), y: 84, width: 410, height: Math.min(520, vh - 120) }),
  },
  {
    id: 'conversation_summary',
    title: 'Session Summary',
    defaultBounds: (vw, vh) => ({ x: 42, y: 84, width: Math.min(460, vw - 64), height: Math.min(430, vh - 120) }),
  },
  {
    id: 'data_chart',
    title: 'Data Chart Builder',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, Math.round(vw * 0.2)), y: 84, width: Math.min(620, vw - 64), height: Math.min(500, vh - 120) }),
  },
  {
    id: 'workspace_tasks',
    title: 'Autonomous Workspace Tasks',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, Math.round(vw * 0.16)), y: 76, width: Math.min(640, vw - 64), height: Math.min(560, vh - 120) }),
  },
  {
    id: 'flow_automation',
    title: 'Workflow Automation Engine',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, Math.round(vw * 0.2)), y: 80, width: Math.min(640, vw - 64), height: Math.min(560, vh - 120) }),
  },
  {
    id: 'knowledge_graph',
    title: 'Knowledge Graph & Data Lab',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, Math.round(vw * 0.14)), y: 74, width: Math.min(720, vw - 64), height: Math.min(580, vh - 120) }),
  },
  {
    id: 'system_center',
    title: 'System Intelligence Center',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, vw - 520), y: 76, width: Math.min(500, vw - 48), height: Math.min(560, vh - 120) }),
  },
  {
    id: 'mission_control',
    title: 'Mission Control (20 Agents)',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, Math.round(vw * 0.12)), y: 70, width: Math.min(760, vw - 48), height: Math.min(600, vh - 110) }),
  },
  {
    id: 'project_continuity',
    title: 'Infinite Project Continuity',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, Math.round(vw * 0.15)), y: 74, width: Math.min(700, vw - 48), height: Math.min(580, vh - 115) }),
  },
  {
    id: 'feature_explorer',
    title: 'JEEJARVIS X · 1,000-Feature Explorer',
    defaultBounds: (vw, vh) => ({ x: Math.max(24, Math.round(vw * 0.1)), y: 68, width: Math.min(820, vw - 48), height: Math.min(620, vh - 108) }),
  },
];

// Safe recursive-descent math expression evaluator (no eval / no Function constructor)
function evaluateMathExpression(raw: string): number {
  const normalized = raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\bpi\b/gi, String(Math.PI))
    .replace(/\be\b/g, String(Math.E))
    .trim();
  if (!normalized) throw new Error('Enter an expression');
  if (normalized.length > 200) throw new Error('Expression too long');

  type Token = { type: 'num'; val: number } | { type: 'id'; val: string } | { type: 'op'; val: string };
  const tokens: Token[] = [];
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < normalized.length && /[0-9.]/.test(normalized[i])) {
        numStr += normalized[i++];
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error(`Invalid number: ${numStr}`);
      tokens.push({ type: 'num', val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < normalized.length && /[a-zA-Z0-9_]/.test(normalized[i])) {
        id += normalized[i++];
      }
      tokens.push({ type: 'id', val: id.toLowerCase() });
      continue;
    }
    if ('+-*/^%()'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i++;
      continue;
    }
    throw new Error(`Unsupported character: ${ch}`);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number => {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume().val;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek()!.val === '*' || peek()!.val === '/' || peek()!.val === '%')) {
      const op = consume().val;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else {
        left %= right;
      }
    }
    return left;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    if (peek()?.type === 'op' && peek()!.val === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek()?.type === 'op' && peek()!.val === '-') {
      consume();
      return -parseUnary();
    }
    if (peek()?.type === 'op' && peek()!.val === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.type === 'num') {
      consume();
      return tok.val;
    }
    if (tok.type === 'id') {
      const fn = consume().val;
      if (peek()?.type !== 'op' || peek()!.val !== '(') {
        throw new Error(`Expected '(' after ${fn}`);
      }
      consume();
      const arg = parseExpr();
      if (peek()?.type !== 'op' || peek()!.val !== ')') {
        throw new Error('Missing closing )');
      }
      consume();
      switch (fn) {
        case 'sqrt': return Math.sqrt(arg);
        case 'abs': return Math.abs(arg);
        case 'sin': return Math.sin(arg);
        case 'cos': return Math.cos(arg);
        case 'tan': return Math.tan(arg);
        case 'log': return Math.log10(arg);
        case 'ln': return Math.log(arg);
        case 'exp': return Math.exp(arg);
        case 'round': return Math.round(arg);
        case 'floor': return Math.floor(arg);
        case 'ceil': return Math.ceil(arg);
        default: throw new Error(`Unknown function: ${fn}`);
      }
    }
    if (tok.type === 'op' && tok.val === '(') {
      consume();
      const val = parseExpr();
      if (peek()?.type !== 'op' || peek()!.val !== ')') {
        throw new Error('Missing closing )');
      }
      consume();
      return val;
    }
    throw new Error('Invalid syntax');
  };

  const result = parseExpr();
  if (pos < tokens.length) throw new Error('Unexpected trailing input');
  if (!Number.isFinite(result)) throw new Error('Result is not finite');
  return result;
}

const ClockWidgetBody: React.FC = () => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [swRunning, setSwRunning] = useState(false);
  const [swMs, setSwMs] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!swRunning) return;
    const start = Date.now() - swMs;
    const id = window.setInterval(() => setSwMs(Date.now() - start), 100);
    return () => clearInterval(id);
  }, [swRunning]);

  const zones = [
    { label: 'Local', tz: undefined },
    { label: 'IST (India)', tz: 'Asia/Kolkata' },
    { label: 'UTC', tz: 'UTC' },
    { label: 'London', tz: 'Europe/London' },
    { label: 'New York', tz: 'America/New_York' },
    { label: 'Tokyo', tz: 'Asia/Tokyo' },
  ];

  const swSec = Math.floor(swMs / 1000);
  const swMin = Math.floor(swSec / 60);
  const swRemSec = swSec % 60;
  const swTenths = Math.floor((swMs % 1000) / 100);

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.03] p-3 text-center">
        <div className="font-mono text-2xl font-semibold tracking-wider text-slate-900 dark:text-cyan-200 tabular-nums">
          {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
          {now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {zones.slice(1).map((z) => (
          <div
            key={z.label}
            className="rounded-lg border border-slate-200/70 dark:border-white/[0.07] bg-white/70 dark:bg-white/[0.02] px-2.5 py-2"
          >
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {z.label}
            </div>
            <div className="font-mono text-sm font-medium text-slate-800 dark:text-slate-100 tabular-nums mt-0.5">
              {now.toLocaleTimeString([], { timeZone: z.tz, hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.025] p-3 flex items-center justify-between gap-2">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Stopwatch
          </div>
          <div className="font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
            {String(swMin).padStart(2, '0')}:{String(swRemSec).padStart(2, '0')}.{swTenths}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSwRunning((r) => !r)}
            className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium"
          >
            {swRunning ? 'Pause' : 'Start'}
          </button>
          <button
            type="button"
            onClick={() => {
              setSwRunning(false);
              setSwMs(0);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
};

const CalculatorWidgetBody: React.FC = () => {
  const [expr, setExpr] = useState('');
  const [resultText, setResultText] = useState('');
  const [errorText, setErrorText] = useState('');
  const [history, setHistory] = useState<Array<{ expr: string; result: string }>>([]);

  const runCalc = useCallback((sourceExpr?: string) => {
    const target = (sourceExpr ?? expr).trim();
    if (!target) return;
    try {
      const val = evaluateMathExpression(target);
      const formatted = Number.isInteger(val) ? String(val) : String(Number(val.toPrecision(12)));
      setResultText(formatted);
      setErrorText('');
      setHistory((prev) => [{ expr: target, result: formatted }, ...prev.slice(0, 7)]);
    } catch (err: any) {
      setErrorText(err?.message || 'Invalid expression');
      setResultText('');
    }
  }, [expr]);

  const keys = ['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', '(', ')', '+', '^', 'sqrt(', 'pi'];

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 text-xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runCalc();
        }}
        className="space-y-1.5"
      >
        <input
          type="text"
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          placeholder="e.g. sqrt(144) + 2^8 * sin(pi/6)"
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 font-mono text-sm text-slate-900 dark:text-cyan-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        />
        <div className="flex items-center justify-between gap-2 px-1 min-h-[22px]">
          {errorText ? (
            <span className="text-rose-600 dark:text-rose-400 font-mono">{errorText}</span>
          ) : resultText ? (
            <span className="font-mono text-base font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
              = {resultText}
            </span>
          ) : (
            <span className="text-slate-400 text-[11px]">Supports + - * / ^ % sqrt sin cos tan log ln pi e</span>
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setExpr('');
                setResultText('');
                setErrorText('');
              }}
              className="px-2 py-1 rounded-md border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300"
            >
              AC
            </button>
            <button
              type="submit"
              className="px-3 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium"
            >
              =
            </button>
          </div>
        </div>
      </form>

      <div className="grid grid-cols-4 gap-1.5">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setExpr((prev) => prev + k)}
            className="h-9 rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 hover:bg-sky-50 dark:bg-white/[0.04] dark:hover:bg-cyan-500/15 font-mono text-xs text-slate-800 dark:text-slate-100"
          >
            {k}
          </button>
        ))}
      </div>

      {history.length > 0 && (
        <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.07] space-y-1">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Recent
          </div>
          {history.map((h, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setExpr(h.expr)}
              className="w-full flex items-center justify-between px-2 py-1 rounded hover:bg-slate-100 dark:hover:bg-white/[0.05] font-mono text-[11px] tabular-nums text-left"
            >
              <span className="truncate text-slate-600 dark:text-slate-300">{h.expr}</span>
              <span className="text-sky-700 dark:text-cyan-300 font-semibold shrink-0 ml-2">{h.result}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const WeatherWidgetBody: React.FC = () => {
  const [city, setCity] = useState('Chennai');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [weather, setWeather] = useState<any>(null);

  const loadWeather = useCallback(async (targetCity: string) => {
    const clean = targetCity.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/weather?city=${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok || data.error) {
        setError(data.error || `Weather lookup failed (${res.status})`);
      } else {
        setWeather(data);
      }
    } catch {
      setError('Weather service unreachable right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWeather('Chennai');
  }, [loadWeather]);

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void loadWeather(city);
        }}
        className="flex gap-1.5"
      >
        <input
          type="text"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder="City name (e.g. Bengaluru, Tokyo)"
          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium disabled:opacity-60"
        >
          {loading ? 'Checking...' : 'Check'}
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-400/40 bg-rose-500/10 p-2.5 text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {weather && !error && (
        <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.03] p-3.5 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">
                {weather.location || weather.city || city}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {weather.condition || weather.description || 'Live Open-Meteo telemetry'}
              </div>
            </div>
            <div className="font-mono text-2xl font-semibold text-sky-700 dark:text-cyan-300 tabular-nums">
              {weather.temperatureC !== undefined ? `${weather.temperatureC}°C` : weather.temperature ?? '--'}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.06] text-[11px]">
            <div>
              <span className="text-slate-500 dark:text-slate-400">Wind: </span>
              <span className="font-mono text-slate-800 dark:text-slate-100">
                {weather.windKmh !== undefined ? `${weather.windKmh} km/h` : '--'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Humidity: </span>
              <span className="font-mono text-slate-800 dark:text-slate-100">
                {weather.humidity !== undefined ? `${weather.humidity}%` : '--'}
              </span>
            </div>
          </div>
          {weather.summary && (
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed pt-1">
              {weather.summary}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const TasksNotesWidgetBody: React.FC = () => {
  const [tab, setTab] = useState<'tasks' | 'notes'>('tasks');
  const [tasks, setTasks] = useState<ProductivityTaskRecord[]>([]);
  const [notes, setNotes] = useState<ProductivityNoteRecord[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [syncLabel, setSyncLabel] = useState<string>('');

  const loadLocal = useCallback(() => {
    try {
      const tRaw = localStorage.getItem('jarvis_local_tasks_v1');
      const nRaw = localStorage.getItem('jarvis_local_notes_v1');
      if (tRaw) setTasks(JSON.parse(tRaw));
      if (nRaw) setNotes(JSON.parse(nRaw));
    } catch {
      // ignore
    }
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const [tRes, nRes] = await Promise.all([
        fetch('/api/productivity/tasks'),
        fetch('/api/productivity/notes'),
      ]);
      if (tRes.ok && nRes.ok) {
        const tJson = await tRes.json();
        const nJson = await nRes.json();
        const nextTasks = Array.isArray(tJson.tasks) ? tJson.tasks : [];
        const nextNotes = Array.isArray(nJson.notes) ? nJson.notes : [];
        setTasks(nextTasks);
        setNotes(nextNotes);
        localStorage.setItem('jarvis_local_tasks_v1', JSON.stringify(nextTasks));
        localStorage.setItem('jarvis_local_notes_v1', JSON.stringify(nextNotes));
        setSyncLabel('Synced');
        return;
      }
      loadLocal();
      setSyncLabel('Local cache');
    } catch {
      loadLocal();
      setSyncLabel('Local cache');
    }
  }, [loadLocal]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = taskTitle.trim();
    if (!clean) return;
    setTaskTitle('');
    try {
      const res = await fetch('/api/productivity/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: clean, priority: taskPriority }),
      });
      if (res.ok) {
        await refreshData();
        return;
      }
    } catch {
      // fallback below
    }
    const now = new Date().toISOString();
    const localTask: ProductivityTaskRecord = {
      id: `task-${Date.now()}`,
      userId: 'default-user',
      title: clean,
      notes: null,
      priority: taskPriority,
      status: 'todo',
      dueAt: null,
      tags: [],
      createdAt: now,
      updatedAt: now,
    };
    const next = [localTask, ...tasks];
    setTasks(next);
    localStorage.setItem('jarvis_local_tasks_v1', JSON.stringify(next));
  };

  const handleToggleTask = async (task: ProductivityTaskRecord) => {
    const nextStatus: ProductivityTaskRecord['status'] = task.status === 'done' ? 'todo' : 'done';
    try {
      const res = await fetch(`/api/productivity/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        await refreshData();
        return;
      }
    } catch {
      // fallback
    }
    const next = tasks.map((t) => (t.id === task.id ? { ...t, status: nextStatus } : t));
    setTasks(next);
    localStorage.setItem('jarvis_local_tasks_v1', JSON.stringify(next));
  };

  const handleDeleteTask = async (id: string) => {
    try {
      const res = await fetch(`/api/productivity/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res.ok) {
        await refreshData();
        return;
      }
    } catch {
      // fallback
    }
    const next = tasks.filter((t) => t.id !== id);
    setTasks(next);
    localStorage.setItem('jarvis_local_tasks_v1', JSON.stringify(next));
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = noteTitle.trim() || 'Untitled Note';
    const content = noteContent.trim();
    if (!content) return;
    setNoteTitle('');
    setNoteContent('');
    try {
      const res = await fetch('/api/productivity/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, content }),
      });
      if (res.ok) {
        await refreshData();
        return;
      }
    } catch {
      // fallback
    }
    const now = new Date().toISOString();
    const localNote: ProductivityNoteRecord = {
      id: `note-${Date.now()}`,
      userId: 'default-user',
      title,
      content,
      category: 'general',
      pinned: false,
      tags: [],
      createdAt: now,
      updatedAt: now,
    };
    const next = [localNote, ...notes];
    setNotes(next);
    localStorage.setItem('jarvis_local_notes_v1', JSON.stringify(next));
  };

  const handleTogglePinNote = async (note: ProductivityNoteRecord) => {
    const nextPinned = !note.pinned;
    try {
      const res = await fetch(`/api/productivity/notes/${encodeURIComponent(note.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pinned: nextPinned }),
      });
      if (res.ok) {
        await refreshData();
        return;
      }
    } catch {
      // fallback
    }
    const next = notes.map((n) => (n.id === note.id ? { ...n, pinned: nextPinned } : n));
    setNotes(next);
    localStorage.setItem('jarvis_local_notes_v1', JSON.stringify(next));
  };

  const handleDeleteNote = async (id: string) => {
    try {
      const res = await fetch(`/api/productivity/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res.ok) {
        await refreshData();
        return;
      }
    } catch {
      // fallback
    }
    const next = notes.filter((n) => n.id !== id);
    setNotes(next);
    localStorage.setItem('jarvis_local_notes_v1', JSON.stringify(next));
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      <div className="px-3.5 py-2 border-b border-slate-200/70 dark:border-white/[0.07] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('tasks')}
            className={`px-2.5 py-1 rounded-md font-medium ${
              tab === 'tasks'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.07]'
            }`}
          >
            Tasks ({tasks.filter((t) => t.status !== 'done').length})
          </button>
          <button
            type="button"
            onClick={() => setTab('notes')}
            className={`px-2.5 py-1 rounded-md font-medium ${
              tab === 'notes'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.07]'
            }`}
          >
            Notes ({notes.length})
          </button>
        </div>
        <span className="text-[10px] font-mono text-slate-400">{syncLabel}</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {tab === 'tasks' ? (
          <>
            <form onSubmit={(e) => void handleAddTask(e)} className="flex gap-1.5">
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Add task..."
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
              />
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
                aria-label="Task priority"
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324] text-slate-800 dark:text-slate-100"
              >
                <option value="low">Low</option>
                <option value="medium">Med</option>
                <option value="high">High</option>
              </select>
              <button
                type="submit"
                aria-label="Add task"
                className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </form>

            {tasks.length === 0 ? (
              <p className="text-center text-slate-400 py-6">No tasks yet.</p>
            ) : (
              <div className="space-y-1.5">
                {tasks.map((task) => (
                  <div
                    key={task.id}
                    className="rounded-lg border border-slate-200/75 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.025] px-2.5 py-2 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => void handleToggleTask(task)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left"
                    >
                      {task.status === 'done' ? (
                        <CheckSquare className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span
                        className={`truncate ${
                          task.status === 'done'
                            ? 'line-through text-slate-400'
                            : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {task.title}
                      </span>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-[10px] font-mono uppercase ${
                          task.priority === 'high'
                            ? 'text-rose-500'
                            : task.priority === 'medium'
                            ? 'text-amber-500'
                            : 'text-slate-400'
                        }`}
                      >
                        {task.priority}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteTask(task.id)}
                        aria-label="Delete task"
                        className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <form onSubmit={(e) => void handleAddNote(e)} className="space-y-1.5">
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
              />
              <textarea
                rows={2}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="Write a quick note, snippet, or reminder..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium"
              >
                Save Note
              </button>
            </form>

            {notes.length === 0 ? (
              <p className="text-center text-slate-400 py-4">No saved notes yet.</p>
            ) : (
              <div className="space-y-2">
                {notes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-lg border border-slate-200/75 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.025] p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {note.title}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleTogglePinNote(note)}
                          aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                          className={`p-1 rounded ${
                            note.pinned ? 'text-cyan-500' : 'text-slate-400 hover:text-slate-600'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteNote(note.id)}
                          aria-label="Delete note"
                          className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words">
                      {note.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

const CodePreviewWidgetBody: React.FC<{
  artifacts: CodeArtifactPayload[];
  activeArtifact?: CodeArtifactPayload | null;
  onSelectArtifact?: (artifact: CodeArtifactPayload) => void;
}> = ({ artifacts, activeArtifact, onSelectArtifact }) => {
  const [viewMode, setViewMode] = useState<'code' | 'preview'>('code');
  const [copied, setCopied] = useState(false);

  const selected = activeArtifact || artifacts[0] || null;

  useEffect(() => {
    if (selected?.previewable) {
      setViewMode('preview');
    } else {
      setViewMode('code');
    }
  }, [selected?.id, selected?.previewable]);

  if (!selected) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-slate-400 space-y-2">
        <Code2 className="w-7 h-7 text-cyan-400/70" />
        <p>Ask JEE JARVIS to write HTML, SVG, JavaScript, Python, or TypeScript and click Preview on any code block to inspect it here.</p>
      </div>
    );
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(selected.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const extMap: Record<string, string> = {
      typescript: 'ts',
      ts: 'ts',
      tsx: 'tsx',
      javascript: 'js',
      js: 'js',
      python: 'py',
      py: 'py',
      html: 'html',
      css: 'css',
      svg: 'svg',
      json: 'json',
      sql: 'sql',
    };
    const ext = extMap[selected.language.toLowerCase()] || 'txt';
    const blob = new Blob([selected.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-artifact.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const previewHtml =
    selected.language.toLowerCase() === 'svg'
      ? `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#09111f;color:#e2e8f0;">${selected.code}</body></html>`
      : selected.code;

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      <div className="px-3 py-2 border-b border-slate-200/75 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {artifacts.length > 1 ? (
            <select
              value={selected.id}
              onChange={(e) => {
                const found = artifacts.find((a) => a.id === e.target.value);
                if (found) onSelectArtifact?.(found);
              }}
              aria-label="Select code artifact"
              className="px-2 py-1 rounded-md border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324] text-slate-800 dark:text-slate-100 text-[11px]"
            >
              {artifacts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} ({a.language})
                </option>
              ))}
            </select>
          ) : (
            <span className="font-mono text-[11px] uppercase px-2 py-0.5 rounded bg-cyan-500/15 text-sky-700 dark:text-cyan-300">
              {selected.language}
            </span>
          )}
          {selected.previewable && (
            <div className="flex items-center rounded-md border border-slate-200 dark:border-white/10 overflow-hidden">
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`px-2 py-0.5 text-[11px] ${
                  viewMode === 'preview' ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Preview
              </button>
              <button
                type="button"
                onClick={() => setViewMode('code')}
                className={`px-2 py-0.5 text-[11px] ${
                  viewMode === 'code' ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Code
              </button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="px-2 py-1 rounded-md border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="px-2 py-1 rounded-md border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1"
          >
            <Download className="w-3 h-3" />
            <span>Save</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-3">
        {viewMode === 'preview' && selected.previewable ? (
          <iframe
            title={selected.title}
            sandbox="allow-scripts"
            srcDoc={previewHtml}
            className="w-full h-full min-h-[300px] rounded-xl border border-slate-200 dark:border-white/10 bg-white"
          />
        ) : (
          <pre className="w-full min-h-full rounded-xl bg-slate-950 text-cyan-100 p-3 font-mono text-[11.5px] overflow-x-auto select-text">
            <code>{selected.code}</code>
          </pre>
        )}
      </div>
    </div>
  );
};

const SystemStatusWidgetBody: React.FC<{
  activeProviderName?: string | null;
  lastLatencyMs?: number | null;
  turnCount?: number;
  connectionState?: BackendConnectionState;
  intelligenceMode?: IntelligenceMode;
}> = ({ activeProviderName, lastLatencyMs, turnCount = 0, connectionState = 'online', intelligenceMode = 'fast' }) => {
  const [health, setHealth] = useState<any>(null);
  const [agentRuns, setAgentRuns] = useState<AgentRunRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const probe = useCallback(async () => {
    setLoading(true);
    try {
      const [hRes, aRes] = await Promise.all([
        fetch('/api/health'),
        fetch('/api/agents/runs?limit=8', { headers: getScopedAuthHeaders() }),
      ]);
      if (hRes.ok) {
        setHealth(await hRes.json());
      }
      if (aRes.ok) {
        const aJson = await aRes.json();
        if (Array.isArray(aJson?.runs)) setAgentRuns(aJson.runs);
      }
    } catch {
      // keep previous
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void probe();
  }, [probe]);

  const effectiveNet =
    typeof navigator !== 'undefined' && (navigator as any).connection?.effectiveType
      ? String((navigator as any).connection.effectiveType).toUpperCase()
      : null;

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Verified Runtime Telemetry
        </span>
        <button
          type="button"
          onClick={() => void probe()}
          disabled={loading}
          className="px-2 py-1 rounded-md border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1 text-[11px]"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <dl className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] p-3 space-y-2 font-mono text-[11px] tabular-nums">
        <div className="flex justify-between">
          <dt className="text-slate-500">SYSTEM CORE</dt>
          <dd className="text-slate-900 dark:text-white font-medium">{health?.system || 'JEE JARVIS Core'}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-500">CONNECTION</dt>
          <dd className={connectionState === 'online' ? 'text-emerald-500' : 'text-amber-500'}>
            {connectionState.toUpperCase()}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-500">BROWSER NETWORK</dt>
          <dd className="text-slate-800 dark:text-slate-100">
            {typeof navigator !== 'undefined' && navigator.onLine ? 'ONLINE' : 'OFFLINE'}
            {effectiveNet ? ` (${effectiveNet})` : ''}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-500">INTELLIGENCE MODE</dt>
          <dd className="text-sky-700 dark:text-cyan-300">{intelligenceMode.toUpperCase()}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-500">ACTIVE ENGINE</dt>
          <dd className="text-slate-800 dark:text-slate-100 truncate max-w-[200px]">
            {activeProviderName || 'Auto Router'}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-500">LAST LATENCY</dt>
          <dd className="text-slate-800 dark:text-slate-100">
            {lastLatencyMs !== null && lastLatencyMs !== undefined ? `${lastLatencyMs} ms` : '-- ms'}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-500">SESSION TURNS</dt>
          <dd className="text-slate-800 dark:text-slate-100">{turnCount}</dd>
        </div>
      </dl>

      {health?.providers && (
        <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-3 space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
            Configured Server Capabilities
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono">
            {Object.entries(health.providers).map(([k, v]) => {
              const isOn = v === true || v === 'online';
              return (
                <div key={k} className="flex items-center justify-between px-2 py-1 rounded bg-white/70 dark:bg-white/[0.03]">
                  <span className="truncate text-slate-600 dark:text-slate-300">{k}</span>
                  <span className={isOn ? 'text-emerald-500' : 'text-slate-400'}>{isOn ? 'YES' : 'NO'}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {agentRuns.length > 0 && (
        <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] p-3 space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
            Recent Specialist Agent Runs ({agentRuns.length})
          </div>
          <div className="space-y-1">
            {agentRuns.map((run) => (
              <div key={run.id} className="px-2 py-1.5 rounded bg-white/70 dark:bg-white/[0.03] text-[10.5px] space-y-0.5">
                <div className="flex items-center justify-between gap-2 font-mono">
                  <span className="text-sky-700 dark:text-cyan-300 font-medium truncate">
                    {run.agentLabel || run.agentId}
                  </span>
                  <span className={run.status === 'completed' ? 'text-emerald-500' : run.status === 'failed' ? 'text-rose-500' : 'text-amber-500'}>
                    {run.status.toUpperCase()}{run.latencyMs ? ` · ${run.latencyMs}ms` : ''}
                  </span>
                </div>
                <div className="text-slate-600 dark:text-slate-300 truncate">{run.userQuery}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const ResearchViewerWidgetBody: React.FC<{ researchReport?: ResearchReport | null }> = ({ researchReport }) => {
  const [tab, setTab] = useState<'current' | 'history'>('current');
  const [history, setHistory] = useState<ResearchSessionRecord[]>([]);
  const [selectedHistory, setSelectedHistory] = useState<ResearchSessionRecord | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetch('/api/research/history?limit=15', { headers: getScopedAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.sessions)) setHistory(data.sessions);
      }
    } catch {
      // ignore
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'history') void loadHistory();
  }, [tab, loadHistory]);

  const activeReport = selectedHistory
    ? {
        query: selectedHistory.query,
        mode: selectedHistory.mode,
        sourcesCount: selectedHistory.sources.length,
        verificationStatus: selectedHistory.verificationStatus,
        conflictNotes: selectedHistory.conflictNotes || undefined,
        claims: selectedHistory.claims,
        sources: selectedHistory.sources,
      }
    : researchReport;

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      <div className="px-3.5 py-2 border-b border-slate-200/70 dark:border-white/[0.07] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedHistory(null);
              setTab('current');
            }}
            className={`px-2.5 py-1 rounded-md font-medium ${tab === 'current' ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
          >
            Current Report
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-2.5 py-1 rounded-md font-medium ${tab === 'history' ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
          >
            Saved History ({history.length})
          </button>
        </div>
        {tab === 'history' && (
          <button type="button" onClick={() => void loadHistory()} className="text-[11px] text-sky-600 dark:text-cyan-300">
            <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {tab === 'history' && !selectedHistory ? (
          history.length === 0 ? (
            <p className="text-center text-slate-400 py-8">No persisted research sessions yet.</p>
          ) : (
            history.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-slate-200/75 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.025] p-2.5 flex items-start justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => setSelectedHistory(item)}
                  className="min-w-0 flex-1 text-left space-y-0.5"
                >
                  <div className="font-semibold text-slate-900 dark:text-white truncate">{item.query}</div>
                  <div className="text-[10.5px] font-mono text-slate-500">
                    {item.verificationStatus} · {item.sources.length} sources · {new Date(item.createdAt).toLocaleDateString()}
                  </div>
                </button>
                <button
                  type="button"
                  aria-label="Delete research session"
                  onClick={async () => {
                    await fetch(`/api/research/history/${encodeURIComponent(item.id)}`, {
                      method: 'DELETE',
                      headers: getScopedAuthHeaders(),
                    });
                    setHistory((prev) => prev.filter((x) => x.id !== item.id));
                  }}
                  className="p-1 text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )
        ) : !activeReport ? (
          <p className="text-center text-slate-400 py-8">Ask a live search or research question to inspect claims and verified sources here.</p>
        ) : (
          <>
            {selectedHistory && (
              <button
                type="button"
                onClick={() => setSelectedHistory(null)}
                className="text-[11px] text-sky-600 dark:text-cyan-300 hover:underline"
              >
                ← Back to History
              </button>
            )}
            <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.03] p-2.5 space-y-1">
              <div className="font-semibold text-slate-900 dark:text-white">{activeReport.query}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeReport.mode.replace('_', ' ')} · {activeReport.sourcesCount} sources · {activeReport.verificationStatus}
              </div>
              {activeReport.conflictNotes && (
                <p className="text-[11px] text-amber-600 dark:text-amber-300">{activeReport.conflictNotes}</p>
              )}
            </div>
            {activeReport.claims.map((c, idx) => (
              <div key={idx} className="rounded-lg border border-slate-200/70 dark:border-white/[0.07] p-2.5 space-y-1">
                <div className="text-slate-800 dark:text-slate-100">{c.claim}</div>
                <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                  {c.consensusStatus} · Sources: {c.supportingSourceIds.join(', ')}
                </div>
              </div>
            ))}
            {activeReport.sources.length > 0 && (
              <div className="space-y-1 pt-1">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Sources</div>
                {activeReport.sources.map((s) => (
                  <a
                    key={s.id}
                    href={s.sourceUrl || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200/70 dark:border-white/[0.07] hover:bg-sky-50 dark:hover:bg-cyan-500/10 text-sky-700 dark:text-cyan-300"
                  >
                    <span className="truncate">{s.sourceName || s.sourceUrl || 'Source'}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

const DocumentViewerWidgetBody: React.FC<{ lastDocumentAnalysis?: DocumentAnalysisResult | null }> = ({
  lastDocumentAnalysis,
}) => {
  const [tab, setTab] = useState<'current' | 'library'>('library');
  const [docs, setDocs] = useState<KnowledgeDocRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<KnowledgeChunkMatch[]>([]);
  const [studyOutput, setStudyOutput] = useState<string | null>(null);
  const [compareDocA, setCompareDocA] = useState('');
  const [compareDocB, setCompareDocB] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDocs = useCallback(async () => {
    try {
      const res = await fetch('/api/kb/documents', { headers: getScopedAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.documents)) setDocs(data.documents);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs, lastDocumentAnalysis]);

  const handleUploadFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      setBusy(true);
      setNotice(null);
      try {
        const res = await fetch('/api/kb/documents', {
          method: 'POST',
          headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            documentAttachment: {
              name: file.name,
              mimeType: file.type || 'text/plain',
              data: base64,
              sizeBytes: file.size,
            },
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setNotice(data?.error || 'Could not index document.');
        } else {
          setNotice(`Indexed ${file.name} into RAG knowledge base.`);
          await loadDocs();
        }
      } finally {
        setBusy(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/kb/search', {
        method: 'POST',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ query: searchQuery.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      setSearchMatches(Array.isArray(data?.matches) ? data.matches : []);
    } finally {
      setBusy(false);
    }
  };

  const handleStudyNotes = async (docId: string) => {
    setBusy(true);
    setStudyOutput(null);
    try {
      const res = await fetch('/api/kb/study-notes', {
        method: 'POST',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ idOrName: docId }),
      });
      const data = await res.json().catch(() => ({}));
      setStudyOutput(data?.notesAndQuiz || data?.error || 'Could not generate study notes.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompare = async () => {
    if (!compareDocA || !compareDocB || compareDocA === compareDocB) return;
    setBusy(true);
    setStudyOutput(null);
    try {
      const res = await fetch('/api/kb/compare', {
        method: 'POST',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ docA: compareDocA, docB: compareDocB }),
      });
      const data = await res.json().catch(() => ({}));
      setStudyOutput(data?.comparison || data?.error || 'Could not compare documents.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      <div className="px-3.5 py-2 border-b border-slate-200/70 dark:border-white/[0.07] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`px-2.5 py-1 rounded-md font-medium ${tab === 'library' ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
          >
            RAG Library ({docs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('current')}
            className={`px-2.5 py-1 rounded-md font-medium ${tab === 'current' ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
          >
            Extracted Text
          </button>
        </div>
        <label className="px-2 py-1 rounded-md border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1 cursor-pointer text-[11px]">
          <Upload className="w-3 h-3" />
          <span>Index File</span>
          <input
            type="file"
            className="hidden"
            accept=".pdf,.docx,.xlsx,.txt,.md,.csv,.json,.ts,.js,.py"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUploadFile(f);
              e.currentTarget.value = '';
            }}
          />
        </label>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {notice && (
          <div className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-sky-800 dark:text-cyan-200">
            {notice}
          </div>
        )}

        {tab === 'current' ? (
          !lastDocumentAnalysis ? (
            <p className="text-center text-slate-400 py-8">Attach a PDF, DOCX, XLSX, CSV, JSON, or code file in chat to inspect extracted text and metadata.</p>
          ) : (
            <>
              <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.03] p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">{lastDocumentAnalysis.fileName}</div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {lastDocumentAnalysis.format.toUpperCase()} · {lastDocumentAnalysis.wordCount} words · {lastDocumentAnalysis.lineCount} lines
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(lastDocumentAnalysis.extractedText)}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  Copy Text
                </button>
              </div>
              <pre className="whitespace-pre-wrap rounded-xl bg-slate-950 text-slate-100 p-3 font-mono text-[11px] max-h-80 overflow-auto select-text">
                {lastDocumentAnalysis.extractedText}
              </pre>
            </>
          )
        ) : (
          <>
            <form onSubmit={(e) => void handleSemanticSearch(e)} className="flex gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Semantic vector search across indexed docs..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium disabled:opacity-50"
              >
                Search
              </button>
            </form>

            {searchMatches.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Top Retrieved Passages</div>
                {searchMatches.map((m, idx) => (
                  <div key={idx} className="rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-2 space-y-1">
                    <div className="font-mono text-[10.5px] text-sky-700 dark:text-cyan-300">
                      {m.fileName} · {m.pageOrSection} · score {m.score.toFixed(2)}
                    </div>
                    <p className="text-[11px] text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{m.content.slice(0, 320)}</p>
                  </div>
                ))}
              </div>
            )}

            {docs.length === 0 ? (
              <p className="text-center text-slate-400 py-6">No documents indexed yet. Click Index File above or attach files in chat.</p>
            ) : (
              <div className="space-y-1.5">
                {docs.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-lg border border-slate-200/75 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.025] p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">{d.fileName}</div>
                      <div className="text-[10.5px] font-mono text-slate-500">
                        {d.format.toUpperCase()} · {d.wordCount} words · {d.chunkCount} chunks
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleStudyNotes(d.id)}
                        className="px-2 py-1 rounded bg-sky-500/15 text-sky-700 dark:text-cyan-300 text-[10.5px] font-medium inline-flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        Notes/Quiz
                      </button>
                      <button
                        type="button"
                        aria-label="Delete indexed document"
                        onClick={async () => {
                          await fetch(`/api/kb/documents/${encodeURIComponent(d.id)}`, {
                            method: 'DELETE',
                            headers: getScopedAuthHeaders(),
                          });
                          await loadDocs();
                        }}
                        className="p-1 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {docs.length >= 2 && (
              <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] p-2.5 space-y-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Compare Two Documents</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={compareDocA}
                    onChange={(e) => setCompareDocA(e.target.value)}
                    aria-label="First document"
                    className="px-2 py-1 rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324] text-[11px]"
                  >
                    <option value="">Select Doc A</option>
                    {docs.map((d) => (
                      <option key={d.id} value={d.id}>{d.fileName}</option>
                    ))}
                  </select>
                  <select
                    value={compareDocB}
                    onChange={(e) => setCompareDocB(e.target.value)}
                    aria-label="Second document"
                    className="px-2 py-1 rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324] text-[11px]"
                  >
                    <option value="">Select Doc B</option>
                    {docs.map((d) => (
                      <option key={d.id} value={d.id}>{d.fileName}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={busy || !compareDocA || !compareDocB || compareDocA === compareDocB}
                  onClick={() => void handleCompare()}
                  className="w-full py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium disabled:opacity-50"
                >
                  Compare Selected
                </button>
              </div>
            )}

            {studyOutput && (
              <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-950 text-slate-100 p-3 whitespace-pre-wrap text-[11.5px] leading-relaxed">
                {studyOutput}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

const DataChartWidgetBody: React.FC = () => {
  const [rawInput, setRawInput] = useState(
    'Mon, 42\nTue, 68\nWed, 54\nThu, 81\nFri, 93\nSat, 74'
  );
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');

  const points = useMemo(() => {
    const trimmed = rawInput.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed
            .map((row: any, i: number) => ({
              label: String(row.label ?? row.name ?? row.x ?? `#${i + 1}`),
              value: Number(row.value ?? row.y ?? 0),
            }))
            .filter((p) => Number.isFinite(p.value));
        }
      } catch {
        return [];
      }
    }
    return trimmed
      .split(/\r?\n/)
      .map((line) => line.split(/[,\t|]/))
      .filter((cols) => cols.length >= 2)
      .map((cols) => ({
        label: cols[0].trim(),
        value: Number(cols[1].trim()),
      }))
      .filter((p) => p.label && Number.isFinite(p.value));
  }, [rawInput]);

  const maxVal = Math.max(1, ...points.map((p) => p.value));

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500 dark:text-slate-400">CSV (`label, value`) or JSON array</span>
        <div className="flex rounded-md border border-slate-200 dark:border-white/10 overflow-hidden">
          <button
            type="button"
            onClick={() => setChartType('bar')}
            className={`px-2.5 py-1 text-[11px] ${chartType === 'bar' ? 'bg-sky-600 text-white' : ''}`}
          >
            Bar
          </button>
          <button
            type="button"
            onClick={() => setChartType('line')}
            className={`px-2.5 py-1 text-[11px] ${chartType === 'line' ? 'bg-sky-600 text-white' : ''}`}
          >
            Line
          </button>
        </div>
      </div>

      <textarea
        rows={4}
        value={rawInput}
        onChange={(e) => setRawInput(e.target.value)}
        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 font-mono text-[11px] text-slate-900 dark:text-cyan-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
      />

      {points.length === 0 ? (
        <div className="text-center text-slate-400 py-8">Enter valid CSV or JSON numeric series to plot.</div>
      ) : (
        <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-black/30 p-3">
          <svg viewBox="0 0 420 200" className="w-full h-44">
            <line x1="36" y1="168" x2="404" y2="168" stroke="currentColor" strokeOpacity="0.2" />
            {chartType === 'bar' ? (
              points.map((pt, i) => {
                const slot = 360 / points.length;
                const barW = Math.max(12, Math.min(44, slot * 0.62));
                const x = 40 + i * slot + (slot - barW) / 2;
                const h = Math.max(2, (Math.max(0, pt.value) / maxVal) * 136);
                const y = 168 - h;
                return (
                  <g key={`${pt.label}-${i}`}>
                    <rect x={x} y={y} width={barW} height={h} rx="4" fill="#0ea5e9" fillOpacity="0.82" />
                    <text x={x + barW / 2} y={y - 5} textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.8">
                      {pt.value}
                    </text>
                    <text x={x + barW / 2} y="184" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.65">
                      {pt.label.slice(0, 8)}
                    </text>
                  </g>
                );
              })
            ) : (
              <>
                <polyline
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth="2.5"
                  points={points
                    .map((pt, i) => {
                      const x = points.length === 1 ? 220 : 48 + (i / (points.length - 1)) * 340;
                      const y = 168 - (Math.max(0, pt.value) / maxVal) * 136;
                      return `${x},${y}`;
                    })
                    .join(' ')}
                />
                {points.map((pt, i) => {
                  const x = points.length === 1 ? 220 : 48 + (i / (points.length - 1)) * 340;
                  const y = 168 - (Math.max(0, pt.value) / maxVal) * 136;
                  return (
                    <g key={`${pt.label}-${i}`}>
                      <circle cx={x} cy={y} r="4" fill="#38bdf8" />
                      <text x={x} y={y - 8} textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.8">
                        {pt.value}
                      </text>
                      <text x={x} y="184" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.65">
                        {pt.label.slice(0, 8)}
                      </text>
                    </g>
                  );
                })}
              </>
            )}
          </svg>
        </div>
      )}
    </div>
  );
};

interface JarvisWidgetsHubProps {
  widgets: Record<string, WidgetWindowState>;
  onFocus: (id: string) => void;
  onClose: (id: string) => void;
  onMinimize: (id: string) => void;
  onToggleMaximize: (id: string) => void;
  onResetLayout: (id: string) => void;
  onUpdateBounds: (id: string, bounds: WidgetBounds) => void;
  sessionId?: string;
  activeCodeArtifact?: CodeArtifactPayload | null;
  codeArtifacts?: CodeArtifactPayload[];
  onSelectCodeArtifact?: (artifact: CodeArtifactPayload) => void;
  researchReport?: ResearchReport | null;
  lastDocumentAnalysis?: DocumentAnalysisResult | null;
  conversationSummary?: ConversationSummaryRecord | null;
  onRefreshSummary?: () => void;
  activeProviderName?: string | null;
  lastLatencyMs?: number | null;
  turnCount?: number;
  connectionState?: BackendConnectionState;
  intelligenceMode?: IntelligenceMode;
  gmailConnected?: boolean;
  canReadCalendar?: boolean;
  canWriteCalendar?: boolean;
  onConnectCalendar?: () => void;
  handTrackingState?: HandTrackingFrame;
  handCalibration?: HandCalibrationConfig;
  onUpdateHandCalibration?: (patch: Partial<HandCalibrationConfig>) => void;
  onStartHandControl?: () => Promise<void>;
  onStopHandControl?: () => void;
  onBindHandCanvas?: (canvas: HTMLCanvasElement | null) => void;
  activeProjectId?: string | null;
  onChangeActiveProject?: (projectId: string | null) => void;
}

export const JarvisWidgetsHub: React.FC<JarvisWidgetsHubProps> = ({
  widgets,
  onFocus,
  onClose,
  onMinimize,
  onToggleMaximize,
  onResetLayout,
  onUpdateBounds,
  sessionId = 'default',
  activeCodeArtifact,
  codeArtifacts = [],
  onSelectCodeArtifact,
  researchReport,
  lastDocumentAnalysis,
  conversationSummary,
  onRefreshSummary,
  activeProviderName,
  lastLatencyMs,
  turnCount,
  connectionState,
  intelligenceMode,
  gmailConnected = false,
  canReadCalendar = false,
  canWriteCalendar = false,
  onConnectCalendar,
  handTrackingState,
  handCalibration,
  onUpdateHandCalibration,
  onStartHandControl,
  onStopHandControl,
  onBindHandCanvas,
  activeProjectId = null,
  onChangeActiveProject,
}) => {
  const wrap = (id: string, icon: React.ReactNode, subtitle: string, body: React.ReactNode) => {
    const win = widgets[id];
    if (!win) return null;
    return (
      <FloatingWidgetWindow
        key={id}
        windowState={win}
        headerIcon={icon}
        headerSubtitle={subtitle}
        onFocus={() => onFocus(id)}
        onClose={() => onClose(id)}
        onMinimize={() => onMinimize(id)}
        onToggleMaximize={() => onToggleMaximize(id)}
        onResetLayout={() => onResetLayout(id)}
        onUpdateBounds={(b) => onUpdateBounds(id, b)}
      >
        {body}
      </FloatingWidgetWindow>
    );
  };

  return (
    <>
      {wrap('clock', <Clock className="w-4 h-4 text-sky-500 shrink-0" />, 'Global Time & Stopwatch', <ClockWidgetBody />)}
      {wrap('calculator', <Calculator className="w-4 h-4 text-sky-500 shrink-0" />, 'Safe Expression Evaluator', <CalculatorWidgetBody />)}
      {wrap('weather', <CloudSun className="w-4 h-4 text-sky-500 shrink-0" />, 'Open-Meteo Telemetry', <WeatherWidgetBody />)}
      {wrap(
        'calendar',
        <Calendar className="w-4 h-4 text-sky-500 shrink-0" />,
        gmailConnected && canReadCalendar ? 'Google Calendar v3' : 'OAuth Connection',
        <CalendarWidgetBody
          gmailConnected={gmailConnected}
          canReadCalendar={canReadCalendar}
          canWriteCalendar={canWriteCalendar}
          onConnectCalendar={() => onConnectCalendar?.()}
        />
      )}
      {wrap('tasks_notes', <CheckSquare className="w-4 h-4 text-sky-500 shrink-0" />, 'Persistent Productivity', <TasksNotesWidgetBody />)}
      {wrap(
        'image_studio',
        <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />,
        'Nano Banana 3 & Flash Image',
        <ImageStudioWidgetBody sessionId={sessionId} />
      )}
      {handTrackingState && handCalibration && wrap(
        'hand_control',
        <Hand className="w-4 h-4 text-sky-500 shrink-0" />,
        handTrackingState.active ? 'MediaPipe Tracking Active' : 'Camera Off',
        <HandControlWidgetBody
          trackingState={handTrackingState}
          calibration={handCalibration}
          onUpdateCalibration={(patch) => onUpdateHandCalibration?.(patch)}
          onStart={async () => {
            await onStartHandControl?.();
          }}
          onStop={() => onStopHandControl?.()}
          onBindPreviewCanvas={(c) => onBindHandCanvas?.(c)}
        />
      )}
      {wrap(
        'code_preview',
        <Code2 className="w-4 h-4 text-sky-500 shrink-0" />,
        activeCodeArtifact ? `${activeCodeArtifact.title} · ${activeCodeArtifact.language}` : 'Sandboxed Viewer',
        <CodePreviewWidgetBody
          artifacts={codeArtifacts}
          activeArtifact={activeCodeArtifact}
          onSelectArtifact={onSelectCodeArtifact}
        />
      )}
      {wrap(
        'research_viewer',
        <Globe className="w-4 h-4 text-sky-500 shrink-0" />,
        researchReport ? `${researchReport.sourcesCount} sources · ${researchReport.verificationStatus}` : 'Live Verification & History',
        <ResearchViewerWidgetBody researchReport={researchReport} />
      )}
      {wrap(
        'document_viewer',
        <FileText className="w-4 h-4 text-sky-500 shrink-0" />,
        lastDocumentAnalysis ? `${lastDocumentAnalysis.fileName} (${lastDocumentAnalysis.format.toUpperCase()})` : 'RAG & Study Studio',
        <DocumentViewerWidgetBody lastDocumentAnalysis={lastDocumentAnalysis} />
      )}
      {wrap(
        'system_status',
        <Activity className="w-4 h-4 text-sky-500 shrink-0" />,
        'Live Runtime Health & Agents',
        <SystemStatusWidgetBody
          activeProviderName={activeProviderName}
          lastLatencyMs={lastLatencyMs}
          turnCount={turnCount}
          connectionState={connectionState}
          intelligenceMode={intelligenceMode}
        />
      )}
      {wrap(
        'conversation_summary',
        <MessageSquareText className="w-4 h-4 text-sky-500 shrink-0" />,
        'Conversation Digest',
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
          {!conversationSummary ? (
            <div className="text-center text-slate-400 py-8 space-y-3">
              <p>No summary stored for this session yet.</p>
              {onRefreshSummary && (
                <button
                  type="button"
                  onClick={onRefreshSummary}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium"
                >
                  Load Session History
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.03] p-3 space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  Summary · {conversationSummary.turnCount} turns
                </div>
                <p className="text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap select-text">
                  {conversationSummary.summary}
                </p>
              </div>
              {conversationSummary.keyTopics.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {conversationSummary.keyTopics.map((topic: string) => (
                    <span
                      key={topic}
                      className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-cyan-300 text-[11px]"
                    >
                      {topic}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {wrap('data_chart', <BarChart3 className="w-4 h-4 text-sky-500 shrink-0" />, 'SVG Chart Visualizer', <DataChartWidgetBody />)}
      {wrap('workspace_tasks', <Layers className="w-4 h-4 text-sky-500 shrink-0" />, 'Multi-Step Agent Execution', <WorkspaceTasksWidgetBody sessionId={sessionId} />)}
      {wrap('flow_automation', <GitBranch className="w-4 h-4 text-sky-500 shrink-0" />, 'DAG Flow & Dry-Run Engine', <FlowAutomationWidgetBody />)}
      {wrap('knowledge_graph', <Search className="w-4 h-4 text-sky-500 shrink-0" />, 'Graph, Data Lab & Model Eval', <KnowledgeGraphWidgetBody />)}
      {wrap('system_center', <ShieldAlert className="w-4 h-4 text-sky-500 shrink-0" />, 'Digital Twin, Self-Heal & Plugins', <SystemCenterWidgetBody />)}
      {wrap('mission_control', <Bot className="w-4 h-4 text-sky-500 shrink-0" />, '20-Agent Autonomous DAG Engine', <MissionControlWidgetBody sessionId={sessionId} activeProjectId={activeProjectId} />)}
      {wrap('project_continuity', <FolderKanban className="w-4 h-4 text-sky-500 shrink-0" />, 'Infinite Memory & Timeline', <ProjectContinuityWidgetBody activeProjectId={activeProjectId} onSelectActiveProject={onChangeActiveProject} />)}
      {wrap('feature_explorer', <Compass className="w-4 h-4 text-sky-500 shrink-0" />, '100 Categories × 10 Specs', <FeatureExplorerWidgetBody />)}
    </>
  );
};
