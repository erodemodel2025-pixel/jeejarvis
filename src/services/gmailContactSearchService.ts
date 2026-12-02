/**
 * JEE JARVIS 3.0 — GmailContactSearchService
 *
 * Searches across ALL verified user-authorized sources:
 * 1. User-approved contact preferences in SQLite memory (category: 'contact')
 * 2. Google Contacts & Other Contacts via Google People API (when scope granted)
 * 3. Gmail Sent History (in:sent) AND Received Mail History (-in:sent)
 * 4. Contextual clues ("physics teacher", "person who contacted me yesterday")
 *
 * Security:
 * - Never persists OAuth access tokens to disk or SQLite.
 * - Never invents unverified email addresses.
 * - Explicitly surfaces 401/expired authentication errors instead of masking them as "no contacts".
 */

import { MemoryManager } from '../managers/memoryManager';
import type { ResolvedContactCandidate } from '../types';
import { extractParticipantsFromHeader, GmailService } from './gmailService';

const PEOPLE_API_BASE = 'https://people.googleapis.com/v1';

interface RawCandidateAccumulator {
  email: string;
  displayNames: Map<string, number>;
  sources: Set<ResolvedContactCandidate['sources'][number]>;
  matchReasons: Set<string>;
  lastInteractionDate: string | null;
  lastInteractionTs: number;
  lastSubject: string | null;
  interactionCount: number;
  orgHints: string[];
}

