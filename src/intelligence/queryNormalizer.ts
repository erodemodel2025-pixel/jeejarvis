/**
 * JEEJARVIS — Multilingual Query Normalization, Alias Resolution,
 * Difficulty Detection & Follow-Up Context Engine
 *
 * Handles:
 * - English, Tamil Unicode, Tanglish (Romanized Tamil), & code-switched queries
 * - Voice STT phonetic errors & common typos
 * - Academic shorthand & domain aliases (CS, ECE, PYQ, AI/ML, BITSAT, etc.)
 * - Difficulty tier inference (BEGINNER | SCHOOL | JEE | NEET | ADVANCED)
 * - Short contextual follow-up resolution ("salary?", "eligibility?", "example kudu")
 */

import {
  correctTamilTranscript,
  type TamilTextCorrectionResult,
} from './tamilTextCorrector';

export type DifficultyLevel = 'BEGINNER' | 'SCHOOL' | 'JEE' | 'NEET' | 'ADVANCED';

export interface NormalizedQueryResult {
  rawQuery: string;
  normalizedQuery: string;
  resolvedQuery: string;
  detectedLanguage: 'en' | 'ta' | 'tanglish' | 'hi';
  difficultyLevel: DifficultyLevel;
  requestedDepthHint: 'simple' | 'step_by_step' | 'detailed' | null;
  isFollowUp: boolean;
  resolvedEntity: string | null;
  extractedEntities: string[];
  extractedAliases: string[];
  tamilCorrection?: TamilTextCorrectionResult;
}

const PHONETIC_AND_TYPO_MAP: Array<[RegExp, string]> = [
  [/\bphysiscs\b|\bfisics\b|\bphysic\b/gi, 'physics'],
  [/\bchemestry\b|\bchemsitry\b|\bchemisty\b/gi, 'chemistry'],
  [/\bmathematic\b|\bmathmatics\b|\bmats\b/gi, 'mathematics'],
  [/\bthermo\s+dynamics\b|\bthermodyamics\b/gi, 'thermodynamics'],
  [/\bkinamatics\b|\bkinemetics\b/gi, 'kinematics'],
  [/\belectorstatics\b|\belectro\s+statics\b/gi, 'electrostatics'],
  [/\bcalculas\b|\bcalcullus\b/gi, 'calculus'],
  [/\bcomp\s*sci\b|\bcomp\s+science\b|\bcomptuter\b|\bcomputor\b/gi, 'computer science'],
  [/\bbit\s*sat\b|\bbits\s*sat\b/gi, 'bitsat'],
  [/\bcomdek\b|\bcomed\s*k\b/gi, 'comedk'],
  [/\bvitee\b|\bvit\s*eee\b/gi, 'viteee'],
  [/\bsrmjee\b|\bsrm\s*jeee\b/gi, 'srmjeee'],
  [/\bmht\s*cet\b|\bmhcet\b/gi, 'mht-cet'],
  [/\bwb\s*jee\b/gi, 'wbjee'],
  [/\bimu\s*cet\b/gi, 'imu-cet'],
  [/\biiser\s*iat\b/gi, 'iiser iat'],
  [/\btneaa\b|\btnaa\b|\btnea\s+counselling\b/gi, 'tnea'],
  [/\bjee\s+mains\b/gi, 'jee main'],
  [/\bjee\s+advance\b/gi, 'jee advanced'],
  [/\bneet\s+ug\b/gi, 'neet'],
  [/\bcuet\s+ug\b/gi, 'cuet'],
  [/\bsalry\b|\bsalery\b/gi, 'salary'],
  [/\beligibilty\b|\beligiblity\b|\beligibity\b/gi, 'eligibility'],
  [/\bcolleg\b|\bcolage\b/gi, 'college'],
  [/\benginering\b|\benginearing\b|\bengeeniring\b/gi, 'engineering'],
  [/\bcarreer\b|\bcarer\b/gi, 'career'],
  [/\bscolarship\b|\bscholer\s*ship\b/gi, 'scholarship'],
  [/\bsyllubus\b|\bsylabus\b/gi, 'syllabus'],
  [/\bcut\s*off\b/gi, 'cutoff'],
  [/\bmark\s*venum\b/gi, 'marks required'],
  [/\bepdi\b|\beppadi\b/gi, 'how'],
  [/\bevlo\b|\bevvlo\b/gi, 'how much'],
  [/\benna\b/gi, 'what'],
  [/\byaar\b/gi, 'who'],
  [/\benga\b/gi, 'where'],
  [/\beppo\b/gi, 'when'],
  [/\bpuriyala\b|\bpuriyila\b/gi, 'not understood explain simply'],
  [/\bsollu\b|\bsollunga\b/gi, 'tell'],
  [/\bpannu\b|\bpannunga\b/gi, 'do'],
  [/\bvenum\b/gi, 'needed'],
  [/\bkudu\b|\bkudunga\b/gi, 'give'],
  [/\beasy\s*ah\b|\beasy\s*a\b|\bsimple\s*ah\b|\bsimple\s*a\b/gi, 'simply'],
  [/\bdetail\s*ah\b|\bdetail\s*a\b/gi, 'in detail'],
];

