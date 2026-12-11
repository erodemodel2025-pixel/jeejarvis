/**
 * JEE JARVIS 2.0 — Module 4: Automation & Persistent Task Scheduling Engine
 *
 * Capabilities:
 * - Natural-language reminder parser (dates, relative offsets, times, recurring rules)
 * - Persistent SQLite-backed scheduling ticker with missed-task recovery after restarts
 * - Deduplication via SQLite unique dedupe keys
 * - Notification queue for UI toast + voice announcement
 * - Predefined safe automation workflows with confirmation gates & execution logs
 */

import { getJarvisDatabase } from '../db/jarvisDatabase';
import { ResearchManager } from '../managers/researchManager';
import { PcControlEngine } from '../pcControl/pcControlEngine';
import type {
  AutomationLogRecord,
  AutomationNotification,
  PendingConfirmationRecord,
  RecurrencePattern,
  ReminderRecord,
} from '../types';

export interface ParsedReminderIntent {
  operation: 'create' | 'list' | 'complete' | 'delete' | 'update' | 'snooze';
  title?: string;
  dueAtIso?: string;
  recurrence?: RecurrencePattern;
  timezone?: string;
  targetQuery?: string;
  snoozeMinutes?: number;
}

export interface WorkflowDefinition {
  id: 'study_launch' | 'organize_study_files' | 'daily_research_summary' | 'project_checklist' | 'maintenance_checklist';
  name: string;
  description: string;
  requiresConfirmation: boolean;
  steps: string[];
}

export const WORKFLOW_CATALOG: WorkflowDefinition[] = [
  {
    id: 'study_launch',
    name: 'Study Environment Launch',
    description: 'Opens approved JEE/study portals (or provides verified links) and logs an active study checklist reminder.',
    requiresConfirmation: true,
    steps: ['Check system readiness', 'Open approved study resource links', 'Log active 45-minute focus checkpoint'],
  },
  {
    id: 'organize_study_files',
    name: 'Study File Organization Audit',
    description: 'Scans approved workspace folders and builds a safe, non-destructive categorization index of notes, PDFs, code, and images.',
    requiresConfirmation: true,
    steps: ['Scan approved directories', 'Group files by extension and topic', 'Report cleanup & archival recommendations'],
  },
  {
    id: 'daily_research_summary',
    name: 'Daily Live Research Brief',
    description: 'Runs a verified live research pass on your chosen topic and saves the summary to automation logs.',
    requiresConfirmation: true,
    steps: ['Fetch verified live sources', 'Cross-check consensus & dates', 'Save concise summary log'],
  },
  {
    id: 'project_checklist',
    name: 'Project Milestone Reminders',
    description: 'Generates structured checkpoint reminders (+1 day and +3 days) inside SQLite.',
    requiresConfirmation: true,
    steps: ['Validate project title & schedule', 'Create milestone reminders with deduplication', 'Log workflow completion'],
  },
  {
    id: 'maintenance_checklist',
    name: 'System Maintenance & Health Check',
    description: 'Audits memory, storage, pending reminders, and database integrity safely.',
    requiresConfirmation: false,
    steps: ['Collect CPU/RAM/storage telemetry', 'Inspect pending & overdue reminders', 'Write SQLite audit summary'],
  },
];

const WEEKDAY_INDEX: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const WEEKDAY_TOKEN: Record<number, RecurrencePattern> = {
  0: 'weekly:sun',
  1: 'weekly:mon',
  2: 'weekly:tue',
  3: 'weekly:wed',
  4: 'weekly:thu',
  5: 'weekly:fri',
  6: 'weekly:sat',
};

function parseTimeOfDay(text: string): { hour: number; minute: number; matched: boolean } {
  // Matches: "at 5 PM", "at 5:30 pm", "at 17:45", "9 am"
  const m = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (!m) return { hour: 9, minute: 0, matched: false };

  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const meridiem = m[3]?.toLowerCase();

  // Guard against matching standalone "in 30 minutes" or dates like "2026"
  if (!m[3] && !/\bat\b/i.test(text.slice(Math.max(0, (m.index || 0) - 5), (m.index || 0) + 4)) && !m[2]) {
    return { hour: 9, minute: 0, matched: false };
  }
  if (hour > 23 || minute > 59) return { hour: 9, minute: 0, matched: false };

  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  return { hour, minute, matched: true };
}

