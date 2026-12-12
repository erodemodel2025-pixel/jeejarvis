/**
 * JEE JARVIS 3.0 — Phase 2 & 4: Memory Manager (Server-Side)
 *
 * Manages persistent SQLite memory, user preferences, ranked memory context retrieval,
 * conversation history, and rolling session summaries.
 * (Server-only module because JarvisDatabase imports node:sqlite.)
 */

import { getJarvisDatabase, type PersistedConversationSummary, type PersistedMemoryItem } from '../db/jarvisDatabase';
import { computeLocalSemanticVector, cosineSimilarity } from '../services/embeddingService';
import { detectCrossChatRecallQuery } from '../intelligence/queryNormalizer';
import type { AdaptiveProfile, ConversationThreadMeta, UserPreferences } from '../types';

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

  static listConversationsPaged(params: { userId?: string; limit?: number; offset?: number; search?: string }) {
    return getJarvisDatabase().listConversationsPaged({
      ...params,
      userId: params.userId ? normalizeMemoryUserId(params.userId) : undefined,
    });
  }

  static renameConversation(conversationId: string, title: string, userId?: string): boolean {
    return getJarvisDatabase().renameConversation(
      conversationId,
      title,
      userId ? normalizeMemoryUserId(userId) : undefined
    );
  }

  static searchHistory(query: string, limit: number = 20, userId?: string) {
    return getJarvisDatabase().searchConversationHistory(query, limit, userId ? normalizeMemoryUserId(userId) : undefined);
  }

  static getAdaptiveProfile(userId: string = 'default'): AdaptiveProfile {
    return getJarvisDatabase().getAdaptiveProfile(normalizeMemoryUserId(userId));
  }

  static updateAdaptiveProfile(
    userId: string,
    patch: Partial<Omit<AdaptiveProfile, 'userId' | 'updatedAt'>>
  ): AdaptiveProfile {
    return getJarvisDatabase().upsertAdaptiveProfile(normalizeMemoryUserId(userId), patch);
  }

  static resetAdaptiveProfile(userId: string = 'default'): AdaptiveProfile {
    return getJarvisDatabase().resetAdaptiveProfile(normalizeMemoryUserId(userId));
  }

  static exportWorkspaceData(userId: string = 'default') {
    return getJarvisDatabase().exportUserWorkspaceData(normalizeMemoryUserId(userId));
  }

  static learnAdaptiveSignals(userId: string, userText: string, effectiveLang: string): AdaptiveProfile {
    const uid = normalizeMemoryUserId(userId);
    const db = getJarvisDatabase();
    const current = db.getAdaptiveProfile(uid);
    const clean = (userText || '').trim();
    if (!clean) return current;
    const lower = clean.toLowerCase();

    let nextLength = current.preferredLength;
    if (/\b(in detail|deep dive|comprehensive|elaborate|full explanation)\b/i.test(lower)) {
      nextLength = 'detailed';
    } else if (/\b(short|brief|one line|tldr|concise|quick summary)\b/i.test(lower)) {
      nextLength = 'short';
    }

    let nextLevel = current.technicalLevel;
    if (/\b(beginner|eli5|like i am 10|basics|simple terms|from scratch|puriyala)\b/i.test(lower)) {
      nextLevel = 'beginner';
    } else if (/\b(jee advanced|olympiad|irodov|rigorous|derivation|proof|time complexity|architecture|asymptotic)\b/i.test(lower)) {
      nextLevel = 'advanced';
    }

    let nextStyle = current.explanationStyle;
    if (/\b(step by step|derive|show steps|walk me through)\b/i.test(lower)) {
      nextStyle = 'step_by_step';
    } else if (/\b(example|real[- ]world|analogy|demonstrate)\b/i.test(lower)) {
      nextStyle = 'example_driven';
    } else if (/\b(hint|guide me|don't spoil|socratic)\b/i.test(lower)) {
      nextStyle = 'socratic';
    }

    const subjects = [...current.commonSubjects];
    const subjectMatchers: Array<[RegExp, string]> = [
      [/\b(physics|mechanics|electrostatics|optics|thermodynamics|kinematics|magnetism|rotational|dynamics|gravitation|shm|waves|fluids|semiconductors|quantum|torque|momentum|capacitance|inductance|relativity|circuits)\b/i, 'Physics'],
      [/\b(chemistry|organic|inorganic|molarity|stoichiometry|thermochemistry|equilibrium|chemical|redox|kinetics|bonding|coordination|periodic|alkane|alkene|aldol|electrochemistry)\b/i, 'Chemistry'],
      [/\b(math|maths|mathematics|calculus|algebra|integral|derivative|probability|trigonometry|matrix|matrices|quadratic|vector|coordinate|conic|binomial|permutation|differential)\b/i, 'Mathematics'],
      [/\b(biology|botany|zoology|genetics|cell|dna|neet|physiology|ecology|biotech|photosynthesis|reproduction)\b/i, 'Biology'],
      [/\b(coding|programming|algorithm|algorithms|dsa|software|backend|frontend|database|react|typescript|python|sql|compiler|network|distributed)\b/i, 'Computer Science'],
    ];
    for (const [re, label] of subjectMatchers) {
      if (re.test(lower) && !subjects.includes(label)) subjects.unshift(label);
    }

    const coding = [...current.codingPreferences];
    const codingMatchers: Array<[RegExp, string]> = [
      [/\btypescript|\.tsx?\b/i, 'TypeScript'],
      [/\bpython\b/i, 'Python'],
      [/\breact\b/i, 'React'],
      [/\bsql|sqlite|postgres|d1\b/i, 'SQL'],
      [/\bc\+\+|cpp\b/i, 'C++'],
      [/\bjava\b(?!script)/i, 'Java'],
    ];
    for (const [re, label] of codingMatchers) {
      if (re.test(lower) && !coding.includes(label)) coding.unshift(label);
    }

    return db.upsertAdaptiveProfile(uid, {
      preferredLang: effectiveLang || current.preferredLang,
      technicalLevel: nextLevel,
      preferredLength: nextLength,
      explanationStyle: nextStyle,
      commonSubjects: subjects.slice(0, 8),
      codingPreferences: coding.slice(0, 8),
      signalCount: current.signalCount + 1,
    });
  }

  static formatAdaptiveProfileSummary(profile: AdaptiveProfile): string {
    if (!profile || profile.signalCount === 0) return '';
    const parts = [
      `Language=${profile.preferredLang}`,
      `Level=${profile.technicalLevel}`,
      `PreferredLength=${profile.preferredLength}`,
      `Style=${profile.explanationStyle}`,
    ];
    if (profile.commonSubjects.length > 0) parts.push(`Subjects=${profile.commonSubjects.slice(0, 4).join(', ')}`);
    if (profile.codingPreferences.length > 0) parts.push(`Stack=${profile.codingPreferences.slice(0, 4).join(', ')}`);
    return parts.join(' | ');
  }

  static searchCrossConversationsSemantic(params: {
    userId: string;
    query: string;
    currentSessionId: string;
    limit?: number;
  }): {
    triggered: boolean;
    contextBlock: string;
    matches: Array<{ conversationId: string; title: string; role: string; content: string; createdAt: string; score: number }>;
  } {
    const uid = normalizeMemoryUserId(params.userId);
    const prefs = this.getPreferences(uid);
    if (prefs.memoryEnabled === false) {
      return { triggered: false, contextBlock: '', matches: [] };
    }
    const recall = detectCrossChatRecallQuery(params.query);
    if (!recall.isRecallQuery) {
      return { triggered: false, contextBlock: '', matches: [] };
    }

    let afterIso: string | undefined;
    let beforeIso: string | undefined;
    if (recall.timeframe === 'yesterday') {
      const now = new Date();
      const yStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 0, 0, 0, 0);
      const yEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 59, 59, 999);
      afterIso = yStart.toISOString();
      beforeIso = yEnd.toISOString();
    }

    const qVec = computeLocalSemanticVector(
      recall.keywords.length > 0 ? recall.keywords.join(' ') : params.query
    );
    const db = getJarvisDatabase();
    let matches = db.searchMessagesSemantic(uid, qVec, params.currentSessionId, {
      afterIso,
      beforeIso,
      limit: params.limit ?? 5,
      keywords: recall.keywords,
    });
    // If "yesterday" window had zero exact timestamp hits (e.g. session created slightly earlier), fall back to recent semantic matches
    if (matches.length === 0 && afterIso) {
      matches = db.searchMessagesSemantic(uid, qVec, params.currentSessionId, {
        limit: params.limit ?? 5,
        keywords: recall.keywords,
      });
    }

    if (matches.length === 0) {
      return {
        triggered: true,
        contextBlock:
          '[CROSS-CONVERSATION MEMORY SEARCH]: Searched all prior user conversations in storage and found ZERO matching prior discussions. Honestly inform the user you could not find a saved past discussion matching that request—never invent past chats.',
        matches: [],
      };
    }

    const lines = matches.map(
      (m) =>
        `- [${m.title} | ${m.createdAt.slice(0, 10)} | ${m.role}]: ${m.content.replace(/\s+/g, ' ').slice(0, 260)}`
    );
    return {
      triggered: true,
      contextBlock: `[RECALLED PRIOR CONVERSATIONS]:\n${lines.join('\n')}`,
      matches,
    };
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
    const db = getJarvisDatabase();
    const dbMemories = db.listUserMemory(undefined, uid);
    const memVectors = db.getMemoryEmbeddingsMap(uid);
    const queryVec = computeLocalSemanticVector(`${params.query} ${params.activeTopic || ''}`);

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
      const vec =
        memVectors.get(item.id) ||
        computeLocalSemanticVector(`${item.factKey.replace(/_/g, ' ')} ${item.factValue} ${item.tags.join(' ')}`);
      const cos = cosineSimilarity(queryVec, vec);
      if (cos > 0) {
        score += Math.round(cos * 25);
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
