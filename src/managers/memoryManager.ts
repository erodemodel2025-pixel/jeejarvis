/**
 * JEE JARVIS 3.0 — Phase 2 & 4: Memory Manager (Server-Side)
 *
 * Manages persistent SQLite memory, user preferences, ranked memory context retrieval,
 * conversation history, and rolling session summaries.
 * (Server-only module because JarvisDatabase imports node:sqlite.)
 */

import { getJarvisDatabase, type PersistedConversationSummary, type PersistedMemoryItem } from '../db/jarvisDatabase';
import type { ConversationThreadMeta, UserPreferences } from '../types';

export function normalizeMemoryUserId(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return 'default';
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_.@-]/g, '').slice(0, 120);
  return cleaned || 'default';
}

export function detectSensitiveMemoryContent(text: string): { isSensitive: boolean; reason?: string } {
  const clean = (text || '').trim();
  if (!clean) return { isSensitive: false };
  if (/\b(?:password|passcode|pin\s+number|cvv|otp|secret\s+key|api[\s_-]*key|private\s+key|access[\s_-]*token|aadhaar|pan\s+card|credit\s+card|debit\s+card|bank\s+account)\b/i.test(clean)) {
    return {
      isSensitive: true,
      reason: 'Contains potential credential, financial, or government ID terminology',
    };
  }
  if (/\b(?:\d{4}[-\s]?){3}\d{4}\b/.test(clean) || /\bsk-[A-Za-z0-9]{16,}\b/.test(clean) || /\bAIza[0-9A-Za-z_-]{20,}\b/.test(clean)) {
    return {
      isSensitive: true,
      reason: 'Matches sensitive card number or API secret pattern',
    };
  }
  return { isSensitive: false };
}

export class MemoryManager {
  static listMemories(category?: string, userId: string = 'default'): PersistedMemoryItem[] {
    return getJarvisDatabase().listUserMemory(category, normalizeMemoryUserId(userId));
  }

  static searchMemories(query: string, category?: string, limit: number = 30, userId: string = 'default'): PersistedMemoryItem[] {
    return getJarvisDatabase().searchUserMemory(query, category, limit, normalizeMemoryUserId(userId));
  }

  static saveMemory(
    factKey: string,
    factValue: string,
    category: string = 'general',
    tags: string[] = [],
    userId: string = 'default'
  ): PersistedMemoryItem {
    const check = detectSensitiveMemoryContent(`${factKey} ${factValue}`);
    if (check.isSensitive) {
      throw new Error(`Memory rejected for security: ${check.reason || 'sensitive credential or PII detected'}`);
    }
    return getJarvisDatabase().saveUserMemory(factKey, factValue, category, tags, normalizeMemoryUserId(userId));
  }

  static editMemory(
    id: number,
    patch: { factKey?: string; factValue?: string; category?: string; tags?: string[] },
    userId: string = 'default'
  ): PersistedMemoryItem | null {
    const check = detectSensitiveMemoryContent(`${patch.factKey || ''} ${patch.factValue || ''}`);
    if (check.isSensitive) {
      throw new Error(`Memory update rejected for security: ${check.reason || 'sensitive credential or PII detected'}`);
    }
    return getJarvisDatabase().updateUserMemory(id, patch, normalizeMemoryUserId(userId));
  }

  static deleteMemory(idOrKey: number | string, userId: string = 'default'): boolean {
    return getJarvisDatabase().deleteUserMemory(idOrKey, normalizeMemoryUserId(userId));
  }

  static clearAllMemories(userId: string = 'default'): number {
    return getJarvisDatabase().clearAllUserMemory(normalizeMemoryUserId(userId));
  }

  static getPreferences(userId: string = 'default'): UserPreferences {
    return getJarvisDatabase().getUserPreferences(normalizeMemoryUserId(userId));
  }

  static updatePreferences(patch: Partial<UserPreferences>, userId: string = 'default'): UserPreferences {
    return getJarvisDatabase().updateUserPreferences(patch, normalizeMemoryUserId(userId));
  }

  static getConversationSummary(sessionId: string): PersistedConversationSummary | null {
    return getJarvisDatabase().getConversationSummary(sessionId);
  }