export function computeNextRunIso(currentDueIso: string, recurrence: RecurrencePattern): string | null {
  if (!recurrence || recurrence === 'none') return null;
  const base = new Date(currentDueIso);
  if (Number.isNaN(base.getTime())) return null;

  const next = new Date(base.getTime());
  if (recurrence === 'hourly') {
    next.setHours(next.getHours() + 1);
  } else if (recurrence === 'daily') {
    next.setDate(next.getDate() + 1);
  } else if (recurrence === 'weekdays') {
    do {
      next.setDate(next.getDate() + 1);
    } while (next.getDay() === 0 || next.getDay() === 6);
  } else if (recurrence.startsWith('weekly:')) {
    next.setDate(next.getDate() + 7);
  } else {
    return null;
  }

  // Ensure recurring next run jumps strictly into the future if machine was offline multiple intervals
  const now = Date.now();
  let guard = 0;
  while (next.getTime() <= now && guard < 120) {
    guard++;
    if (recurrence === 'hourly') next.setHours(next.getHours() + 1);
    else if (recurrence === 'daily') next.setDate(next.getDate() + 1);
    else if (recurrence === 'weekdays') {
      do {
        next.setDate(next.getDate() + 1);
      } while (next.getDay() === 0 || next.getDay() === 6);
    } else if (recurrence.startsWith('weekly:')) {
      next.setDate(next.getDate() + 7);
    }
  }
  return next.toISOString();
}

const TZ_OFFSETS_MINUTES: Record<string, { offsetMin: number; iana: string }> = {
  ist: { offsetMin: 330, iana: 'Asia/Kolkata' },
  utc: { offsetMin: 0, iana: 'UTC' },
  gmt: { offsetMin: 0, iana: 'UTC' },
  est: { offsetMin: -300, iana: 'America/New_York' },
  edt: { offsetMin: -240, iana: 'America/New_York' },
  pst: { offsetMin: -480, iana: 'America/Los_Angeles' },
  pdt: { offsetMin: -420, iana: 'America/Los_Angeles' },
  cet: { offsetMin: 60, iana: 'Europe/Berlin' },
  jst: { offsetMin: 540, iana: 'Asia/Tokyo' },
  sgt: { offsetMin: 480, iana: 'Asia/Singapore' },
};

function getTimezoneOffsetMinutes(tzName: string, refDate: Date): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tzName,
      timeZoneName: 'shortOffset',
    }).formatToParts(refDate);
    const gmtPart = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    const m = gmtPart.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/i);
    if (!m) return 0;
    const sign = m[1] === '-' ? -1 : 1;
    return sign * (Number(m[2]) * 60 + Number(m[3] || 0));
  } catch {
    return -refDate.getTimezoneOffset();
  }
}