function addCandidate(
  map: Map<string, RawCandidateAccumulator>,
  emailRaw: string,
  displayNameRaw: string,
  source: ResolvedContactCandidate['sources'][number],
  reason: string,
  meta?: { date?: string; subject?: string; orgHint?: string }
) {
  const email = (emailRaw || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return;
  const local = email.split('@')[0];
  if (/^(?:noreply|no-reply|donotreply|mailer-daemon|notifications?)$/i.test(local)) {
    return;
  }

  let acc = map.get(email);
  if (!acc) {
    acc = {
      email,
      displayNames: new Map(),
      sources: new Set(),
      matchReasons: new Set(),
      lastInteractionDate: null,
      lastInteractionTs: 0,
      lastSubject: null,
      interactionCount: 0,
      orgHints: [],
    };
    map.set(email, acc);
  }

  const cleanName = (displayNameRaw || '').replace(/^["'\s]+|["'\s]+$/g, '').trim();
  if (cleanName && cleanName.toLowerCase() !== email) {
    acc.displayNames.set(cleanName, (acc.displayNames.get(cleanName) || 0) + 1);
  }
  acc.sources.add(source);
  if (reason) acc.matchReasons.add(reason);
  acc.interactionCount += 1;

  if (meta?.orgHint) acc.orgHints.push(meta.orgHint);
  if (meta?.date) {
    const ts = Date.parse(meta.date) || 0;
    if (ts >= acc.lastInteractionTs) {
      acc.lastInteractionTs = ts;
      acc.lastInteractionDate = meta.date;
      if (meta.subject) acc.lastSubject = meta.subject;
    }
  } else if (meta?.subject && !acc.lastSubject) {
    acc.lastSubject = meta.subject;
  }
}

async function fetchPeopleContacts(
  token: string,
  endpointPath: string
): Promise<{ ok: boolean; status: number; people: Array<{ name: string; email: string; org?: string }> }> {
  try {
    const res = await fetch(`${PEOPLE_API_BASE}${endpointPath}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, people: [] };
    }
    const data = (await res.json().catch(() => ({}))) as any;
    const rawResults: any[] = Array.isArray(data?.results)
      ? data.results.map((r: any) => r.person).filter(Boolean)
      : Array.isArray(data?.connections)
      ? data.connections
      : [];

    const out: Array<{ name: string; email: string; org?: string }> = [];
    for (const person of rawResults) {
      const names = Array.isArray(person?.names) ? person.names : [];
      const emails = Array.isArray(person?.emailAddresses) ? person.emailAddresses : [];
      const orgs = Array.isArray(person?.organizations) ? person.organizations : [];
      const displayName = String(names[0]?.displayName || '').trim();
      const orgHint = [orgs[0]?.name, orgs[0]?.title].filter(Boolean).join(' ').trim();
      for (const em of emails) {
        const val = String(em?.value || '').trim().toLowerCase();
        if (val) {
          out.push({ name: displayName || val.split('@')[0], email: val, org: orgHint || undefined });
        }
      }
    }
    return { ok: true, status: 200, people: out };
  } catch {
    return { ok: false, status: 502, people: [] };
  }
}

export interface ContactSearchOutput {
  ok: boolean;
  status: number;
  authError?: boolean;
  error?: string;
  candidates: RawCandidateAccumulator[];
}

export class GmailContactSearchService {
  static async searchCandidates(params: {
    query: string;
    token: string;
    userId: string;
    selfEmail?: string | null;
  }): Promise<ContactSearchOutput> {
    const cleanQuery = (params.query || '').trim();
    const selfLower = (params.selfEmail || '').trim().toLowerCase();
    const map = new Map<string, RawCandidateAccumulator>();

    // 1. User-approved contact preferences in SQLite memory
    const memMatches = MemoryManager.searchMemories(cleanQuery, 'contact', 10, params.userId);
    for (const m of memMatches) {
      const parsed = extractParticipantsFromHeader(m.factValue);
      for (const p of parsed) {
        if (p.email === selfLower) continue;
        addCandidate(map, p.email, p.displayName, 'saved_memory', 'Saved contact preference');
      }
    }

    const lowerQ = cleanQuery.toLowerCase();
    const isTemporalReceivedClue =
      /\b(who\s+(?:contacted|emailed|mailed|messaged|wrote\s+to)\s+me|person\s+who\s+(?:contacted|emailed|mailed)|contacted\s+me\s+(?:yesterday|today|recently|last\s+week)|emailed\s+me\s+(?:yesterday|today|recently))\b/i.test(
        lowerQ
      );
    const isTemporalSentClue =
      /\b(who\s+i\s+(?:emailed|mailed|contacted|wrote\s+to)|person\s+i\s+(?:emailed|mailed|contacted))\b/i.test(lowerQ);

    // Strip role descriptors ("my physics teacher") to clean search keywords
    const strippedKeywords = cleanQuery
      .replace(/^(?:my|the)\s+/i, '')
      .replace(/\b(?:person\s+who|contacted\s+me|emailed\s+me|mailed\s+me|yesterday|today|last\s+week|recently)\b/gi, '')
      .trim();

    // 2. Parallel searches across Google Contacts, Other Contacts, Gmail Sent History, and Gmail Received History
    const peopleSearchPromise =
      strippedKeywords && !isTemporalReceivedClue && !isTemporalSentClue
        ? Promise.all([
            fetchPeopleContacts(
              params.token,
              `/people:searchContacts?query=${encodeURIComponent(strippedKeywords)}&readMask=names,emailAddresses,organizations&pageSize=10`
            ),
            fetchPeopleContacts(
              params.token,
              `/otherContacts:search?query=${encodeURIComponent(strippedKeywords)}&readMask=names,emailAddresses&pageSize=10`
            ),
          ])
        : Promise.resolve([
            { ok: true, status: 200, people: [] },
            { ok: true, status: 200, people: [] },
          ]);

    let gmailReceivedQuery = strippedKeywords ? `-in:sent ${strippedKeywords}` : '-in:sent newer_than:7d';
    let gmailSentQuery = strippedKeywords ? `in:sent ${strippedKeywords}` : 'in:sent newer_than:14d';

    if (isTemporalReceivedClue) {
      gmailReceivedQuery = /\byesterday\b/i.test(lowerQ) ? '-in:sent newer_than:2d' : '-in:sent newer_than:7d';
    }
    if (isTemporalSentClue) {
      gmailSentQuery = /\byesterday\b/i.test(lowerQ) ? 'in:sent newer_than:2d' : 'in:sent newer_than:7d';
    }

    const [peopleResults, receivedRes, sentRes] = await Promise.all([
      peopleSearchPromise,
      !isTemporalSentClue
        ? GmailService.listMessages(params.token, { q: gmailReceivedQuery, maxResults: 12 })
        : Promise.resolve({ ok: true, status: 200, messages: [], error: undefined as string | undefined }),
      !isTemporalReceivedClue
        ? GmailService.listMessages(params.token, { q: gmailSentQuery, maxResults: 12 })
        : Promise.resolve({ ok: true, status: 200, messages: [], error: undefined as string | undefined }),
    ]);

    // Detect expired or revoked OAuth session explicitly
    if (receivedRes.status === 401 || sentRes.status === 401) {
      return {
        ok: false,
        status: 401,
        authError: true,
        error: receivedRes.error || sentRes.error || 'Gmail authentication expired.',
        candidates: [],
      };
    }

    const [contactsRes, otherContactsRes] = peopleResults;
    if (contactsRes.ok) {
      for (const p of contactsRes.people) {
        if (p.email === selfLower) continue;
        addCandidate(map, p.email, p.name, 'google_contacts', 'Google Contacts match', { orgHint: p.org });
      }
    }
    if (otherContactsRes.ok) {
      for (const p of otherContactsRes.people) {
        if (p.email === selfLower) continue;
        addCandidate(map, p.email, p.name, 'other_contacts', 'Gmail Other Contacts match', { orgHint: p.org });
      }
    }

    // 3. Extract participants from Gmail Received History
    if (receivedRes.ok) {
      const wantYesterdayOnly = isTemporalReceivedClue && /\byesterday\b/i.test(lowerQ);
      const now = new Date();
      const yesterdayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
      const yesterdayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

      for (const msg of receivedRes.messages) {
        if (wantYesterdayOnly && msg.date) {
          const ts = Date.parse(msg.date);
          if (ts && (ts < yesterdayStart - 12 * 3600 * 1000 || ts > yesterdayEnd + 6 * 3600 * 1000)) {
            continue;
          }
        }
        const senders = extractParticipantsFromHeader(msg.from);
        for (const s of senders) {
          if (s.email === selfLower) continue;
          addCandidate(
            map,
            s.email,
            s.displayName,
            'gmail_received',
            isTemporalReceivedClue
              ? `Emailed you recently ("${msg.subject.slice(0, 40)}")`
              : `Received email history ("${msg.subject.slice(0, 36)}")`,
            { date: msg.date, subject: msg.subject }
          );
        }
      }
    }

    // 4. Extract participants from Gmail Sent History
    if (sentRes.ok) {
      for (const msg of sentRes.messages) {
        const recipients = extractParticipantsFromHeader(msg.to);
        for (const r of recipients) {
          if (r.email === selfLower) continue;
          addCandidate(
            map,
            r.email,
            r.displayName,
            'gmail_sent',
            `Sent email history ("${msg.subject.slice(0, 36)}")`,
            { date: msg.date, subject: msg.subject }
          );
        }
      }
    }

    return {
      ok: true,
      status: 200,
      candidates: Array.from(map.values()),
    };
  }
}
