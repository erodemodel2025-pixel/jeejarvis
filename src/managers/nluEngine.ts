/**
 * JEE JARVIS 2.0 — Contextual NLU & Ambiguity Resolution Engine
 *
 * Parses natural-language requests for:
 * - Memory commands ("Remember that...", "Forget...", "What do you remember?")
 * - Gmail commands ("Read my latest email", "Compose an email to...", "Summarize unread emails")
 * - Extended Windows / PC Operator commands ("Can you open my browser?", "Minimize VS Code", "Run it")
 * - Gemini-assisted function-intent fallback when phrasing is conversational/ambiguous
 */

import { callGeminiLlm } from '../router/apiRouter';
import { parseGmailNluIntent, type ParsedEmailIntent } from '../services/gmailNlu';
import type { PcControlActionType } from '../types';

export type { ParsedEmailIntent };

export interface ParsedMemoryIntent {
  type: 'save' | 'list' | 'delete';
  factText?: string;
  factKey?: string;
  category?: string;
  languagePreference?: 'en' | 'ta' | 'tanglish' | 'en-IN';
  targetQuery?: string;
}

export interface ParsedExtendedPcIntent {
  action: PcControlActionType | 'run_last_project';
  params?: Record<string, any>;
}

export interface ParsedKnowledgeBaseIntent {
  type: 'list' | 'ingest_file' | 'summarize' | 'compare' | 'remove' | 'query';
  query?: string;
  targetName?: string;
  targetNameB?: string;
  filePath?: string;
}

export interface ParsedClipboardIntent {
  action: 'read' | 'summarize' | 'translate' | 'fix_grammar' | 'rewrite' | 'explain' | 'copy_back';
  targetLanguage?: string;
  textToCopy?: string;
}

export interface ParsedDiagnosticsIntent {
  type: 'run_diagnostics' | 'why_last_failed';
}

export interface ParsedTaskControlIntent {
  type: 'pause' | 'resume' | 'cancel' | 'history_query' | 'history_delete';
  statusFilter?: 'completed' | 'failed' | 'cancelled';
  sinceDaysAgo?: number;
  query?: string;
}

export interface ParsedNotificationPreferenceIntent {
  notificationsEnabled?: boolean;
  quietHoursStart?: string | null;
  quietHoursEnd?: string | null;
  clearQuietHours?: boolean;
}

export class NluEngine {
  static parseMemoryIntent(text: string): ParsedMemoryIntent | null {
    const clean = text.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    const lower = clean.toLowerCase();

    if (/^(?:what\s+do\s+you\s+remember|show\s+(?:my\s+)?memor(?:y|ies)|list\s+(?:my\s+)?memor(?:y|ies)|what\s+have\s+i\s+told\s+you|what\s+is\s+my\s+preferred\s+language)\b/i.test(lower)) {
      return { type: 'list' };
    }

    const forgetMatch = clean.match(/^(?:please\s+)?(?:forget|delete\s+memory(?:\s+about)?|remove\s+memory(?:\s+about)?)\s+(?:that\s+)?(.+)$/i);
    if (forgetMatch?.[1]) {
      return { type: 'delete', targetQuery: forgetMatch[1].trim() };
    }

    const rememberMatch = clean.match(
      /^(?:please\s+)?(?:remember\s+(?:that\s+)?|save\s+(?:this\s+)?to\s+memory(?:\s+that)?\s+|note\s+that\s+|keep\s+in\s+mind\s+(?:that\s+)?)(.+)$/i
    );
    if (rememberMatch?.[1]) {
      const fact = rememberMatch[1].trim().replace(/[.?!]+$/, '').trim();
      let category = 'general';
      let languagePreference: ParsedMemoryIntent['languagePreference'];
      let factKey: string | undefined;

      if (/\b(?:prefer|like|want|speak|explain|reply|language(?:\s+is)?)\b.*\b(?:tamil)\b/i.test(fact) && !/\btanglish\b/i.test(fact)) {
        languagePreference = 'ta';
        category = 'preference';
        factKey = 'preferred_language';
      } else if (/\b(?:prefer|like|want|speak|explain|reply|language(?:\s+is)?)\b.*\btanglish\b/i.test(fact)) {
        languagePreference = 'tanglish';
        category = 'preference';
        factKey = 'preferred_language';
      } else if (/\b(?:prefer|like|want|speak|explain|reply|language(?:\s+is)?)\b.*\b(?:indian\s+english)\b/i.test(fact)) {
        languagePreference = 'en-IN';
        category = 'preference';
        factKey = 'preferred_language';
      } else if (/\b(?:prefer|like|want|speak|explain|reply|language(?:\s+is)?)\b.*\benglish\b/i.test(fact)) {
        languagePreference = 'en';
        category = 'preference';
        factKey = 'preferred_language';
      } else if (/^(?:my\s+)?preferred\s+language$/i.test(fact)) {
        category = 'preference';
        factKey = 'preferred_language';
      } else if (/\b(?:exam|jee|target|goal|aim|rank|iit|nit)\b/i.test(fact)) {
        category = 'goal';
      } else if (/\b(?:my\s+name|i\s+am|class|school|college|from)\b/i.test(fact)) {
        category = 'profile';
      } else if (/\b(?:prefer|favorite|favourite|always|concise|brief|detailed)\b/i.test(fact)) {
        category = 'preference';
      }

      return {
        type: 'save',
        factText: fact,
        factKey,
        category,
        languagePreference,
      };
    }

    return null;
  }