export function parseNaturalReminderRequest(
  rawInput: string,
  nowDate: Date = new Date(),
  preferredTimezone?: string
): ParsedReminderIntent | null {
  const clean = rawInput.trim();
  const lower = clean.toLowerCase();

  // 1. Listing reminders
  if (
    /\b(show|list|view|get|check|what\s+are)\s+(?:my\s+)?(?:pending\s+|active\s+|all\s+)?reminders?\b/i.test(lower) ||
    /\bmy\s+pending\s+tasks\b/i.test(lower)
  ) {
    return { operation: 'list' };
  }

  // 2. Completing reminders
  const completeMatch = clean.match(/\b(?:complete|finish|mark\s+(?:done|complete(?:d)?)|done\s+with)\s+(?:the\s+)?reminder\s*(?:for|about|to)?\s*(.+)$/i);
  if (completeMatch) {
    return { operation: 'complete', targetQuery: completeMatch[1].trim() };
  }

  // 3. Deleting reminders
  const deleteMatch = clean.match(/\b(?:delete|remove|cancel)\s+(?:the\s+)?reminder\s*(?:for|about|to|called)?\s*(.+)$/i);
  if (deleteMatch) {
    return { operation: 'delete', targetQuery: deleteMatch[1].trim() };
  }

  // 3b. Snoozing reminders ("snooze my physics reminder for 15 minutes", "snooze reminder for 10 mins")
  const snoozeMatch = clean.match(/\bsnooze\s+(?:the\s+|my\s+)?(?:(.+?)\s+)?reminders?(?:\s+(?:for|by)\s+(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs))?/i);
  if (snoozeMatch) {
    const qty = snoozeMatch[2] ? Math.max(1, Number(snoozeMatch[2])) : 10;
    const unit = (snoozeMatch[3] || 'min').toLowerCase();
    const snoozeMinutes = unit.startsWith('h') ? qty * 60 : qty;
    return {
      operation: 'snooze',
      targetQuery: (snoozeMatch[1] || '').trim(),
      snoozeMinutes: Math.min(1440, snoozeMinutes),
    };
  }

  // 3c. Updating / rescheduling reminders ("reschedule my physics reminder to 7 PM")
  const updateMatch = clean.match(/\b(?:update|reschedule|change|move)\s+(?:the\s+|my\s+)?(.+?)\s+reminder\s+(?:to|for)\s+(.+)$/i);
  if (updateMatch) {
    const timeSpec = updateMatch[2].trim();
    const synthetic = parseNaturalReminderRequest(`remind me to ${updateMatch[1].trim()} ${timeSpec}`, nowDate, preferredTimezone);
    if (synthetic && synthetic.dueAtIso) {
      return {
        operation: 'update',
        targetQuery: updateMatch[1].trim(),
        dueAtIso: synthetic.dueAtIso,
        recurrence: synthetic.recurrence,
      };
    }
  }

  // 4. Creating reminders
  if (!/\b(remind\s+me|set\s+(?:a\s+)?reminder|schedule\s+(?:a\s+)?(?:reminder|task)|alert\s+me)\b/i.test(lower)) {
    return null;
  }

  const tzTokenMatch = clean.match(/\b(IST|UTC|GMT|EST|EDT|PST|PDT|CET|JST|SGT)\b/);
  const tzToken = tzTokenMatch ? tzTokenMatch[1].toLowerCase() : null;
  const localTz = preferredTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const resolvedTzName = tzToken && TZ_OFFSETS_MINUTES[tzToken] ? TZ_OFFSETS_MINUTES[tzToken].iana : localTz;

  const targetDate = new Date(nowDate.getTime());
  let recurrence: RecurrencePattern = 'none';
  let usedAbsoluteClockTime = false;

  // Relative offsets: "in 30 minutes", "in 2 hours", "after 15 mins"
  const relMatch = lower.match(/\b(?:in|after)\s+(\d+)\s+(second|seconds|sec|minute|minutes|min|mins|hour|hours|hr|hrs|day|days)\b/i);
  if (relMatch) {
    const qty = Math.max(1, Number(relMatch[1]));
    const unit = relMatch[2].toLowerCase();
    if (unit.startsWith('sec')) targetDate.setSeconds(targetDate.getSeconds() + qty);
    else if (unit.startsWith('min')) targetDate.setMinutes(targetDate.getMinutes() + qty);
    else if (unit.startsWith('h')) targetDate.setHours(targetDate.getHours() + qty);
    else if (unit.startsWith('day')) targetDate.setDate(targetDate.getDate() + qty);
  } else {
    const timeParsed = parseTimeOfDay(clean);
    usedAbsoluteClockTime = timeParsed.matched || /\b(tomorrow|today|tonight|every|daily)\b/i.test(lower);
    if (/\bevery\s+hour|hourly\b/i.test(lower)) {
      recurrence = 'hourly';
      targetDate.setHours(targetDate.getHours() + 1, 0, 0, 0);
      usedAbsoluteClockTime = false;
    } else if (/\bevery\s+weekday\b/i.test(lower)) {
      recurrence = 'weekdays';
      targetDate.setHours(timeParsed.hour, timeParsed.minute, 0, 0);
      while (targetDate.getTime() <= nowDate.getTime() || targetDate.getDay() === 0 || targetDate.getDay() === 6) {
        targetDate.setDate(targetDate.getDate() + 1);
      }
    } else if (/\b(?:every\s+day|daily)\b/i.test(lower)) {
      recurrence = 'daily';
      targetDate.setHours(timeParsed.hour, timeParsed.minute, 0, 0);
      if (targetDate.getTime() <= nowDate.getTime()) targetDate.setDate(targetDate.getDate() + 1);
    } else {
      const weeklyMatch = lower.match(/\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thu|fri|sat)\b/i);
      if (weeklyMatch) {
        const targetDow = WEEKDAY_INDEX[weeklyMatch[1].toLowerCase()];
        recurrence = WEEKDAY_TOKEN[targetDow] || 'weekly:mon';
        targetDate.setHours(timeParsed.hour, timeParsed.minute, 0, 0);
        let diff = (targetDow - targetDate.getDay() + 7) % 7;
        if (diff === 0 && targetDate.getTime() <= nowDate.getTime()) diff = 7;
        targetDate.setDate(targetDate.getDate() + diff);
      } else if (/\btomorrow\b/i.test(lower)) {
        targetDate.setDate(targetDate.getDate() + 1);
        targetDate.setHours(timeParsed.matched ? timeParsed.hour : 9, timeParsed.matched ? timeParsed.minute : 0, 0, 0);
      } else if (/\btoday|tonight\b/i.test(lower)) {
        const h = timeParsed.matched ? timeParsed.hour : /\btonight\b/i.test(lower) ? 20 : nowDate.getHours() + 1;
        targetDate.setHours(h, timeParsed.matched ? timeParsed.minute : 0, 0, 0);
        if (targetDate.getTime() <= nowDate.getTime()) targetDate.setDate(targetDate.getDate() + 1);
      } else {
        const isoDateMatch = clean.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
        if (isoDateMatch) {
          const parsedIso = new Date(`${isoDateMatch[1]}T${String(timeParsed.hour).padStart(2, '0')}:${String(timeParsed.minute).padStart(2, '0')}:00`);
          if (!Number.isNaN(parsedIso.getTime())) {
            targetDate.setTime(parsedIso.getTime());
          }
        } else if (timeParsed.matched) {
          targetDate.setHours(timeParsed.hour, timeParsed.minute, 0, 0);
          if (targetDate.getTime() <= nowDate.getTime()) targetDate.setDate(targetDate.getDate() + 1);
        } else {
          // Default 1 hour ahead if user didn't give explicit time
          targetDate.setHours(targetDate.getHours() + 1, 0, 0, 0);
          usedAbsoluteClockTime = false;
        }
      }
    }

    // Apply explicit timezone shift (or non-host client timezone offset) when user specified a clock time
    if (usedAbsoluteClockTime && (tzToken || preferredTimezone)) {
      const targetOffsetMin =
        tzToken && TZ_OFFSETS_MINUTES[tzToken]
          ? TZ_OFFSETS_MINUTES[tzToken].offsetMin
          : getTimezoneOffsetMinutes(resolvedTzName, targetDate);
      const hostOffsetMin = -targetDate.getTimezoneOffset();
      const diffMin = hostOffsetMin - targetOffsetMin;
      if (diffMin !== 0) {
        targetDate.setMinutes(targetDate.getMinutes() + diffMin);
        if (targetDate.getTime() <= nowDate.getTime()) {
          targetDate.setDate(targetDate.getDate() + 1);
        }
      }
    }
  }

  // Extract clean reminder title by stripping scheduling boilerplate
  let title = clean
    .replace(/^(?:hey\s+jarvis,?\s+|jarvis,?\s+)?(?:please\s+)?(?:remind\s+me\s+(?:to|about)?|set\s+(?:a\s+)?reminder\s+(?:to|for|about)?|schedule\s+(?:a\s+)?(?:reminder|task)\s+(?:to|for|about)?|alert\s+me\s+(?:to|about)?)\s*/i, '')
    .replace(/\b(?:in|after)\s+\d+\s+(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\b/gi, '')
    .replace(/\b(?:every\s+(?:day|weekday|hour|sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thu|fri|sat)|daily|hourly|tomorrow|today|tonight)\b/gi, '')
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, '')
    .replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi, '')
    .replace(/\b(IST|UTC|GMT|EST|EDT|PST|PDT|CET|JST|SGT)\b/gi, '')
    .replace(/\b(?:to)\s*$/i, '')
    .replace(/^\s*(?:to|for|about)\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/[.?!,;:\s]+$/, '')
    .trim();

  if (!title || title.length < 2) {
    title = 'Scheduled Task Reminder';
  }

  return {
    operation: 'create',
    title: title.charAt(0).toUpperCase() + title.slice(1),
    dueAtIso: targetDate.toISOString(),
    recurrence,
    timezone: resolvedTzName,
  };
}