const SHORTHAND_ALIASES: Array<[RegExp, string, string]> = [
  [/\b(cs|cse)\b/i, 'computer science engineering', 'CSE'],
  [/\b(ai\s*&?\s*ml|aiml)\b/i, 'artificial intelligence and machine learning', 'AI & ML'],
  [/\b(ai\s*&?\s*ds|aids)\b/i, 'artificial intelligence and data science', 'AI & DS'],
  [/\b(ece)\b/i, 'electronics and communication engineering', 'ECE'],
  [/\b(eee)\b/i, 'electrical and electronics engineering', 'EEE'],
  [/\b(mech)\b/i, 'mechanical engineering', 'Mechanical Engineering'],
  [/\b(biotech)\b/i, 'biotechnology engineering', 'Biotechnology'],
  [/\b(biomed)\b/i, 'biomedical engineering', 'Biomedical Engineering'],
  [/\b(aero)\b/i, 'aerospace engineering', 'Aerospace Engineering'],
  [/\b(ice)\b/i, 'instrumentation and control engineering', 'ICE'],
  [/\b(pyq|pyqs)\b/i, 'previous year questions', 'PYQ'],
  [/\b(it\s+branch|it\s+engineering|b\.?tech\s+it)\b/i, 'information technology engineering', 'IT'],
];

const TANGLISH_MARKERS =
  /\b(vanakkam|sollunga|sollu|eppadi|epdi|irukenga|iruku|nalla|theriyum|theriyuma|puriyala|puriyila|venum|aama|illa|panna|pannu|pannunga|senja|romba|konjam|ippo|enga|evlo|enna|yaar|eppo|kudu|kudunga|padikka|padikkanum|padikanum|paathukalam|nandri|kalagam|kazhagam|preparation-?ku|ku|la|ah|nu)\b/i;

const HINDI_ROMAN_MARKERS =
  /\b(namaste|kaise ho|kya hai|samjhao|samjha|batao|bataiye|kyun|kab|kahan|hindi mein|hinglish|chahiye|karna hai|padhai|pariksha)\b/i;

export function detectQueryLanguage(text: string): 'en' | 'ta' | 'tanglish' | 'hi' {
  if (!text) return 'en';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (HINDI_ROMAN_MARKERS.test(text)) return 'hi';
  if (TANGLISH_MARKERS.test(text)) return 'tanglish';
  return 'en';
}

export function detectDifficultyLevel(text: string): DifficultyLevel {
  const lower = text.toLowerCase();
  if (/\b(jee advanced|advanced level|olympiad|irodov|multi[- ]correct|hardest|iit level|deep derivation)\b/i.test(lower)) {
    return 'ADVANCED';
  }
  if (/\b(neet|ncert bio|mbbs|medical entrance|aiims)\b/i.test(lower)) {
    return 'NEET';
  }
  if (/\b(jee|jee main|nta|pyq|previous year|entrance trap|trick|percentile|josaa|mock test)\b/i.test(lower)) {
    return 'JEE';
  }
  if (/\b(beginner|simply|simple|like i am 10|eli5|basic|basics|puriyala|layman|zero level|easy ah)\b/i.test(lower)) {
    return 'BEGINNER';
  }
  if (/\b(class 11|class 12|11th|12th|cbse|board exam|state board|ncert|samacheer)\b/i.test(lower)) {
    return 'SCHOOL';
  }
  return 'SCHOOL';
}