  static parseEmailIntent(text: string): ParsedEmailIntent | null {
    return parseGmailNluIntent(text);
  }

  static parseKnowledgeBaseIntent(text: string): ParsedKnowledgeBaseIntent | null {
    const clean = text.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    const lower = clean.toLowerCase();

    if (
      /^(?:show|list|view|what(?:'s|\s+is)\s+in)\s+(?:my\s+)?(?:knowledge\s+base|saved\s+documents?|indexed\s+documents?|personal\s+documents?)\b/i.test(
        lower
      )
    ) {
      return { type: 'list' };
    }

    const ingestM = clean.match(
      /^(?:please\s+)?(?:add|index|ingest|save|import)\s+(?:file\s+|document\s+)?["']?([^\s"']+\.[a-z0-9]{2,5})["']?\s+(?:to|into)\s+(?:my\s+)?knowledge\s+base\b/i
    );
    if (ingestM?.[1]) {
      return { type: 'ingest_file', filePath: ingestM[1].trim() };
    }

    const removeM = clean.match(
      /^(?:please\s+)?(?:remove|delete)\s+(?:document\s+)?["']?(.+?)["']?\s+from\s+(?:my\s+)?knowledge\s+base\b/i
    );
    if (removeM?.[1]) {
      return { type: 'remove', targetName: removeM[1].trim() };
    }

    const compareM = clean.match(
      /\bcompare\s+(?:documents?\s+|files?\s+|my\s+notes\s+)?["']?([A-Za-z0-9_.-]+)["']?\s+(?:and|with|vs\.?)\s+["']?([A-Za-z0-9_.-]+)["']?(?:\s+in\s+(?:my\s+)?knowledge\s+base)?/i
    );
    if (compareM?.[1] && compareM?.[2] && (/\bknowledge\s+base|\bdocument|\bnotes|\bpdf|\.(pdf|txt|md|docx)\b/i.test(lower))) {
      return { type: 'compare', targetName: compareM[1].trim(), targetNameB: compareM[2].trim() };
    }

    const sumM = clean.match(
      /^(?:please\s+)?summarize\s+(?:my\s+)?(?:saved\s+|indexed\s+|uploaded\s+)?document\s+["']?(.+?)["']?[.?!]*$/i
    );
    if (sumM?.[1]) {
      return { type: 'summarize', targetName: sumM[1].trim() };
    }

    if (
      /\b(?:according\s+to\s+my\s+(?:notes|uploaded|saved|indexed)|from\s+my\s+(?:notes|uploaded|saved|indexed)|search\s+(?:my\s+)?knowledge\s+base|in\s+my\s+knowledge\s+base|from\s+my\s+pdf)\b/i.test(
        lower
      )
    ) {
      const stripped = clean
        .replace(/^(?:search\s+(?:my\s+)?knowledge\s+base\s+(?:for|about)\s+|according\s+to\s+my\s+(?:notes|uploaded\s+documents?|saved\s+documents?|pdf)[,:\s]*|from\s+my\s+(?:notes|uploaded\s+documents?|saved\s+documents?|pdf)[,:\s]*)/i, '')
        .trim();
      return { type: 'query', query: stripped || clean };
    }

    return null;
  }

  static parseClipboardIntent(text: string): ParsedClipboardIntent | null {
    const clean = text.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    const lower = clean.toLowerCase();

    if (/^(?:please\s+)?copy\s+(?:that|this|the\s+last\s+(?:answer|reply|response)|it)\s+to\s+(?:the\s+)?clipboard\b/i.test(lower)) {
      return { action: 'copy_back' };
    }

    if (!/\bclipboard\b/i.test(lower)) {
      return null;
    }

    if (/\bsummarize|summary\b/i.test(lower)) return { action: 'summarize' };
    if (/\btranslate\b/i.test(lower)) {
      const langM = clean.match(/\b(?:to|into)\s+([A-Za-z]+)\b/i);
      return { action: 'translate', targetLanguage: langM?.[1]?.trim() || 'English' };
    }
    if (/\bfix\s+(?:the\s+)?grammar|grammar\s+check|correct\s+(?:the\s+)?grammar\b/i.test(lower)) {
      return { action: 'fix_grammar' };
    }
    if (/\brewrite|polish|rephrase|improve\b/i.test(lower)) return { action: 'rewrite' };
    if (/\bexplain|what\s+does\b/i.test(lower)) return { action: 'explain' };
    if (/\bread|show|check|what(?:'s|\s+is)\s+in\b/i.test(lower)) return { action: 'read' };

    return { action: 'summarize' };
  }

  static parseDiagnosticsIntent(text: string): ParsedDiagnosticsIntent | null {
    const lower = text.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim().toLowerCase();
    if (/\b(?:why\s+did\s+(?:my|the)\s+last\s+(?:command|request|task)\s+fail|what\s+was\s+(?:my|the)\s+last\s+error|explain\s+(?:the\s+)?last\s+error)\b/i.test(lower)) {
      return { type: 'why_last_failed' };
    }
    if (/\b(?:run\s+(?:self[-\s])?diagnostics|self[-\s]?diagnostics|system\s+diagnostics|diagnostic\s+report)\b/i.test(lower)) {
      return { type: 'run_diagnostics' };
    }
    return null;
  }

  static parseTaskControlIntent(text: string): ParsedTaskControlIntent | null {
    const clean = text.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    const lower = clean.toLowerCase();

    if (/^(?:please\s+)?pause\s+(?:the\s+|active\s+|current\s+)?task\b[.?!]*$/i.test(lower)) {
      return { type: 'pause' };
    }
    if (/^(?:please\s+)?(?:resume|continue)\s+(?:the\s+|last\s+|paused\s+)?task\b[.?!]*$/i.test(lower) || /^(?:please\s+)?resume\s+it\b[.?!]*$/i.test(lower)) {
      return { type: 'resume' };
    }
    if (/^(?:please\s+)?(?:cancel|abort|stop)\s+(?:the\s+|active\s+|current\s+)?task\b[.?!]*$/i.test(lower)) {
      return { type: 'cancel' };
    }
    if (/^(?:please\s+)?(?:delete|clear|purge)\s+(?:my\s+)?task\s+history\b[.?!]*$/i.test(lower)) {
      return { type: 'history_delete' };
    }
    if (
      /\b(?:show|list|view)\s+(?:my\s+)?(?:failed\s+|completed\s+)?task\s+history\b/i.test(lower) ||
      /\b(?:what\s+did\s+you\s+do|show\s+(?:my\s+)?tasks?)\s+(?:yesterday|today|recently|this\s+week)\b/i.test(lower) ||
      /\bshow\s+failed\s+tasks\b/i.test(lower)
    ) {
      let statusFilter: ParsedTaskControlIntent['statusFilter'];
      if (/\bfailed\b/i.test(lower)) statusFilter = 'failed';
      else if (/\bcompleted\b/i.test(lower)) statusFilter = 'completed';
      let sinceDaysAgo: number | undefined;
      if (/\byesterday\b/i.test(lower)) sinceDaysAgo = 2;
      else if (/\btoday\b/i.test(lower)) sinceDaysAgo = 1;
      else if (/\bthis\s+week\b/i.test(lower)) sinceDaysAgo = 7;
      return { type: 'history_query', statusFilter, sinceDaysAgo };
    }

    return null;
  }

  static parseNotificationPreferenceIntent(text: string): ParsedNotificationPreferenceIntent | null {
    const clean = text.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    const lower = clean.toLowerCase();

    if (/\b(?:pause|mute|disable|turn\s+off)\s+(?:smart\s+|proactive\s+)?notifications?\b/i.test(lower)) {
      return { notificationsEnabled: false };
    }
    if (/\b(?:resume|enable|unmute|turn\s+on)\s+(?:smart\s+|proactive\s+)?notifications?\b/i.test(lower)) {
      return { notificationsEnabled: true };
    }
    if (/\b(?:disable|turn\s+off|clear|remove)\s+quiet\s+hours\b/i.test(lower)) {
      return { clearQuietHours: true, quietHoursStart: null, quietHoursEnd: null };
    }
    const qhM = clean.match(/\bquiet\s+hours\s+(?:from\s+)?(\d{1,2}(?::\d{2})?)\s*(?:to|-)\s*(\d{1,2}(?::\d{2})?)\b/i);
    if (qhM?.[1] && qhM?.[2]) {
      const fmt = (raw: string) => {
        const [hStr, mStr = '00'] = raw.split(':');
        return `${String(Math.min(23, Number(hStr))).padStart(2, '0')}:${String(Math.min(59, Number(mStr))).padStart(2, '0')}`;
      };
      return { quietHoursStart: fmt(qhM[1]), quietHoursEnd: fmt(qhM[2]) };
    }
    return null;
  }

  static parseExtendedPcIntent(text: string): ParsedExtendedPcIntent | null {
    const clean = text.trim().replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '').trim();
    const lower = clean.toLowerCase();

    if (/^(?:please\s+)?(?:run\s+it|start\s+it|launch\s+it|run\s+(?:the|that)\s+project)$/i.test(lower)) {
      return { action: 'run_last_project' };
    }

    const projMatch = clean.match(/\b(?:open|find|locate|launch)\s+(?:my\s+)?(.+?)\s+project\b/i);
    if (projMatch?.[1]) {
      return { action: 'open_project', params: { query: projMatch[1].trim() } };
    }
    if (/\b(?:open\s+my\s+project|find\s+my\s+projects?|list\s+projects?)\b/i.test(lower)) {
      return { action: 'open_project', params: { query: '' } };
    }

    if (/\b(?:what\s+apps\s+are\s+running|list\s+running\s+apps|running\s+processes|active\s+apps)\b/i.test(lower)) {
      return { action: 'list_running_apps' };
    }

    if (/\b(?:check\s+(?:my\s+)?internet\s+connect(?:ion|ivity)|internet\s+status|am\s+i\s+(?:online|connected))\b/i.test(lower)) {
      return { action: 'net_connectivity' };
    }

    if (/\b(?:wifi\s+status|wi-fi\s+status|check\s+wifi|network\s+status)\b/i.test(lower)) {
      return { action: 'wifi_status' };
    }

    const minMatch = clean.match(/^(?:please\s+)?minimize\s+(?:the\s+)?(.+?)(?:\s+window|\s+app)?$/i);
    if (minMatch?.[1]) {
      return { action: 'minimize_app', params: { app: minMatch[1].trim() } };
    }

    const maxMatch = clean.match(/^(?:please\s+)?maximize\s+(?:the\s+)?(.+?)(?:\s+window|\s+app)?$/i);
    if (maxMatch?.[1]) {
      return { action: 'maximize_app', params: { app: maxMatch[1].trim() } };
    }

    const brightMatch = lower.match(/\b(?:set\s+)?brightness\s+(?:to\s+)?(\d{1,3})\s*%?/i);
    if (brightMatch?.[1]) {
      return { action: 'brightness_set', params: { level: Number(brightMatch[1]) } };
    }

    const mkdirMatch = clean.match(/^(?:please\s+)?create\s+(?:a\s+)?(?:folder|directory)\s+(?:named\s+|called\s+)?(.+)$/i);
    if (mkdirMatch?.[1]) {
      return { action: 'create_folder', params: { folderPath: mkdirMatch[1].trim() } };
    }

    const createFileM = clean.match(
      /^(?:please\s+)?(?:create|write|make)\s+(?:a\s+)?file\s+(?:named\s+|called\s+)?([^\s"']+)\s*(?:(?:with(?:\s+content|\s+text)?|containing|saying)\s+["']?([\s\S]+?)["']?)?$/i
    );
    if (createFileM?.[1]) {
      return {
        action: 'create_file',
        params: { filePath: createFileM[1].trim(), content: (createFileM[2] || '').trim() },
      };
    }

    const readFileM = clean.match(/^(?:please\s+)?(?:read|show|display|open)\s+(?:the\s+)?file\s+["']?([^"'\n]+?)["']?$/i);
    if (readFileM?.[1]) {
      return { action: 'read_file', params: { filePath: readFileM[1].trim() } };
    }

    const deleteFileM = clean.match(/^(?:please\s+)?(?:delete|remove)\s+(?:the\s+)?file\s+["']?([^"'\n]+?)["']?$/i);
    if (deleteFileM?.[1]) {
      return { action: 'delete_file', params: { targetPath: deleteFileM[1].trim() } };
    }

    const renameFileM = clean.match(/^(?:please\s+)?rename\s+(?:file\s+)?["']?([^\s"']+)["']?\s+to\s+["']?([^\s"']+)["']?$/i);
    if (renameFileM?.[1] && renameFileM?.[2]) {
      return { action: 'rename_file', params: { sourcePath: renameFileM[1].trim(), newName: renameFileM[2].trim() } };
    }

    const copyFileM = clean.match(/^(?:please\s+)?copy\s+(?:file\s+)?["']?([^\s"']+)["']?\s+to\s+["']?([^\s"']+)["']?$/i);
    if (copyFileM?.[1] && copyFileM?.[2] && !/\bclipboard\b/i.test(lower)) {
      return { action: 'copy_file', params: { sourcePath: copyFileM[1].trim(), destPath: copyFileM[2].trim() } };
    }

    const moveFileM = clean.match(/^(?:please\s+)?move\s+(?:file\s+)?["']?([^\s"']+)["']?\s+to\s+["']?([^\s"']+)["']?$/i);
    if (moveFileM?.[1] && moveFileM?.[2]) {
      return { action: 'move_file', params: { sourcePath: moveFileM[1].trim(), destPath: moveFileM[2].trim() } };
    }

    if (/\b(?:find|scan|check\s+for)\s+duplicate\s+files?\b/i.test(lower)) {
      const folderM = clean.match(/\bin\s+([^\s]+)$/i);
      return { action: 'duplicate_scan', params: { folderPath: folderM?.[1]?.trim() } };
    }

    if (/\b(?:organize\s+(?:my\s+)?(?:workspace\s+)?files|clean\s+up\s+workspace\s+files)\b/i.test(lower)) {
      return { action: 'organize_files', params: {} };
    }

    const mouseMoveM = lower.match(/\bmove\s+(?:the\s+)?mouse\s+(?:to\s+)?(\d{1,4})[,\s]+(\d{1,4})\b/i);
    if (mouseMoveM) {
      return { action: 'mouse_move', params: { x: Number(mouseMoveM[1]), y: Number(mouseMoveM[2]) } };
    }
    if (/\bdouble[-\s]?click\b/i.test(lower)) {
      return { action: 'mouse_double_click', params: {} };
    }
    if (/\bright[-\s]?click\b/i.test(lower)) {
      return { action: 'mouse_right_click', params: {} };
    }

    const typeMatch = clean.match(/^(?:please\s+)?type\s+["']?(.+?)["']?$/i);
    if (typeMatch?.[1] && !/\b(?:of|question|exam|test)\b/i.test(lower)) {
      return { action: 'keyboard_type', params: { text: typeMatch[1].trim() } };
    }

    const scMatch = clean.match(/^(?:please\s+)?(?:press|shortcut)\s+([a-z0-9+]+)$/i);
    if (scMatch?.[1]) {
      return { action: 'keyboard_shortcut', params: { shortcut: scMatch[1].trim().toLowerCase() } };
    }

    // Natural conversational phrasing: "Can you open my browser?" / "Could you launch VS Code?"
    const politeOpen = clean.match(
      /^(?:can\s+you\s+|could\s+you\s+|would\s+you\s+|please\s+){1,2}(?:open|launch|start)\s+(?:my\s+|the\s+)?(.+?)[?.!]*$/i
    );
    if (politeOpen?.[1]) {
      const target = politeOpen[1].trim().replace(/\s+for\s+me$/i, '').trim();
      if (!/\b(practice|pyq|mock|formulas?|analytics|revision|notes?|history|settings?|e-?mail|inbox|gmail|official\s+result|first\s+result|top\s+result)\b/i.test(target) && !/^(?:it|that|this)$/i.test(target)) {
        return { action: 'open_app', params: { app: target } };
      }
    }

    return null;
  }

  /**
   * Optional Gemini NLU classifier for natural conversational tool requests
   * that don't match strict regex patterns.
   */
  static async classifyAmbiguousToolIntent(text: string): Promise<{
    intent: 'none' | 'open_app' | 'close_app' | 'volume_set' | 'email_compose' | 'email_read' | 'memory_save';
    params?: Record<string, any>;
  }> {
    const clean = text.trim();
    if (clean.length < 8 || clean.length > 260) return { intent: 'none' };
    // Only invoke Gemini NLU if text hints at assistant action (saves latency & quota for pure JEE study Qs)
    if (!/\b(open|close|launch|browser|volume|sound|audio|email|mail|inbox|remember|note\s+this|brightness|window)\b/i.test(clean)) {
      return { intent: 'none' };
    }

    try {
      const llm = await callGeminiLlm({
        systemInstruction:
          'Classify whether the user request is a tool command or normal conversation. Return strict JSON ONLY: {"intent":"none"|"open_app"|"close_app"|"volume_set"|"email_compose"|"email_read"|"memory_save","params":{}}. Use "none" for normal study/chat questions.',
        userText: clean,
        maxTokens: 120,
        answerDepth: 'simple',
      });
      if (!llm.ok || !llm.reply) return { intent: 'none' };
      const jsonMatch = llm.reply.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return { intent: 'none' };
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed?.intent && typeof parsed.intent === 'string') {
        return { intent: parsed.intent, params: parsed.params && typeof parsed.params === 'object' ? parsed.params : {} };
      }
    } catch {
      // ignore classifier error gracefully
    }
    return { intent: 'none' };
  }
}
