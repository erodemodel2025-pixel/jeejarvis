import { getJarvisDatabase } from '../db/jarvisDatabase';
import type { AutonomousTaskRecord, AutonomousTaskStep } from '../types';
import { TaskPlannerEngine } from './taskPlannerEngine';

export class AutonomousWorkspaceService {
  static listTasks(opts?: { sessionId?: string; status?: string; limit?: number }): AutonomousTaskRecord[] {
    const db = getJarvisDatabase();
    const all = db.listAutonomousTasks(opts?.sessionId, opts?.limit ?? 40);
    if (opts?.status && opts.status !== 'all') {
      return all.filter((t) => t.status === opts.status);
    }
    return all;
  }

  /**
   * Builds a multi-step task plan for rich goals (including Workspace research briefs,
   * document revision plans, JEE study roadmaps, or existing CLI/web tasks).
   */
  static buildWorkspaceSteps(goal: string): AutonomousTaskStep[] {
    const base = TaskPlannerEngine.decomposeGoal(goal);
    if (base.length >= 2) return base;

    const clean = goal.trim();
    const lower = clean.toLowerCase();

    if (/\b(study\s+plan|jee|revision|roadmap|prepare|syllabus)\b/i.test(lower)) {
      return [
        {
          id: 'stp_1',
          index: 0,
          tool: 'research',
          action: 'gather_study_context',
          description: `Audit JEE/study topic scope for "${clean.slice(0, 60)}"`,
          params: { query: clean },
          status: 'pending',
          attempts: 0,
        },
        {
          id: 'stp_2',
          index: 1,
          tool: 'llm_summarize',
          action: 'synthesize_study_plan',
          description: 'Generate prioritized formula, trap, and daily drill schedule',
          params: { goal: clean },
          status: 'pending',
          attempts: 0,
        },
        {
          id: 'stp_3',
          index: 2,
          tool: 'automation',
          action: 'create_reminder',
          description: 'Schedule follow-up revision check reminder',
          params: { title: `Revision Check: ${clean.slice(0, 80)}` },
          status: 'pending',
          attempts: 0,
        },
      ];
    }

    return [
      {
        id: 'stp_1',
        index: 0,
        tool: 'browser',
        action: 'web_search',
        description: `Gather live web findings for "${clean.slice(0, 70)}"`,
        params: { query: clean },
        status: 'pending',
        attempts: 0,
      },
      {
        id: 'stp_2',
        index: 1,
        tool: 'llm_summarize',
        action: 'summarize_page',
        description: 'Synthesize structured workspace brief',
        params: { goal: clean },
        status: 'pending',
        attempts: 0,
      },
    ];
  }

  static async createAndStartTask(params: {
    goal: string;
    sessionId?: string;
    userId?: string;
    autoStart?: boolean;
  }) {
    const db = getJarvisDatabase();
    const steps = this.buildWorkspaceSteps(params.goal);
    const task = db.createAutonomousTask({
      sessionId: params.sessionId || 'default',
      userId: params.userId || 'default',
      goal: params.goal.trim(),
      steps,
      contextData: { workspaceOrigin: true },
    });

    if (params.autoStart === false) {
      return { ok: true, task, result: null };
    }

    const result = await TaskPlannerEngine.runTaskFromCurrentStep(task.id, { userId: params.userId });
    return { ok: true, task: result.task || db.getAutonomousTask(task.id), result };
  }

  static pauseTask(id: string): AutonomousTaskRecord | null {
    const db = getJarvisDatabase();
    const existing = db.getAutonomousTask(id);
    if (!existing) return null;
    if (['completed', 'cancelled', 'failed'].includes(existing.status)) return existing;
    return db.updateAutonomousTask(id, { status: 'paused' });
  }

  static async resumeTask(id: string, userId?: string) {
    const db = getJarvisDatabase();
    const existing = db.getAutonomousTask(id);
    if (!existing) return null;
    if (existing.status === 'awaiting_confirmation' && existing.confirmationToken) {
      db.resolvePendingConfirmation(existing.confirmationToken, 'approved');
      return TaskPlannerEngine.runTaskFromCurrentStep(id, {
        userId: userId || existing.userId,
        approvedConfirmationStep: existing.currentStepIndex,
      });
    }
    return TaskPlannerEngine.runTaskFromCurrentStep(id, { userId: userId || existing.userId });
  }

  static async retryFailedStep(id: string, userId?: string) {
    const db = getJarvisDatabase();
    const existing = db.getAutonomousTask(id);
    if (!existing) return null;
    const steps = existing.steps.map((s, idx) =>
      idx === existing.currentStepIndex || s.status === 'failed'
        ? { ...s, status: 'pending' as const, attempts: 0, error: null }
        : s
    );
    const failedIdx = steps.findIndex((s) => s.status === 'pending');
    db.updateAutonomousTask(id, {
      status: 'pending',
      currentStepIndex: failedIdx >= 0 ? failedIdx : 0,
      steps,
      errorMessage: null,
    });
    return TaskPlannerEngine.runTaskFromCurrentStep(id, { userId: userId || existing.userId });
  }

  static cancelTask(id: string): AutonomousTaskRecord | null {
    const db = getJarvisDatabase();
    const existing = db.getAutonomousTask(id);
    if (!existing) return null;
    return db.updateAutonomousTask(id, {
      status: 'cancelled',
      errorMessage: 'Cancelled by user in Workspace.',
    });
  }

  static deleteTask(id: string): boolean {
    return getJarvisDatabase().deleteAutonomousTask(id);
  }

  static exportTaskMarkdown(task: AutonomousTaskRecord): string {
    const lines = [
      `# J.A.R.V.I.S. Autonomous Task Report`,
      `- **Goal**: ${task.goal}`,
      `- **Status**: ${task.status}`,
      `- **Created**: ${task.createdAt}`,
      `- **Updated**: ${task.updatedAt}`,
      '',
      '## Execution Steps',
      ...task.steps.map(
        (s, i) =>
          `${i + 1}. **[${s.status.toUpperCase()}]** ${s.description} (${s.tool}:${s.action})${
            s.outputSummary ? `\n   - Output: ${s.outputSummary}` : ''
          }${s.error ? `\n   - Error: ${s.error}` : ''}`
      ),
    ];
    if (task.resultSummary) {
      lines.push('', '## Summary', task.resultSummary);
    }
    return lines.join('\n');
  }
}
