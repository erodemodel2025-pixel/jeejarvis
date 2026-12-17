/**
 * JEE JARVIS 3.0 — Phase 2 & 3: Conversation Manager
 *
 * Unified multi-turn conversational orchestrator handling:
 * - Both HTTP (/api/chat, /api/assistant) and SSE streaming (/api/chat/stream)
 * - Context window hydration + ranked user memory + rolling summaries
 * - Abort-safe persistence (skips saving partial/aborted replies on disconnect)
 * - Conversation summarization (extractive auto-summary + optional Gemini Flash Lite)
 * - Context-aware follow-up suggestions
 */

import { resolveIntelligenceMode } from '../config/modelConfig';
import { extractCodeArtifactsFromReply, orchestrateQuery } from '../intelligence/agentOrchestrator';
import { JaceEngine } from '../intelligence/jaceEngine';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import { classifyQuestionDomain } from '../intelligence/questionClassifier';
import { matchCapabilitiesForQuery } from '../intelligence/capabilityRegistry';
import type {
  AnswerCardData,
  ApiProviderId,
  ApiRoutingMetadata,
  CentralToolTrace,
  CodeArtifactPayload,
  ConversationSummaryRecord,
  DocumentAnalysisResult,
  DocumentAttachment,
  EducationBoard,
  EmailComposePreview,
  IntelligenceMode,
  PendingConfirmationRecord,
  PersonalityStyle,
  QuestionDomain,
  ResearchMode,
  ResearchReport,
  VerifiedSourceRef,
  VisionAnalysisResult,
} from '../types';
import { CentralToolRouter } from './centralToolRouter';
import { IntelligenceRouter } from './intelligenceRouter';
import { MemoryManager, normalizeMemoryUserId } from './memoryManager';
import { ResearchManager } from './researchManager';

export interface ConversationTurnInput {
  message?: unknown;
  sessionId?: unknown;
  userId?: string;
  gmailAccessToken?: string | null;
  gmailUserEmail?: string | null;
  languageMode?: unknown;
  educationBoard?: EducationBoard;
  conversationHistory?: unknown;
  history?: unknown;
  userMemoryContext?: unknown;
  imageAttachment?: { data: string; mimeType: string; name?: string; captureSource?: 'upload' | 'paste' | 'screen_capture' } | null;
  images?: Array<{ data: string; mimeType: string; name?: string; captureSource?: 'upload' | 'paste' | 'screen_capture' }> | null;
  documentAttachment?: DocumentAttachment | null;
  educationalMode?: unknown;
  voiceMode?: unknown;
  intelligenceMode?: unknown;
  personalityStyle?: PersonalityStyle | null;
  openWidgets?: string[];
  responseLength?: unknown;
  isVoiceQuery?: unknown;
  timezone?: unknown;
  activeTopic?: unknown;
  whyDepth?: unknown;
  researchMode?: ResearchMode | null;
  confirmedActionToken?: string | null;
  confirmDecision?: 'approve' | 'reject' | null;
  locationContext?: { city?: string; lat?: number; lon?: number; permissionGranted?: boolean } | null;
  apiMode?: unknown;
  selectedApiProvider?: ApiProviderId | null;
  fallbackApiProvider?: ApiProviderId | 'auto' | null;
  testOverrides?: any;
  isDevAuthorized?: boolean;
  abortSignal?: AbortSignal;
}

export interface ConversationTurnOutput {
  ok: boolean;
  reply: string;
  detectedLanguage: string;
  sources: VerifiedSourceRef[];
  answerCard: AnswerCardData | null;
  needsLocationPermission: boolean;
  needsScreenCaptureAuthorization?: boolean;
  routing: ApiRoutingMetadata;
  suggestedFollowUps: string[];
  summary: ConversationSummaryRecord | null;
  pendingConfirmation?: PendingConfirmationRecord | null;
  emailPreview?: EmailComposePreview | null;
  researchReport?: ResearchReport | null;
  visionAnalysis?: VisionAnalysisResult | null;
  documentAnalysis?: DocumentAnalysisResult | null;
  codeArtifacts?: CodeArtifactPayload[];
  suggestedWidgets?: string[];
  toolTraces?: CentralToolTrace[];
  incomplete?: boolean;
  incompleteReason?: string | null;
  latencyMs: number;
}

