/**
 * JEE JARVIS — Self-Diagnostics & Error Recovery Service
 *
 * Tracks structured runtime failures (API providers, Auth, DB, Voice STT/TTS,
 * Automation, PC Control, Browser), masks all secrets, detects repeated failure
 * patterns, and produces plain-language diagnostic reports & fixes.
 */

import { getJarvisDatabase } from '../db/jarvisDatabase';
import {
  getProvidersStatus,
  getRouterPerformanceTelemetry,
  hasValidCerebrasKey,
  hasValidGeminiKey,
  hasValidGroqKey,
  recordRouterPerformanceSample,
  resetRouterRecoveryState,
} from '../router/apiRouter';
import { AutomationEngine } from '../automation/automationEngine';
import { PcControlEngine } from '../pcControl/pcControlEngine';
import { scrubSensitiveText } from './taskHistoryService';
import type { DiagnosticCategory, DiagnosticEventRecord, SystemPerformanceSnapshot } from '../types';

export class DiagnosticsService {
  static recordError(input: {
    category: DiagnosticCategory;
    source: string;
    severity?: 'info' | 'warn' | 'error' | 'critical';
    message: string;
    suggestion?: string | null;
    notifyIfRepeated?: boolean;
  }): DiagnosticEventRecord | null {
    const db = getJarvisDatabase();
    const safeMsg = scrubSensitiveText(input.message);
    const safeSuggestion = input.suggestion ? scrubSensitiveText(input.suggestion) : this.suggestFix(input.category, safeMsg);
    const event = db.logDiagnosticEvent({
      category: input.category,
      source: input.source,
      severity: input.severity || 'error',
      message: safeMsg,
      suggestion: safeSuggestion,
    });

    if (input.severity === 'error' || input.severity === 'critical' || input.severity === 'warn') {
      try {
        db.recordSystemIncident({
          category: input.category,
          source: input.source,
          severity: input.severity || 'error',
          title: `${input.category} error in ${input.source}`,
          message: safeMsg,
          rootCauseHint: safeSuggestion,
        });
      } catch {
        // non-fatal incident mirror
      }
    }

    if (input.notifyIfRepeated !== false && (input.severity === 'error' || input.severity === 'critical')) {
      const recent = db.listDiagnosticEvents(12);
      const fifteenMinAgo = Date.now() - 15 * 60_000;
      const repeatedCount = recent.filter(
        (e) =>
          e.category === input.category &&
          Date.parse(e.createdAt) >= fifteenMinAgo &&
          (e.severity === 'error' || e.severity === 'critical')
      ).length;
      if (repeatedCount === 3) {
        AutomationEngine.pushSmartNotification({
          title: `System Diagnostic Alert (${input.category})`,
          message: `Repeated failures detected in ${input.source}: ${safeSuggestion}`,
          priority: 'system_error',
          category: 'system_error',
          dedupeWindowMinutes: 15,
        });
      }
    }
    return event;
  }

  static suggestFix(category: DiagnosticCategory, message: string): string {
    const lower = message.toLowerCase();
    if (category === 'ai_provider') {
      if (/429|rate|quota/i.test(lower)) {
        return 'Free-tier rate limit reached; automatic fallback to an alternate free provider (Groq/Cerebras/Gemini Flash Lite) or deterministic engine is active.';
      }
      if (/key|unauthorized|401|403/i.test(lower)) {
        return 'Verify the provider API key configuration in environment variables; fallback providers remain usable.';
      }
      return 'Check network connectivity or retry — fallback routing automatically switches to available providers.';
    }
    if (category === 'authentication') {
      return 'Reconnect Google/Gmail sign-in to refresh your OAuth session token.';
    }
    if (category === 'voice_stt' || category === 'voice_tts') {
      if (/permission|notallowed|denied/i.test(lower)) {
        return 'Grant microphone permission in your browser address bar, or use text input while mic access is disabled.';
      }
      if (/fish|tts|402|401|quota/i.test(lower)) {
        return 'Neural voice synthesis unavailable; browser Speech Synthesis fallback is active.';
      }
      return 'Check microphone device selection or switch to text input.';
    }
    if (category === 'pc_control') {
      if (/companion|offline|127\.0\.0\.1|8765/i.test(lower)) {
        return 'Start and pair the Local Windows Companion on http://127.0.0.1:8765 for desktop mouse, keyboard, and OS app actions.';
      }
      return 'Ensure the target file or app is within permitted allowlists and confirmed if destructive.';
    }
    if (category === 'browser') {
      if (/captcha|paywall|login/i.test(lower)) {
        return 'Target webpage requires login, CAPTCHA, or subscription and cannot be bypassed automatically.';
      }
      if (/ssrf|private|loopback|blocked/i.test(lower)) {
        return 'Target URL points to a blocked private or local network address.';
      }
      return 'Check the URL and internet connectivity.';
    }
    if (category === 'database') {
      return 'SQLite WAL lock or integrity check issue — retry operation or run database backup.';
    }
    return 'Inspect recent diagnostic log details or retry the command.';
  }