const KNOWN_ENTITY_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Computer Science & Engineering (CSE)', regex: /\b(cse|computer science)\b/i },
  { label: 'Information Technology (IT)', regex: /\b(information technology|it branch|b\.?tech it)\b/i },
  { label: 'Artificial Intelligence & Machine Learning (AI & ML)', regex: /\b(ai\s*&?\s*ml|aiml|artificial intelligence|machine learning)\b/i },
  { label: 'Artificial Intelligence & Data Science (AI & DS)', regex: /\b(ai\s*&?\s*ds|aids|data science)\b/i },
  { label: 'Electronics & Communication Engineering (ECE)', regex: /\b(ece|electronics and communication|vlsi|semiconductor)\b/i },
  { label: 'Electrical & Electronics Engineering (EEE)', regex: /\b(eee|electrical engineering|electrical and electronics)\b/i },
  { label: 'Mechanical Engineering', regex: /\b(mechanical|mech engineering)\b/i },
  { label: 'Civil Engineering', regex: /\b(civil engineering|civil branch)\b/i },
  { label: 'Chemical Engineering', regex: /\b(chemical engineering)\b/i },
  { label: 'Biotechnology Engineering', regex: /\b(biotech|biotechnology)\b/i },
  { label: 'Biomedical Engineering', regex: /\b(biomedical)\b/i },
  { label: 'Aerospace Engineering', regex: /\b(aerospace)\b/i },
  { label: 'Aeronautical Engineering', regex: /\b(aeronautical)\b/i },
  { label: 'Automobile Engineering', regex: /\b(automobile|automotive)\b/i },
  { label: 'Robotics Engineering', regex: /\b(robotics)\b/i },
  { label: 'Mechatronics Engineering', regex: /\b(mechatronics)\b/i },
  { label: 'Marine Engineering', regex: /\b(marine engineering|imu-cet)\b/i },
  { label: 'Petroleum Engineering', regex: /\b(petroleum engineering)\b/i },
  { label: 'Mining Engineering', regex: /\b(mining engineering)\b/i },
  { label: 'Metallurgical & Materials Engineering', regex: /\b(metallurgy|metallurgical|materials engineering)\b/i },
  { label: 'Production Engineering', regex: /\b(production engineering)\b/i },
  { label: 'Industrial Engineering', regex: /\b(industrial engineering)\b/i },
  { label: 'Environmental Engineering', regex: /\b(environmental engineering)\b/i },
  { label: 'Agricultural Engineering', regex: /\b(agricultural engineering|agriculture engineering)\b/i },
  { label: 'Food Technology & Engineering', regex: /\b(food technology|food engineering)\b/i },
  { label: 'Textile Engineering', regex: /\b(textile technology|textile engineering)\b/i },
  { label: 'Instrumentation & Control Engineering', regex: /\b(instrumentation|ice engineering)\b/i },
  { label: 'Telecommunication Engineering', regex: /\b(telecommunication|telecom engineering)\b/i },
  { label: 'Architecture & Planning', regex: /\b(b\.?arch|architecture|nata)\b/i },
  { label: 'JEE Main', regex: /\b(jee main)\b/i },
  { label: 'JEE Advanced', regex: /\b(jee advanced)\b/i },
  { label: 'NEET UG', regex: /\b(neet)\b/i },
  { label: 'CUET UG', regex: /\b(cuet)\b/i },
  { label: 'NDA & NA', regex: /\b(nda|national defence academy)\b/i },
  { label: 'BITSAT', regex: /\b(bitsat|bits pilani)\b/i },
  { label: 'VITEEE', regex: /\b(viteee|vit vellore)\b/i },
  { label: 'SRMJEEE', regex: /\b(srmjeee|srm university)\b/i },
  { label: 'COMEDK', regex: /\b(comedk)\b/i },
  { label: 'MHT-CET', regex: /\b(mht-?cet)\b/i },
  { label: 'KCET', regex: /\b(kcet)\b/i },
  { label: 'TNEA', regex: /\b(tnea)\b/i },
  { label: 'NATA', regex: /\b(nata)\b/i },
  { label: 'IISER IAT', regex: /\b(iiser|iat)\b/i },
  { label: 'ICAR', regex: /\b(icar)\b/i },
  { label: 'IMU-CET', regex: /\b(imu-?cet)\b/i },
  { label: 'IIIT-H UGEE', regex: /\b(ugee|iiit hyderabad)\b/i },
  { label: 'ISI Admission Test', regex: /\b(isi kolkata|indian statistical institute|isi entrance)\b/i },
  { label: 'CMI Entrance', regex: /\b(cmi|chennai mathematical institute)\b/i },
  { label: 'NEST', regex: /\b(nest exam|niser)\b/i },
  { label: 'IITs', regex: /\b(iit|iits|iit madras|iit bombay|iit delhi|iit kanpur|iit kharagpur)\b/i },
  { label: 'NITs', regex: /\b(nit|nits|nit trichy|nit surathkal|nit warangal)\b/i },
  { label: 'IIITs', regex: /\b(iiit|iiits)\b/i },
  { label: 'GFTIs', regex: /\b(gfti|gftis)\b/i },
  { label: 'IISc Bengaluru', regex: /\b(iisc|indian institute of science)\b/i },
];

