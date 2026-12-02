/**
 * JEE JARVIS 3.0 — EmailConfirmationManager
 *
 * Enforces strict pre-send verification & reliability guarantees:
 * 1. Binds confirmation token to exact SHA-256 draftHash (To, CC, BCC, Subject, Body, Mode, Thread).
 * 2. Rejects ambiguous phrases ("looks good", "okay", "nice", "yes") as send authorization.
 * 3. Automatically invalidates pending tokens if To, CC, BCC, Subject, or Body changes.
 * 4. Prevents duplicate sends via single-use confirmation lock + in-flight mutex + SQLite sent-hash deduplication.
 * 5. Records comprehensive audit logs in SQLite email_audit_logs.
 */

import { getJarvisDatabase } from '../db/jarvisDatabase';
import type { EmailComposePreview, PendingConfirmationRecord } from '../types';
import { computeDraftHash, GmailService, isValidEmailRecipientList } from './gmailService';

const inFlightSendTokens = new Set<string>();

export class EmailConfirmationManager {
  static isExplicitSendConfirmation(text: string): boolean {
    const clean = (text || '').trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    return /^(?:yes,?\s*send\s*(?:it|this(?:\s+email)?)?|confirm\s+sending(?:\s+(?:it|this(?:\s+email)?))?|send\s+(?:this|the)\s+email\s+now|send\s+it\s+now|i\s+confirm\s+sending(?:\s+(?:it|this(?:\s+email)?))?)[.!]*$/i.test(
      clean
    );
  }

  static isAmbiguousApprovalPhrase(text: string): boolean {
    const clean = (text || '').trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    return /^(?:looks\s+good|sounds\s+good|good|nice|ok(?:ay)?|fine|yes|yep|yeah|confirm|approve|go\s+ahead|proceed|alright|great|cool)[.!]*$/i.test(
      clean
    );
  }

  static requestSendConfirmation(params: {
    draft: EmailComposePreview;
    sessionId: string;
    userId: string;
  }): PendingConfirmationRecord {
    const db = getJarvisDatabase();
    const draftHash = computeDraftHash(params.draft);
    const enrichedDraft: EmailComposePreview = {
      ...params.draft,
      draftHash,
      status: 'awaiting_final_confirmation',
    };

    // Expire/reject any older pending email confirmation in this session before issuing a fresh one
    const prev = db.getLatestPendingConfirmationForSession(params.sessionId);
    if (prev && prev.module === 'email' && prev.action === 'send_email') {
      db.resolvePendingConfirmation(prev.token, 'rejected');
    }

    const ccLine = enrichedDraft.cc?.trim() ? `CC: ${enrichedDraft.cc}` : 'CC: (none)';
    const bccLine = enrichedDraft.bcc?.trim() ? `BCC: ${enrichedDraft.bcc}` : 'BCC: (none)';

    const conf = db.createPendingConfirmation({
      module: 'email',
      action: 'send_email',
      title: `Confirm Sending Email to ${enrichedDraft.to}`,
      description: `To: ${enrichedDraft.to}\n${ccLine}\n${bccLine}\nSubject: ${enrichedDraft.subject}\n\nSay "Yes, send it." or "Confirm sending." or click Confirm Send Email.`,
      params: { draft: enrichedDraft, draftHash },
      sessionId: params.sessionId,
    });

    db.logEmailAudit({
      userId: params.userId,
      sessionId: params.sessionId,
      action: 'confirmation_requested',
      recipientTo: enrichedDraft.to,
      subject: enrichedDraft.subject,
      draftHash,
      confirmationToken: conf.token,
      status: 'pending',
      detail: `Mode: ${enrichedDraft.mode}`,
    });

    return conf;
  }

  static invalidateStaleConfirmationForEdit(params: {
    token?: string | null;
    sessionId: string;
    userId: string;
    reason: string;
  }): boolean {
    if (!params.token) return false;
    const db = getJarvisDatabase();
    const record = db.getPendingConfirmation(params.token);
    if (!record || record.status !== 'pending' || record.module !== 'email') return false;
    const closed = db.resolvePendingConfirmation(record.token, 'rejected');
    if (closed) {
      db.logEmailAudit({
        userId: params.userId,
        sessionId: params.sessionId,
        action: 'confirmation_invalidated',
        recipientTo: record.params?.draft?.to || '',
        subject: record.params?.draft?.subject || '',
        draftHash: record.params?.draftHash || null,
        confirmationToken: record.token,
        status: 'invalidated',
        detail: params.reason,
      });
    }
    return closed;
  }