function sanitizeSessionId(raw: unknown): string {
  if (typeof raw !== 'string') return 'default';
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 80);
  return cleaned || 'default';
}

function clampText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

export class ConversationManager {
  /**
   * Generates 2-3 context-aware, non-repetitive follow-up suggestions based on
   * question domain, active topic, and reply language.
   */
  static generateFollowUpSuggestions(params: {
    userText: string;
    reply: string;
    domain: QuestionDomain;
    activeTopic?: string | null;
    effectiveLang: string;
  }): string[] {
    const topic = (params.activeTopic || '').trim();
    const shortTopic = topic.length > 42 ? `${topic.slice(0, 42).trim()}...` : topic;

    if (params.effectiveLang === 'ta') {
      if (params.domain === 'physics' || params.domain === 'chemistry' || params.domain === 'mathematics') {
        return [
          shortTopic ? `${shortTopic} - ஒரு JEE உதாரணக் கணக்கு காட்டுங்கள்` : 'இதற்கு ஒரு JEE மாதிரி கணக்கு காட்டுங்கள்',
          'இதில் மாணவர்கள் செய்யும் பொதுவான தவறு என்ன?',
          'இதை சுருக்கமாக 2 வரிகளில் நினைவில் வைப்பது எப்படி?',
        ];
      }
      return ['இதை மேலும் எளிமையாக விளக்குங்கள்', 'நடைமுறை உதாரணம் ஒன்று சொல்லுங்கள்'];
    }

    if (params.effectiveLang === 'hi') {
      if (params.domain === 'physics' || params.domain === 'chemistry' || params.domain === 'mathematics' || params.domain === 'science_research') {
        return [
          shortTopic ? `${shortTopic} पर एक अभ्यास प्रश्न दिखाएँ` : 'इस पर एक अभ्यास प्रश्न दें',
          'इसमें छात्र कौन-सी सामान्य गलती करते हैं?',
          'मुख्य सूत्र और शर्त संक्षेप में बताएँ',
        ];
      }
      return ['इसे एक आसान उदाहरण के साथ समझाएँ', 'मुख्य बिंदु संक्षेप में लिखें'];
    }

    if (params.effectiveLang === 'tanglish') {
      if (params.domain === 'physics' || params.domain === 'chemistry' || params.domain === 'mathematics') {
        return [
          shortTopic ? `${shortTopic}-la oru JEE numerical solve panni kaatunga` : 'Idhula oru JEE example numerical podalama?',
          'Idhula common-a enna exam trap varum?',
          'Short-a key formula recap pannunga',
        ];
      }
      return ['Innum konjam simple-a example oda sollunga', 'Next idhula enna therinjukanum?'];
    }

    switch (params.domain) {
      case 'physics':
      case 'chemistry':
      case 'mathematics':
        return [
          shortTopic ? `Give me a practice problem on ${shortTopic}` : 'Show a quick practice problem on this',
          'Explain the core intuition and edge cases',
          'Summarize the key formula and validity condition',
        ];
      case 'engineering_jee':
      case 'career_guidance':
        return [
          'Compare pathways and trade-offs for this',
          'What foundational skills should I prioritize first?',
        ];
      case 'computer_science':
        return [
          'Show a clean production-ready code example',
          'Explain time/space complexity and edge cases',
        ];
      case 'everyday_conversation':
      case 'personal_social':
        return [];
      default:
        return shortTopic
          ? [`Explore ${shortTopic} deeper`, 'Summarize the key takeaways as action items']
          : ['Give me a concrete practical example', 'Summarize the key takeaways briefly'];
    }
  }