let schedulerInterval: ReturnType<typeof setInterval> | null = null;

export class AutomationEngine {
  /**
   * Checks due reminders in SQLite, creates notifications, handles recurring advancement,
   * and recovers any tasks missed while the server was restarted/offline.
   */
  static processDueTasksNow(isStartupRecovery: boolean = false): {
    triggered: ReminderRecord[];
    notifications: AutomationNotification[];
  } {
    const db = getJarvisDatabase();
    const nowIso = new Date().toISOString();
    const dueList = db.getDuePendingReminders(nowIso);
    const triggered: ReminderRecord[] = [];
    const notifications: AutomationNotification[] = [];

    for (const rem of dueList) {
      const nextIso = computeNextRunIso(rem.nextRunAt || rem.dueAt, rem.recurrence);
      const wasOverdueMs = Date.now() - Date.parse(rem.nextRunAt || rem.dueAt);
      const recovered = isStartupRecovery && wasOverdueMs > 60_000;

      const updated = db.updateReminder(rem.id, {
        status: nextIso ? 'pending' : recovered ? 'missed_recovered' : 'triggered',
        lastRunAt: nowIso,
        nextRunAt: nextIso,
      });

      const smart = this.pushSmartNotification({
        reminderId: rem.id,
        title: recovered ? `Recovered Missed Reminder: ${rem.title}` : `Reminder Due: ${rem.title}`,
        message: nextIso
          ? `"${rem.title}" triggered (${rem.recurrence}). Next scheduled run: ${new Date(nextIso).toLocaleString()}.`
          : `"${rem.title}" scheduled for ${new Date(rem.dueAt).toLocaleString()}.`,
        priority: 'reminder',
        category: 'reminder',
        dedupeWindowMinutes: 10,
      });

      db.addAutomationLog({
        taskId: rem.id,
        taskType: 'reminder',
        taskName: rem.title,
        scheduledFor: rem.nextRunAt || rem.dueAt,
        status: recovered ? 'recovered' : 'success',
        approvalStatus: 'auto',
        resultSummary: smart.notification?.message || smart.suppressedReason || 'Triggered reminder',
      });

      if (updated) triggered.push(updated);
      if (smart.notification) notifications.push(smart.notification);
    }

    return { triggered, notifications };
  }

