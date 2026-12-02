import type { AnswerCardData, CareerIntent, StructuredKnowledgeRecord } from '../types';
import { BASE_CURRICULUM_NAME, DATA_VERSION, EXAM_YEAR } from './knowledgeConfig';
import { searchModularKnowledge } from './modular/modularKnowledgeService';

import engineeringData from './ppt/engineering.json';
import branchesData from './ppt/branches.json';
import careersData from './ppt/careers.json';
import technologiesData from './ppt/technologies.json';
import skillsData from './ppt/skills.json';
import examsData from './ppt/exams.json';
import jeeMainData from './ppt/jee-main.json';
import jeeAdvancedData from './ppt/jee-advanced.json';
import iitsData from './ppt/iits.json';
import nitsData from './ppt/nits.json';
import collegesData from './ppt/colleges.json';
import tnCollegesData from './ppt/tamil-nadu-colleges.json';
import tneaData from './ppt/tnea.json';
import afterBtechData from './ppt/after-btech.json';
import resourcesData from './ppt/resources.json';
import faqData from './ppt/faq.json';

const ALL_RECORDS: StructuredKnowledgeRecord[] = [
  ...(engineeringData as StructuredKnowledgeRecord[]),
  ...(branchesData as StructuredKnowledgeRecord[]),
  ...(careersData as StructuredKnowledgeRecord[]),
  ...(technologiesData as StructuredKnowledgeRecord[]),
  ...(skillsData as StructuredKnowledgeRecord[]),
  ...(examsData as StructuredKnowledgeRecord[]),
  ...(jeeMainData as StructuredKnowledgeRecord[]),
  ...(jeeAdvancedData as StructuredKnowledgeRecord[]),
  ...(iitsData as StructuredKnowledgeRecord[]),
  ...(nitsData as StructuredKnowledgeRecord[]),
  ...(collegesData as StructuredKnowledgeRecord[]),
  ...(tnCollegesData as StructuredKnowledgeRecord[]),
  ...(tneaData as StructuredKnowledgeRecord[]),
  ...(afterBtechData as StructuredKnowledgeRecord[]),
  ...(resourcesData as StructuredKnowledgeRecord[]),
  ...(faqData as StructuredKnowledgeRecord[]),
];

const RECORD_BY_ID = new Map<string, StructuredKnowledgeRecord>(
  ALL_RECORDS.map((r) => [r.id.toLowerCase(), r])
);

const TYPO_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\benginering\b|\bengineerin\b|\benginnering\b|\bengneering\b/gi, 'engineering'],
  [/\bjeemain\b|\bjee\s*mains\b/gi, 'jee main'],
  [/\bjeeadv\b|\bje\s*advanced\b|\bjee\s*advansed\b|\badvansed\b/gi, 'jee advanced'],
  [/\bmechancial\b|\bmechanichal\b|\bmechnical\b/gi, 'mechanical'],
  [/\bcomputar\b|\bcompter\b/gi, 'computer'],
  [/\bcolage\b|\bcolleges?\b|\bcollages?\b/gi, 'college'],
  [/\bcouncelling\b|\bcounceling\b|\bcounsiling\b/gi, 'counselling'],
  [/\bsallary\b|\bsalery\b/gi, 'salary'],
  [/\baerospase\b|\berospace\b/gi, 'aerospace'],
  [/\bbiotec\b|\bbiotek\b/gi, 'biotechnology'],
  [/\bchecmical\b|\bchemcial\b/gi, 'chemical'],
  [/\bsemicondutor\b|\bsemiconduktor\b/gi, 'semiconductor'],
  [/\bpyqs\b/gi, 'pyq'],
  // Tamil / Tanglish question markers -> clean semantic tokens alongside originals
  [/\benna\b/gi, 'what'],
  [/\bepdi\b|\beppadi\b/gi, 'how'],
  [/\bpogalam\b|\bpoganum\b/gi, 'get into pathway'],
  [/\bpadicha\b|\bpadikalam\b|\bpadikkalam\b/gi, 'study career'],
  [/\bkidaikum\b|\bvarum\b/gi, 'career job'],
  [/\bnalla\b/gi, 'good best'],
  [/\byaar\b/gi, 'who'],
  [/\benga\b/gi, 'where'],
  [/\bparuppu\b/gi, 'study'],
];

