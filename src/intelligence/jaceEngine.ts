import { getJarvisDatabase } from '../db/jarvisDatabase';
import type {
  JaceContextSnapshot,
  ProactiveSuggestionRecord,
  ProactiveSuggestionStatus,
} from '../types';

export type JaceEventType =
  | 'chat_turn'
  | 'document_uploaded'
  | 'jee_attempt'
  | 'research_conflict'
  | 'provider_error'
  | 'periodic_check';

export class JaceEngine {
  /**
   * Builds a strictly bounded, factual workspace context snapshot from SQLite state.
   * Never hallucinates state and stays well under token budgets (~600 chars).
   */
  static buildCompactContextSnapshot(params: {
    sessionId?: string;
    userId?: string;
    openWidgets?: string[];
    activeTopic?: string | null;
    isOffline?: boolean;
  }): JaceContextSnapshot {
    const db = getJarvisDatabase();
    const sessionId = (params.sessionId || 'default').slice(0, 80);
    const userId = (params.userId || 'default').slice(0, 120);
    const openWidgets = Array.isArray(params.openWidgets)
      ? params.openWidgets.map((w) => String(w).slice(0, 40)).slice(0, 10)
      : [];

    const sessionCtx = db.getSessionContext(sessionId);
    const activeTopic = params.activeTopic || sessionCtx?.activeTopic || null;

    const tasks = db.listAutonomousTasks(sessionId, 20);
    const activeAutonomousTasksCount = tasks.filter((t) =>
      ['pending', 'running', 'paused', 'awaiting_confirmation'].includes(t.status)
    ).length;

    const pendingConfirmationsCount = db.getLatestPendingConfirmationForSession(sessionId) ? 1 : 0;
    const docs = db.listKbDocuments(userId);
    const recentDocumentTitles = docs.slice(0, 4).map((d) => d.title);

    const nowIso = new Date().toISOString();
    const dueRemindersCount = db
      .listReminders(undefined, 40)
      .filter((r) => r.status === 'pending' && (!r.nextRunAt || r.nextRunAt <= nowIso)).length;

    const openIncidentsCount = db.listSystemIncidents('open', 20).length;

    const jeeAnalytics = db.getJeeAnalytics();
    const weakJeeChapters = (jeeAnalytics.chapterStats || [])
      .filter((c) => c.attempted >= 3 && c.accuracyPct < 60)
      .slice(0, 3)
      .map((c) => ({
        subject: c.subject,
        chapter: c.chapter,
        accuracyPct: c.accuracyPct,
        attempts: c.attempted,
      }));

    const parts: string[] = [];
    if (activeTopic) parts.push(`Active topic: ${activeTopic}`);
    if (openWidgets.length > 0) parts.push(`Open HUD widgets: ${openWidgets.join(', ')}`);
    if (activeAutonomousTasksCount > 0) parts.push(`Active autonomous tasks: ${activeAutonomousTasksCount}`);
    if (pendingConfirmationsCount > 0) parts.push(`Pending confirmations: ${pendingConfirmationsCount}`);
    if (docs.length > 0) parts.push(`Indexed documents (${docs.length}): ${recentDocumentTitles.join(' | ')}`);
    if (dueRemindersCount > 0) parts.push(`Due reminders: ${dueRemindersCount}`);
    if (weakJeeChapters.length > 0) {
      parts.push(
        `Weak JEE chapters: ${weakJeeChapters.map((w) => `${w.subject}/${w.chapter} (${w.accuracyPct}%)`).join(', ')}`
      );
    }
    if (openIncidentsCount > 0) parts.push(`Open system incidents: ${openIncidentsCount}`);
    if (params.isOffline) parts.push('Runtime status: offline/local-first mode');

    const compactSummary = parts.join(' • ').slice(0, 750);

    return {
      sessionId,
      userId,
      generatedAt: nowIso,
      isOffline: Boolean(params.isOffline),
      activeTopic,
      openWidgets,
      activeAutonomousTasksCount,
      pendingConfirmationsCount,
      indexedDocumentsCount: docs.length,
      recentDocumentTitles,
      dueRemindersCount,
      openIncidentsCount,
      weakJeeChapters,
      compactSummary,
    };
  }