  static isInsideQuietHours(startHHMM?: string | null, endHHMM?: string | null, nowDate: Date = new Date()): boolean {
    if (!startHHMM || !endHHMM) return false;
    const parseHm = (s: string) => {
      const m = String(s).trim().match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return null;
      const h = Number(m[1]);
      const min = Number(m[2]);
      if (h < 0 || h > 23 || min < 0 || min > 59) return null;
      return h * 60 + min;
    };
    const startMin = parseHm(startHHMM);
    const endMin = parseHm(endHHMM);
    if (startMin === null || endMin === null || startMin === endMin) return false;
    const curMin = nowDate.getHours() * 60 + nowDate.getMinutes();
    if (startMin < endMin) {
      return curMin >= startMin && curMin < endMin;
    }
    // Overnight quiet hours (e.g. 22:00 to 07:00)
    return curMin >= startMin || curMin < endMin;
  }

  static pushSmartNotification(input: {
    reminderId?: string | null;
    title: string;
    message: string;
    priority?: 'reminder' | 'system_error' | 'task_completion';
    category?: string;
    dedupeWindowMinutes?: number;
  }): { pushed: boolean; suppressedReason?: string; notification?: AutomationNotification } {
    const db = getJarvisDatabase();
    const prefs = db.getUserPreferences();
    const priority = input.priority || 'reminder';

    if (prefs.notificationsEnabled === false && priority !== 'system_error') {
      return { pushed: false, suppressedReason: 'Notifications paused by user preference.' };
    }
    if (priority !== 'system_error' && this.isInsideQuietHours(prefs.quietHoursStart, prefs.quietHoursEnd)) {
      return {
        pushed: false,
        suppressedReason: `Held back during quiet hours (${prefs.quietHoursStart} - ${prefs.quietHoursEnd}).`,
      };
    }

    const windowMin = input.dedupeWindowMinutes ?? 5;
    if (windowMin > 0) {
      const pending = db.listPendingNotifications(false);
      const cutoff = Date.now() - windowMin * 60_000;
      const dup = pending.find(
        (n) =>
          n.title.toLowerCase() === input.title.trim().toLowerCase() &&
          (n.category || n.priority) === (input.category || priority) &&
          Date.parse(n.createdAt) >= cutoff
      );
      if (dup) {
        return { pushed: false, suppressedReason: 'Duplicate notification suppressed.', notification: dup };
      }
    }

    const notif = db.pushAutomationNotification({
      reminderId: input.reminderId ?? null,
      title: input.title,
      message: input.message,
      priority,
      category: input.category || priority,
    });
    return { pushed: true, notification: notif };
  }

