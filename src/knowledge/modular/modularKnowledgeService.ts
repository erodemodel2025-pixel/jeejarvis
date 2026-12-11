import type {
  KnowledgeValidationReport,
  ModularKnowledgeCategory,
  ModularKnowledgeRecord,
  ModularSearchHit,
} from './types';
import { ENGINEERING_BRANCHES_DATA } from './datasets/engineeringBranches';
import { ENTRANCE_EXAMS_DATA } from './datasets/entranceExams';
import { COLLEGES_DATA } from './datasets/colleges';
import { ACADEMICS_AND_JEE_DATA } from './datasets/academicsAndJee';
import { stemEducationData } from '../stemEducationData';
import { referenceVideosData } from '../referenceVideosData';

import engineeringData from '../ppt/engineering.json';
import branchesData from '../ppt/branches.json';
import careersData from '../ppt/careers.json';
import technologiesData from '../ppt/technologies.json';
import skillsData from '../ppt/skills.json';
import examsData from '../ppt/exams.json';
import jeeMainData from '../ppt/jee-main.json';
import jeeAdvancedData from '../ppt/jee-advanced.json';
import iitsData from '../ppt/iits.json';
import nitsData from '../ppt/nits.json';
import collegesData from '../ppt/colleges.json';
import tnCollegesData from '../ppt/tamil-nadu-colleges.json';
import tneaData from '../ppt/tnea.json';
import afterBtechData from '../ppt/after-btech.json';
import resourcesData from '../ppt/resources.json';
import faqData from '../ppt/faq.json';

const VALID_CATEGORIES = new Set<ModularKnowledgeCategory>([
  'engineering_branches',
  'entrance_exams',
  'colleges',
  'careers',
  'jee_prep',
  'academics',
  'scholarships',
  'science_tech_gk',
]);

const PPT_CATEGORY_MAP: Record<string, ModularKnowledgeCategory> = {
  'engineering-branch': 'engineering_branches',
  'engineering-overview': 'careers',
  careers: 'careers',
  jobs: 'careers',
  skills: 'careers',
  technologies: 'science_tech_gk',
  exams: 'entrance_exams',
  'jee-main': 'entrance_exams',
  'jee-advanced': 'entrance_exams',
  tnea: 'entrance_exams',
  colleges: 'colleges',
  iits: 'colleges',
  nits: 'colleges',
  'tamil-nadu-colleges': 'colleges',
  'college-comparison': 'colleges',
  'after-btech': 'careers',
  resources: 'jee_prep',
  faq: 'jee_prep',
};

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'in', 'on', 'at', 'to', 'for', 'of',
  'and', 'or', 'what', 'which', 'who', 'how', 'why', 'when', 'where', 'tell', 'me',
  'explain', 'about', 'can', 'you', 'please', 'give', 'with', 'do', 'does',
]);

function normalizeTitleKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#.-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function loadLegacyPptRecords(): ModularKnowledgeRecord[] {
  const packs: any[][] = [
    engineeringData as any[],
    branchesData as any[],
    careersData as any[],
    technologiesData as any[],
    skillsData as any[],
    examsData as any[],
    jeeMainData as any[],
    jeeAdvancedData as any[],
    iitsData as any[],
    nitsData as any[],
    collegesData as any[],
    tnCollegesData as any[],
    tneaData as any[],
    afterBtechData as any[],
    resourcesData as any[],
    faqData as any[],
  ];

  const out: ModularKnowledgeRecord[] = [];
  for (const pack of packs) {
    if (!Array.isArray(pack)) continue;
    for (const item of pack) {
      if (!item || typeof item !== 'object') continue;
      const mappedCat: ModularKnowledgeCategory =
        PPT_CATEGORY_MAP[String(item.category || '').toLowerCase()] || 'careers';
      const srcName = Array.isArray(item.sources) && item.sources[0]?.name
        ? String(item.sources[0].name)
        : 'JEEJARVIS Curated Engineering Knowledge';
      const srcUrl = Array.isArray(item.sources) && item.sources[0]?.url
        ? String(item.sources[0].url)
        : undefined;
      out.push({
        id: `ppt-${String(item.id || out.length + 1).trim()}`,
        category: mappedCat,
        subcategory: String(item.category || 'general'),
        title: String(item.title || '').trim(),
        summary: String(item.summary || '').trim(),
        details: Array.isArray(item.details) ? item.details.map(String) : [],
        keywords: Array.isArray(item.keywords) ? item.keywords.map(String) : [],
        aliases: Array.isArray(item.focusPoints) ? item.focusPoints.map(String).slice(0, 4) : [],
        relatedTopics: Array.isArray(item.relatedTopics) ? item.relatedTopics.map(String) : [],
        careerPaths: Array.isArray(item.careers) ? item.careers.map(String) : undefined,
        source: srcName,
        sourceUrl: srcUrl,
        lastVerified: String(item.lastUpdated || '2026-01'),
        confidence: 0.9,
        volatility: mappedCat === 'colleges' || mappedCat === 'entrance_exams' ? 'semi_static' : 'static',
      });
    }
  }
  return out;
}

