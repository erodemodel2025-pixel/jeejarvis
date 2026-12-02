export type ModularKnowledgeCategory =
  | 'engineering_branches'
  | 'entrance_exams'
  | 'colleges'
  | 'careers'
  | 'jee_prep'
  | 'academics'
  | 'scholarships'
  | 'science_tech_gk';

export type KnowledgeVolatility = 'static' | 'semi_static' | 'dynamic';

export interface ModularKnowledgeRecord {
  id: string;
  category: ModularKnowledgeCategory;
  subcategory: string;
  title: string;
  summary: string;
  details: string[];
  keywords: string[];
  aliases: string[];
  relatedTopics: string[];
  eligibility?: string;
  exams?: string[];
  careerPaths?: string[];
  subjects?: string[];
  skills?: string[];
  projects?: string[];
  industries?: string[];
  higherStudies?: string[];
  govtVsPrivate?: string;
  prosAndLimits?: string;
  faqs?: Array<{ q: string; a: string }>;
  source: string;
  sourceUrl?: string;
  lastVerified: string;
  confidence: number;
  volatility: KnowledgeVolatility;
}

export interface KnowledgeValidationReport {
  valid: boolean;
  totalRawRecords: number;
  uniqueRecords: number;
  mergedDuplicates: number;
  warnings: string[];
  categoryCounts: Record<string, number>;
  lastValidatedAt: string;
}

export interface ModularSearchHit {
  record: ModularKnowledgeRecord;
  score: number;
  matchedFields: string[];
}