  static startScheduler(pollMs: number = 15_000): void {
    // Run immediate startup missed-task recovery sweep
    try {
      const recovered = this.processDueTasksNow(true);
      if (recovered.triggered.length > 0) {
        console.log(`[Automation] Recovered/triggered ${recovered.triggered.length} pending task(s) from SQLite.`);
      }
    } catch {
      // non-fatal startup sweep
    }

    if (schedulerInterval) return;
    schedulerInterval = setInterval(() => {
      try {
        this.processDueTasksNow(false);
      } catch {
        // non-fatal tick error
      }
    }, pollMs);
    schedulerInterval.unref?.();
  }

  static stopScheduler(): void {
    if (schedulerInterval) {
      clearInterval(schedulerInterval);
      schedulerInterval = null;
    }
  }

  static createReminder(input: {
    id?: string;
    title: string;
    notes?: string | null;
    dueAt: string;
    recurrence?: RecurrencePattern;
    timezone?: string;
    sourceTaskId?: string | null;
    userId?: string;
  }) {
    const db = getJarvisDatabase();
    const res = db.createReminder(input);
    db.addAutomationLog({
      taskId: res.reminder.id,
      taskType: 'reminder_schedule',
      taskName: res.reminder.title,
      scheduledFor: res.reminder.dueAt,
      status: 'success',
      resultSummary: res.duplicate
        ? 'Duplicate active reminder avoided; reused existing schedule.'
        : `Scheduled for ${res.reminder.dueAt} (${res.reminder.recurrence}).`,
    });
    return res;
  }

  static listReminders(status?: ReminderRecord['status'] | 'all', userId?: string) {
    return getJarvisDatabase().listReminders(status, 50, userId);
  }

  static listLogs(limit = 40): AutomationLogRecord[] {
    return getJarvisDatabase().listAutomationLogs(limit);
  }

  static consumeNotifications(markDelivered = true): AutomationNotification[] {
    return getJarvisDatabase().listPendingNotifications(markDelivered);
  }