function loadStemAndVideoRecords(): ModularKnowledgeRecord[] {
  const combined = [...stemEducationData, ...referenceVideosData];
  return combined.map((item) => {
    const isVideo = item.category === 'YouTube Reference Guidance';
    const mappedCat: ModularKnowledgeCategory = isVideo
      ? 'academics'
      : item.category === 'Physics' || item.category === 'Chemistry' || item.category === 'Mathematics'
      ? 'academics'
      : 'science_tech_gk';
    const sentences = item.answer
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      id: `mod-${item.id}`,
      category: mappedCat,
      subcategory: isVideo ? 'video_reference' : item.subcategory || item.category,
      title: item.question.replace(/\?$/, '').trim(),
      summary: sentences[0] || item.answer.slice(0, 240),
      details: sentences.slice(0, 5),
      keywords: [...item.keywords, ...item.relatedTopics.map((r) => r.toLowerCase()), isVideo ? 'reference video' : 'stem'],
      aliases: [item.subcategory, item.category].filter(Boolean),
      relatedTopics: item.relatedTopics,
      source: item.sourceName,
      sourceUrl: item.sourceUrl,
      lastVerified: item.lastVerified || '2026-11',
      confidence: 0.94,
      volatility: 'static',
    };
  });
}

class ModularKnowledgeIndex {
  private records: ModularKnowledgeRecord[] = [];
  private byId = new Map<string, ModularKnowledgeRecord>();
  private aliasIndex = new Map<string, Set<string>>();
  private queryCache = new Map<string, { hits: ModularSearchHit[]; ts: number }>();
  private readonly MAX_CACHE_ENTRIES = 250;
  private readonly CACHE_TTL_MS = 10 * 60 * 1000;
  private validationReport: KnowledgeValidationReport;

  constructor() {
    this.validationReport = this.buildAndValidate();
  }

  private buildAndValidate(): KnowledgeValidationReport {
    const raw: ModularKnowledgeRecord[] = [
      ...ENGINEERING_BRANCHES_DATA,
      ...ENTRANCE_EXAMS_DATA,
      ...COLLEGES_DATA,
      ...ACADEMICS_AND_JEE_DATA,
      ...loadStemAndVideoRecords(),
      ...loadLegacyPptRecords(),
    ];

    const warnings: string[] = [];
    const seenIds = new Set<string>();
    const titleKeyToIndex = new Map<string, number>();
    const deduped: ModularKnowledgeRecord[] = [];
    let mergedDuplicates = 0;

    for (const rec of raw) {
      if (!rec.id || !rec.title || !rec.summary) {
        warnings.push(`Skipped incomplete record: ${rec?.id || 'unknown-id'}`);
        continue;
      }
      if (!VALID_CATEGORIES.has(rec.category)) {
        warnings.push(`Invalid category "${rec.category}" on record "${rec.id}"`);
        continue;
      }
      if (!rec.source || !rec.lastVerified) {
        warnings.push(`Missing source/lastVerified on record "${rec.id}"`);
      }

      if (seenIds.has(rec.id)) {
        warnings.push(`Duplicate ID skipped/merged: ${rec.id}`);
        mergedDuplicates += 1;
        continue;
      }

      const normTitle = normalizeTitleKey(rec.title);
      const existingIdx = titleKeyToIndex.get(normTitle);

      if (existingIdx !== undefined) {
        const target = deduped[existingIdx];
        target.keywords = Array.from(new Set([...target.keywords, ...rec.keywords]));
        target.aliases = Array.from(new Set([...target.aliases, ...rec.aliases]));
        target.relatedTopics = Array.from(new Set([...target.relatedTopics, ...rec.relatedTopics]));
        target.details = Array.from(new Set([...target.details, ...rec.details])).slice(0, 6);
        mergedDuplicates += 1;
        continue;
      }

      seenIds.add(rec.id);
      titleKeyToIndex.set(normTitle, deduped.length);
      deduped.push({ ...rec });
    }

    this.records = deduped;
    this.byId.clear();
    this.aliasIndex.clear();

    const categoryCounts: Record<string, number> = {};
    for (const rec of this.records) {
      this.byId.set(rec.id, rec);
      categoryCounts[rec.category] = (categoryCounts[rec.category] || 0) + 1;

      const indexTerms = [
        normalizeTitleKey(rec.title),
        ...rec.aliases.map((a) => normalizeTitleKey(a)),
        ...rec.keywords.map((k) => normalizeTitleKey(k)),
      ].filter((t) => t.length >= 2);

      for (const term of indexTerms) {
        let bucket = this.aliasIndex.get(term);
        if (!bucket) {
          bucket = new Set<string>();
          this.aliasIndex.set(term, bucket);
        }
        bucket.add(rec.id);
      }
    }

    return {
      valid: warnings.filter((w) => !w.startsWith('Duplicate ID')).length === 0,
      totalRawRecords: raw.length,
      uniqueRecords: this.records.length,
      mergedDuplicates,
      warnings,
      categoryCounts,
      lastValidatedAt: new Date().toISOString(),
    };
  }

