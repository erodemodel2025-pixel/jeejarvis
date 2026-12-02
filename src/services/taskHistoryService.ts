/**
 * JEE JARVIS — Task History & Audit Summary Service
 *
 * Persists executed user commands, actions, outcomes, confirmations, and duration
 * in SQLite while scrubbing sensitive tokens, passwords, or raw clipboard secrets.
 */

import { getJarvisDatabase } from '../db/jarvisDatabase';
import type { TaskHistoryRecord } from '../types';

export function scrubSensitiveText(input: string): string {
  if (!input) return '';
  return input
    .replace(/Bearer\s+[A-Za-z0-9._\-+=]+/gi, 'Bearer [REDACTED]')
    .replace(/\bAIza[0-9A-Za-z\-_]{20,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\b(?:sk|gsk|xai)-[A-Za-z0-9\-_]{16,}\b/gi, '[REDACTED_API_KEY]')
    .replace(/\b(ya29\.[0-9A-Za-z\-_]{20,})\b/g, '[REDACTED_OAUTH_TOKEN]')
    .replace(/\b(password|passcode|pin|otp|cvv|secret)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[REDACTED_CARD]');
}

export class TaskHistoryService {
  static record(input: {
    taskId?: string | null;
    sessionId: string;
    userId?: string;
    command: string;
    status: TaskHistoryRecord['status'];
    actionsSummary: string;
    resultSummary?: string | null;
    errorSummary?: string | null;
    confirmedByUser?: boolean;
    startedAt?: string;
    completedAt?: string | null;
    durationMs?: number | null;
  }): TaskHistoryRecord {
    const db = getJarvisDatabase();
    return db.addTaskHistory({
      taskId: input.taskId ?? null,
      sessionId: input.sessionId,
      userId: input.userId,
      command: scrubSensitiveText(input.command),
      status: input.status,
      actionsSummary: scrubSensitiveText(input.actionsSummary),
      resultSummary: input.resultSummary ? scrubSensitiveText(input.resultSummary) : null,
      errorSummary: input.errorSummary ? scrubSensitiveText(input.errorSummary) : null,
      confirmedByUser: Boolean(input.confirmedByUser),
      startedAt: input.startedAt,
      completedAt: input.completedAt,
      durationMs: input.durationMs ?? null,
    });
  }

  static search(opts?: {
    userId?: string;
    status?: string;
    sinceIso?: string;
    query?: string;
    limit?: number;
  }): TaskHistoryRecord[] {
    const db = getJarvisDatabase();
    const prefs = db.getUserPreferences();
    if (typeof prefs.taskRetentionDays === 'number' && prefs.taskRetentionDays > 0) {
      db.pruneTaskHistory(prefs.taskRetentionDays);
    }
    return db.listTaskHistory(opts);
  }

  static delete(opts?: { userId?: string; id?: string }): number {
    return getJarvisDatabase().deleteTaskHistory(opts);
  }

  static formatConversationalReport(records: TaskHistoryRecord[], label: string = 'recent tasks'): string {
    if (records.length === 0) {
      return `No ${label} recorded yet.`;
    }
    const lines = records.slice(0, 8).map((r, idx) => {
      const when = new Date(r.startedAt).toLocaleString();
      const dur = typeof r.durationMs === 'number' ? ` (${r.durationMs}ms)` : '';
      const outcome = r.errorSummary ? `Error: ${r.errorSummary}` : r.resultSummary || r.actionsSummary;
      return `${idx + 1}. [${r.status.toUpperCase()}] "${r.command.slice(0, 80)}" — ${outcome.slice(0, 140)} (${when}${dur})`;
    });
    return `Here is your ${label} (${records.length} found):\n${lines.join('\n')}`;
  }
}
