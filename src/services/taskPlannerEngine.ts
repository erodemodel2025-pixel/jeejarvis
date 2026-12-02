/**
 * JEE JARVIS — Multi-Step Task Planner & Autonomous Execution Engine
 *
 * Capabilities:
 * - Resolves anaphoric / contextual follow-ups ("open it", "open the official result",
 *   "summarize that page", "do the same thing", "search that again") using SessionTaskContext
 * - Decomposes multi-step goals (up to MAX_STEPS = 8) into ordered, chained steps
 * - Passes step outputs forward (e.g. search results -> official URL -> fetch page -> summarize)
 * - Supports Pause / Resume / Cancel and post-restart recovery via SQLite autonomous_tasks
 * - Enforces confirmation gates for sensitive steps and logs every task in TaskHistoryService
 */

import { AutomationEngine } from '../automation/automationEngine';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import { IntelligenceRouter } from '../managers/intelligenceRouter';
import { PcControlEngine } from '../pcControl/pcControlEngine';
import type {
  AutonomousTaskRecord,
  AutonomousTaskStep,
  PendingConfirmationRecord,
  VerifiedSourceRef,
} from '../types';
import { BrowserAutomationService } from './browserAutomationService';
import { DiagnosticsService } from './diagnosticsService';
import { TaskHistoryService } from './taskHistoryService';

const MAX_STEPS = 8;
const STEP_TIMEOUT_MS = 15_000;

export interface TaskPlanExecutionResult {
  handled: boolean;
  task?: AutonomousTaskRecord;
  reply: string;
  sources: VerifiedSourceRef[];
  pendingConfirmation?: PendingConfirmationRecord | null;
  status: 'completed' | 'awaiting_confirmation' | 'paused' | 'cancelled' | 'failed';
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`Step "${label}" timed out after ${Math.round(ms / 1000)}s.`)), ms)
    ),
  ]);
}

function makeStep(
  index: number,
  tool: AutonomousTaskStep['tool'],
  action: string,
  description: string,
  params: Record<string, any> = {},
  requiresConfirmation = false
): AutonomousTaskStep {
  return {
    id: `stp_${index + 1}`,
    index,
    tool,
    action,
    description,
    params,
    requiresConfirmation,
    status: 'pending',
    attempts: 0,
  };
}

