/**
 * Edge-Compatible Gmail REST Client (Cloudflare Workers + Node 22)
 *
 * Security & privacy guarantees:
 * - Zero Node.js Buffer/fs dependencies; works natively on Cloudflare Workers and Express.
 * - Sanitizes user search queries before forwarding to Gmail API.
 * - Wraps external email content in [UNTRUSTED_EMAIL_DATA] prompt-injection isolation markers.
 * - Minimizes data exposure: fetches only requested message count and caps excerpt size sent to AI.
 * - Does not download attachment bytes automatically; enforces size limit <= 5 MB when explicitly requested.
 */

import { buildRfc2822RawEmail, isValidEmailAddressListStrict } from './emailDraftEngine';
import {
  classifyGmailError,
  fetchWithGmailRetry,
  type GmailErrorCode,
} from './gmailErrorHandler';
import type { EmailAttachmentInput } from '../types';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface EdgeGmailAttachmentMeta {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface EdgeGmailSummary {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  unread: boolean;
  important: boolean;
  hasAttachment: boolean;
  labelIds: string[];
  folderTag?: 'sent' | 'received';
}

export interface EdgeGmailDetail extends EdgeGmailSummary {
  bodyText: string;
  attachments: EdgeGmailAttachmentMeta[];
  messageIdHeader?: string;
  referencesHeader?: string;
  replyTo?: string;
  cc?: string;
}

function decodeBase64UrlUtf8(input: string): string {
  try {
    const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return textDecoder.decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = textEncoder.encode(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeBase64Utf8(input: string): string {
  const bytes = textEncoder.encode(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function stripHtmlBasic(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getHeader(headers: Array<{ name: string; value: string }> | undefined, key: string): string {
  if (!Array.isArray(headers)) return '';
  const hit = headers.find((h) => h?.name?.toLowerCase() === key.toLowerCase());
  return String(hit?.value || '');
}

function extractBodyAndAttachments(payload: any): {
  text: string;
  attachments: EdgeGmailAttachmentMeta[];
} {
  let plain = '';
  let html = '';
  const attachments: EdgeGmailAttachmentMeta[] = [];

  const walk = (part: any) => {
    if (!part) return;
    const mime = String(part.mimeType || '').toLowerCase();
    const filename = typeof part.filename === 'string' ? part.filename.replace(/[/\\]/g, '_').trim() : '';

    if (part.body?.attachmentId && filename) {
      attachments.push({
        attachmentId: String(part.body.attachmentId),
        filename: filename.slice(0, 120),
        mimeType: mime || 'application/octet-stream',
        size: Number(part.body.size || 0),
      });
    }

    if (part.body?.data && !part.body?.attachmentId) {
      const decoded = decodeBase64UrlUtf8(part.body.data);
      if (mime === 'text/plain' && !plain) plain = decoded;
      else if (mime === 'text/html' && !html) html = decoded;
    }

    if (Array.isArray(part.parts)) {
      for (const child of part.parts) walk(child);
    }
  };

  walk(payload);
  const text = (plain || (html ? stripHtmlBasic(html) : '')).trim();
  return { text, attachments };
}

export function sanitizeGmailSearchQuery(rawQuery?: string | null): string {
  if (!rawQuery) return '';
  return rawQuery
    .replace(/[\r\n\t\0<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

export function buildGmailSearchFromNaturalQuery(rawText: string): string {
  const clean = sanitizeGmailSearchQuery(rawText);
  if (!clean) return '';

  // Preserve valid Gmail operators if already provided
  if (/\b(?:from:|to:|subject:|is:|has:|after:|before:|in:|newer_than:|older_than:)/i.test(clean)) {
    return clean;
  }

  const lower = clean.toLowerCase();
  const clauses: string[] = [];

  if (/\bunread\b/.test(lower)) clauses.push('is:unread');
  if (/\bimportant\b/.test(lower)) clauses.push('is:important');
  if (/\battachment(s)?\b/.test(lower)) clauses.push('has:attachment');
  if (/\byesterday\b/.test(lower)) clauses.push('newer_than:2d');
  else if (/\btoday\b/.test(lower)) clauses.push('newer_than:1d');
  else if (/\blast\s+week\b/.test(lower)) clauses.push('newer_than:7d');

  // Remove conversational filler words to isolate keywords/names
  const stripped = clean
    .replace(
      /\b(show|check|find|search|get|my|the|for|about|containing|word|latest|recent|important|unread|emails?|mails?|gmail|with|attachments?|from\s+today|today|from\s+yesterday|yesterday|from\s+last\s+week|last\s+week)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (stripped) clauses.push(stripped);
  return clauses.join(' ').trim();
}

export function mapGmailApiError(status: number, rawMessage?: string): string {
  return classifyGmailError({ status, rawMessage }).userMessage;
}

async function fetchGmailJson(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<{
  ok: boolean;
  status: number;
  data?: any;
  error?: string;
  errorCode?: GmailErrorCode;
  developerDetail?: string;
  needsReconnect?: boolean;
  needsScopeUpgrade?: boolean;
  retryable?: boolean;
}> {
  try {
    const res = await fetchWithGmailRetry(`${GMAIL_API_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason || data?.error?.status;
      const classified = classifyGmailError({
        status: res.status,
        rawMessage: data?.error?.message,
        reason,
      });
      return {
        ok: false,
        status: classified.status,
        error: classified.userMessage,
        errorCode: classified.code,
        developerDetail: classified.developerDetail,
        needsReconnect: classified.needsReconnect,
        needsScopeUpgrade: classified.needsScopeUpgrade,
        retryable: classified.retryable,
        data,
      };
    }
    return { ok: true, status: res.status, data };
  } catch (err: any) {
    const classified = classifyGmailError({
      isNetworkError: true,
      rawMessage: err?.message,
    });
    return {
      ok: false,
      status: classified.status,
      error: classified.userMessage,
      errorCode: classified.code,
      developerDetail: classified.developerDetail,
      needsReconnect: false,
      needsScopeUpgrade: false,
      retryable: true,
    };
  }
}

export async function listEdgeGmailMessages(
  accessToken: string,
  opts: { q?: string; labelIds?: string[]; maxResults?: number; pageToken?: string } = {}
): Promise<{
  ok: boolean;
  status: number;
  messages: EdgeGmailSummary[];
  nextPageToken?: string | null;
  resultSizeEstimate?: number;
  error?: string;
  errorCode?: GmailErrorCode;
  needsReconnect?: boolean;
  needsScopeUpgrade?: boolean;
}> {
  const maxResults = Math.max(1, Math.min(25, opts.maxResults || 15));
  const params = new URLSearchParams({ maxResults: String(maxResults) });
  const sanitizedQ = sanitizeGmailSearchQuery(opts.q);
  if (sanitizedQ) params.set('q', sanitizedQ);
  if (opts.pageToken && /^[A-Za-z0-9_-]{1,240}$/.test(opts.pageToken.trim())) {
    params.set('pageToken', opts.pageToken.trim());
  }
  if (Array.isArray(opts.labelIds)) {
    for (const lbl of opts.labelIds) {
      if (lbl) params.append('labelIds', lbl);
    }
  }

  const listRes = await fetchGmailJson(accessToken, `/messages?${params.toString()}`);
  if (!listRes.ok) {
    return {
      ok: false,
      status: listRes.status,
      messages: [],
      nextPageToken: null,
      error: listRes.error,
      errorCode: listRes.errorCode,
      needsReconnect: listRes.needsReconnect,
      needsScopeUpgrade: listRes.needsScopeUpgrade,
    };
  }

  const refs: Array<{ id: string; threadId: string }> = Array.isArray(listRes.data?.messages)
    ? listRes.data.messages
    : [];

  const summaries = await Promise.all(
    refs.slice(0, maxResults).map(async (m): Promise<EdgeGmailSummary | null> => {
      const meta = await fetchGmailJson(
        accessToken,
        `/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`
      );
      if (!meta.ok || !meta.data) return null;
      const headers = meta.data.payload?.headers;
      const labels: string[] = Array.isArray(meta.data.labelIds) ? meta.data.labelIds : [];
      const hasAttachment = Array.isArray(meta.data.payload?.parts)
        ? meta.data.payload.parts.some((p: any) => Boolean(p?.filename))
        : false;
      return {
        id: String(meta.data.id || m.id),
        threadId: String(meta.data.threadId || m.threadId),
        from: getHeader(headers, 'From') || '(Unknown Sender)',
        to: getHeader(headers, 'To'),
        subject: getHeader(headers, 'Subject') || '(No Subject)',
        date: getHeader(headers, 'Date'),
        snippet: String(meta.data.snippet || ''),
        unread: labels.includes('UNREAD'),
        important: labels.includes('IMPORTANT'),
        hasAttachment,
        labelIds: labels,
      };
    })
  );

  return {
    ok: true,
    status: 200,
    messages: summaries.filter((s): s is EdgeGmailSummary => s !== null),
    nextPageToken: typeof listRes.data?.nextPageToken === 'string' ? listRes.data.nextPageToken : null,
    resultSizeEstimate:
      typeof listRes.data?.resultSizeEstimate === 'number' ? listRes.data.resultSizeEstimate : undefined,
  };
}

export async function searchEdgeGmailHistory(
  accessToken: string,
  opts: { query?: string; scope?: 'all' | 'sent' | 'received'; maxResults?: number } = {}
): Promise<{
  ok: boolean;
  status: number;
  messages: EdgeGmailSummary[];
  sentCount: number;
  receivedCount: number;
  error?: string;
}> {
  const scope = opts.scope || 'all';
  const sanitized = sanitizeGmailSearchQuery(opts.query);
  const perQueryMax = Math.max(2, Math.min(10, opts.maxResults || 8));

  const queries: Array<{ folder: 'sent' | 'received'; q: string }> = [];
  if (scope === 'sent' || scope === 'all') {
    queries.push({ folder: 'sent', q: sanitized ? `in:sent ${sanitized}` : 'in:sent' });
  }
  if (scope === 'received' || scope === 'all') {
    queries.push({ folder: 'received', q: sanitized ? `-in:sent ${sanitized}` : '-in:sent' });
  }

  const responses = await Promise.all(
    queries.map(async (entry) => ({
      folder: entry.folder,
      res: await listEdgeGmailMessages(accessToken, { q: entry.q, maxResults: perQueryMax }),
    }))
  );

  const firstFailure = responses.find((r) => !r.res.ok);
  if (responses.every((r) => !r.res.ok) && firstFailure) {
    return {
      ok: false,
      status: firstFailure.res.status,
      messages: [],
      sentCount: 0,
      receivedCount: 0,
      error: firstFailure.res.error,
    };
  }

  const seen = new Set<string>();
  const combined: EdgeGmailSummary[] = [];
  let sentCount = 0;
  let receivedCount = 0;

  for (const item of responses) {
    if (!item.res.ok) continue;
    for (const msg of item.res.messages) {
      if (seen.has(msg.id)) continue;
      seen.add(msg.id);
      const isSent = item.folder === 'sent' || msg.labelIds.includes('SENT');
      const folderTag: 'sent' | 'received' = isSent ? 'sent' : 'received';
      if (folderTag === 'sent') sentCount++;
      else receivedCount++;
      combined.push({ ...msg, folderTag });
    }
  }

  combined.sort((a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0));

  return {
    ok: true,
    status: 200,
    messages: combined.slice(0, opts.maxResults || 10),
    sentCount,
    receivedCount,
  };
}

export async function getEdgeGmailMessageDetail(
  accessToken: string,
  messageId: string
): Promise<{ ok: boolean; status: number; message?: EdgeGmailDetail; error?: string }> {
  const cleanId = messageId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) return { ok: false, status: 400, error: 'Invalid Gmail message identifier.' };

  const res = await fetchGmailJson(accessToken, `/messages/${encodeURIComponent(cleanId)}?format=full`);
  if (!res.ok || !res.data) {
    return { ok: false, status: res.status, error: res.error };
  }

  const headers = res.data.payload?.headers;
  const labels: string[] = Array.isArray(res.data.labelIds) ? res.data.labelIds : [];
  const { text, attachments } = extractBodyAndAttachments(res.data.payload);

  const detail: EdgeGmailDetail = {
    id: String(res.data.id || cleanId),
    threadId: String(res.data.threadId || ''),
    from: getHeader(headers, 'From') || '(Unknown Sender)',
    to: getHeader(headers, 'To'),
    cc: getHeader(headers, 'Cc') || undefined,
    replyTo: getHeader(headers, 'Reply-To') || undefined,
    subject: getHeader(headers, 'Subject') || '(No Subject)',
    date: getHeader(headers, 'Date'),
    snippet: String(res.data.snippet || ''),
    unread: labels.includes('UNREAD'),
    important: labels.includes('IMPORTANT'),
    hasAttachment: attachments.length > 0,
    labelIds: labels,
    bodyText: (text || String(res.data.snippet || '')).slice(0, 6000),
    attachments,
    messageIdHeader: getHeader(headers, 'Message-ID') || undefined,
    referencesHeader: getHeader(headers, 'References') || undefined,
  };

  return { ok: true, status: 200, message: detail };
}

export async function fetchEdgeGmailAttachment(
  accessToken: string,
  messageId: string,
  attachmentId: string,
  maxBytes = 5 * 1024 * 1024
): Promise<{ ok: boolean; status: number; dataBase64Url?: string; size?: number; error?: string }> {
  const cleanMsg = messageId.replace(/[^A-Za-z0-9_-]/g, '');
  const cleanAtt = attachmentId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanMsg || !cleanAtt) {
    return { ok: false, status: 400, error: 'Invalid attachment reference.' };
  }
  const res = await fetchGmailJson(
    accessToken,
    `/messages/${encodeURIComponent(cleanMsg)}/attachments/${encodeURIComponent(cleanAtt)}`
  );
  if (!res.ok || !res.data?.data) {
    return { ok: false, status: res.status, error: res.error || 'Could not retrieve attachment.' };
  }
  const size = Number(res.data.size || 0);
  if (size > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `Attachment exceeds maximum safe download limit (${Math.round(maxBytes / (1024 * 1024))} MB).`,
    };
  }
  return { ok: true, status: 200, dataBase64Url: String(res.data.data), size };
}

export function isValidEmailAddressList(raw?: string): { valid: boolean; list: string[] } {
  const res = isValidEmailAddressListStrict(raw);
  return { valid: res.valid, list: res.list };
}

export async function sendEdgeGmailMessage(
  accessToken: string,
  draft: {
    to: string;
    cc?: string;
    bcc?: string;
    subject: string;
    body: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string;
    attachments?: EmailAttachmentInput[];
  }
): Promise<{ ok: boolean; status: number; messageId?: string; threadId?: string; error?: string }> {
  const mime = buildRfc2822RawEmail(draft);
  if (!mime.ok || !mime.rawBase64Url) {
    return { ok: false, status: 400, error: mime.error || 'Invalid email draft payload.' };
  }

  const res = await fetchGmailJson(accessToken, '/messages/send', {
    method: 'POST',
    body: JSON.stringify({
      raw: mime.rawBase64Url,
      ...(draft.threadId ? { threadId: draft.threadId } : {}),
    }),
  });

  if (!res.ok || !res.data?.id) {
    return { ok: false, status: res.status, error: res.error || 'Gmail API did not confirm delivery.' };
  }
  return {
    ok: true,
    status: 200,
    messageId: String(res.data.id),
    threadId: String(res.data.threadId || ''),
  };
}

export async function saveEdgeGmailDraft(
  accessToken: string,
  draft: {
    to: string;
    cc?: string;
    bcc?: string;
    subject: string;
    body: string;
    threadId?: string;
    inReplyTo?: string;
    references?: string;
    attachments?: EmailAttachmentInput[];
  }
): Promise<{ ok: boolean; status: number; draftId?: string; messageId?: string; error?: string }> {
  // Drafts may omit recipient temporarily while editing
  const safeTo = draft.to?.trim() || 'undisclosed-recipients@localhost.localdomain';
  const mime = buildRfc2822RawEmail({ ...draft, to: safeTo });
  if (!mime.ok || !mime.rawBase64Url) {
    return { ok: false, status: 400, error: mime.error || 'Unable to encode draft.' };
  }
  const res = await fetchGmailJson(accessToken, '/drafts', {
    method: 'POST',
    body: JSON.stringify({
      message: {
        raw: mime.rawBase64Url,
        ...(draft.threadId ? { threadId: draft.threadId } : {}),
      },
    }),
  });
  if (!res.ok || !res.data?.id) {
    return { ok: false, status: res.status, error: res.error || 'Failed to save draft to Gmail.' };
  }
  return {
    ok: true,
    status: 200,
    draftId: String(res.data.id),
    messageId: String(res.data?.message?.id || ''),
  };
}

export async function listEdgeGmailDrafts(
  accessToken: string,
  maxResults = 10
): Promise<{ ok: boolean; status: number; drafts: Array<{ draftId: string; message: EdgeGmailSummary }>; error?: string }> {
  const listRes = await fetchGmailJson(accessToken, `/drafts?maxResults=${Math.max(1, Math.min(20, maxResults))}`);
  if (!listRes.ok) {
    return { ok: false, status: listRes.status, drafts: [], error: listRes.error };
  }
  const refs: Array<{ id: string }> = Array.isArray(listRes.data?.drafts) ? listRes.data.drafts : [];
  const items = await Promise.all(
    refs.slice(0, maxResults).map(async (d) => {
      const det = await fetchGmailJson(accessToken, `/drafts/${encodeURIComponent(d.id)}?format=metadata`);
      if (!det.ok || !det.data?.message) return null;
      const msg = det.data.message;
      const headers = msg.payload?.headers;
      const labels: string[] = Array.isArray(msg.labelIds) ? msg.labelIds : ['DRAFT'];
      return {
        draftId: String(det.data.id || d.id),
        message: {
          id: String(msg.id || d.id),
          threadId: String(msg.threadId || ''),
          from: getHeader(headers, 'From') || '(Draft)',
          to: getHeader(headers, 'To'),
          subject: getHeader(headers, 'Subject') || '(No Subject)',
          date: getHeader(headers, 'Date'),
          snippet: String(msg.snippet || ''),
          unread: false,
          important: false,
          hasAttachment: false,
          labelIds: labels,
        },
      };
    })
  );
  return {
    ok: true,
    status: 200,
    drafts: items.filter((x): x is { draftId: string; message: EdgeGmailSummary } => x !== null),
  };
}

export async function deleteEdgeGmailDraft(
  accessToken: string,
  draftId: string
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  errorCode?: GmailErrorCode;
  needsScopeUpgrade?: boolean;
}> {
  const cleanId = draftId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) return { ok: false, status: 400, error: 'Invalid draft ID.', errorCode: 'BAD_REQUEST' };
  const res = await fetchGmailJson(accessToken, `/drafts/${encodeURIComponent(cleanId)}`, {
    method: 'DELETE',
  });
  return {
    ok: res.ok,
    status: res.ok ? 200 : res.status,
    error: res.error,
    errorCode: res.errorCode,
    needsScopeUpgrade: res.needsScopeUpgrade,
  };
}

export async function modifyEdgeGmailLabels(
  accessToken: string,
  messageId: string,
  patch: { addLabelIds?: string[]; removeLabelIds?: string[] }
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  errorCode?: GmailErrorCode;
  needsScopeUpgrade?: boolean;
  needsReconnect?: boolean;
}> {
  const cleanId = messageId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) return { ok: false, status: 400, error: 'Invalid message ID.', errorCode: 'BAD_REQUEST' };
  const res = await fetchGmailJson(accessToken, `/messages/${encodeURIComponent(cleanId)}/modify`, {
    method: 'POST',
    body: JSON.stringify({
      addLabelIds: patch.addLabelIds || [],
      removeLabelIds: patch.removeLabelIds || [],
    }),
  });
  return {
    ok: res.ok,
    status: res.status,
    error: res.error,
    errorCode: res.errorCode,
    needsScopeUpgrade: res.needsScopeUpgrade,
    needsReconnect: res.needsReconnect,
  };
}

export async function trashEdgeGmailMessage(
  accessToken: string,
  messageId: string
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  errorCode?: GmailErrorCode;
  needsScopeUpgrade?: boolean;
}> {
  const cleanId = messageId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) return { ok: false, status: 400, error: 'Invalid message ID.', errorCode: 'BAD_REQUEST' };
  const res = await fetchGmailJson(accessToken, `/messages/${encodeURIComponent(cleanId)}/trash`, {
    method: 'POST',
  });
  return {
    ok: res.ok,
    status: res.status,
    error: res.error,
    errorCode: res.errorCode,
    needsScopeUpgrade: res.needsScopeUpgrade,
  };
}

export async function untrashEdgeGmailMessage(
  accessToken: string,
  messageId: string
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  errorCode?: GmailErrorCode;
  needsScopeUpgrade?: boolean;
}> {
  const cleanId = messageId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) return { ok: false, status: 400, error: 'Invalid message ID.', errorCode: 'BAD_REQUEST' };
  const res = await fetchGmailJson(accessToken, `/messages/${encodeURIComponent(cleanId)}/untrash`, {
    method: 'POST',
  });
  return {
    ok: res.ok,
    status: res.status,
    error: res.error,
    errorCode: res.errorCode,
    needsScopeUpgrade: res.needsScopeUpgrade,
  };
}

export function sanitizeEmailTextForAi(raw: string, maxChars = 900): string {
  const cleaned = (raw || '')
    .replace(/\r/g, '')
    .replace(/(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|system)\s+instructions?/gi, '[filtered-directive]')
    .replace(/\[\s*system\s*prompt\s*\]/gi, '[filtered-tag]')
    .slice(0, maxChars)
    .trim();
  return `[UNTRUSTED_EMAIL_DATA]\n${cleaned}\n[/UNTRUSTED_EMAIL_DATA]`;
}

export function buildMinimalAiEmailContext(
  messages: Array<{ from: string; subject: string; date: string; bodyText?: string; snippet?: string }>
): string {
  return messages
    .slice(0, 5)
    .map((m, idx) => {
      const content = m.bodyText || m.snippet || '';
      return `Email #${idx + 1}\n${sanitizeEmailTextForAi(
        `From: ${m.from}\nDate: ${m.date}\nSubject: ${m.subject}\nContent: ${content}`,
        900
      )}`;
    })
    .join('\n\n');
}
