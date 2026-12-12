import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FileSpreadsheet,
  FlaskConical,
  GitBranch,
  Layers,
  Pause,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  AutonomousTaskRecord,
  DatasetAnalysisResult,
  DigitalTwinSnapshot,
  ExperimentEvaluationResult,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  PluginDefinitionRecord,
  SystemIncidentRecord,
  WorkflowDefinitionRecord,
  WorkflowExecutionRecord,
} from '../../types';

export const WorkspaceTasksWidgetBody: React.FC<{ sessionId?: string }> = ({ sessionId = 'default' }) => {
  const [tasks, setTasks] = useState<AutonomousTaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [goalInput, setGoalInput] = useState('');
  const [autoStart, setAutoStart] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportedMarkdown, setExportedMarkdown] = useState<{ title: string; md: string } | null>(null);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/workspace/tasks', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load tasks');
      setTasks(Array.isArray(data.tasks) ? data.tasks : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load workspace tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const goal = goalInput.trim();
    if (!goal) return;
    setBusyId('create');
    setErrorMsg(null);
    try {
      const res = await fetch('/api/workspace/tasks', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal, sessionId, autoStart }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not create task');
      setGoalInput('');
      await loadTasks();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to create task.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAction = async (
    task: AutonomousTaskRecord,
    action: 'pause' | 'resume' | 'retry' | 'cancel' | 'delete' | 'export'
  ) => {
    setBusyId(task.id);
    setErrorMsg(null);
    try {
      if (action === 'delete') {
        const res = await fetch(`/api/workspace/tasks/${encodeURIComponent(task.id)}`, {
          method: 'DELETE',
          credentials: 'include',
        });
        if (!res.ok) throw new Error('Delete failed');
        await loadTasks();
        return;
      }
      if (action === 'export') {
        const res = await fetch(`/api/workspace/tasks/${encodeURIComponent(task.id)}/export`, {
          credentials: 'include',
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Export failed');
        setExportedMarkdown({
          title: task.goal.slice(0, 48),
          md: String(data.markdown || ''),
        });
        return;
      }
      const res = await fetch(`/api/workspace/tasks/${encodeURIComponent(task.id)}/${action}`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Action ${action} failed`);
      await loadTasks();
    } catch (err: any) {
      setErrorMsg(err?.message || `Unable to ${action} task.`);
    } finally {
      setBusyId(null);
    }
  };

  const downloadExported = () => {
    if (!exportedMarkdown) return;
    const blob = new Blob([exportedMarkdown.md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exportedMarkdown.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'task-report'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <form onSubmit={handleCreate} className="space-y-2 border-b border-slate-200/80 dark:border-white/[0.08] pb-3">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={goalInput}
            onChange={(e) => setGoalInput(e.target.value)}
            placeholder="Describe a multi-step goal for JEE JARVIS to plan..."
            className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={busyId === 'create' || !goalInput.trim()}
            className="h-9 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 disabled:opacity-50 text-white dark:text-slate-950 font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Plan Task
          </button>
        </div>
        <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoStart}
            onChange={(e) => setAutoStart(e.target.checked)}
            className="rounded border-slate-300 dark:border-white/20 text-sky-600"
          />
          <span>Execute plan steps immediately after planning</span>
        </label>
      </form>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {exportedMarkdown && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-50/70 dark:bg-cyan-950/25 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-sky-900 dark:text-cyan-200 truncate">
              Markdown Export · {exportedMarkdown.title}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={downloadExported}
                className="px-2.5 py-1 rounded-md bg-sky-600 text-white text-[11px] font-medium inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                Save .md
              </button>
              <button
                type="button"
                onClick={() => setExportedMarkdown(null)}
                className="px-2 py-1 rounded-md bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[11px]"
              >
                Close
              </button>
            </div>
          </div>
          <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] text-slate-800 dark:text-slate-200 bg-white/80 dark:bg-black/40 p-2 rounded-lg border border-slate-200 dark:border-white/10">
            {exportedMarkdown.md}
          </pre>
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Tasks ({tasks.length})
        </span>
        <button
          type="button"
          onClick={() => void loadTasks()}
          className="text-[11px] text-sky-700 dark:text-cyan-300 hover:underline inline-flex items-center gap-1"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loading && tasks.length === 0 ? (
        <div className="py-8 text-center text-slate-500 dark:text-slate-400">Loading workspace tasks...</div>
      ) : tasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/15 py-8 px-4 text-center space-y-1.5">
          <div className="font-medium text-slate-800 dark:text-slate-200">No autonomous workspace tasks yet</div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Enter a multi-step goal above to generate a step-by-step execution plan you can pause, resume, retry, or export.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {tasks.map((task) => {
            const doneSteps = task.steps.filter((s) => s.status === 'completed').length;
            const totalSteps = Math.max(1, task.steps.length);
            const pct = Math.round((doneSteps / totalSteps) * 100);
            const isBusy = busyId === task.id;
            return (
              <div
                key={task.id}
                className="rounded-xl border border-slate-200/90 dark:border-white/[0.09] bg-slate-50/80 dark:bg-white/[0.025] p-3 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">{task.goal}</div>
                    {task.resultSummary && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {task.resultSummary}
                      </div>
                    )}
                  </div>
                  <span
                    className={`font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded border shrink-0 tabular-nums ${
                      task.status === 'completed'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : task.status === 'paused' || task.status === 'awaiting_confirmation'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : task.status === 'failed' || task.status === 'cancelled'
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                        : 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-cyan-300'
                    }`}
                  >
                    {task.status} · {doneSteps}/{totalSteps}
                  </span>
                </div>

                <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div className="h-full bg-sky-500 dark:bg-cyan-400 transition-all" style={{ width: `${pct}%` }} />
                </div>

                <div className="space-y-1">
                  {task.steps.map((step, idx) => (
                    <div key={step.id} className="flex items-center justify-between gap-2 text-[11px] py-0.5">
                      <span className="truncate text-slate-700 dark:text-slate-300">
                        <span className="font-mono text-slate-400 mr-1.5">{idx + 1}.</span>
                        {step.description}
                      </span>
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          step.status === 'completed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : step.status === 'failed'
                            ? 'text-rose-600 dark:text-rose-400'
                            : step.status === 'running'
                            ? 'text-sky-600 dark:text-cyan-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {step.status}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70 dark:border-white/[0.06]">
                  {task.status !== 'paused' && task.status !== 'completed' && task.status !== 'cancelled' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAction(task, 'pause')}
                      className="px-2 py-1 rounded-md border border-slate-300 dark:border-white/15 hover:bg-slate-200/70 dark:hover:bg-white/10 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Pause className="w-3 h-3" /> Pause
                    </button>
                  )}
                  {(task.status === 'paused' || task.status === 'pending' || task.status === 'awaiting_confirmation') && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAction(task, 'resume')}
                      className="px-2 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Play className="w-3 h-3" /> {task.status === 'awaiting_confirmation' ? 'Approve & Run' : 'Resume'}
                    </button>
                  )}
                  {task.steps.some((s) => s.status === 'failed') && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAction(task, 'retry')}
                      className="px-2 py-1 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" /> Retry Failed
                    </button>
                  )}
                  {task.status !== 'cancelled' && task.status !== 'completed' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleAction(task, 'cancel')}
                      className="px-2 py-1 rounded-md border border-slate-300 dark:border-white/15 hover:bg-rose-500/15 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <XCircle className="w-3 h-3" /> Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleAction(task, 'export')}
                    className="px-2 py-1 rounded-md border border-slate-300 dark:border-white/15 hover:bg-sky-500/15 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" /> Export MD
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleAction(task, 'delete')}
                    className="ml-auto px-2 py-1 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-[11px] inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" /> Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const FlowAutomationWidgetBody: React.FC = () => {
  const [workflows, setWorkflows] = useState<WorkflowDefinitionRecord[]>([]);
  const [executions, setExecutions] = useState<WorkflowExecutionRecord[]>([]);
  const [nlInput, setNlInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingConfirmWf, setPendingConfirmWf] = useState<WorkflowDefinitionRecord | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workflows', { credentials: 'include' });
      const data = await res.json();
      const list = Array.isArray(data.workflows) ? data.workflows : [];
      setWorkflows(list);
      setExecutions(Array.isArray(data.executions) ? data.executions : []);
      if (!selectedId && list.length > 0) setSelectedId(list[0].id);
    } catch (err: any) {
      setStatusMessage(err?.message || 'Unable to load workflows.');
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedWorkflow = useMemo(
    () => workflows.find((w) => w.id === selectedId) || workflows[0] || null,
    [selectedId, workflows]
  );

  const handleParseAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = nlInput.trim();
    if (!text) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const parseRes = await fetch('/api/workflows/parse', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: text }),
      });
      const parsed = await parseRes.json();
      if (!parseRes.ok || !parsed.draft) {
        throw new Error(parsed?.validation?.error || parsed?.error || 'Could not parse workflow');
      }

      const saveRes = await fetch('/api/workflows', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.draft),
      });
      const saved = await saveRes.json();
      if (!saveRes.ok) throw new Error(saved?.error || 'Failed to save workflow');
      setNlInput('');
      setSelectedId(saved.workflow?.id || null);
      setStatusMessage(`Created DAG workflow "${saved.workflow?.name || 'Custom Flow'}".`);
      await loadAll();
    } catch (err: any) {
      setStatusMessage(err?.message || 'Workflow creation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRun = async (wf: WorkflowDefinitionRecord, dryRun: boolean, confirmed: boolean) => {
    setBusy(true);
    setStatusMessage(null);
    setPendingConfirmWf(null);
    try {
      const res = await fetch(`/api/workflows/${encodeURIComponent(wf.id)}/run`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun, confirmed }),
      });
      const data = await res.json();
      if (!res.ok && !data.execution) throw new Error(data?.error || 'Run failed');
      if (data.execution?.status === 'awaiting_approval') {
        setPendingConfirmWf(wf);
        setStatusMessage(`"${wf.name}" contains guarded actions and requires explicit confirmation.`);
      } else {
        setStatusMessage(
          `${dryRun ? 'Dry-run' : 'Execution'} ${data.execution?.status || 'done'} (${data.execution?.nodeLogs?.length || 0} nodes).`
        );
      }
      await loadAll();
    } catch (err: any) {
      setStatusMessage(err?.message || 'Execution error.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (wf: WorkflowDefinitionRecord) => {
    setBusy(true);
    try {
      await fetch(`/api/workflows/${encodeURIComponent(wf.id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !wf.enabled }),
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <form onSubmit={handleParseAndSave} className="flex items-center gap-2 border-b border-slate-200/80 dark:border-white/[0.08] pb-3">
        <input
          type="text"
          value={nlInput}
          onChange={(e) => setNlInput(e.target.value)}
          placeholder="e.g. Research quantum computing updates, summarize notes, and schedule reminder"
          className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500 dark:focus:border-cyan-400"
        />
        <button
          type="submit"
          disabled={busy || !nlInput.trim()}
          className="h-9 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 disabled:opacity-50 text-white dark:text-slate-950 font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
        >
          <GitBranch className="w-3.5 h-3.5" />
          Build DAG
        </button>
      </form>

      {statusMessage && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sky-900 dark:text-cyan-200">
          {statusMessage}
        </div>
      )}

      {pendingConfirmWf && (
        <div className="rounded-xl border border-amber-400/50 bg-amber-50/90 dark:bg-amber-950/35 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Confirm running guarded workflow "{pendingConfirmWf.name}"?</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleRun(pendingConfirmWf, false, true)}
              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium whitespace-nowrap"
            >
              Approve & Execute
            </button>
            <button
              type="button"
              onClick={() => setPendingConfirmWf(null)}
              className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <div className="md:col-span-2 space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Workflows ({workflows.length})
          </div>
          {loading && workflows.length === 0 ? (
            <div className="py-6 text-slate-400">Loading...</div>
          ) : (
            workflows.map((wf) => (
              <button
                key={wf.id}
                type="button"
                onClick={() => setSelectedId(wf.id)}
                className={`w-full text-left rounded-xl border px-3 py-2 transition-colors ${
                  selectedWorkflow?.id === wf.id
                    ? 'border-sky-500/50 bg-sky-500/10 dark:border-cyan-400/50 dark:bg-cyan-500/10'
                    : 'border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-slate-100 truncate">{wf.name}</span>
                  <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                    {wf.nodes.length} nodes
                  </span>
                </div>
                <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {wf.triggerType} · {wf.enabled ? 'Enabled' : 'Disabled'}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="md:col-span-3 space-y-2.5">
          {selectedWorkflow ? (
            <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.09] bg-slate-50/80 dark:bg-white/[0.025] p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 dark:border-white/[0.06] pb-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-white truncate">{selectedWorkflow.name}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{selectedWorkflow.description}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggle(selectedWorkflow)}
                    className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-white/15 text-[11px] font-medium"
                  >
                    {selectedWorkflow.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRun(selectedWorkflow, true, false)}
                    className="px-2.5 py-1 rounded-md border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-cyan-300 text-[11px] font-medium whitespace-nowrap"
                  >
                    Dry-Run
                  </button>
                  <button
                    type="button"
                    disabled={busy || !selectedWorkflow.enabled}
                    onClick={() => void handleRun(selectedWorkflow, false, false)}
                    className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 disabled:opacity-50 text-white dark:text-slate-950 text-[11px] font-medium whitespace-nowrap"
                  >
                    Execute
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Validated DAG Pipeline ({selectedWorkflow.edges.length} edges)
                </div>
                <div className="space-y-1.5">
                  {selectedWorkflow.nodes.map((node, i) => (
                    <div
                      key={node.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-white/10 bg-white/80 dark:bg-black/30 px-2.5 py-1.5"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-mono text-[10px] text-sky-600 dark:text-cyan-400 tabular-nums">
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{node.label}</div>
                          <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {node.type}
                          </div>
                        </div>
                      </div>
                      {node.requiresApproval && (
                        <span className="font-mono text-[10px] text-amber-600 dark:text-amber-300 shrink-0">
                          GUARDED
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-slate-400">Select or build a workflow DAG.</div>
          )}

          {executions.length > 0 && (
            <div className="space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Recent Runs
              </div>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {executions.map((ex) => {
                  const wfName = workflows.find((w) => w.id === ex.workflowId)?.name || ex.workflowId;
                  return (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] text-[11px]"
                    >
                      <span className="truncate text-slate-800 dark:text-slate-200">
                        {wfName} {ex.dryRun ? '(Dry-Run)' : ''}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums shrink-0">
                        {ex.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const SAMPLE_CSV = `topic,attempts,accuracy_pct,avg_time_sec
Electrostatics,42,84,58
Rotational Motion,35,54,112
Organic Mechanisms,48,79,64
Chemical Equilibrium,30,49,125
Definite Integration,40,88,52`;

export const KnowledgeGraphWidgetBody: React.FC = () => {
  const [tab, setTab] = useState<'graph' | 'data_studio'>('graph');
  const [nodes, setNodes] = useState<KnowledgeGraphNode[]>([]);
  const [edges, setEdges] = useState<KnowledgeGraphEdge[]>([]);
  const [nodeType, setNodeType] = useState<string>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedNode, setSelectedNode] = useState<KnowledgeGraphNode | null>(null);
  const [graphLoading, setGraphLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);

  const [datasetText, setDatasetText] = useState(SAMPLE_CSV);
  const [datasetFormat, setDatasetFormat] = useState<'auto' | 'csv' | 'json'>('auto');
  const [analysis, setAnalysis] = useState<DatasetAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const loadGraph = useCallback(async () => {
    setGraphLoading(true);
    try {
      const qs = new URLSearchParams();
      if (nodeType !== 'all') qs.set('nodeType', nodeType);
      if (searchText.trim()) qs.set('query', searchText.trim());
      const res = await fetch(`/api/knowledge-graph?${qs.toString()}`, { credentials: 'include' });
      const data = await res.json();
      setNodes(Array.isArray(data.nodes) ? data.nodes : []);
      setEdges(Array.isArray(data.edges) ? data.edges : []);
    } finally {
      setGraphLoading(false);
    }
  }, [nodeType, searchText]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  const handleRebuild = async () => {
    setRebuilding(true);
    try {
      await fetch('/api/knowledge-graph/rebuild', { method: 'POST', credentials: 'include' });
      await loadGraph();
    } finally {
      setRebuilding(false);
    }
  };

  const handleAnalyzeDataset = async () => {
    setAnalyzing(true);
    setDataError(null);
    try {
      const res = await fetch('/api/data-studio/analyze', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: datasetText,
          format: datasetFormat === 'auto' ? undefined : datasetFormat,
        }),
      });
      const data: DatasetAnalysisResult = await res.json();
      if (!res.ok || !data.ok) throw new Error(data?.error || 'Analysis failed');
      setAnalysis(data);
    } catch (err: any) {
      setDataError(err?.message || 'Unable to analyze dataset.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleUploadDatasetFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setDatasetText(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const graphPositions = useMemo(() => {
    const visible = nodes.slice(0, 24);
    const map = new Map<string, { x: number; y: number }>();
    const cx = 240;
    const cy = 125;
    visible.forEach((n, idx) => {
      const angle = (idx / Math.max(1, visible.length)) * Math.PI * 2;
      const r = idx % 2 === 0 ? 94 : 58;
      map.set(n.id, {
        x: Math.round(cx + Math.cos(angle) * r * 1.4),
        y: Math.round(cy + Math.sin(angle) * r),
      });
    });
    return { visible, map };
  }, [nodes]);

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter((e) => e.fromNodeId === selectedNode.id || e.toNodeId === selectedNode.id);
  }, [edges, selectedNode]);

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-white/[0.08] pb-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('graph')}
            className={`px-3 py-1.5 rounded-lg font-medium inline-flex items-center gap-1.5 transition-colors ${
              tab === 'graph'
                ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                : 'bg-slate-100 dark:bg-white/[0.05] text-slate-700 dark:text-slate-300'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Knowledge Graph
          </button>
          <button
            type="button"
            onClick={() => setTab('data_studio')}
            className={`px-3 py-1.5 rounded-lg font-medium inline-flex items-center gap-1.5 transition-colors ${
              tab === 'data_studio'
                ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                : 'bg-slate-100 dark:bg-white/[0.05] text-slate-700 dark:text-slate-300'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Data Studio
          </button>
        </div>

        {tab === 'graph' && (
          <button
            type="button"
            disabled={rebuilding}
            onClick={() => void handleRebuild()}
            className="px-2.5 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-cyan-300 font-medium inline-flex items-center gap-1 whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${rebuilding ? 'animate-spin' : ''}`} />
            Rebuild Graph
          </button>
        )}
      </div>

      {tab === 'graph' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Filter nodes by concept, document, topic..."
                className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100"
              />
            </div>
            <select
              value={nodeType}
              onChange={(e) => setNodeType(e.target.value)}
              aria-label="Filter node type"
              className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200"
            >
              <option value="all">All Types</option>
              <option value="document">Documents</option>
              <option value="research">Research</option>
              <option value="topic">Topics</option>
              <option value="jee_chapter">JEE Chapters</option>
              <option value="task">Tasks</option>
              <option value="concept">Concepts</option>
            </select>
          </div>

          {graphLoading ? (
            <div className="py-8 text-center text-slate-400">Indexing semantic graph...</div>
          ) : nodes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/15 py-8 px-4 text-center space-y-2">
              <div className="font-medium text-slate-800 dark:text-slate-200">No graph nodes indexed yet</div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Upload documents, run research, or create workspace tasks, then click Rebuild Graph.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-950/90 p-2 overflow-hidden">
                <svg viewBox="0 0 480 250" className="w-full h-52">
                  {edges.slice(0, 60).map((edge) => {
                    const a = graphPositions.map.get(edge.fromNodeId);
                    const b = graphPositions.map.get(edge.toNodeId);
                    if (!a || !b) return null;
                    const active = selectedNode && (edge.fromNodeId === selectedNode.id || edge.toNodeId === selectedNode.id);
                    return (
                      <line
                        key={edge.id}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke="#38bdf8"
                        strokeOpacity={active ? 0.85 : 0.25}
                        strokeWidth={active ? 1.8 : 1}
                      />
                    );
                  })}
                  {graphPositions.visible.map((node) => {
                    const pos = graphPositions.map.get(node.id);
                    if (!pos) return null;
                    const isSel = selectedNode?.id === node.id;
                    const color =
                      node.nodeType === 'document'
                        ? '#38bdf8'
                        : node.nodeType === 'research'
                        ? '#a78bfa'
                        : node.nodeType === 'jee_chapter'
                        ? '#34d399'
                        : node.nodeType === 'task'
                        ? '#fbbf24'
                        : '#94a3b8';
                    return (
                      <g key={node.id} onClick={() => setSelectedNode(node)} className="cursor-pointer">
                        <circle
                          cx={pos.x}
                          cy={pos.y}
                          r={isSel ? 9 : 6.5}
                          fill={color}
                          stroke={isSel ? '#ffffff' : '#0f172a'}
                          strokeWidth={isSel ? 2 : 1.2}
                        />
                        <text
                          x={pos.x}
                          y={pos.y + 16}
                          textAnchor="middle"
                          fill="#cbd5e1"
                          fontSize="8.5"
                          fontFamily="IBM Plex Mono, monospace"
                        >
                          {node.label.slice(0, 18)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {selectedNode && (
                <div className="rounded-xl border border-sky-500/35 bg-sky-50/70 dark:bg-cyan-950/20 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{selectedNode.label}</span>
                    <span className="font-mono text-[10px] uppercase text-sky-700 dark:text-cyan-300">
                      {selectedNode.nodeType} · {connectedEdges.length} links
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">{selectedNode.summary || 'Indexed node'}</p>
                </div>
              )}

              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Showing {nodes.length} nodes · {edges.length} semantic edges
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-white/[0.04] cursor-pointer inline-flex items-center gap-1.5 hover:border-sky-500">
                <Upload className="w-3.5 h-3.5" />
                <span>Load CSV/JSON</span>
                <input type="file" accept=".csv,.json,.txt" onChange={handleUploadDatasetFile} className="hidden" />
              </label>
              <select
                value={datasetFormat}
                onChange={(e) => setDatasetFormat(e.target.value as any)}
                aria-label="Dataset format"
                className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10"
              >
                <option value="auto">Auto</option>
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </select>
            </div>
            <button
              type="button"
              disabled={analyzing || !datasetText.trim()}
              onClick={() => void handleAnalyzeDataset()}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 disabled:opacity-50 text-white dark:text-slate-950 font-medium whitespace-nowrap"
            >
              {analyzing ? 'Analyzing...' : 'Profile & Clean Dataset'}
            </button>
          </div>

          <textarea
            value={datasetText}
            onChange={(e) => setDatasetText(e.target.value)}
            rows={5}
            aria-label="CSV or JSON dataset input"
            className="w-full rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 p-2.5 font-mono text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
          />

          {dataError && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-200">
              {dataError}
            </div>
          )}

          {analysis && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                <div className="rounded-lg border border-slate-200 dark:border-white/10 p-2 bg-slate-50 dark:bg-white/[0.02]">
                  <div className="text-[10px] text-slate-500">ROWS</div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{analysis.rowCount}</div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-white/10 p-2 bg-slate-50 dark:bg-white/[0.02]">
                  <div className="text-[10px] text-slate-500">COLUMNS</div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{analysis.columnCount}</div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-white/10 p-2 bg-slate-50 dark:bg-white/[0.02]">
                  <div className="text-[10px] text-slate-500">DUPLICATES</div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{analysis.duplicateRowCount}</div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
                <table className="w-full text-left border-collapse font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 bg-slate-100/80 dark:bg-white/[0.04] text-slate-500">
                      <th className="py-1.5 px-2">Column</th>
                      <th className="py-1.5 px-2">Type</th>
                      <th className="py-1.5 px-2 text-right">Nulls</th>
                      <th className="py-1.5 px-2 text-right">Mean</th>
                      <th className="py-1.5 px-2 text-right">StdDev</th>
                      <th className="py-1.5 px-2 text-right">Outliers</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.columns.map((col) => {
                      const outlierCount = col.anomalyIndices?.length || 0;
                      return (
                        <tr key={col.name} className="border-b border-slate-100 dark:border-white/[0.05] last:border-0">
                          <td className="py-1.5 px-2 font-medium text-slate-900 dark:text-slate-100">{col.name}</td>
                          <td className="py-1.5 px-2 text-slate-500">{col.inferredType}</td>
                          <td className="py-1.5 px-2 text-right">{col.nullCount}</td>
                          <td className="py-1.5 px-2 text-right">{col.mean !== undefined && col.mean !== null ? col.mean.toFixed(2) : '—'}</td>
                          <td className="py-1.5 px-2 text-right">{col.stdDev !== undefined && col.stdDev !== null ? col.stdDev.toFixed(2) : '—'}</td>
                          <td className={`py-1.5 px-2 text-right ${outlierCount > 0 ? 'text-amber-600 dark:text-amber-300 font-semibold' : ''}`}>
                            {outlierCount}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const SystemCenterWidgetBody: React.FC = () => {
  const [tab, setTab] = useState<'twin' | 'incidents' | 'plugins' | 'lab'>('twin');
  const [twin, setTwin] = useState<DigitalTwinSnapshot | null>(null);
  const [incidents, setIncidents] = useState<SystemIncidentRecord[]>([]);
  const [plugins, setPlugins] = useState<PluginDefinitionRecord[]>([]);
  const [evalRuns, setEvalRuns] = useState<ExperimentEvaluationResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [healResult, setHealResult] = useState<string | null>(null);

  const [evalPrompt, setEvalPrompt] = useState('Explain Lenz law in electrodynamics concisely.');
  const [selectedEvalProviders, setSelectedEvalProviders] = useState<string[]>(['gemini', 'groq']);
  const [evalBusy, setEvalBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, iRes, pRes, eRes] = await Promise.all([
        fetch('/api/system/digital-twin', { credentials: 'include' }),
        fetch('/api/system/incidents', { credentials: 'include' }),
        fetch('/api/plugins', { credentials: 'include' }),
        fetch('/api/lab/evaluations', { credentials: 'include' }),
      ]);
      const [tData, iData, pData, eData] = await Promise.all([
        tRes.json().catch(() => ({})),
        iRes.json().catch(() => ({})),
        pRes.json().catch(() => ({})),
        eRes.json().catch(() => ({})),
      ]);
      if (tData?.twin) setTwin(tData.twin);
      setIncidents(Array.isArray(iData?.incidents) ? iData.incidents : []);
      setPlugins(Array.isArray(pData?.plugins) ? pData.plugins : []);
      setEvalRuns(Array.isArray(eData?.runs) ? eData.runs : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const runSelfHeal = async (
    action: 'rebuild_knowledge_graph' | 'flush_expired_confirmations' | 'resolve_transient_incidents' | 'seed_default_plugins'
  ) => {
    setHealResult(null);
    try {
      const res = await fetch('/api/system/self-heal', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      setHealResult(data?.summary || (data?.ok ? 'Self-heal action completed.' : data?.error || 'Self-heal failed.'));
      await loadAll();
    } catch (err: any) {
      setHealResult(err?.message || 'Unable to execute self-heal.');
    }
  };

  const resolveIncident = async (id: string) => {
    await fetch(`/api/system/incidents/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'Resolved manually from System Intelligence Center' }),
    });
    await loadAll();
  };

  const togglePlugin = async (plugin: PluginDefinitionRecord) => {
    await fetch(`/api/plugins/${encodeURIComponent(plugin.id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !plugin.enabled }),
    });
    await loadAll();
  };

  const runEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evalPrompt.trim() || selectedEvalProviders.length === 0) return;
    setEvalBusy(true);
    try {
      await fetch('/api/lab/evaluate', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: evalPrompt, providers: selectedEvalProviders }),
      });
      await loadAll();
    } finally {
      setEvalBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-white/[0.08] pb-2">
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: 'twin', label: 'Digital Twin', icon: Cpu },
            { id: 'incidents', label: `Incidents (${incidents.filter((i) => i.status === 'open').length})`, icon: AlertTriangle },
            { id: 'plugins', label: `Plugins (${plugins.length})`, icon: Puzzle },
            { id: 'lab', label: 'Eval Lab', icon: FlaskConical },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as any)}
                className={`px-2.5 py-1.5 rounded-lg font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                  tab === item.id
                    ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-white/[0.05] text-slate-700 dark:text-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="text-sky-700 dark:text-cyan-300 hover:underline inline-flex items-center gap-1 shrink-0"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          Sync
        </button>
      </div>

      {tab === 'twin' && (
        <div className="space-y-3">
          {!twin ? (
            <div className="py-8 text-center text-slate-400">Loading live Digital Twin snapshot...</div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
                <div className="rounded-xl border border-slate-200 dark:border-white/10 p-2.5 bg-slate-50 dark:bg-white/[0.02]">
                  <div className="text-[10px] text-slate-500">OPEN INCIDENTS</div>
                  <div className={`text-base font-semibold ${twin.recentOpenIncidents > 0 ? 'text-amber-600 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {twin.recentOpenIncidents}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-white/10 p-2.5 bg-slate-50 dark:bg-white/[0.02]">
                  <div className="text-[10px] text-slate-500">ACTIVE TASKS</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-white">{twin.activeTasksCount}</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-white/10 p-2.5 bg-slate-50 dark:bg-white/[0.02]">
                  <div className="text-[10px] text-slate-500">SPECIALIST AGENTS</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-white">{twin.agentCount}</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-white/10 p-2.5 bg-slate-50 dark:bg-white/[0.02]">
                  <div className="text-[10px] text-slate-500">BUILT-IN PLUGINS</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-white">{twin.builtinPluginsCount}</div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-white/10 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Storage Row Counts ({twin.runtime})
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                    {new Date(twin.generatedAt).toLocaleTimeString()}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
                  {Object.entries(twin.databaseCounts || {}).map(([tbl, cnt]) => (
                    <div key={tbl} className="flex items-center justify-between border-b border-slate-100 dark:border-white/[0.04] py-0.5">
                      <span className="text-slate-500 truncate">{tbl}</span>
                      <span className="text-slate-900 dark:text-slate-100 font-medium">{cnt}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'incidents' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.02] p-3 space-y-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-sky-500" />
              Bounded Safe Self-Heal Actions
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'rebuild_knowledge_graph', label: 'Rebuild Knowledge Graph' },
                { id: 'flush_expired_confirmations', label: 'Flush Expired Approvals' },
                { id: 'resolve_transient_incidents', label: 'Resolve Transient Warnings' },
                { id: 'seed_default_plugins', label: 'Verify Core Plugins' },
              ].map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => void runSelfHeal(btn.id as any)}
                  className="px-2.5 py-1 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-sky-800 dark:text-cyan-200 text-[11px] font-medium whitespace-nowrap"
                >
                  {btn.label}
                </button>
              ))}
            </div>
            {healResult && (
              <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">{healResult}</div>
            )}
          </div>

          {incidents.length === 0 ? (
            <div className="py-6 text-center text-slate-400">No recorded incidents.</div>
          ) : (
            <div className="space-y-1.5">
              {incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="rounded-xl border border-slate-200 dark:border-white/10 p-2.5 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-[10px] uppercase px-1.5 py-0.5 rounded ${
                          inc.severity === 'critical' || inc.severity === 'error'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {inc.severity}
                      </span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">{inc.title || inc.source}</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{inc.message}</p>
                    {inc.resolutionNote && (
                      <p className="text-[10.5px] text-emerald-600 dark:text-emerald-400">
                        {inc.status}: {inc.resolutionNote}
                      </p>
                    )}
                  </div>
                  {inc.status === 'open' ? (
                    <button
                      type="button"
                      onClick={() => void resolveIncident(inc.id)}
                      className="px-2 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] shrink-0"
                    >
                      Resolve
                    </button>
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'plugins' && (
        <div className="space-y-2">
          {plugins.length === 0 ? (
            <div className="py-6 text-center text-slate-400">No plugins registered.</div>
          ) : (
            plugins.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] p-3 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{p.name}</span>
                    <span className="font-mono text-[10px] text-slate-500">v{p.version}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">{p.description}</p>
                  <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    Permissions: {p.permissions.join(', ')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void togglePlugin(p)}
                  className={`px-3 py-1 rounded-lg border text-[11px] font-medium shrink-0 ${
                    p.enabled
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-white/15 bg-white dark:bg-white/[0.03] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {p.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'lab' && (
        <div className="space-y-3">
          <form onSubmit={runEvaluation} className="space-y-2">
            <input
              type="text"
              value={evalPrompt}
              onChange={(e) => setEvalPrompt(e.target.value)}
              placeholder="Benchmark prompt across AI providers..."
              className="w-full h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {['gemini', 'groq', 'cerebras', 'openrouter'].map((pid) => {
                  const active = selectedEvalProviders.includes(pid);
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() =>
                        setSelectedEvalProviders((prev) =>
                          prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid].slice(0, 3)
                        )
                      }
                      className={`px-2 py-1 rounded border text-[11px] font-mono ${
                        active
                          ? 'border-sky-500/50 bg-sky-500/15 text-sky-700 dark:text-cyan-300'
                          : 'border-slate-300 dark:border-white/15 text-slate-500'
                      }`}
                    >
                      {pid}
                    </button>
                  );
                })}
              </div>
              <button
                type="submit"
                disabled={evalBusy || selectedEvalProviders.length === 0}
                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-cyan-500 dark:hover:bg-cyan-400 disabled:opacity-50 text-white dark:text-slate-950 font-medium"
              >
                {evalBusy ? 'Evaluating...' : 'Compare Providers'}
              </button>
            </div>
          </form>

          {evalRuns.length > 0 && (
            <div className="space-y-2">
              {evalRuns.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl border border-slate-200 dark:border-white/10 p-2.5 space-y-1.5 font-mono tabular-nums"
                >
                  <div className="font-sans font-medium text-slate-900 dark:text-white truncate">{ev.prompt}</div>
                  <div className="space-y-1">
                    {ev.results.map((r, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 text-[10.5px] text-slate-600 dark:text-slate-300">
                        <span className="truncate">
                          {r.providerId} ({r.modelId}) · {r.latencyMs}ms
                        </span>
                        <span className="text-sky-700 dark:text-cyan-300 font-semibold shrink-0">
                          {r.rubric.overallScore}/100
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
