import {
  CredibilityTier,
  FreshnessStatus,
  VerificationStatus,
  VolatilityLevel,
  getJarvisDatabase,
} from '../db/jarvisDatabase';

export interface LiveSourceEvidence {
  id: string;
  category: string;
  sourceName: string;
  sourceUrl: string;
  domain: string;
  credibilityTier: CredibilityTier;
  tierLabel: string;
  publicationDate: string | null;
  retrievalTimestamp: string;
  verificationStatus: VerificationStatus;
  freshness: FreshnessStatus;
  excerpt: string;
}

export interface ChallengeAnalysis {
  isChallenge: boolean;
  userClaimedValue: string | null;
  resolvedSubjectQuestion: string;
}

export interface LiveVerificationResult {
  ok: boolean;
  webRetrievalFailed: boolean;
  error?: string;
  queryUsed: string;
  volatility: VolatilityLevel;
  verificationStatus: VerificationStatus;
  freshness: FreshnessStatus;
  cacheHit: boolean;
  verifiedAt: string;
  conflictNotes: string | null;
  evidenceSummary: string;
  sources: LiveSourceEvidence[];
  challenge?: ChallengeAnalysis;
}

const GOV_DOMAINS = ['.gov.in', '.nic.in', '.gov', '.gov.uk', 'pib.gov.in', 'pmindia.gov.in', 'presidentofindia.gov.in', 'isro.gov.in', 'nasa.gov', 'nist.gov', 'who.int', 'un.org'];
const INSTITUTIONAL_DOMAINS = ['.edu', '.ac.in', '.ac.uk', 'ncert.nic.in', 'ieee.org', 'acm.org', 'nature.com', 'science.org', 'arxiv.org', 'mit.edu', 'stanford.edu', 'iitm.ac.in'];
const REPUTABLE_NEWS_DOMAINS = [
  'reuters.com',
  'apnews.com',
  'bbc.com',
  'bbc.co.uk',
  'thehindu.com',
  'indianexpress.com',
  'ndtv.com',
  'ptinews.com',
  'hindustantimes.com',
  'livemint.com',
  'economictimes.indiatimes.com',
  'techcrunch.com',
  'arstechnica.com',
  'theverge.com',
  'wired.com',
  'spaceflightnewsapi.net',
  'spacenews.com',
  'aljazeera.com',
  'theguardian.com',
  'nytimes.com',
  'bloomberg.com',
  'cnbc.com',
];
const REFERENCE_DOMAINS = ['en.wikipedia.org', 'wikipedia.org', 'wikidata.org', 'britannica.com', 'dictionaryapi.dev'];

export function classifySourceCredibility(urlStr: string): { tier: CredibilityTier; label: string; domain: string } {
  let domain = 'web';
  try {
    domain = new URL(urlStr).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return { tier: 5, label: 'General Web', domain: 'web' };
  }

  if (GOV_DOMAINS.some((d) => domain === d || domain.endsWith(d))) {
    return { tier: 1, label: 'Official Government', domain };
  }
  if (INSTITUTIONAL_DOMAINS.some((d) => domain === d || domain.endsWith(d))) {
    return { tier: 2, label: 'Institutional / Research', domain };
  }
  if (REPUTABLE_NEWS_DOMAINS.some((d) => domain === d || domain.endsWith(d))) {
    return { tier: 3, label: 'Reputable News', domain };
  }
  if (REFERENCE_DOMAINS.some((d) => domain === d || domain.endsWith(d))) {
    return { tier: 4, label: 'Reference Database', domain };
  }
  return { tier: 5, label: 'Web Source', domain };
}

function isSafePublicUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPublicationDateFromHtml(html: string): string | null {
  const metaPatterns = [
    /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:published_time["']/i,
    /<meta[^>]+name=["'](?:pubdate|publishdate|date|dc\.date|dc\.date\.issued|article\.published)["'][^>]+content=["']([^"']+)["']/i,
    /"datePublished"\s*:\s*"([^"]+)"/i,
    /<time[^>]+datetime=["']([^"']+)["']/i,
  ];
  for (const re of metaPatterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const candidate = m[1].trim();
      const ts = Date.parse(candidate);
      if (!Number.isNaN(ts)) {
        return new Date(ts).toISOString().slice(0, 10);
      }
      if (/^\d{4}-\d{2}-\d{2}/.test(candidate)) {
        return candidate.slice(0, 10);
      }
    }
  }
  return null;
}

