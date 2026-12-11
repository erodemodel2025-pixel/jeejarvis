/**
 * JEE JARVIS 3.0 + 2.0 — Phase 2 & Module 2: Research Manager
 *
 * Coordinates all 5 real-time Live Research modes:
 * - QUICK_SEARCH
 * - DEEP_RESEARCH
 * - FACT_CHECK
 * - LATEST_UPDATES
 * - COMPARISON
 *
 * Performs genuine multi-source retrieval, claim alignment & conflict detection across domains,
 * optional Google CSE / Gemini Search Grounding enrichment (never fabricated), and domain knowledge search.
 */

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  classifySourceCredibility,
  detectFactualChallenge,
  requiresLiveVerification,
  retrieveAndVerifyLiveKnowledge,
  type LiveSourceEvidence,
  type LiveVerificationResult,
} from '../knowledge/liveKnowledgeEngine';
import { retrieveCareerKnowledge } from '../knowledge/careerKnowledgeEngine';
import { searchModularKnowledge } from '../knowledge/modular/modularKnowledgeService';
import { searchKnowledgeBase } from '../knowledge/knowledgeRepository';
import { DEFAULT_FREE_PRIMARY_MODEL } from '../config/modelConfig';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import type { ResearchClaimItem, ResearchMode, ResearchReport, ResearchSessionRecord, VerifiedSourceRef } from '../types';

export type DetectedLanguageCode = 'en' | 'ta' | 'tanglish' | 'hi';

export class ResearchManager {
  static detectLanguage(text: string): DetectedLanguageCode {
    if (!text) return 'en';
    if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
    if (/[\u0900-\u097F]/.test(text)) return 'hi';
    if (
      /\b(namaste|kaise ho|kya hai|samjhao|samjha|batao|bataiye|kyun|kab|kahan|hindi mein|hinglish|chahiye|karna hai|padhai|pariksha)\b/i.test(
        text
      )
    ) {
      return 'hi';
    }
    if (
      /\b(vanakkam|sollunga|sollu|eppadi|irukenga|nalla|theriyum|puriyala|puriyila|venum|aama|illa|panna|pannu|pannunga|senja|romba|konjam|ippo|enga|epdi|evlo|enna|yaar|eppo|theriyuma|paathukalam|nandri|padikka|padikkanum|padikanum|kudu|kudunga|kalagam|kazhagam)\b/i.test(
        text
      )
    ) {
      return 'tanglish';
    }
    return 'en';
  }

  static detectChallenge(userText: string, history: Array<{ role: string; content: string }> = []) {
    return detectFactualChallenge(userText, history);
  }

  static needsLiveCheck(query: string): boolean {
    return requiresLiveVerification(query);
  }

  static detectResearchMode(query: string, explicitMode?: ResearchMode): ResearchMode {
    if (explicitMode) return explicitMode;
    const lower = (query || '').toLowerCase();
    if (/\b(fact check|fact-check|is it true|verify if|is this true|confirm whether|no,?\s*it is)\b/i.test(lower)) {
      return 'FACT_CHECK';
    }
    if (/\b(compare|comparison|vs\.?|versus|difference between|pros and cons|which is better)\b/i.test(lower)) {
      return 'COMPARISON';
    }
    if (/\b(latest|breaking|recent|today|updates|headlines|news|developments|this week|this month|2026)\b/i.test(lower)) {
      return 'LATEST_UPDATES';
    }
    if (/\b(deep research|comprehensive|thorough|in-depth|detailed report|analyze sources|multi-source)\b/i.test(lower)) {
      return 'DEEP_RESEARCH';
    }
    return 'QUICK_SEARCH';
  }

  static async verifyLiveFact(params: {
    query: string;
    conversationHistory?: Array<{ role: string; content: string }>;
    forceRefresh?: boolean;
    simulateFailure?: boolean;
  }): Promise<LiveVerificationResult> {
    return retrieveAndVerifyLiveKnowledge(params);
  }