const PLAIN_SCHOOL_HINTS: Array<{ pattern: RegExp; expansion: string; targetIds?: string[] }> = [
  { pattern: /\b(cars|automobile|automobiles|engines|bikes|vehicles|machines)\b/i, expansion: 'mechanical engineering', targetIds: ['mechanical'] },
  { pattern: /\b(chips|silicon|microchips|semiconductors|processors|circuits|sensors)\b/i, expansion: 'ece vlsi electronics', targetIds: ['ece', 'tech-vlsi-semiconductors'] },
  { pattern: /\b(buildings|bridges|highways|dams|construction|skyscrapers|structures)\b/i, expansion: 'civil engineering', targetIds: ['civil'] },
  { pattern: /\b(rockets|satellites|aircraft|planes|drones|spacecraft|jets)\b/i, expansion: 'aerospace engineering', targetIds: ['aerospace'] },
  { pattern: /\b(computers|coding|programming|apps|websites|software)\b/i, expansion: 'cse computer science', targetIds: ['cse'] },
  { pattern: /\b(electricity|power grid|motors|transformers|ev drives)\b/i, expansion: 'eee electrical engineering', targetIds: ['eee'] },
  { pattern: /\b(dna|genetics|medicines|vaccines|biology engineering)\b/i, expansion: 'biotechnology engineering', targetIds: ['biotechnology'] },
  { pattern: /\b(refinery|plastics|polymers|batteries|chemical plants)\b/i, expansion: 'chemical engineering', targetIds: ['chemical'] },
];

export interface CareerKnowledgeResult {
  matched: boolean;
  intent: CareerIntent;
  normalizedQuery: string;
  resolvedQuery: string;
  activeTopicLabel: string;
  matchedRecords: StructuredKnowledgeRecord[];
  answerCard: AnswerCardData | null;
  structuredContextBlock: string;
  deterministicReply: string;
  requiresLiveVerification: boolean;
  liveReason?: string;
  cached: boolean;
}

const STATIC_QUERY_CACHE = new Map<string, CareerKnowledgeResult>();
const MAX_CACHE_SIZE = 150;