  /**
   * Builds a deterministic extractive conversation summary (zero external tokens)
   * from persisted SQLite turns, keeping rolling context tight and fast.
   */
  static buildExtractiveSummary(sessionId: string): ConversationSummaryRecord | null {
    const db = getJarvisDatabase();
    const msgs = db.getConversationMessages(sessionId, 40);
    if (msgs.length === 0) return null;

    const sessionCtx = db.getSessionContext(sessionId);
    const userMsgs = msgs.filter((m) => m.role === 'user');
    const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');

    const topics: string[] = [];
    if (sessionCtx?.activeTopic) topics.push(sessionCtx.activeTopic);
    for (const u of userMsgs.slice(-4)) {
      const clean = u.content.replace(/\s+/g, ' ').trim();
      if (clean.length >= 6 && !/^(hi|hello|hey|ok|thanks|yes|no)$/i.test(clean)) {
        topics.push(clean.slice(0, 64));
      }
    }
    const uniqueTopics = Array.from(new Set(topics)).slice(0, 5);
    const title = (sessionCtx?.activeTopic || uniqueTopics[0] || `Session ${sessionId.slice(-6)}`).slice(0, 100);

    const lastQ = userMsgs[userMsgs.length - 1]?.content.replace(/\s+/g, ' ').trim().slice(0, 140) || '';
    const lastA = lastAssistant?.content.replace(/\s+/g, ' ').trim().slice(0, 180) || '';
    const summaryText = `Discussed ${uniqueTopics.length > 0 ? uniqueTopics.slice(0, 3).join('; ') : 'general topics'} (${msgs.length} messages). Latest question: "${lastQ}". Latest takeaway: "${lastA}".`;

    return MemoryManager.saveConversationSummary({
      sessionId,
      title,
      summary: summaryText,
      keyTopics: uniqueTopics,
      turnCount: msgs.length,
    });
  }

  /**
   * Generates or refreshes a conversation summary — uses Gemini Flash Lite if `useAi` is requested
   * and falls back deterministically if offline or budget-capped.
   */
  static async summarizeConversation(
    sessionId: string,
    options?: { useAi?: boolean }
  ): Promise<ConversationSummaryRecord | null> {
    const cleanId = sanitizeSessionId(sessionId);
    const db = getJarvisDatabase();
    const msgs = db.getConversationMessages(cleanId, 30);
    if (msgs.length === 0) return null;

    const baseline = this.buildExtractiveSummary(cleanId);
    if (!options?.useAi || msgs.length < 2) {
      return baseline;
    }

    const transcript = msgs
      .slice(-16)
      .map((m) => `${m.role === 'user' ? 'User' : 'JEE JARVIS'}: ${m.content.slice(0, 320)}`)
      .join('\n');

    const aiSummary = await IntelligenceRouter.summarizeWithFreeModel(transcript);
    if (aiSummary.ok && aiSummary.summary) {
      return MemoryManager.saveConversationSummary({
        sessionId: cleanId,
        title: baseline?.title || `Session ${cleanId.slice(-6)}`,
        summary: aiSummary.summary,
        keyTopics: baseline?.keyTopics || [],
        turnCount: msgs.length,
      });
    }
    return baseline;
  }