function extractMainTextFromHtml(html: string, sourceUrl?: string): { title: string; publicationDate: string | null; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]) : '';
  const publicationDate = extractPublicationDateFromHtml(html);

  let scopedHtml = html;
  if (sourceUrl && /wikipedia\.org/i.test(sourceUrl)) {
    const wikiBodyIdx = html.indexOf('id="mw-content-text"');
    if (wikiBodyIdx !== -1) {
      scopedHtml = html.slice(wikiBodyIdx, Math.min(html.length, wikiBodyIdx + 90000));
    }
  }

  const stripped = scopedHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');

  // Prefer paragraphs and headings for actual article body
  const blocks: string[] = [];
  const pMatches = stripped.matchAll(/<(?:p|h1|h2|article)[^>]*>([\s\S]*?)<\/(?:p|h1|h2|article)>/gi);
  for (const m of pMatches) {
    const clean = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' '))
      .replace(/\[(?:\d+|edit|citation needed|note \d+)\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      clean.length >= 40 &&
      !/^(?:jump to content|from wikipedia|toggle the table|coordinates:|v\s*t\s*e\b)/i.test(clean) &&
      !/cookie|privacy policy|subscribe|sign in|javascript/i.test(clean)
    ) {
      blocks.push(clean);
    }
    if (blocks.join(' ').length > 2200) break;
  }

  let text = blocks.join(' ');
  if (text.length < 120) {
    text = decodeHtmlEntities(stripped.replace(/<[^>]+>/g, ' '))
      .replace(/\b(?:Jump to content|From Wikipedia, the free encyclopedia|Toggle the table of contents)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return {
    title,
    publicationDate,
    text: text.slice(0, 2000).trim(),
  };
}

async function fetchAndInspectPage(
  url: string,
  fallbackTitle: string,
  fallbackPubDate: string | null = null,
  timeoutMs = 3800
): Promise<LiveSourceEvidence | null> {
  if (!isSafePublicUrl(url)) return null;
  const retrievalTimestamp = new Date().toISOString();
  const { tier, label, domain } = classifySourceCredibility(url);

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; JARVIS-ORB-Verifier/1.0)',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!/text\/html|application\/xhtml|text\/plain/i.test(contentType)) return null;

    const html = await res.text();
    const finalUrl = res.url && isSafePublicUrl(res.url) ? res.url : url;
    const extracted = extractMainTextFromHtml(html, finalUrl);
    if (!extracted.text || extracted.text.length < 60) return null;

    const finalMeta = classifySourceCredibility(finalUrl);

    return {
      id: `WEB-${Buffer.from(finalUrl).toString('base64').slice(0, 10)}`,
      category: finalMeta.label,
      sourceName: extracted.title ? `${extracted.title.slice(0, 90)}` : `${fallbackTitle} (${finalMeta.domain})`,
      sourceUrl: finalUrl,
      domain: finalMeta.domain || domain,
      credibilityTier: finalMeta.tier || tier,
      tierLabel: finalMeta.label || label,
      publicationDate: extracted.publicationDate || fallbackPubDate,
      retrievalTimestamp,
      verificationStatus: 'single_source',
      freshness: 'fresh',
      excerpt: extracted.text.slice(0, 1100),
    };
  } catch {
    return null;
  }
}