  public getValidationReport(): KnowledgeValidationReport {
    return this.validationReport;
  }

  public getAll(category?: ModularKnowledgeCategory): ModularKnowledgeRecord[] {
    if (!category) return this.records;
    return this.records.filter((r) => r.category === category);
  }

  public getById(id: string): ModularKnowledgeRecord | undefined {
    return this.byId.get(id);
  }

  public search(
    query: string,
    opts?: { category?: ModularKnowledgeCategory; limit?: number }
  ): ModularSearchHit[] {
    const clean = query.trim();
    if (!clean) return [];
    const limit = Math.max(1, Math.min(opts?.limit ?? 5, 15));
    const cacheKey = `${opts?.category || 'all'}::${limit}::${clean.toLowerCase()}`;

    const cached = this.queryCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < this.CACHE_TTL_MS) {
      return cached.hits;
    }

    const normQuery = normalizeTitleKey(clean);
    const qTokens = tokenize(clean);
    const lowerQuery = clean.toLowerCase();
    const candidates = opts?.category ? this.getAll(opts.category) : this.records;

    const scored: ModularSearchHit[] = [];

    const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const boundaryMatch = (haystack: string, needle: string): boolean => {
      const cleanNeedle = needle.trim();
      if (cleanNeedle.length < 2) return false;
      return new RegExp(`(?:^|[^a-z0-9])${escapeRe(cleanNeedle)}(?:$|[^a-z0-9])`, 'i').test(haystack);
    };

    for (const rec of candidates) {
      let score = 0;
      const matchedFields: string[] = [];

      const normTitle = normalizeTitleKey(rec.title);
      if (normTitle === normQuery) {
        score += 120;
        matchedFields.push('exact_title');
      } else if (
        (normTitle.length >= 6 && boundaryMatch(normQuery, normTitle)) ||
        (normQuery.length >= 6 && boundaryMatch(normTitle, normQuery))
      ) {
        score += 58;
        matchedFields.push('title_phrase');
      }

      for (const alias of rec.aliases) {
        const na = normalizeTitleKey(alias);
        if (!na) continue;
        if (na === normQuery) {
          score += 110;
          matchedFields.push(`alias:${alias}`);
          break;
        }
        if (boundaryMatch(normQuery, na) || boundaryMatch(lowerQuery, alias.toLowerCase())) {
          score += 55;
          matchedFields.push(`alias:${alias}`);
          break;
        }
      }

      for (const kw of rec.keywords) {
        const kl = kw.toLowerCase().trim();
        if (!kl) continue;
        if (lowerQuery === kl) {
          score += 85;
          matchedFields.push(`keyword:${kw}`);
        } else if (boundaryMatch(lowerQuery, kl) || (lowerQuery.length >= 6 && boundaryMatch(kl, lowerQuery))) {
          score += 36;
          matchedFields.push(`keyword:${kw}`);
        }
      }

      const corpus = `${rec.title} ${rec.summary} ${rec.keywords.join(' ')} ${rec.aliases.join(' ')} ${rec.details.join(' ')}`.toLowerCase();
      let tokenHits = 0;
      for (const tok of qTokens) {
        if (tok.length <= 3 ? boundaryMatch(corpus, tok) : corpus.includes(tok)) {
          tokenHits += 1;
          score += 12;
        }
      }
      if (qTokens.length > 0 && tokenHits === qTokens.length) {
        score += 24;
      }

      if (score >= 24) {
        score += rec.confidence * 10;
        scored.push({ record: rec, score: Number(score.toFixed(2)), matchedFields });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const hits = scored.slice(0, limit);

    if (this.queryCache.size >= this.MAX_CACHE_ENTRIES) {
      const oldest = this.queryCache.keys().next().value;
      if (oldest) this.queryCache.delete(oldest);
    }
    this.queryCache.set(cacheKey, { hits, ts: Date.now() });

    return hits;
  }
}

let singletonIndex: ModularKnowledgeIndex | null = null;

export function getModularKnowledgeIndex(): ModularKnowledgeIndex {
  if (!singletonIndex) {
    singletonIndex = new ModularKnowledgeIndex();
  }
  return singletonIndex;
}

export function searchModularKnowledge(
  query: string,
  opts?: { category?: ModularKnowledgeCategory; limit?: number }
): ModularSearchHit[] {
  return getModularKnowledgeIndex().search(query, opts);
}

export function getModularKnowledgeStats() {
  return getModularKnowledgeIndex().getValidationReport();
}
