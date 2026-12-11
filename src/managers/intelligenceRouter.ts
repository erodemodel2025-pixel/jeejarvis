/**
 * J.A.R.V.I.S. — Intelligence Router Manager
 *
 * Clean architectural boundary over the routing, failover, budget-guard,
 * and free-tier model selection layer across Gemini, Groq, Cerebras, OpenRouter,
 * OpenAI, Claude, and Grok.
 */

import { FREE_TIER_GEMINI_MODELS, INTELLIGENCE_MODES, resolveSafeFreeGeminiModel } from '../config/modelConfig';
import {
  callGeminiLlm,
  fetchWeatherReport,
  getConfiguredModel,
  getDailyUsageSummary,
  getModelRouterConfig,
  getProvidersStatus,
  hasValidCerebrasKey,
  hasValidClaudeKey,
  hasValidGeminiKey,
  hasValidGrokKey,
  hasValidGroqKey,
  hasValidOpenAIKey,
  hasValidOpenRouterKey,
  routeAndExecuteChat,
  runProvidersHealthCheck,
  updateModelRouterConfig,
  warmUpConfiguredModels,
  type RouterChatRequest,
  type RouterChatResult,
} from '../router/apiRouter';
import { orchestrateQuery, SPECIALIST_AGENTS } from '../intelligence/agentOrchestrator';
import type { ModelRouterConfig } from '../types';

export class IntelligenceRouter {
  static async route(request: RouterChatRequest, onChunk?: (chunk: string) => void): Promise<RouterChatResult> {
    return routeAndExecuteChat(request, onChunk);
  }

  static getFreeModelsCatalog() {
    return FREE_TIER_GEMINI_MODELS;
  }

  static getIntelligenceModesCatalog() {
    return INTELLIGENCE_MODES;
  }

  static getSpecialistAgentsCatalog() {
    return SPECIALIST_AGENTS;
  }

  static previewOrchestration(params: Parameters<typeof orchestrateQuery>[0]) {
    return orchestrateQuery(params);
  }

  static getModelConfig(): ModelRouterConfig {
    return getModelRouterConfig();
  }

  static updateModelConfig(patch: Partial<ModelRouterConfig>): ModelRouterConfig {
    return updateModelRouterConfig(patch);
  }

  static getConfiguredProviderModel(
    providerId: 'openai' | 'claude' | 'grok' | 'openrouter' | 'gemini' | 'groq' | 'cerebras'
  ): string {
    return getConfiguredModel(providerId);
  }

  static getProviders() {
    return getProvidersStatus();
  }

  static getUsageSummary() {
    return getDailyUsageSummary();
  }

  static async runHealthCheck(force: boolean = true) {
    return runProvidersHealthCheck(force);
  }

  static async warmUp() {
    return warmUpConfiguredModels();
  }

  static fetchWeather(params: { city?: string; lat?: number; lon?: number }) {
    return fetchWeatherReport(params);
  }

  static hasKeys() {
    return {
      gemini: hasValidGeminiKey(),
      groq: hasValidGroqKey(),
      cerebras: hasValidCerebrasKey(),
      openrouter: hasValidOpenRouterKey(),
      openai: hasValidOpenAIKey(),
      claude: hasValidClaudeKey(),
      grok: hasValidGrokKey(),
    };
  }

  /**
   * Summarizes a conversation slice strictly using free-tier Gemini Flash Lite
   * (zero-paid guarantee).
   */
  static async summarizeWithFreeModel(transcriptText: string): Promise<{ ok: boolean; summary?: string; modelUsed?: string }> {
    const cfg = getModelRouterConfig();
    const liteModel = resolveSafeFreeGeminiModel('gemini-3.1-flash-lite', cfg.fallbackGeminiModel);
    const res = await callGeminiLlm({
      systemInstruction:
        'You summarize assistant conversations accurately in 2 to 3 concise sentences. Highlight key topics, decisions, code, or concepts covered and any unresolved question. No fluff or markdown headers.',
      userText: `Summarize this conversation concisely:\n\n${transcriptText.slice(0, 3500)}`,
      maxTokens: 160,
      answerDepth: 'simple',
      preferredModels: [liteModel, cfg.primaryGeminiModel],
    });
    return {
      ok: res.ok,
      summary: res.reply,
      modelUsed: res.modelUsed,
    };
  }
}