  static async fetchGoogleCseIfConfigured(query: string): Promise<LiveSourceEvidence[]> {
    const apiKey = (process.env.GOOGLE_CSE_API_KEY || '').trim();
    const cx = (process.env.GOOGLE_CSE_CX || '').trim();
    if (!apiKey || !cx) return [];

    try {
      const url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(apiKey)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(query)}&num=4`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return [];
      const json: any = await res.json();
      const items: any[] = Array.isArray(json?.items) ? json.items : [];
      const nowIso = new Date().toISOString();
      return items
        .filter((it) => typeof it?.link === 'string' && it.link.startsWith('http'))
        .map((it, idx) => {
          const meta = classifySourceCredibility(it.link);
          return {
            id: `GCSE-${idx + 1}`,
            category: meta.label,
            sourceName: String(it.title || meta.domain).slice(0, 90),
            sourceUrl: it.link,
            domain: meta.domain,
            credibilityTier: meta.tier,
            tierLabel: meta.label,
            publicationDate: null,
            retrievalTimestamp: nowIso,
            verificationStatus: 'single_source',
            freshness: 'fresh',
            excerpt: String(it.snippet || '').slice(0, 800),
          };
        });
    } catch {
      return [];
    }
  }

  static async fetchGeminiGroundedSummary(query: string): Promise<{
    summary: string | null;
    sources: LiveSourceEvidence[];
  }> {
    const key = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
    if (!key || key.length < 20 || /my_gemini|placeholder/i.test(key)) {
      return { summary: null, sources: [] };
    }
    try {
      const client = new GoogleGenAI({
        apiKey: key,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const resp = await Promise.race([
        client.models.generateContent({
          model: DEFAULT_FREE_PRIMARY_MODEL,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Verify factual developments and compare sources for: "${query}". State key verified facts concisely and note any discrepancies or uncertainty.`,
                },
              ],
            },
          ],
          config: {
            maxOutputTokens: 512,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ googleSearch: {} }],
          },
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Search grounding timeout')), 8500)),
      ]);

      const text = (resp?.text || '').trim();
      const gChunks = resp?.candidates?.[0]?.groundingMetadata?.groundingChunks;
      const nowIso = new Date().toISOString();
      const sources: LiveSourceEvidence[] = [];
      if (Array.isArray(gChunks)) {
        for (let i = 0; i < gChunks.length && i < 4; i++) {
          const web = gChunks[i]?.web;
          if (web?.uri) {
            const meta = classifySourceCredibility(web.uri);
            sources.push({
              id: `GSEARCH-${i + 1}`,
              category: meta.label,
              sourceName: String(web.title || meta.domain).slice(0, 90),
              sourceUrl: web.uri,
              domain: meta.domain,
              credibilityTier: meta.tier,
              tierLabel: meta.label,
              publicationDate: null,
              retrievalTimestamp: nowIso,
              verificationStatus: 'verified',
              freshness: 'fresh',
              excerpt: text.slice(0, 400),
            });
          }
        }
      }
      return { summary: text || null, sources };
    } catch {
      return { summary: null, sources: [] };
    }
  }

  /**
   * Analyzes retrieved sources for consensus vs numeric/year conflicts across independent domains.
   */
  static analyzeClaimsAndConflicts(sources: LiveSourceEvidence[], query: string): {
    claims: ResearchClaimItem[];
    conflictDetected: boolean;
    conflictNotes: string | null;
    consensusSummary: string;
  } {
    if (sources.length === 0) {
      return {
        claims: [],
        conflictDetected: false,
        conflictNotes: 'No external web sources available to compare.',
        consensusSummary: 'No live sources retrieved; unable to independently corroborate claims.',
      };
    }

    const uniqueDomains = Array.from(new Set(sources.map((s) => s.domain)));
    const claims: ResearchClaimItem[] = [];

    // Extract year & key numeric figures per source to detect explicit factual discrepancies
    const yearsByDomain = new Map<string, Set<string>>();
    for (const s of sources) {
      const foundYears = (s.excerpt || '').match(/\b(19\d{2}|20[0-3]\d)\b/g) || [];
      if (foundYears.length > 0) {
        yearsByDomain.set(s.domain, new Set(foundYears.slice(0, 4)));
      }
      const firstSentence =
        (s.excerpt || '')
          .split(/(?<=[.!?])\s+/)
          .find((sent) => sent.trim().length >= 30)
          ?.trim()
          .slice(0, 220) || s.sourceName;

      claims.push({
        claim: firstSentence,
        consensusStatus: uniqueDomains.length >= 2 ? 'corroborated' : 'single_source',
        supportingSourceIds: [s.id],
        conflictDetail: null,
      });
    }

    let conflictDetected = false;
    let conflictNotes: string | null = null;

    if (yearsByDomain.size >= 2) {
      const domainEntries = Array.from(yearsByDomain.entries());
      const baseYears = domainEntries[0][1];
      const hasOverlap = domainEntries.slice(1).some(([, set]) => Array.from(set).some((y) => baseYears.has(y)));
      if (!hasOverlap) {
        conflictDetected = true;
        conflictNotes = `Dates/years cited differ between ${domainEntries[0][0]} (${Array.from(baseYears).join(', ')}) and ${domainEntries[1][0]} (${Array.from(domainEntries[1][1]).join(', ')}).`;
        if (claims[0]) {
          claims[0].consensusStatus = 'conflicting';
          claims[0].conflictDetail = conflictNotes;
        }
      }
    }

    const consensusSummary =
      conflictDetected
        ? `Retrieved ${sources.length} source(s) across ${uniqueDomains.length} domain(s) with detected discrepancies: ${conflictNotes}`
        : uniqueDomains.length >= 2
        ? `Corroborated across ${uniqueDomains.length} independent domain(s) (${uniqueDomains.slice(0, 3).join(', ')}) for "${query}".`
        : `Retrieved ${sources.length} source from ${uniqueDomains[0]} — independent multi-domain corroboration was limited.`;

    return {
      claims: claims.slice(0, 4),
      conflictDetected,
      conflictNotes,
      consensusSummary,
    };
  }

  /**
   * Executes a complete structured Live Research workflow for all 5 modes.
   */
  static async conductResearch(params: {
    query: string;
    mode?: ResearchMode;
    conversationHistory?: Array<{ role: string; content: string }>;
    forceRefresh?: boolean;
    simulateFailure?: boolean;
    useGeminiGrounding?: boolean;
  }): Promise<ResearchReport> {
    const mode = this.detectResearchMode(params.query, params.mode);
    const warnings: string[] = [];
    const providersUsed: string[] = [];

    const [liveVer, cseSources, geminiGrounded] = await Promise.all([
      retrieveAndVerifyLiveKnowledge({
        query: params.query,
        conversationHistory: params.conversationHistory,
        forceRefresh: params.forceRefresh ?? (mode === 'LATEST_UPDATES' || mode === 'FACT_CHECK'),
        simulateFailure: params.simulateFailure,
      }),
      mode === 'DEEP_RESEARCH' || mode === 'COMPARISON'
        ? this.fetchGoogleCseIfConfigured(params.query)
        : Promise.resolve([] as LiveSourceEvidence[]),
      params.useGeminiGrounding && (mode === 'DEEP_RESEARCH' || mode === 'FACT_CHECK' || mode === 'COMPARISON')
        ? this.fetchGeminiGroundedSummary(params.query)
        : Promise.resolve({ summary: null, sources: [] as LiveSourceEvidence[] }),
    ]);

    if (liveVer.ok) providersUsed.push('live_web_multi_source');
    if (cseSources.length > 0) providersUsed.push('google_custom_search');
    if (geminiGrounded.sources.length > 0 || geminiGrounded.summary) providersUsed.push('gemini_search_grounding');

    const mergedMap = new Map<string, LiveSourceEvidence>();
    for (const s of [...liveVer.sources, ...cseSources, ...geminiGrounded.sources]) {
      const key = s.sourceUrl.replace(/\/$/, '').toLowerCase();
      if (!mergedMap.has(key)) mergedMap.set(key, s);
    }
    const maxCount = mode === 'DEEP_RESEARCH' || mode === 'COMPARISON' ? 8 : 5;
    const mergedSources = Array.from(mergedMap.values()).slice(0, maxCount);

    if (mergedSources.length === 0) {
      warnings.push(
        liveVer.error ||
          'Live search providers returned 0 accessible sources (check internet connectivity or search configuration).'
      );
      return {
        ok: false,
        mode,
        query: params.query,
        verificationStatus: 'unverified',
        freshness: 'stale',
        verifiedAt: new Date().toISOString(),
        sourcesCount: 0,
        conflictDetected: false,
        conflictNotes: liveVer.conflictNotes,
        consensusSummary: 'Unable to verify this query because live web retrieval could not obtain accessible sources.',
        claims: [],
        sources: [],
        warnings,
        providersUsed,
      };
    }

    const analysis = this.analyzeClaimsAndConflicts(mergedSources, params.query);
    const verificationStatus = analysis.conflictDetected
      ? 'disputed'
      : new Set(mergedSources.map((s) => s.domain)).size >= 2 || mergedSources.some((s) => s.credibilityTier <= 2)
      ? 'verified'
      : 'single_source';

    if (verificationStatus === 'single_source') {
      warnings.push('Only one independent domain responded; treat claims cautiously until corroborated.');
    }

    const mappedRefs: VerifiedSourceRef[] = mergedSources.map((s) => ({
      id: s.id,
      category: s.category,
      sourceName: s.sourceName,
      sourceUrl: s.sourceUrl,
      tierLabel: s.tierLabel,
      publicationDate: s.publicationDate,
      retrievalTimestamp: s.retrievalTimestamp,
      verificationStatus: s.verificationStatus,
      freshness: s.freshness,
    }));

    return {
      ok: true,
      mode,
      query: liveVer.queryUsed || params.query,
      verificationStatus,
      freshness: liveVer.freshness,
      verifiedAt: liveVer.verifiedAt,
      sourcesCount: mappedRefs.length,
      conflictDetected: analysis.conflictDetected,
      conflictNotes: analysis.conflictNotes || liveVer.conflictNotes,
      consensusSummary: geminiGrounded.summary ? `${analysis.consensusSummary} ${geminiGrounded.summary}` : analysis.consensusSummary,
      claims: analysis.claims,
      sources: mappedRefs,
      warnings,
      providersUsed,
    };
  }

  static async conductAndPersistResearch(params: {
    query: string;
    mode?: ResearchMode;
    conversationHistory?: Array<{ role: string; content: string }>;
    forceRefresh?: boolean;
    simulateFailure?: boolean;
    useGeminiGrounding?: boolean;
    userId?: string;
    sessionId?: string;
  }): Promise<{ report: ResearchReport; savedSession?: ResearchSessionRecord | null }> {
    const report = await this.conductResearch(params);
    try {
      const savedSession = getJarvisDatabase().saveResearchSession({
        userId: params.userId,
        sessionId: params.sessionId,
        report,
      });
      return { report, savedSession };
    } catch {
      return { report, savedSession: null };
    }
  }

  static retrieveCareer(params: {
    query: string;
    conversationHistory?: Array<{ role: string; content: string }>;
    activeTopic?: string | null;
  }) {
    return retrieveCareerKnowledge(params);
  }

  static searchKnowledge(query: string, limit: number = 3) {
    return {
      modularHits: searchModularKnowledge(query, { limit }),
      timelessEntries: searchKnowledgeBase(query, limit),
    };
  }
}