  /**
   * Executes one full multi-turn conversational turn (non-streaming or SSE streaming).
   */
  static async processTurn(
    input: ConversationTurnInput,
    onChunk?: (chunk: string) => void
  ): Promise<ConversationTurnOutput> {
    const reqStart = Date.now();
    const db = getJarvisDatabase();
    const userId = normalizeMemoryUserId(input.userId);
    const prefs = MemoryManager.getPreferences(userId);

    const rawMessage = clampText(input.message, 4000);
    const userText =
      rawMessage ||
      (input.documentAttachment?.data
        ? `Please analyze and summarize the attached document "${input.documentAttachment.name || 'document'}".`
        : 'Please inspect this image and provide your analysis.');
    const rawLangMode = typeof input.languageMode === 'string' && input.languageMode.trim() ? input.languageMode.trim() : prefs.preferredLanguage || 'auto';
    const effectiveLang = rawLangMode !== 'auto' ? rawLangMode : ResearchManager.detectLanguage(userText);
    const educationalMode = typeof input.educationalMode === 'string' && input.educationalMode.trim() ? input.educationalMode.trim() : 'standard';
    const timezone = typeof input.timezone === 'string' && input.timezone.trim() ? input.timezone.trim().slice(0, 64) : undefined;

    const sid = sanitizeSessionId(input.sessionId);
    const incomingRaw = Array.isArray(input.conversationHistory) && input.conversationHistory.length > 0
      ? input.conversationHistory
      : Array.isArray(input.history)
      ? input.history
      : [];

    const contextWindow = MemoryManager.buildContextWindow(sid, incomingRaw as any[], 10);
    const resolvedActiveTopic = clampText(input.activeTopic, 200) || contextWindow.activeTopic || null;
    const matchedCap = matchCapabilitiesForQuery(userText, 1, {
      llmAvailable: true,
      gmailConnected: Boolean(input.gmailAccessToken),
      calendarConnected: Boolean(input.gmailAccessToken),
    })[0]?.capability;

    const normalizedImages =
      Array.isArray(input.images) && input.images.length > 0
        ? input.images.filter((im) => im && typeof im.data === 'string' && im.data.trim())
        : input.imageAttachment?.data
        ? [input.imageAttachment]
        : [];
    const primaryImage = input.imageAttachment?.data ? input.imageAttachment : normalizedImages[0] || null;

    // Step 1: Central AI Tool Router interception (Confirmations, Memory, PC Control, Research Modes, Vision/OCR, Document Parsing, Automation, Planner, KB)
    const toolRoute = await CentralToolRouter.interceptAndRoute({
      userText,
      sessionId: sid,
      userId,
      gmailAccessToken: input.gmailAccessToken ?? null,
      gmailUserEmail: input.gmailUserEmail ?? null,
      effectiveLang,
      educationalMode,
      voiceMode: typeof input.voiceMode === 'string' ? input.voiceMode : prefs.voiceMode,
      responseLength: typeof input.responseLength === 'string' ? input.responseLength : prefs.responseLength,
      isVoiceQuery: input.isVoiceQuery !== undefined ? Boolean(input.isVoiceQuery) : true,
      timezone,
      conversationHistory: contextWindow.history,
      imageAttachment: primaryImage,
      images: normalizedImages,
      documentAttachment: input.documentAttachment || null,
      researchMode: input.researchMode || null,
      confirmedActionToken: input.confirmedActionToken || null,
      confirmDecision: input.confirmDecision || null,
      testOverrides: input.isDevAuthorized ? input.testOverrides : undefined,
      abortSignal: input.abortSignal,
    });

    const requestedMode: IntelligenceMode = resolveIntelligenceMode(
      typeof input.intelligenceMode === 'string' && input.intelligenceMode.trim()
        ? input.intelligenceMode
        : prefs.intelligenceMode
    );

    const toolCodeArtifacts = toolRoute.handled ? extractCodeArtifactsFromReply(toolRoute.reply || '') : [];
    const toolSuggestedWidgets: string[] = [];
    if (toolRoute.researchReport) toolSuggestedWidgets.push('research_viewer');
    if (toolRoute.documentAnalysis) toolSuggestedWidgets.push('document_viewer');
    if (toolRoute.emailPreview) toolSuggestedWidgets.push('email_workspace');
    if (toolCodeArtifacts.length > 0) toolSuggestedWidgets.push('code_preview');

    if (toolRoute.handled && toolRoute.reply && toolRoute.routing) {
      if (onChunk) {
        const parts = toolRoute.reply.match(/[^.!?\n]+[.!?\n]+(?:\s|$)|[^.!?\n]+$/g) || [toolRoute.reply];
        for (const p of parts) onChunk(p);
      }

      let updatedSummary: ConversationSummaryRecord | null = MemoryManager.getConversationSummary(sid);
      if (!input.abortSignal?.aborted) {
        db.appendMessage({ conversationId: sid, role: 'user', content: userText, language: effectiveLang, userId });
        db.appendMessage({
          conversationId: sid,
          role: 'assistant',
          content: toolRoute.reply,
          language: effectiveLang,
          providerId: toolRoute.routing.activeProvider,
          sources: toolRoute.sources || [],
          verificationStatus: toolRoute.routing.verificationStatus || null,
          userId,
        });
      }

      return {
        ok: true,
        reply: toolRoute.reply,
        detectedLanguage: effectiveLang,
        sources: toolRoute.sources || [],
        answerCard: null,
        needsLocationPermission: false,
        needsScreenCaptureAuthorization: toolRoute.needsScreenCaptureAuthorization,
        routing: {
          ...toolRoute.routing,
          intelligenceMode: toolRoute.routing.intelligenceMode || requestedMode,
          capabilityId: matchedCap?.id ?? null,
          capabilityName: matchedCap?.name ?? null,
          capabilityGroup: matchedCap?.group ?? null,
        },
        suggestedFollowUps: toolRoute.suggestedFollowUps || [],
        summary: updatedSummary,
        pendingConfirmation: toolRoute.pendingConfirmation || null,
        emailPreview: toolRoute.emailPreview || null,
        researchReport: toolRoute.researchReport || null,
        visionAnalysis: toolRoute.visionAnalysis || null,
        documentAnalysis: toolRoute.documentAnalysis || null,
        codeArtifacts: toolCodeArtifacts,
        suggestedWidgets: Array.from(new Set(toolSuggestedWidgets)),
        toolTraces: toolRoute.toolTraces,
        latencyMs: Date.now() - reqStart,
      };
    }

    const tDb0 = Date.now();
    const effectiveBoard: EducationBoard =
      input.educationBoard || prefs.educationBoard || 'CBSE';
    const postPreClass = classifyQuestionDomain(userText, contextWindow.history, resolvedActiveTopic);
    const orchPreview = orchestrateQuery({
      userText,
      requestedMode,
      voiceMode: typeof input.voiceMode === 'string' ? input.voiceMode : prefs.voiceMode,
      domain: postPreClass.domain,
      detailedIntent: postPreClass.detailedIntent,
      hasDocument: Boolean(toolRoute.extraDocumentForLlm || input.documentAttachment),
      needsLiveWeb: Boolean(toolRoute.extraSourcesForLlm?.length),
    });

    const [rankedMemoryContext, crossChatRecall, adaptiveProfile, jaceSnap] = await Promise.all([
      Promise.resolve(
        MemoryManager.retrieveRelevantContext({
          query: userText,
          activeTopic: resolvedActiveTopic,
          clientMemoryContext: clampText(input.userMemoryContext, 2000),
          maxChars: 1200,
          userId,
        })
      ),
      Promise.resolve(
        MemoryManager.searchCrossConversationsSemantic({
          userId,
          query: userText,
          currentSessionId: sid,
          limit: 5,
        })
      ),
      Promise.resolve(MemoryManager.getAdaptiveProfile(userId)),
      Promise.resolve(
        JaceEngine.buildCompactContextSnapshot({
          sessionId: sid,
          userId,
          openWidgets: input.openWidgets,
          activeTopic: resolvedActiveTopic,
        })
      ),
    ]);
    const dbLatencyMs = Date.now() - tDb0;
    const adaptiveProfileSummary = MemoryManager.formatAdaptiveProfileSummary(adaptiveProfile);
    const effectivePromptForRouter = toolRoute.enrichedUserPromptForLlm || userText;

    const agentRun = db.logAgentRunStart({
      sessionId: sid,
      userId,
      agentId: orchPreview.agentId,
      agentLabel: orchPreview.agentLabel,
      intelligenceMode: orchPreview.intelligenceMode,
      userQuery: userText.slice(0, 220),
    });

    const result = await IntelligenceRouter.route(
      {
        userText: effectivePromptForRouter,
        effectiveLang,
        educationalMode,
        educationBoard: effectiveBoard,
        intelligenceMode: requestedMode,
        personalityStyle: (input.personalityStyle || prefs.personalityStyle || 'professional') as PersonalityStyle,
        jaceContextSummary: jaceSnap.compactSummary,
        adaptiveProfileSummary,
        crossChatContext: crossChatRecall.contextBlock,
        voiceMode: (typeof input.voiceMode === 'string' ? input.voiceMode : prefs.voiceMode) as any,
        responseLength: (typeof input.responseLength === 'string' ? input.responseLength : prefs.responseLength) as any,
        isVoiceQuery: input.isVoiceQuery !== undefined ? Boolean(input.isVoiceQuery) : true,
        activeTopic: resolvedActiveTopic,
        whyDepth: Number(input.whyDepth || 0),
        conversationHistory: contextWindow.history,
        summaryContext: contextWindow.rollingSummary,
        userMemoryContext: rankedMemoryContext,
        imageAttachment: primaryImage,
        images: normalizedImages,
        documentAttachment: toolRoute.extraDocumentForLlm || input.documentAttachment || null,
        locationContext: input.locationContext || null,
        apiMode: input.apiMode === 'manual' ? 'manual' : prefs.apiRoutingMode === 'manual' ? 'manual' : 'auto',
        selectedApiProvider: input.selectedApiProvider ?? prefs.selectedApiProvider ?? null,
        fallbackApiProvider: input.fallbackApiProvider ?? 'auto',
        testOverrides: input.isDevAuthorized ? input.testOverrides : undefined,
        abortSignal: input.abortSignal,
      },
      onChunk
    );
    if (result.routing) {
      result.routing = {
        ...result.routing,
        dbLatencyMs,
        capabilityId: matchedCap?.id ?? result.routing.capabilityId ?? null,
        capabilityName: matchedCap?.name ?? result.routing.capabilityName ?? null,
        capabilityGroup: matchedCap?.group ?? result.routing.capabilityGroup ?? null,
      };
    }

    const combinedSources = toolRoute.extraSourcesForLlm?.length
      ? Array.from(new Map([...toolRoute.extraSourcesForLlm, ...result.sources].map((s) => [s.sourceUrl || s.id, s])).values())
      : result.sources;

    const postClass = classifyQuestionDomain(userText, contextWindow.history, resolvedActiveTopic);
    const nextTopic =
      postClass.normalized.extractedEntities[0] ||
      (postClass.isGenuineFollowUp
        ? resolvedActiveTopic
        : postClass.detailedIntent !== 'greetings' && postClass.detailedIntent !== 'casual_conversation'
        ? userText.slice(0, 80)
        : null);

    let updatedSummary: ConversationSummaryRecord | null = MemoryManager.getConversationSummary(sid);

    // Abort-safe persistence: only persist turn if client did NOT abort mid-stream
    if (!input.abortSignal?.aborted) {
      db.completeAgentRun(agentRun.id, {
        status: 'completed',
        providerId: result.routing.activeProvider,
        modelId: result.routing.modelId || null,
        latencyMs: Date.now() - reqStart,
      });
      db.appendMessage({ conversationId: sid, role: 'user', content: userText, language: effectiveLang, userId });
      db.appendMessage({
        conversationId: sid,
        role: 'assistant',
        content: result.reply,
        language: effectiveLang,
        providerId: result.routing.activeProvider,
        sources: combinedSources,
        verificationStatus: result.routing.verificationStatus || null,
        userId,
      });

      db.upsertSessionContext({
        sessionId: sid,
        activeTopic: nextTopic,
        activeEntities: postClass.normalized.extractedEntities,
        lastIntent: result.routing.intent || postClass.detailedIntent,
        lastDomain: postClass.domain,
        lastDifficulty: postClass.difficultyLevel,
        rollingSummary: updatedSummary?.summary || result.reply.slice(0, 280),
      });

      if (prefs.autoSummarize !== false) {
        const recentCount = db.getConversationMessages(sid, 40).length;
        if (recentCount >= 4 && recentCount % 2 === 0) {
          updatedSummary = this.buildExtractiveSummary(sid);
        }
      }

      try {
        MemoryManager.learnAdaptiveSignals(userId, userText, effectiveLang);
      } catch {
        // non-fatal adaptive signal learning
      }

      try {
        JaceEngine.evaluateProactiveOpportunities({
          sessionId: sid,
          userId,
          eventType: toolRoute.researchReport?.conflictDetected ? 'research_conflict' : 'chat_turn',
          payload: { query: userText },
        });
      } catch {
        // non-fatal proactive evaluation
      }
    } else {
      db.completeAgentRun(agentRun.id, {
        status: 'failed',
        errorMessage: 'aborted',
        latencyMs: Date.now() - reqStart,
      });
    }

    const suggestedFollowUps = this.generateFollowUpSuggestions({
      userText,
      reply: result.reply,
      domain: postClass.domain,
      activeTopic: nextTopic || resolvedActiveTopic,
      effectiveLang,
    });

    const mergedWidgets = new Set<string>(result.suggestedWidgets || []);
    if (toolRoute.documentAnalysis) mergedWidgets.add('document_viewer');
    if (toolRoute.researchReport) mergedWidgets.add('research_viewer');
    if ((result.codeArtifacts?.length || 0) > 0) mergedWidgets.add('code_preview');

    return {
      ok: true,
      reply: result.reply,
      detectedLanguage: effectiveLang,
      sources: combinedSources,
      answerCard: result.answerCard || null,
      needsLocationPermission: result.needsLocationPermission,
      routing: result.routing,
      suggestedFollowUps,
      summary: updatedSummary,
      visionAnalysis: toolRoute.visionAnalysis || null,
      documentAnalysis: toolRoute.documentAnalysis || null,
      codeArtifacts: result.codeArtifacts || [],
      suggestedWidgets: Array.from(mergedWidgets),
      incomplete: Boolean(result.incomplete),
      incompleteReason: result.incompleteReason ?? null,
      latencyMs: Date.now() - reqStart,
    };
  }
}
