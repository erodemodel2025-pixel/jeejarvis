/**
 * JEE JARVIS 2.0 — Central AI Tool Router & Multi-Step Orchestrator
 *
 * Implements the unified cognitive architecture:
 * USER INPUT -> INTENT CLASSIFIER -> PERMISSION CHECK -> CENTRAL TOOL ROUTER
 *   -> [PC CONTROL | RESEARCH | VISION/OCR | AUTOMATION] -> RESULT VALIDATION
 *   -> NATURAL RESPONSE GENERATOR -> VOICE + TEXT OUTPUT
 *
 * Preserves existing JEE Tutor, Calculators, Knowledge Core, and Multi-turn AI routing
 * when a turn is general conversation or academic study.
 */

import { AutomationEngine, parseNaturalReminderRequest, WORKFLOW_CATALOG } from '../automation/automationEngine';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import { CuriosityEngine } from '../engine/curiosityEngine';
import { matchCreatorIdentityQuery } from '../intelligence/creatorIdentity';
import { PcControlEngine, hasRawShellInjectionRisk } from '../pcControl/pcControlEngine';
import type {
  ApiRoutingMetadata,
  CentralToolTrace,
  DocumentAnalysisResult,
  DocumentAttachment,
  EmailComposePreview,
  PendingConfirmationRecord,
  ResearchMode,
  ResearchReport,
  VerifiedSourceRef,
  VisionAnalysisResult,
  VisionCaptureSource,
} from '../types';
import { classifyVisionTask, runRealOcrExtraction } from '../vision/ocrEngine';
import { DocumentManager } from './documentManager';
import { IntelligenceRouter } from './intelligenceRouter';
import { detectSensitiveMemoryContent, MemoryManager, normalizeMemoryUserId } from './memoryManager';
import { NluEngine } from './nluEngine';
import { ResearchManager } from './researchManager';
import { VisionManager, type RawImageAttachment } from './visionManager';
import { ConversationContextEngine } from '../services/conversationContextEngine';
import { EmailCompositionEngine } from '../services/emailCompositionEngine';
import { EmailConfirmationManager } from '../services/emailConfirmationManager';
import {
  computeDraftHash,
  extractParticipantsFromHeader,
  GmailService,
  isValidEmailRecipientList,
} from '../services/gmailService';
import { RecipientResolutionEngine } from '../services/recipientResolutionEngine';
import { parseNaturalReminderRequest as parseEmailScheduleTime } from '../automation/automationEngine';
import { BrowserAutomationService } from '../services/browserAutomationService';
import { DiagnosticsService } from '../services/diagnosticsService';
import { KnowledgeBaseService } from '../services/knowledgeBaseService';
import { TaskHistoryService } from '../services/taskHistoryService';
import { TaskPlannerEngine } from '../services/taskPlannerEngine';
import {
  cancelEdgeCalendarEvent,
  createEdgeCalendarEvent,
  getEdgeTodayCalendarSummary,
  listEdgeCalendarEvents,
  rescheduleEdgeCalendarEvent,
} from '../services/calendarEdgeService';

export interface CentralRouteInput {
  userText: string;
  sessionId: string;
  userId?: string;
  gmailAccessToken?: string | null;
  gmailUserEmail?: string | null;
  effectiveLang: string;
  educationalMode?: string;
  voiceMode?: string;
  responseLength?: string;
  isVoiceQuery?: boolean;
  timezone?: string;
  conversationHistory?: Array<{ role: string; content: string }>;
  imageAttachment?: RawImageAttachment | null;
  images?: RawImageAttachment[] | null;
  documentAttachment?: DocumentAttachment | null;
  researchMode?: ResearchMode | null;
  confirmedActionToken?: string | null;
  confirmDecision?: 'approve' | 'reject' | null;
  testOverrides?: any;
  abortSignal?: AbortSignal;
}

export interface CentralRouteOutput {
  handled: boolean;
  reply?: string;
  sources?: VerifiedSourceRef[];
  routing?: ApiRoutingMetadata;
  pendingConfirmation?: PendingConfirmationRecord | null;
  emailPreview?: EmailComposePreview | null;
  researchReport?: ResearchReport | null;
  visionAnalysis?: VisionAnalysisResult | null;
  documentAnalysis?: DocumentAnalysisResult | null;
  toolTraces?: CentralToolTrace[];
  needsScreenCaptureAuthorization?: boolean;
  suggestedFollowUps?: string[];
  enrichedUserPromptForLlm?: string;
  extraSourcesForLlm?: VerifiedSourceRef[];
  extraDocumentForLlm?: DocumentAttachment | null;
}

function splitCompoundInstructions(text: string): string[] {
  const clean = text.trim();
  // Split only clear multi-action clauses joined by "and then" or "and <action verb>"
  const parts = clean.split(/\s+(?:and\s+then|and\s+(?=(?:search|research|find|open|close|launch|remind|schedule|check|run|set|mute|unmute)\b))\s*/i);
  if (parts.length <= 1) return [clean];
  return parts.map((p) => p.trim()).filter((p) => p.length >= 3).slice(0, 4);
}

function isDangerousShellCommandAttempt(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return (
    /^(?:run|exec|execute)\s+(?:shell|bash|cmd|powershell|command|script)\b/i.test(lower) ||
    /\b(?:rm\s+-rf|sudo\s+|shutdown\s+-h|format\s+c:|del\s+\/[fq]|powershell\s+-enc)\b/i.test(lower) ||
    hasRawShellInjectionRisk(text)
  );
}

