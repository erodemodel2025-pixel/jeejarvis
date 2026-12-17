import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Compass,
  Download,
  FileCode,
  FolderKanban,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { getScopedAuthHeaders } from '../../services/gmailAuthService';
import {
  FEATURE_CATALOG_1000,
  FEATURE_CATEGORIES_100,
  getFeatureCatalogStats,
} from '../../intelligence/featureCatalog1000';
import type {
  FeatureCatalogStatus,
  FeatureSpecification,
  MissionControlAgentId,
  MissionRecord,
  ProjectMemoryCategory,
  ProjectWorkspaceRecord,
} from '../../types';

// ============================================================
// 1. MISSION CONTROL WIDGET (20-AGENT ORCHESTRATOR)
// ============================================================

export const MissionControlWidgetBody: React.FC<{
  sessionId?: string;
  activeProjectId?: string | null;
}> = ({ sessionId = 'default', activeProjectId = null }) => {
  const [missions, setMissions] = useState<MissionRecord[]>([]);
  const [agents, setAgents] = useState<Array<{ id: MissionControlAgentId; name: string; responsibilities: string[] }>>([]);
  const [projects, setProjects] = useState<ProjectWorkspaceRecord[]>([]);
  const [objective, setObjective] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>(activeProjectId || '');
  const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);
  const [showAgentsRoster, setShowAgentsRoster] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [mRes, aRes, pRes] = await Promise.all([
        fetch('/api/missions', { headers: getScopedAuthHeaders() }),
        fetch('/api/missions/agents', { headers: getScopedAuthHeaders() }),
        fetch('/api/projects', { headers: getScopedAuthHeaders() }),
      ]);
      if (mRes.ok) {
        const mData = await mRes.json();
        const list = Array.isArray(mData.missions) ? mData.missions : [];
        setMissions(list);
        if (!selectedMissionId && list.length > 0) setSelectedMissionId(list[0].id);
      }
      if (aRes.ok) {
        const aData = await aRes.json();
        if (Array.isArray(aData.agents)) setAgents(aData.agents);
      }
      if (pRes.ok) {
        const pData = await pRes.json();
        if (Array.isArray(pData.projects)) setProjects(pData.projects);
      }
    } catch {
      setError('Unable to reach Mission Control backend right now.');
    }
  }, [selectedMissionId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (activeProjectId) setSelectedProjectId(activeProjectId);
  }, [activeProjectId]);

  const activeMission = useMemo(
    () => missions.find((m) => m.id === selectedMissionId) || missions[0] || null,
    [missions, selectedMissionId]
  );

  const handleLaunchMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!objective.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/missions', {
        method: 'POST',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          sessionId,
          projectId: selectedProjectId || null,
          objective: objective.trim(),
          autoExecute: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'Failed to launch mission.');
      } else {
        setObjective('');
        setSelectedMissionId(data.mission.id);
        await loadAll();
      }
    } catch {
      setError('Network error while launching mission.');
    } finally {
      setBusy(false);
    }
  };

  const runMissionAction = async (
    missionId: string,
    endpoint: 'pause' | 'resume' | 'cancel' | 'retry' | 'approve',
    payload?: Record<string, any>
  ) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/missions/${encodeURIComponent(missionId)}/${endpoint}`, {
        method: 'POST',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload || {}),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || `Mission ${endpoint} failed.`);
      } else {
        await loadAll();
      }
    } catch {
      setError(`Failed to run ${endpoint}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleReassignAgent = async (missionId: string, stepId: string, agentId: MissionControlAgentId) => {
    setBusy(true);
    try {
      await fetch(`/api/missions/${encodeURIComponent(missionId)}/plan`, {
        method: 'PATCH',
        headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ stepUpdates: [{ stepId, agentId }] }),
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Bot className="w-4 h-4 text-sky-600 dark:text-cyan-400" />
          <span className="font-semibold text-slate-900 dark:text-white">
            20-Agent Mission Control
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAgentsRoster((v) => !v)}
            className="px-2 py-1 rounded-md border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10 text-[11px]"
          >
            {showAgentsRoster ? 'Hide Roster' : `Agents (${agents.length || 20})`}
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label="Refresh missions"
            className="p-1.5 rounded-md border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showAgentsRoster && agents.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-black/30 p-2.5 max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {agents.map((ag) => (
            <div key={ag.id} className="rounded-lg border border-slate-200/80 dark:border-white/[0.06] bg-white dark:bg-white/[0.03] p-2">
              <div className="font-semibold text-[11px] text-sky-700 dark:text-cyan-300">{ag.name}</div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2">
                {ag.responsibilities[0]}
              </div>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={(e) => void handleLaunchMission(e)} className="space-y-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.025] p-2.5">
        <textarea
          rows={2}
          value={objective}
          onChange={(e) => setObjective(e.target.value)}
          placeholder="Launch multi-agent mission (e.g. Research JEE electrostatics pitfalls, build a revision plan, and write a summary report)..."
          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
        />
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            aria-label="Link project workspace"
            className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324] text-slate-800 dark:text-slate-100"
          >
            <option value="">No linked project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                Project: {p.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={busy || !objective.trim()}
            className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-medium inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{busy ? 'Running...' : 'Launch Mission'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {missions.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {missions.slice(0, 6).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedMissionId(m.id)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] shrink-0 transition-colors ${
                activeMission?.id === m.id
                  ? 'border-sky-500 bg-sky-500/15 text-sky-800 dark:text-cyan-200 font-semibold'
                  : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
              }`}
            >
              {m.name.slice(0, 26)} ({m.progressPct}%)
            </button>
          ))}
        </div>
      )}

      {!activeMission ? (
        <p className="text-center text-slate-400 py-6">No missions created yet. Launch one above.</p>
      ) : (
        <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white/70 dark:bg-white/[0.02] p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">{activeMission.name}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{activeMission.objective}</div>
            </div>
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] uppercase ${
                activeMission.status === 'completed'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : activeMission.status === 'awaiting_approval'
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : activeMission.status === 'failed' || activeMission.status === 'cancelled'
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : 'bg-sky-500/15 text-sky-700 dark:text-cyan-300'
              }`}
            >
              {activeMission.status.replace(/_/g, ' ')} · {activeMission.progressPct}%
            </span>
          </div>

          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full bg-sky-500 dark:bg-cyan-400 transition-all duration-300"
              style={{ width: `${activeMission.progressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {activeMission.status === 'running' && (
              <button
                type="button"
                onClick={() => void runMissionAction(activeMission.id, 'pause')}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-white/15 inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <Pause className="w-3 h-3" /> Pause
              </button>
            )}
            {activeMission.status === 'paused' && (
              <button
                type="button"
                onClick={() => void runMissionAction(activeMission.id, 'resume')}
                className="px-2.5 py-1 rounded bg-sky-600 text-white inline-flex items-center gap-1"
              >
                <Play className="w-3 h-3" /> Resume
              </button>
            )}
            {activeMission.status !== 'cancelled' && activeMission.status !== 'completed' && (
              <button
                type="button"
                onClick={() => void runMissionAction(activeMission.id, 'cancel')}
                className="px-2.5 py-1 rounded border border-rose-500/30 text-rose-600 dark:text-rose-300 inline-flex items-center gap-1 hover:bg-rose-500/10"
              >
                <Square className="w-3 h-3" /> Cancel
              </button>
            )}
            <button
              type="button"
              onClick={() => void runMissionAction(activeMission.id, 'retry')}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-white/15 inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <RotateCcw className="w-3 h-3" /> {activeMission.status === 'failed' ? 'Retry Failed' : 'Restart'}
            </button>
          </div>

          {activeMission.approvals.some((a) => a.status === 'pending') && (
            <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-2.5 space-y-2">
              {activeMission.approvals
                .filter((a) => a.status === 'pending')
                .map((appr) => (
                  <div key={appr.id} className="space-y-1.5">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-200">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>Approval Gate: {appr.summary}</span>
                    </div>
                    <p className="text-[11px] text-amber-900/90 dark:text-amber-100/80">{appr.impactDetail}</p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void runMissionAction(activeMission.id, 'approve', { approvalId: appr.id, decision: 'approved' })}
                        className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                      >
                        Approve &amp; Continue
                      </button>
                      <button
                        type="button"
                        onClick={() => void runMissionAction(activeMission.id, 'approve', { approvalId: appr.id, decision: 'rejected' })}
                        className="px-3 py-1 rounded border border-rose-500/40 text-rose-700 dark:text-rose-200"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}

          <div className="space-y-1.5">
            {activeMission.steps.map((step) => (
              <div
                key={step.id}
                className="rounded-lg border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-black/25 p-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {step.index + 1}. {step.title}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={step.agentId}
                      disabled={step.status === 'completed' || busy}
                      onChange={(e) => void handleReassignAgent(activeMission.id, step.id, e.target.value as MissionControlAgentId)}
                      aria-label={`Assign agent for ${step.title}`}
                      className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b1324] text-[10px] font-mono"
                    >
                      {(agents.length ? agents : [{ id: step.agentId, name: step.agentId, responsibilities: [] }]).map((ag) => (
                        <option key={ag.id} value={ag.id}>
                          {ag.name}
                        </option>
                      ))}
                    </select>
                    <span className="font-mono text-[10px] uppercase text-slate-500 dark:text-slate-400">
                      {step.status}
                    </span>
                  </div>
                </div>
                {step.findings && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">{step.findings}</p>
                )}
                {step.error && <p className="text-[11px] text-rose-500">{step.error}</p>}
              </div>
            ))}
          </div>

          {activeMission.deliverables.length > 0 && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Deliverable: {activeMission.deliverables[0].title}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([activeMission.deliverables[0].content], { type: 'text/markdown;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${activeMission.id}-deliverable.md`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="px-2 py-0.5 rounded border border-emerald-500/30 text-[10px] inline-flex items-center gap-1"
                >
                  <Download className="w-3 h-3" /> Save .md
                </button>
              </div>
              <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-[10.5px] text-slate-700 dark:text-slate-200">
                {activeMission.deliverables[0].content}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================
// 2. PROJECT CONTINUITY WIDGET
// ============================================================

export const ProjectContinuityWidgetBody: React.FC<{
  activeProjectId?: string | null;
  onSelectActiveProject?: (projectId: string | null) => void;
}> = ({ activeProjectId, onSelectActiveProject }) => {
  const [projects, setProjects] = useState<ProjectWorkspaceRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(activeProjectId || null);
  const [newName, setNewName] = useState('');
  const [newObjective, setNewObjective] = useState('');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memCategory, setMemCategory] = useState<ProjectMemoryCategory>('technical_decision');
  const [resumeBrief, setResumeBrief] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/projects', { headers: getScopedAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        const list: ProjectWorkspaceRecord[] = Array.isArray(data.projects) ? data.projects : [];
        setProjects(list);
        if (!selectedId && list.length > 0) {
          setSelectedId(list[0].id);
        }
      }
    } catch {
      setStatusMsg('Could not load project workspaces.');
    }
  }, [selectedId]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedId) || projects[0] || null,
    [projects, selectedId]
  );

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: newName.trim(), objective: newObjective.trim() }),
    });
    const data = await res.json();
    if (res.ok && data.project) {
      setNewName('');
      setNewObjective('');
      setSelectedId(data.project.id);
      onSelectActiveProject?.(data.project.id);
      setStatusMsg(`Created workspace "${data.project.name}".`);
      await loadProjects();
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !memTitle.trim() || !memContent.trim()) return;
    const res = await fetch(`/api/projects/${encodeURIComponent(activeProject.id)}/memory`, {
      method: 'POST',
      headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ category: memCategory, title: memTitle.trim(), content: memContent.trim() }),
    });
    const data = await res.json();
    if (res.ok) {
      setMemTitle('');
      setMemContent('');
      setStatusMsg('Saved project memory.');
      await loadProjects();
    } else {
      setStatusMsg(data.error || 'Could not save memory.');
    }
  };

  const handleToggleMemoryPaused = async (proj: ProjectWorkspaceRecord) => {
    await fetch(`/api/projects/${encodeURIComponent(proj.id)}`, {
      method: 'PATCH',
      headers: getScopedAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ memoryPaused: !proj.memoryPaused }),
    });
    await loadProjects();
  };

  const handleResumeBrief = async (proj: ProjectWorkspaceRecord) => {
    onSelectActiveProject?.(proj.id);
    const res = await fetch(`/api/projects/${encodeURIComponent(proj.id)}/resume`, {
      method: 'POST',
      headers: getScopedAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      setResumeBrief(data.resumeBrief || null);
    }
  };

  const handleExport = async (proj: ProjectWorkspaceRecord, format: 'json' | 'markdown') => {
    const res = await fetch(`/api/projects/${encodeURIComponent(proj.id)}/export?format=${format}`, {
      headers: getScopedAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      const blob = new Blob([data.content], { type: data.mimeType || 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data.filename || `${proj.name}.${format === 'markdown' ? 'md' : 'json'}`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <FolderKanban className="w-4 h-4 text-sky-600 dark:text-cyan-400" />
          <span className="font-semibold text-slate-900 dark:text-white">Infinite Project Continuity</span>
        </div>
        <button
          type="button"
          onClick={() => void loadProjects()}
          className="p-1.5 rounded-md border border-slate-200 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/10"
          aria-label="Refresh projects"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      <form onSubmit={(e) => void handleCreateProject(e)} className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.025] p-2.5 space-y-1.5">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New project name (e.g. SIMPS AI)"
            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-slate-900 dark:text-white"
          />
          <button type="submit" className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium inline-flex items-center gap-1">
            <Plus className="w-3.5 h-3.5" /> New
          </button>
        </div>
        <input
          type="text"
          value={newObjective}
          onChange={(e) => setNewObjective(e.target.value)}
          placeholder="Primary objective or stack summary..."
          className="w-full px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40 text-slate-900 dark:text-white"
        />
      </form>

      {statusMsg && (
        <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-sky-500/10 text-sky-700 dark:text-cyan-300">
          {statusMsg}
        </div>
      )}

      {projects.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setSelectedId(p.id);
                setResumeBrief(null);
              }}
              className={`px-2.5 py-1 rounded-lg border text-[11px] shrink-0 ${
                activeProject?.id === p.id
                  ? 'border-sky-500 bg-sky-500/15 text-sky-800 dark:text-cyan-200 font-semibold'
                  : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}

      {!activeProject ? (
        <p className="text-center text-slate-400 py-6">Create a project workspace to persist decisions, files, and timelines across sessions.</p>
      ) : (
        <div className="space-y-3 rounded-xl border border-slate-200 dark:border-white/10 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">{activeProject.name}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{activeProject.objective || 'No objective set'}</div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleResumeBrief(activeProject)}
                className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium"
              >
                Resume Context
              </button>
              <button
                type="button"
                onClick={() => void handleToggleMemoryPaused(activeProject)}
                className={`px-2 py-1 rounded border text-[11px] ${
                  activeProject.memoryPaused
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'border-slate-200 dark:border-white/15'
                }`}
              >
                {activeProject.memoryPaused ? 'Memory Paused' : 'Pause Memory'}
              </button>
              <button
                type="button"
                onClick={() => void handleExport(activeProject, 'markdown')}
                className="px-2 py-1 rounded border border-slate-200 dark:border-white/15"
              >
                Export .md
              </button>
              <button
                type="button"
                onClick={() => void handleExport(activeProject, 'json')}
                className="px-2 py-1 rounded border border-slate-200 dark:border-white/15"
              >
                Export .json
              </button>
            </div>
          </div>

          {resumeBrief && (
            <pre className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-2.5 whitespace-pre-wrap font-sans text-[11.5px] text-slate-800 dark:text-slate-100">
              {resumeBrief}
            </pre>
          )}

          <form onSubmit={(e) => void handleAddMemory(e)} className="space-y-1.5 rounded-lg border border-slate-200/80 dark:border-white/[0.08] p-2">
            <div className="flex gap-1.5">
              <select
                value={memCategory}
                onChange={(e) => setMemCategory(e.target.value as ProjectMemoryCategory)}
                aria-label="Project memory category"
                className="px-2 py-1 rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324]"
              >
                <option value="technical_decision">Decision</option>
                <option value="architecture">Architecture</option>
                <option value="bug">Bug / Issue</option>
                <option value="pending_work">Pending Work</option>
                <option value="milestone">Milestone</option>
                <option value="constraint">Constraint</option>
              </select>
              <input
                type="text"
                value={memTitle}
                onChange={(e) => setMemTitle(e.target.value)}
                placeholder="Memory title..."
                className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40"
              />
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                placeholder="Decision, constraint, bug detail, or next step..."
                className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40"
              />
              <button type="submit" className="px-2.5 py-1 rounded bg-sky-600 text-white font-medium">
                Add
              </button>
            </div>
          </form>

          <div className="space-y-1">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Memories ({activeProject.memories.length})
            </div>
            {activeProject.memories.slice(0, 8).map((m) => (
              <div key={m.id} className="flex items-start justify-between gap-2 rounded-lg border border-slate-200/70 dark:border-white/[0.06] p-2">
                <div className="min-w-0">
                  <span className="font-mono text-[10px] uppercase text-sky-600 dark:text-cyan-300 mr-1.5">
                    [{m.category}]
                  </span>
                  <span className="font-semibold">{m.title}:</span>{' '}
                  <span className="text-slate-600 dark:text-slate-300">{m.content}</span>
                </div>
                <button
                  type="button"
                  aria-label="Delete project memory"
                  onClick={async () => {
                    await fetch(`/api/projects/${encodeURIComponent(activeProject.id)}/memory/${encodeURIComponent(m.id)}`, {
                      method: 'DELETE',
                      headers: getScopedAuthHeaders(),
                    });
                    await loadProjects();
                  }}
                  className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Timeline ({activeProject.timeline.length})
            </div>
            <div className="max-h-32 overflow-y-auto space-y-1">
              {activeProject.timeline.slice(0, 12).map((ev) => (
                <div key={ev.id} className="text-[11px] flex items-start gap-2 text-slate-600 dark:text-slate-300">
                  <Clock className="w-3 h-3 mt-0.5 text-slate-400 shrink-0" />
                  <span>
                    <strong className="text-slate-800 dark:text-slate-100">{ev.summary}</strong>
                    {ev.detail ? ` — ${ev.detail}` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-1 border-t border-slate-200 dark:border-white/10 flex justify-end">
            {confirmDeleteId === activeProject.id ? (
              <div className="flex items-center gap-2">
                <span className="text-rose-500 text-[11px]">Delete entire project?</span>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`/api/projects/${encodeURIComponent(activeProject.id)}`, {
                      method: 'DELETE',
                      headers: getScopedAuthHeaders(),
                    });
                    setConfirmDeleteId(null);
                    setSelectedId(null);
                    onSelectActiveProject?.(null);
                    await loadProjects();
                  }}
                  className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px]"
                >
                  Confirm Delete
                </button>
                <button type="button" onClick={() => setConfirmDeleteId(null)} className="text-[11px] text-slate-500">
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(activeProject.id)}
                className="text-[11px] text-rose-500 hover:underline inline-flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" /> Delete Project
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// 3. JEEJARVIS X 1,000-FEATURE EXPLORER WIDGET
// ============================================================

const STATUS_BADGE_MAP: Record<FeatureCatalogStatus, { label: string; cls: string }> = {
  implemented_verified: { label: 'Verified Live', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  implemented_partial: { label: 'Partial / Beta', cls: 'bg-sky-500/15 text-sky-700 dark:text-cyan-300 border-sky-500/30' },
  planned: { label: 'Planned Spec', cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-400/30' },
  blocked_permissions: { label: 'Requires OS Permission', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  unsupported: { label: 'Platform Restricted', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30' },
};

export const FeatureExplorerWidgetBody: React.FC = () => {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useState<FeatureCatalogStatus | 'all'>('all');
  const [selectedFeature, setSelectedFeature] = useState<FeatureSpecification | null>(null);
  const stats = useMemo(() => getFeatureCatalogStats(), []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FEATURE_CATALOG_1000.filter((f) => {
      if (categoryFilter > 0 && f.categoryNumber !== categoryFilter) return false;
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.id.toLowerCase().includes(q) ||
        f.name.toLowerCase().includes(q) ||
        f.categoryName.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q)
      );
    });
  }, [query, categoryFilter, statusFilter]);

  return (
    <div className="flex-1 flex flex-col min-h-0 text-xs">
      <div className="p-3 border-b border-slate-200 dark:border-white/10 space-y-2 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-sky-600 dark:text-cyan-400" />
            <span className="font-semibold text-slate-900 dark:text-white">
              JEEJARVIS X — 1,000-Feature Architecture Catalogue
            </span>
          </div>
          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
            {stats.totalFeatures} specs · {stats.totalCategories} categories
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(STATUS_BADGE_MAP) as FeatureCatalogStatus[]).map((st) => {
            const count = stats.statusCounts[st];
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(active ? 'all' : st)}
                className={`px-2 py-0.5 rounded border text-[10px] font-mono ${
                  active ? 'ring-2 ring-cyan-400 ' : ''
                }${STATUS_BADGE_MAP[st].cls}`}
              >
                {STATUS_BADGE_MAP[st].label}: {count}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 1,000 features (e.g. JJX-01, Mission, OCR, Continuity)..."
              className="w-full pl-7 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-black/40"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(Number(e.target.value))}
            aria-label="Filter by category"
            className="max-w-[210px] px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0b1324]"
          >
            <option value={0}>All 100 Categories ({stats.totalFeatures})</option>
            {FEATURE_CATEGORIES_100.map((cat) => (
              <option key={cat.number} value={cat.number}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        <div className="text-[10px] font-mono text-slate-500">
          Showing {Math.min(filtered.length, 100)} of {filtered.length} matching features
        </div>
        {filtered.slice(0, 100).map((f) => {
          const badge = STATUS_BADGE_MAP[f.status];
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setSelectedFeature(f)}
              className="w-full text-left rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.025] hover:border-sky-400/60 p-2.5 space-y-1 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-white">
                  <span className="font-mono text-sky-600 dark:text-cyan-400 mr-1.5">{f.id}</span>
                  {f.name}
                </span>
                <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-mono shrink-0 ${badge.cls}`}>
                  {badge.label}
                </span>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">{f.description}</div>
              <div className="text-[10px] text-slate-400">
                Cat {f.categoryNumber}: {f.categoryName} · UI: {f.uiLocation}
              </div>
            </button>
          );
        })}
      </div>

      {selectedFeature && (
        <div className="border-t border-slate-200 dark:border-white/15 bg-white dark:bg-[#08101f] p-3 max-h-[55%] overflow-y-auto space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-mono text-[10px] text-sky-600 dark:text-cyan-400">
                {selectedFeature.id} · Category {selectedFeature.categoryNumber}: {selectedFeature.categoryName}
              </div>
              <h4 className="font-semibold text-sm text-slate-900 dark:text-white">{selectedFeature.name}</h4>
            </div>
            <button
              type="button"
              onClick={() => setSelectedFeature(null)}
              aria-label="Close feature spec"
              className="p-1 rounded hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-slate-700 dark:text-slate-200">{selectedFeature.description}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
            <div><strong>Problem Solved:</strong> {selectedFeature.userProblem}</div>
            <div><strong>UI Location:</strong> {selectedFeature.uiLocation}</div>
            <div><strong>Inputs:</strong> {selectedFeature.requiredInputs.join(', ')}</div>
            <div><strong>Expected Output:</strong> {selectedFeature.expectedOutput}</div>
            <div><strong>Backend Services:</strong> {selectedFeature.requiredBackendServices.join(', ')}</div>
            <div><strong>Dependencies:</strong> {selectedFeature.dependencies.join(', ')}</div>
            <div><strong>Privacy Guard:</strong> {selectedFeature.privacyRequirements}</div>
            <div><strong>Acceptance Criteria:</strong> {selectedFeature.acceptanceCriteria}</div>
          </div>
          <div className="text-[10.5px] font-mono text-slate-500">
            Automated Verification: {selectedFeature.automatedTest}
          </div>
        </div>
      )}
    </div>
  );
};
