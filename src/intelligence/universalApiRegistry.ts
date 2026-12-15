/**
 * JEE JARVIS 3.0 — Universal Keyless API Registry, Intelligent Query Router & Live Health Monitor
 *
 * Edge & Node compatible (uses pure fetch + AbortSignal.timeout).
 * Covers verified free keyless HTTPS public endpoints with timeouts, retries, caching,
 * strict source attribution, and technical health reporting for Diagnostics.
 */

export interface RegisteredPublicApi {
  id:
    | 'frankfurter_fx'
    | 'free_dictionary'
    | 'open_meteo_aq'
    | 'wikipedia_summary'
    | 'open_library'
    | 'spaceflight_news'
    | 'npm_registry'
    | 'github_repo';
  name: string;
  category: 'finance' | 'language' | 'weather_environment' | 'knowledge' | 'books' | 'science_news' | 'developer';
  endpointBase: string;
  docsUrl: string;
  authRequired: false;
  rateLimitNote: string;
  cacheTtlMs: number;
  timeoutMs: number;
}

export const UNIVERSAL_PUBLIC_API_REGISTRY: RegisteredPublicApi[] = [
  {
    id: 'frankfurter_fx',
    name: 'Frankfurter Central Bank FX API',
    category: 'finance',
    endpointBase: 'https://api.frankfurter.app',
    docsUrl: 'https://www.frankfurter.app/docs/',
    authRequired: false,
    rateLimitNote: 'Keyless ECB exchange rates; cached 10 min',
    cacheTtlMs: 10 * 60_000,
    timeoutMs: 4500,
  },
  {
    id: 'free_dictionary',
    name: 'Free Dictionary API',
    category: 'language',
    endpointBase: 'https://api.dictionaryapi.dev/api/v2/entries/en',
    docsUrl: 'https://dictionaryapi.dev/',
    authRequired: false,
    rateLimitNote: 'Keyless English definitions; cached 1 hr',
    cacheTtlMs: 60 * 60_000,
    timeoutMs: 4000,
  },
  {
    id: 'open_meteo_aq',
    name: 'Open-Meteo Air Quality & Weather',
    category: 'weather_environment',
    endpointBase: 'https://air-quality-api.open-meteo.com/v1/air-quality',
    docsUrl: 'https://open-meteo.com/en/docs/air-quality-api',
    authRequired: false,
    rateLimitNote: 'Non-commercial free tier (10k req/day); cached 10 min',
    cacheTtlMs: 10 * 60_000,
    timeoutMs: 4500,
  },
  {
    id: 'wikipedia_summary',
    name: 'Wikipedia REST Summary API',
    category: 'knowledge',
    endpointBase: 'https://en.wikipedia.org/api/rest_v1/page/summary',
    docsUrl: 'https://en.wikipedia.org/api/rest_v1/',
    authRequired: false,
    rateLimitNote: 'Keyless REST API; cached 30 min',
    cacheTtlMs: 30 * 60_000,
    timeoutMs: 4500,
  },
  {
    id: 'open_library',
    name: 'Open Library Books Search API',
    category: 'books',
    endpointBase: 'https://openlibrary.org/search.json',
    docsUrl: 'https://openlibrary.org/developers/api',
    authRequired: false,
    rateLimitNote: 'Keyless Open Library index; cached 1 hr',
    cacheTtlMs: 60 * 60_000,
    timeoutMs: 5000,
  },
  {
    id: 'spaceflight_news',
    name: 'Spaceflight News API v4',
    category: 'science_news',
    endpointBase: 'https://api.spaceflightnewsapi.net/v4/articles/',
    docsUrl: 'https://api.spaceflightnewsapi.net/v4/docs/',
    authRequired: false,
    rateLimitNote: 'Keyless NASA/ISRO/Space news feed; cached 5 min',
    cacheTtlMs: 5 * 60_000,
    timeoutMs: 4500,
  },
  {
    id: 'npm_registry',
    name: 'npm Registry Metadata API',
    category: 'developer',
    endpointBase: 'https://registry.npmjs.org',
    docsUrl: 'https://github.com/npm/registry/blob/master/docs/REGISTRY-API.md',
    authRequired: false,
    rateLimitNote: 'Keyless package metadata; cached 15 min',
    cacheTtlMs: 15 * 60_000,
    timeoutMs: 4500,
  },
  {
    id: 'github_repo',
    name: 'GitHub Public Repository API',
    category: 'developer',
    endpointBase: 'https://api.github.com/repos',
    docsUrl: 'https://docs.github.com/en/rest',
    authRequired: false,
    rateLimitNote: 'Unauthenticated 60 req/hr per IP; cached 15 min',
    cacheTtlMs: 15 * 60_000,
    timeoutMs: 4500,
  },
];