export function extractEntitiesFromText(text: string): string[] {
  const found: string[] = [];
  for (const item of KNOWN_ENTITY_PATTERNS) {
    if (item.regex.test(text)) {
      found.push(item.label);
    }
  }
  return found;
}

const FOLLOW_UP_PHRASE_RE =
  /^(?:and\s+|what about\s+|how about\s+|tell me\s+|make\s+|now\s+)?(?:salary|package|scope|eligibility|cutoff|cutoffs|fees|duration|syllabus|pattern|exam pattern|exams|jobs|career|careers|colleges|top colleges|pros|cons|difficulty|formula|example|examples|application|applications|why|how|when|where|which|explain more|in detail|short|shorter|tamil|in tamil|tanglish|more|next|first one|second one|third one|last one|first method|second method|third method|first step|second step|third step|compare both|continue that|go back to the previous topic)\??$/i;

const ORDINAL_FOLLOWUP_RE =
  /\b(?:(?:first|second|third|fourth|last|previous)\s+(?:one|method|step|point|option|approach|example)|make\s+(?:the\s+)?(?:first|second|third|it|that)\s+(?:one\s+)?(?:simpler|shorter|easier|better|more detailed)|(?:now\s+)?give\s+me\s+(?:\w+\s+)?mcqs?|compare\s+both|go\s+back\s+to\s+(?:the\s+)?(?:previous|earlier)\s+(?:topic|question|point)|continue\s+(?:that|this|it|from there))\b/i;

export interface CrossChatRecallDetection {
  isRecallQuery: boolean;
  keywords: string[];
  timeframe: 'yesterday' | 'recent' | 'all';
}

const RECALL_STOPWORDS = new Set([
  'what', 'did', 'we', 'discuss', 'discussed', 'talk', 'talked', 'about', 'yesterday',
  'last', 'time', 'previous', 'earlier', 'conversation', 'conversations', 'chat', 'chats',
  'continue', 'our', 'project', 'remember', 'the', 'code', 'created', 'made', 'wrote',
  'before', 'ago', 'with', 'from', 'that', 'this', 'you', 'me', 'tell', 'remind', 'check', 'past',
]);