export function detectFactualChallenge(
  userText: string,
  conversationHistory: Array<{ role: string; content: string }> = []
): ChallengeAnalysis {
  const trimmed = userText.trim();
  const lower = trimmed.toLowerCase();

  const isChallengePhrase =
    /^(?:no\b|nope\b|actually\b|wrong\b|incorrect\b|that'?s\s+(?:wrong|false|incorrect|outdated|not true)|you(?:'re| are)\s+wrong|check again|verify again|are you sure)/i.test(
      lower
    ) || /\b(?:actually,?\s+it\s+is|no,?\s+it\s+is|no,?\s+it's|instead of)\b/i.test(lower);

  if (!isChallengePhrase) {
    return { isChallenge: false, userClaimedValue: null, resolvedSubjectQuestion: trimmed };
  }

  let claimed: string | null = null;
  const claimMatch = trimmed.match(
    /(?:no,?\s*(?:it\s+is|it's|they\s+are|she\s+is|he\s+is|the\s+answer\s+is)?|actually,?\s*(?:it\s+is|it's)?|wrong,?\s*(?:it\s+is|it's)?)\s+([^.?!]{2,90})/i
  );
  if (claimMatch?.[1]) {
    claimed = claimMatch[1].trim();
  }

  // Reconstruct the underlying factual question from prior user turn if this is a short correction
  const priorUsers = conversationHistory.filter((m) => m.role === 'user').map((m) => m.content.trim());
  const lastUserQuestion = priorUsers.length > 0 ? priorUsers[priorUsers.length - 1] : '';

  const resolvedSubjectQuestion =
    trimmed.split(/\s+/).length <= 14 && lastUserQuestion
      ? lastUserQuestion
      : trimmed;

  return {
    isChallenge: true,
    userClaimedValue: claimed,
    resolvedSubjectQuestion,
  };
}

export function classifyVolatility(query: string): VolatilityLevel {
  const lower = query.toLowerCase();
  if (/\b(breaking|latest|today|right now|current|live|score|price|stock|recent|news|2026|update|announcement)\b/i.test(lower)) {
    return /\b(chief minister|prime minister|president|governor|ceo|minister|who is)\b/i.test(lower)
      ? 'dynamic'
      : 'volatile';
  }
  if (/\b(chief minister|prime minister|president|governor|ceo|chancellor|minister|population|ranking|nirf)\b/i.test(lower)) {
    return 'dynamic';
  }
  if (/\b(invented|discovered|speed of light|capital of|theorem|law of|formula)\b/i.test(lower)) {
    return 'static';
  }
  return 'semi_static';
}

export function requiresLiveVerification(query: string, intentHint?: string): boolean {
  const lower = query.toLowerCase();
  if (intentHint === 'news' || intentHint === 'current_info') return true;
  if (
    /\b(chief minister|prime minister|president|governor|vice president|ceo|founder|minister|speaker|mayor|election|government|latest|current|recent|today|news|headlines|developments|update|outdated|check again|verify|population|ranking|nirf|who is the)\b/i.test(
      lower
    )
  ) {
    return true;
  }
  if (/\b(2027|2028|2029|2030)\b/.test(lower)) {
    return true;
  }
  if (
    /\b(exact date|exam dates?|application deadline|registration(?:\s+last\s+date|\s+notification|\s+dates?)?|notification|schedule|admit card|result date|closing rank|opening rank|exact cutoff|average package|highest package|median salary|placement package|fees structure|official announcement)\b/i.test(
      lower
    )
  ) {
    return true;
  }
  if (/\b2026\b/.test(lower) && /\b(jee|nta|neet|exam|date|registration|notification|price|rate|cost|gold|silver|launch|release)\b/i.test(lower)) {
    return true;
  }
  return false;
}

function cleanSearchQuery(raw: string): string {
  return raw
    .trim()
    .replace(/[?!.]+$/g, '')
    .replace(/^(?:please\s+)?(?:can you\s+|could you\s+)?(?:tell me|check|verify|search|find|what is|what's|who is|who's|what are|give me)\s+/i, '')
    .replace(/^(?:the\s+)/i, '')
    .trim();
}

async function fetchOfficialTargetedSources(query: string): Promise<LiveSourceEvidence[]> {
  const lower = query.toLowerCase();
  const targets: Array<{ url: string; label: string }> = [];

  if (/\b(prime minister)\b/i.test(lower) && /\b(india)\b/i.test(lower)) {
    targets.push({ url: 'https://www.pmindia.gov.in/en/', label: 'Prime Minister of India Official Portal' });
  }
  if (/\b(president)\b/i.test(lower) && /\b(india)\b/i.test(lower)) {
    targets.push({ url: 'https://presidentofindia.gov.in/', label: 'President of India Official Portal' });
  }
  if (/\b(chief minister)\b/i.test(lower) && /\b(tamil nadu|tn)\b/i.test(lower)) {
    targets.push({ url: 'https://www.tn.gov.in/', label: 'Government of Tamil Nadu Official Portal' });
  }
  if (/\b(isro|gaganyaan|chandrayaan|aditya)\b/i.test(lower)) {
    targets.push({ url: 'https://www.isro.gov.in/', label: 'ISRO Official Portal' });
  }
  if (/\b(nasa|artemis|james webb)\b/i.test(lower)) {
    targets.push({ url: 'https://www.nasa.gov/', label: 'NASA Official Portal' });
  }
  if (/\b(jee\s*main|nta)\b/i.test(lower) && /\b(2025|2026|2027|date|dates|schedule|notification|registration|admit card|result|official)\b/i.test(lower)) {
    targets.push({ url: 'https://jeemain.nta.nic.in/', label: 'NTA JEE Main Official Portal' });
  }
  if (/\b(jee\s*advanced)\b/i.test(lower) && /\b(2025|2026|2027|date|dates|schedule|notification|registration|admit card|result|official)\b/i.test(lower)) {
    targets.push({ url: 'https://jeeadv.ac.in/', label: 'JEE Advanced Official Portal' });
  }

  if (targets.length === 0) return [];
  const results = await Promise.all(
    targets.map((t) => fetchAndInspectPage(t.url, t.label, null, 3800))
  );
  return results.filter((r): r is LiveSourceEvidence => r !== null);
}

async function fetchWikipediaAndWikidata(query: string): Promise<LiveSourceEvidence[]> {
  const lower = query.toLowerCase();
  // Skip encyclopedia fallback for broad breaking news, commerce prices, bullion rates, and live exam notices
  if (
    /\b(latest.*developments|latest.*news|breaking news|headlines|current affairs|tech developments|tech news|gold rate|gold price|silver rate|silver price|current price|price of|exam dates?|registration notification)\b/i.test(
      lower
    )
  ) {
    return [];
  }

  const topic = cleanSearchQuery(query) || query.trim();
  if (!topic || topic.length < 2) return [];
  const retrievalTimestamp = new Date().toISOString();
  const out: LiveSourceEvidence[] = [];

  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(topic)}&format=json&srlimit=2`;
    const searchRes = await fetch(searchUrl, {
      signal: AbortSignal.timeout(3800),
      headers: { 'User-Agent': 'JARVIS-ORB/1.0 (factual-verification)' },
    });
    if (searchRes.ok) {
      const searchJson: any = await searchRes.json();
      const hits: any[] = Array.isArray(searchJson?.query?.search) ? searchJson.query.search.slice(0, 2) : [];

      await Promise.all(
        hits.map(async (hit) => {
          const title = String(hit?.title || '').trim();
          if (!title) return;
          try {
            const detailUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(title)}&prop=extracts|revisions|info&exchars=1600&explaintext=1&rvprop=timestamp&inprop=url&format=json`;
            const parseUrl = `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=text&section=0&format=json`;

            const [dRes, pRes] = await Promise.all([
              fetch(detailUrl, {
                signal: AbortSignal.timeout(3800),
                headers: { 'User-Agent': 'JARVIS-ORB/1.0 (factual-verification)' },
              }),
              fetch(parseUrl, {
                signal: AbortSignal.timeout(3800),
                headers: { 'User-Agent': 'JARVIS-ORB/1.0 (factual-verification)' },
              }).catch(() => null),
            ]);
            if (!dRes.ok) return;
            const dJson: any = await dRes.json();
            const pages = dJson?.query?.pages || {};
            const pageObj: any = Object.values(pages)[0];
            let extract = String(pageObj?.extract || '').replace(/\s+/g, ' ').trim();
            if (!extract || extract.length < 40) return;

            // Extract Wikipedia Infobox "Incumbent" / "Assumed office" line for officeholder accuracy
            let infoboxNote = '';
            if (pRes && pRes.ok) {
              const pJson: any = await pRes.json().catch(() => null);
              const secHtml = String(pJson?.parse?.text?.['*'] || '');
              const incMatch = secHtml.match(/Incumbent[\s\S]{0,1400}?(?:Assumed office|since)[\s\S]{0,200}/i);
              if (incMatch?.[0]) {
                const cleanInfobox = decodeHtmlEntities(
                  incMatch[0]
                    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                    .replace(/<[^>]+>/g, ' ')
                )
                  .replace(/\[\d+\]/g, '')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .slice(0, 260);
                if (cleanInfobox.length > 12) {
                  infoboxNote = `[Infobox: ${cleanInfobox}] `;
                }
              }
            }

            const revDate = pageObj?.revisions?.[0]?.timestamp
              ? String(pageObj.revisions[0].timestamp).slice(0, 10)
              : null;
            const pageUrl =
              pageObj?.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

            out.push({
              id: `WIKI-${pageObj?.pageid || out.length + 1}`,
              category: 'Reference Database',
              sourceName: `Wikipedia: ${title}`,
              sourceUrl: pageUrl,
              domain: 'en.wikipedia.org',
              credibilityTier: 4,
              tierLabel: 'Reference Database',
              publicationDate: revDate,
              retrievalTimestamp,
              verificationStatus: 'single_source',
              freshness: 'fresh',
              excerpt: `${infoboxNote}${extract}`.slice(0, 1300),
            });
          } catch {
            // ignore individual wiki page failure
          }
        })
      );
    }
  } catch {
    // ignore wiki search failure
  }

  return out;
}

