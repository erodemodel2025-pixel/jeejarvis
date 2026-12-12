/**
 * Verified Live Commerce & Bullion Engine
 *
 * 1) Today's Gold & Silver Rates (India / Tamil Nadu / City-level or Honest Spot Conversion)
 *    - Strictly preserves 24K vs 22K vs Silver and 1g vs 10g units.
 *    - Clearly distinguishes Indian Retail Bullion quotes vs International Spot USD/INR conversion.
 *    - Never fabricates market prices if live retrieval fails or offline.
 *
 * 2) Product Price Check & Requirement-Matched Comparison
 *    - Retrieves real public web listings/reviews/announcements before comparing.
 *    - Marks unavailable/dynamic retail prices honestly rather than guessing numbers.
 */

import { retrieveAndVerifyLiveKnowledge } from '../knowledge/liveKnowledgeEngine';
import { VerifiedSourceRef } from '../types';

export interface PreciousMetalRequest {
  isPreciousMetalQuery: boolean;
  metal: 'gold' | 'silver' | 'both';
  purity: '24K' | '22K' | '18K' | 'all';
  location: string;
}

export interface PreciousMetalResult {
  ok: boolean;
  reply: string;
  sources: VerifiedSourceRef[];
  verified: boolean;
  verifiedAt: string;
}

export interface ProductResearchDetection {
  isProductQuery: boolean;
  mode: 'comparison' | 'single_price' | 'recommendation';
  budgetInr: number | null;
}

const PRECIOUS_METAL_REGEX =
  /\b(gold\s+rate|gold\s+price|silver\s+rate|silver\s+price|22k\s+gold|24k\s+gold|18k\s+gold|bullion|sovereign\s+gold|1\s*gram\s+gold|10\s*gram\s+gold|gold\s+today|silver\s+today|thangam\s+vilai|velli\s+vilai)\b/i;