  static async executeVerifiedSend(params: {
    token: string;
    sessionId: string;
    userId: string;
    gmailAccessToken?: string | null;
  }): Promise<{
    ok: boolean;
    status: 'sent' | 'auth_required' | 'duplicate_blocked' | 'invalid_draft' | 'expired_or_missing' | 'send_failed';
    message: string;
    messageId?: string;
    threadId?: string;
    draft?: EmailComposePreview;
    pendingRecord?: PendingConfirmationRecord | null;
  }> {
    const db = getJarvisDatabase();
    const record = db.getPendingConfirmation(params.token);

    if (!record || record.module !== 'email' || record.action !== 'send_email') {
      return {
        ok: false,
        status: 'expired_or_missing',
        message: 'There is no matching pending email confirmation. Please compose or review your draft first.',
      };
    }

    if (record.status !== 'pending') {
      db.logEmailAudit({
        userId: params.userId,
        sessionId: params.sessionId,
        action: 'duplicate_blocked',
        recipientTo: record.params?.draft?.to || '',
        subject: record.params?.draft?.subject || '',
        draftHash: record.params?.draftHash || null,
        confirmationToken: record.token,
        status: 'blocked',
        detail: `Confirmation token already ${record.status}`,
      });
      return {
        ok: false,
        status: record.status === 'approved' ? 'duplicate_blocked' : 'expired_or_missing',
        message:
          record.status === 'approved'
            ? 'This exact email has already been sent — duplicate send prevented.'
            : `This confirmation request is ${record.status}. Please confirm the updated draft again before sending.`,
        draft: record.params?.draft,
      };
    }

    const draft: EmailComposePreview | undefined = record.params?.draft;
    if (!draft) {
      db.resolvePendingConfirmation(record.token, 'rejected');
      return {
        ok: false,
        status: 'invalid_draft',
        message: 'Email draft payload was missing. Please compose the email again.',
      };
    }

    // Verify recipient syntax and non-empty fields strictly before sending
    const toCheck = isValidEmailRecipientList(draft.to);
    const ccCheck = isValidEmailRecipientList(draft.cc);
    const bccCheck = isValidEmailRecipientList(draft.bcc);
    if (!draft.to.trim() || !toCheck.valid || toCheck.list.length === 0 || !ccCheck.valid || !bccCheck.valid) {
      return {
        ok: false,
        status: 'invalid_draft',
        message: 'A valid verified recipient email address is required before sending.',
        draft,
        pendingRecord: record,
      };
    }

    // Verify draft integrity hash matches token payload
    const currentHash = computeDraftHash(draft);
    const boundHash = record.params?.draftHash;
    if (boundHash && currentHash !== boundHash) {
      db.resolvePendingConfirmation(record.token, 'rejected');
      db.logEmailAudit({
        userId: params.userId,
        sessionId: params.sessionId,
        action: 'integrity_mismatch',
        recipientTo: draft.to,
        subject: draft.subject,
        draftHash: currentHash,
        confirmationToken: record.token,
        status: 'blocked',
        detail: 'Draft changed after confirmation token creation',
      });
      return {
        ok: false,
        status: 'expired_or_missing',
        message: 'The email draft changed after confirmation was requested. Please review the updated preview and confirm again.',
        draft,
      };
    }

    if (!params.gmailAccessToken) {
      return {
        ok: false,
        status: 'auth_required',
        message: 'Your Google Gmail session is not active or has expired. Click Sign in with Google below and confirm again.',
        draft,
        pendingRecord: record,
      };
    }

    // In-flight mutex + recent sent-hash idempotency guard against duplicate sends
    if (inFlightSendTokens.has(record.token)) {
      return {
        ok: false,
        status: 'duplicate_blocked',
        message: 'This email is already being sent right now — duplicate send prevented.',
        draft,
      };
    }

    const recentSent = db.hasRecentSentDraftHash(params.userId, currentHash, 120000);
    if (recentSent) {
      db.resolvePendingConfirmation(record.token, 'rejected');
      db.logEmailAudit({
        userId: params.userId,
        sessionId: params.sessionId,
        action: 'duplicate_blocked',
        recipientTo: draft.to,
        subject: draft.subject,
        draftHash: currentHash,
        confirmationToken: record.token,
        gmailMessageId: recentSent.gmailMessageId,
        status: 'blocked',
        detail: 'Identical draft sent within deduplication window',
      });
      return {
        ok: false,
        status: 'duplicate_blocked',
        message: `This exact email to ${draft.to} was already sent${recentSent.gmailMessageId ? ` (Gmail Message ID: ${recentSent.gmailMessageId})` : ''}. Duplicate send prevented.`,
        draft,
      };
    }

    inFlightSendTokens.add(record.token);
    try {
      const sendRes = await GmailService.sendVerifiedMessage(params.gmailAccessToken, draft);
      if (!sendRes.ok) {
        db.logEmailAudit({
          userId: params.userId,
          sessionId: params.sessionId,
          action: 'send_email',
          recipientTo: draft.to,
          subject: draft.subject,
          draftHash: currentHash,
          confirmationToken: record.token,
          status: sendRes.status === 401 ? 'auth_expired' : 'failed',
          detail: sendRes.error || 'Gmail API error',
        });
        return {
          ok: false,
          status: sendRes.status === 401 ? 'auth_required' : 'send_failed',
          message:
            sendRes.status === 401
              ? 'Your Gmail authorization expired. Click Sign in with Google below to reconnect and retry sending.'
              : `Gmail could not send the email: ${sendRes.error || 'Unknown error'}.`,
          draft,
          pendingRecord: record,
        };
      }

      db.resolvePendingConfirmation(record.token, 'approved');
      db.logEmailAudit({
        userId: params.userId,
        sessionId: params.sessionId,
        action: 'send_email',
        recipientTo: draft.to,
        subject: draft.subject,
        draftHash: currentHash,
        confirmationToken: record.token,
        gmailMessageId: sendRes.messageId || null,
        status: 'sent',
        detail: `Delivered via Gmail API (${draft.mode})`,
      });

      return {
        ok: true,
        status: 'sent',
        message: `Email sent to ${draft.to} (Gmail Message ID: ${sendRes.messageId}).`,
        messageId: sendRes.messageId,
        threadId: sendRes.threadId,
        draft: { ...draft, status: 'sent' },
      };
    } finally {
      inFlightSendTokens.delete(record.token);
    }
  }
}
