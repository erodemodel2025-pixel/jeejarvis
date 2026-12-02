/**
 * JEE JARVIS 3.0 — ConversationContextEngine
 *
 * Stateful multi-turn email conversation engine backed by SQLite
 * (`email_workflow_sessions`). Enables natural follow-ups across:
 * - Ambiguous contact selection ("1", "first one", "Ramesh S", email address)
 * - Recipient confirmation ("Yes", "No, use ...")
 * - Providing missing email address when no contact matched
 * - Body instruction follow-ups ("Tell him I will submit the project tomorrow.")
 * - Incremental draft revisions & tone changes ("Make it a little more casual")
 * - CC/BCC/Subject edits ("CC mentor@example.com", "Change subject to ...")
 * - Explicit send initiation ("Send it") -> strict confirmation gate ("Yes, send it.")
 * - Draft saving, scheduled delivery, and contact preference saving
 */

import { parseNaturalReminderRequest } from '../automation/automationEngine';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import { MemoryManager } from '../managers/memoryManager';
import type {
  CentralToolTrace,
  EmailComposePreview,
  EmailWorkflowState,
  PendingConfirmationRecord,
  ResolvedContactCandidate,
} from '../types';
import { EmailCompositionEngine } from './emailCompositionEngine';
import { EmailConfirmationManager } from './emailConfirmationManager';
import { computeDraftHash, extractParticipantsFromHeader, GmailService, isValidEmailRecipientList } from './gmailService';
import { RecipientResolutionEngine } from './recipientResolutionEngine';

export interface EmailTurnOutcome {
  handled: boolean;
  reply?: string;
  emailPreview?: EmailComposePreview | null;
  pendingConfirmation?: PendingConfirmationRecord | null;
  traces?: CentralToolTrace[];
  needsGmailAuth?: boolean;
  suggestedFollowUps?: string[];
  intent?: string;
}