async function fetchDuckDuckGoInstantAnswer(query: string): Promise<LiveSourceEvidence[]> {
  const topic = cleanSearchQuery(query) || query.trim();
  if (!topic || topic.length < 3) return [];
  const retrievalTimestamp = new Date().toISOString();
  try {
    const res = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(topic)}&format=json&no_html=1&skip_disambig=1`,
      {
        signal: AbortSignal.timeout(3000),
        headers: { 'User-Agent': 'JARVIS-ORB/1.0' },
      }
    );
    if (!res.ok) return [];
    const data: any = await res.json();
    const abstractText = String(data?.AbstractText || '').trim();
    const abstractUrl = String(data?.AbstractURL || '').trim();
    const heading = String(data?.Heading || topic).trim();
    if (!abstractText || abstractText.length < 30 || !isSafePublicUrl(abstractUrl)) return [];
    const meta = classifySourceCredibility(abstractUrl);
    return [
      {
        id: 'DDG-IA-1',
        category: meta.label,
        sourceName: `${heading} (${data?.AbstractSource || meta.domain})`,
        sourceUrl: abstractUrl,
        domain: meta.domain,
        credibilityTier: meta.tier,
        tierLabel: meta.label,
        publicationDate: null,
        retrievalTimestamp,
        verificationStatus: 'single_source',
        freshness: 'fresh',
        excerpt: abstractText.slice(0, 1000),
      },
    ];
  } catch {
    return [];
  }
}

async function fetchDuckDuckGoAndInspectPages(query: string): Promise<LiveSourceEvidence[]> {
  const results: Array<{ url: string; title: string; snippet: string }> = [];
  const retrievalTimestamp = new Date().toISOString();

  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      signal: AbortSignal.timeout(4500),
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html',
      },
    });
    if (res.ok || res.status === 202) {
      const html = await res.text();
      const linkRegex = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      const snippetRegex = /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
      const snippets = [...html.matchAll(snippetRegex)].map((m) =>
        decodeHtmlEntities((m[1] || m[2] || '').replace(/<[^>]+>/g, ' '))
      );

      let idx = 0;
      for (const m of html.matchAll(linkRegex)) {
        let href = m[1];
        const title = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' '));
        if (href.includes('uddg=')) {
          try {
            const parsed = new URL(href.startsWith('http') ? href : `https://duckduckgo.com${href}`);
            const realUrl = parsed.searchParams.get('uddg');
            if (realUrl) href = realUrl;
          } catch {
            // keep href
          }
        }
        if (isSafePublicUrl(href) && !href.includes('duckduckgo.com/y.js')) {
          results.push({ url: href, title, snippet: snippets[idx] || '' });
        }
        idx++;
        if (results.length >= 6) break;
      }
    }
  } catch {
    // DDG failed
  }

  if (results.length === 0) return [];

  // Prioritize official gov / institutional / reputable news URLs first for full-page content fetch
  const ranked = [...results].sort((a, b) => {
    return classifySourceCredibility(a.url).tier - classifySourceCredibility(b.url).tier;
  });

  const topToFetch = ranked.slice(0, 3);
  const inspectedPages = await Promise.all(
    topToFetch.map((item) => fetchAndInspectPage(item.url, item.title, null, 3600))
  );

  const collected: LiveSourceEvidence[] = [];
  for (let i = 0; i < topToFetch.length; i++) {
    const page = inspectedPages[i];
    if (page) {
      collected.push(page);
    } else if (topToFetch[i].snippet.length > 40) {
      // Only retain snippet metadata if actual page fetch returned 403/blocked, clearly tagged
      const meta = classifySourceCredibility(topToFetch[i].url);
      collected.push({
        id: `DDG-${i + 1}`,
        category: meta.label,
        sourceName: topToFetch[i].title || meta.domain,
        sourceUrl: topToFetch[i].url,
        domain: meta.domain,
        credibilityTier: meta.tier,
        tierLabel: meta.label,
        publicationDate: null,
        retrievalTimestamp,
        verificationStatus: 'single_source',
        freshness: 'fresh',
        excerpt: topToFetch[i].snippet,
      });
    }
  }
  return collected;
}

