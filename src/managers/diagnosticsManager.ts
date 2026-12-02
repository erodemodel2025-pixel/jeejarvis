/**
 * JEE JARVIS 3.0 — Phase 2: Diagnostics Manager
 *
 * Aggregates system telemetry across providers, free-tier model router configuration,
 * persistent SQLite usage metrics, knowledge repository stats, and JEE bank stats.
 */

import { getJarvisDatabase } from '../db/jarvisDatabase';
import { getModularKnowledgeStats } from '../knowledge/modular/modularKnowledgeService';
import { getQuestionBankStats } from '../jee/jeeQuestionBank';
import { FREE_TIER_GEMINI_MODELS } from '../config/modelConfig';
import { IntelligenceRouter } from './intelligenceRouter';
import { MemoryManager } from './memoryManager';
import { DiagnosticsService } from '../services/diagnosticsService';

export class DiagnosticsManager {
  static getSystemReport() {
    const db = getJarvisDatabase();
    const dbStats = db.getStats();
    const kbStats = getModularKnowledgeStats();
    const questionStats = getQuestionBankStats();
    const modelConfig = IntelligenceRouter.getModelConfig();
    const usageSummary = IntelligenceRouter.getUsageSummary();
    const providers = IntelligenceRouter.getProviders();
    const preferences = MemoryManager.getPreferences();
    const recentDiagnostics = DiagnosticsService.listRecentEvents(15);

    return {
      status: 'online',
      timestamp: new Date().toISOString(),
      modelRouter: {
        config: modelConfig,
        freeCatalog: FREE_TIER_GEMINI_MODELS,
      },
      preferences,
      usageSummary,
      providers,
      database: dbStats,
      knowledge: kbStats,
      questions: questionStats,
      recentDiagnostics,
    };
  }

  static async getFullDiagnosticsReport() {
    const base = this.getSystemReport();
    const runtime = await DiagnosticsService.runFullDiagnostics();
    return {
      ...base,
      runtimeDiagnostics: runtime,
    };
  }
}
