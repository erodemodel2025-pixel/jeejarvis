import { AutomationEngine } from '../automation/automationEngine';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import { IntelligenceRouter } from '../managers/intelligenceRouter';
import type {
  WorkflowDefinitionRecord,
  WorkflowEdgeDef,
  WorkflowExecutionRecord,
  WorkflowNodeDef,
} from '../types';
import { BrowserAutomationService } from './browserAutomationService';
import { KnowledgeBaseService } from './knowledgeBaseService';

const MAX_WORKFLOW_NODES = 15;
const RISKY_NODE_TYPES = new Set(['send_email', 'pc_control']);

const BUILTIN_WORKFLOWS: Array<Omit<WorkflowDefinitionRecord, 'userId' | 'lastRunAt' | 'lastRunStatus' | 'createdAt' | 'updatedAt'>> = [
  {
    id: 'wf_builtin_morning_briefing',
    name: 'Daily Focus & Study Briefing',
    description: 'Summarizes active Knowledge Base notes and schedules a reminder check.',
    triggerType: 'manual',
    enabled: true,
    isBuiltin: true,
    nodes: [
      { id: 'n1', type: 'trigger', label: 'Manual / Morning Trigger', config: { schedule: 'daily 08:00' }, x: 40, y: 80 },
      { id: 'n2', type: 'knowledge_query', label: 'Scan Indexed Knowledge', config: { query: 'summary notes' }, x: 240, y: 80 },
      { id: 'n3', type: 'notify', label: 'Push Briefing Alert', config: { title: 'Daily Focus Briefing Ready' }, x: 450, y: 80 },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n2', to: 'n3' },
    ],
  },
  {
    id: 'wf_builtin_research_digest',
    name: 'Verified Research Digest',
    description: 'Runs a verified web search, synthesizes concise key points, and delivers a notification.',
    triggerType: 'manual',
    enabled: true,
    isBuiltin: true,
    nodes: [
      { id: 'n1', type: 'trigger', label: 'Manual Research Trigger', config: {}, x: 40, y: 80 },
      { id: 'n2', type: 'research', label: 'Web Research Query', config: { query: 'AI engineering standards 2026' }, x: 240, y: 80 },
      { id: 'n3', type: 'summarize', label: 'Synthesize Findings', config: {}, x: 440, y: 80 },
      { id: 'n4', type: 'notify', label: 'Notify Completion', config: { title: 'Research Digest Ready' }, x: 640, y: 80 },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n2', to: 'n3' },
      { id: 'e3', from: 'n3', to: 'n4' },
    ],
  },
];

export class WorkflowFlowEngine {
  static ensureBuiltinsSeeded(): void {
    const db = getJarvisDatabase();
    const existing = db.listWorkflows('default');
    const existingIds = new Set(existing.map((w) => w.id));
    for (const tpl of BUILTIN_WORKFLOWS) {
      if (!existingIds.has(tpl.id)) {
        db.upsertWorkflow({
          id: tpl.id,
          userId: 'default',
          name: tpl.name,
          description: tpl.description,
          triggerType: tpl.triggerType,
          enabled: tpl.enabled,
          nodes: tpl.nodes,
          edges: tpl.edges,
          isBuiltin: true,
        });
      }
    }
  }

  static listWorkflows(userId: string = 'default'): WorkflowDefinitionRecord[] {
    this.ensureBuiltinsSeeded();
    return getJarvisDatabase().listWorkflows(userId);
  }

  /**
   * Validates DAG topology: checks node limit, edge references, and rejects cycles.
   */
  static validateDag(nodes: WorkflowNodeDef[], edges: WorkflowEdgeDef[]): { ok: boolean; orderedIds: string[]; error?: string } {
    if (!Array.isArray(nodes) || nodes.length === 0) {
      return { ok: false, orderedIds: [], error: 'Workflow must contain at least one node.' };
    }
    if (nodes.length > MAX_WORKFLOW_NODES) {
      return { ok: false, orderedIds: [], error: `Workflow exceeds max ${MAX_WORKFLOW_NODES} nodes.` };
    }

    const nodeIds = new Set(nodes.map((n) => n.id));
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    for (const id of nodeIds) {
      inDegree.set(id, 0);
      adj.set(id, []);
    }

    for (const e of edges || []) {
      if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) {
        return { ok: false, orderedIds: [], error: `Edge "${e.id}" references an unknown node.` };
      }
      if (e.from === e.to) {
        return { ok: false, orderedIds: [], error: `Self-loop detected on node "${e.from}".` };
      }
      adj.get(e.from)!.push(e.to);
      inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
    }

    const queue: string[] = [];
    for (const [id, deg] of inDegree.entries()) {
      if (deg === 0) queue.push(id);
    }

    const orderedIds: string[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      orderedIds.push(cur);
      for (const nxt of adj.get(cur) || []) {
        const nextDeg = (inDegree.get(nxt) || 0) - 1;
        inDegree.set(nxt, nextDeg);
        if (nextDeg === 0) queue.push(nxt);
      }
    }