interface ApiMetricState {
  successCount: number;
  failureCount: number;
  cacheHits: number;
  totalLatencyMs: number;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastSuccessAt: string | null;
}

const apiMetrics = new Map<string, ApiMetricState>();
const apiCache = new Map<string, { value: UniversalApiExecutionResult; expiresAt: number }>();

function getMetric(id: string): ApiMetricState {
  let m = apiMetrics.get(id);
  if (!m) {
    m = {
      successCount: 0,
      failureCount: 0,
      cacheHits: 0,
      totalLatencyMs: 0,
      lastLatencyMs: null,
      lastError: null,
      lastSuccessAt: null,
    };
    apiMetrics.set(id, m);
  }
  return m;
}

function recordApiOutcome(id: string, ok: boolean, latencyMs: number, error?: string, cached = false) {
  const m = getMetric(id);
  if (cached) {
    m.cacheHits += 1;
    return;
  }
  if (ok) {
    m.successCount += 1;
    m.totalLatencyMs += latencyMs;
    m.lastLatencyMs = latencyMs;
    m.lastError = null;
    m.lastSuccessAt = new Date().toISOString();
  } else {
    m.failureCount += 1;
    m.lastLatencyMs = latencyMs;
    m.lastError = error || 'Upstream API error';
  }
}

export interface UniversalApiExecutionResult {
  matched: boolean;
  ok: boolean;
  providerId?: RegisteredPublicApi['id'];
  providerName?: string;
  sourceUrl?: string;
  reply?: string;
  freshness?: 'fresh' | 'cached' | 'stale';
  verificationStatus?: 'verified' | 'unverified';
  retrievedAt: string;
  cached?: boolean;
  error?: string;
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number, headers: Record<string, string> = {}) {
  let lastErr: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'JEE-JARVIS/3.0',
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        if ((res.status === 429 || res.status >= 500) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        return { ok: false, status: res.status, error: lastErr, data: null as any };
      }
      const data = await res.json().catch(() => null);
      return { ok: true, status: res.status, data };
    } catch (err: any) {
      lastErr = err?.message || 'Network timeout';
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      return { ok: false, status: 502, error: lastErr, data: null as any };
    }
  }
  return { ok: false, status: 502, error: lastErr || 'API failure', data: null as any };
}

const CURRENCY_ALIASES: Record<string, string> = {
  usd: 'USD',
  dollar: 'USD',
  dollars: 'USD',
  inr: 'INR',
  rupee: 'INR',
  rupees: 'INR',
  eur: 'EUR',
  euro: 'EUR',
  euros: 'EUR',
  gbp: 'GBP',
  pound: 'GBP',
  pounds: 'GBP',
  jpy: 'JPY',
  yen: 'JPY',
  aud: 'AUD',
  cad: 'CAD',
  sgd: 'SGD',
  chf: 'CHF',
  aed: 'AED',
};

function parseCurrencyConversionIntent(text: string): { amount: number; from: string; to: string } | null {
  const m = text.match(
    /(?:convert\s+|what\s+is\s+|how\s+much\s+is\s+)?(\d+(?:\.\d+)?)?\s*\b(usd|dollars?|inr|rupees?|eur|euros?|gbp|pounds?|jpy|yen|aud|cad|sgd|chf|aed)\b\s+(?:to|in|into)\s+\b(usd|dollars?|inr|rupees?|eur|euros?|gbp|pounds?|jpy|yen|aud|cad|sgd|chf|aed)\b/i
  );
  if (!m) return null;
  const amount = m[1] ? Number(m[1]) : 1;
  const from = CURRENCY_ALIASES[m[2].toLowerCase()];
  const to = CURRENCY_ALIASES[m[3].toLowerCase()];
  if (!from || !to || !Number.isFinite(amount) || amount <= 0 || amount > 1e12) return null;
  return { amount, from, to };
}