function classifySinglePcIntent(clause: string): {
  matched: boolean;
  action?: any;
  params?: Record<string, any>;
} {
  const clean = clause.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
  const lower = clean.toLowerCase();

  if (/\b(list|what)\s+(?:are\s+)?(?:the\s+)?approved\s+(?:apps|applications|websites)\b/i.test(lower)) {
    return { matched: true, action: 'list_approved_apps' };
  }

  if (/\b(companion\s+status|desktop\s+bridge\s+status|is\s+companion\s+(?:online|running|connected)|pair\s+(?:windows\s+)?companion)\b/i.test(lower)) {
    return { matched: true, action: 'companion_status' };
  }

  if (
    /\b(system\s+info|system\s+status|system\s+monitor|system\s+health|cpu\s+(?:usage|status)|memory\s+usage|ram\s+usage|check\s+system|computer\s+status)\b/i.test(lower) ||
    /\b(?:show|check|what(?:'s|\s+is))\s+(?:my\s+)?(?:cpu|ram|memory)\b/i.test(lower)
  ) {
    return { matched: true, action: 'system_info' };
  }

  const isNonHostHardwareSubject =
    /\b(vs\.?|versus|compare|comparison|price|cost|buy|iphone|samsung|pixel|oneplus|xiaomi|redmi|macbook|ipad|sony|headphone|earbuds|camera|mah|backup|life|review|galvanic|daniell|voltaic|emf|electrolyte|electrode|cloud|google\s+drive|jee|physics|chemistry)\b/i.test(
      lower
    );

  if (
    !isNonHostHardwareSubject &&
    (/\b(battery\s+status|battery\s+level|charging\s+status|battery\s+percentage)\b/i.test(lower) ||
      /\b(?:check|what(?:'s|\s+is)|show|my|laptop|pc|computer|device|system)\s+(?:\w+\s+)?battery\b/i.test(lower) ||
      /^battery$/i.test(lower))
  ) {
    return { matched: true, action: 'battery_status' };
  }

  if (
    !isNonHostHardwareSubject &&
    (/\b(disk\s+space|free\s+space|drive\s+space|storage\s+status)\b/i.test(lower) ||
      /\b(?:check|what(?:'s|\s+is)|show|my|disk|pc|computer|device|system|local)\s+storage\b/i.test(lower) ||
      /^storage$/i.test(lower))
  ) {
    return { matched: true, action: 'storage_info' };
  }

  if (/\b(?:mute\s+(?:volume|audio|sound)|mute\s+the\s+pc)\b/i.test(lower)) {
    return { matched: true, action: 'volume_mute' };
  }

  if (/\b(?:unmute\s+(?:volume|audio|sound))\b/i.test(lower)) {
    return { matched: true, action: 'volume_unmute' };
  }

  const volMatch = lower.match(/\b(?:set\s+)?volume\s+(?:to\s+)?(\d{1,3})\s*%?/i);
  if (volMatch) {
    return { matched: true, action: 'volume_set', params: { level: Number(volMatch[1]) } };
  }
  if (/\b(volume\s+up|increase\s+volume|turn\s+up\s+the\s+volume)\b/i.test(lower)) {
    return { matched: true, action: 'volume_set', params: { level: 85 } };
  }
  if (/\b(volume\s+down|decrease\s+volume|lower\s+volume|turn\s+down\s+the\s+volume)\b/i.test(lower)) {
    return { matched: true, action: 'volume_set', params: { level: 35 } };
  }

  // File search
  const fileSearchMatch = clean.match(
    /\b(?:search|find|locate|look\s+for)\s+(?:my\s+)?(?:local\s+|workspace\s+)?(?:recent\s+)?files?\b(?:\s+(?:for|named|called|containing|with)\s+(.+))?$/i
  );
  if (fileSearchMatch || /\b(?:recent\s+files|find\s+(?:pdf|docx|xlsx|pptx|txt|csv|py|ts)\s+files?)\b/i.test(lower)) {
    const extMatch = lower.match(/\b(pdf|txt|docx|xlsx|pptx|csv|png|jpg|jpeg|py|ts|tsx|md|json)\b/i);
    const tailQuery = (fileSearchMatch?.[1] || '')
      .replace(/\b(?:pdf|txt|docx|xlsx|pptx|csv|png|jpg|jpeg|py|ts|tsx|md|json)\s+files?\b/gi, '')
      .trim();
    return {
      matched: true,
      action: 'file_search',
      params: {
        query: tailQuery || undefined,
        extension: extMatch ? extMatch[1].toLowerCase() : undefined,
        recentOnly: /\brecent\b/i.test(lower),
        searchContent: true,
      },
    };
  }

  // Open / close / switch application or approved website
  const closeMatch = clean.match(/^(?:please\s+)?close\s+(?:the\s+)?(.+?)(?:\s+app(?:lication)?)?$/i);
  if (closeMatch) {
    return { matched: true, action: 'close_app', params: { app: closeMatch[1].trim() } };
  }

  const switchMatch = clean.match(/^(?:please\s+)?switch\s+to\s+(?:the\s+)?(.+?)$/i);
  if (switchMatch) {
    return { matched: true, action: 'switch_app', params: { app: switchMatch[1].trim() } };
  }

  const openMatch = clean.match(/^(?:please\s+)?(?:open|launch|start)\s+(?:the\s+)?(.+?)$/i);
  if (openMatch) {
    const target = openMatch[1].trim().replace(/[?.!]+$/, '');
    // Ignore internal study overlay commands already handled cleanly in App.tsx or JEE practice
    if (!/\b(practice|pyq|mock|formulas?|analytics|revision|notes?|history|settings?)\b/i.test(target)) {
      const resolvedSite = PcControlEngine.resolveApprovedWebsite(target.replace(/\s+(?:website|site|portal|page)$/i, ''));
      if (resolvedSite) {
        return { matched: true, action: 'open_website', params: { website: resolvedSite.domain } };
      }
      const extFileMatch = target.match(/^file\s+(.+)$/i);
      if (extFileMatch) {
        return { matched: true, action: 'open_file', params: { filePath: extFileMatch[1].trim() } };
      }
      return { matched: true, action: 'open_app', params: { app: target.replace(/\s+(?:app|application)$/i, '') } };
    }
  }

  return { matched: false };
}

function detectExplicitResearchIntent(clause: string): { isResearch: boolean; query: string } {
  const clean = clause.trim();
  const m = clean.match(
    /^(?:please\s+|jarvis,?\s+)?(?:do\s+(?:a\s+)?(?:deep\s+)?research\s+(?:on|about)|deep\s+research\s+(?:on|about)|research(?:\s+the)?|fact[\s-]check|search(?:\s+the\s+web)?\s+(?:for|about)|compare\s+sources\s+(?:on|for)|latest\s+updates\s+on)\s+(.+)$/i
  );
  if (m?.[1]) {
    return { isResearch: true, query: m[1].trim() };
  }
  if (/\b(?:compare|versus|vs\.?)\b/i.test(clean) && /\b(research|sources|updates|developments|robot|ai|space|news|engine|exam|college)\b/i.test(clean)) {
    return { isResearch: true, query: clean };
  }
  return { isResearch: false, query: clean };
}

function detectWorkflowCommand(clause: string): { matched: boolean; workflowId?: any; params?: Record<string, any> } {
  const lower = clause.trim().toLowerCase();
  if (!/\b(workflow|checklist|organize\s+(?:my\s+)?study\s+files|study\s+launch|daily\s+research\s+(?:summary|brief)|maintenance\s+check)\b/i.test(lower)) {
    return { matched: false };
  }
  if (/\borganize\s+(?:my\s+)?study\s+files\b/i.test(lower)) return { matched: true, workflowId: 'organize_study_files' };
  if (/\bstudy\s+launch\b/i.test(lower)) return { matched: true, workflowId: 'study_launch' };
  if (/\bdaily\s+research\b/i.test(lower)) return { matched: true, workflowId: 'daily_research_summary' };
  if (/\bproject\s+checklist\b/i.test(lower)) return { matched: true, workflowId: 'project_checklist' };
  if (/\bmaintenance\b/i.test(lower)) return { matched: true, workflowId: 'maintenance_checklist' };
  return { matched: false };
}

export class CentralToolRouter {
  static async resolvePendingConfirmation(params: {
    token?: string | null;
    sessionId: string;
    decision: 'approve' | 'reject';
    userId?: string;
    gmailAccessToken?: string | null;
  }): Promise<CentralRouteOutput> {
    const db = getJarvisDatabase();
    const record = params.token
      ? db.getPendingConfirmation(params.token)
      : db.getLatestPendingConfirmationForSession(params.sessionId);

    if (!record || record.status !== 'pending') {
      return {
        handled: true,
        reply: 'There is no active pending confirmation request in this session.',
        sources: [],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'JARVIS Permission Gate',
          routingMode: 'auto',
          intent: 'confirmation_resolve',
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    if (params.decision === 'reject') {
      db.resolvePendingConfirmation(record.token, 'rejected');
      if (record.module === 'task_planner' && record.params?.taskId) {
        db.updateAutonomousTask(String(record.params.taskId), {
          status: 'cancelled',
          confirmationToken: null,
          errorMessage: 'Cancelled by user confirmation rejection.',
        });
      }
      db.logPcActionAudit({
        action: record.action,
        target: JSON.stringify(record.params).slice(0, 120),
        status: 'rejected_by_user',
        requiresConfirmation: true,
        approved: false,
      });
      return {
        handled: true,
        pendingConfirmation: { ...record, status: 'rejected' },
        reply: `Cancelled "${record.title}". No changes were executed.`,
        sources: [],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'JARVIS Permission Gate',
          routingMode: 'auto',
          intent: 'confirmation_rejected',
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    if (record.module === 'email' && record.action === 'send_email') {
      const sendOutcome = await EmailConfirmationManager.executeVerifiedSend({
        token: record.token,
        sessionId: params.sessionId,
        userId: normalizeMemoryUserId(params.userId),
        gmailAccessToken: params.gmailAccessToken,
      });

      if (!sendOutcome.ok) {
        return {
          handled: true,
          pendingConfirmation: sendOutcome.pendingRecord || null,
          emailPreview: sendOutcome.draft || null,
          reply: sendOutcome.message,
          sources: [],
          toolTraces: [
            {
              step: 1,
              module: 'email',
              action: 'send_email',
              status: sendOutcome.status === 'duplicate_blocked' ? 'blocked' : 'failed',
              summary:
                sendOutcome.status === 'auth_required'
                  ? 'Gmail authentication required'
                  : sendOutcome.message,
            },
          ],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName:
              sendOutcome.status === 'auth_required' ? 'Gmail Security Gate' : 'Gmail Delivery',
            routingMode: 'auto',
            intent:
              sendOutcome.status === 'auth_required'
                ? 'email_auth_required'
                : sendOutcome.status === 'duplicate_blocked'
                ? 'email_duplicate_blocked'
                : 'email_send_failed',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }

      db.clearEmailWorkflowSession(params.sessionId);
      return {
        handled: true,
        reply: sendOutcome.message,
        sources: [],
        toolTraces: [
          {
            step: 1,
            module: 'email',
            action: 'send_email',
            status: 'executed',
            summary: `Delivered to ${sendOutcome.draft?.to || 'recipient'} (ID ${sendOutcome.messageId})`,
            data: sendOutcome,
          },
        ],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'Gmail API Delivery',
          routingMode: 'auto',
          intent: 'email_sent',
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'verified',
        },
      };
    }

    if (record.module === 'email' && record.action === 'trash_email') {
      if (!params.gmailAccessToken) {
        return {
          handled: true,
          pendingConfirmation: record,
          reply: 'Your Gmail account needs to be connected before moving this email to Trash. Please click Connect Gmail below.',
          sources: [],
          toolTraces: [{ step: 1, module: 'email', action: 'trash_email', status: 'failed', summary: 'Gmail authentication required' }],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Gmail Security Gate',
            routingMode: 'auto',
            intent: 'email_auth_required',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
      db.resolvePendingConfirmation(record.token, 'approved');
      const trashRes = await GmailService.trashMessage(params.gmailAccessToken, String(record.params?.messageId || ''));
      if (!trashRes.ok) {
        return {
          handled: true,
          reply: `Unable to move email to Trash: ${trashRes.error || 'Gmail API error'}.`,
          sources: [],
          toolTraces: [{ step: 1, module: 'email', action: 'trash_email', status: 'failed', summary: trashRes.error || 'Trash failed' }],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Gmail Security Gate',
            routingMode: 'auto',
            intent: trashRes.status === 401 ? 'email_auth_required' : 'email_trash_failed',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
      db.logEmailAudit({
        userId: normalizeMemoryUserId(params.userId),
        sessionId: params.sessionId,
        action: 'trash_email',
        recipientTo: String(record.params?.from || ''),
        subject: String(record.params?.subject || ''),
        gmailMessageId: String(record.params?.messageId || ''),
        confirmationToken: record.token,
        status: 'executed',
        detail: 'Moved email to Trash after explicit confirmation',
      });
      return {
        handled: true,
        reply: `Moved "${record.params?.subject || 'email'}" (${record.params?.from || 'sender'}) to Gmail Trash.`,
        sources: [],
        toolTraces: [{ step: 1, module: 'email', action: 'trash_email', status: 'executed', summary: `Trashed ${record.params?.subject || record.params?.messageId}` }],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'Gmail API',
          routingMode: 'auto',
          intent: 'email_trashed',
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'verified',
        },
      };
    }

    if (record.module === 'memory' && record.action === 'save_sensitive_memory') {
      db.resolvePendingConfirmation(record.token, 'approved');
      const saved = MemoryManager.saveMemory(
        record.params?.factKey || `fact_${Date.now()}`,
        record.params?.factValue || '',
        record.params?.category || 'general',
        record.params?.tags || [],
        normalizeMemoryUserId(params.userId)
      );
      return {
        handled: true,
        reply: `Confirmed and saved to your personal memory: "${saved.factValue}".`,
        sources: [],
        toolTraces: [{ step: 1, module: 'memory', action: 'save_sensitive_memory', status: 'executed', summary: saved.factValue, data: saved }],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'Personal Memory Engine',
          routingMode: 'auto',
          intent: 'memory_saved',
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    if (record.module === 'automation' && record.action.startsWith('workflow:')) {
      const wfId = record.params?.workflowId || record.action.replace('workflow:', '');
      const exec = await AutomationEngine.executeWorkflow({
        workflowId: wfId,
        params: record.params,
        sessionId: params.sessionId,
        confirmationToken: record.token,
      });
      return {
        handled: true,
        reply: exec.message,
        sources: [],
        toolTraces: [
          {
            step: 1,
            module: 'automation',
            action: record.action,
            status: exec.status,
            summary: exec.message,
            data: exec.data,
          },
        ],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'JARVIS Automation Engine',
          routingMode: 'auto',
          intent: 'workflow_executed',
          answerDepth: 'basic',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    if (record.module === 'task_planner' && record.params?.taskId) {
      db.resolvePendingConfirmation(record.token, 'approved');
      const runOutcome = await TaskPlannerEngine.runTaskFromCurrentStep(String(record.params.taskId), {
        userId: normalizeMemoryUserId(params.userId),
        approvedConfirmationStep: Number(record.params.stepIndex ?? 0),
      });
      return {
        handled: true,
        pendingConfirmation: runOutcome.pendingConfirmation || null,
        reply: runOutcome.reply,
        sources: runOutcome.sources || [],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'Autonomous Task Planner',
          freeOnlyEnforced: true,
          routingMode: 'auto',
          intent: `task_planner_${runOutcome.status}`,
          answerDepth: 'basic',
          fallbackUsed: false,
          verificationStatus: runOutcome.sources.length > 0 ? 'verified' : 'not_applicable',
        },
      };
    }

    if (record.module === 'calendar') {
      if (!params.gmailAccessToken) {
        return {
          handled: true,
          pendingConfirmation: record,
          reply: 'Your Google account needs to be connected with Calendar permission before completing this Calendar action.',
          sources: [],
          toolTraces: [{ step: 1, module: 'calendar', action: record.action, status: 'failed', summary: 'Google Calendar authentication required' }],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Google Calendar Security Gate',
            routingMode: 'auto',
            intent: 'calendar_auth_required',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }

      db.resolvePendingConfirmation(record.token, 'approved');
      if (record.action === 'create_calendar_event' && record.params?.eventInput) {
        const res = await createEdgeCalendarEvent(params.gmailAccessToken, record.params.eventInput);
        if (!res.ok) {
          return {
            handled: true,
            reply: `Could not create Google Calendar event: ${res.error || 'Calendar API error'}.`,
            sources: [],
            toolTraces: [{ step: 1, module: 'calendar', action: record.action, status: 'failed', summary: res.error || 'Create failed' }],
            routing: {
              activeProvider: 'knowledge',
              activeProviderName: 'Google Calendar',
              routingMode: 'auto',
              intent: 'calendar_error',
              answerDepth: 'simple',
              fallbackUsed: false,
              verificationStatus: 'not_applicable',
            },
          };
        }
        const ev = res.event;
        const msg = `Created Google Calendar event "${ev?.summary || record.params.eventInput.summary}" for ${new Date(record.params.eventInput.startIso).toLocaleString()}.`;
        return {
          handled: true,
          reply: msg,
          sources: [],
          toolTraces: [{ step: 1, module: 'calendar', action: record.action, status: 'executed', summary: msg, data: ev }],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Google Calendar API',
            routingMode: 'auto',
            intent: 'calendar_event_created',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'verified',
          },
        };
      }

      if (record.action === 'reschedule_calendar_event' && record.params?.eventId) {
        const res = await rescheduleEdgeCalendarEvent(params.gmailAccessToken, String(record.params.eventId), {
          startIso: String(record.params.startIso),
          endIso: String(record.params.endIso),
          timeZone: record.params.timeZone,
          summary: record.params.summary,
        });
        const msg = res.ok
          ? `Rescheduled calendar event to ${new Date(String(record.params.startIso)).toLocaleString()}.`
          : `Could not reschedule event: ${res.error || 'Calendar API error'}.`;
        return {
          handled: true,
          reply: msg,
          sources: [],
          toolTraces: [{ step: 1, module: 'calendar', action: record.action, status: res.ok ? 'executed' : 'failed', summary: msg, data: res.event }],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Google Calendar API',
            routingMode: 'auto',
            intent: res.ok ? 'calendar_event_rescheduled' : 'calendar_error',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: res.ok ? 'verified' : 'not_applicable',
          },
        };
      }

      if (record.action === 'cancel_calendar_event' && record.params?.eventId) {
        const res = await cancelEdgeCalendarEvent(params.gmailAccessToken, String(record.params.eventId));
        const msg = res.ok
          ? `Cancelled the Google Calendar event.`
          : `Could not cancel event: ${res.error || 'Calendar API error'}.`;
        return {
          handled: true,
          reply: msg,
          sources: [],
          toolTraces: [{ step: 1, module: 'calendar', action: record.action, status: res.ok ? 'executed' : 'failed', summary: msg }],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Google Calendar API',
            routingMode: 'auto',
            intent: res.ok ? 'calendar_event_cancelled' : 'calendar_error',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: res.ok ? 'verified' : 'not_applicable',
          },
        };
      }
    }

    const exec = await PcControlEngine.executeAction({
      action: record.action as any,
      params: record.params,
      sessionId: params.sessionId,
      confirmationToken: record.token,
    });

    if (exec.ok && (record.action === 'open_project' || record.action === 'run_project') && exec.data?.project?.path) {
      db.upsertSessionContext({
        sessionId: params.sessionId,
        activeTopic: exec.data.project.path,
        activeEntities: [exec.data.project.name],
        lastIntent: record.action,
      });
    }

    return {
      handled: true,
      reply: exec.message,
      sources: [],
      toolTraces: [
        {
          step: 1,
          module: 'pc_control',
          action: record.action,
          status: exec.status,
          summary: exec.message,
          data: exec.data,
        },
      ],
      routing: {
        activeProvider: 'knowledge',
        activeProviderName: exec.executor === 'companion_bridge' ? 'PC Control (Local Companion)' : 'PC Control Engine',
        routingMode: 'auto',
        intent: `pc_${record.action}`,
        answerDepth: 'simple',
        fallbackUsed: false,
        verificationStatus: 'not_applicable',
      },
    };
  }

  static async interceptAndRoute(input: CentralRouteInput): Promise<CentralRouteOutput> {
    const db = getJarvisDatabase();
    const cleanText = (input.userText || '').trim();
    const userId = normalizeMemoryUserId(input.userId);

    // 1. Explicit UI / Voice confirmation resolution
    if (input.confirmedActionToken && input.confirmDecision) {
      return this.resolvePendingConfirmation({
        token: input.confirmedActionToken,
        sessionId: input.sessionId,
        decision: input.confirmDecision,
        userId,
        gmailAccessToken: input.gmailAccessToken,
      });
    }

    const latestPending = db.getLatestPendingConfirmationForSession(input.sessionId);
    if (latestPending) {
      if (/^(?:cancel|no,?\s*cancel|reject|deny|abort|don'?t\s+(?:send|do\s+it)|never\s*mind)$/i.test(cleanText)) {
        return this.resolvePendingConfirmation({
          token: latestPending.token,
          sessionId: input.sessionId,
          decision: 'reject',
          userId,
          gmailAccessToken: input.gmailAccessToken,
        });
      }

      if (latestPending.module === 'email' && latestPending.action === 'send_email') {
        if (EmailConfirmationManager.isExplicitSendConfirmation(cleanText)) {
          return this.resolvePendingConfirmation({
            token: latestPending.token,
            sessionId: input.sessionId,
            decision: 'approve',
            userId,
            gmailAccessToken: input.gmailAccessToken,
          });
        }
        if (EmailConfirmationManager.isAmbiguousApprovalPhrase(cleanText)) {
          db.logEmailAudit({
            userId,
            sessionId: input.sessionId,
            action: 'send_blocked_ambiguous',
            recipientTo: latestPending.params?.draft?.to || '',
            subject: latestPending.params?.draft?.subject || '',
            draftHash: latestPending.params?.draftHash || null,
            confirmationToken: latestPending.token,
            status: 'blocked',
            detail: `Ambiguous approval phrase rejected: "${cleanText}"`,
          });
          return {
            handled: true,
            pendingConfirmation: latestPending,
            emailPreview: latestPending.params?.draft || null,
            reply: 'For email safety, I never send on general approval alone. Please review the preview card (To, CC, BCC, Subject, Body) and say "Yes, send it." or "Confirm sending." — or click the Confirm Send Email button.',
            sources: [],
            suggestedFollowUps: ['Yes, send it.', 'Cancel'],
            routing: {
              activeProvider: 'knowledge',
              activeProviderName: 'Gmail Security Gate',
              routingMode: 'auto',
              intent: 'email_confirmation_explicit_required',
              answerDepth: 'simple',
              fallbackUsed: false,
              verificationStatus: 'not_applicable',
            },
          };
        }
      } else if (/^(?:confirm|yes,?\s*confirm|approve|go\s+ahead|proceed|yes\s+do\s+it|allow)$/i.test(cleanText)) {
        return this.resolvePendingConfirmation({
          token: latestPending.token,
          sessionId: input.sessionId,
          decision: 'approve',
          userId,
          gmailAccessToken: input.gmailAccessToken,
        });
      }
    }

    const rawImages: RawImageAttachment[] =
      Array.isArray(input.images) && input.images.length > 0
        ? input.images.filter((im): im is RawImageAttachment => Boolean(im?.data))
        : input.imageAttachment?.data
        ? [input.imageAttachment]
        : [];
    const hasAttachedImages = rawImages.length > 0;

    // 1b. Active multi-turn conversational Email Agent follow-up check
    if (!hasAttachedImages && !input.documentAttachment?.data && cleanText) {
      const wfOutcome = await ConversationContextEngine.handleActiveWorkflowFollowUp({
        userText: cleanText,
        sessionId: input.sessionId,
        userId,
        gmailAccessToken: input.gmailAccessToken,
        gmailUserEmail: input.gmailUserEmail,
      });
      if (wfOutcome.handled && wfOutcome.reply) {
        const wfTraces = [...(wfOutcome.traces || [])];
        if (
          wfOutcome.needsGmailAuth &&
          !wfTraces.some((t) => /authentication required/i.test(String(t.summary || '')))
        ) {
          wfTraces.push({
            step: wfTraces.length + 1,
            module: 'email',
            action: 'auth_check',
            status: 'failed',
            summary: 'Gmail authentication required',
          });
        }
        return {
          handled: true,
          reply: wfOutcome.reply,
          sources: [],
          pendingConfirmation: wfOutcome.pendingConfirmation || null,
          emailPreview: wfOutcome.emailPreview || null,
          suggestedFollowUps: wfOutcome.suggestedFollowUps || [],
          toolTraces: wfTraces,
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Gmail Intelligent Agent',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: wfOutcome.needsGmailAuth ? 'email_auth_required' : wfOutcome.intent || 'email_conversation',
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
    }

    // 2. Creator Identity Consistency (SHARAN V | 11-A1) across all providers & offline
    const creatorMatch = matchCreatorIdentityQuery(cleanText, input.effectiveLang);
    if (creatorMatch && !hasAttachedImages && !input.documentAttachment?.data) {
      return {
        handled: true,
        reply: creatorMatch.reply,
        sources: [],
        suggestedFollowUps: ['What can JEE JARVIS help me with?', 'Show system capabilities'],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'JEE JARVIS Identity Core',
          routingMode: 'auto',
          intent: creatorMatch.category,
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    // 2b. Curiosity Engine (Conversational Boredom-Relief & Interactive Puzzles/Adventures)
    if (!hasAttachedImages && !input.documentAttachment?.data && cleanText) {
      const curiosity = new CuriosityEngine(db);
      const isTriggerOrExit = curiosity.detectCuriosityTrigger(cleanText) || curiosity.detectCuriosityExit(cleanText);
      const isExplicitToolOrStudyOverride =
        isDangerousShellCommandAttempt(cleanText) ||
        Boolean(NluEngine.parseMemoryIntent(cleanText)) ||
        Boolean(NluEngine.parseEmailIntent(cleanText)) ||
        Boolean(NluEngine.parseKnowledgeBaseIntent(cleanText)) ||
        Boolean(NluEngine.parseDiagnosticsIntent(cleanText)) ||
        Boolean(NluEngine.parseTaskControlIntent(cleanText)) ||
        Boolean(NluEngine.parseNotificationPreferenceIntent(cleanText)) ||
        Boolean(NluEngine.parseExtendedPcIntent(cleanText)) ||
        Boolean(parseNaturalReminderRequest(cleanText, new Date(), input.timezone)) ||
        detectWorkflowCommand(cleanText).matched ||
        classifySinglePcIntent(cleanText).matched ||
        detectExplicitResearchIntent(cleanText).isResearch;

      if (isTriggerOrExit || (curiosity.isSessionActive(input.sessionId) && !isExplicitToolOrStudyOverride)) {
        const cTurn = curiosity.handleTurn(input.sessionId, cleanText);
        if (cTurn) {
          return {
            handled: true,
            reply: cTurn.text,
            sources: [],
            suggestedFollowUps: cTurn.followUpSuggestions,
            toolTraces: [
              {
                step: 1,
                module: 'curiosity',
                action: cTurn.intent,
                status: 'executed',
                summary: cTurn.intent,
              },
            ],
            routing: {
              activeProvider: 'knowledge',
              activeProviderName: 'JARVIS Curiosity Engine',
              freeOnlyEnforced: true,
              routingMode: 'auto',
              intent: cTurn.intent,
              answerDepth: 'basic',
              fallbackUsed: false,
              verificationStatus: 'not_applicable',
            },
          };
        }
      }
    }

    // 3. Computer Vision: Screen authorization check when no frame attached
    if (VisionManager.requiresScreenCaptureAuthorization(cleanText, hasAttachedImages)) {
      return {
        handled: true,
        needsScreenCaptureAuthorization: true,
        reply:
          'I can inspect what is happening on your screen, including code, diagrams, and errors. Please authorize screen capture using the Screen Capture button in the input bar first — I never capture your screen silently.',
        sources: [],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'JARVIS Vision Guard',
          routingMode: 'auto',
          intent: 'vision_screen_authorization',
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    // 4. Computer Vision + Real OCR pipeline when image(s)/screenshot are attached
    if (hasAttachedImages) {
      const validated = VisionManager.validateMultipleAttachments(rawImages, 4);
      if (!validated.ok) {
        return {
          handled: true,
          reply: validated.error,
          sources: [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'JARVIS Vision Validator',
            routingMode: 'auto',
            intent: 'vision_validation_error',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }

      const primaryPrepared = validated.prepared[0];
      const taskMode = classifyVisionTask(cleanText);
      const captureSource: VisionCaptureSource = primaryPrepared.captureSource;
      const visionModel = VisionManager.selectVisionCapableFreeModel();

      let ocrText: string | null = null;
      let ocrEngineUsed: VisionAnalysisResult['ocrEngineUsed'] = 'none';
      let ocrError: string | undefined;

      if (taskMode === 'ocr' || taskMode === 'both') {
        const ocrOut = await runRealOcrExtraction(primaryPrepared);
        ocrText = ocrOut.text;
        ocrEngineUsed = ocrOut.engine;
        ocrError = ocrOut.error;
      }

      const visionAnalysis: VisionAnalysisResult = {
        ok: true,
        taskMode,
        captureSource,
        ocrText,
        ocrEngineUsed,
        visionModelUsed: visionModel,
        analysisSummary: ocrText
          ? `Extracted ${ocrText.length} characters via ${ocrEngineUsed} (${taskMode.toUpperCase()} mode, ${validated.prepared.length} image${validated.prepared.length > 1 ? 's' : ''}).`
          : `Routed ${validated.prepared.length} image${validated.prepared.length > 1 ? 's' : ''} to vision model ${visionModel} (${taskMode.toUpperCase()} mode, source: ${captureSource}).`,
        error: ocrError,
      };

      // If user explicitly wants raw OCR only and OCR succeeded with local Tesseract, return immediately
      if (taskMode === 'ocr' && ocrText && (ocrEngineUsed === 'companion_tesseract' || ocrEngineUsed === 'local_tesseract')) {
        return {
          handled: true,
          visionAnalysis,
          reply: `Extracted text (${ocrEngineUsed}):\n\n${ocrText}`,
          sources: [],
          toolTraces: [
            {
              step: 1,
              module: 'vision',
              action: 'ocr_extract',
              status: 'executed',
              summary: visionAnalysis.analysisSummary,
            },
          ],
          routing: {
            activeProvider: 'gemini',
            activeProviderName: `Vision OCR (${ocrEngineUsed})`,
            modelId: visionModel,
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'vision_ocr',
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }

      const ocrNote = ocrText
        ? `\n[VERIFIED OCR TEXT EXTRACTED VIA ${ocrEngineUsed.toUpperCase()}]:\n${ocrText.slice(0, 1800)}\n`
        : '';
      const sourceNote =
        captureSource === 'screen_capture'
          ? `[USER-AUTHORIZED SCREEN CAPTURE FRAME ATTACHED (${validated.prepared.length} image${validated.prepared.length > 1 ? 's' : ''})]`
          : `[ATTACHED IMAGE(S): ${validated.prepared.length} image${validated.prepared.length > 1 ? 's' : ''} INSPECTED]`;

      return {
        handled: false,
        visionAnalysis,
        enrichedUserPromptForLlm: `${sourceNote}\nUser prompt: ${cleanText}${ocrNote}`,
      };
    }

    // 4b. Document Intelligence pipeline (.pdf, .docx, .txt, .md, .csv, .json)
    if (input.documentAttachment?.data) {
      const docAnalysis = DocumentManager.analyzeAttachment(input.documentAttachment);
      if (!docAnalysis.ok) {
        return {
          handled: true,
          documentAnalysis: docAnalysis,
          reply: docAnalysis.error || 'Unable to parse the attached document.',
          sources: [],
          toolTraces: [
            {
              step: 1,
              module: 'document',
              action: 'document_validate',
              status: 'failed',
              summary: docAnalysis.error || 'Document validation failed',
            },
          ],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'JARVIS Document Validator',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'document_validation_error',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }

      if (/\b(?:add|save|index|ingest|store|import)\b.*\bknowledge\s+base\b/i.test(cleanText)) {
        const kbIngest = KnowledgeBaseService.ingestDocumentAttachment({
          userId,
          attachment: input.documentAttachment,
        });
        if (kbIngest.ok && kbIngest.doc) {
          TaskHistoryService.record({
            sessionId: input.sessionId,
            userId,
            command: cleanText,
            status: 'completed',
            actionsSummary: `Indexed document "${kbIngest.doc.fileName}" into Personal Knowledge Base`,
            resultSummary: `${kbIngest.doc.chunkCount} section(s) indexed (${kbIngest.doc.wordCount} words)`,
          });
          return {
            handled: true,
            documentAnalysis: docAnalysis,
            reply: `${kbIngest.reindexed ? 'Updated and re-indexed' : 'Indexed'} **${kbIngest.doc.fileName}** into your Personal Knowledge Base (${kbIngest.doc.wordCount} words across ${kbIngest.doc.chunkCount} cited section(s)). You can now ask questions like "According to my notes, ..." or "Summarize my document ${kbIngest.doc.fileName}".`,
            sources: [
              {
                id: 'KB-DOC-1',
                category: 'Personal Knowledge Base',
                sourceName: kbIngest.doc.fileName,
                verificationStatus: 'verified',
                retrievalTimestamp: new Date().toISOString(),
              },
            ],
            toolTraces: [
              {
                step: 1,
                module: 'document',
                action: 'kb_ingest_attachment',
                status: 'executed',
                summary: `Indexed ${kbIngest.doc.fileName}`,
                data: kbIngest.doc,
              },
            ],
            routing: {
              activeProvider: 'knowledge',
              activeProviderName: 'Personal Knowledge Base',
              freeOnlyEnforced: true,
              routingMode: 'auto',
              intent: 'kb_document_indexed',
              answerDepth: 'basic',
              fallbackUsed: false,
              verificationStatus: 'verified',
            },
          };
        }
      }

      const keys = IntelligenceRouter.hasKeys();
      const freeOnly = IntelligenceRouter.getModelConfig().freeOnlyMode !== false;
      const openRouterModel = IntelligenceRouter.getConfiguredProviderModel('openrouter').toLowerCase();
      const openRouterUsable = keys.openrouter && (!freeOnly || openRouterModel.includes(':free'));
      const hasUsableLlmKey =
        keys.gemini ||
        keys.groq ||
        keys.cerebras ||
        openRouterUsable ||
        (!freeOnly && (keys.openai || keys.claude || keys.grok));

      const excerpt = docAnalysis.extractedText.slice(0, 6000);
      const docMetaLine = [
        `Format: ${docAnalysis.format.toUpperCase()}`,
        `Words: ${docAnalysis.wordCount}`,
        `Lines: ${docAnalysis.lineCount}`,
        docAnalysis.metadata?.pageCountEstimate ? `Pages (est.): ${docAnalysis.metadata.pageCountEstimate}` : '',
        docAnalysis.metadata?.sheetCount ? `Sheets: ${docAnalysis.metadata.sheetCount}` : '',
        docAnalysis.truncated ? 'Note: Large file truncated safely to 24,000 chars' : '',
      ]
        .filter(Boolean)
        .join(' | ');

      if (!hasUsableLlmKey) {
        const preview = excerpt ? excerpt.slice(0, 1400) : 'PDF binary verified, but no plain text stream was embedded (scanned image PDF).';
        return {
          handled: true,
          documentAnalysis: docAnalysis,
          reply:
            `Parsed **${docAnalysis.fileName}** (${docMetaLine}).\n\n` +
            `Extracted Content Preview:\n${preview}${excerpt.length > 1400 ? '...' : ''}\n\n` +
            `Note: Local extraction succeeded cleanly; configure an AI provider key in .env to run deeper AI summarization or Q&A over this document.`,
          sources: [
            {
              id: 'DOC-1',
              category: 'Document Analysis',
              sourceName: docAnalysis.fileName,
              verificationStatus: 'verified',
              retrievalTimestamp: new Date().toISOString(),
            },
          ],
          toolTraces: [
            {
              step: 1,
              module: 'document',
              action: `parse_${docAnalysis.format}`,
              status: 'executed',
              summary: `${docAnalysis.fileName} (${docAnalysis.wordCount} words extracted)`,
            },
          ],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'JARVIS Document Parser',
            freeOnlyEnforced: freeOnly,
            routingMode: 'auto',
            intent: 'document_parsed',
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: 'verified',
          },
        };
      }

      const promptBody =
        cleanText || `Analyze and summarize the attached ${docAnalysis.format.toUpperCase()} document (${docAnalysis.fileName}).`;
      const wrappedDoc = excerpt
        ? DocumentManager.wrapUntrustedForAi(docAnalysis, 6000)
        : 'Note: No embedded plain-text stream extracted; inspect attached PDF data directly.';
      const enriched = `[VERIFIED PARSED DOCUMENT: ${docAnalysis.fileName} | ${docMetaLine}]\n${wrappedDoc}\nUser prompt: ${promptBody}`;

      return {
        handled: false,
        documentAnalysis: docAnalysis,
        extraDocumentForLlm: input.documentAttachment,
        enrichedUserPromptForLlm: enriched,
        extraSourcesForLlm: [
          {
            id: 'DOC-1',
            category: 'Document Analysis',
            sourceName: docAnalysis.fileName,
            verificationStatus: 'verified',
            retrievalTimestamp: new Date().toISOString(),
          },
        ],
      };
    }

    // 5. Raw shell injection defense check
    if (isDangerousShellCommandAttempt(cleanText)) {
      db.logPcActionAudit({
        action: 'raw_shell_attempt',
        target: cleanText.slice(0, 120),
        status: 'blocked',
        requiresConfirmation: true,
        approved: false,
        errorMessage: 'Blocked arbitrary/raw shell execution attempt.',
      });
      return {
        handled: true,
        reply:
          'Security restriction active: I do not execute raw shell scripts or arbitrary terminal commands. Use approved actions like opening allowlisted apps, searching approved workspace files, or checking system status.',
        sources: [],
        toolTraces: [
          {
            step: 1,
            module: 'pc_control',
            action: 'raw_shell_attempt',
            status: 'blocked',
            summary: 'Blocked arbitrary shell command',
          },
        ],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'JARVIS Security Allowlist',
          routingMode: 'auto',
          intent: 'security_blocked',
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    // 5a-0. Emergency Stop ("Emergency stop", "Stop all actions", "Abort everything", "Halt all tasks")
    if (/^(?:please\s+)?(?:emergency\s+stop|stop\s+(?:all\s+)?(?:actions|automation|tasks|everything)|abort\s+(?:all\s+)?(?:actions|tasks|everything)|halt\s+(?:all\s+)?(?:actions|tasks|everything))[.?!]*$/i.test(cleanText)) {
      const cancelledConfirmations = db.expireAllPendingConfirmations(input.sessionId);
      const cancelledTasks = TaskPlannerEngine.cancelActiveTask(input.sessionId);
      db.clearEmailWorkflowSession(input.sessionId);
      const companionCfg = PcControlEngine.getCompanionConfig();
      let companionNote = '';
      if (companionCfg.configured && companionCfg.token) {
        const compRes = await PcControlEngine.callCompanion('/emergency-stop', { sessionId: input.sessionId }).catch(() => ({ ok: false, error: 'unreachable' }));
        companionNote = compRes.ok ? ' Local companion automation halted.' : ' Local companion was unreachable.';
      }
      db.logPcActionAudit({
        action: 'emergency_stop',
        target: input.sessionId || 'global',
        status: 'executed',
        approved: true,
      });
      TaskHistoryService.record({
        sessionId: input.sessionId,
        userId,
        command: cleanText,
        status: 'cancelled',
        actionsSummary: `Emergency stop (${cancelledTasks} task(s), ${cancelledConfirmations} confirmation(s))`,
        resultSummary: 'Emergency stop activated.',
        confirmedByUser: true,
      });
      return {
        handled: true,
        reply: `Emergency stop activated. Cancelled ${cancelledTasks} active task(s) and aborted ${cancelledConfirmations} pending confirmation(s).${companionNote}`,
        sources: [],
        toolTraces: [
          {
            step: 1,
            module: 'pc_control',
            action: 'emergency_stop',
            status: 'executed',
            summary: `Cancelled ${cancelledTasks} task(s) and ${cancelledConfirmations} pending confirmation(s).`,
          },
        ],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'JARVIS Emergency Control',
          freeOnlyEnforced: true,
          routingMode: 'auto',
          intent: 'emergency_stop',
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    // 5a. Task Lifecycle Control & History Queries
    const taskCtrl = NluEngine.parseTaskControlIntent(cleanText);
    if (taskCtrl) {
      if (taskCtrl.type === 'pause') {
        const paused = TaskPlannerEngine.pauseActiveTask(input.sessionId);
        return {
          handled: true,
          reply: paused
            ? `Paused active task "${paused.goal}" at Step ${paused.currentStepIndex + 1}/${paused.steps.length}. Say "resume task" when ready.`
            : 'There is no active autonomous task to pause in this session.',
          sources: [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Autonomous Task Planner',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'task_paused',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
      if (taskCtrl.type === 'cancel') {
        const count = TaskPlannerEngine.cancelActiveTask(input.sessionId);
        return {
          handled: true,
          reply: count > 0 ? `Cancelled ${count} active task(s) cleanly.` : 'No active or paused task found to cancel.',
          sources: [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Autonomous Task Planner',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'task_cancelled',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
      if (taskCtrl.type === 'resume') {
        const resumed = await TaskPlannerEngine.resumeLatestTask(input.sessionId, userId);
        return {
          handled: true,
          reply: resumed ? resumed.reply : 'No paused or pending autonomous task found to resume in this session.',
          sources: resumed?.sources || [],
          pendingConfirmation: resumed?.pendingConfirmation || null,
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Autonomous Task Planner',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: resumed ? `task_resumed_${resumed.status}` : 'task_resume_none',
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: resumed?.sources?.length ? 'verified' : 'not_applicable',
          },
        };
      }
      if (taskCtrl.type === 'history_delete') {
        const deleted = TaskHistoryService.delete({ userId });
        return {
          handled: true,
          reply: `Deleted ${deleted} task history record(s) for your session/account.`,
          sources: [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Task History Manager',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'task_history_deleted',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
      if (taskCtrl.type === 'history_query') {
        const sinceIso = taskCtrl.sinceDaysAgo
          ? new Date(Date.now() - taskCtrl.sinceDaysAgo * 86_400_000).toISOString()
          : undefined;
        const recs = TaskHistoryService.search({
          userId,
          status: taskCtrl.statusFilter,
          sinceIso,
          limit: 12,
        });
        const label = taskCtrl.statusFilter === 'failed' ? 'failed tasks' : taskCtrl.sinceDaysAgo ? 'recent task history' : 'task history';
        return {
          handled: true,
          reply: TaskHistoryService.formatConversationalReport(recs, label),
          sources: [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Task History Manager',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'task_history_query',
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
    }

    // 5b. Self-Diagnostics & Error Explanation
    const diagIntent = NluEngine.parseDiagnosticsIntent(cleanText);
    if (diagIntent) {
      if (diagIntent.type === 'run_diagnostics') {
        const fullDiag = await DiagnosticsService.runFullDiagnostics();
        return {
          handled: true,
          reply: fullDiag.summary,
          sources: [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'JARVIS Self-Diagnostics',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'diagnostics_report',
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
      const events = DiagnosticsService.listRecentEvents(10).filter((e) => e.severity === 'error' || e.severity === 'critical' || e.severity === 'warn');
      const failedTasks = TaskHistoryService.search({ userId, status: 'failed', limit: 3 });
      const lines: string[] = [];
      if (events[0]) {
        lines.push(`Latest Diagnostic Issue [${events[0].category} · ${events[0].source}]: ${events[0].message}`);
        if (events[0].suggestion) lines.push(`Suggested Fix: ${events[0].suggestion}`);
      }
      if (failedTasks[0]) {
        lines.push(`Latest Failed Task: "${failedTasks[0].command}" — ${failedTasks[0].errorSummary || failedTasks[0].resultSummary || 'Failed'}`);
      }
      return {
        handled: true,
        reply: lines.length > 0 ? lines.join('\n') : 'No recent command failures or diagnostic errors have been recorded.',
        sources: [],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'JARVIS Self-Diagnostics',
          freeOnlyEnforced: true,
          routingMode: 'auto',
          intent: 'diagnostics_last_error',
          answerDepth: 'basic',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    // 5c. Notification & Quiet-Hours Controls
    const notifPref = NluEngine.parseNotificationPreferenceIntent(cleanText);
    if (notifPref) {
      const patch: Record<string, any> = {};
      if (typeof notifPref.notificationsEnabled === 'boolean') patch.notificationsEnabled = notifPref.notificationsEnabled;
      if (notifPref.clearQuietHours) {
        patch.quietHoursStart = null;
        patch.quietHoursEnd = null;
      } else if (notifPref.quietHoursStart && notifPref.quietHoursEnd) {
        patch.quietHoursStart = notifPref.quietHoursStart;
        patch.quietHoursEnd = notifPref.quietHoursEnd;
      }
      const updated = MemoryManager.updatePreferences(patch);
      const summary =
        typeof notifPref.notificationsEnabled === 'boolean'
          ? `Proactive non-critical notifications are now ${updated.notificationsEnabled === false ? 'paused' : 'enabled'} (critical system alerts still surface if repeated failures occur).`
          : notifPref.clearQuietHours
          ? 'Quiet hours cleared. Scheduled reminders and task completion alerts will deliver normally.'
          : `Quiet hours set to ${updated.quietHoursStart} – ${updated.quietHoursEnd}. Reminders are saved without interruption during that window.`;
      return {
        handled: true,
        reply: summary,
        sources: [],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'Notification Preferences',
          freeOnlyEnforced: true,
          routingMode: 'auto',
          intent: 'notification_preferences_updated',
          answerDepth: 'simple',
          fallbackUsed: false,
          verificationStatus: 'not_applicable',
        },
      };
    }

    // 5d. Contextual Follow-Ups ("open it", "open the official result", "summarize that page", "do the same thing")
    const followUpOutcome = await TaskPlannerEngine.handleContextualFollowUp({
      userText: cleanText,
      sessionId: input.sessionId,
      userId,
      useGeminiGrounding: IntelligenceRouter.hasKeys().gemini,
    });
    if (followUpOutcome?.handled) {
      return {
        handled: true,
        reply: followUpOutcome.reply,
        sources: followUpOutcome.sources || [],
        pendingConfirmation: followUpOutcome.pendingConfirmation || null,
        suggestedFollowUps: ['Summarize that page', 'Do the same thing'],
        routing: {
          activeProvider: 'knowledge',
          activeProviderName: 'Context & Browser Engine',
          freeOnlyEnforced: true,
          routingMode: 'auto',
          intent: `contextual_followup_${followUpOutcome.status}`,
          answerDepth: 'basic',
          fallbackUsed: false,
          verificationStatus: followUpOutcome.sources.length > 0 ? 'verified' : 'not_applicable',
        },
      };
    }

    // 5e. Multi-Step Autonomous Planner (only when not an Email or Memory command)
    if (!NluEngine.parseEmailIntent(cleanText) && !NluEngine.parseMemoryIntent(cleanText)) {
      const planRes = await TaskPlannerEngine.executeMultiStepGoal({
        goal: cleanText,
        sessionId: input.sessionId,
        userId,
        useGeminiGrounding: IntelligenceRouter.hasKeys().gemini,
      });
      if (planRes?.handled) {
        return {
          handled: true,
          reply: planRes.reply,
          sources: planRes.sources || [],
          pendingConfirmation: planRes.pendingConfirmation || null,
          suggestedFollowUps: planRes.pendingConfirmation ? ['Confirm', 'Cancel'] : ['Show task history', 'Open the official result'],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Autonomous Task Planner',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: `autonomous_task_${planRes.status}`,
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: planRes.sources.length > 0 ? 'verified' : 'not_applicable',
          },
        };
      }
    }

    // 5f. Personal Knowledge Base Queries & Management
    const kbIntent = NluEngine.parseKnowledgeBaseIntent(cleanText);
    if (kbIntent) {
      if (kbIntent.type === 'list') {
        const docs = KnowledgeBaseService.listDocuments(userId);
        return {
          handled: true,
          reply:
            docs.length === 0
              ? 'Your Personal Knowledge Base has no saved documents yet. Attach a PDF/DOCX/TXT/MD/CSV file and say "Add this to my knowledge base", or specify a file inside ./workspace.'
              : `Your Personal Knowledge Base (${docs.length} document${docs.length === 1 ? '' : 's'}):\n` +
                docs.map((d, i) => `${i + 1}. **${d.fileName}** (${d.format.toUpperCase()}, ${d.wordCount} words, ${d.chunkCount} cited sections)`).join('\n'),
          sources: [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Personal Knowledge Base',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'kb_list',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
      if (kbIntent.type === 'ingest_file' && kbIntent.filePath) {
        const ing = KnowledgeBaseService.ingestAllowedWorkspaceFile({ userId, filePath: kbIntent.filePath });
        return {
          handled: true,
          reply: ing.ok && ing.doc
            ? `${ing.reindexed ? 'Re-indexed' : 'Indexed'} **${ing.doc.fileName}** (${ing.doc.wordCount} words, ${ing.doc.chunkCount} sections) into your Personal Knowledge Base.`
            : ing.error || 'Failed to index file into Personal Knowledge Base.',
          sources: [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Personal Knowledge Base',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'kb_ingest_file',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: ing.ok ? 'verified' : 'not_applicable',
          },
        };
      }
      if (kbIntent.type === 'remove' && kbIntent.targetName) {
        const removed = KnowledgeBaseService.removeDocument(kbIntent.targetName, userId);
        return {
          handled: true,
          reply: removed
            ? `Removed "${kbIntent.targetName}" and all its indexed sections from your Personal Knowledge Base.`
            : `No document matching "${kbIntent.targetName}" was found in your Personal Knowledge Base.`,
          sources: [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Personal Knowledge Base',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'kb_remove',
            answerDepth: 'simple',
            fallbackUsed: false,
            verificationStatus: 'not_applicable',
          },
        };
      }
      if (kbIntent.type === 'summarize' && kbIntent.targetName) {
        const sumRes = KnowledgeBaseService.summarizeDocument(kbIntent.targetName, userId);
        return {
          handled: true,
          reply: sumRes.ok && sumRes.summaryText ? sumRes.summaryText : sumRes.error || 'Document not found.',
          sources: sumRes.doc
            ? [{ id: 'KB-1', category: 'Personal Knowledge Base', sourceName: sumRes.doc.fileName, verificationStatus: 'verified' }]
            : [],
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Personal Knowledge Base',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'kb_summarize',
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: sumRes.ok ? 'verified' : 'not_applicable',
          },
        };
      }
      if (kbIntent.type === 'compare' && kbIntent.targetName && kbIntent.targetNameB) {
        const cmp = KnowledgeBaseService.compareDocuments(kbIntent.targetName, kbIntent.targetNameB, userId);
        if (!cmp.ok || !cmp.comparisonPrompt) {
          return {
            handled: true,
            reply: cmp.error || 'Could not locate both documents in your Knowledge Base.',
            sources: [],
            routing: {
              activeProvider: 'knowledge',
              activeProviderName: 'Personal Knowledge Base',
              freeOnlyEnforced: true,
              routingMode: 'auto',
              intent: 'kb_compare_missing',
              answerDepth: 'simple',
              fallbackUsed: false,
              verificationStatus: 'not_applicable',
            },
          };
        }
        const synth = await IntelligenceRouter.summarizeWithFreeModel(cmp.comparisonPrompt);
        const reply = synth.ok && synth.summary ? synth.summary : cmp.comparisonPrompt;
        return {
          handled: true,
          reply,
          sources: [cmp.docA!, cmp.docB!].map((d, i) => ({
            id: `KB-${i + 1}`,
            category: 'Personal Knowledge Base',
            sourceName: d.fileName,
            verificationStatus: 'verified',
          })),
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Personal Knowledge Base',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'kb_compare',
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: 'verified',
          },
        };
      }
      if (kbIntent.type === 'query') {
        const matches = KnowledgeBaseService.searchPassages(kbIntent.query || cleanText, { userId, limit: 5 });
        const docs = KnowledgeBaseService.listDocuments(userId);
        if (matches.length === 0) {
          return {
            handled: true,
            reply:
              docs.length === 0
                ? 'Your Personal Knowledge Base is currently empty, so I cannot cite any uploaded notes yet. Attach a PDF/DOCX/TXT/MD/CSV file to index it first.'
                : `I searched your ${docs.length} saved document(s) (${docs.map((d) => d.fileName).join(', ')}), but found no passages matching "${kbIntent.query || cleanText}". I will not fabricate document citations.`,
            sources: [],
            routing: {
              activeProvider: 'knowledge',
              activeProviderName: 'Personal Knowledge Base',
              freeOnlyEnforced: true,
              routingMode: 'auto',
              intent: 'kb_query_no_match',
              answerDepth: 'simple',
              fallbackUsed: false,
              verificationStatus: 'not_applicable',
            },
          };
        }
        const evidenceBlock = matches
          .map((m, i) => `[Citation ${i + 1}] According to "${m.fileName}" (${m.pageOrSection}):\n${m.content.slice(0, 550)}`)
          .join('\n\n');

        let finalKbReply = `**From your uploaded document(s):**\n${evidenceBlock}`;
        if (IntelligenceRouter.hasKeys().gemini || IntelligenceRouter.hasKeys().groq || IntelligenceRouter.hasKeys().cerebras) {
          const synth = await IntelligenceRouter.summarizeWithFreeModel(
            `Answer the user question strictly using ONLY the document excerpts below for the "From your uploaded document(s)" section (always cite exact file name & section/page). If helpful, add a separate clearly labeled "General AI Context" section at the bottom.\n\nQuestion: ${kbIntent.query || cleanText}\n\nDocument Excerpts:\n${evidenceBlock}`
          );
          if (synth.ok && synth.summary) {
            finalKbReply = `${synth.summary}\n\n**Verified Citations:**\n${matches
              .map((m) => `• ${m.fileName} — ${m.pageOrSection}`)
              .join('\n')}`;
          }
        }
        return {
          handled: true,
          reply: finalKbReply,
          sources: matches.map((m, i) => ({
            id: `KB-${i + 1}`,
            category: 'Personal Knowledge Base',
            sourceName: `${m.fileName} (${m.pageOrSection})`,
            verificationStatus: 'verified',
          })),
          routing: {
            activeProvider: 'knowledge',
            activeProviderName: 'Personal Knowledge Base',
            freeOnlyEnforced: true,
            routingMode: 'auto',
            intent: 'kb_query_cited',
            answerDepth: 'basic',
            fallbackUsed: false,
            verificationStatus: 'verified',
          },
        };
      }
    }

    // 6. Multi-step / Single-step tool dispatch across [MEMORY | GMAIL | PC CONTROL | AUTOMATION | EXPLICIT LIVE RESEARCH]
    const clauses = splitCompoundInstructions(cleanText);
    const traces: CentralToolTrace[] = [];
    const replySegments: string[] = [];
    let pendingConf: PendingConfirmationRecord | null = null;
    let emailPreview: EmailComposePreview | null = null;
    let researchReport: ResearchReport | null = null;
    let collectedSources: VerifiedSourceRef[] = [];
    let handledAnyTool = false;

    for (let idx = 0; idx < clauses.length; idx++) {
      const clause = clauses[idx];

      // 6.0 Personal Memory NLU ("Remember that...", "Forget...", "What do you remember?")
      const memIntent = NluEngine.parseMemoryIntent(clause);
      if (memIntent) {
        handledAnyTool = true;
        if (memIntent.type === 'list') {
          const items = MemoryManager.listMemories(undefined, userId);
          const msg =
            items.length === 0
              ? 'Your personal memory is currently empty. Tell me something like "Remember that I prefer Tamil explanations" to save it.'
              : `Here is what I remember (${items.length} item${items.length === 1 ? '' : 's'}):\n${items
                  .slice(0, 12)
                  .map((m, i) => `${i + 1}. [${m.category}] ${m.factKey.startsWith('fact_') ? m.factValue : `${m.factKey.replace(/_/g, ' ')}: ${m.factValue}`}`)
                  .join('\n')}`;
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'memory', action: 'list_memories', status: 'executed', summary: msg, data: items });
          continue;
        }

        if (memIntent.type === 'delete' && memIntent.targetQuery) {
          const items = MemoryManager.searchMemories(memIntent.targetQuery, undefined, 10, userId);
          const match = items[0];
          if (!match) {
            const msg = `I couldn't find any saved memory matching "${memIntent.targetQuery}".`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'memory', action: 'delete_memory', status: 'failed', summary: msg });
          } else {
            MemoryManager.deleteMemory(match.id, userId);
            const msg = `Forgot memory: "${match.factValue}".`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'memory', action: 'delete_memory', status: 'executed', summary: msg });
          }
          continue;
        }

        if (memIntent.type === 'save' && memIntent.factText) {
          if (MemoryManager.getPreferences().memoryEnabled === false) {
            const msg = 'Personal memory saving is currently disabled in Settings -> Memory. Enable memory first if you would like me to store facts.';
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'memory', action: 'save_memory', status: 'blocked', summary: msg });
            continue;
          }
          const sensitivity = detectSensitiveMemoryContent(memIntent.factText);
          const factKey = memIntent.factKey || `fact_${Date.now()}`;
          if (sensitivity.isSensitive) {
            const pending = db.createPendingConfirmation({
              module: 'memory',
              action: 'save_sensitive_memory',
              title: 'Confirm Saving Sensitive Memory',
              description: `${sensitivity.reason}. Are you sure you want me to store: "${memIntent.factText.slice(0, 120)}"?`,
              params: {
                factKey,
                factValue: memIntent.factText,
                category: memIntent.category || 'general',
                tags: ['sensitive_confirmed'],
              },
              sessionId: input.sessionId,
            });
            pendingConf = pending;
            const msg = `This note looks sensitive (${sensitivity.reason}). Please confirm if you explicitly want me to save it to your personal memory.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'memory', action: 'save_sensitive_memory', status: 'awaiting_confirmation', summary: msg });
            continue;
          }

          if (memIntent.factKey === 'preferred_language' && !memIntent.languagePreference) {
            const currentPref = MemoryManager.getPreferences().preferredLanguage;
            const resolvedLang =
              currentPref && currentPref !== 'auto'
                ? currentPref
                : input.effectiveLang === 'ta' || input.effectiveLang === 'tanglish' || input.effectiveLang === 'en-IN'
                ? input.effectiveLang
                : 'en';
            const langLabel =
              resolvedLang === 'ta'
                ? 'Tamil'
                : resolvedLang === 'tanglish'
                ? 'Tanglish'
                : resolvedLang === 'en-IN'
                ? 'Indian English'
                : 'English';
            const saved = MemoryManager.saveMemory('preferred_language', `Preferred language: ${langLabel}`, 'preference', [], userId);
            MemoryManager.updatePreferences({ preferredLanguage: resolvedLang as any });
            const msg = `Saved your active preferred language (${langLabel}) to memory. You can switch anytime by saying "Remember that I prefer Tamil explanations".`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'memory', action: 'save_memory', status: 'executed', summary: msg, data: saved });
            continue;
          }

          const saved = MemoryManager.saveMemory(factKey, memIntent.factText, memIntent.category || 'general', [], userId);
          if (memIntent.languagePreference) {
            MemoryManager.updatePreferences({ preferredLanguage: memIntent.languagePreference });
          }
          const langNote = memIntent.languagePreference
            ? ` I have also updated your default explanation language to ${memIntent.languagePreference === 'ta' ? 'Tamil' : memIntent.languagePreference === 'tanglish' ? 'Tanglish' : 'English'}.`
            : '';
          const msg = `Saved to memory: "${saved.factValue}".${langNote}`;
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'memory', action: 'save_memory', status: 'executed', summary: msg, data: saved });
          continue;
        }
      }

      // 6.0b Gmail Intelligent Agent NLU
      const emailIntent = NluEngine.parseEmailIntent(clause);
      if (emailIntent) {
        handledAnyTool = true;
        if (emailIntent.type === 'connect') {
          if (input.gmailAccessToken) {
            const msg = `Your Gmail account is already connected${input.gmailUserEmail ? ` (${input.gmailUserEmail})` : ''}. Ask me to search your sent or received mail history, summarize unread messages, or write an email anytime.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: 'gmail_connect', status: 'executed', summary: msg });
            continue;
          }
          const msg = 'Click **Sign in with Google** below to connect your Gmail account and Contacts for this session.';
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: 'gmail_connect', status: 'failed', summary: 'Gmail authentication required' });
          continue;
        }

        // Sent-status tracking works even offline for local audit/scheduled records, plus live SENT folder when connected
        if (emailIntent.type === 'sent_status') {
          const auditLogs = db.listEmailAuditLogs(userId, 10).filter((l) => l.action === 'send_email' || l.action === 'scheduled');
          const scheduled = db.listScheduledEmails(userId).slice(0, 5);
          let liveSentLines: string[] = [];
          if (input.gmailAccessToken) {
            const sentRes = await GmailService.searchHistoryAcrossSentAndReceived(input.gmailAccessToken, {
              scope: 'sent',
              query: emailIntent.query || '',
              maxResults: 5,
            });
            if (sentRes.status === 401) {
              replySegments.push('Your Gmail session expired. Click **Sign in with Google** below to reconnect and verify sent emails.');
              traces.push({ step: idx + 1, module: 'email', action: 'sent_status', status: 'failed', summary: 'Gmail authentication required' });
              continue;
            }
            if (sentRes.ok) {
              liveSentLines = sentRes.messages.map((m, i) => `${i + 1}. [SENT] "${m.subject}" → ${m.to} (${m.date || 'recent'})`);
            }
          }
          const localLines = auditLogs.slice(0, 4).map(
            (l) => `• ${l.status.toUpperCase()}: "${l.subject}" → ${l.recipientTo}${l.gmailMessageId ? ` (ID: ${l.gmailMessageId})` : ''} [${new Date(l.createdAt).toLocaleString()}]`
          );
          const schedLines = scheduled
            .filter((s) => s.status === 'scheduled' || s.status === 'awaiting_session_auth')
            .map((s) => `• SCHEDULED (${s.status}): "${s.subject}" → ${s.toList} for ${new Date(s.scheduledFor).toLocaleString()}`);
          const parts: string[] = [];
          if (liveSentLines.length > 0) parts.push(`Recent Sent Mail History:\n${liveSentLines.join('\n')}`);
          if (localLines.length > 0) parts.push(`Session Delivery Log:\n${localLines.join('\n')}`);
          if (schedLines.length > 0) parts.push(`Scheduled Queue:\n${schedLines.join('\n')}`);
          const msg =
            parts.length > 0
              ? parts.join('\n\n')
              : 'No recent sent or scheduled emails found yet.';
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: 'sent_status', status: 'executed', summary: msg });
          continue;
        }

        if (!input.gmailAccessToken) {
          const msg =
            'Your Gmail account is not connected yet. Click **Sign in with Google** below (or open Settings → Advanced → Gmail) to grant Gmail permission.';
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: `gmail_${emailIntent.type}`, status: 'failed', summary: 'Gmail authentication required' });
          continue;
        }

        const handleAuthExpired = (err?: string) => {
          const msg = `Your Google Gmail session expired (${err || '401 Unauthorized'}). Click **Sign in with Google** below to reconnect.`;
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: `gmail_${emailIntent.type}`, status: 'failed', summary: 'Gmail authentication required' });
        };

        // Search across Sent & Received mail history
        if (emailIntent.type === 'search_history') {
          const histRes = await GmailService.searchHistoryAcrossSentAndReceived(input.gmailAccessToken, {
            query: emailIntent.query || '',
            scope: emailIntent.historyScope || 'all',
            maxResults: 10,
          });
          if (!histRes.ok) {
            if (histRes.status === 401) {
              handleAuthExpired(histRes.error);
            } else {
              const msg = `Unable to search your mail history: ${histRes.error || 'Gmail API error'}.`;
              replySegments.push(msg);
              traces.push({ step: idx + 1, module: 'email', action: 'search_history', status: 'failed', summary: msg });
            }
            continue;
          }
          ConversationContextEngine.saveRecentListedMessages(input.sessionId, userId, histRes.messages);
          const scopeAction =
            emailIntent.historyScope === 'sent'
              ? 'email_search_sent'
              : emailIntent.historyScope === 'received'
              ? 'email_search_received'
              : 'email_search_history';
          if (histRes.messages.length === 0) {
            const scopeText =
              emailIntent.historyScope === 'sent'
                ? 'sent mail history'
                : emailIntent.historyScope === 'received'
                ? 'received mail history'
                : 'sent and received mail history';
            const msg = `No emails found in your ${scopeText}${emailIntent.query ? ` matching "${emailIntent.query}"` : ''}.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: scopeAction, status: 'executed', summary: msg });
            continue;
          }
          const msg =
            `Found ${histRes.messages.length} email(s) across ${emailIntent.historyScope === 'sent' ? 'Sent History' : emailIntent.historyScope === 'received' ? 'Received History' : `Sent (${histRes.sentCount}) & Received (${histRes.receivedCount}) History`}:\n` +
            histRes.messages
              .map(
                (m, i) =>
                  `${i + 1}. [${m.folderTag.toUpperCase()}${m.unread ? ' · UNREAD' : ''}] ${m.subject} — ${
                    m.folderTag === 'sent' ? `To: ${m.to}` : `From: ${m.from}`
                  }`
              )
              .join('\n');
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: scopeAction, status: 'executed', summary: msg, data: histRes.messages });
          continue;
        }

        // List / Read Latest / Read by Index
        if (emailIntent.type === 'list' || emailIntent.type === 'read_latest' || emailIntent.type === 'read_index') {
          const cachedMsgs = ConversationContextEngine.getState(input.sessionId, userId)?.lastListedMessages || [];
          if (emailIntent.type === 'read_index' && cachedMsgs[emailIntent.index || 0]) {
            const targetId = cachedMsgs[emailIntent.index || 0].id;
            const det = await GmailService.getMessageDetail(input.gmailAccessToken, targetId);
            if (!det.ok) {
              if (det.status === 401) handleAuthExpired(det.error);
              else replySegments.push(`Unable to open email: ${det.error}`);
              continue;
            }
            const m = det.message!;
            const msg = `From: ${m.from}\nTo: ${m.to}\nSubject: ${m.subject}\nDate: ${m.date}\n\n${m.bodyText.slice(0, 900)}`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: 'read_email', status: 'executed', summary: m.subject, data: m });
            continue;
          }

          const listRes = await GmailService.listMessages(input.gmailAccessToken, {
            q: emailIntent.query,
            maxResults: emailIntent.type === 'read_latest' ? 3 : 8,
          });
          if (!listRes.ok) {
            if (listRes.status === 401) {
              handleAuthExpired(listRes.error);
            } else {
              const msg = `Unable to fetch Gmail messages: ${listRes.error || 'API error'}.`;
              replySegments.push(msg);
              traces.push({ step: idx + 1, module: 'email', action: 'read_emails', status: 'failed', summary: msg });
            }
            continue;
          }
          ConversationContextEngine.saveRecentListedMessages(input.sessionId, userId, listRes.messages);
          if (listRes.messages.length === 0) {
            const msg = emailIntent.query ? `No emails found matching "${emailIntent.query}".` : 'Your Gmail inbox has no matching messages.';
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: 'read_emails', status: 'executed', summary: msg });
            continue;
          }
          if (emailIntent.type === 'read_latest' || emailIntent.type === 'read_index') {
            const target = listRes.messages[emailIntent.index || 0] || listRes.messages[0];
            const detailRes = await GmailService.getMessageDetail(input.gmailAccessToken, target.id);
            if (detailRes.status === 401) {
              handleAuthExpired(detailRes.error);
              continue;
            }
            const m = detailRes.message;
            const msg = m
              ? `Latest Email:\nFrom: ${m.from}\nTo: ${m.to}\nSubject: ${m.subject}\nDate: ${m.date}\n\n${m.bodyText.slice(0, 900)}`
              : `${target.subject} — from ${target.from}: ${target.snippet}`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: 'read_latest_email', status: 'executed', summary: target.subject, data: m || target });
          } else {
            const msg = `Here are your ${listRes.messages.length} recent email(s):\n${listRes.messages
              .map((m, i) => `${i + 1}. ${m.unread ? '[UNREAD] ' : ''}${m.subject} — ${m.from}`)
              .join('\n')}`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: 'list_emails', status: 'executed', summary: msg, data: listRes.messages });
          }
          continue;
        }

        // Summarize Unread / Latest
        if (emailIntent.type === 'summarize_unread' || emailIntent.type === 'summarize_latest') {
          const isUnread = emailIntent.type === 'summarize_unread';
          const listRes = await GmailService.listMessages(input.gmailAccessToken, {
            q: isUnread ? 'is:unread' : undefined,
            maxResults: 5,
          });
          if (!listRes.ok) {
            if (listRes.status === 401) handleAuthExpired(listRes.error);
            else {
              const msg = `Unable to read ${isUnread ? 'unread ' : 'recent '}emails: ${listRes.error}.`;
              replySegments.push(msg);
              traces.push({ step: idx + 1, module: 'email', action: emailIntent.type, status: 'failed', summary: msg });
            }
            continue;
          }
          ConversationContextEngine.saveRecentListedMessages(input.sessionId, userId, listRes.messages);
          if (listRes.messages.length === 0) {
            const msg = isUnread ? 'You have zero unread emails right now.' : 'No recent emails found in your inbox.';
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: emailIntent.type, status: 'executed', summary: msg });
            continue;
          }
          const details = await Promise.all(listRes.messages.slice(0, 5).map((m) => GmailService.getMessageDetail(input.gmailAccessToken!, m.id)));
          const validMsgs = details.filter((d) => d.ok && d.message).map((d) => d.message!);
          const sum = await GmailService.summarizeMessagesWithAi(validMsgs);
          const msg = `${isUnread ? 'Unread' : 'Recent'} Email Summary (${validMsgs.length} message${validMsgs.length === 1 ? '' : 's'}):\n\n${sum.summary}`;
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: emailIntent.type, status: 'executed', summary: msg });
          continue;
        }

        // Summarize Conversation Thread
        if (emailIntent.type === 'summarize_thread') {
          const cachedMsgs = ConversationContextEngine.getState(input.sessionId, userId)?.lastListedMessages || [];
          let targetSummary = cachedMsgs[emailIntent.index || 0];
          if (!targetSummary || emailIntent.query) {
            const q = emailIntent.query || '';
            const searchRes = await GmailService.searchHistoryAcrossSentAndReceived(input.gmailAccessToken, { query: q, scope: 'all', maxResults: 5 });
            if (searchRes.status === 401) {
              handleAuthExpired(searchRes.error);
              continue;
            }
            targetSummary = searchRes.messages[0];
          }
          if (!targetSummary) {
            replySegments.push('I could not find a matching email thread to summarize.');
            traces.push({ step: idx + 1, module: 'email', action: 'summarize_thread', status: 'executed', summary: 'No matching thread' });
            continue;
          }
          const threadRes = await GmailService.getThreadDetail(input.gmailAccessToken, targetSummary.threadId);
          if (!threadRes.ok) {
            if (threadRes.status === 401) handleAuthExpired(threadRes.error);
            else replySegments.push(`Unable to load thread: ${threadRes.error}`);
            continue;
          }
          const summary = await EmailCompositionEngine.summarizeThread(threadRes.messages);
          const msg = `Thread Summary ("${targetSummary.subject}", ${threadRes.messages.length} messages):\n\n${summary}`;
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: 'summarize_thread', status: 'executed', summary: msg });
          continue;
        }

        // Confirmation-gated Trash Email
        if (emailIntent.type === 'trash') {
          const cachedMsgs = ConversationContextEngine.getState(input.sessionId, userId)?.lastListedMessages || [];
          let target = cachedMsgs[emailIntent.index || 0];
          if (!target) {
            const latest = await GmailService.listMessages(input.gmailAccessToken, { maxResults: 5 });
            if (latest.status === 401) {
              handleAuthExpired(latest.error);
              continue;
            }
            target = latest.messages[emailIntent.index || 0] || latest.messages[0];
          }
          if (!target) {
            replySegments.push('No email found to move to Trash.');
            continue;
          }
          const pending = db.createPendingConfirmation({
            module: 'email',
            action: 'trash_email',
            title: 'Confirm Moving Email to Trash',
            description: `Subject: ${target.subject}\nFrom: ${target.from}\nMove this email to Gmail Trash?`,
            params: {
              messageId: target.id,
              subject: target.subject,
              from: target.from,
            },
            sessionId: input.sessionId,
          });
          pendingConf = pending;
          const msg = `Please confirm if you want to move **"${target.subject}"** (from ${target.from}) to Gmail Trash.`;
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: 'trash_email', status: 'awaiting_confirmation', summary: msg });
          continue;
        }

        // Star / Unstar / Archive / Mark Read / Mark Unread
        if (['star', 'unstar', 'archive', 'mark_read', 'mark_unread'].includes(emailIntent.type)) {
          const cachedMsgs = ConversationContextEngine.getState(input.sessionId, userId)?.lastListedMessages || [];
          let target = cachedMsgs[emailIntent.index || 0];
          if (!target) {
            const latest = await GmailService.listMessages(input.gmailAccessToken, { maxResults: 5 });
            if (latest.status === 401) {
              handleAuthExpired(latest.error);
              continue;
            }
            target = latest.messages[emailIntent.index || 0] || latest.messages[0];
          }
          if (!target) {
            replySegments.push('No email found to update.');
            continue;
          }
          const patch =
            emailIntent.type === 'star'
              ? { addLabelIds: ['STARRED'] }
              : emailIntent.type === 'unstar'
              ? { removeLabelIds: ['STARRED'] }
              : emailIntent.type === 'archive'
              ? { removeLabelIds: ['INBOX'] }
              : emailIntent.type === 'mark_read'
              ? { removeLabelIds: ['UNREAD'] }
              : { addLabelIds: ['UNREAD'] };
          const modRes = await GmailService.modifyMessageLabels(input.gmailAccessToken, target.id, patch);
          if (!modRes.ok) {
            if (modRes.status === 401) handleAuthExpired(modRes.error);
            else replySegments.push(`Unable to update email labels: ${modRes.error}`);
            continue;
          }
          db.logEmailAudit({
            userId,
            sessionId: input.sessionId,
            action: emailIntent.type,
            recipientTo: target.from,
            subject: target.subject,
            gmailMessageId: target.id,
            status: 'executed',
            detail: `Updated labels for ${target.id}`,
          });
          const labelDesc =
            emailIntent.type === 'star'
              ? 'Starred'
              : emailIntent.type === 'unstar'
              ? 'Removed star from'
              : emailIntent.type === 'archive'
              ? 'Archived'
              : emailIntent.type === 'mark_read'
              ? 'Marked as read:'
              : 'Marked as unread:';
          const msg = `${labelDesc} "${target.subject}" (${target.from}).`;
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: emailIntent.type, status: 'executed', summary: msg });
          continue;
        }

        // Compose / Send / Reply / Reply-All / Forward / Schedule
        if (['compose', 'send', 'reply', 'reply_all', 'forward', 'schedule'].includes(emailIntent.type)) {
          let sourceEmail = null;
          let threadMessages: any[] = [];
          let replyAllRecips: { to: string; cc?: string } | undefined;

          if (emailIntent.type === 'reply' || emailIntent.type === 'reply_all' || emailIntent.type === 'forward') {
            const cachedMsgs = ConversationContextEngine.getState(input.sessionId, userId)?.lastListedMessages || [];
            const hasExplicitTarget = Boolean(
              emailIntent.recipientQuery ||
                cachedMsgs.length > 0 ||
                /\b(#?\d|first|second|third|latest|last|this|that)\b/i.test(clause)
            );
            if (!hasExplicitTarget) {
              replySegments.push(
                'Which email would you like me to ' +
                  (emailIntent.type === 'forward' ? 'forward' : 'reply to') +
                  '? Please mention the sender/subject or ask me to list your recent emails first.'
              );
              traces.push({
                step: idx + 1,
                module: 'email',
                action: emailIntent.type,
                status: 'awaiting_confirmation',
                summary: 'Requested target email before replying/forwarding',
              });
              continue;
            }
            let targetSummary = cachedMsgs[emailIntent.index || 0];
            if (!targetSummary || emailIntent.recipientQuery) {
              const q = emailIntent.recipientQuery || '';
              const recent = await GmailService.searchHistoryAcrossSentAndReceived(input.gmailAccessToken, {
                query: q,
                scope: 'received',
                maxResults: 5,
              });
              if (recent.status === 401) {
                handleAuthExpired(recent.error);
                continue;
              }
              targetSummary = recent.messages[emailIntent.index || 0] || recent.messages[0];
            }
            if (!targetSummary) {
              replySegments.push('I could not find the email to reply to or forward. Try listing or searching your emails first.');
              traces.push({ step: idx + 1, module: 'email', action: emailIntent.type, status: 'failed', summary: 'No source email found' });
              continue;
            }
            const det = await GmailService.getMessageDetail(input.gmailAccessToken, targetSummary.id);
            if (!det.ok || !det.message) {
              if (det.status === 401) handleAuthExpired(det.error);
              else replySegments.push(`Unable to load email thread: ${det.error}`);
              continue;
            }
            sourceEmail = det.message;
            const threadRes = await GmailService.getThreadDetail(input.gmailAccessToken, sourceEmail.threadId);
            if (threadRes.ok) threadMessages = threadRes.messages;
            if (emailIntent.type === 'reply_all') {
              replyAllRecips = GmailService.buildReplyAllRecipients(sourceEmail, input.gmailUserEmail);
            }
          }

          // Resolve recipient if compose/forward/schedule
          let resolvedTo = emailIntent.to || '';
          let resolvedName = '';
          if (emailIntent.type === 'reply' && sourceEmail) {
            const sender = extractParticipantsFromHeader(sourceEmail.replyTo || sourceEmail.from)[0];
            resolvedTo = sender?.email || sourceEmail.from;
            resolvedName = sender?.displayName || '';
          } else if (emailIntent.type === 'reply_all' && replyAllRecips) {
            resolvedTo = replyAllRecips.to;
            resolvedName = extractParticipantsFromHeader(replyAllRecips.to)[0]?.displayName || '';
          } else if (!resolvedTo && emailIntent.recipientQuery) {
            const resOutcome = await RecipientResolutionEngine.resolveRecipient({
              query: emailIntent.recipientQuery,
              token: input.gmailAccessToken,
              userId,
              selfEmail: input.gmailUserEmail,
            });
            if (resOutcome.status === 'auth_error') {
              handleAuthExpired(resOutcome.error);
              continue;
            }
            if (resOutcome.status === 'ambiguous') {
              db.upsertEmailWorkflowSession({
                sessionId: input.sessionId,
                userId,
                stage: 'awaiting_recipient_choice',
                mode: emailIntent.type === 'forward' ? 'forward' : 'compose',
                recipientQuery: emailIntent.recipientQuery,
                candidates: resOutcome.candidates,
                subject: emailIntent.subjectHint || null,
                subjectHint: emailIntent.subjectHint || null,
                instruction: emailIntent.instruction || null,
                cc: emailIntent.cc || null,
                bcc: emailIntent.bcc || null,
                sourceEmail: emailIntent.type === 'forward' ? sourceEmail : null,
              });
              const msg = `I found ${resOutcome.candidates.length} possible contacts matching "${emailIntent.recipientQuery}". Which one should I use?\n${RecipientResolutionEngine.formatCandidateList(resOutcome.candidates)}`;
              replySegments.push(msg);
              traces.push({ step: idx + 1, module: 'email', action: 'clarify_recipient', status: 'awaiting_confirmation', summary: msg });
              continue;
            }
            if (resOutcome.status === 'not_found') {
              db.upsertEmailWorkflowSession({
                sessionId: input.sessionId,
                userId,
                stage: 'awaiting_recipient_address',
                mode: emailIntent.type === 'forward' ? 'forward' : 'compose',
                recipientQuery: emailIntent.recipientQuery,
                candidates: [],
                subject: emailIntent.subjectHint || null,
                subjectHint: emailIntent.subjectHint || null,
                instruction: emailIntent.instruction || null,
                cc: emailIntent.cc || null,
                bcc: emailIntent.bcc || null,
                sourceEmail: emailIntent.type === 'forward' ? sourceEmail : null,
              });
              const msg = `I couldn't find a contact or email conversation matching "${emailIntent.recipientQuery}" in your Gmail or Contacts. Please provide the email address you want me to send to.`;
              replySegments.push(msg);
              traces.push({ step: idx + 1, module: 'email', action: 'request_recipient_address', status: 'awaiting_confirmation', summary: msg });
              continue;
            }
            if (resOutcome.selected) {
              resolvedTo = resOutcome.selected.email;
              resolvedName = resOutcome.selected.displayName;
              // If user hasn't told us what to write yet ("Send an email to Ramesh."), confirm the single matched recipient naturally!
              if (!emailIntent.instruction && emailIntent.type === 'compose') {
                db.upsertEmailWorkflowSession({
                  sessionId: input.sessionId,
                  userId,
                  stage: 'awaiting_recipient_confirm',
                  mode: 'compose',
                  recipientQuery: emailIntent.recipientQuery,
                  candidates: resOutcome.candidates,
                  selectedRecipient: resOutcome.selected,
                  subject: emailIntent.subjectHint || null,
                  subjectHint: emailIntent.subjectHint || null,
                  cc: emailIntent.cc || null,
                  bcc: emailIntent.bcc || null,
                  sourceEmail: null,
                });
                const label = resolvedName && !resolvedName.includes('@') ? `${resolvedName} (${resolvedTo})` : resolvedTo;
                const msg = `I found **${label}**. Is this the correct recipient?`;
                replySegments.push(msg);
                traces.push({ step: idx + 1, module: 'email', action: 'confirm_recipient', status: 'awaiting_confirmation', summary: msg });
                continue;
              }
            }
          }

          if (!resolvedTo && !emailIntent.instruction) {
            db.upsertEmailWorkflowSession({
              sessionId: input.sessionId,
              userId,
              stage: 'awaiting_recipient_address',
              mode: 'compose',
              candidates: [],
              subject: emailIntent.subjectHint || null,
              subjectHint: emailIntent.subjectHint || null,
              sourceEmail: null,
            });
            const msg = 'Who would you like to email? Please tell me their name or email address.';
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: 'request_recipient_address', status: 'awaiting_confirmation', summary: msg });
            continue;
          }

          // Fresh compose with recipient known: ask explicitly for Subject first, then Body!
          if (resolvedTo && !emailIntent.instruction && emailIntent.type === 'compose') {
            const hasSubj = Boolean(emailIntent.subjectHint && emailIntent.subjectHint.trim());
            db.upsertEmailWorkflowSession({
              sessionId: input.sessionId,
              userId,
              stage: hasSubj ? 'awaiting_body' : 'awaiting_subject',
              mode: 'compose',
              selectedRecipient: { displayName: resolvedName || resolvedTo, email: resolvedTo },
              candidates: [],
              subject: emailIntent.subjectHint || null,
              subjectHint: emailIntent.subjectHint || null,
              cc: emailIntent.cc || null,
              bcc: emailIntent.bcc || null,
              sourceEmail: null,
              draft: null,
              confirmationToken: null,
              approvedDraftHash: null,
            });
            const msg = hasSubj
              ? `Ready to email ${resolvedName ? `${resolvedName} (${resolvedTo})` : resolvedTo} with subject **"${emailIntent.subjectHint}"**. What message would you like me to write?`
              : `Ready to email ${resolvedName ? `${resolvedName} (${resolvedTo})` : resolvedTo}. What should the subject of the email be?`;
            replySegments.push(msg);
            traces.push({
              step: idx + 1,
              module: 'email',
              action: hasSubj ? 'awaiting_body' : 'awaiting_subject',
              status: 'awaiting_confirmation',
              summary: msg,
            });
            continue;
          }

          const composeMode: 'compose' | 'reply' | 'reply_all' | 'forward' =
            emailIntent.type === 'reply'
              ? 'reply'
              : emailIntent.type === 'reply_all'
              ? 'reply_all'
              : emailIntent.type === 'forward'
              ? 'forward'
              : 'compose';

          // Strictly isolate compose mode from prior inbox sourceEmail
          const isolatedSourceEmail = composeMode === 'compose' ? null : sourceEmail;

          const draft = await EmailCompositionEngine.composeDraft({
            instruction: emailIntent.instruction || clause,
            to: resolvedTo,
            recipientName: resolvedName,
            cc: emailIntent.cc || replyAllRecips?.cc,
            bcc: emailIntent.bcc,
            subjectHint: emailIntent.subjectHint,
            mode: composeMode,
            sourceEmail: isolatedSourceEmail,
            threadMessages: composeMode === 'compose' ? [] : threadMessages,
            senderName: input.gmailUserEmail ? input.gmailUserEmail.split('@')[0] : null,
            replyAllRecipients: replyAllRecips,
          });
          emailPreview = draft;

          if (!draft.to.trim() || !isValidEmailRecipientList(draft.to).valid) {
            db.upsertEmailWorkflowSession({
              sessionId: input.sessionId,
              userId,
              draftId: draft.draftId || null,
              stage: 'awaiting_recipient_address',
              mode: composeMode,
              instruction: emailIntent.instruction || clause,
              subject: draft.subject,
              draft,
              sourceEmail: isolatedSourceEmail,
              candidates: [],
            });
            const msg = `I drafted the email preview below (Subject: "${draft.subject}"). Please provide a valid recipient email address before sending.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: 'compose_draft_missing_to', status: 'executed', summary: msg, data: draft });
            continue;
          }

          if (emailIntent.type === 'schedule') {
            const schedParsed = parseEmailScheduleTime(`remind me to send email ${clause}`);
            const scheduledIso = schedParsed?.dueAtIso || new Date(Date.now() + 3600 * 1000).toISOString();
            const rec = db.createScheduledEmail({
              userId,
              userEmail: input.gmailUserEmail || userId,
              toList: draft.to,
              ccList: draft.cc || null,
              bccList: draft.bcc || null,
              subject: draft.subject,
              body: draft.body,
              threadId: draft.threadId || null,
              inReplyTo: draft.inReplyTo || null,
              scheduledFor: scheduledIso,
            });
            db.logEmailAudit({
              userId,
              sessionId: input.sessionId,
              action: 'scheduled',
              recipientTo: draft.to,
              subject: draft.subject,
              draftHash: draft.draftHash,
              status: 'scheduled',
              detail: `Scheduled for ${rec.scheduledFor}`,
            });
            const msg = `Scheduled your email to ${draft.to} ("${draft.subject}") for ${new Date(rec.scheduledFor).toLocaleString()}.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'email', action: 'schedule_email', status: 'executed', summary: msg, data: rec });
            continue;
          }

          const conf = EmailConfirmationManager.requestSendConfirmation({
            draft,
            sessionId: input.sessionId,
            userId,
          });
          pendingConf = conf;
          draft.confirmationToken = conf.token;
          draft.status = 'awaiting_final_confirmation';

          db.upsertEmailWorkflowSession({
            sessionId: input.sessionId,
            userId,
            draftId: draft.draftId || null,
            stage: 'awaiting_send_confirmation',
            mode: composeMode,
            selectedRecipient: { displayName: resolvedName || draft.to, email: draft.to },
            candidates: [],
            subject: draft.subject,
            instruction: emailIntent.instruction || clause,
            style: draft.style || 'professional',
            draft,
            sourceEmail: isolatedSourceEmail,
            confirmationToken: conf.token,
            draftHash: conf.params?.draftHash || computeDraftHash(draft),
            approvedDraftHash: null,
          });

          const msg = `Here is your ${draft.style || 'professional'} email preview:\n• To: ${draft.to}\n• CC: ${draft.cc || '(none)'}\n• BCC: ${draft.bcc || '(none)'}\n• Subject: ${draft.subject}\n\nYou can revise the tone or wording, save as a draft, or say "Yes, send it." / click Confirm Send Email to deliver.`;
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'email', action: 'send_email_preview', status: 'awaiting_confirmation', summary: msg, data: draft });
          continue;
        }
      }

      // 6a-0. Google Calendar read intents
      if (
        /\b(my\s+calendar|google\s+calendar|on\s+my\s+schedule|upcoming\s+events|calendar\s+events|today'?s\s+events)\b/i.test(clause) &&
        !/\b(study\s+plan|jee|timetable|exam\s+date)\b/i.test(clause)
      ) {
        handledAnyTool = true;
        if (!input.gmailAccessToken) {
          const msg = 'Your Google account is not connected yet. Open Settings, enable "Also allow Google Calendar", and click Connect Google so I can check your live calendar.';
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'calendar', action: 'calendar_auth_check', status: 'failed', summary: msg });
          continue;
        }
        const wantsToday = /\btoday\b/i.test(clause);
        if (wantsToday) {
          const todayRes = await getEdgeTodayCalendarSummary(input.gmailAccessToken);
          const msg = todayRes.ok
            ? todayRes.summaryText
            : todayRes.status === 403
            ? 'Google Calendar permission is not enabled on your current Google connection. Open Settings, check "Also allow Google Calendar", and reconnect.'
            : todayRes.error || 'Could not fetch today’s Google Calendar schedule.';
          replySegments.push(msg);
          traces.push({
            step: idx + 1,
            module: 'calendar',
            action: 'calendar_today',
            status: todayRes.ok ? 'executed' : 'failed',
            summary: msg,
            data: todayRes.events,
          });
        } else {
          const listRes = await listEdgeCalendarEvents(input.gmailAccessToken, { maxResults: 8 });
          const msg = !listRes.ok
            ? listRes.status === 403
              ? 'Google Calendar permission is not enabled on your current Google connection. Open Settings, check "Also allow Google Calendar", and reconnect.'
              : listRes.error || 'Could not read your Google Calendar events.'
            : listRes.events.length === 0
            ? 'You have no upcoming events on your Google Calendar.'
            : `Upcoming Google Calendar events:\n${listRes.events
                .slice(0, 8)
                .map((ev, i) => `${i + 1}. ${ev.isAllDay ? 'All Day' : new Date(ev.start).toLocaleString()} — ${ev.summary}`)
                .join('\n')}`;
          replySegments.push(msg);
          traces.push({
            step: idx + 1,
            module: 'calendar',
            action: 'calendar_list',
            status: listRes.ok ? 'executed' : 'failed',
            summary: msg,
            data: listRes.events,
          });
        }
        continue;
      }

      // 6a. Reminder natural-language intents
      const remIntent = parseNaturalReminderRequest(clause, new Date(), input.timezone);
      if (remIntent) {
        handledAnyTool = true;
        if (remIntent.operation === 'list') {
          const items = AutomationEngine.listReminders('pending');
          const msg =
            items.length === 0
              ? 'You have no pending reminders right now.'
              : `You have ${items.length} pending reminder(s):\n${items
                  .slice(0, 6)
                  .map(
                    (r, i) =>
                      `${i + 1}. ${r.title} — ${new Date(r.nextRunAt || r.dueAt).toLocaleString()}${
                        r.recurrence !== 'none' ? ` (${r.recurrence})` : ''
                      }`
                  )
                  .join('\n')}`;
          replySegments.push(msg);
          traces.push({ step: idx + 1, module: 'automation', action: 'list_reminders', status: 'executed', summary: msg, data: items });
          continue;
        }

        if (remIntent.operation === 'complete') {
          const all = AutomationEngine.listReminders('pending');
          const target = all.find((r) => r.title.toLowerCase().includes((remIntent.targetQuery || '').toLowerCase()));
          if (!target) {
            const msg = `I couldn't find a pending reminder matching "${remIntent.targetQuery}".`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'automation', action: 'complete_reminder', status: 'failed', summary: msg });
          } else {
            db.updateReminder(target.id, { status: 'completed', nextRunAt: null });
            db.addAutomationLog({
              taskId: target.id,
              taskType: 'reminder_complete',
              taskName: target.title,
              status: 'success',
              resultSummary: 'Marked complete via assistant command.',
            });
            const msg = `Marked "${target.title}" as completed.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'automation', action: 'complete_reminder', status: 'executed', summary: msg, data: target });
          }
          continue;
        }

        if (remIntent.operation === 'delete') {
          const all = AutomationEngine.listReminders('all');
          const target = all.find((r) => r.title.toLowerCase().includes((remIntent.targetQuery || '').toLowerCase()));
          if (!target) {
            const msg = `I couldn't find a reminder matching "${remIntent.targetQuery}".`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'automation', action: 'delete_reminder', status: 'failed', summary: msg });
          } else {
            db.deleteReminder(target.id);
            db.addAutomationLog({
              taskId: target.id,
              taskType: 'reminder_delete',
              taskName: target.title,
              status: 'success',
              resultSummary: 'Deleted via assistant command.',
            });
            const msg = `Deleted reminder "${target.title}".`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'automation', action: 'delete_reminder', status: 'executed', summary: msg });
          }
          continue;
        }

        if (remIntent.operation === 'update' && remIntent.dueAtIso) {
          const all = AutomationEngine.listReminders('pending');
          const target = all.find((r) => r.title.toLowerCase().includes((remIntent.targetQuery || '').toLowerCase())) || all[0];
          if (!target) {
            const msg = `I couldn't find a pending reminder matching "${remIntent.targetQuery || ''}" to update.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'automation', action: 'update_reminder', status: 'failed', summary: msg });
          } else {
            const updated = db.updateReminder(target.id, {
              dueAt: remIntent.dueAtIso,
              nextRunAt: remIntent.dueAtIso,
              ...(remIntent.recurrence ? { recurrence: remIntent.recurrence } : {}),
            });
            const dueDisplay = new Date(remIntent.dueAtIso).toLocaleString();
            const msg = `Updated reminder "${updated?.title || target.title}" to ${dueDisplay}.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'automation', action: 'update_reminder', status: 'executed', summary: msg, data: updated });
          }
          continue;
        }

        if (remIntent.operation === 'snooze') {
          const mins = remIntent.snoozeMinutes || 10;
          const all = AutomationEngine.listReminders('all').filter((r) => r.status === 'pending' || r.status === 'triggered' || r.status === 'missed_recovered');
          const target =
            (remIntent.targetQuery
              ? all.find((r) => r.title.toLowerCase().includes(remIntent.targetQuery!.toLowerCase()))
              : all[0]) || all[0];
          if (!target) {
            const msg = `No active reminder found to snooze.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'automation', action: 'snooze_reminder', status: 'failed', summary: msg });
          } else {
            const newIso = new Date(Date.now() + mins * 60_000).toISOString();
            const updated = db.updateReminder(target.id, {
              dueAt: newIso,
              nextRunAt: newIso,
              status: 'pending',
              snoozeCount: (target.snoozeCount || 0) + 1,
            });
            const msg = `Snoozed reminder "${target.title}" for ${mins} minute(s) until ${new Date(newIso).toLocaleTimeString()}.`;
            replySegments.push(msg);
            traces.push({ step: idx + 1, module: 'automation', action: 'snooze_reminder', status: 'executed', summary: msg, data: updated });
          }
          continue;
        }

        if (remIntent.operation === 'create' && remIntent.title && remIntent.dueAtIso) {
          const activeTask = db.getLatestResumableTask(input.sessionId);
          const created = AutomationEngine.createReminder({
            title: remIntent.title,
            dueAt: remIntent.dueAtIso,
            recurrence: remIntent.recurrence,
            timezone: remIntent.timezone,
            sourceTaskId: activeTask?.id || null,
          });
          const dueDisplay = new Date(created.reminder.dueAt).toLocaleString();
          const msg = created.duplicate
            ? `That reminder already exists: "${created.reminder.title}" scheduled for ${dueDisplay}.`
            : `Your reminder "${created.reminder.title}" has been scheduled for ${dueDisplay}${
                created.reminder.recurrence !== 'none' ? ` (recurring ${created.reminder.recurrence})` : ''
              }.`;
          replySegments.push(msg);
          traces.push({
            step: idx + 1,
            module: 'automation',
            action: 'create_reminder',
            status: 'executed',
            summary: msg,
            data: created.reminder,
          });
          continue;
        }
      }

      // 6b. Predefined safe automation workflows
      const wfCmd = detectWorkflowCommand(clause);
      if (wfCmd.matched && wfCmd.workflowId) {
        handledAnyTool = true;
        const exec = await AutomationEngine.executeWorkflow({
          workflowId: wfCmd.workflowId,
          params: wfCmd.params,
          sessionId: input.sessionId,
        });
        if (exec.pendingConfirmation && !pendingConf) pendingConf = exec.pendingConfirmation;
        replySegments.push(exec.message);
        traces.push({
          step: idx + 1,
          module: 'automation',
          action: `workflow:${wfCmd.workflowId}`,
          status: exec.status,
          summary: exec.message,
          data: exec.data,
        });
        continue;
      }

      // 6c. Extended PC Control & Project Context ("Run it", "Can you open my browser?", "Minimize Chrome", etc.)
      const extPc = NluEngine.parseExtendedPcIntent(clause);
      if (extPc) {
        handledAnyTool = true;
        let targetAction = extPc.action;
        let targetParams = extPc.params || {};
        if (targetAction === 'run_last_project') {
          const sctx = db.getSessionContext(input.sessionId);
          targetAction = 'run_project';
          targetParams = sctx?.activeTopic ? { path: sctx.activeTopic, query: sctx.activeEntities?.[0] || '' } : { query: '' };
        }
        const exec = await PcControlEngine.executeAction({
          action: targetAction as any,
          params: targetParams,
          sessionId: input.sessionId,
        });
        if (exec.pendingConfirmation && !pendingConf) pendingConf = exec.pendingConfirmation;
        if (exec.ok && targetAction === 'file_search' && Array.isArray(exec.data?.results)) {
          db.upsertSessionTaskContext(input.sessionId, {
            lastFileResults: exec.data.results.slice(0, 8),
            lastCommand: clause,
          });
        } else if (exec.ok) {
          db.upsertSessionTaskContext(input.sessionId, { lastCommand: clause });
        }
        if (!exec.ok && exec.status !== 'blocked') {
          DiagnosticsService.recordError({
            category: 'pc_control',
            source: String(targetAction),
            severity: 'warn',
            message: exec.message,
            notifyIfRepeated: false,
          });
        }
        replySegments.push(exec.message);
        traces.push({
          step: idx + 1,
          module: 'pc_control',
          action: String(targetAction),
          status: exec.status,
          summary: exec.message,
          data: exec.data,
        });
        continue;
      }

      // 6c-2. Standard PC Control actions
      const pcIntent = classifySinglePcIntent(clause);
      if (pcIntent.matched && pcIntent.action) {
        handledAnyTool = true;
        const exec = await PcControlEngine.executeAction({
          action: pcIntent.action,
          params: pcIntent.params,
          sessionId: input.sessionId,
        });
        if (exec.pendingConfirmation && !pendingConf) pendingConf = exec.pendingConfirmation;
        if (exec.ok && pcIntent.action === 'file_search' && Array.isArray(exec.data?.results)) {
          db.upsertSessionTaskContext(input.sessionId, {
            lastFileResults: exec.data.results.slice(0, 8),
            lastCommand: clause,
          });
        } else if (exec.ok) {
          db.upsertSessionTaskContext(input.sessionId, { lastCommand: clause });
        }
        replySegments.push(exec.message);
        traces.push({
          step: idx + 1,
          module: 'pc_control',
          action: String(pcIntent.action),
          status: exec.status,
          summary: exec.message,
          data: exec.data,
        });
        continue;
      }

      // 6d. Explicit Live Research command (or second clause in compound command after opening Chrome)
      const resIntent = detectExplicitResearchIntent(clause);
      if (resIntent.isResearch || input.researchMode) {
        handledAnyTool = true;
        const report = await ResearchManager.conductResearch({
          query: resIntent.query,
          mode: input.researchMode || undefined,
          conversationHistory: input.conversationHistory,
          useGeminiGrounding: IntelligenceRouter.hasKeys().gemini,
          simulateFailure: Boolean(input.testOverrides?.simulateWebSearchFailure),
        });
        researchReport = report;
        collectedSources = [...collectedSources, ...report.sources];

        const mappedSearchResults = report.sources
          .filter((s) => Boolean(s.sourceUrl))
          .map((s) => {
            let domain = '';
            try {
              domain = new URL(s.sourceUrl!).hostname;
            } catch {
              domain = '';
            }
            return {
              title: s.sourceName,
              url: s.sourceUrl!,
              domain,
              snippet: report.claims.find((c) => c.supportingSourceIds.includes(s.id))?.claim || '',
            };
          });
        if (mappedSearchResults.length > 0) {
          db.upsertSessionTaskContext(input.sessionId, {
            lastSearchResults: mappedSearchResults,
            lastCommand: `search ${resIntent.query}`,
          });
        }

        let summaryText = report.consensusSummary;
        if (report.ok && IntelligenceRouter.hasKeys().gemini && !input.testOverrides?.simulateGeminiUnavailable) {
          // Synthesize crisp spoken/readable summary strictly grounded in verified report claims
          const synth = await IntelligenceRouter.summarizeWithFreeModel(
            `Research Query (${report.mode}): ${report.query}\nConsensus: ${report.consensusSummary}\nClaims:\n${report.claims
              .map((c) => `- [${c.consensusStatus}] ${c.claim}`)
              .join('\n')}`
          );
          if (synth.ok && synth.summary) {
            summaryText = synth.summary;
          }
        }
        if (report.conflictDetected && report.conflictNotes) {
          summaryText += ` Note: ${report.conflictNotes}`;
        }
        replySegments.push(summaryText);
        traces.push({
          step: idx + 1,
          module: 'research',
          action: `research_${report.mode.toLowerCase()}`,
          status: report.ok ? 'executed' : 'failed',
          summary: summaryText,
          data: report,
        });
        continue;
      }
    }

    if (!handledAnyTool) {
      return { handled: false };
    }

    const finalReply = replySegments.filter(Boolean).join('\n\n') || 'Action processed.';
    TaskHistoryService.record({
      sessionId: input.sessionId,
      userId,
      command: cleanText,
      status: traces.some((t) => t.status === 'failed' || t.status === 'blocked') && !traces.some((t) => t.status === 'executed')
        ? 'failed'
        : traces.some((t) => t.status === 'awaiting_confirmation')
        ? 'paused'
        : 'completed',
      actionsSummary: traces.map((t) => `${t.module}:${t.action}`).join(' -> '),
      resultSummary: finalReply.slice(0, 400),
    });
    const dedupedSources = Array.from(new Map(collectedSources.map((s) => [s.sourceUrl || s.id, s])).values()).slice(0, 6);

    const followUps: string[] = [];
    if (pendingConf?.module === 'email') {
      followUps.push('Yes, send it.', 'Cancel');
    } else if (pendingConf) {
      followUps.push('Confirm', 'Cancel');
    } else if (researchReport?.ok) {
      followUps.push(`Compare sources on ${researchReport.query.slice(0, 32)}`, `Fact check ${researchReport.query.slice(0, 32)}`);
    } else if (traces.some((t) => t.module === 'automation')) {
      followUps.push('Show my pending reminders', 'Run maintenance checklist');
    }

    const hasEmailAuthFailure = traces.some(
      (t) => t.module === 'email' && t.status === 'failed' && /authentication required/i.test(String(t.summary || ''))
    );

    return {
      handled: true,
      reply: finalReply,
      sources: dedupedSources,
      pendingConfirmation: pendingConf,
      emailPreview,
      researchReport,
      toolTraces: traces,
      suggestedFollowUps: followUps,
      routing: {
        activeProvider: researchReport ? 'live_search' : 'knowledge',
        activeProviderName: traces.length > 1
          ? `JARVIS Multi-Tool (${traces.map((t) => t.module).join(' + ')})`
          : researchReport
          ? `Live Research (${researchReport.mode.replace('_', ' ')})`
          : traces[0]?.module === 'email'
          ? 'Gmail Personal Assistant'
          : traces[0]?.module === 'memory'
          ? 'Personal Memory Engine'
          : traces[0]?.module === 'pc_control'
          ? 'PC Control Engine'
          : 'Automation Engine',
        freeOnlyEnforced: true,
        routingMode: 'auto',
        intent: hasEmailAuthFailure ? 'email_auth_required' : traces.map((t) => t.action).join('+'),
        answerDepth: 'basic',
        fallbackUsed: false,
        verificationStatus: researchReport ? researchReport.verificationStatus : 'not_applicable',
        freshness: researchReport ? researchReport.freshness : undefined,
        verifiedAt: researchReport ? researchReport.verifiedAt : undefined,
      },
    };
  }
}

export { WORKFLOW_CATALOG };