  /**
   * Event-driven proactive suggestion evaluator.
   * Respects disabled categories, snoozed timers, and dismissed records.
   */
  static evaluateProactiveOpportunities(params: {
    sessionId?: string;
    userId?: string;
    eventType: JaceEventType;
    payload?: Record<string, any>;
  }): ProactiveSuggestionRecord[] {
    const db = getJarvisDatabase();
    const prefs = db.getUserPreferences();
    const disabled = new Set((prefs.disabledProactiveCategories || []).map(String));
    const userId = (params.userId || 'default').slice(0, 120);
    const sessionId = (params.sessionId || 'default').slice(0, 80);

    if (params.eventType === 'document_uploaded' && !disabled.has('knowledge_doc')) {
      const title = String(params.payload?.title || params.payload?.fileName || 'your uploaded document');
      db.upsertProactiveSuggestion({
        userId,
        sessionId,
        category: 'knowledge_doc',
        title: `Study notes ready for "${title.slice(0, 50)}"`,
        message: `You indexed "${title.slice(0, 70)}". Would you like key takeaways or a quick 3-question check?`,
        whySuggested: `Triggered immediately after indexing "${title.slice(0, 70)}" into Knowledge Base.`,
        actionLabel: 'Summarize Document',
        actionType: 'chat_prompt',
        actionPayload: {
          prompt: `Summarize the key concepts and 3 practice questions from my indexed document "${title}"`,
        },
        priority: 'medium',
      });
    }

    if ((params.eventType === 'jee_attempt' || params.eventType === 'periodic_check') && !disabled.has('jee_coach')) {
      const jeeAnalytics = db.getJeeAnalytics();
      const weak = (jeeAnalytics.chapterStats || []).find((c) => c.attempted >= 3 && c.accuracyPct < 60);
      if (weak) {
        db.upsertProactiveSuggestion({
          userId,
          sessionId,
          category: 'jee_coach',
          title: `Focus drill recommended: ${weak.chapter}`,
          message: `Accuracy in ${weak.subject} · ${weak.chapter} is ${weak.accuracyPct}% across ${weak.attempted} attempts. Ready for a targeted revision drill?`,
          whySuggested: `Observed ${weak.accuracyPct}% accuracy across ${weak.attempted} recorded JEE attempts in ${weak.chapter}.`,
          actionLabel: 'Start Revision Drill',
          actionType: 'open_jee',
          actionPayload: { section: 'revision', subject: weak.subject, chapter: weak.chapter },
          priority: 'high',
        });
      }
    }

    if (params.eventType === 'research_conflict' && !disabled.has('research_conflict')) {
      const query = String(params.payload?.query || 'your recent research');
      db.upsertProactiveSuggestion({
        userId,
        sessionId,
        category: 'research_conflict',
        title: 'Conflicting sources detected in research',
        message: `Sources disagreed on "${query.slice(0, 70)}". Inspect the source comparison matrix for clarity.`,
        whySuggested: 'Live verification returned conflicting claims across retrieved sources.',
        actionLabel: 'Open Research Viewer',
        actionType: 'open_widget',
        actionPayload: { widgetId: 'research_viewer' },
        priority: 'high',
      });
    }

    if ((params.eventType === 'provider_error' || params.eventType === 'periodic_check') && !disabled.has('system_health')) {
      const openIncidents = db.listSystemIncidents('open', 10);
      if (openIncidents.length >= 2) {
        db.upsertProactiveSuggestion({
          userId,
          sessionId,
          category: 'system_health',
          title: `${openIncidents.length} system incidents detected`,
          message: `Multiple provider/runtime warnings logged (${openIncidents[0].source}). Run Safe Self-Heal or inspect System Center.`,
          whySuggested: `${openIncidents.length} unresolved incidents are open in System Intelligence Center.`,
          actionLabel: 'Open System Center',
          actionType: 'open_widget',
          actionPayload: { widgetId: 'system_center' },
          priority: 'high',
        });
      }
    }

    if (params.eventType === 'periodic_check' && !disabled.has('reminder_schedule')) {
      const nowMs = Date.now();
      const soon = db.listReminders('pending', 20).find((r) => {
        const dueMs = new Date(r.nextRunAt || r.dueAt).getTime();
        return Number.isFinite(dueMs) && dueMs <= nowMs + 30 * 60_000;
      });
      if (soon) {
        db.upsertProactiveSuggestion({
          userId,
          sessionId,
          category: 'reminder_schedule',
          title: `Upcoming reminder: ${soon.title.slice(0, 50)}`,
          message: `Scheduled around ${new Date(soon.nextRunAt || soon.dueAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`,
          whySuggested: 'Reminder due within the next 30 minutes.',
          actionLabel: 'Open Reminders & Tasks',
          actionType: 'open_widget',
          actionPayload: { widgetId: 'tasks_notes' },
          priority: 'medium',
        });
      }
    }

    return this.getActiveSuggestions(userId);
  }

  static getActiveSuggestions(userId: string = 'default'): ProactiveSuggestionRecord[] {
    const db = getJarvisDatabase();
    const prefs = db.getUserPreferences();
    return db.listProactiveSuggestions({
      userId,
      disabledCategories: prefs.disabledProactiveCategories || [],
      limit: 5,
    });
  }

  static respondToSuggestion(params: {
    id: string;
    action: 'accept' | 'dismiss' | 'snooze' | 'disable_category';
    snoozeMinutes?: number;
  }): { ok: boolean; suggestion: ProactiveSuggestionRecord | null; disabledCategories?: string[] } {
    const db = getJarvisDatabase();
    const existing = db.listProactiveSuggestions({ includeDismissed: true, limit: 50 }).find((s) => s.id === params.id);
    if (!existing) {
      return { ok: false, suggestion: null };
    }

    if (params.action === 'accept') {
      const updated = db.updateProactiveSuggestionStatus(params.id, 'accepted', null);
      return { ok: true, suggestion: updated };
    }
    if (params.action === 'dismiss') {
      const updated = db.updateProactiveSuggestionStatus(params.id, 'dismissed', null);
      return { ok: true, suggestion: updated };
    }
    if (params.action === 'snooze') {
      const mins = Math.max(5, Math.min(1440, params.snoozeMinutes || 60));
      const until = new Date(Date.now() + mins * 60_000).toISOString();
      const updated = db.updateProactiveSuggestionStatus(params.id, 'snoozed', until);
      return { ok: true, suggestion: updated };
    }
    if (params.action === 'disable_category') {
      const prefs = db.getUserPreferences();
      const nextDisabled = Array.from(new Set([...(prefs.disabledProactiveCategories || []), existing.category]));
      db.updateUserPreferences({ disabledProactiveCategories: nextDisabled });
      const updated = db.updateProactiveSuggestionStatus(params.id, 'dismissed', null);
      return { ok: true, suggestion: updated, disabledCategories: nextDisabled };
    }

    return { ok: false, suggestion: existing };
  }
}