export class TaskPlannerEngine {
  static async handleContextualFollowUp(params: {
    userText: string;
    sessionId: string;
    userId?: string;
    useGeminiGrounding?: boolean;
  }): Promise<TaskPlanExecutionResult | null> {
    const clean = params.userText.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    const lower = clean.toLowerCase();
    const db = getJarvisDatabase();
    const ctx = db.getSessionTaskContext(params.sessionId);

    // 1. "Do the same thing" / "Repeat that action" / "Search that again"
    if (/^(?:please\s+)?(?:do\s+the\s+same\s+thing|repeat\s+(?:that|the\s+last)\s+(?:task|command|action)|search\s+(?:that|it)\s+again|run\s+last\s+command)\b[.?!]*$/i.test(lower)) {
      if (!ctx.lastCommand) {
        return {
          handled: true,
          status: 'failed',
          sources: [],
          reply: 'There is no previous executable command recorded in this session yet.',
        };
      }
      // Prevent recursive loop if lastCommand itself was "do the same thing"
      if (/do\s+the\s+same\s+thing|search\s+that\s+again/i.test(ctx.lastCommand)) {
        return {
          handled: true,
          status: 'failed',
          sources: [],
          reply: 'Loop prevented: cannot recursively repeat the repeat command itself.',
        };
      }
      if (/^search\s+/i.test(ctx.lastCommand) || /search\s+(?:that|it)\s+again/i.test(lower)) {
        const query = ctx.lastCommand.replace(/^search\s+(?:for\s+)?/i, '').trim();
        const searchRes = await BrowserAutomationService.searchWebAndStore({
          query,
          sessionId: params.sessionId,
          useGeminiGrounding: params.useGeminiGrounding,
        });
        const reply = searchRes.results.length
          ? `Searched again for "${query}":\n${searchRes.results
              .slice(0, 4)
              .map((r, i) => `${i + 1}. ${r.title} — ${r.url}`)
              .join('\n')}\n\n${searchRes.summary}`
          : searchRes.summary;
        TaskHistoryService.record({
          sessionId: params.sessionId,
          userId: params.userId,
          command: clean,
          status: searchRes.ok ? 'completed' : 'failed',
          actionsSummary: `Re-ran search for "${query}"`,
          resultSummary: reply.slice(0, 400),
        });
        return { handled: true, status: searchRes.ok ? 'completed' : 'failed', sources: searchRes.sources, reply };
      }
      // Otherwise let decomposed planner re-run lastCommand
      return this.executeMultiStepGoal({
        goal: ctx.lastCommand,
        sessionId: params.sessionId,
        userId: params.userId,
        useGeminiGrounding: params.useGeminiGrounding,
        forcePlan: true,
      });
    }

    // 2. "Open the official result" / "Open first result" / "Open it" / "Open that link"
    const wantsOfficialOrFirst =
      /\b(?:open|visit|read|click|load|show)\s+(?:the\s+)?(?:official|first|top|best)\s+(?:result|link|website|site|portal|page)\b/i.test(
        lower
      );
    const wantsOpenIt = /^(?:please\s+)?(?:open|visit|load|read|inspect)\s+(?:it|that|this|that\s+link|that\s+page|the\s+link|the\s+result)\b[.?!]*$/i.test(
      lower
    );

    if (wantsOfficialOrFirst || wantsOpenIt) {
      let targetUrl: string | null = null;
      let label = '';

      if (ctx.lastSearchResults.length > 0 && (wantsOfficialOrFirst || !ctx.lastOpenedUrl)) {
        const picked = wantsOfficialOrFirst
          ? BrowserAutomationService.selectOfficialResult(ctx.lastSearchResults, clean)
          : ctx.lastSearchResults[0];
        if (picked) {
          targetUrl = picked.url;
          label = picked.title;
        }
      } else if (ctx.lastOpenedUrl) {
        targetUrl = ctx.lastOpenedUrl;
        label = ctx.lastOpenedUrl;
      }

      // If no web result but there is a last file search result and user said "open it"
      if (!targetUrl && wantsOpenIt && ctx.lastFileResults.length > 0) {
        const fileTarget = ctx.lastFileResults[0];
        const exec = await PcControlEngine.executeAction({
          action: 'read_file',
          params: { filePath: fileTarget.path },
          sessionId: params.sessionId,
        });
        TaskHistoryService.record({
          sessionId: params.sessionId,
          userId: params.userId,
          command: clean,
          status: exec.ok ? 'completed' : 'failed',
          actionsSummary: `Opened contextual file ${fileTarget.name}`,
          resultSummary: exec.message.slice(0, 400),
        });
        return {
          handled: true,
          status: exec.ok ? 'completed' : 'failed',
          sources: [],
          reply: exec.message,
        };
      }

      if (!targetUrl) {
        return {
          handled: true,
          status: 'failed',
          sources: [],
          reply: 'I do not have a recent search result or file in this session to open yet. Ask me to search or find a file first.',
        };
      }

      const page = await BrowserAutomationService.fetchPublicPage(targetUrl, params.sessionId);
      if (!page.ok) {
        TaskHistoryService.record({
          sessionId: params.sessionId,
          userId: params.userId,
          command: clean,
          status: 'failed',
          actionsSummary: `Attempted to open ${targetUrl}`,
          errorSummary: page.error || 'Restricted or unreachable webpage',
        });
        return {
          handled: true,
          status: 'failed',
          sources: [{ id: 'WEB-1', sourceName: label || targetUrl, sourceUrl: targetUrl }],
          reply: `Could not open ${targetUrl}: ${page.error || 'Page unavailable.'}`,
        };
      }

      const preview = page.textContent.slice(0, 900);
      const reply = `Opened **${page.title || label}** (${page.finalUrl}):\n\n${preview}${page.textContent.length > 900 ? '...' : ''}`;
      TaskHistoryService.record({
        sessionId: params.sessionId,
        userId: params.userId,
        command: clean,
        status: 'completed',
        actionsSummary: `Opened ${page.finalUrl}`,
        resultSummary: page.title || page.finalUrl,
      });
      return {
        handled: true,
        status: 'completed',
        sources: [{ id: 'WEB-1', sourceName: page.title || label || page.finalUrl, sourceUrl: page.finalUrl, verificationStatus: 'verified' }],
        reply,
      };
    }

    // 3. "Summarize that page" / "Summarize it" (when a page URL was recently opened)
    if (
      /^(?:please\s+)?(?:summarize|brief|recap|tl;dr)\s+(?:that|this|the)\s+(?:page|website|article|site|result)\b/i.test(lower) ||
      (/^(?:please\s+)?summarize\s+it\b/i.test(lower) && Boolean(ctx.lastOpenedUrl))
    ) {
      if (!ctx.lastOpenedUrl) {
        return {
          handled: true,
          status: 'failed',
          sources: [],
          reply: 'No webpage has been opened in this session yet to summarize.',
        };
      }
      const page = await BrowserAutomationService.fetchPublicPage(ctx.lastOpenedUrl, params.sessionId);
      if (!page.ok) {
        return {
          handled: true,
          status: 'failed',
          sources: [{ id: 'WEB-1', sourceName: ctx.lastOpenedUrl, sourceUrl: ctx.lastOpenedUrl }],
          reply: `Unable to read ${ctx.lastOpenedUrl} for summarization: ${page.error}`,
        };
      }
      const summary = await this.summarizeExtractedText(page.title, page.textContent);
      const reply = `Summary of **${page.title}** (${page.finalUrl}):\n\n${summary}`;
      TaskHistoryService.record({
        sessionId: params.sessionId,
        userId: params.userId,
        command: clean,
        status: 'completed',
        actionsSummary: `Summarized ${page.finalUrl}`,
        resultSummary: summary.slice(0, 400),
      });
      return {
        handled: true,
        status: 'completed',
        sources: [{ id: 'WEB-1', sourceName: page.title, sourceUrl: page.finalUrl, verificationStatus: 'verified' }],
        reply,
      };
    }

    return null;
  }