  static async executeWorkflow(input: {
    workflowId: WorkflowDefinition['id'];
    params?: Record<string, any>;
    sessionId?: string;
    confirmed?: boolean;
    confirmationToken?: string;
  }): Promise<{
    ok: boolean;
    status: 'executed' | 'awaiting_confirmation' | 'blocked' | 'failed';
    message: string;
    data?: any;
    pendingConfirmation?: PendingConfirmationRecord;
  }> {
    const db = getJarvisDatabase();
    const wf = WORKFLOW_CATALOG.find((w) => w.id === input.workflowId);
    if (!wf) {
      return { ok: false, status: 'blocked', message: `Unknown workflow "${input.workflowId}".` };
    }

    let approved = Boolean(input.confirmed);
    if (input.confirmationToken) {
      const pending = db.getPendingConfirmation(input.confirmationToken);
      if (!pending || pending.status !== 'pending') {
        return { ok: false, status: 'blocked', message: 'Workflow confirmation token is invalid or expired.' };
      }
      db.resolvePendingConfirmation(pending.token, 'approved');
      approved = true;
    }

    if (wf.requiresConfirmation && !approved) {
      const pending = db.createPendingConfirmation({
        module: 'automation',
        action: `workflow:${wf.id}`,
        title: `Confirm Workflow: ${wf.name}`,
        description: `${wf.description} Approve running its ${wf.steps.length} steps?`,
        params: { workflowId: wf.id, ...(input.params || {}) },
        sessionId: input.sessionId || 'default',
      });
      db.addAutomationLog({
        taskId: wf.id,
        taskType: 'workflow',
        taskName: wf.name,
        status: 'pending_approval',
        approvalStatus: 'pending',
        resultSummary: 'Awaiting user confirmation before executing workflow.',
      });
      return {
        ok: true,
        status: 'awaiting_confirmation',
        pendingConfirmation: pending,
        message: `Workflow "${wf.name}" requires confirmation before running. Reply "confirm" or click Approve to start.`,
      };
    }

    switch (wf.id) {
      case 'maintenance_checklist': {
        const sys = await PcControlEngine.getSystemMetrics();
        const pendingRem = db.listReminders('pending', 20);
        const dbStats = db.getStats();
        const summary = `System RAM ${sys.memoryUsedPct}% used (${sys.memoryTotalMb} MB total), ${
          sys.storage ? `${sys.storage.freeGb} GB storage free` : 'storage OK'
        }, ${pendingRem.length} pending reminder(s), ${dbStats.verifiedKnowledgeCount} cached knowledge records.`;
        db.addAutomationLog({
          taskId: wf.id,
          taskType: 'workflow',
          taskName: wf.name,
          status: 'success',
          approvalStatus: approved ? 'approved' : 'auto',
          resultSummary: summary,
        });
        return { ok: true, status: 'executed', message: summary, data: { sys, pendingCount: pendingRem.length, dbStats } };
      }

      case 'organize_study_files': {
        const search = PcControlEngine.searchLocalFiles({ limit: 40, recentOnly: true });
        const byExt: Record<string, string[]> = {};
        for (const f of search.results) {
          byExt[f.extension] = byExt[f.extension] || [];
          byExt[f.extension].push(f.relativePath);
        }
        const summary = `Audited ${search.results.length} recent file(s) across ${search.searchedRoots.length} approved root(s). Extension groups: ${Object.entries(byExt)
          .map(([ext, list]) => `.${ext} (${list.length})`)
          .join(', ')}. (Non-destructive plan only — no files moved or deleted.)`;
        db.addAutomationLog({
          taskId: wf.id,
          taskType: 'workflow',
          taskName: wf.name,
          status: 'success',
          approvalStatus: 'approved',
          resultSummary: summary,
        });
        return { ok: true, status: 'executed', message: summary, data: { groups: byExt, totalFiles: search.results.length } };
      }

      case 'study_launch': {
        const topic = String(input.params?.topic || 'JEE Physics & Math Revision').trim();
        const focusDue = new Date(Date.now() + 45 * 60_000).toISOString();
        const rem = this.createReminder({
          title: `Wrap up Focus Block: ${topic}`,
          dueAt: focusDue,
          recurrence: 'none',
        });
        const links = ['https://jeemain.nta.nic.in', 'https://en.wikipedia.org'];
        const compRes = await PcControlEngine.callCompanion('/pc/open-website', { url: links[0] });
        const summary = `Study environment ready for "${topic}". Focus checkpoint reminder scheduled for ${new Date(focusDue).toLocaleTimeString()}.${
          compRes.ok ? ' Launched approved portal via companion.' : ''
        }`;
        db.addAutomationLog({
          taskId: wf.id,
          taskType: 'workflow',
          taskName: wf.name,
          status: 'success',
          approvalStatus: 'approved',
          resultSummary: summary,
        });
        return { ok: true, status: 'executed', message: summary, data: { reminder: rem.reminder, links } };
      }

      case 'daily_research_summary': {
        const topic = String(input.params?.topic || 'latest developments in artificial intelligence').trim();
        const report = await ResearchManager.conductResearch({ query: topic, mode: 'LATEST_UPDATES' });
        const summary = report.ok
          ? `Research brief for "${topic}": ${report.consensusSummary} (${report.sourcesCount} sources).`
          : `Research brief for "${topic}" could not retrieve live sources right now.`;
        db.addAutomationLog({
          taskId: wf.id,
          taskType: 'workflow',
          taskName: wf.name,
          status: report.ok ? 'success' : 'failed',
          approvalStatus: 'approved',
          resultSummary: summary,
        });
        return { ok: report.ok, status: report.ok ? 'executed' : 'failed', message: summary, data: report };
      }

      case 'project_checklist': {
        const project = String(input.params?.project || 'Study Project').trim();
        const d1 = new Date(Date.now() + 24 * 3600_000).toISOString();
        const d3 = new Date(Date.now() + 72 * 3600_000).toISOString();
        const r1 = this.createReminder({ title: `${project}: Milestone Draft Check`, dueAt: d1 });
        const r2 = this.createReminder({ title: `${project}: Final Verification & Review`, dueAt: d3 });
        const summary = `Scheduled 2 milestone checkpoints for "${project}" (+24h and +72h).`;
        db.addAutomationLog({
          taskId: wf.id,
          taskType: 'workflow',
          taskName: wf.name,
          status: 'success',
          approvalStatus: 'approved',
          resultSummary: summary,
        });
        return { ok: true, status: 'executed', message: summary, data: { reminders: [r1.reminder, r2.reminder] } };
      }
    }
  }
}