  static listRecentEvents(limit: number = 25): DiagnosticEventRecord[] {
    return getJarvisDatabase().listDiagnosticEvents(limit);
  }

  static async runFullDiagnostics(): Promise<{
    ok: boolean;
    summary: string;
    providers: Array<{ id: string; status: string; errors: number; lastError: string | null }>;
    database: { ok: boolean; details: string };
    companionOnline: boolean;
    recentErrors: DiagnosticEventRecord[];
    repeatedPatterns: Array<{ category: DiagnosticCategory; count: number; suggestion: string }>;
  }> {
    const db = getJarvisDatabase();
    const dbSelf = db.runSelfTest();
    const providers = getProvidersStatus().map((p) => ({
      id: p.id,
      status: p.status,
      errors: p.errorCount,
      lastError: p.lastError ? scrubSensitiveText(p.lastError) : null,
    }));
    const companion = await PcControlEngine.probeCompanion();
    const recent = db.listDiagnosticEvents(30);
    const errorsOnly = recent.filter((e) => e.severity === 'error' || e.severity === 'critical');

    const counts = new Map<DiagnosticCategory, { count: number; suggestion: string }>();
    for (const ev of errorsOnly) {
      const cur = counts.get(ev.category);
      if (cur) {
        cur.count += 1;
      } else {
        counts.set(ev.category, {
          count: 1,
          suggestion: ev.suggestion || this.suggestFix(ev.category, ev.message),
        });
      }
    }
    const repeatedPatterns = Array.from(counts.entries())
      .filter(([, v]) => v.count >= 2)
      .map(([category, v]) => ({ category, count: v.count, suggestion: v.suggestion }));

    const keysStatus = {
      gemini: hasValidGeminiKey(),
      groq: hasValidGroqKey(),
      cerebras: hasValidCerebrasKey(),
    };

    const lines: string[] = [
      `Self-Diagnostics Report:`,
      `- Database: ${dbSelf.ok ? 'Healthy' : 'Issue detected'} (${dbSelf.details})`,
      `- AI Providers Configured: Gemini=${keysStatus.gemini ? 'ready' : 'missing'}, Groq=${keysStatus.groq ? 'ready' : 'missing'}, Cerebras=${keysStatus.cerebras ? 'ready' : 'missing'}`,
      `- Local Windows Companion: ${companion.online ? `Online (${companion.url})` : 'Offline (browser sandbox mode active)'}`,
      `- Recent Failures Logged: ${errorsOnly.length}`,
    ];

    if (errorsOnly.length > 0) {
      const last = errorsOnly[0];
      lines.push(`- Latest Issue [${last.category} / ${last.source}]: ${last.message}`);
      if (last.suggestion) lines.push(`  Suggested Fix: ${last.suggestion}`);
    } else {
      lines.push('- No unresolved recent runtime errors.');
    }

    if (repeatedPatterns.length > 0) {
      lines.push(
        `- Repeated Error Patterns: ${repeatedPatterns.map((p) => `${p.category} (${p.count}x)`).join(', ')}`
      );
    }

    return {
      ok: dbSelf.ok && (keysStatus.gemini || keysStatus.groq || keysStatus.cerebras),
      summary: lines.join('\n'),
      providers,
      database: { ok: dbSelf.ok, details: dbSelf.details },
      companionOnline: companion.online,
      recentErrors: errorsOnly.slice(0, 10),
      repeatedPatterns,
    };
  }

  static recordPerformanceSample(sample: {
    ttftMs?: number | null;
    totalLatencyMs: number;
    dbLatencyMs?: number | null;
    searchLatencyMs?: number | null;
    providerLatencyMs?: number | null;
    cached?: boolean;
    streamed?: boolean;
    failed?: boolean;
  }): void {
    recordRouterPerformanceSample(sample);
  }

  static getPerformanceSnapshot(): SystemPerformanceSnapshot {
    return getRouterPerformanceTelemetry();
  }

  static runSafeRecovery(): {
    ok: boolean;
    clearedCooldowns: number;
    clearedCacheEntries: number;
    dbOk: boolean;
    dbDetails: string;
    recoveredAt: string;
  } {
    const reset = resetRouterRecoveryState();
    let dbOk = true;
    let dbDetails = 'Database healthy';
    try {
      const dbTest = getJarvisDatabase().runSelfTest();
      dbOk = dbTest.ok;
      dbDetails = dbTest.details;
    } catch (err: any) {
      dbOk = false;
      dbDetails = err?.message || 'Database check failed';
    }
    return {
      ok: dbOk,
      clearedCooldowns: reset.clearedCooldowns,
      clearedCacheEntries: reset.clearedCacheEntries,
      dbOk,
      dbDetails,
      recoveredAt: new Date().toISOString(),
    };
  }
}