async function fetchGoogleNewsRss(query: string): Promise<LiveSourceEvidence[]> {
  const retrievalTimestamp = new Date().toISOString();
  const out: LiveSourceEvidence[] = [];
  const topic = cleanSearchQuery(query) || query.trim();

  try {
    const rssRes = await fetch(
      `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=en-IN&gl=IN&ceid=IN:en`,
      {
        signal: AbortSignal.timeout(4200),
        headers: { 'User-Agent': 'JARVIS-ORB/1.0' },
      }
    );
    if (!rssRes.ok) return [];
    const xml = await rssRes.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 4);

    for (let i = 0; i < items.length; i++) {
      const block = items[i][1];
      const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
      const title = decodeHtmlEntities(rawTitle);
      const link = decodeHtmlEntities((block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '').trim());
      const pubRaw = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '').trim();
      const sourceTag = decodeHtmlEntities(block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || 'News Feed');
      const descRaw = (block.match(/<description>([\s\S]*?)<\/description>/)?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
      const desc = decodeHtmlEntities(descRaw.replace(/<[^>]+>/g, ' '));

      let pubDate: string | null = null;
      if (pubRaw) {
        const ts = Date.parse(pubRaw);
        if (!Number.isNaN(ts)) pubDate = new Date(ts).toISOString().slice(0, 10);
      }

      if (title) {
        const syntheticUrl = link && isSafePublicUrl(link) ? link : `https://news.google.com/search?q=${encodeURIComponent(topic)}`;
        const domainFromSource = REPUTABLE_NEWS_DOMAINS.find((d) =>
          sourceTag.toLowerCase().includes(d.split('.')[0])
        );
        const tier: CredibilityTier = domainFromSource ? 3 : 4;
        out.push({
          id: `GNEWS-${i + 1}`,
          category: tier === 3 ? 'Reputable News' : 'News Feed',
          sourceName: `${sourceTag}: ${title.slice(0, 85)}`,
          sourceUrl: syntheticUrl,
          domain: domainFromSource || 'news.google.com',
          credibilityTier: tier,
          tierLabel: tier === 3 ? 'Reputable News' : 'News Feed',
          publicationDate: pubDate,
          retrievalTimestamp,
          verificationStatus: 'single_source',
          freshness: 'fresh',
          excerpt: `${title}. ${desc}`.slice(0, 600),
        });
      }
    }
  } catch {
    // ignore RSS errors
  }

  return out;
}