export async function routeAndFetchUniversalApi(
  rawQuery: string,
  opts: { disableNetwork?: boolean } = {}
): Promise<UniversalApiExecutionResult> {
  const query = (rawQuery || '').trim();
  const nowIso = new Date().toISOString();
  if (!query) return { matched: false, ok: false, retrievedAt: nowIso };

  // 1. Live Currency Conversion via Frankfurter ECB API
  const fx = parseCurrencyConversionIntent(query);
  if (fx) {
    const api = UNIVERSAL_PUBLIC_API_REGISTRY.find((a) => a.id === 'frankfurter_fx')!;
    if (fx.from === fx.to) {
      return {
        matched: true,
        ok: true,
        providerId: api.id,
        providerName: api.name,
        sourceUrl: api.docsUrl,
        reply: `${fx.amount} ${fx.from} equals ${fx.amount} ${fx.to}.`,
        freshness: 'fresh',
        verificationStatus: 'verified',
        retrievedAt: nowIso,
      };
    }
    const cacheKey = `fx:${fx.from}:${fx.to}:${fx.amount}`;
    const hit = apiCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      recordApiOutcome(api.id, true, 0, undefined, true);
      return { ...hit.value, cached: true, freshness: 'cached' };
    }
    if (opts.disableNetwork) {
      return {
        matched: true,
        ok: false,
        providerId: api.id,
        providerName: api.name,
        retrievedAt: nowIso,
        verificationStatus: 'unverified',
        error: 'Network disabled for live FX verification.',
      };
    }
    const t0 = Date.now();
    const res = await fetchJsonWithTimeout(
      `${api.endpointBase}/latest?amount=${encodeURIComponent(String(fx.amount))}&from=${encodeURIComponent(fx.from)}&to=${encodeURIComponent(fx.to)}`,
      api.timeoutMs
    );
    const lat = Date.now() - t0;
    const rateVal = res.data?.rates?.[fx.to];
    if (!res.ok || typeof rateVal !== 'number') {
      recordApiOutcome(api.id, false, lat, res.error || 'Unsupported currency pair');
      return {
        matched: true,
        ok: false,
        providerId: api.id,
        providerName: api.name,
        retrievedAt: nowIso,
        verificationStatus: 'unverified',
        reply: `I couldn't verify the live exchange rate for ${fx.from} to ${fx.to} right now because the FX service did not respond.`,
        error: res.error,
      };
    }
    recordApiOutcome(api.id, true, lat);
    const out: UniversalApiExecutionResult = {
      matched: true,
      ok: true,
      providerId: api.id,
      providerName: api.name,
      sourceUrl: `https://www.frankfurter.app/latest?from=${fx.from}&to=${fx.to}`,
      reply: `Based on European Central Bank reference rates (${res.data.date || 'latest'}), **${fx.amount.toLocaleString('en-US')} ${fx.from}** = **${rateVal.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${fx.to}**.`,
      freshness: 'fresh',
      verificationStatus: 'verified',
      retrievedAt: nowIso,
    };
    apiCache.set(cacheKey, { value: out, expiresAt: Date.now() + api.cacheTtlMs });
    return out;
  }

  // 2. Dictionary Definition Lookup
  const dictMatch = query.match(/^(?:define|definition\s+of|meaning\s+of|dictionary)\s+([a-zA-Z-]{2,40})\??$/i);
  if (dictMatch) {
    const word = dictMatch[1].toLowerCase();
    const api = UNIVERSAL_PUBLIC_API_REGISTRY.find((a) => a.id === 'free_dictionary')!;
    const cacheKey = `dict:${word}`;
    const hit = apiCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      recordApiOutcome(api.id, true, 0, undefined, true);
      return { ...hit.value, cached: true, freshness: 'cached' };
    }
    if (!opts.disableNetwork) {
      const t0 = Date.now();
      const res = await fetchJsonWithTimeout(`${api.endpointBase}/${encodeURIComponent(word)}`, api.timeoutMs);
      const lat = Date.now() - t0;
      const entry = Array.isArray(res.data) ? res.data[0] : null;
      const meaning = entry?.meanings?.[0];
      const def = meaning?.definitions?.[0]?.definition;
      if (res.ok && def) {
        recordApiOutcome(api.id, true, lat);
        const pos = meaning?.partOfSpeech ? ` (${meaning.partOfSpeech})` : '';
        const example = meaning?.definitions?.[0]?.example ? ` Example: "${meaning.definitions[0].example}"` : '';
        const out: UniversalApiExecutionResult = {
          matched: true,
          ok: true,
          providerId: api.id,
          providerName: api.name,
          sourceUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`,
          reply: `**${entry.word || word}**${pos}: ${def}${example}`,
          freshness: 'fresh',
          verificationStatus: 'verified',
          retrievedAt: nowIso,
        };
        apiCache.set(cacheKey, { value: out, expiresAt: Date.now() + api.cacheTtlMs });
        return out;
      }
      recordApiOutcome(api.id, false, lat, res.error || 'Word not found');
    }
  }

  // 3. npm Package Version Lookup
  const npmMatch = query.match(/^(?:latest\s+version\s+of\s+npm\s+package|npm\s+package|npm\s+version)\s+([@a-zA-Z0-9._/-]{1,80})\??$/i);
  if (npmMatch) {
    const pkg = npmMatch[1].trim();
    const api = UNIVERSAL_PUBLIC_API_REGISTRY.find((a) => a.id === 'npm_registry')!;
    const cacheKey = `npm:${pkg}`;
    const hit = apiCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      recordApiOutcome(api.id, true, 0, undefined, true);
      return { ...hit.value, cached: true, freshness: 'cached' };
    }
    if (!opts.disableNetwork) {
      const t0 = Date.now();
      const res = await fetchJsonWithTimeout(`${api.endpointBase}/${encodeURIComponent(pkg)}/latest`, api.timeoutMs);
      const lat = Date.now() - t0;
      if (res.ok && res.data?.version) {
        recordApiOutcome(api.id, true, lat);
        const out: UniversalApiExecutionResult = {
          matched: true,
          ok: true,
          providerId: api.id,
          providerName: api.name,
          sourceUrl: `https://www.npmjs.com/package/${encodeURIComponent(pkg)}`,
          reply: `The latest published npm version of **${res.data.name || pkg}** is **v${res.data.version}**${res.data.description ? ` — ${res.data.description}` : ''}.`,
          freshness: 'fresh',
          verificationStatus: 'verified',
          retrievedAt: nowIso,
        };
        apiCache.set(cacheKey, { value: out, expiresAt: Date.now() + api.cacheTtlMs });
        return out;
      }
      recordApiOutcome(api.id, false, lat, res.error || 'Package not found');
    }
  }

  // 4. GitHub Repository Lookup
  const ghMatch = query.match(/^(?:github\s+repo|github\s+stats)\s+([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)\??$/i);
  if (ghMatch) {
    const slug = ghMatch[1].trim();
    const api = UNIVERSAL_PUBLIC_API_REGISTRY.find((a) => a.id === 'github_repo')!;
    const cacheKey = `gh:${slug}`;
    const hit = apiCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      recordApiOutcome(api.id, true, 0, undefined, true);
      return { ...hit.value, cached: true, freshness: 'cached' };
    }
    if (!opts.disableNetwork) {
      const t0 = Date.now();
      const res = await fetchJsonWithTimeout(`${api.endpointBase}/${slug}`, api.timeoutMs);
      const lat = Date.now() - t0;
      if (res.ok && res.data?.full_name) {
        recordApiOutcome(api.id, true, lat);
        const out: UniversalApiExecutionResult = {
          matched: true,
          ok: true,
          providerId: api.id,
          providerName: api.name,
          sourceUrl: res.data.html_url || `https://github.com/${slug}`,
          reply: `**${res.data.full_name}**: ${res.data.description || 'Public GitHub repository'}. Stars: ${Number(res.data.stargazers_count || 0).toLocaleString()}, Language: ${res.data.language || 'Multiple'}.`,
          freshness: 'fresh',
          verificationStatus: 'verified',
          retrievedAt: nowIso,
        };
        apiCache.set(cacheKey, { value: out, expiresAt: Date.now() + api.cacheTtlMs });
        return out;
      }
      recordApiOutcome(api.id, false, lat, res.error || 'Repository not found');
    }
  }

  return { matched: false, ok: false, retrievedAt: nowIso };
}

export function getUniversalApiTechnicalHealthReport() {
  return {
    generatedAt: new Date().toISOString(),
    registryCount: UNIVERSAL_PUBLIC_API_REGISTRY.length,
    cacheEntries: apiCache.size,
    apis: UNIVERSAL_PUBLIC_API_REGISTRY.map((api) => {
      const m = getMetric(api.id);
      const total = m.successCount + m.failureCount;
      const avgLatencyMs = m.successCount > 0 ? Math.round(m.totalLatencyMs / m.successCount) : m.lastLatencyMs;
      return {
        id: api.id,
        name: api.name,
        category: api.category,
        authRequired: api.authRequired,
        rateLimitNote: api.rateLimitNote,
        status: m.failureCount > 0 && m.successCount === 0 ? 'degraded' : 'ready',
        calls: total,
        successRatePct: total > 0 ? Math.round((m.successCount / total) * 100) : 100,
        cacheHits: m.cacheHits,
        avgLatencyMs,
        lastError: m.lastError,
        lastSuccessAt: m.lastSuccessAt,
      };
    }),
  };
}