function matchCandidateFromFollowUp(
  text: string,
  candidates: ResolvedContactCandidate[]
): ResolvedContactCandidate | null {
  const clean = text.trim();
  const lower = clean.toLowerCase();

  // Direct email match
  const directEmail = extractParticipantsFromHeader(clean)[0]?.email;
  if (directEmail) {
    const byEmail = candidates.find((c) => c.email.toLowerCase() === directEmail);
    if (byEmail) return byEmail;
  }

  // Numeric selection ("1", "option 2", "#3", "first", "second", "third")
  const numMatch = lower.match(/^(?:option\s+|number\s+|#)?(\d)\.?$/i);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    if (idx >= 0 && idx < candidates.length) return candidates[idx];
  }
  const ordinals: Record<string, number> = {
    first: 0,
    'first one': 0,
    '1st': 0,
    second: 1,
    'second one': 1,
    '2nd': 1,
    third: 2,
    'third one': 2,
    '3rd': 2,
    fourth: 3,
    '4th': 3,
    fifth: 4,
    '5th': 4,
  };
  const ordClean = lower.replace(/^(?:the|use|pick|choose|select)\s+/i, '').replace(/[.!]+$/, '').trim();
  if (ordClean in ordinals && ordinals[ordClean] < candidates.length) {
    return candidates[ordinals[ordClean]];
  }

  // Name or username substring match
  const cleanNameQuery = lower.replace(/^(?:use|pick|choose|select|the\s+one\s+named)\s+/i, '').trim();
  if (cleanNameQuery.length >= 2) {
    const exact = candidates.find(
      (c) =>
        c.displayName.toLowerCase() === cleanNameQuery ||
        c.username.toLowerCase() === cleanNameQuery ||
        c.email.toLowerCase() === cleanNameQuery
    );
    if (exact) return exact;
    const partial = candidates.find(
      (c) =>
        c.displayName.toLowerCase().includes(cleanNameQuery) ||
        c.username.toLowerCase().includes(cleanNameQuery)
    );
    if (partial) return partial;
  }

  return null;
}

function isNonEmailOverrideQuestion(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return /\b(ram\s+usage|cpu|battery|storage|open\s+calculator|weather|newton|physics|chemistry|calculus|jee\s+mock|start\s+a\s+jee|emergency\s+stop)\b/i.test(
    lower
  );
}

export class ConversationContextEngine {
  static getState(sessionId: string, userId: string): EmailWorkflowState | null {
    return getJarvisDatabase().getEmailWorkflowSession(sessionId, userId);
  }

  static saveRecentListedMessages(
    sessionId: string,
    userId: string,
    messages: EmailWorkflowState['lastListedMessages']
  ): void {
    const db = getJarvisDatabase();
    const existing = db.getEmailWorkflowSession(sessionId, userId);
    db.upsertEmailWorkflowSession({
      sessionId,
      userId,
      stage: existing?.stage || 'idle',
      mode: existing?.mode || 'compose',
      recipientQuery: existing?.recipientQuery || null,
      candidates: existing?.candidates || [],
      selectedRecipient: existing?.selectedRecipient || null,
      cc: existing?.cc || null,
      bcc: existing?.bcc || null,
      instruction: existing?.instruction || null,
      style: existing?.style || null,
      draft: existing?.draft || null,
      sourceEmail: existing?.sourceEmail || null,
      lastListedMessages: messages || [],
      confirmationToken: existing?.confirmationToken || null,
      draftHash: existing?.draftHash || null,
    });
  }

  static async handleActiveWorkflowFollowUp(params: {
    userText: string;
    sessionId: string;
    userId: string;
    gmailAccessToken?: string | null;
    gmailUserEmail?: string | null;
    senderName?: string | null;
    stepNum?: number;
  }): Promise<EmailTurnOutcome> {
    const db = getJarvisDatabase();
    const state = db.getEmailWorkflowSession(params.sessionId, params.userId);
    if (!state || state.stage === 'idle') {
      return { handled: false };
    }

    const clean = params.userText.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    const lower = clean.toLowerCase();
    const step = params.stepNum || 1;

    // Never hijack unrelated queries (e.g. physics questions or PC commands)
    if (isNonEmailOverrideQuestion(clean)) {
      return { handled: false };
    }

    // Cancel / discard active email workflow
    if (/^(?:cancel|no,?\s*cancel|discard(?:\s+draft)?|abort|never\s*mind|stop\s+email|forget\s+the\s+email)[.!]*$/i.test(lower)) {
      if (state.confirmationToken) {
        EmailConfirmationManager.invalidateStaleConfirmationForEdit({
          token: state.confirmationToken,
          sessionId: params.sessionId,
          userId: params.userId,
          reason: 'User cancelled email workflow',
        });
      }
      db.clearEmailWorkflowSession(params.sessionId);
      return {
        handled: true,
        reply: 'Cancelled that email draft. Let me know if you want to write a different one.',
        intent: 'email_workflow_cancelled',
        traces: [{ step, module: 'email', action: 'cancel_email_workflow', status: 'executed', summary: 'Cancelled active email draft' }],
      };
    }

    // Optional contact-preference remembering after recipient is selected
    if (
      state.selectedRecipient &&
      /^(?:yes,?\s*)?(?:remember|save)\s+(?:this\s+contact|their\s+email|his\s+email|her\s+email|.+?'?s\s+email)\b/i.test(lower)
    ) {
      const rec = state.selectedRecipient;
      const saved = MemoryManager.saveMemory(
        `contact_${rec.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        `${rec.displayName} <${rec.email}>`,
        'contact',
        ['email_contact'],
        params.userId
      );
      return {
        handled: true,
        reply: `Remembered ${saved.factValue} for future emails.`,
        emailPreview: state.draft || null,
        intent: 'email_contact_remembered',
        traces: [{ step, module: 'memory', action: 'save_contact_preference', status: 'executed', summary: saved.factValue }],
      };
    }

    // STAGE 1: User choosing among multiple ambiguous contacts
    if (state.stage === 'awaiting_recipient_choice') {
      const matched = matchCandidateFromFollowUp(clean, state.candidates);
      if (!matched) {
        // Also allow user to enter a completely new direct email address
        const direct = extractParticipantsFromHeader(clean)[0];
        if (direct && isValidEmailRecipientList(direct.email).valid) {
          return this.advanceWithSelectedRecipient({
            state,
            recipient: direct,
            senderName: params.senderName,
            gmailUserEmail: params.gmailUserEmail,
            step,
          });
        }
        return {
          handled: true,
          reply: `Please pick one of the contacts below by number, name, or email address (or say "Cancel"):\n${RecipientResolutionEngine.formatCandidateList(state.candidates)}`,
          intent: 'email_recipient_clarification',
          traces: [{ step, module: 'email', action: 'clarify_recipient', status: 'awaiting_confirmation', summary: 'Waiting for recipient selection' }],
        };
      }

      return this.advanceWithSelectedRecipient({
        state,
        recipient: { displayName: matched.displayName, email: matched.email },
        senderName: params.senderName,
        gmailUserEmail: params.gmailUserEmail,
        step,
      });
    }

    // STAGE 2: Single match confirmation ("I found Ramesh Kumar. Is this the correct recipient?")
    if (state.stage === 'awaiting_recipient_confirm' && state.selectedRecipient) {
      if (/^(?:yes|yeah|yep|correct|that'?s\s+(?:right|him|her|the\s+one)|use\s+(?:that|this)(?:\s+one)?|confirm)[.!]*$/i.test(lower)) {
        return this.advanceWithSelectedRecipient({
          state,
          recipient: state.selectedRecipient,
          senderName: params.senderName,
          gmailUserEmail: params.gmailUserEmail,
          step,
        });
      }
      if (/^(?:no|nope|wrong|not\s+that\s+one|someone\s+else)[.!]*$/i.test(lower)) {
        db.upsertEmailWorkflowSession({
          ...state,
          stage: 'awaiting_recipient_address',
          selectedRecipient: null,
        });
        return {
          handled: true,
          reply: 'Got it — please share the exact email address or full name of the person you want to email.',
          intent: 'email_recipient_address_needed',
          traces: [{ step, module: 'email', action: 'request_recipient_address', status: 'awaiting_confirmation', summary: 'Requested alternate recipient' }],
        };
      }
      const direct = extractParticipantsFromHeader(clean)[0];
      if (direct && isValidEmailRecipientList(direct.email).valid) {
        return this.advanceWithSelectedRecipient({
          state,
          recipient: direct,
          senderName: params.senderName,
          gmailUserEmail: params.gmailUserEmail,
          step,
        });
      }
      // If user went straight into giving the email body instruction ("Tell him I will submit tomorrow") -> treat as implicit confirmation of the single match and draft!
      if (clean.split(/\s+/).length >= 4 && !/\b(send\s+an?\s+email\s+to|search|inbox|unread)\b/i.test(lower)) {
        return this.advanceWithSelectedRecipient({
          state: { ...state, instruction: clean },
          recipient: state.selectedRecipient,
          senderName: params.senderName,
          gmailUserEmail: params.gmailUserEmail,
          step,
        });
      }
    }

    // STAGE 3: Waiting for missing email address after zero matches
    if (state.stage === 'awaiting_recipient_address') {
      const direct = extractParticipantsFromHeader(clean)[0];
      if (direct && isValidEmailRecipientList(direct.email).valid) {
        return this.advanceWithSelectedRecipient({
          state,
          recipient: direct,
          senderName: params.senderName,
          gmailUserEmail: params.gmailUserEmail,
          step,
        });
      }
      if (!/\b(read|inbox|unread|list|search)\b/i.test(lower) && clean.length <= 80 && !clean.includes('?')) {
        if (!params.gmailAccessToken) {
          return {
            handled: true,
            needsGmailAuth: true,
            reply: 'Please sign in with Google below or enter a valid email address (for example, `name@example.com`).',
            intent: 'email_auth_required',
          };
        }
        const reResolved = await RecipientResolutionEngine.resolveRecipient({
          query: clean,
          token: params.gmailAccessToken,
          userId: params.userId,
          selfEmail: params.gmailUserEmail,
        });
        if (reResolved.status === 'single_match' && reResolved.selected) {
          return this.advanceWithSelectedRecipient({
            state,
            recipient: reResolved.selected,
            senderName: params.senderName,
            gmailUserEmail: params.gmailUserEmail,
            step,
          });
        }
        if (reResolved.status === 'ambiguous') {
          db.upsertEmailWorkflowSession({
            ...state,
            stage: 'awaiting_recipient_choice',
            candidates: reResolved.candidates,
          });
          return {
            handled: true,
            reply: `I found ${reResolved.candidates.length} possible contacts. Which one should I use?\n${RecipientResolutionEngine.formatCandidateList(reResolved.candidates)}`,
            intent: 'email_recipient_clarification',
          };
        }
        return {
          handled: true,
          reply: `I still couldn't find "${clean}" in your contacts or email history. Please type the exact email address (e.g. \`person@gmail.com\`).`,
          intent: 'email_recipient_not_found',
        };
      }
    }

    // STAGE 4: Recipient known, waiting for what to write ("Tell him I will submit the project tomorrow")
    if (state.stage === 'awaiting_body_instruction' && state.selectedRecipient) {
      if (/\b(read|inbox|unread|summarize|star|archive|sent\s+status)\b/i.test(lower)) {
        return { handled: false };
      }
      const draft = await EmailCompositionEngine.composeDraft({
        instruction: clean,
        to: state.selectedRecipient.email,
        recipientName: state.selectedRecipient.displayName,
        cc: state.cc || undefined,
        bcc: state.bcc || undefined,
        style: state.style,
        mode: state.mode,
        sourceEmail: state.sourceEmail,
        senderName: params.senderName,
      });

      db.upsertEmailWorkflowSession({
        ...state,
        stage: 'draft_ready',
        instruction: clean,
        style: draft.style || 'professional',
        draft,
        draftHash: draft.draftHash || computeDraftHash(draft),
        confirmationToken: null,
      });

      db.logEmailAudit({
        userId: params.userId,
        sessionId: params.sessionId,
        action: 'compose_draft',
        recipientTo: draft.to,
        subject: draft.subject,
        draftHash: draft.draftHash,
        status: 'drafted',
        detail: `Style: ${draft.style || 'professional'}`,
      });

      return {
        handled: true,
        emailPreview: draft,
        reply: `Understood. I prepared a ${draft.style || 'professional'} email to ${state.selectedRecipient.displayName} (${draft.to}). You can ask me to revise the tone or wording, save it as a draft, or say "Send it" when you're ready.`,
        suggestedFollowUps: ['Send it', 'Make it a little more casual', 'Save as draft'],
        intent: 'email_draft_ready',
        traces: [{ step, module: 'email', action: 'compose_draft', status: 'executed', summary: `Drafted email to ${draft.to}`, data: draft }],
      };
    }

    // STAGE 5 & 6: Draft Ready or Awaiting Final Send Confirmation
    if ((state.stage === 'draft_ready' || state.stage === 'awaiting_send_confirmation') && state.draft) {
      // 5a. Explicit Send Confirmation ("Yes, send it." / "Confirm sending.")
      if (state.stage === 'awaiting_send_confirmation' && state.confirmationToken) {
        if (EmailConfirmationManager.isExplicitSendConfirmation(clean)) {
          const sendOutcome = await EmailConfirmationManager.executeVerifiedSend({
            token: state.confirmationToken,
            sessionId: params.sessionId,
            userId: params.userId,
            gmailAccessToken: params.gmailAccessToken,
          });
          if (sendOutcome.ok) {
            db.clearEmailWorkflowSession(params.sessionId);
            return {
              handled: true,
              reply: sendOutcome.message,
              intent: 'email_sent',
              traces: [{ step, module: 'email', action: 'send_email', status: 'executed', summary: sendOutcome.message, data: sendOutcome }],
            };
          }
          return {
            handled: true,
            needsGmailAuth: sendOutcome.status === 'auth_required',
            emailPreview: sendOutcome.draft || state.draft,
            pendingConfirmation: sendOutcome.pendingRecord || null,
            reply: sendOutcome.message,
            intent: sendOutcome.status === 'auth_required' ? 'email_auth_required' : 'email_send_failed',
            traces: [{ step, module: 'email', action: 'send_email', status: 'failed', summary: sendOutcome.message }],
          };
        }

        // Reject ambiguous approvals strictly!
        if (EmailConfirmationManager.isAmbiguousApprovalPhrase(clean)) {
          const pendingRec = db.getPendingConfirmation(state.confirmationToken);
          db.logEmailAudit({
            userId: params.userId,
            sessionId: params.sessionId,
            action: 'send_blocked_ambiguous',
            recipientTo: state.draft.to,
            subject: state.draft.subject,
            draftHash: state.draftHash,
            confirmationToken: state.confirmationToken,
            status: 'blocked',
            detail: `Ambiguous approval phrase rejected: "${clean}"`,
          });
          return {
            handled: true,
            emailPreview: state.draft,
            pendingConfirmation: pendingRec,
            reply: 'For email safety, I never send on general feedback like "looks good", "okay", or "yes". Please review To, CC, BCC, Subject, and Body above and say "Yes, send it." or "Confirm sending." — or click Confirm Send Email.',
            suggestedFollowUps: ['Yes, send it.', 'Cancel'],
            intent: 'email_confirmation_explicit_required',
          };
        }
      }

      // 5b. User says "Send it" / "Send this email" -> initiate strict final confirmation!
      if (/^(?:send(?:\s+it|\s+this(?:\s+email)?)?|ready\s+to\s+send|ok(?:ay)?,?\s*send\s+it)[.!]*$/i.test(lower)) {
        const toCheck = isValidEmailRecipientList(state.draft.to);
        if (!state.draft.to.trim() || !toCheck.valid) {
          db.upsertEmailWorkflowSession({ ...state, stage: 'awaiting_recipient_address' });
          return {
            handled: true,
            emailPreview: state.draft,
            reply: 'Before I can send this, please provide a valid recipient email address.',
            intent: 'email_recipient_address_needed',
          };
        }
        const conf = EmailConfirmationManager.requestSendConfirmation({
          draft: state.draft,
          sessionId: params.sessionId,
          userId: params.userId,
        });
        const nextDraft: EmailComposePreview = {
          ...state.draft,
          draftHash: conf.params?.draftHash || computeDraftHash(state.draft),
          confirmationToken: conf.token,
          status: 'awaiting_final_confirmation',
        };
        db.upsertEmailWorkflowSession({
          ...state,
          stage: 'awaiting_send_confirmation',
          draft: nextDraft,
          draftHash: nextDraft.draftHash,
          confirmationToken: conf.token,
        });
        return {
          handled: true,
          emailPreview: nextDraft,
          pendingConfirmation: conf,
          reply: `Here is your final email ready for review:\n• To: ${nextDraft.to}\n• CC: ${nextDraft.cc || '(none)'}\n• BCC: ${nextDraft.bcc || '(none)'}\n• Subject: ${nextDraft.subject}\n\nSay "Yes, send it." or "Confirm sending." — or click Confirm Send Email below.`,
          suggestedFollowUps: ['Yes, send it.', 'Cancel'],
          intent: 'email_confirmation_required',
          traces: [{ step, module: 'email', action: 'request_send_confirmation', status: 'awaiting_confirmation', summary: `Awaiting confirmation for ${nextDraft.to}` }],
        };
      }

      // 5c. Save as Gmail draft
      if (/^(?:save(?:\s+(?:it|this))?\s+(?:as\s+(?:a\s+)?)?draft|save\s+draft)[.!]*$/i.test(lower)) {
        if (!params.gmailAccessToken) {
          return {
            handled: true,
            needsGmailAuth: true,
            emailPreview: state.draft,
            reply: 'Click Sign in with Google below so I can save this draft directly to your Gmail Drafts folder.',
            intent: 'email_auth_required',
          };
        }
        const saved = await GmailService.saveDraft(params.gmailAccessToken, state.draft);
        if (!saved.ok) {
          return {
            handled: true,
            needsGmailAuth: saved.status === 401,
            emailPreview: state.draft,
            reply: saved.status === 401 ? 'Your Gmail session expired. Please sign in with Google below and try saving the draft again.' : `Unable to save draft to Gmail: ${saved.error}`,
            intent: saved.status === 401 ? 'email_auth_required' : 'email_draft_failed',
          };
        }
        db.logEmailAudit({
          userId: params.userId,
          sessionId: params.sessionId,
          action: 'draft_saved',
          recipientTo: state.draft.to,
          subject: state.draft.subject,
          draftHash: computeDraftHash(state.draft),
          gmailMessageId: saved.draftId || null,
          status: 'saved',
          detail: 'Saved to Gmail Drafts',
        });
        return {
          handled: true,
          emailPreview: { ...state.draft, draftId: saved.draftId },
          reply: `Saved your draft to Gmail Drafts (Draft ID: ${saved.draftId}). You can keep editing it here or say "Send it" anytime.`,
          intent: 'email_draft_saved',
          traces: [{ step, module: 'email', action: 'save_draft', status: 'executed', summary: `Saved draft ${saved.draftId}` }],
        };
      }

      // 5d. Schedule delivery for active draft ("Schedule it for tomorrow at 9 AM")
      if (/\bschedule\b/i.test(lower)) {
        const remParsed = parseNaturalReminderRequest(`remind me to send email ${clean}`);
        const scheduledIso = remParsed?.dueAtIso || new Date(Date.now() + 3600 * 1000).toISOString();
        const rec = db.createScheduledEmail({
          userId: params.userId,
          userEmail: params.gmailUserEmail || params.userId,
          toList: state.draft.to,
          ccList: state.draft.cc || null,
          bccList: state.draft.bcc || null,
          subject: state.draft.subject,
          body: state.draft.body,
          threadId: state.draft.threadId || null,
          inReplyTo: state.draft.inReplyTo || null,
          scheduledFor: scheduledIso,
        });
        db.logEmailAudit({
          userId: params.userId,
          sessionId: params.sessionId,
          action: 'scheduled',
          recipientTo: state.draft.to,
          subject: state.draft.subject,
          draftHash: computeDraftHash(state.draft),
          status: 'scheduled',
          detail: `Scheduled for ${rec.scheduledFor}`,
        });
        db.clearEmailWorkflowSession(params.sessionId);
        return {
          handled: true,
          emailPreview: { ...state.draft, scheduledFor: rec.scheduledFor, status: 'scheduled' },
          reply: `Scheduled your email to ${state.draft.to} ("${state.draft.subject}") for ${new Date(rec.scheduledFor).toLocaleString()}.`,
          intent: 'email_scheduled',
          traces: [{ step, module: 'email', action: 'schedule_email', status: 'executed', summary: `Scheduled for ${rec.scheduledFor}`, data: rec }],
        };
      }

      // 5e. Edit To / CC / BCC / Subject / Tone / Content cleanly without restarting!
      const ccMatch = clean.match(/^(?:add\s+)?cc\s+(?:to\s+)?([^\s,;<>]+@[^\s,;<>]+(?:\s*,\s*[^\s,;<>]+@[^\s,;<>]+)*)$/i);
      const bccMatch = clean.match(/^(?:add\s+)?bcc\s+(?:to\s+)?([^\s,;<>]+@[^\s,;<>]+(?:\s*,\s*[^\s,;<>]+@[^\s,;<>]+)*)$/i);
      const subjMatch = clean.match(/^(?:change|set|update)\s+(?:the\s+)?subject\s+(?:to\s+)?["']?(.+?)["']?$/i);
      const isRevision =
        Boolean(ccMatch || bccMatch || subjMatch) ||
        /\b(make\s+it|more\s+(?:casual|formal|friendly|concise|short|detailed|polite|professional|persuasive|apologetic)|shorter|longer|rewrite|revise|tone|add\s+(?:that|a\s+line)|change\s+(?:the\s+)?(?:tone|body|opening|closing)|sound\s+more)\b/i.test(
          lower
        );

      if (isRevision) {
        if (state.confirmationToken) {
          EmailConfirmationManager.invalidateStaleConfirmationForEdit({
            token: state.confirmationToken,
            sessionId: params.sessionId,
            userId: params.userId,
            reason: `Draft revised: ${clean.slice(0, 80)}`,
          });
        }

        let updatedDraft: EmailComposePreview = { ...state.draft };
        if (ccMatch?.[1]) {
          updatedDraft.cc = [updatedDraft.cc, ccMatch[1].trim()].filter(Boolean).join(', ');
        } else if (bccMatch?.[1]) {
          updatedDraft.bcc = [updatedDraft.bcc, bccMatch[1].trim()].filter(Boolean).join(', ');
        } else if (subjMatch?.[1]) {
          updatedDraft.subject = subjMatch[1].trim();
        } else {
          updatedDraft = await EmailCompositionEngine.reviseDraft({
            currentDraft: state.draft,
            revisionInstruction: clean,
            senderName: params.senderName,
          });
        }
        updatedDraft.draftHash = computeDraftHash(updatedDraft);
        updatedDraft.confirmationToken = null;
        updatedDraft.status = 'draft_preview';

        db.upsertEmailWorkflowSession({
          ...state,
          stage: 'draft_ready',
          style: updatedDraft.style || state.style,
          draft: updatedDraft,
          draftHash: updatedDraft.draftHash,
          confirmationToken: null,
        });

        db.logEmailAudit({
          userId: params.userId,
          sessionId: params.sessionId,
          action: 'revise_draft',
          recipientTo: updatedDraft.to,
          subject: updatedDraft.subject,
          draftHash: updatedDraft.draftHash,
          status: 'revised',
          detail: clean.slice(0, 120),
        });

        return {
          handled: true,
          emailPreview: updatedDraft,
          reply: `Updated the draft${updatedDraft.style ? ` (${updatedDraft.style} tone)` : ''}. Review the revised preview below — you can tweak it further or say "Send it" when ready.`,
          suggestedFollowUps: ['Send it', 'Save as draft', 'Make it shorter'],
          intent: 'email_draft_revised',
          traces: [{ step, module: 'email', action: 'revise_draft', status: 'executed', summary: 'Revised draft without restarting', data: updatedDraft }],
        };
      }
    }

    return { handled: false };
  }

  private static async advanceWithSelectedRecipient(params: {
    state: EmailWorkflowState;
    recipient: { displayName: string; email: string };
    senderName?: string | null;
    gmailUserEmail?: string | null;
    step: number;
  }): Promise<EmailTurnOutcome> {
    const db = getJarvisDatabase();
    const { state, recipient, step } = params;

    if (state.instruction && state.instruction.trim()) {
      const draft = await EmailCompositionEngine.composeDraft({
        instruction: state.instruction,
        to: recipient.email,
        recipientName: recipient.displayName,
        cc: state.cc || undefined,
        bcc: state.bcc || undefined,
        style: state.style,
        mode: state.mode,
        sourceEmail: state.sourceEmail,
        senderName: params.senderName,
      });

      db.upsertEmailWorkflowSession({
        ...state,
        stage: 'draft_ready',
        selectedRecipient: recipient,
        draft,
        draftHash: draft.draftHash || computeDraftHash(draft),
        confirmationToken: null,
      });

      return {
        handled: true,
        emailPreview: draft,
        reply: `I prepared your ${draft.style || 'professional'} email to ${recipient.displayName} (${recipient.email}). Review the preview below — say "Send it" when ready, or ask me to adjust the tone or details.`,
        suggestedFollowUps: ['Send it', 'Make it a little more casual', 'Save as draft'],
        intent: 'email_draft_ready',
        traces: [{ step, module: 'email', action: 'compose_draft', status: 'executed', summary: `Drafted email to ${recipient.email}`, data: draft }],
      };
    }

    db.upsertEmailWorkflowSession({
      ...state,
      stage: 'awaiting_body_instruction',
      selectedRecipient: recipient,
      candidates: [],
      draft: null,
      confirmationToken: null,
    });

    const firstName = recipient.displayName && !recipient.displayName.includes('@') ? recipient.displayName : recipient.email;
    return {
      handled: true,
      reply: `Using **${firstName}** (${recipient.email}). What would you like to tell them?`,
      intent: 'email_awaiting_instruction',
      traces: [{ step, module: 'email', action: 'recipient_selected', status: 'executed', summary: `Selected ${recipient.email}` }],
    };
  }
}
