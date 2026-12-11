/**
 * Shared, runtime-agnostic Gmail natural-language intent parser.
 * Zero Node.js or database imports so it executes identically on Cloudflare Workers and Node/Express.
 */

export type GmailIntentType =
  | 'connect'
  | 'list'
  | 'search_history'
  | 'read_latest'
  | 'read_index'
  | 'summarize_unread'
  | 'summarize_thread'
  | 'summarize_latest'
  | 'compose'
  | 'send'
  | 'reply'
  | 'reply_all'
  | 'forward'
  | 'schedule'
  | 'star'
  | 'unstar'
  | 'archive'
  | 'trash'
  | 'mark_read'
  | 'mark_unread'
  | 'sent_status';

export interface ParsedEmailIntent {
  type: GmailIntentType;
  to?: string;
  recipientQuery?: string;
  cc?: string;
  bcc?: string;
  subjectHint?: string;
  instruction?: string;
  style?: string;
  tone?: 'formal' | 'polite' | 'friendly' | 'short' | 'academic' | 'professional';
  query?: string;
  historyScope?: 'all' | 'sent' | 'received';
  index?: number;
  scheduleAtText?: string;
  scheduledAtText?: string;
}

export function parseGmailNluIntent(text: string): ParsedEmailIntent | null {
  const clean = text.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
  const lower = clean.toLowerCase();

  const explicitEmailContext = /\b(e-?mails?|gmail|inbox|mails?|thread)\b/i.test(lower);
  const hasEmailWord = /\b(e-?mails?|gmail|inbox|mails?|thread|messages?)\b/i.test(lower);
  const hasImplicitCompose =
    /^(?:please\s+)?(?:tell|write\s+to|message)\s+(?:my\s+(?:teacher|physics\s+teacher|chemistry\s+teacher|maths\s+teacher|professor|mentor|sir|madam)|[A-Z][a-z]+)\b.*\b(assignment|submit|extension|meeting|project|tomorrow|one\s+more\s+day)\b/i.test(
      clean
    );
  const hasStarArchiveReadVerb =
    /\b(star|unstar|archive|trash|delete|mark\s+(?:as\s+)?(?:read|unread)|reply\s+all|forward)\b.*\b(e-?mail|mail|message|it|that|#?\d|first|second|third|latest)\b/i.test(
      lower
    );

  // Guard against hijacking non-email queries (e.g. "Newton's second law", "messages in knowledge base")
  if (!explicitEmailContext && !hasImplicitCompose && !hasStarArchiveReadVerb) {
    return null;
  }
  if (!hasEmailWord && !hasImplicitCompose && !hasStarArchiveReadVerb) {
    return null;
  }

  if (/\b(connect|sign\s*in|login|link|authenticate|authorize)\b.*\b(e-?mails?|gmail)\b/i.test(lower)) {
    return { type: 'connect' };
  }

  // Sent message status tracking
  if (
    /\b(did\s+(?:my|the)\s+(?:last\s+)?e-?mail\s+send|sent[- ](?:message|email)\s+status|check\s+sent\s+(?:e-?mail|status)|track\s+(?:my\s+)?sent|show\s+(?:my\s+)?sent\s+(?:e-?mails?|mails?|history)|emails?\s+i\s+sent)\b/i.test(
      lower
    )
  ) {
    const targetM = clean.match(/\bto\s+([A-Za-z0-9@._ -]{2,40})$/i);
    return { type: 'sent_status', query: targetM?.[1]?.trim() };
  }

  const idxMatch = lower.match(/(?:#|number\s+|email\s+|message\s+)(\d)\b|\b(first|second|third|latest|last)\b/i);
  const parsedIndex = idxMatch?.[1]
    ? Number(idxMatch[1]) - 1
    : idxMatch?.[2]
    ? ({ first: 0, second: 1, third: 2, latest: 0, last: 0 } as Record<string, number>)[idxMatch[2].toLowerCase()] ?? 0
    : 0;

  if (/\b(delete|trash|remove)\b.*\b(e-?mail|mail|message|it|that)\b/i.test(lower)) {
    return { type: 'trash', index: parsedIndex };
  }
  if (/\bunstar\b/i.test(lower)) return { type: 'unstar', index: parsedIndex };
  if (/\bstar\b/i.test(lower)) return { type: 'star', index: parsedIndex };
  if (/\barchive\b/i.test(lower)) return { type: 'archive', index: parsedIndex };
  if (/\bmark\b.*\bunread\b/i.test(lower)) return { type: 'mark_unread', index: parsedIndex };
  if (/\bmark\b.*\bread\b/i.test(lower)) return { type: 'mark_read', index: parsedIndex };

  // Summarize unread / latest / thread
  if (/\b(summarize|summary|digest)\b.*\b(unread)\b/i.test(lower)) {
    return { type: 'summarize_unread' };
  }
  if (/\b(summarize|summary|digest)\b.*\b(latest|recent|new|last)\b/i.test(lower)) {
    return { type: 'summarize_latest' };
  }
  if (/\b(summarize|summary|recap)\b.*\b(thread|conversation|e-?mail|mails?|inbox)\b/i.test(lower)) {
    const aboutM = clean.match(/\b(?:with|from|about|on)\s+(.+?)[?.!]*$/i);
    return { type: 'summarize_thread', query: aboutM?.[1]?.trim(), index: parsedIndex };
  }

  // Attachment / today / important filters
  if (/\bwith\s+attachments?\b|\bhas\s+attachments?\b/i.test(lower)) {
    const extraM = clean.match(/\b(?:about|from|for|containing)\s+["']?(.+?)["']?[.?!]*$/i);
    return {
      type: 'search_history',
      historyScope: 'all',
      query: extraM?.[1] ? `has:attachment ${extraM[1].trim()}` : 'has:attachment',
    };
  }
  if (/\b(from\s+today|today'?s)\b.*\b(e-?mails?|mails?|inbox)\b|\b(e-?mails?|mails?)\b.*\b(from\s+today|today)\b/i.test(lower)) {
    return {
      type: 'search_history',
      historyScope: 'received',
      query: 'newer_than:1d',
    };
  }
  if (/\bimportant\b.*\bunread\b|\bunread\b.*\bimportant\b/i.test(lower)) {
    return { type: 'list', query: 'is:important is:unread' };
  }

  // Search sent & received mail history explicitly
  if (
    /\b(search|find|look\s+for|check|do\s+i\s+have)\b.*\b(sent|received|inbox|history|e-?mails?|mails?|gmail)\b/i.test(lower) &&
    !/\b(send|compose|write|draft|reply|forward|schedule)\b/i.test(lower)
  ) {
    let historyScope: 'all' | 'sent' | 'received' = 'all';
    if (/\bsent\b/i.test(lower) && !/\breceived\b/i.test(lower)) historyScope = 'sent';
    else if (/\breceived\b/i.test(lower) && !/\bsent\b/i.test(lower)) historyScope = 'received';

    const containsM = clean.match(/\b(?:containing|with)\s+(?:the\s+word\s+)?["']?(.+?)["']?[.?!]*$/i);
    const qM = containsM || clean.match(/\b(?:for|about|from|to|matching|named)\s+["']?(.+?)["']?[.?!]*$/i);
    return {
      type: 'search_history',
      historyScope,
      query: qM?.[1]?.trim() || '',
    };
  }

  // Read by index ("read email #2", "open the second email")
  if (/\b(read|open|show)\b.*\b(e-?mail|message|mail)\b/i.test(lower) && idxMatch && !/\b(latest|last)\b/i.test(lower)) {
    return { type: 'read_index', index: parsedIndex };
  }

  // Read / list messages
  if (
    /\b(read|show|check|open|get|latest|recent|new|unread|list|received|any)\b.*\b(e-?mails?|gmail|inbox|messages?|mails?)\b/i.test(lower) &&
    !/\b(send|compose|write|draft|reply|forward|schedule|star|archive|mark|delete|trash)\b/i.test(lower)
  ) {
    const fromM = clean.match(/\bfrom\s+([^\s,]+@[^\s,]+|[A-Za-z0-9 ._-]{2,36})/i);
    if (/\bunread\b/i.test(lower)) {
      return { type: 'list', query: 'is:unread' };
    }
    if (fromM?.[1] && !/^(today|yesterday)$/i.test(fromM[1].trim())) {
      return { type: 'search_history', historyScope: 'received', query: fromM[1].trim() };
    }
    return { type: /\b(latest|last|newest)\b/i.test(lower) ? 'read_latest' : 'list' };
  }

  // Reply-all / Reply
  if (/\breply[\s-]all\b/i.test(lower)) {
    const instrM = clean.match(/\b(?:saying|that|with)\s+(.+)$/i);
    return { type: 'reply_all', instruction: instrM?.[1]?.trim() || clean, index: parsedIndex };
  }
  if (/\breply\b/i.test(lower)) {
    const toM = clean.match(/\breply\s+to\s+([A-Za-z0-9@._ '+-]{2,40}?)(?:\s+(?:saying|that|about|with|'s)\b|$)/i);
    const instrM = clean.match(/\b(?:saying|that|with)\s+(.+)$/i);
    return {
      type: 'reply',
      recipientQuery: toM?.[1]?.replace(/'s(?:\s+last)?(?:\s+email)?$/i, '').trim(),
      instruction: instrM?.[1]?.trim() || clean,
      index: parsedIndex,
    };
  }

  // Forward (explicit forwarding action ONLY — NEVER match "looking forward to"!)
  const isLookingForwardPhrase = /\blooking\s+forward\s+to\b/i.test(lower);
  const isExplicitForwardCommand =
    !isLookingForwardPhrase &&
    (/^(?:please\s+)?forward\b/i.test(lower) ||
      /\bforward\s+(?:this|that|the|last|latest|first|second|third|it|an?\s+e-?mail|e-?mail|mail|message)\b/i.test(
        lower
      ));
  if (isExplicitForwardCommand) {
    const toM = clean.match(/\bto\s+([^\s,;<>]+@[^\s,;<>]+|[A-Za-z0-9 ._-]{2,40}?)(?:\s+(?:saying|with|that)\b|[.?!]*$)/i);
    const instrM = clean.match(/\b(?:saying|with|note)\s+(.+)$/i);
    const rawTarget = toM?.[1]?.trim();
    const isDirectEmail = rawTarget && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawTarget);
    return {
      type: 'forward',
      to: isDirectEmail ? rawTarget : undefined,
      recipientQuery: !isDirectEmail ? rawTarget : undefined,
      instruction: instrM?.[1]?.trim() || 'Forwarding this email for your reference.',
      index: parsedIndex,
    };
  }

  // Schedule email
  if (/\bschedule\b.*\b(e-?mails?|mails?)\b/i.test(lower)) {
    const toM = clean.match(/\bto\s+([^\s,;<>]+@[^\s,;<>]+|[A-Za-z0-9 ._-]{2,40}?)(?:\s+(?:for|at|on|saying|about|that)\b|$)/i);
    const rawTarget = toM?.[1]?.trim();
    const isDirectEmail = rawTarget && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawTarget);
    const schedM = clean.match(/\b((?:tomorrow|today)\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|in\s+\d+\s+(?:minutes?|hours?))\b/i);
    return {
      type: 'schedule',
      to: isDirectEmail ? rawTarget : undefined,
      recipientQuery: !isDirectEmail ? rawTarget : undefined,
      instruction: clean,
      scheduleAtText: schedM?.[1]?.trim(),
      scheduledAtText: schedM?.[1]?.trim(),
    };
  }

  // Tone detection
  let tone: ParsedEmailIntent['tone'];
  if (/\bformal\b/i.test(lower)) tone = 'formal';
  else if (/\bpolite\b/i.test(lower)) tone = 'polite';
  else if (/\bfriendly|casual\b/i.test(lower)) tone = 'friendly';
  else if (/\bshort|concise|brief\b/i.test(lower)) tone = 'short';
  else if (/\bacademic|teacher|professor\b/i.test(lower)) tone = 'academic';

  // Compose / Send / Draft / Mail
  if (/\b(send|compose|write|draft|mail|e-?mail)\b/i.test(lower) || hasImplicitCompose) {
    const ccM = clean.match(/\bcc\s+([^\s,;<>]+@[^\s,;<>]+)/i);
    const bccM = clean.match(/\bbcc\s+([^\s,;<>]+@[^\s,;<>]+)/i);
    const subjM = clean.match(/\bsubject\s*(?:is|:|=)?\s*["']?([^"'\n]+?)["']?(?:\s+(?:about|saying|and\s+(?:message|body)|message\s*:?|body\s*:?)\b|$)/i);

    let rawTarget: string | undefined;
    let extractedInstruction: string | undefined;

    const toPattern = clean.match(
      /\b(?:send(?:\s+(?:an?|this))?\s+(?:e-?mail|mail)?\s+to|compose(?:\s+(?:an?|this))?\s+(?:e-?mail|mail)?\s+to|write(?:\s+(?:an?|this))?\s+(?:e-?mail|mail)?\s+to|draft(?:\s+(?:an?|this))?\s+(?:e-?mail|mail)?\s+to|e-?mail\s+to|mail\s+to|e-?mail|mail|tell)\s+(?:to\s+)?(the\s+person\s+who\s+(?:contacted|emailed|mailed)\s+me(?:\s+(?:yesterday|today|last\s+week|recently))?|my\s+[A-Za-z ]{2,28}|[^\s,;<>]+@[^\s,;<>]+|[A-Za-z][A-Za-z0-9._ -]{1,36}?)(?=\s+(?:saying|that|about|asking|for|to\s+(?:tell|ask|let)|with|regarding|on\s+subject|subject)\b|[.?!]*$)/i
    );

    if (toPattern?.[1]) {
      rawTarget = toPattern[1].trim().replace(/[.?!,]+$/, '');
      const afterTarget = clean.slice((toPattern.index || 0) + toPattern[0].length).trim();
      const bodyClean = afterTarget
        .replace(/^(?:with\s+(?:the\s+)?|on\s+(?:the\s+)?|regarding\s+(?:the\s+)?)?subject\s*(?:is|:|=)?\s*["']?[^"'\n]+?["']?(?=\s+(?:and\s+)?(?:saying|about|body|message|that|asking)\b|$)/i, '')
        .replace(/^(?:and\s+)?(?:saying|that|about|regarding|with|for|body|message)\s*:?\s*/i, '')
        .trim();
      if (bodyClean.length >= 3) {
        extractedInstruction = bodyClean;
      }
    } else {
      const directEmailM = clean.match(/\bto\s+([^\s,;<>]+@[^\s,;<>]+)/i);
      if (directEmailM?.[1]) rawTarget = directEmailM[1].trim();
    }

    if (!rawTarget && hasImplicitCompose) {
      const imp = clean.match(/^(?:please\s+)?(?:tell|write\s+to|message)\s+(my\s+[a-z ]{2,28}?)\s+((?:i|we|that)\b.+)$/i);
      if (imp) {
        rawTarget = imp[1].trim();
        extractedInstruction = imp[2].replace(/^that\s+/i, '').trim();
      }
    }

    const isDirectEmail = Boolean(rawTarget && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawTarget));
    if (rawTarget && !extractedInstruction) {
      const trailingInstr = clean.match(/\b(?:saying|asking|message\s*:|body\s*:)\s+(.+)$/i);
      if (trailingInstr?.[1]) extractedInstruction = trailingInstr[1].trim();
    }

    return {
      type: 'compose',
      to: isDirectEmail ? rawTarget : undefined,
      recipientQuery: !isDirectEmail ? rawTarget : undefined,
      cc: ccM?.[1],
      bcc: bccM?.[1],
      subjectHint: subjM?.[1]?.trim(),
      instruction: extractedInstruction ?? (rawTarget ? undefined : clean),
      tone,
      style: tone,
    };
  }

  return null;
}

export type EmailWorkspaceWindowAction =
  | { type: 'open'; tab?: 'compose' | 'inbox' | 'sent' | 'drafts' }
  | { type: 'close' }
  | { type: 'minimize' }
  | { type: 'maximize' }
  | { type: 'restore' }
  | { type: 'dock_left' }
  | { type: 'dock_right' }
  | { type: 'smaller' }
  | { type: 'larger' }
  | { type: 'reset_layout' };

export function parseEmailWorkspaceCommand(text: string): EmailWorkspaceWindowAction | null {
  const clean = text.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').toLowerCase();
  if (!/\b(e-?mail|gmail|mail)\b.*\b(window|widget|workspace|panel|composer)\b|\bopen\s+(?:the\s+|my\s+)?(?:e-?mail\s+workspace|e-?mail\s+widget|gmail\s+workspace|email\s+composer)\b/i.test(clean)) {
    if (/^(?:open|show)\s+(?:the\s+|my\s+)?(?:e-?mails?|gmail|inbox)\s*(?:window|workspace|widget)?[.!]*$/i.test(clean)) {
      return { type: 'open', tab: /\bsent\b/.test(clean) ? 'sent' : /\bdraft/.test(clean) ? 'drafts' : 'inbox' };
    }
    return null;
  }

  if (/\b(close|hide|dismiss)\b/.test(clean)) return { type: 'close' };
  if (/\bminimize|collapse|shrink\s+to\s+dock\b/.test(clean)) return { type: 'minimize' };
  if (/\bmaximize|full\s*screen|expand\b/.test(clean)) return { type: 'maximize' };
  if (/\brestore|unmaximize\b/.test(clean)) return { type: 'restore' };
  if (/\breset\b/.test(clean)) return { type: 'reset_layout' };
  if (/\b(?:move|dock|snap)\b.*\bright\b/.test(clean)) return { type: 'dock_right' };
  if (/\b(?:move|dock|snap)\b.*\bleft\b/.test(clean)) return { type: 'dock_left' };
  if (/\b(smaller|narrower|shrink|compact)\b/.test(clean)) return { type: 'smaller' };
  if (/\b(larger|bigger|wider|increase)\b/.test(clean)) return { type: 'larger' };
  if (/\b(open|show|bring\s+up)\b/.test(clean)) {
    const tab = /\bcompose|write\b/.test(clean)
      ? 'compose'
      : /\bsent\b/.test(clean)
      ? 'sent'
      : /\bdraft/.test(clean)
      ? 'drafts'
      : 'inbox';
    return { type: 'open', tab };
  }
  return null;
}