export function detectPreciousMetalQuery(query: string): PreciousMetalRequest {
  const trimmed = (query || '').trim();
  const isPreciousMetalQuery = PRECIOUS_METAL_REGEX.test(trimmed);
  const hasGold = /\b(gold|24k|22k|18k|sovereign|thangam)\b/i.test(trimmed);
  const hasSilver = /\b(silver|velli)\b/i.test(trimmed);
  const metal: 'gold' | 'silver' | 'both' =
    hasGold && hasSilver ? 'both' : hasSilver ? 'silver' : 'gold';

  const purity: '24K' | '22K' | '18K' | 'all' = /\b22\s*k\b|\b916\b/i.test(trimmed)
    ? '22K'
    : /\b24\s*k\b|\b999\b/i.test(trimmed)
    ? '24K'
    : /\b18\s*k\b/i.test(trimmed)
    ? '18K'
    : 'all';

  const cityMatch = trimmed.match(
    /\b(?:in|at|for)\s+(chennai|tamil\s*nadu|coimbatore|madurai|trichy|mumbai|delhi|new\s*delhi|bengaluru|bangalore|hyderabad|kolkata|kerala|kochi|pune|india)\b/i
  );
  const location = cityMatch
    ? cityMatch[1].replace(/\s+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    : 'India';

  return { isPreciousMetalQuery, metal, purity, location };
}

function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function parseIndianPriceNumber(raw: string): number | null {
  const num = Number(raw.replace(/,/g, '').trim());
  return Number.isFinite(num) && num > 0 ? num : null;
}

function extractRetailRatesFromText(text: string): {
  gold24Per10g?: number;
  gold22Per10g?: number;
  gold24PerGram?: number;
  gold22PerGram?: number;
  silverPerKg?: number;
  silverPerGram?: number;
} {
  const out: {
    gold24Per10g?: number;
    gold22Per10g?: number;
    gold24PerGram?: number;
    gold22PerGram?: number;
    silverPerKg?: number;
    silverPerGram?: number;
  } = {};

  // Match patterns like "24K ... ₹ 92,450 ... 10 gram" without crossing into another karat label (22K / 18K)
  const noOtherFrom24 = `(?:(?!\\b(?:22|18)\\s*[-\\s]?(?:k|karat|carat)\\b)[^₹\\n])`;
  const noOtherFrom22 = `(?:(?!\\b(?:24|18)\\s*[-\\s]?(?:k|karat|carat)\\b)[^₹\\n])`;

  const m24_10g = text.match(new RegExp(`24\\s*[-\\s]?(?:k|karat|carat)${noOtherFrom24}{0,48}(?:₹|rs\\.?|inr)\\s*([\\d,]{5,7})(?=[^0-9]*(?:10\\s*g|10\\s*gram|per\\s*10))`, 'i'));
  if (m24_10g) {
    const v = parseIndianPriceNumber(m24_10g[1]);
    if (v && v >= 50000 && v <= 260000) out.gold24Per10g = v;
  }
  const m22_10g = text.match(new RegExp(`22\\s*[-\\s]?(?:k|karat|carat)${noOtherFrom22}{0,48}(?:₹|rs\\.?|inr)\\s*([\\d,]{5,7})(?=[^0-9]*(?:10\\s*g|10\\s*gram|per\\s*10))`, 'i'));
  if (m22_10g) {
    const v = parseIndianPriceNumber(m22_10g[1]);
    if (v && v >= 45000 && v <= 240000) out.gold22Per10g = v;
  }

  const m24_1g = text.match(
    new RegExp(
      `(?:24\\s*[-\\s]?(?:k|karat|carat)${noOtherFrom24}{0,45}(?:₹|rs\\.?|inr)\\s*([\\d,]{4,6})(?=[^0-9]*(?:per\\s*g|1\\s*g|gram|\\/g))|(?:₹|rs\\.?|inr)\\s*([\\d,]{4,6})\\s*(?:per\\s*gram|\\/g|for\\s+1\\s*g)(?:(?!\\b(?:22|18)\\s*[-\\s]?k\\b)[^.\\n]){0,35}24\\s*[-\\s]?(?:k|karat|carat))`,
      'i'
    )
  );
  if (m24_1g) {
    const v = parseIndianPriceNumber(m24_1g[1] || m24_1g[2]);
    if (v && v >= 5000 && v <= 26000) out.gold24PerGram = v;
  }
  const m22_1g = text.match(
    new RegExp(
      `(?:22\\s*[-\\s]?(?:k|karat|carat)${noOtherFrom22}{0,45}(?:₹|rs\\.?|inr)\\s*([\\d,]{4,6})(?=[^0-9]*(?:per\\s*g|1\\s*g|gram|\\/g))|(?:₹|rs\\.?|inr)\\s*([\\d,]{4,6})\\s*(?:per\\s*gram|\\/g|for\\s+1\\s*g)(?:(?!\\b(?:24|18)\\s*[-\\s]?k\\b)[^.\\n]){0,35}22\\s*[-\\s]?(?:k|karat|carat))`,
      'i'
    )
  );
  if (m22_1g) {
    const v = parseIndianPriceNumber(m22_1g[1] || m22_1g[2]);
    if (v && v >= 4500 && v <= 24000) out.gold22PerGram = v;
  }

  const mSilverKg = text.match(/silver(?:(?!\b(?:24|22|18)\s*[-\s]?k\b)[^₹\n]){0,55}(?:₹|rs\.?|inr)\s*([\d,]{5,7})(?=[^0-9]*(?:per\s*kg|1\s*kg|kilogram|a\s*kg|\/kg))/i);
  if (mSilverKg) {
    const v = parseIndianPriceNumber(mSilverKg[1]);
    if (v && v >= 50000 && v <= 500000) out.silverPerKg = v;
  }
  const mSilverG = text.match(/silver(?:(?!\b(?:24|22|18)\s*[-\s]?k\b)[^₹\n]){0,55}(?:₹|rs\.?|inr)\s*([\d,]{2,4}(?:\.\d+)?)(?=[^0-9]*(?:per\s*g|1\s*g|gram|\/g))/i);
  if (mSilverG) {
    const v = parseIndianPriceNumber(mSilverG[1]);
    if (v && v >= 50 && v <= 600) out.silverPerGram = v;
  }

  if (out.gold24Per10g && !out.gold24PerGram) out.gold24PerGram = out.gold24Per10g / 10;
  if (out.gold24PerGram && !out.gold24Per10g) out.gold24Per10g = out.gold24PerGram * 10;
  if (out.gold22Per10g && !out.gold22PerGram) out.gold22PerGram = out.gold22Per10g / 10;
  if (out.gold22PerGram && !out.gold22Per10g) out.gold22Per10g = out.gold22PerGram * 10;
  if (out.silverPerKg && !out.silverPerGram) out.silverPerGram = out.silverPerKg / 1000;
  if (out.silverPerGram && !out.silverPerKg) out.silverPerKg = out.silverPerGram * 1000;

  // Physical purity guard: 22K cannot be >= 97% of 24K rate
  if (out.gold24PerGram && out.gold22PerGram && out.gold22PerGram >= out.gold24PerGram * 0.97) {
    out.gold22PerGram = undefined;
    out.gold22Per10g = undefined;
  }

  return out;
}

/**
 * Fetch live international bullion spot price in INR directly from Gold-API (XAU/XAG USD/oz)
 * converted via live USD->INR exchange rate (open.er-api.com), with optional goldprice.org fallback.
 * Strictly labeled as International Spot Conversion, never misrepresented as retail jeweller board rate.
 */
async function fetchLiveSpotRatesInr(): Promise<{
  gold24PerGram: number;
  silverPerGram: number;
  xauUsdPerOz?: number;
  xagUsdPerOz?: number;
  usdToInr?: number;
  timestamp: string;
  sourceUrl: string;
  fxSourceUrl?: string;
} | null> {
  const TROY_OUNCE_GRAMS = 31.1034768;

  // Primary: Gold-API (XAU + XAG) + live USD/INR FX rate
  try {
    const [xauRes, xagRes, fxRes] = await Promise.all([
      fetch('https://api.gold-api.com/price/XAU', {
        signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': 'JEE-JARVIS-BullionCheck/2.0', Accept: 'application/json' },
      }),
      fetch('https://api.gold-api.com/price/XAG', {
        signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': 'JEE-JARVIS-BullionCheck/2.0', Accept: 'application/json' },
      }).catch(() => null),
      fetch('https://open.er-api.com/v6/latest/USD', {
        signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': 'JEE-JARVIS-BullionCheck/2.0', Accept: 'application/json' },
      }),
    ]);

    if (xauRes.ok && fxRes.ok) {
      const xauJson: any = await xauRes.json();
      const fxJson: any = await fxRes.json();
      const xagJson: any = xagRes && xagRes.ok ? await xagRes.json().catch(() => null) : null;

      const xauUsd = Number(xauJson?.price);
      const xagUsd = Number(xagJson?.price);
      const usdToInr = Number(fxJson?.rates?.INR);

      if (Number.isFinite(xauUsd) && xauUsd > 0 && Number.isFinite(usdToInr) && usdToInr > 0) {
        const gold24PerGram = (xauUsd * usdToInr) / TROY_OUNCE_GRAMS;
        const silverPerGram =
          Number.isFinite(xagUsd) && xagUsd > 0 ? (xagUsd * usdToInr) / TROY_OUNCE_GRAMS : 0;

        return {
          gold24PerGram,
          silverPerGram,
          xauUsdPerOz: xauUsd,
          xagUsdPerOz: Number.isFinite(xagUsd) && xagUsd > 0 ? xagUsd : undefined,
          usdToInr,
          timestamp: String(xauJson?.updatedAt || new Date().toISOString()),
          sourceUrl: 'https://api.gold-api.com/price/XAU',
          fxSourceUrl: 'https://open.er-api.com/v6/latest/USD',
        };
      }
    }
  } catch {
    // fall through to secondary spot endpoint
  }

  // Secondary fallback: goldprice.org JSON
  try {
    const url = 'https://data-asg.goldprice.org/dbXRates/INR';
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; JEE-JARVIS-BullionCheck/2.0)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const item = data?.items?.[0];
    const xauPerOunce = Number(item?.xauPrice);
    const xagPerOunce = Number(item?.xagPrice);
    if (!Number.isFinite(xauPerOunce) || xauPerOunce <= 0) return null;

    const gold24PerGram = xauPerOunce / TROY_OUNCE_GRAMS;
    const silverPerGram = Number.isFinite(xagPerOunce) && xagPerOunce > 0 ? xagPerOunce / TROY_OUNCE_GRAMS : 0;

    return {
      gold24PerGram,
      silverPerGram,
      timestamp: data?.date ? String(data.date) : new Date().toISOString(),
      sourceUrl: 'https://goldprice.org/',
    };
  } catch {
    return null;
  }
}

