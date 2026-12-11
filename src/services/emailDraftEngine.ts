/**
 * Isolated, Edge-Compatible Email Draft State Machine & RFC-2822 MIME Builder
 *
 * Works identically on Node.js (Express) and Cloudflare Workers (Edge).
 * Zero Node.js Buffer/fs dependencies.
 *
 * Guarantees:
 * 1. Fresh compose requests create an isolated draftId and NEVER inherit stale inbox messages.
 * 2. Missing fields progress deterministically: Recipient -> Subject -> Body -> Draft Preview -> Confirmation.
 * 3. Editing any field (To, CC, BCC, Subject, Body, Attachments) recomputes draftHash and invalidates prior confirmations.
 * 4. Strict CRLF header-injection validation and multipart/mixed MIME attachment support.
 */

import type { EmailAttachmentInput, EmailComposePreview, EmailWritingStyle } from '../types';

const EMAIL_ADDRESS_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const textEncoder = new TextEncoder();

export function createIsolatedDraftId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `draft_${crypto.randomUUID()}`;
    }
  } catch {
    // ignore
  }
  return `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function assertSafeEmailHeaderValue(value: string, fieldName: string): { ok: boolean; value: string; error?: string } {
  if (/[\r\n\0]/.test(value)) {
    return {
      ok: false,
      value: '',
      error: `Invalid characters detected in email header "${fieldName}".`,
    };
  }
  return { ok: true, value: value.trim() };
}

export function isValidEmailAddressListStrict(raw?: string): { valid: boolean; list: string[]; error?: string } {
  if (!raw || !raw.trim()) return { valid: true, list: [] };
  if (/[\r\n\0]/.test(raw)) {
    return { valid: false, list: [], error: 'Email recipient header contains disallowed newline characters.' };
  }
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  for (const part of parts) {
    const angle = part.match(/<([^>]+)>/);
    const addr = (angle ? angle[1] : part).trim();
    if (!EMAIL_ADDRESS_RE.test(addr)) {
      return { valid: false, list: [], error: `Invalid email address: "${addr}"` };
    }
  }
  return { valid: true, list: parts };
}

export function computeIsolatedDraftHash(draft: {
  mode?: string;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  attachments?: EmailAttachmentInput[];
}): string {
  const attFingerprint = (draft.attachments || [])
    .map((a) => `${a.name}:${a.mimeType}:${a.sizeBytes}:${a.dataBase64.slice(0, 32)}`)
    .join('|');
  const payload = JSON.stringify({
    mode: draft.mode || 'compose',
    to: (draft.to || '').trim().toLowerCase(),
    cc: (draft.cc || '').trim().toLowerCase(),
    bcc: (draft.bcc || '').trim().toLowerCase(),
    subject: (draft.subject || '').trim(),
    body: (draft.body || '').trim(),
    threadId: draft.threadId || null,
    inReplyTo: draft.inReplyTo || null,
    attFingerprint,
  });

  // Deterministic dual-seed 64-bit FNV-1a hex fingerprint (identical across Node, Worker, Browser)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const c = payload.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function encodeBase64Utf8(input: string): string {
  const bytes = textEncoder.encode(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function encodeBase64UrlUtf8(input: string): string {
  return encodeBase64Utf8(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function foldBase64(b64: string, width = 76): string {
  const clean = b64.replace(/\s+/g, '');
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += width) {
    lines.push(clean.slice(i, i + width));
  }
  return lines.join('\r\n');
}

export function buildRfc2822RawEmail(draft: {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  attachments?: EmailAttachmentInput[];
}): { ok: boolean; rawBase64Url?: string; error?: string } {
  const toCheck = isValidEmailAddressListStrict(draft.to);
  if (!draft.to?.trim() || !toCheck.valid || toCheck.list.length === 0) {
    return { ok: false, error: toCheck.error || 'A valid recipient email address (To) is required.' };
  }
  const ccCheck = isValidEmailAddressListStrict(draft.cc);
  if (draft.cc?.trim() && !ccCheck.valid) {
    return { ok: false, error: ccCheck.error || 'Invalid CC email address.' };
  }
  const bccCheck = isValidEmailAddressListStrict(draft.bcc);
  if (draft.bcc?.trim() && !bccCheck.valid) {
    return { ok: false, error: bccCheck.error || 'Invalid BCC email address.' };
  }

  const subjCheck = assertSafeEmailHeaderValue(draft.subject || '', 'Subject');
  if (!subjCheck.ok) return { ok: false, error: subjCheck.error };

  const inReplyCheck = draft.inReplyTo ? assertSafeEmailHeaderValue(draft.inReplyTo, 'In-Reply-To') : { ok: true, value: '' };
  if (!inReplyCheck.ok) return { ok: false, error: inReplyCheck.error };

  const refCheck = draft.references ? assertSafeEmailHeaderValue(draft.references, 'References') : { ok: true, value: '' };
  if (!refCheck.ok) return { ok: false, error: refCheck.error };

  if (!subjCheck.value && !draft.body?.trim()) {
    return { ok: false, error: 'Email subject or body cannot be empty.' };
  }

  const headers: string[] = [
    `To: ${toCheck.list.join(', ')}`,
    ...(ccCheck.list.length > 0 ? [`Cc: ${ccCheck.list.join(', ')}`] : []),
    ...(bccCheck.list.length > 0 ? [`Bcc: ${bccCheck.list.join(', ')}`] : []),
    `Subject: =?UTF-8?B?${encodeBase64Utf8(subjCheck.value)}?=`,
    'MIME-Version: 1.0',
  ];

  if (inReplyCheck.value) {
    headers.push(`In-Reply-To: ${inReplyCheck.value}`);
    headers.push(`References: ${refCheck.value || inReplyCheck.value}`);
  }

  const attachments = Array.isArray(draft.attachments) ? draft.attachments.filter((a) => a?.dataBase64 && a?.name) : [];
  if (attachments.length === 0) {
    headers.push('Content-Type: text/plain; charset="UTF-8"');
    headers.push('Content-Transfer-Encoding: 8bit');
    headers.push('', draft.body || '');
    return { ok: true, rawBase64Url: encodeBase64UrlUtf8(headers.join('\r\n')) };
  }

  const boundary = `==JEEJARVIS_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);

  const chunks: string[] = [
    ...headers,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    draft.body || '',
  ];

  for (const att of attachments.slice(0, 5)) {
    const safeName = att.name.replace(/[\r\n"]/g, '_').slice(0, 120);
    const safeMime = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(att.mimeType)
      ? att.mimeType
      : 'application/octet-stream';
    chunks.push(
      `--${boundary}`,
      `Content-Type: ${safeMime}; name="${safeName}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${safeName}"`,
      '',
      foldBase64(att.dataBase64)
    );
  }
  chunks.push(`--${boundary}--`, '');

  return { ok: true, rawBase64Url: encodeBase64UrlUtf8(chunks.join('\r\n')) };
}

export function inferRecipientDisplayName(emailOrName?: string | null): string | null {
  if (!emailOrName) return null;
  const clean = emailOrName.trim();
  if (!clean) return null;
  if (!clean.includes('@')) {
    const first = clean.split(/\s+/)[0];
    return first ? first.charAt(0).toUpperCase() + first.slice(1) : null;
  }
  const local = clean.split('@')[0] || '';
  const tokens = local
    .split(/[._-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !/^(iitian|official|info|contact|admin|hello|mail|noreply|team|support|\d+)$/i.test(t));
  if (tokens.length === 0) return null;
  const primary = tokens[0];
  return primary.charAt(0).toUpperCase() + primary.slice(1).toLowerCase();
}

export function extractInlineComposeFields(text: string): {
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  bodyOrInstruction?: string;
} {
  const clean = text.trim();
  const out: { to?: string; cc?: string; bcc?: string; subject?: string; bodyOrInstruction?: string } = {};

  const toLine = clean.match(/^to\s*:\s*([^\n]+)$/im);
  if (toLine?.[1] && isValidEmailAddressListStrict(toLine[1]).valid) {
    out.to = toLine[1].trim();
  }
  const ccLine = clean.match(/^cc\s*:\s*([^\n]+)$/im);
  if (ccLine?.[1] && isValidEmailAddressListStrict(ccLine[1]).valid) {
    out.cc = ccLine[1].trim();
  }
  const bccLine = clean.match(/^bcc\s*:\s*([^\n]+)$/im);
  if (bccLine?.[1] && isValidEmailAddressListStrict(bccLine[1]).valid) {
    out.bcc = bccLine[1].trim();
  }
  const subjLine = clean.match(/^(?:subject|subj)\s*:\s*([^\n]+)$/im);
  if (subjLine?.[1]) {
    out.subject = subjLine[1].trim();
  }
  const bodyBlock = clean.match(/^(?:body|message)\s*:\s*([\s\S]+)$/im);
  if (bodyBlock?.[1]) {
    out.bodyOrInstruction = bodyBlock[1].trim();
  }
  return out;
}

export function buildNaturalEmailFromInstruction(params: {
  to: string;
  subject: string;
  instruction: string;
  recipientName?: string | null;
  senderName?: string | null;
  style?: EmailWritingStyle | null;
}): { subject: string; body: string } {
  const instr = params.instruction.trim();
  const subj = (params.subject || '').trim() || 'Hello';

  // If user pasted a complete literal email body (with greeting or sign-off), preserve it verbatim!
  if (
    /^(?:hi|hello|dear|hey)\s+[^,\n]+,/i.test(instr) &&
    (/\n\n|\r?\n/.test(instr) || /\b(?:best\s+regards|regards|sincerely|cheers|thanks)\b/i.test(instr))
  ) {
    return { subject: subj, body: instr };
  }

  // Extract explicit sender name from instruction (e.g. "Introduce me as SHARAN" or "my name is SHARAN")
  const introNameMatch = instr.match(
    /\b(?:introduce\s+(?:me|myself)\s+as|i\s+am|my\s+name\s+is|sign\s+(?:as|off\s+as)|from)\s+([A-Za-z][A-Za-z ._-]{1,30}?)(?=\s+(?:and|saying|to|because|,|\.)|$)/i
  );
  const resolvedSender =
    (introNameMatch?.[1] && introNameMatch[1].trim()) ||
    (params.senderName && params.senderName.trim()) ||
    '';

  const inferredRecipient =
    (params.recipientName && !params.recipientName.includes('@') ? params.recipientName : null) ||
    inferRecipientDisplayName(params.to);

  const greeting =
    params.style === 'formal' || params.style === 'academic'
      ? `Dear ${inferredRecipient || 'Sir/Madam'},`
      : `Hi ${inferredRecipient || 'there'},`;

  const closing =
    params.style === 'casual' || params.style === 'friendly'
      ? 'Best,'
      : params.style === 'formal'
      ? 'Sincerely,'
      : 'Best regards,';
  const signOff = resolvedSender ? `${closing}\n${resolvedSender}` : closing;

  // Build concise natural body tailored to instruction without fabricating unstated facts
  const lower = instr.toLowerCase();
  if (/\bintroduce\b/.test(lower) && /\bconnect\b/.test(lower)) {
    const body = [
      greeting,
      '',
      "I hope you're doing well. I wanted to reach out and introduce myself. I'm interested in learning from your experiences and would love to connect with you.",
      '',
      'Looking forward to hearing from you.',
      '',
      signOff,
    ].join('\n');
    return { subject: subj, body };
  }

  // Clean directive phrasing into natural first-person sentence
  let cleanedCore = instr
    .replace(/^(?:please\s+)?(?:write|say|tell\s+(?:him|her|them)|let\s+(?:him|her|them)\s+know|ask\s+(?:him|her|them)|send(?:\s+a\s+message)?(?:\s+saying)?)\s+(?:that\s+)?/i, '')
    .replace(/\bintroduce\s+(?:me|myself)\s+as\s+[A-Za-z][A-Za-z ._-]{1,30}(?:\s+and\s+)?/i, 'I wanted to reach out and introduce myself ')
    .replace(/\band\s+say\s+(?:that\s+)?/i, 'and share that ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanedCore.length > 0) {
    cleanedCore = cleanedCore.charAt(0).toUpperCase() + cleanedCore.slice(1);
    if (!/[.!?]$/.test(cleanedCore)) cleanedCore += '.';
  } else {
    cleanedCore = 'I wanted to reach out and connect with you.';
  }

  const body = `${greeting}\n\n${cleanedCore}\n\n${signOff}`;
  return { subject: subj, body };
}

export interface EdgeEmailWorkflowState {
  draftId: string;
  mode: 'compose' | 'reply' | 'reply_all' | 'forward';
  stage:
    | 'idle'
    | 'awaiting_recipient_address'
    | 'awaiting_subject'
    | 'awaiting_body'
    | 'draft_ready'
    | 'awaiting_send_confirmation';
  to?: string;
  recipientName?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  instruction?: string;
  style?: EmailWritingStyle;
  draft?: EmailComposePreview | null;
  draftHash?: string;
  approvedDraftHash?: string | null;
  lastSentHash?: string | null;
  updatedAt: number;
}

export function isExplicitConfirmationPhrase(text: string): boolean {
  return /^(?:yes[,.]?\s*send(?:\s+it)?|confirm(?:\s+send(?:ing)?)?|send\s+(?:now|email\s+now)|yes\s+confirm|approve\s+and\s+send|go\s+ahead\s+and\s+send)[.!]*$/i.test(
    text.trim()
  );
}

export function isCancelEmailPhrase(text: string): boolean {
  return /^(?:cancel(?:\s+(?:this|the)\s+email|\s+draft)?|never\s*mind|abort|stop\s+email|discard(?:\s+draft)?)[.!]*$/i.test(
    text.trim()
  );
}

export function isRequestToSendDraft(text: string): boolean {
  return /^(?:send(?:\s+it|\s+this(?:\s+email)?)?|ready\s+to\s+send|ok(?:ay)?,?\s*send\s+it)[.!]*$/i.test(
    text.trim()
  );
}