  static saveConversationSummary(input: Omit<PersistedConversationSummary, 'updatedAt'>): PersistedConversationSummary {
    return getJarvisDatabase().upsertConversationSummary(input);
  }

  static listConversations(limit: number = 25, userId?: string): ConversationThreadMeta[] {
    return getJarvisDatabase().listConversations(limit, userId ? normalizeMemoryUserId(userId) : undefined);
  }

  static searchHistory(query: string, limit: number = 20, userId?: string) {
    return getJarvisDatabase().searchConversationHistory(query, limit, userId ? normalizeMemoryUserId(userId) : undefined);
  }

  /**
   * Ranks approved SQLite memories + client-supplied notes by keyword/topic overlap
   * and recency, formatting up to maxChars (default 1200 chars, replacing naive 300-char cutoff).
   */
  static retrieveRelevantContext(params: {
    query: string;
    activeTopic?: string | null;
    clientMemoryContext?: string;
    maxChars?: number;
    userId?: string;
  }): string {
    const uid = normalizeMemoryUserId(params.userId);
    const prefs = this.getPreferences(uid);
    if (prefs.memoryEnabled === false) {
      return '';
    }
    const maxChars = params.maxChars ?? 1200;
    const dbMemories = getJarvisDatabase().listUserMemory(undefined, uid);

    const queryTokens = new Set(
      `${params.query} ${params.activeTopic || ''}`
        .toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );

    const scored = dbMemories.map((item, idx) => {
      const hay = `${item.factKey} ${item.factValue} ${item.category} ${item.tags.join(' ')}`.toLowerCase();
      let score = Math.max(0, 10 - idx); // mild recency weight (list is DESC updated_at)
      for (const tok of queryTokens) {
        if (hay.includes(tok)) score += 18;
      }
      if (item.category === 'preference' || item.category === 'goal' || item.category === 'profile') {
        score += 8;
      }
      return { item, score };
    });

    scored.sort((a, b) => b.score - a.score);

    const lines: string[] = [];
    const seen = new Set<string>();

    if (params.clientMemoryContext && params.clientMemoryContext.trim()) {
      for (const rawLine of params.clientMemoryContext.split('\n')) {
        const clean = rawLine.trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          lines.push(clean);
        }
      }
    }

    for (const { item } of scored) {
      const formatted = item.factKey.startsWith('fact_')
        ? `- ${item.factValue}`
        : `- [${item.category}] ${item.factKey.replace(/_/g, ' ')}: ${item.factValue}`;
      if (!seen.has(formatted.toLowerCase())) {
        seen.add(formatted.toLowerCase());
        lines.push(formatted);
      }
    }

    let joined = '';
    for (const line of lines) {
      if ((joined ? joined.length + 1 : 0) + line.length > maxChars) break;
      joined = joined ? `${joined}\n${line}` : line;
    }

    return joined;
  }

  /**
   * Builds merged multi-turn history (up to `limit` turns) along with persisted
   * rolling summary and active topic for continuous context preservation.
   */
  static buildContextWindow(
    sessionId: string,
    incomingHistory: Array<{ role?: string; content?: string; text?: string }> = [],
    limit: number = 12
  ): {
    history: Array<{ role: string; content: string }>;
    rollingSummary: string | null;
    activeTopic: string | null;
  } {
    const db = getJarvisDatabase();
    const sessionCtx = db.getSessionContext(sessionId);
    const summaryRec = db.getConversationSummary(sessionId);

    const normalizedIncoming = (Array.isArray(incomingHistory) ? incomingHistory : [])
      .filter((h) => h && (h.content || h.text))
      .slice(-limit)
      .map((h) => ({
        role: String(h.role || 'user'),
        content: String(h.content || h.text || '').trim().slice(0, 2000),
      }));

    if (normalizedIncoming.length > 0) {
      return {
        history: normalizedIncoming,
        rollingSummary: summaryRec?.summary || sessionCtx?.rollingSummary || null,
        activeTopic: sessionCtx?.activeTopic || null,
      };
    }

    const persisted = db.getConversationMessages(sessionId, limit).map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 2000),
    }));

    return {
      history: persisted,
      rollingSummary: summaryRec?.summary || sessionCtx?.rollingSummary || null,
      activeTopic: sessionCtx?.activeTopic || null,
    };
  }
}