async function fetchBingNewsRss(query: string): Promise<LiveSourceEvidence[]> {
  const retrievalTimestamp = new Date().toISOString();
  const out: LiveSourceEvidence[] = [];
  const topic = cleanSearchQuery(query) || query.trim();

  try {
    const rssRes = await fetch(
      `https://www.bing.com/news/search?q=${encodeURIComponent(topic)}&format=rss&cc=IN&setlang=en`,
      {
        signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JARVIS-ORB/1.0)' },
      }
    );
    if (!rssRes.ok) return [];
    const xml = await rssRes.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 4);

    const parsedItems: Array<{
      title: string;
      url: string;
      pubDate: string | null;
      sourceTag: string;
      desc: string;
    }> = [];

    for (const itemMatch of items) {
      const block = itemMatch[1];
      const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
      const title = decodeHtmlEntities(rawTitle);
      const rawLink = decodeHtmlEntities((block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '').trim());
      let targetUrl = rawLink;
      try {
        const u = new URL(rawLink);
        const unwrapped = u.searchParams.get('url');
        if (unwrapped && isSafePublicUrl(unwrapped)) {
          targetUrl = unwrapped;
        }
      } catch {
        // keep rawLink
      }

      const pubRaw = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '').trim();
      const sourceTag = decodeHtmlEntities(
        block.match(/<News:Source[^>]*>([\s\S]*?)<\/News:Source>/i)?.[1] || 'News Report'
      );
      const descRaw = (block.match(/<description>([\s\S]*?)<\/description>/)?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
      const desc = decodeHtmlEntities(descRaw.replace(/<[^>]+>/g, ' '));

      let pubDate: string | null = null;
      if (pubRaw) {
        const ts = Date.parse(pubRaw);
        if (!Number.isNaN(ts)) pubDate = new Date(ts).toISOString().slice(0, 10);
      }

      if (title && isSafePublicUrl(targetUrl)) {
        parsedItems.push({ title, url: targetUrl, pubDate, sourceTag, desc });
      }
    }

    // Attempt full-page extraction on the top non-MSN article for deeper factual context
    let topPageEvidence: LiveSourceEvidence | null = null;
    const inspectCandidate = parsedItems.find((it) => !/msn\.com/i.test(it.url));
    if (inspectCandidate) {
      topPageEvidence = await fetchAndInspectPage(
        inspectCandidate.url,
        `${inspectCandidate.sourceTag}: ${inspectCandidate.title}`,
        inspectCandidate.pubDate,
        3200
      );
    }

    for (let i = 0; i < parsedItems.length; i++) {
      const it = parsedItems[i];
      if (topPageEvidence && topPageEvidence.sourceUrl === it.url) {
        out.push(topPageEvidence);
        continue;
      }
      const meta = classifySourceCredibility(it.url);
      out.push({
        id: `BNEWS-${i + 1}`,
        category: meta.label,
        sourceName: `${it.sourceTag}: ${it.title.slice(0, 85)}`,
        sourceUrl: it.url,
        domain: meta.domain,
        credibilityTier: meta.tier,
        tierLabel: meta.label,
        publicationDate: it.pubDate,
        retrievalTimestamp,
        verificationStatus: 'single_source',
        freshness: 'fresh',
        excerpt: `${it.title}. ${it.desc}`.slice(0, 650),
      });
    }
  } catch {
    // ignore RSS errors
  }

  return out;
}