export function detectCrossChatRecallQuery(text: string): CrossChatRecallDetection {
  const clean = (text || '').trim();
  if (!clean) return { isRecallQuery: false, keywords: [], timeframe: 'all' };
  const isRecallQuery =
    /\b(?:what\s+did\s+we\s+(?:discuss|talk\s+about|work\s+on)|continue\s+(?:our|the)\s+(?:previous|last|earlier)\s+(?:project|topic|work|chat|session)|remember\s+(?:the\s+)?(?:code|project|notes?|formula|conversation)\s+we\s+(?:created|wrote|discussed|did)|last\s+time\s+we\s+(?:talked|discussed|worked)|(?:earlier|previous|past)\s+(?:chat|conversation|session)s?|what\s+did\s+i\s+(?:tell|ask)\s+you\s+(?:yesterday|earlier|last\s+time|before))\b/i.test(
      clean
    );
  if (!isRecallQuery) {
    return { isRecallQuery: false, keywords: [], timeframe: 'all' };
  }
  const timeframe: 'yesterday' | 'recent' | 'all' = /\byesterday\b/i.test(clean)
    ? 'yesterday'
    : /\b(?:last\s+time|earlier|previous|recent)\b/i.test(clean)
    ? 'recent'
    : 'all';
  const keywords = Array.from(
    new Set(
      clean
        .toLowerCase()
        .replace(/[^a-z0-9\s_-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !RECALL_STOPWORDS.has(w))
    )
  ).slice(0, 8);
  return { isRecallQuery: true, keywords, timeframe };
}

export function normalizeUserQuery(
  rawQuery: string,
  conversationHistory: Array<{ role: string; content: string }> = [],
  activeTopic?: string | null
): NormalizedQueryResult {
  const cleanedRaw = rawQuery.replace(/\s+/g, ' ').trim();
  const tamilCorrection = correctTamilTranscript(cleanedRaw);
  let normalized = tamilCorrection.correctedText || cleanedRaw;

  for (const [pattern, replacement] of PHONETIC_AND_TYPO_MAP) {
    normalized = normalized.replace(pattern, replacement);
  }

  const extractedAliases: string[] = [];
  for (const [pattern, expansion, label] of SHORTHAND_ALIASES) {
    if (pattern.test(normalized)) {
      extractedAliases.push(label);
      // Keep original term + append expanded context softly if very short
      if (normalized.split(/\s+/).length <= 8 && !normalized.toLowerCase().includes(expansion)) {
        normalized = `${normalized} (${expansion})`;
      }
    }
  }

  const detectedLanguage = detectQueryLanguage(cleanedRaw);
  const difficultyLevel = detectDifficultyLevel(normalized);

  const lower = normalized.toLowerCase();
  const requestedDepthHint: NormalizedQueryResult['requestedDepthHint'] =
    /\b(short|brief|one line|one sentence|simple|puriyala|easy)\b/i.test(lower)
      ? 'simple'
      : /\b(step by step|derive|derivation|proof|solve|calculate)\b/i.test(lower)
      ? 'step_by_step'
      : /\b(in detail|deep dive|elaborate|comprehensive|full syllabus|everything about)\b/i.test(lower)
      ? 'detailed'
      : null;

  const extractedEntities = extractEntitiesFromText(normalized);
  const words = cleanedRaw.split(/\s+/).filter(Boolean);

  const hasFollowUpCue =
    FOLLOW_UP_PHRASE_RE.test(cleanedRaw.replace(/[?!.]+$/g, '').trim()) ||
    ORDINAL_FOLLOWUP_RE.test(cleanedRaw) ||
    (words.length <= 5 &&
      /\b(its|their|that|this|above|same|both|salary|eligibility|scope|cutoff|fees|example|why|how|formula|books|syllabus)\b/i.test(lower) &&
      extractedEntities.length === 0);

  let resolvedEntity: string | null = extractedEntities[0] || activeTopic || null;
  let isFollowUp = false;
  let resolvedQuery = normalized;

  if (hasFollowUpCue && extractedEntities.length === 0) {
    // Search prior turns (most recent first) for concrete entities or topic
    let candidateTopic = activeTopic || null;
    if (!candidateTopic && conversationHistory.length > 0) {
      for (let i = conversationHistory.length - 1; i >= Math.max(0, conversationHistory.length - 6); i--) {
        const msg = conversationHistory[i];
        if (!msg?.content) continue;
        const msgEntities = extractEntitiesFromText(msg.content);
        if (msgEntities.length > 0) {
          candidateTopic = msgEntities[0];
          break;
        }
        if (msg.role === 'user' && msg.content.trim().split(/\s+/).length >= 3) {
          candidateTopic = msg.content.trim().slice(0, 80);
          break;
        }
      }
    }

    if (candidateTopic) {
      isFollowUp = true;
      resolvedEntity = candidateTopic;
      resolvedQuery = `${candidateTopic}: ${normalized}`;
    }
  }

  return {
    rawQuery: cleanedRaw,
    normalizedQuery: normalized,
    resolvedQuery,
    detectedLanguage,
    difficultyLevel,
    requestedDepthHint,
    isFollowUp,
    resolvedEntity,
    extractedEntities,
    extractedAliases,
    tamilCorrection,
  };
}
