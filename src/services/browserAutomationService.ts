/**
 * JEE JARVIS — SSRF-Hardened Browser Automation & Web Reader Service
 *
 * Capabilities:
 * - Validates external http/https URLs and blocks loopback/RFC1918/link-local/metadata IPs
 * - Fetches & reads permitted public webpages, extracts clean text & clickable links
 * - Detects CAPTCHA, login walls, and paywalls honestly (never bypasses protections)
 * - Runs web searches and persists results in SessionTaskContext for referential follow-ups
 *   like "open the official result", "open it", or "summarize that page"
 */

import dns from 'dns/promises';
import net from 'net';
import { getJarvisDatabase } from '../db/jarvisDatabase';
import { ResearchManager } from '../managers/researchManager';
import { DiagnosticsService } from './diagnosticsService';
import type { BrowserPageExtraction, VerifiedSourceRef } from '../types';

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (clean === '::1' || clean === '0:0:0:0:0:0:0:1' || clean === '::') return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice(7));
  }
  if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) {
    return true;
  }
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  return false;
}

export async function validateSafeExternalUrl(rawUrl: string): Promise<{ ok: true; parsed: URL } | { ok: false; error: string }> {
  let candidate = (rawUrl || '').trim();
  if (!candidate) return { ok: false, error: 'URL is empty.' };
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// web URLs are permitted.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'Blocked internal or local network hostname for security.' };
  }
  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    return { ok: false, error: 'Blocked private or reserved IP address.' };
  }

  try {
    const lookups = await dns.lookup(host, { all: true });
    if (lookups.some((entry) => isPrivateOrReservedIp(entry.address))) {
      return { ok: false, error: 'Target hostname resolves to a private or restricted IP address.' };
    }
  } catch {
    // Allow DNS failures to surface cleanly as fetch errors if offline or unresolvable
  }

  return { ok: true, parsed };
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function extractHtmlReadableData(html: string, baseUrl: string): {
  title: string;
  textContent: string;
  links: Array<{ text: string; url: string }>;
  restrictedReason: BrowserPageExtraction['restrictedReason'];
} {
  const lower = html.toLowerCase();
  let restrictedReason: BrowserPageExtraction['restrictedReason'] = null;

  if (
    /\b(cf-challenge|g-recaptcha|h-captcha|verify you are human|captcha-form|enable javascript and cookies to continue)\b/i.test(
      lower
    )
  ) {
    restrictedReason = 'captcha_detected';
  } else if (
    /\b(subscribe to continue reading|subscription required|sign in to continue reading|log in to view this page|member-only story)\b/i.test(
      lower
    )
  ) {
    restrictedReason = 'paywall_or_login_required';
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeHtmlEntities((titleMatch?.[1] || '').replace(/\s+/g, ' ').trim()).slice(0, 200);

  const links: Array<{ text: string; url: string }> = [];
  const linkRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null && links.length < 15) {
    try {
      const abs = new URL(m[1], baseUrl).toString();
      if (!/^https?:\/\//i.test(abs)) continue;
      const label = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 100);
      if (label.length >= 3 && !links.some((l) => l.url === abs)) {
        links.push({ text: label, url: abs });
      }
    } catch {
      // ignore invalid relative link
    }
  }

  const stripped = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );

  return {
    title: title || new URL(baseUrl).hostname,
    textContent: stripped.slice(0, 12000),
    links,
    restrictedReason,
  };
}