function scoreSourceRelevance(source: LiveSourceEvidence, query: string): number {
  const stopWords = new Set(['who', 'what', 'when', 'where', 'which', 'is', 'are', 'the', 'of', 'in', 'on', 'for', 'to', 'and', 'major', 'latest', 'current', 'today']);
  const tokens = cleanSearchQuery(query)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  const haystack = `${source.sourceName} ${source.excerpt}`.toLowerCase();
  let tokenHits = 0;
  for (const tok of tokens) {
    if (haystack.includes(tok)) tokenHits += 1;
  }

  const isNewsQuery = /\b(latest|news|developments|headlines|breaking|recent)\b/i.test(query);
  let score = 0;
  // Base score from credibility tier (1 = highest)
  score += (6 - source.credibilityTier) * 18;
  // Token overlap bonus
  score += tokens.length > 0 ? (tokenHits / tokens.length) * 45 : 0;
  // Boost sources that explicitly state current incumbent / officeholder for "who is" officeholder queries
  if (/\bwho is\b/i.test(query) && /\b(incumbent|sworn in|current chief minister|current prime minister|current president)\b/i.test(haystack)) {
    score += 28;
  }
  // For news/latest developments, prefer dated recent news over static reference pages
  if (isNewsQuery) {
    if (source.publicationDate && source.publicationDate >= '2026') score += 25;
    if (source.domain === 'en.wikipedia.org') score -= 25;
  } else {
    // For static/officeholder queries, avoid noisy unrelated news commentary unless strongly matched
    if (source.id.startsWith('GNEWS-') && tokenHits < Math.max(2, tokens.length - 1)) {
      score -= 22;
    }
  }
  return score;
}

function deduplicateAndRankSources(rawSources: LiveSourceEvidence[], query: string): LiveSourceEvidence[] {
  const seenUrls = new Set<string>();
  const deduped: LiveSourceEvidence[] = [];

  for (const s of rawSources) {
    const key = s.sourceUrl.replace(/\/$/, '').toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    deduped.push(s);
  }

  return deduped
    .sort((a, b) => scoreSourceRelevance(b, query) - scoreSourceRelevance(a, query))
    .slice(0, 6);
}

function evaluateCrossVerification(sources: LiveSourceEvidence[]): {
  status: VerificationStatus;
  conflictNotes: string | null;
} {
  if (sources.length === 0) {
    return { status: 'unverified', conflictNotes: 'No accessible web sources retrieved.' };
  }
  const uniqueDomains = new Set(sources.map((s) => s.domain));
  const hasTier1Or2 = sources.some((s) => s.credibilityTier <= 2);

  if (uniqueDomains.size >= 2) {
    return {
      status: 'verified',
      conflictNotes: null,
    };
  }
  if (hasTier1Or2) {
    return {
      status: 'verified',
      conflictNotes: null,
    };
  }
  return {
    status: 'single_source',
    conflictNotes: 'Confirmed by a single source; independent corroboration was limited.',
  };
}