export async function fetchAndBuildPreciousMetalResponse(
  query: string,
  opts?: { simulateFailure?: boolean }
): Promise<PreciousMetalResult> {
  const req = detectPreciousMetalQuery(query);
  const nowIso = new Date().toISOString();

  if (opts?.simulateFailure) {
    return {
      ok: false,
      verified: false,
      verifiedAt: nowIso,
      sources: [],
      reply: `I couldn't verify live ${req.metal === 'silver' ? 'silver' : 'gold'} prices for ${req.location} because live market retrieval is unavailable right now. Because bullion rates change daily by city and purity, I won't guess a rate—please check a live bullion tracker or your local jeweller directly.`,
    };
  }

  const searchQuery = `${req.metal === 'silver' ? 'silver' : req.metal === 'both' ? 'gold and silver' : 'gold'} rate today ${req.location} 24K 22K per gram`;

  const [spot, liveWeb] = await Promise.all([
    fetchLiveSpotRatesInr(),
    retrieveAndVerifyLiveKnowledge({
      query: searchQuery,
      forceRefresh: true,
    }),
  ]);

  let parsedRetail: ReturnType<typeof extractRetailRatesFromText> = {};
  let retailSource: VerifiedSourceRef | null = null;

  const matchesRequestedMetalAndPurity = (c: ReturnType<typeof extractRetailRatesFromText>): boolean => {
    // Sanity-check against live 24K spot if available so a misparsed 24K rate isn't labeled as 22K
    if (spot && c.gold22PerGram && !c.gold24PerGram && c.gold22PerGram >= spot.gold24PerGram * 0.99) {
      c.gold22PerGram = undefined;
      c.gold22Per10g = undefined;
    }
    if (req.metal === 'silver') {
      return Boolean(c.silverPerGram);
    }
    if (req.metal === 'both') {
      return Boolean((c.gold24PerGram || c.gold22PerGram) && c.silverPerGram);
    }
    if (req.purity === '22K') return Boolean(c.gold22PerGram);
    if (req.purity === '24K') return Boolean(c.gold24PerGram);
    return Boolean(c.gold24PerGram || c.gold22PerGram);
  };

  if (liveWeb.ok && liveWeb.sources.length > 0) {
    for (const s of liveWeb.sources) {
      const candidate = extractRetailRatesFromText(s.excerpt);
      if (matchesRequestedMetalAndPurity(candidate)) {
        parsedRetail = candidate;
        retailSource = {
          id: s.id,
          category: 'Live Market Report',
          sourceName: s.sourceName,
          sourceUrl: s.sourceUrl,
          publicationDate: s.publicationDate,
          retrievalTimestamp: nowIso,
          verificationStatus: 'verified',
          freshness: 'fresh',
        };
        break;
      }
    }
  }

  const sources: VerifiedSourceRef[] = [];
  if (retailSource) sources.push(retailSource);
  if (spot) {
    sources.push({
      id: 'BULLION-SPOT-XAU',
      category: 'Live Bullion Spot Feed',
      sourceName: spot.xauUsdPerOz
        ? `Gold-API Live Spot (${req.metal === 'silver' ? 'XAG' : 'XAU'})`
        : 'Live Bullion Spot Feed (INR)',
      sourceUrl: req.metal === 'silver' ? 'https://api.gold-api.com/price/XAG' : spot.sourceUrl,
      publicationDate: spot.timestamp.slice(0, 10),
      retrievalTimestamp: nowIso,
      verificationStatus: 'verified',
      freshness: 'fresh',
    });
    if (spot.fxSourceUrl) {
      sources.push({
        id: 'FX-USD-INR',
        category: 'Live FX Rate Feed',
        sourceName: `ExchangeRate-API (1 USD = ₹${spot.usdToInr?.toFixed(2)})`,
        sourceUrl: spot.fxSourceUrl,
        publicationDate: nowIso.slice(0, 10),
        retrievalTimestamp: nowIso,
        verificationStatus: 'verified',
        freshness: 'fresh',
      });
    }
  }
  if (sources.length === 0 && liveWeb.ok && liveWeb.sources.length > 0) {
    liveWeb.sources.slice(0, 2).forEach((s) =>
      sources.push({
        id: s.id,
        category: s.category,
        sourceName: s.sourceName,
        sourceUrl: s.sourceUrl,
        publicationDate: s.publicationDate,
        retrievalTimestamp: nowIso,
        verificationStatus: 'verified',
        freshness: 'fresh',
      })
    );
  }

  // Case A: Verified Indian Retail Listing extracted cleanly matching requested metal & purity
  if (matchesRequestedMetalAndPurity(parsedRetail)) {
    const lines: string[] = [
      `**Live Market Quote (${req.location})** — Checked ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}:`,
      '',
    ];

    if (req.metal === 'gold' || req.metal === 'both') {
      if (parsedRetail.gold24PerGram && (req.purity === 'all' || req.purity === '24K')) {
        lines.push(`- **24K Pure Gold (99.9%):** **${formatInr(parsedRetail.gold24PerGram)} / gram** (${formatInr(parsedRetail.gold24Per10g!)} / 10g)`);
      }
      if (parsedRetail.gold22PerGram && (req.purity === 'all' || req.purity === '22K')) {
        lines.push(`- **22K Standard Gold (916):** **${formatInr(parsedRetail.gold22PerGram)} / gram** (${formatInr(parsedRetail.gold22Per10g!)} / 10g)`);
      }
    }

    if ((req.metal === 'silver' || req.metal === 'both') && parsedRetail.silverPerGram) {
      lines.push(`- **Silver:** **${formatInr(parsedRetail.silverPerGram)} / gram** (${formatInr(parsedRetail.silverPerKg!)} / kg)`);
    }

    lines.push(
      '',
      `*Source:* ${retailSource?.sourceName || 'Live market source'} (Retail jewellery invoices exclude **3% GST** and **making charges**, which vary by store).`
    );

    return {
      ok: true,
      verified: true,
      verifiedAt: nowIso,
      sources: sources.slice(0, 3),
      reply: lines.join('\n'),
    };
  }

  // Case B: International Spot INR Feed succeeded (clearly separated from retail board rate!)
  if (spot) {
    const g24_1g = spot.gold24PerGram;
    const g22_1g = g24_1g * (22 / 24);
    const lines: string[] = [
      `**Live Global Bullion Spot Conversion (${req.location})** — Updated ${spot.timestamp}:`,
      '',
    ];

    if (req.metal === 'gold' || req.metal === 'both') {
      if (req.purity === 'all' || req.purity === '24K') {
        lines.push(`- **24K Bullion Spot (99.9%):** **${formatInr(g24_1g)} / gram** (${formatInr(g24_1g * 10)} / 10g)${spot.xauUsdPerOz ? ` — $${spot.xauUsdPerOz.toFixed(2)}/oz` : ''}`);
      }
      if (req.purity === 'all' || req.purity === '22K') {
        lines.push(`- **22K Spot Equivalent (91.67% purity):** **${formatInr(g22_1g)} / gram** (${formatInr(g22_1g * 10)} / 10g)`);
      }
    }
    if ((req.metal === 'silver' || req.metal === 'both') && spot.silverPerGram > 0) {
      lines.push(`- **Silver Spot:** **${formatInr(spot.silverPerGram)} / gram** (${formatInr(spot.silverPerGram * 1000)} / kg)${spot.xagUsdPerOz ? ` — $${spot.xagUsdPerOz.toFixed(2)}/oz` : ''}`);
    }

    if (spot.usdToInr) {
      lines.push(`- **FX Conversion Used:** 1 USD = **₹${spot.usdToInr.toFixed(2)}**`);
    }

    lines.push(
      '',
      `*Important Note:* These are **live international bullion spot conversions** in INR—not local ${req.location} retail jewellery counter prices. Indian retail store rates include import/local premiums plus **3% GST** and **making charges** (~5%–18%).`
    );

    return {
      ok: true,
      verified: true,
      verifiedAt: nowIso,
      sources: sources.slice(0, 3),
      reply: lines.join('\n'),
    };
  }

  // Case C: Honest unverified fallback (ZERO invented prices!)
  return {
    ok: false,
    verified: false,
    verifiedAt: nowIso,
    sources: sources.slice(0, 2),
    reply: `I could not verify today's live ${req.metal === 'silver' ? 'silver' : 'gold'} rate for ${req.location} from bullion feeds right now. Rather than quoting an outdated or estimated price, please verify directly via your local jeweller's daily board rate or a live bullion portal (noting local prices vary by purity—24K vs 22K—plus 3% GST and making charges).`,
  };
}