export class BrowserAutomationService {
  static async fetchPublicPage(rawUrl: string, sessionId?: string): Promise<BrowserPageExtraction> {
    const check = await validateSafeExternalUrl(rawUrl);
    if (!check.ok) {
      DiagnosticsService.recordError({
        category: 'browser',
        source: 'validateSafeExternalUrl',
        severity: 'warn',
        message: check.error,
        notifyIfRepeated: false,
      });
      return {
        ok: false,
        url: rawUrl,
        finalUrl: rawUrl,
        title: '',
        textContent: '',
        links: [],
        restrictedReason: 'ssrf_blocked',
        error: check.error,
      };
    }

    const targetUrl = check.parsed.toString();
    try {
      const response = await fetch(targetUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'JEE-JARVIS-Assistant/2.0 (Educational Web Reader)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        },
        signal: AbortSignal.timeout(8000),
      });

      // Handle redirects safely with SSRF validation on Location header
      let activeRes = response;
      let finalUrl = targetUrl;
      let hops = 0;
      while (activeRes.status >= 300 && activeRes.status < 400 && hops < 3) {
        const loc = activeRes.headers.get('location');
        if (!loc) break;
        const resolved = new URL(loc, finalUrl).toString();
        const hopCheck = await validateSafeExternalUrl(resolved);
        if (!hopCheck.ok) {
          return {
            ok: false,
            url: targetUrl,
            finalUrl: resolved,
            title: '',
            textContent: '',
            links: [],
            restrictedReason: 'ssrf_blocked',
            error: `Redirect blocked: ${hopCheck.error}`,
          };
        }
        finalUrl = hopCheck.parsed.toString();
        activeRes = await fetch(finalUrl, {
          method: 'GET',
          redirect: 'manual',
          headers: { 'User-Agent': 'JEE-JARVIS-Assistant/2.0 (Educational Web Reader)' },
          signal: AbortSignal.timeout(8000),
        });
        hops += 1;
      }

      if (activeRes.status === 401 || activeRes.status === 403) {
        const bodySnippet = await activeRes.text().catch(() => '');
        const isCaptcha = /captcha|cloudflare|cf-challenge/i.test(bodySnippet);
        return {
          ok: false,
          url: targetUrl,
          finalUrl,
          title: '',
          textContent: '',
          links: [],
          restrictedReason: isCaptcha ? 'captcha_detected' : 'paywall_or_login_required',
          error: isCaptcha
            ? 'This webpage is protected by a CAPTCHA verification check and cannot be bypassed automatically.'
            : `Access restricted (HTTP ${activeRes.status}). This page may require authentication or block automated readers.`,
        };
      }

      if (!activeRes.ok) {
        return {
          ok: false,
          url: targetUrl,
          finalUrl,
          title: '',
          textContent: '',
          links: [],
          restrictedReason: 'fetch_failed',
          error: `Webpage returned HTTP ${activeRes.status}.`,
        };
      }

      const contentType = (activeRes.headers.get('content-type') || '').toLowerCase();
      const rawText = (await activeRes.text()).slice(0, 250_000);
      if (contentType.includes('text/plain') || contentType.includes('application/json')) {
        if (sessionId) {
          getJarvisDatabase().upsertSessionTaskContext(sessionId, { lastOpenedUrl: finalUrl });
        }
        return {
          ok: true,
          url: targetUrl,
          finalUrl,
          title: new URL(finalUrl).hostname,
          textContent: rawText.slice(0, 12000),
          links: [],
          restrictedReason: null,
        };
      }

      const extracted = extractHtmlReadableData(rawText, finalUrl);
      if (extracted.restrictedReason) {
        return {
          ok: false,
          url: targetUrl,
          finalUrl,
          title: extracted.title,
          textContent: '',
          links: [],
          restrictedReason: extracted.restrictedReason,
          error:
            extracted.restrictedReason === 'captcha_detected'
              ? 'This webpage presents a CAPTCHA check and cannot be bypassed automatically.'
              : 'This webpage appears to require a login or subscription.',
        };
      }

      if (sessionId) {
        getJarvisDatabase().upsertSessionTaskContext(sessionId, { lastOpenedUrl: finalUrl });
      }

      return {
        ok: true,
        url: targetUrl,
        finalUrl,
        title: extracted.title,
        textContent: extracted.textContent,
        links: extracted.links,
        restrictedReason: null,
      };
    } catch (err: any) {
      const msg = err?.message || 'Unable to fetch webpage.';
      DiagnosticsService.recordError({
        category: 'browser',
        source: 'fetchPublicPage',
        severity: 'error',
        message: msg,
        notifyIfRepeated: false,
      });
      return {
        ok: false,
        url: targetUrl,
        finalUrl: targetUrl,
        title: '',
        textContent: '',
        links: [],
        restrictedReason: 'fetch_failed',
        error: msg,
      };
    }
  }

  static selectOfficialResult(
    results: Array<{ title: string; url: string; domain?: string; snippet?: string }>,
    queryHint?: string
  ): { title: string; url: string; domain?: string; snippet?: string } | null {
    if (!results || results.length === 0) return null;
    const hintTokens = (queryHint || '')
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !/^(official|site|website|portal|page|result|open)$/.test(t));

    const scored = results.map((r) => {
      const u = (r.url || '').toLowerCase();
      let d = (r.domain || '').toLowerCase();
      let pathname = '';
      try {
        const parsed = new URL(r.url);
        if (!d) d = parsed.hostname.toLowerCase();
        pathname = parsed.pathname || '/';
      } catch {
        // ignore URL parse error
      }
      const titleLower = (r.title || '').toLowerCase();
      let score = 0;
      if (/\.(gov|gov\.in|nic\.in|edu|ac\.in)\b/.test(d)) score += 12;
      else if (/\.org\b/.test(d) && !/^blog\./.test(d)) score += 6;
      if (/\b(official|nta|isro|nasa|josaa|tnea|jeemain|arxiv|wikipedia|github|docs\.)\b/.test(u) || /\bofficial\b/.test(titleLower)) score += 8;
      if (/^(blog|forum|community|medium|reddit)\b/.test(d)) score -= 5;
      if (pathname === '/' || pathname === '') score += 3;
      for (const tok of hintTokens) {
        if (d.includes(tok)) score += 5;
        if (titleLower.includes(tok)) score += 2;
      }
      return { item: r, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored[0]?.item || results[0];
  }

  static async searchWebAndStore(params: {
    query: string;
    sessionId: string;
    useGeminiGrounding?: boolean;
  }): Promise<{
    ok: boolean;
    results: Array<{ title: string; url: string; domain?: string; snippet?: string }>;
    sources: VerifiedSourceRef[];
    summary: string;
  }> {
    const report = await ResearchManager.conductResearch({
      query: params.query,
      mode: 'QUICK_SEARCH',
      useGeminiGrounding: params.useGeminiGrounding,
    });

    const mappedResults = report.sources
      .filter((s) => Boolean(s.sourceUrl))
      .map((s) => {
        let domain = '';
        try {
          domain = new URL(s.sourceUrl!).hostname;
        } catch {
          domain = '';
        }
        return {
          title: s.sourceName,
          url: s.sourceUrl!,
          domain,
          snippet: report.claims.find((c) => c.supportingSourceIds.includes(s.id))?.claim || '',
        };
      });

    if (mappedResults.length > 0) {
      getJarvisDatabase().upsertSessionTaskContext(params.sessionId, {
        lastSearchResults: mappedResults,
        lastCommand: `search ${params.query}`,
      });
    }

    return {
      ok: report.ok,
      results: mappedResults,
      sources: report.sources,
      summary: report.consensusSummary,
    };
  }
}