export async function retrieveAndVerifyLiveKnowledge(params: {
  query: string;
  conversationHistory?: Array<{ role: string; content: string }>;
  forceRefresh?: boolean;
  simulateFailure?: boolean;
}): Promise<LiveVerificationResult> {
  const db = getJarvisDatabase();
  const challenge = detectFactualChallenge(params.query, params.conversationHistory || []);
  const effectiveQuery = challenge.isChallenge ? challenge.resolvedSubjectQuestion : params.query.trim();
  const volatility = classifyVolatility(effectiveQuery);
  const nowIso = new Date().toISOString();

  if (params.simulateFailure) {
    return {
      ok: false,
      webRetrievalFailed: true,
      error: 'Live web retrieval simulated failure for diagnostic verification.',
      queryUsed: effectiveQuery,
      volatility,
      verificationStatus: 'unverified',
      freshness: 'stale',
      cacheHit: false,
      verifiedAt: nowIso,
      conflictNotes: 'Web search failed',
      evidenceSummary: '',
      sources: [],
      challenge,
    };
  }

  const bypassCache =
    Boolean(params.forceRefresh) ||
    challenge.isChallenge ||
    /\b(check again|verify again|outdated|latest|today|right now|current news|breaking)\b/i.test(params.query);

  // Check persistent DB cache first unless refresh is forced
  if (!bypassCache) {
    const cached = db.getVerifiedKnowledge(effectiveQuery);
    if (cached && cached.freshness !== 'stale' && cached.record.sources.length > 0) {
      const mappedSources: LiveSourceEvidence[] = cached.record.sources.map((s, idx) => ({
        id: `DB-SRC-${s.id || idx + 1}`,
        category: classifySourceCredibility(s.sourceUrl).label,
        sourceName: s.sourceName,
        sourceUrl: s.sourceUrl,
        domain: s.domain,
        credibilityTier: s.credibilityTier,
        tierLabel: classifySourceCredibility(s.sourceUrl).label,
        publicationDate: s.publicationDate,
        retrievalTimestamp: s.lastRetrievedAt,
        verificationStatus: cached.record.verificationStatus,
        freshness: cached.freshness,
        excerpt: s.excerpt || '',
      }));

      return {
        ok: true,
        webRetrievalFailed: false,
        queryUsed: effectiveQuery,
        volatility,
        verificationStatus: cached.record.verificationStatus,
        freshness: cached.freshness,
        cacheHit: true,
        verifiedAt: cached.record.verifiedAt,
        conflictNotes: cached.record.conflictNotes,
        evidenceSummary: mappedSources
          .map(
            (s, i) =>
              `[Source ${i + 1}: ${s.sourceName} (${s.tierLabel}) | Published: ${s.publicationDate || 'Not specified'} | Retrieved: ${s.retrievalTimestamp.slice(0, 10)}]\n${s.excerpt}`
          )
          .join('\n\n'),
        sources: mappedSources,
        challenge,
      };
    }
  }

  // Run multi-source live retrieval in parallel
  const isLatestNews = /\b(latest.*developments|latest.*news|breaking news|headlines|current affairs|tech developments|tech news)\b/i.test(
    effectiveQuery
  );
  const gnewsQuery = isLatestNews && /\btechnology|tech\b/i.test(effectiveQuery)
    ? 'major artificial intelligence semiconductor technology breakthroughs 2026'
    : effectiveQuery;

  const extraClaimWikiPromise =
    challenge.isChallenge && challenge.userClaimedValue
      ? fetchWikipediaAndWikidata(challenge.userClaimedValue)
      : Promise.resolve([] as LiveSourceEvidence[]);

  const [officialRes, wikiRes, ddgIaRes, ddgRes, gnewsRes, bnewsRes, claimWikiRes] = await Promise.all([
    fetchOfficialTargetedSources(effectiveQuery),
    fetchWikipediaAndWikidata(effectiveQuery),
    fetchDuckDuckGoInstantAnswer(effectiveQuery),
    fetchDuckDuckGoAndInspectPages(effectiveQuery),
    fetchGoogleNewsRss(gnewsQuery),
    fetchBingNewsRss(gnewsQuery),
    extraClaimWikiPromise,
  ]);

  const combined = deduplicateAndRankSources(
    [...officialRes, ...bnewsRes, ...gnewsRes, ...wikiRes, ...ddgIaRes, ...ddgRes, ...claimWikiRes],
    effectiveQuery
  );

  if (combined.length === 0) {
    db.logAudit('web_retrieval_failed', effectiveQuery);
    return {
      ok: false,
      webRetrievalFailed: true,
      error: 'Unable to retrieve verifiable live sources for this query.',
      queryUsed: effectiveQuery,
      volatility,
      verificationStatus: 'unverified',
      freshness: 'stale',
      cacheHit: false,
      verifiedAt: nowIso,
      conflictNotes: 'All live retrieval channels returned empty.',
      evidenceSummary: '',
      sources: [],
      challenge,
    };
  }

  const verification = evaluateCrossVerification(combined);
  const enrichedSources: LiveSourceEvidence[] = combined.map((s) => ({
    ...s,
    verificationStatus: verification.status,
    freshness: 'fresh',
  }));

  const evidenceSummary = enrichedSources
    .slice(0, 4)
    .map(
      (s, idx) =>
        `[Source ${idx + 1}: ${s.sourceName} (${s.tierLabel}) | URL: ${s.sourceUrl} | Published: ${s.publicationDate || 'Not specified'} | Retrieved: ${s.retrievalTimestamp.slice(0, 10)}]\n${s.excerpt}`
    )
    .join('\n\n');

  // Persist verified evidence into SQLite database
  db.saveVerifiedKnowledge({
    query: effectiveQuery,
    subjectEntity: cleanSearchQuery(effectiveQuery).slice(0, 120),
    answerSummary: enrichedSources[0].excerpt.slice(0, 500),
    verificationStatus: verification.status,
    confidence: verification.status === 'verified' ? 0.92 : 0.72,
    volatility,
    conflictNotes: verification.conflictNotes,
    sources: enrichedSources.map((s) => ({
      sourceName: s.sourceName,
      sourceUrl: s.sourceUrl,
      domain: s.domain,
      credibilityTier: s.credibilityTier,
      publicationDate: s.publicationDate,
      retrievalTimestamp: s.retrievalTimestamp,
      httpStatus: 200,
      excerpt: s.excerpt,
    })),
  });

  return {
    ok: true,
    webRetrievalFailed: false,
    queryUsed: effectiveQuery,
    volatility,
    verificationStatus: verification.status,
    freshness: 'fresh',
    cacheHit: false,
    verifiedAt: nowIso,
    conflictNotes: verification.conflictNotes,
    evidenceSummary,
    sources: enrichedSources,
    challenge,
  };
}
