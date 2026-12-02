/**
 * JEE JARVIS 3.0 — RecipientResolutionEngine
 *
 * Ranks contact matches across display name, Gmail username, email address,
 * sent/received conversation history, contextual clues, and saved contact memory.
 *
 * Guarantees:
 * - Never invents or guesses unverified email addresses.
 * - Handles exact match, multiple ambiguous matches, zero matches, and expired OAuth sessions.
 */

import type { ResolvedContactCandidate } from '../types';
import { GmailContactSearchService } from './gmailContactSearchService';
import { extractParticipantsFromHeader, isValidEmailRecipientList } from './gmailService';

export interface RecipientResolutionResult {
  status: 'direct_email' | 'single_match' | 'ambiguous' | 'not_found' | 'auth_error';
  selected?: { displayName: string; email: string } | null;
  candidates: ResolvedContactCandidate[];
  error?: string;
}

function normalizeToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9@._\s-]/g, ' ').replace(/\s+/g, ' ').trim();
}

export class RecipientResolutionEngine {
  static formatCandidateList(candidates: ResolvedContactCandidate[]): string {
    return candidates
      .slice(0, 5)
      .map((c, idx) => {
        const namePart = c.displayName && c.displayName.toLowerCase() !== c.username ? c.displayName : c.username;
        return `${idx + 1}. ${namePart} — ${c.email}`;
      })
      .join('\n');
  }

  static async resolveRecipient(params: {
    query: string;
    token: string;
    userId: string;
    selfEmail?: string | null;
  }): Promise<RecipientResolutionResult> {
    const raw = (params.query || '').trim();
    if (!raw) {
      return { status: 'not_found', candidates: [] };
    }

    // 1. Direct email address supplied explicitly
    const directParticipants = extractParticipantsFromHeader(raw);
    const directCheck = isValidEmailRecipientList(raw);
    if (directParticipants.length > 0 && directCheck.valid && raw.includes('@')) {
      return {
        status: 'direct_email',
        selected: directParticipants[0],
        candidates: [
          {
            email: directParticipants[0].email,
            displayName: directParticipants[0].displayName,
            username: directParticipants[0].email.split('@')[0],
            confidence: 1.0,
            matchReasons: ['Explicitly provided verified email address'],
            sources: ['gmail_received'],
            interactionCount: 1,
          },
        ],
      };
    }

    // 2. Search Contacts + Gmail Sent & Received history + Saved Memory
    const searchOut = await GmailContactSearchService.searchCandidates({
      query: raw,
      token: params.token,
      userId: params.userId,
      selfEmail: params.selfEmail,
    });

    if (searchOut.authError || !searchOut.ok) {
      return {
        status: 'auth_error',
        candidates: [],
        error: searchOut.error || 'Gmail authentication expired.',
      };
    }

    const qNorm = normalizeToken(raw.replace(/^(?:my|the)\s+/i, ''));
    const qWords = qNorm.split(' ').filter((w) => w.length >= 2);
    const isTemporalClue = /\b(contacted\s+me|emailed\s+me|mailed\s+me|i\s+emailed|yesterday|last\s+week)\b/i.test(raw);
    const isRoleClue = /\b(teacher|professor|sir|madam|mentor|principal|advisor|hod|coach|friend|manager)\b/i.test(raw);

    const scored: ResolvedContactCandidate[] = [];

    for (const acc of searchOut.candidates) {
      const email = acc.email;
      const username = email.split('@')[0];
      // Pick most frequent non-email display name
      let bestName = username;
      let bestNameCount = -1;
      for (const [name, cnt] of acc.displayNames.entries()) {
        if (cnt > bestNameCount) {
          bestNameCount = cnt;
          bestName = name;
        }
      }

      const nameNorm = normalizeToken(bestName);
      const userNorm = normalizeToken(username);
      const nameWords = nameNorm.split(' ').filter(Boolean);
      const orgText = normalizeToken(acc.orgHints.join(' '));
      const subjText = normalizeToken(acc.lastSubject || '');

      let score = 0;
      const reasons = new Set<string>(acc.matchReasons);

      if (email === qNorm) {
        score = Math.max(score, 1.0);
        reasons.add('Exact email match');
      } else if (userNorm === qNorm || userNorm.replace(/[._-]/g, '') === qNorm.replace(/[._-]/g, '')) {
        score = Math.max(score, 0.96);
        reasons.add('Exact Gmail username match');
      } else if (nameNorm === qNorm) {
        score = Math.max(score, 0.94);
        reasons.add('Exact display name match');
      } else if (qWords.length > 0 && qWords.every((w) => nameWords.includes(w))) {
        score = Math.max(score, 0.89);
        reasons.add('Full name token match');
      } else if (qWords.some((w) => nameWords.includes(w) || userNorm.startsWith(w))) {
        score = Math.max(score, 0.81);
        reasons.add('Name or username match');
      } else if (userNorm.includes(qNorm.replace(/\s+/g, '')) || nameNorm.includes(qNorm)) {
        score = Math.max(score, 0.76);
        reasons.add('Partial name/username match');
      } else if (isTemporalClue) {
        score = Math.max(score, 0.78);
      } else if (isRoleClue && qWords.some((w) => orgText.includes(w) || subjText.includes(w))) {
        score = Math.max(score, 0.75);
        reasons.add('Role/conversation context match');
      } else if (qWords.some((w) => subjText.includes(w) || orgText.includes(w))) {
        score = Math.max(score, 0.65);
        reasons.add('Conversation subject context');
      }

      if (score === 0) continue;

      if (acc.sources.has('saved_memory')) score = Math.min(0.99, score + 0.08);
      if (acc.sources.has('google_contacts')) score = Math.min(0.98, score + 0.04);
      if (acc.interactionCount >= 3) score = Math.min(0.98, score + 0.03);

      // Recency small tie-breaker
      if (acc.lastInteractionTs > Date.now() - 7 * 86400000) {
        score = Math.min(0.99, score + 0.02);
      }

      scored.push({
        email,
        displayName: bestName,
        username,
        confidence: Number(score.toFixed(3)),
        matchReasons: Array.from(reasons),
        sources: Array.from(acc.sources),
        lastInteractionDate: acc.lastInteractionDate,
        lastSubject: acc.lastSubject,
        interactionCount: acc.interactionCount,
      });
    }

    scored.sort((a, b) => b.confidence - a.confidence || b.interactionCount - a.interactionCount);

    if (scored.length === 0) {
      return { status: 'not_found', candidates: [] };
    }

    if (scored.length === 1) {
      return {
        status: 'single_match',
        selected: { displayName: scored[0].displayName, email: scored[0].email },
        candidates: scored,
      };
    }

    // Check if top match is overwhelmingly exact (e.g. exact email/username/full name or saved preference well ahead of #2)
    const top = scored[0];
    const second = scored[1];
    if (
      (top.confidence >= 0.94 && top.confidence - second.confidence >= 0.09) ||
      (top.sources.includes('saved_memory') && top.confidence - second.confidence >= 0.06)
    ) {
      return {
        status: 'single_match',
        selected: { displayName: top.displayName, email: top.email },
        candidates: [top],
      };
    }

    // Multiple close candidates -> ask user to pick!
    const topAmbiguous = scored.filter((c) => c.confidence >= Math.max(0.62, top.confidence - 0.16)).slice(0, 5);
    if (topAmbiguous.length <= 1) {
      return {
        status: 'single_match',
        selected: { displayName: top.displayName, email: top.email },
        candidates: [top],
      };
    }

    return {
      status: 'ambiguous',
      candidates: topAmbiguous,
    };
  }
}