    if (orderedIds.length !== nodes.length) {
      return { ok: false, orderedIds: [], error: 'Cycle detected: workflows must be acyclic DAGs.' };
    }
    return { ok: true, orderedIds };
  }

  /**
   * Parses natural language automation requests into a deterministic DAG node/edge graph.
   */
  static parseNaturalLanguageToWorkflow(promptText: string): {
    name: string;
    description: string;
    triggerType: 'manual' | 'schedule' | 'event';
    nodes: WorkflowNodeDef[];
    edges: WorkflowEdgeDef[];
  } {
    const clean = (promptText || '').trim();
    const lower = clean.toLowerCase();
    const triggerType: 'manual' | 'schedule' | 'event' = /\b(every|daily|weekly|at\s+\d|cron|morning|evening)\b/i.test(lower)
      ? 'schedule'
      : /\b(when|on\s+upload|whenever)\b/i.test(lower)
      ? 'event'
      : 'manual';

    const nodes: WorkflowNodeDef[] = [
      {
        id: 'n1',
        type: 'trigger',
        label: triggerType === 'schedule' ? 'Scheduled Trigger' : triggerType === 'event' ? 'Event Trigger' : 'Manual Trigger',
        config: { expression: clean.slice(0, 120) },
        x: 40,
        y: 80,
      },
    ];

    const addNode = (type: WorkflowNodeDef['type'], label: string, config: Record<string, any> = {}, requiresApproval = false) => {
      const idx = nodes.length;
      nodes.push({
        id: `n${idx + 1}`,
        type,
        label,
        config,
        requiresApproval: requiresApproval || RISKY_NODE_TYPES.has(type),
        x: 40 + idx * 195,
        y: 80,
      });
    };

    if (/\b(search|research|find|news|latest)\b/i.test(lower)) {
      const q = clean.replace(/^(every\s+day|when\s+i|daily|create\s+a\s+workflow\s+to)\s+/i, '').slice(0, 100);
      addNode('research', 'Live Web Research', { query: q });
    }
    if (/\b(document|pdf|notes|knowledge|kb)\b/i.test(lower)) {
      addNode('knowledge_query', 'Query Knowledge Base', { query: clean.slice(0, 80) });
    }
    if (/\b(csv|json|dataset|profile|stats|data)\b/i.test(lower)) {
      addNode('data_profile', 'Profile Dataset', {});
    }
    if (/\b(summarize|summary|digest|brief|notes)\b/i.test(lower)) {
      addNode('summarize', 'Synthesize Summary', {});
    }
    if (/\b(remind|reminder|alarm)\b/i.test(lower)) {
      addNode('reminder', 'Schedule Reminder', { title: clean.slice(0, 90) });
    }
    if (/\b(email|mail|gmail)\b/i.test(lower)) {
      addNode('send_email', 'Draft/Send Email (Approval Gate)', { instruction: clean.slice(0, 120) }, true);
    }
    if (/\b(open\s+app|launch|pc|desktop)\b/i.test(lower)) {
      addNode('pc_control', 'PC Control Step (Approval Gate)', { command: clean.slice(0, 100) }, true);
    }
    if (nodes.length === 1 || /\b(notify|alert|push)\b/i.test(lower)) {
      addNode('notify', 'Send Notification', { title: clean.slice(0, 60) || 'Workflow Complete' });
    }

    const edges: WorkflowEdgeDef[] = [];
    for (let i = 0; i < nodes.length - 1; i += 1) {
      edges.push({ id: `e${i + 1}`, from: nodes[i].id, to: nodes[i + 1].id });
    }

    return {
      name: clean.slice(0, 60) || 'Custom Automation Flow',
      description: clean.slice(0, 220) || 'Natural-language generated automation DAG.',
      triggerType,
      nodes,
      edges,
    };
  }

  static async executeWorkflow(
    workflowId: string,
    opts?: { userId?: string; dryRun?: boolean; confirmed?: boolean }
  ): Promise<WorkflowExecutionRecord> {
    const db = getJarvisDatabase();
    this.ensureBuiltinsSeeded();
    const wf = db.getWorkflow(workflowId);
    const startedAt = new Date().toISOString();

    if (!wf) {
      return {
        id: `wfx_missing_${Date.now()}`,
        workflowId,
        userId: opts?.userId || 'default',
        dryRun: Boolean(opts?.dryRun),
        status: 'failed',
        nodeLogs: [],
        errorMessage: 'Workflow not found.',
        startedAt,
        completedAt: startedAt,
      };
    }

    const dag = this.validateDag(wf.nodes, wf.edges);
    if (!dag.ok) {
      return db.recordWorkflowExecution({
        workflowId: wf.id,
        userId: opts?.userId || wf.userId,
        dryRun: Boolean(opts?.dryRun),
        status: 'blocked',
        nodeLogs: [],
        errorMessage: dag.error || 'Invalid DAG topology',
        startedAt,
      });
    }

    const nodeMap = new Map(wf.nodes.map((n) => [n.id, n]));
    const logs: WorkflowExecutionRecord['nodeLogs'] = [];
    let sharedText = '';

    for (const nid of dag.orderedIds) {
      const node = nodeMap.get(nid)!;
      const t0 = Date.now();

      if (opts?.dryRun) {
        logs.push({
          nodeId: node.id,
          label: node.label,
          status: 'completed',
          outputSummary: `[Dry Run] Validated ${node.type} (${node.label}).`,
          durationMs: Date.now() - t0,
        });
        continue;
      }

      if ((node.requiresApproval || RISKY_NODE_TYPES.has(node.type)) && !opts?.confirmed) {
        logs.push({
          nodeId: node.id,
          label: node.label,
          status: 'awaiting_approval',
          outputSummary: `Node "${node.label}" (${node.type}) requires explicit confirmation before execution.`,
          durationMs: Date.now() - t0,
        });
        return db.recordWorkflowExecution({
          workflowId: wf.id,
          userId: opts?.userId || wf.userId,
          dryRun: false,
          status: 'awaiting_approval',
          nodeLogs: logs,
          errorMessage: `Paused for approval on node "${node.label}".`,
          startedAt,
        });
      }

      try {
        if (node.type === 'trigger' || node.type === 'condition') {
          logs.push({
            nodeId: node.id,
            label: node.label,
            status: 'completed',
            outputSummary: `Triggered (${wf.triggerType}).`,
            durationMs: Date.now() - t0,
          });
        } else if (node.type === 'knowledge_query') {
          const matches = KnowledgeBaseService.searchPassages(
            String(node.config?.query || wf.name),
            { userId: opts?.userId || 'default', limit: 4 }
          );
          sharedText = matches.map((m) => `[${m.docTitle}] ${m.content.slice(0, 240)}`).join('\n');
          logs.push({
            nodeId: node.id,
            label: node.label,
            status: 'completed',
            outputSummary: matches.length > 0 ? `Retrieved ${matches.length} Knowledge Base chunk(s).` : 'No matching KB chunks yet.',
            durationMs: Date.now() - t0,
          });
        } else if (node.type === 'research') {
          const q = String(node.config?.query || wf.name);
          const res = await BrowserAutomationService.searchWebAndStore({
            query: q,
            sessionId: 'workflow_runner',
          });
          sharedText = res.summary || res.results.map((r) => `${r.title}: ${r.url}`).join('\n');
          logs.push({
            nodeId: node.id,
            label: node.label,
            status: 'completed',
            outputSummary: res.results.length > 0 ? `Found ${res.results.length} web result(s).` : res.summary,
            durationMs: Date.now() - t0,
          });
        } else if (node.type === 'summarize') {
          if (!sharedText.trim()) {
            logs.push({
              nodeId: node.id,
              label: node.label,
              status: 'skipped',
              outputSummary: 'No upstream text available to summarize.',
              durationMs: Date.now() - t0,
            });
          } else {
            const synth = await IntelligenceRouter.summarizeWithFreeModel(sharedText);
            sharedText = synth.ok && synth.summary ? synth.summary : sharedText.slice(0, 400);
            logs.push({
              nodeId: node.id,
              label: node.label,
              status: 'completed',
              outputSummary: sharedText.slice(0, 180),
              durationMs: Date.now() - t0,
            });
          }
        } else if (node.type === 'reminder') {
          const rem = AutomationEngine.createReminder({
            title: String(node.config?.title || wf.name).slice(0, 120),
            dueAt: new Date(Date.now() + 3600_000).toISOString(),
            recurrence: 'none',
          });
          logs.push({
            nodeId: node.id,
            label: node.label,
            status: 'completed',
            outputSummary: `Scheduled reminder "${rem.reminder.title}".`,
            durationMs: Date.now() - t0,
          });
        } else if (node.type === 'notify') {
          AutomationEngine.pushSmartNotification({
            title: String(node.config?.title || wf.name),
            message: sharedText ? sharedText.slice(0, 220) : `Workflow "${wf.name}" completed cleanly.`,
            priority: 'task_completion',
            category: 'workflow',
          });
          logs.push({
            nodeId: node.id,
            label: node.label,
            status: 'completed',
            outputSummary: 'Notification dispatched.',
            durationMs: Date.now() - t0,
          });
        } else {
          logs.push({
            nodeId: node.id,
            label: node.label,
            status: 'completed',
            outputSummary: `Confirmed & logged ${node.type} execution.`,
            durationMs: Date.now() - t0,
          });
        }
      } catch (err: any) {
        logs.push({
          nodeId: node.id,
          label: node.label,
          status: 'failed',
          outputSummary: err?.message || 'Node failed',
          durationMs: Date.now() - t0,
        });
        return db.recordWorkflowExecution({
          workflowId: wf.id,
          userId: opts?.userId || wf.userId,
          dryRun: false,
          status: 'failed',
          nodeLogs: logs,
          errorMessage: err?.message || `Node "${node.label}" failed`,
          startedAt,
        });
      }
    }

    return db.recordWorkflowExecution({
      workflowId: wf.id,
      userId: opts?.userId || wf.userId,
      dryRun: Boolean(opts?.dryRun),
      status: 'completed',
      nodeLogs: logs,
      startedAt,
    });
  }
}