/**
 * Product Search & Comparison Detector
 */
export function detectProductResearchQuery(query: string): ProductResearchDetection {
  const lower = (query || '').toLowerCase();
  const isCompare =
    /\b(compare|vs\.?|versus|difference\s+between|better\s+between|which\s+is\s+better)\b/i.test(lower) &&
    /\b(phone|iphone|samsung|pixel|oneplus|xiaomi|redmi|realme|vivo|iqoo|laptop|macbook|asus|lenovo|hp|dell|acer|ipad|tablet|watch|earbuds|airpods|headphones|sony|bose|jbl|monitor|keyboard|mouse|gpu|rtx|camera|tv|fridge|ac|product)\b/i.test(lower);

  const isSinglePrice =
    /\b(price\s+of|current\s+price|how\s+much\s+(?:does|is)|cost\s+of|buy)\b/i.test(lower) &&
    !/\b(gold|silver|fuel|petrol|diesel|share|stock|crypto|bitcoin|college|fee|fees)\b/i.test(lower);

  const isRecommendation =
    /\b(best|top|recommend|suggest)\b/i.test(lower) &&
    /\b(laptop|phone|smartphone|gaming\s+phone|earphones|earbuds|headphones|tablet|monitor|keyboard|smartwatch|camera|printer|router|ssd|powerbank|gadget|pc\s+build)\b/i.test(lower);

  const budgetMatch = lower.match(/(?:under|below|within|budget(?:\s+of)?|around)\s*(?:₹|rs\.?|inr)?\s*([\d,]+)\s*(k|lakh)?/i);
  let budgetInr: number | null = null;
  if (budgetMatch) {
    const rawNum = Number(budgetMatch[1].replace(/,/g, ''));
    if (Number.isFinite(rawNum) && rawNum > 0) {
      budgetInr = budgetMatch[2]?.toLowerCase() === 'k'
        ? rawNum * 1000
        : budgetMatch[2]?.toLowerCase() === 'lakh'
        ? rawNum * 100000
        : rawNum;
    }
  }

  return {
    isProductQuery: isCompare || isSinglePrice || isRecommendation,
    mode: isCompare ? 'comparison' : isSinglePrice ? 'single_price' : 'recommendation',
    budgetInr,
  };
}