  static async summarizeExtractedText(title: string, content: string): Promise<string> {
    const cleanContent = (content || '').trim().slice(0, 6000);
    if (!cleanContent) return `Page "${title}" returned no readable text body.`;
    try {
      const synth = await IntelligenceRouter.summarizeWithFreeModel(
        `Summarize this public webpage cleanly in 3-5 bullet points without inventing facts outside the text.\nTitle: ${title}\nContent:\n${cleanContent}`
      );
      if (synth.ok && synth.summary) return synth.summary;
    } catch {
      // fall through to extractive fallback
    }
    const sentences = cleanContent
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 25)
      .slice(0, 4);
    return sentences.length > 0 ? sentences.join(' ') : cleanContent.slice(0, 500);
  }

  /**
   * Detects multi-step goals in English, Tamil, or Tanglish and decomposes them into <= 8 steps.
   */
  static decomposeGoal(goalText: string): AutonomousTaskStep[] {
    const clean = goalText.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    const steps: AutonomousTaskStep[] = [];

    // Pattern A: Compound "Open <app> and type <text>" sequence
    const openAndType = clean.match(
      /^(?:please\s+)?(?:open|launch|start)\s+(notepad|vscode|terminal|cmd|chrome)\s+(?:and(?:\s+then)?|then|,)\s+type\s+["']?(.+?)["']?$/i
    );
    if (openAndType) {
      steps.push(makeStep(0, 'pc_control', 'open_app', `Open ${openAndType[1].trim()}`, { app: openAndType[1].trim() }, true));
      steps.push(makeStep(1, 'pc_control', 'keyboard_type', `Type text into active window`, { text: openAndType[2].trim() }, true));
      return steps.slice(0, MAX_STEPS);
    }

    // Pattern B: Web workflow ("search <X>, open official/first result, and summarize")
    const hasSearch = /\b(?:search|find|look\s+up|research)\b/i.test(clean);
    const hasOpenResult = /\b(?:open|visit|click|pick|read)\s+(?:the\s+)?(?:official|first|top)\s+(?:result|link|website|site|page)\b|\bopen\s+it\b/i.test(
      clean
    );
    const hasSummarize = /\b(?:summarize|summary|brief|explain\s+it)\b/i.test(clean);

    if (hasSearch && (hasOpenResult || hasSummarize)) {
      const appLaunchMatch = clean.match(/\b(?:open|launch)\s+(chrome|firefox|edge|browser)\b/i);
      if (appLaunchMatch?.[1]) {
        steps.push(makeStep(steps.length, 'pc_control', 'open_app', `Open ${appLaunchMatch[1]}`, { app: appLaunchMatch[1] }, true));
      }

      const queryMatch = clean.match(/\b(?:search(?:\s+for)?|look\s+up|find)\s+(.+?)(?=,|\s+(?:and\s+then|then|and\s+(?:open|pick|visit|read|summarize)|பிறகு|apram)\b|$)/i);
      const query = (queryMatch?.[1] || clean)
        .replace(/\b(?:official\s+)?(?:result|link)\b/gi, '')
        .trim();

      steps.push(makeStep(steps.length, 'browser', 'web_search', `Search the web for "${query}"`, { query }));
      if (hasOpenResult) {
        steps.push(
          makeStep(steps.length, 'browser', 'open_official_result', `Open the top/official search result`, { queryHint: query })
        );
      }
      if (hasSummarize) {
        steps.push(makeStep(steps.length, 'llm_summarize', 'summarize_page', `Summarize the retrieved content`, {}));
      }
      return steps.slice(0, MAX_STEPS);
    }

    // Pattern C: Multi-clause split across English / Tamil ("பிறகு") / Tanglish ("apram")
    const clauses = clean
      .split(/\s*(?:,|;|\band\s+then\b|\bthen\b|\bafter\s+that\b|\bபிறகு\b|\bapram\b|\band\s+(?=(?:create|open|search|find|read|summarize|remind|schedule|check|scan|organize|type|press|click|copy|move|rename|delete)\b))\s*/i)
      .map((c) => c.trim())
      .filter((c) => c.length >= 3);

    if (clauses.length < 2) {
      return [];
    }

    for (const c of clauses) {
      if (steps.length >= MAX_STEPS) break;
      const lower = c.toLowerCase();

      const folderM = c.match(/^(?:create|make)\s+(?:a\s+)?(?:folder|directory)\s+(?:named\s+|called\s+)?(.+)$/i);
      if (folderM) {
        steps.push(makeStep(steps.length, 'pc_control', 'create_folder', `Create folder "${folderM[1].trim()}"`, { folderPath: folderM[1].trim() }, false));
        continue;
      }

      const fileM = c.match(/^(?:create|make|write)\s+(?:a\s+)?file\s+(?:named\s+|called\s+)?([^\s]+)(?:\s+(?:with(?:\s+content|\s+text)?|containing|saying)\s+(.+))?$/i);
      if (fileM) {
        steps.push(
          makeStep(
            steps.length,
            'pc_control',
            'create_file',
            `Create file "${fileM[1].trim()}"`,
            { filePath: fileM[1].trim(), content: (fileM[2] || '').trim() },
            false
          )
        );
        continue;
      }

      const appM = c.match(/^(?:open|launch|start)\s+(chrome|firefox|edge|vscode|notepad|calculator|files|terminal|cmd|powershell|browser)$/i);
      if (appM) {
        steps.push(makeStep(steps.length, 'pc_control', 'open_app', `Open ${appM[1]}`, { app: appM[1] }, true));
        continue;
      }

      const typeM = c.match(/^type\s+["']?(.+?)["']?$/i);
      if (typeM) {
        steps.push(makeStep(steps.length, 'pc_control', 'keyboard_type', `Type "${typeM[1]}"`, { text: typeM[1] }, true));
        continue;
      }

      const searchM = c.match(/^(?:search(?:\s+for)?|look\s+up)\s+(.+)$/i);
      if (searchM) {
        steps.push(makeStep(steps.length, 'browser', 'web_search', `Search for "${searchM[1].trim()}"`, { query: searchM[1].trim() }));
        continue;
      }

      if (/\b(?:open|visit|pick)\s+(?:the\s+)?(?:official|first|top)\b/i.test(lower)) {
        steps.push(makeStep(steps.length, 'browser', 'open_official_result', 'Open official/first search result', {}));
        continue;
      }

      if (/\b(?:summarize|summary)\b/i.test(lower)) {
        steps.push(makeStep(steps.length, 'llm_summarize', 'summarize_page', 'Summarize output from previous step', {}));
        continue;
      }

      if (/\b(?:remind\s+me|set\s+(?:a\s+)?reminder|schedule\s+(?:a\s+)?reminder)\b/i.test(lower)) {
        steps.push(makeStep(steps.length, 'automation', 'create_reminder', `Schedule reminder: ${c}`, { text: c }));
        continue;
      }

      if (/\b(?:system\s+info|ram|cpu|battery)\b/i.test(lower)) {
        steps.push(makeStep(steps.length, 'pc_control', 'system_info', 'Inspect host system metrics', {}));
        continue;
      }

      if (/\b(?:duplicate|duplicates)\b/i.test(lower)) {
        steps.push(makeStep(steps.length, 'pc_control', 'duplicate_scan', 'Scan workspace for duplicate files', {}));
        continue;
      }
    }

    return steps.length >= 2 ? steps.slice(0, MAX_STEPS) : [];
  }

  static async executeMultiStepGoal(params: {
    goal: string;
    sessionId: string;
    userId?: string;
    useGeminiGrounding?: boolean;
    forcePlan?: boolean;
  }): Promise<TaskPlanExecutionResult | null> {
    const steps = this.decomposeGoal(params.goal);
    if (steps.length < 2 && !params.forcePlan) {
      return null;
    }

    const db = getJarvisDatabase();
    const taskSteps =
      steps.length > 0
        ? steps
        : [makeStep(0, 'browser', 'web_search', `Search for "${params.goal}"`, { query: params.goal })];

    const task = db.createAutonomousTask({
      sessionId: params.sessionId,
      userId: params.userId,
      goal: params.goal,
      steps: taskSteps,
      contextData: { useGeminiGrounding: Boolean(params.useGeminiGrounding) },
    });

    return this.runTaskFromCurrentStep(task.id, { userId: params.userId });
  }

  static async runTaskFromCurrentStep(
    taskId: string,
    opts?: { userId?: string; approvedConfirmationStep?: number }
  ): Promise<TaskPlanExecutionResult> {
    const db = getJarvisDatabase();
    let task = db.getAutonomousTask(taskId);
    if (!task) {
      return {
        handled: true,
        status: 'failed',
        sources: [],
        reply: 'Task record was not found.',
      };
    }

    const startedMs = Date.now();
    const steps = [...task.steps];
    const ctxData: Record<string, any> = { ...(task.contextData || {}) };
    const collectedSources: VerifiedSourceRef[] = [];
    const outputs: string[] = [];

    task = db.updateAutonomousTask(taskId, { status: 'running' })!;

    let idx = task.currentStepIndex;
    let loopCounter = 0;

    while (idx < steps.length) {
      // Loop guard
      loopCounter += 1;
      if (loopCounter > MAX_STEPS * 2) {
        const err = 'Task halted by execution loop guard.';
        task = db.updateAutonomousTask(taskId, {
          status: 'failed',
          currentStepIndex: idx,
          steps,
          contextData: ctxData,
          errorMessage: err,
        })!;
        return { handled: true, task, status: 'failed', sources: collectedSources, reply: err };
      }

      // Check external pause/cancel
      const fresh = db.getAutonomousTask(taskId);
      if (!fresh || fresh.status === 'paused' || fresh.status === 'cancelled') {
        return {
          handled: true,
          task: fresh || task,
          status: (fresh?.status as any) || 'paused',
          sources: collectedSources,
          reply:
            fresh?.status === 'cancelled'
              ? `Task "${task.goal}" cancelled at step ${idx + 1}.`
              : `Task "${task.goal}" paused before step ${idx + 1}. Say "resume task" or "continue" to finish.`,
        };
      }

      const step = steps[idx];
      if (step.status === 'completed') {
        idx += 1;
        continue;
      }

      // Gate sensitive steps unless explicitly approved for this step
      if (step.requiresConfirmation && opts?.approvedConfirmationStep !== idx) {
        step.status = 'awaiting_confirmation';
        const pending = db.createPendingConfirmation({
          module: 'task_planner',
          action: `task_step:${taskId}:${idx}`,
          title: `Confirm Task Step ${idx + 1}/${steps.length}: ${step.description}`,
          description: `Approve executing step "${step.description}" for task "${task.goal}"?`,
          params: { taskId, stepIndex: idx },
          sessionId: task.sessionId,
        });
        task = db.updateAutonomousTask(taskId, {
          status: 'awaiting_confirmation',
          currentStepIndex: idx,
          steps,
          contextData: ctxData,
          confirmationToken: pending.token,
        })!;
        return {
          handled: true,
          task,
          status: 'awaiting_confirmation',
          pendingConfirmation: pending,
          sources: collectedSources,
          reply:
            (outputs.length > 0 ? `${outputs.join('\n')}\n\n` : '') +
            `Paused at Step ${idx + 1}/${steps.length} (${step.description}) for confirmation. Reply "confirm" or click Approve to continue, or "cancel" to abort.`,
        };
      }

      step.status = 'running';
      let lastStepErr: string | null = null;
      let succeeded = false;

      while (step.attempts < 2 && !succeeded) {
        step.attempts += 1;
        try {
          const outcome = await withTimeout(
            this.executeSingleStep(step, task.sessionId, ctxData, opts?.approvedConfirmationStep === idx),
            STEP_TIMEOUT_MS,
            step.description
          );
          if (outcome.sources) collectedSources.push(...outcome.sources);
          if (outcome.ok) {
            step.status = 'completed';
            step.outputSummary = outcome.summary;
            step.outputData = outcome.data;
            step.error = null;
            outputs.push(`Step ${idx + 1} (${step.description}): ${outcome.summary}`);
            succeeded = true;
          } else {
            lastStepErr = outcome.error || outcome.summary;
            // Do not retry explicit policy/companion offline blocks
            if (outcome.nonRetryable) break;
          }
        } catch (err: any) {
          lastStepErr = err?.message || 'Step execution failed.';
        }
      }

      if (!succeeded) {
        step.status = 'failed';
        step.error = lastStepErr || 'Step failed';
        // Handle graceful continuation if open_app requires companion while web steps remain
        if (step.tool === 'pc_control' && step.action === 'open_app' && idx < steps.length - 1 && steps.some((s) => s.tool === 'browser')) {
          step.outputSummary = `${lastStepErr} (Continuing browser research steps in web sandbox.)`;
          outputs.push(`Step ${idx + 1} (${step.description}): ${step.outputSummary}`);
          idx += 1;
          db.updateAutonomousTask(taskId, { currentStepIndex: idx, steps, contextData: ctxData });
          continue;
        }

        const errSummary = `Halted at Step ${idx + 1}/${steps.length} (${step.description}): ${step.error}`;
        task = db.updateAutonomousTask(taskId, {
          status: 'failed',
          currentStepIndex: idx,
          steps,
          contextData: ctxData,
          resultSummary: outputs.join('\n'),
          errorMessage: errSummary,
        })!;

        DiagnosticsService.recordError({
          category: 'automation',
          source: `TaskPlanner:${step.action}`,
          severity: 'error',
          message: errSummary,
          notifyIfRepeated: false,
        });

        TaskHistoryService.record({
          taskId,
          sessionId: task.sessionId,
          userId: opts?.userId || task.userId,
          command: task.goal,
          status: 'failed',
          actionsSummary: steps.map((s) => `${s.action}:${s.status}`).join(' -> '),
          resultSummary: outputs.join(' | '),
          errorSummary: errSummary,
          confirmedByUser: opts?.approvedConfirmationStep !== undefined,
          durationMs: Date.now() - startedMs,
        });

        return {
          handled: true,
          task,
          status: 'failed',
          sources: collectedSources,
          reply: outputs.length > 0 ? `${outputs.join('\n')}\n\n${errSummary}` : errSummary,
        };
      }

      idx += 1;
      db.updateAutonomousTask(taskId, { currentStepIndex: idx, steps, contextData: ctxData });
    }

    const finalReply = outputs.join('\n\n') || `Completed all ${steps.length} step(s) for "${task.goal}".`;
    task = db.updateAutonomousTask(taskId, {
      status: 'completed',
      currentStepIndex: steps.length,
      steps,
      contextData: ctxData,
      resultSummary: finalReply,
      confirmationToken: null,
    })!;

    db.upsertSessionTaskContext(task.sessionId, { activeTaskId: null, lastCommand: task.goal });

    TaskHistoryService.record({
      taskId,
      sessionId: task.sessionId,
      userId: opts?.userId || task.userId,
      command: task.goal,
      status: 'completed',
      actionsSummary: steps.map((s) => s.action).join(' -> '),
      resultSummary: finalReply.slice(0, 600),
      confirmedByUser: opts?.approvedConfirmationStep !== undefined,
      durationMs: Date.now() - startedMs,
    });

    AutomationEngine.pushSmartNotification({
      title: 'Autonomous Task Completed',
      message: `Completed "${task.goal.slice(0, 80)}" (${steps.length} steps).`,
      priority: 'task_completion',
      category: 'task_completion',
    });

    return {
      handled: true,
      task,
      status: 'completed',
      sources: collectedSources,
      reply: finalReply,
    };
  }

  private static async executeSingleStep(
    step: AutonomousTaskStep,
    sessionId: string,
    ctxData: Record<string, any>,
    confirmed: boolean
  ): Promise<{ ok: boolean; summary: string; data?: any; error?: string; nonRetryable?: boolean; sources?: VerifiedSourceRef[] }> {
    if (step.tool === 'pc_control') {
      const exec = await PcControlEngine.executeAction({
        action: step.action as any,
        params: step.params,
        sessionId,
        confirmed: confirmed || !step.requiresConfirmation,
      });
      if (exec.ok && exec.data?.path && step.action === 'create_folder') {
        ctxData.createdFolder = exec.data.path;
      }
      return {
        ok: exec.ok,
        summary: exec.message,
        data: exec.data,
        error: exec.ok ? undefined : exec.message,
        nonRetryable: exec.status === 'blocked' || Boolean(exec.data?.companionRequired),
      };
    }

    if (step.tool === 'browser') {
      if (step.action === 'web_search') {
        const res = await BrowserAutomationService.searchWebAndStore({
          query: String(step.params.query || ''),
          sessionId,
          useGeminiGrounding: Boolean(ctxData.useGeminiGrounding),
        });
        ctxData.lastSearchResults = res.results;
        ctxData.searchSummary = res.summary;
        return {
          ok: res.ok && res.results.length > 0,
          summary: res.results.length > 0 ? `Found ${res.results.length} result(s) (top: ${res.results[0].url}).` : res.summary,
          data: res.results,
          sources: res.sources,
          error: res.results.length === 0 ? res.summary : undefined,
        };
      }

      if (step.action === 'open_official_result') {
        const candidates = Array.isArray(ctxData.lastSearchResults)
          ? ctxData.lastSearchResults
          : getJarvisDatabase().getSessionTaskContext(sessionId).lastSearchResults;
        const picked = BrowserAutomationService.selectOfficialResult(candidates, String(step.params.queryHint || ''));
        if (!picked) {
          return { ok: false, summary: 'No search results available to open.', error: 'No search results available.', nonRetryable: true };
        }
        const page = await BrowserAutomationService.fetchPublicPage(picked.url, sessionId);
        if (!page.ok) {
          return {
            ok: false,
            summary: page.error || `Failed to open ${picked.url}.`,
            error: page.error,
            nonRetryable: page.restrictedReason === 'ssrf_blocked' || page.restrictedReason === 'captcha_detected',
            sources: [{ id: 'WEB-1', sourceName: picked.title, sourceUrl: picked.url }],
          };
        }
        ctxData.openedPage = page;
        return {
          ok: true,
          summary: `Opened ${page.title} (${page.finalUrl}).`,
          data: { title: page.title, url: page.finalUrl },
          sources: [{ id: 'WEB-1', sourceName: page.title, sourceUrl: page.finalUrl, verificationStatus: 'verified' }],
        };
      }
    }

    if (step.tool === 'llm_summarize') {
      const page = ctxData.openedPage;
      const sourceText = page?.textContent || ctxData.searchSummary || '';
      const title = page?.title || 'Search Result';
      if (!sourceText) {
        return { ok: false, summary: 'No retrieved content available to summarize.', nonRetryable: true };
      }
      const summary = await this.summarizeExtractedText(title, sourceText);
      return { ok: true, summary };
    }

    if (step.tool === 'automation' && step.action === 'create_reminder') {
      const rem = AutomationEngine.createReminder({
        title: String(step.params.title || step.params.text || 'Task Reminder').slice(0, 120),
        dueAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        recurrence: 'none',
      });
      return { ok: true, summary: `Scheduled reminder "${rem.reminder.title}".`, data: rem.reminder };
    }

    return { ok: false, summary: `Unsupported step tool ${step.tool}`, nonRetryable: true };
  }

  static pauseActiveTask(sessionId: string): AutonomousTaskRecord | null {
    const db = getJarvisDatabase();
    const task = db.getLatestResumableTask(sessionId);
    if (!task) return null;
    return db.updateAutonomousTask(task.id, { status: 'paused' });
  }

  static cancelActiveTask(sessionId: string): number {
    return getJarvisDatabase().cancelActiveAutonomousTasks(sessionId);
  }

  static async resumeLatestTask(sessionId: string, userId?: string): Promise<TaskPlanExecutionResult | null> {
    const db = getJarvisDatabase();
    const task = db.getLatestResumableTask(sessionId);
    if (!task) return null;
    if (task.status === 'awaiting_confirmation' && task.confirmationToken) {
      db.resolvePendingConfirmation(task.confirmationToken, 'approved');
      return this.runTaskFromCurrentStep(task.id, { userId, approvedConfirmationStep: task.currentStepIndex });
    }
    return this.runTaskFromCurrentStep(task.id, { userId });
  }
}