export function normalizeCareerQuery(raw: string): string {
  let out = raw.trim().replace(/\s+/g, ' ');
  for (const [regex, replacement] of TYPO_REPLACEMENTS) {
    out = out.replace(regex, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function detectPlainSchoolTarget(normalized: string): { expanded: string; boostedIds: string[] } {
  const boostedIds: string[] = [];
  let expanded = normalized;
  for (const hint of PLAIN_SCHOOL_HINTS) {
    if (hint.pattern.test(normalized)) {
      expanded += ` ${hint.expansion}`;
      if (hint.targetIds) boostedIds.push(...hint.targetIds);
    }
  }
  return { expanded, boostedIds };
}

export function checkNeedsLiveFactsForCareerQuery(raw: string): { needsLive: boolean; reason?: string } {
  const lower = raw.toLowerCase();
  // Explicit future years beyond static data year or asking exact upcoming dates/schedules
  const yearMatches = lower.match(/\b(202[6-9]|203\d)\b/g) || [];
  const hasFutureYear = yearMatches.some((y) => Number(y) > EXAM_YEAR);
  if (hasFutureYear && /\b(date|schedule|exam|notification|cutoff|fee|seat|rank|result|application|deadline)\b/i.test(lower)) {
    return { needsLive: true, reason: 'Future exam year dates/cutoffs require live official verification.' };
  }
  if (
    /\b(2027|2028|2029)\b/.test(lower) &&
    /\b(jee|tnea|gate|bitsat|viteee|nirf|iit|nit)\b/i.test(lower)
  ) {
    return { needsLive: true, reason: 'Year-specific official notification dates require live verification.' };
  }
  if (
    /\b(exact date|exam date|application deadline|registration last date|admit card|result date|closing rank|opening rank|last rank|exact cutoff|nirf rank|nirf ranking|average package|highest package|median salary|placement package|tuition fee|fees structure)\b/i.test(
      lower
    )
  ) {
    return { needsLive: true, reason: 'Live official dates, cutoffs, NIRF ranks, or placement packages require live verification.' };
  }
  return { needsLive: false };
}

function detectContextTopicFromHistory(
  conversationHistory: Array<{ role: string; content: string }>,
  activeTopic?: string | null
): string {
  if (activeTopic && activeTopic.trim()) return activeTopic.trim();
  const recentUsers = conversationHistory
    .filter((m) => m.role === 'user')
    .slice(-3)
    .reverse();

  for (const u of recentUsers) {
    const norm = normalizeCareerQuery(u.content);
    if (/\b(cse|computer science|ece|electronics|mechanical|eee|electrical|civil|chemical|biotech|biotechnology|aerospace|ai & ds|ai and ds)\b/i.test(norm)) {
      return norm;
    }
    if (/\b(iit|nit|iiit|gfti|tnea|jee main|jee advanced|gate|psu|anna university|ceg|psg|ssn)\b/i.test(norm)) {
      return norm;
    }
  }
  return '';
}

function isShortFollowUpQuery(text: string): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length > 7) return false;
  return /^(what about|how about|what jobs|which jobs|jobs\??|careers\??|scope\??|salary\??|which is better|why\??|how\??|more|details|tell me more|explain more|in detail|short|briefly|eligibility\??|books\??|skills\??|colleges\??|after this\??|what next\??)\b/i.test(
    text.trim()
  ) || /\b(what jobs|which jobs|what about nit|what about iit|which is better|in detail)\b/i.test(text.trim());
}

export function classifyCareerIntent(normalized: string, hasPriorContext: boolean): CareerIntent {
  const lower = normalized.toLowerCase();
  const wordCount = lower.split(/\s+/).filter(Boolean).length;

  // Greetings & Thanks
  if (
    wordCount <= 6 &&
    /\b(hi|hello|hey|vanakkam|good morning|good evening|good afternoon)\b/i.test(lower) &&
    !/\b(jee|iit|nit|tnea|cse|ece|engineering|branch|career)\b/i.test(lower)
  ) {
    return 'GREETING';
  }
  if (wordCount <= 6 && /\b(thanks|thank you|nandri|thx|ty)\b/i.test(lower)) {
    return 'THANKS';
  }

  // Clarification / Career Discovery
  if (
    /\b(help me choose|choose a branch|which branch should i|branch confusion|not sure which branch|confused about branch|explore branches|career test)\b/i.test(
      lower
    )
  ) {
    return 'CAREER_DISCOVERY';
  }

  // Comparisons
  if (/\b(vs|versus|compare|difference between|which is better|better than)\b/i.test(lower)) {
    if (/\b(iit|nit|iiit|gfti|college|anna|vit|sastra|ceg|psg)\b/i.test(lower)) return 'COLLEGE_COMPARISON';
    if (/\b(cse|ece|eee|mech|mechanical|civil|chemical|biotech|aerospace|ai|branch)\b/i.test(lower)) return 'BRANCH_COMPARISON';
    if (/\b(jee main|jee advanced|board|tnea|bitsat|gate|exam)\b/i.test(lower)) return 'EXAM_COMPARISON';
  }

  // Specific Exams & Pathways
  if (/\bjee advanced\b/i.test(lower)) return 'JEE_ADVANCED';
  if (/\bjee main\b/i.test(lower)) return 'JEE_MAIN';
  if (/\b(tnea|anna university counselling|200 cutoff)\b/i.test(lower)) return 'TNEA';
  if (/\b(board exam|boards vs jee|12th board|cbse board|state board|75 percent|75% criteria)\b/i.test(lower)) {
    return 'BOARD_EXAM';
  }
  if (/\b(pyq|previous year question|past paper)\b/i.test(lower)) return 'PYQ';
  if (/\b(mock test|test series|cbt practice)\b/i.test(lower)) return 'MOCK_TEST';
  if (/\b(prepare for jee|jee preparation|jee study plan|ncert|books for jee|jee tips|how to crack jee|crack iit|jee strategy|study plan)\b/i.test(lower)) {
    return 'JEE_PREPARATION';
  }

  // Colleges
  if (/\b(iits?|iit madras|iit bombay|iit delhi|iit kanpur)\b/i.test(lower)) return 'IIT';
  if (/\b(nits?|nit trichy|nit surathkal|nit warangal|nitt)\b/i.test(lower)) return 'NIT';
  if (/\b(iiits?|iiit hyderabad|iiit allahabad|iiitdm)\b/i.test(lower)) return 'IIIT';
  if (/\b(gfti|gftis)\b/i.test(lower)) return 'GFTI';
  if (/\b(tamil nadu|ceg|mit chennai|psg tech|ssn|tce|cit|gct|vit|sastra|engineering colleges|good colleges)\b/i.test(lower)) {
    return 'COLLEGE';
  }

  // After B.Tech & Special Career Routes
  if (/\b(psu|public sector|ongc|iocl|ntpc|bhel|powergrid|gail)\b/i.test(lower)) return 'PSU';
  if (/\b(government job|govt job|ies|ese|upsc|isro|drdo|barc)\b/i.test(lower)) return 'GOVERNMENT_JOB';
  if (/\b(startup|entrepreneur|entrepreneurship|found a company|business)\b/i.test(lower)) return 'ENTREPRENEURSHIP';
  if (/\b(research|phd|scientist|iisc|r&d)\b/i.test(lower)) return 'RESEARCH';
  if (/\b(m\.?tech|ms abroad|mba|gate exam|higher studies|postgraduate)\b/i.test(lower)) return 'HIGHER_STUDIES';
  if (/\b(after b\.?tech|after engineering|after graduation|what next after btech)\b/i.test(lower)) return 'AFTER_BTECH';

  // Future Tech & Skills
  if (
    /\b(future tech|emerging tech|quantum computing|robotics|iot|green tech|ev tech|space tech|vlsi|semiconductor industry|cybersecurity|cloud computing|ai future)\b/i.test(
      lower
    )
  ) {
    return 'FUTURE_TECH';
  }
  if (/\b(skill|skills|learn during engineering|portfolio|internship|github|project|problem solving)\b/i.test(lower)) {
    return 'SKILL';
  }

  // Salary & Careers
  if (/\b(salary|pay|package|ctc|lpa|income|earn|money|growth)\b/i.test(lower)) return 'SALARY';
  if (/\b(career|careers|job|jobs|roles|scope|opportunities|placement|placements)\b/i.test(lower)) return 'CAREER';

  // Branches
  if (
    /\b(cse|computer science|ece|electronics|mechanical|eee|electrical|civil|chemical|biotech|biotechnology|aerospace|ai & ds|ai and ds|branch|branches|cars|chips|buildings|rockets|computers)\b/i.test(
      lower
    )
  ) {
    return 'ENGINEERING_BRANCH';
  }

  // General Engineering / After 12th
  if (/\b(after class 12|after 12th|what is engineering|b\.?tech|b\.?e\b|engineering pathway|entrance exam|entrance exams)\b/i.test(lower)) {
    return 'GENERAL_ENGINEERING';
  }

  // Follow-up & Clarification
  if (hasPriorContext && isShortFollowUpQuery(lower)) {
    return 'FOLLOW_UP';
  }
  if (wordCount <= 3 && /\b(explain|clarify|meaning|what|huh|pardon)\b/i.test(lower)) {
    return 'CLARIFICATION';
  }

  return 'GENERAL_ENGINEERING';
}

function buildContextCombinedQuery(
  rawText: string,
  normalized: string,
  priorTopic: string,
  intent: CareerIntent
): { combinedQuery: string; contextTopic: string } {
  const lower = normalized.toLowerCase();

  // Direct branch or college pivot follow-ups
  if (priorTopic) {
    if (/^(what about|how about)\s+nit\b/i.test(lower)) {
      return { combinedQuery: `NIT admission pathway compared with ${priorTopic}`, contextTopic: 'NIT' };
    }
    if (/^(what about|how about)\s+iit\b/i.test(lower)) {
      return { combinedQuery: `IIT admission pathway compared with ${priorTopic}`, contextTopic: 'IIT' };
    }
    if (/\bwhich is better\b/i.test(lower)) {
      return { combinedQuery: `Compare ${priorTopic} options side by side`, contextTopic: priorTopic };
    }
    if (intent === 'CAREER' || /\b(what jobs|which jobs|job roles|careers|scope)\b/i.test(lower)) {
      if (!/\b(cse|ece|mechanical|eee|civil|chemical|biotech|aerospace|ai)\b/i.test(lower)) {
        return { combinedQuery: `${priorTopic} careers job roles`, contextTopic: priorTopic };
      }
    }
    if (intent === 'FOLLOW_UP' || isShortFollowUpQuery(lower)) {
      return { combinedQuery: `${priorTopic} ${normalized}`, contextTopic: priorTopic };
    }
  }

  return { combinedQuery: normalized, contextTopic: '' };
}

function scoreRecord(record: StructuredKnowledgeRecord, queryTokens: string[], fullQueryLower: string, boostedIds: string[], intent: CareerIntent): number {
  let score = 0;
  if (boostedIds.includes(record.id.toLowerCase())) score += 45;

  const titleLower = record.title.toLowerCase();
  const kwLower = record.keywords.map((k) => k.toLowerCase());
  const haystack = `${titleLower} ${record.category} ${record.summary} ${record.details.join(' ')} ${(record.careers || []).join(' ')}`.toLowerCase();

  // Exact keyword phrase hit
  for (const kw of kwLower) {
    if (fullQueryLower.includes(kw)) {
      score += kw.length >= 6 ? 32 : 20;
    }
  }

  // Exact title mention
  if (fullQueryLower.includes(titleLower)) {
    score += 36;
  }

  // Token hits
  let hits = 0;
  for (const tok of queryTokens) {
    if (kwLower.some((k) => k.includes(tok))) {
      score += 14;
      hits += 1;
    } else if (titleLower.includes(tok)) {
      score += 12;
      hits += 1;
    } else if (haystack.includes(tok)) {
      score += 5;
      hits += 1;
    }
  }

  // Intent alignment bonus
  if (intent === 'IIT' && record.id === 'iits') score += 28;
  if (intent === 'NIT' && record.id === 'nits') score += 28;
  if (intent === 'IIIT' && record.id === 'iiits') score += 28;
  if (intent === 'GFTI' && record.id === 'gftis') score += 28;
  if (intent === 'TNEA' && record.id.startsWith('tnea')) score += 28;
  if (intent === 'JEE_MAIN' && record.id === 'jee-main') score += 28;
  if (intent === 'JEE_ADVANCED' && record.id === 'jee-advanced') score += 28;
  if (intent === 'BOARD_EXAM' && record.id === 'board-vs-jee') score += 28;
  if (intent === 'CAREER_DISCOVERY' && record.id === 'faq-branch-selection') score += 40;
  if (intent === 'SALARY' && record.id === 'career-salary-growth') score += 32;
  if (intent === 'SKILL' && record.category === 'skills') score += 24;
  if (intent === 'FUTURE_TECH' && record.category === 'future-technology') score += 22;
  if ((intent === 'COLLEGE_COMPARISON' || intent === 'COLLEGE') && (record.category === 'colleges' || record.category === 'tamil-nadu-colleges')) score += 16;
  if (intent === 'PSU' && record.id === 'after-gate-mtech-psu') score += 26;
  if (intent === 'HIGHER_STUDIES' && (record.id === 'after-ms-phd' || record.id === 'after-mba' || record.id === 'after-gate-mtech-psu')) score += 20;
  if (intent === 'GOVERNMENT_JOB' && (record.id === 'after-upsc-ies' || record.id === 'after-gate-mtech-psu')) score += 24;
  if (intent === 'ENTREPRENEURSHIP' && record.id === 'after-startups') score += 28;
  if (intent === 'JEE_PREPARATION' && (record.id === 'jee-prep-skills' || record.category === 'resources')) score += 22;

  if (queryTokens.length > 0 && hits === 0 && score < 20) return 0;
  return score;
}

function buildAnswerCard(
  originalQuestion: string,
  intent: CareerIntent,
  records: StructuredKnowledgeRecord[],
  requiresLive: boolean
): AnswerCardData | null {
  if (records.length === 0) return null;
  const primary = records[0];
  const focusPoints = Array.from(
    new Set(records.flatMap((r) => r.focusPoints || r.details.slice(0, 2)))
  ).slice(0, 4);
  const careers = Array.from(
    new Set(records.flatMap((r) => r.careers || []))
  ).slice(0, 4);
  const relatedTopics = Array.from(
    new Set(records.flatMap((r) => r.relatedTopics || []))
  ).slice(0, 4);
  const firstSource = primary.sources?.[0];

  return {
    question: originalQuestion.trim(),
    title: records.length > 1 && intent.endsWith('COMPARISON')
      ? `${records[0].title} vs ${records[1].title}`
      : primary.title,
    category: primary.category.replace(/-/g, ' '),
    intent,
    focusPoints,
    careers,
    relatedTopics,
    sourceName: firstSource?.name || BASE_CURRICULUM_NAME,
    sourceUrl: firstSource?.url,
    lastUpdated: primary.lastUpdated || DATA_VERSION,
    dataNote: requiresLive
      ? 'Specific dates, cutoffs, and placement figures are checked against live official portals—verify current cycle notifications.'
      : primary.dataNote,
  };
}

function formatDeterministicReply(records: StructuredKnowledgeRecord[], intent: CareerIntent, originalQuestion: string): string {
  if (records.length === 0) return '';
  if (intent === 'CAREER_DISCOVERY') {
    const rec = records[0];
    return `${rec.summary} ${rec.details.slice(0, 4).join(' ')} Note: This is an exploration guide to help narrow interests rather than a formal aptitude score.`;
  }
  if (records.length >= 2 && intent.endsWith('COMPARISON')) {
    const a = records[0];
    const b = records[1];
    return `${a.title}: ${a.summary} ${b.title}: ${b.summary}`;
  }
  const primary = records[0];
  const topDetails = primary.details.slice(0, 2).join(' ');
  const careerLine =
    /\b(job|career|scope)\b/i.test(originalQuestion) && primary.careers && primary.careers.length > 0
      ? ` Key careers include ${primary.careers.slice(0, 4).join(', ')}.`
      : '';
  return `${primary.summary} ${topDetails}${careerLine}`.trim();
}

export function retrieveCareerKnowledge(params: {
  query: string;
  conversationHistory?: Array<{ role: string; content: string }>;
  activeTopic?: string | null;
}): CareerKnowledgeResult {
  const original = params.query.trim();
  const normalized = normalizeCareerQuery(original);
  const liveCheck = checkNeedsLiveFactsForCareerQuery(original);
  const priorTopic = detectContextTopicFromHistory(params.conversationHistory || [], params.activeTopic);
  const hasPrior = Boolean(priorTopic || (params.conversationHistory && params.conversationHistory.length > 0));
  const intent = classifyCareerIntent(normalized, hasPrior);

  // Skip static cache if date-sensitive or context-dependent follow-up
  const cacheKey = `${normalized.toLowerCase()}|${priorTopic.toLowerCase()}`;
  if (!liveCheck.needsLive && !hasPrior) {
    const hit = STATIC_QUERY_CACHE.get(cacheKey);
    if (hit) {
      return { ...hit, cached: true };
    }
  }

  // Early non-PPT intents (pure greetings / thanks)
  if (intent === 'GREETING' || intent === 'THANKS') {
    return {
      matched: false,
      intent,
      normalizedQuery: normalized,
      resolvedQuery: normalized,
      activeTopicLabel: '',
      matchedRecords: [],
      answerCard: null,
      structuredContextBlock: '',
      deterministicReply: '',
      requiresLiveVerification: false,
      cached: false,
    };
  }

  const { combinedQuery, contextTopic } = buildContextCombinedQuery(original, normalized, priorTopic, intent);
  const { expanded, boostedIds } = detectPlainSchoolTarget(combinedQuery);

  // If comparing two branches/colleges/exams explicitly, boost both matches cleanly
  const stopWords = new Set(['what', 'which', 'how', 'when', 'where', 'why', 'is', 'are', 'the', 'of', 'in', 'for', 'to', 'and', 'or', 'vs', 'after', 'best', 'good', 'tell', 'me', 'explain', 'about', 'can', 'get', 'into', 'pathway']);
  const tokens = expanded
    .toLowerCase()
    .split(/[^a-z0-9&+]+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  const scored = ALL_RECORDS.map((rec) => ({
    rec,
    score: scoreRecord(rec, tokens, expanded.toLowerCase(), boostedIds, intent),
  }))
    .filter((item) => item.score >= 16)
    .sort((a, b) => b.score - a.score);

  // If branch discovery requested and didn't hit top, include faq-branch-selection explicitly
  if (intent === 'CAREER_DISCOVERY' && !scored.some((s) => s.rec.id === 'faq-branch-selection')) {
    const disc = RECORD_BY_ID.get('faq-branch-selection');
    if (disc) scored.unshift({ rec: disc, score: 100 });
  }

  // Handle comparison follow-up ("What about NIT?" right after "What is IIT?")
  if (/^(what about|how about)\s+nit\b/i.test(normalized) && RECORD_BY_ID.has('nits') && RECORD_BY_ID.has('iits')) {
    const nit = RECORD_BY_ID.get('nits')!;
    const iit = RECORD_BY_ID.get('iits')!;
    scored.splice(0, scored.length, { rec: nit, score: 100 }, { rec: iit, score: 85 });
  }

  let topRecords = scored.slice(0, 3).map((s) => s.rec);

  // Augment from modular knowledge index (30+ branches, 20+ entrance exams, colleges, scholarships, JEE/academics)
  if (topRecords.length < 2 || (scored[0]?.score ?? 0) < 40) {
    const modularHits = searchModularKnowledge(combinedQuery, { limit: 3 });
    const existingIds = new Set(topRecords.map((r) => r.id.toLowerCase()));
    const mappedModular: StructuredKnowledgeRecord[] = modularHits
      .filter((h) => h.score >= 30 && !existingIds.has(h.record.id.toLowerCase()) && !existingIds.has(h.record.id.replace(/^ppt-/, '').toLowerCase()))
      .map((h) => ({
        id: h.record.id,
        title: h.record.title,
        category: h.record.category,
        summary: h.record.summary,
        details: h.record.details,
        keywords: h.record.keywords,
        relatedTopics: h.record.relatedTopics,
        focusPoints: h.record.skills || h.record.subjects || h.record.exams,
        careers: h.record.careerPaths,
        sources: [{ name: h.record.source, url: h.record.sourceUrl, type: 'conceptual' }],
        lastUpdated: h.record.lastVerified,
      }));
    if (mappedModular.length > 0) {
      topRecords = [...topRecords, ...mappedModular].slice(0, 3);
    }
  }

  const matched = topRecords.length > 0;

  const structuredContextBlock = matched
    ? `\n[STRUCTURED ENGINEERING & JEE KNOWLEDGE (${BASE_CURRICULUM_NAME}, Data ${DATA_VERSION})]:\n` +
      topRecords
        .map(
          (r) =>
            `- ${r.title} (${r.category}): ${r.summary}\n  Details: ${r.details.slice(0, 3).join(' | ')}${
              r.careers && r.careers.length > 0 ? `\n  Careers: ${r.careers.join(', ')}` : ''
            }${r.dataNote ? `\n  Note: ${r.dataNote}` : ''}`
        )
        .join('\n') +
      '\n'
    : '';

  const answerCard = buildAnswerCard(original, intent, topRecords, liveCheck.needsLive);
  const deterministicReply = matched ? formatDeterministicReply(topRecords, intent, original) : '';

  const result: CareerKnowledgeResult = {
    matched,
    intent,
    normalizedQuery: normalized,
    resolvedQuery: combinedQuery,
    activeTopicLabel: contextTopic || (topRecords[0]?.title ?? ''),
    matchedRecords: topRecords,
    answerCard,
    structuredContextBlock,
    deterministicReply,
    requiresLiveVerification: liveCheck.needsLive,
    liveReason: liveCheck.reason,
    cached: false,
  };

  if (!liveCheck.needsLive && !hasPrior && matched) {
    if (STATIC_QUERY_CACHE.size >= MAX_CACHE_SIZE) {
      const oldest = STATIC_QUERY_CACHE.keys().next().value;
      if (oldest) STATIC_QUERY_CACHE.delete(oldest);
    }
    STATIC_QUERY_CACHE.set(cacheKey, result);
  }

  return result;
}

export const CAREER_FAIR_CATEGORIES = [
  {
    id: 'explore_branches',
    label: 'Explore Branches',
    sampleQuery: 'Help me choose an engineering branch based on my interests',
  },
  {
    id: 'jee_tnea',
    label: 'JEE & TNEA Guide',
    sampleQuery: 'Explain the difference between JEE Main, JEE Advanced, and TNEA',
  },
  {
    id: 'colleges',
    label: 'IITs, NITs & TN Colleges',
    sampleQuery: 'Compare IITs, NITs, IIITs, and top Tamil Nadu colleges',
  },
  {
    id: 'future_tech',
    label: 'AI, Chips & Careers',
    sampleQuery: 'What are future technologies and careers in AI, VLSI, and EVs?',
  },
];
