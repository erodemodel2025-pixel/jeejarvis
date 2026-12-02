import type {
  JeeAnalyticsSummary,
  JeeProfile,
  JeeQuestion,
  JeeSubject,
  MistakeDnaRecord,
  MistakeType,
  RevisionQueueItem,
  VoiceMode,
} from '../types';
import { getJeeQuestionById, JEE_QUESTION_BANK } from './jeeQuestionBank';

export function evaluateJeeAnswer(question: JeeQuestion, userAnswer: string): boolean {
  const cleaned = (userAnswer || '').trim();
  if (!cleaned) return false;

  if (question.questionType === 'MULTI_CORRECT') {
    const expected = (question.correctOptionIndices || []).slice().sort((a, b) => a - b);
    const chosen = cleaned
      .split(/[,\s]+/)
      .map((s) => {
        const up = s.trim().toUpperCase();
        if (up === 'A' || up === '0') return 0;
        if (up === 'B' || up === '1') return 1;
        if (up === 'C' || up === '2') return 2;
        if (up === 'D' || up === '3') return 3;
        return -1;
      })
      .filter((v) => v >= 0)
      .filter((v, idx, arr) => arr.indexOf(v) === idx)
      .sort((a, b) => a - b);

    return expected.length > 0 && expected.length === chosen.length && expected.every((v, idx) => v === chosen[idx]);
  }

  if (question.questionType === 'JEE_MAIN_NUMERICAL' || question.questionType === 'INTEGER') {
    const num = Number(cleaned);
    if (!Number.isFinite(num) || question.numericalAnswer === undefined) return false;
    const tol = question.numericalTolerance ?? 0.05;
    return Math.abs(num - question.numericalAnswer) <= tol;
  }

  // Single choice MCQ / Assertion-Reason
  let idx = -1;
  const upper = cleaned.toUpperCase();
  if (upper === 'A' || upper === '0') idx = 0;
  else if (upper === 'B' || upper === '1') idx = 1;
  else if (upper === 'C' || upper === '2') idx = 2;
  else if (upper === 'D' || upper === '3') idx = 3;

  return idx >= 0 && idx === question.correctOptionIndex;
}

export function classifyMistakeDna(params: {
  question: JeeQuestion;
  userAnswer: string;
  timeSpentSec: number;
  usedHintsCount?: number;
}): Omit<MistakeDnaRecord, 'id' | 'createdAt'> {
  const { question, userAnswer, timeSpentSec, usedHintsCount = 0 } = params;
  const trimmed = (userAnswer || '').trim();

  let mistakeType: MistakeType = 'CONCEPT_ERROR';
  let whyWrong = `Your answer (${trimmed || 'blank'}) did not match the verified answer (${question.correctAnswerDisplay}).`;

  // Deterministic classification heuristics
  if (timeSpentSec <= 10 && !trimmed.length) {
    mistakeType = 'TIME_PRESSURE';
    whyWrong = 'Submitted too quickly under time pressure without completing calculation.';
  } else if (timeSpentSec <= 11 && (question.difficulty >= 3 || question.questionType === 'MULTI_CORRECT')) {
    mistakeType = 'GUESSING_ERROR';
    whyWrong = `Answered a multi-step Level-${question.difficulty} question in ${timeSpentSec}s — indicates rushing or guessing.`;
  } else if (
    (question.questionType === 'JEE_MAIN_NUMERICAL' || question.questionType === 'INTEGER') &&
    question.numericalAnswer !== undefined &&
    Number.isFinite(Number(trimmed))
  ) {
    const val = Number(trimmed);
    const ans = question.numericalAnswer;
    if (ans !== 0 && Math.abs(val + ans) <= 0.1) {
      mistakeType = 'SIGN_ERROR';
      whyWrong = `Magnitude matched (${Math.abs(ans)}), but the sign flipped (${val} instead of ${ans}).`;
    } else if (
      ans !== 0 &&
      [10, 100, 1000, 0.1, 0.01, 0.001, 273].some(
        (factor) => Math.abs(val / ans - factor) < 0.08 || Math.abs(ans / val - factor) < 0.08
      )
    ) {
      mistakeType = 'UNITS_ERROR';
      whyWrong = `Order-of-magnitude / Kelvin-to-Celsius or SI unit mismatch (${val} vs ${ans}).`;
    } else if (Math.abs(val - ans) / Math.max(1, Math.abs(ans)) < 0.25) {
      mistakeType = 'CALCULATION_ERROR';
      whyWrong = `Very close to ${ans} — arithmetic/rounding slip during final substitution.`;
    } else if (usedHintsCount >= 2) {
      mistakeType = 'FORMULA_ERROR';
      whyWrong = `Misapplied formula or boundary condition despite hints (${val} vs ${ans}).`;
    } else {
      mistakeType = 'CONCEPT_ERROR';
      whyWrong = `Core principle gap led to ${val} instead of ${ans}. Look closely at: ${question.commonTrap}`;
    }
  } else if (timeSpentSec >= 140) {
    mistakeType = 'TIME_PRESSURE';
    whyWrong = `Spent ${timeSpentSec}s over-complicating the path and missed the cleaner principle.`;
  } else if (/not|opposite|false|two|both/i.test(question.prompt) && usedHintsCount === 0 && timeSpentSec < 35) {
    mistakeType = 'READING_ERROR';
    whyWrong = `Likely missed a keyword constraint in the prompt (check: ${question.commonTrap}).`;
  } else if (usedHintsCount >= 1) {
    mistakeType = 'FORMULA_ERROR';
    whyWrong = `Applied an incorrect relation or sign inside the formula (${question.hints.formula}).`;
  } else if (question.commonTrap.toLowerCase().includes('sign') || question.commonTrap.toLowerCase().includes('invert')) {
    mistakeType = 'SIGN_ERROR';
    whyWrong = `Fell into the classic sign/inversion trap: ${question.commonTrap}`;
  } else {
    mistakeType = 'CARELESS_ERROR';
    whyWrong = `${question.commonTrap}`;
  }

  const similarId =
    question.similarIds?.[0] ||
    JEE_QUESTION_BANK.find((q) => q.subject === question.subject && q.chapter === question.chapter && q.id !== question.id)?.id ||
    JEE_QUESTION_BANK.find((q) => q.subject === question.subject && q.id !== question.id)?.id ||
    null;

  return {
    questionId: question.id,
    subject: question.subject,
    chapter: question.chapter,
    topic: question.topic,
    mistakeType,
    whyWrong,
    correctConcept: question.concept,
    shortcut: question.trick || question.hints.formula,
    howToAvoid: `Check trap before locking answer: ${question.commonTrap}`,
    similarQuestionId: similarId,
  };
}

export interface DailyMissionPlan {
  headline: string;
  targetExam: string;
  isBaseline: boolean;
  steps: Array<{
    id: string;
    label: string;
    detail: string;
    actionSection: 'practice' | 'pyq' | 'revision' | 'formulas' | 'mock' | 'focus';
    subject?: JeeSubject;
    chapter?: string;
  }>;
}

export function buildDailyJeeMission(
  profile: JeeProfile,
  analytics: JeeAnalyticsSummary,
  revisionQueue: RevisionQueueItem[]
): DailyMissionPlan {
  const isBaseline = analytics.totalAttempted === 0;
  const nowMs = Date.now();
  const dueItems = revisionQueue.filter((r) => Date.parse(r.dueAt) <= nowMs && r.stage !== 'MASTER');
  const weakestChapter = analytics.chapterStats[0];
  const latestMistake = analytics.recentMistakes[0];

  if (isBaseline) {
    return {
      headline: `TODAY'S JEE MISSION (${profile.targetExam} Baseline)`,
      targetExam: profile.targetExam,
      isBaseline: true,
      steps: [
        {
          id: 'base-1',
          label: 'Diagnostic Practice · 5 Mixed Questions',
          detail: 'Attempt Physics, Chemistry, and Maths starter questions so JARVIS can measure your true accuracy and Mistake DNA.',
          actionSection: 'practice',
        },
        {
          id: 'base-2',
          label: 'Core Formula Scan · High-Weightage Chapters',
          detail: 'Review Rotational Motion, Chemical Bonding, and Definite Integration formulas.',
          actionSection: 'formulas',
        },
        {
          id: 'base-3',
          label: 'PYQ Warmup · 3 Verified Past Problems',
          detail: 'Solve JEE Main verified PYQs cleanly with progressive hints.',
          actionSection: 'pyq',
        },
      ],
    };
  }

  const steps: DailyMissionPlan['steps'] = [];

  if (dueItems.length > 0) {
    const firstDue = dueItems[0];
    steps.push({
      id: 'due-rev',
      label: `Clear Due Revision (${dueItems.length} topic${dueItems.length > 1 ? 's' : ''} pending)`,
      detail: `Priority: ${firstDue.subject} — ${firstDue.chapter} (${firstDue.topic}), currently in ${firstDue.stage} stage.`,
      actionSection: 'revision',
      subject: firstDue.subject,
      chapter: firstDue.chapter,
    });
  }

  if (weakestChapter && weakestChapter.accuracyPct < 75) {
    steps.push({
      id: 'weak-ch',
      label: `Fix Weak Chapter: ${weakestChapter.chapter} (${weakestChapter.accuracyPct}% accuracy)`,
      detail: `${weakestChapter.subject} chapter needs focused drills (avg ${weakestChapter.avgTimeSec}s/q).`,
      actionSection: 'practice',
      subject: weakestChapter.subject,
      chapter: weakestChapter.chapter,
    });
  }

  if (latestMistake) {
    steps.push({
      id: 'mistake-fix',
      label: `Eliminate ${latestMistake.mistakeType.replace(/_/g, ' ')}`,
      detail: `Last miss in ${latestMistake.chapter}: ${latestMistake.howToAvoid}`,
      actionSection: 'practice',
      subject: latestMistake.subject,
      chapter: latestMistake.chapter,
    });
  }

  steps.push({
    id: 'mock-or-pyq',
    label: analytics.totalAttempted >= 8 ? 'Timed Section Mock or PYQ Drill' : 'PYQ Accuracy Builder',
    detail:
      analytics.totalAttempted >= 8
        ? 'Run a timed 30-min JEE Main mock (+4 / -1) to test speed under pressure.'
        : 'Solve 5 PYQs across Level 2–3 to calibrate adaptive difficulty.',
    actionSection: analytics.totalAttempted >= 8 ? 'mock' : 'pyq',
  });

  return {
    headline: `TODAY'S JEE MISSION · ${analytics.accuracyPct}% Overall Accuracy (${analytics.totalAttempted} solved)`,
    targetExam: profile.targetExam,
    isBaseline: false,
    steps,
  };
}

export interface JeeVoiceCommandAction {
  type:
    | 'open_practice'
    | 'open_pyq'
    | 'open_mock'
    | 'open_revision'
    | 'open_formulas'
    | 'open_analytics'
    | 'open_focus'
    | 'switch_mode'
    | 'report_weak_chapters'
    | 'explain_last_mistake'
    | 'daily_mission';
  subject?: JeeSubject;
  chapter?: string;
  difficultyDelta?: number;
  count?: number;
  durationMinutes?: number;
  voiceMode?: VoiceMode;
}

export function detectJeeCommand(text: string): JeeVoiceCommandAction | null {
  const lower = text
    .trim()
    .toLowerCase()
    .replace(/^(?:hey\s+jarvis|jarvis)[,:\s]+/i, '')
    .trim();

  // Mode switching
  if (/\b(?:switch|set|enter|enable)\s+(?:to\s+)?(study|jee|rapid\s*fire|doubt|mock|revision)\s+mode\b/i.test(lower)) {
    const m = lower.match(/(study|jee|rapid\s*fire|doubt|mock|revision)/i)?.[1] || 'jee';
    const normalized = m.replace(/\s+/g, '_') as VoiceMode;
    return { type: 'switch_mode', voiceMode: normalized };
  }

  // Mock timer command: "start a 30 minute mock"
  const mockMatch = lower.match(/\b(?:start|begin|open|launch)\s+(?:a\s+)?(?:(\d+)\s*(?:min|minute|minutes)?\s*)?(?:jee\s*)?mock(?:\s+test|\s+exam|\s+session)?\b/i);
  if (mockMatch || lower === '/mock') {
    const mins = mockMatch?.[1] ? Math.max(5, Math.min(180, Number(mockMatch[1]))) : 30;
    return { type: 'open_mock', durationMinutes: mins };
  }

  // Focus timer command
  const focusMatch = lower.match(/\b(?:start|begin|open|launch)\s+(?:a\s+)?(?:(\d+)\s*(?:min|minute|minutes)?\s*)?focus\s*(?:session|timer|mode)?\b/i);
  if (focusMatch || lower === '/focus') {
    const mins = focusMatch?.[1] ? Number(focusMatch[1]) : 25;
    return { type: 'open_focus', durationMinutes: mins };
  }

  // Practice session command: "start a JEE Physics practice session", "open physics practice", "practice chemistry"
  const sessionMatch = lower.match(
    /(?:start|begin|open|launch)\s+(?:a\s+|an\s+)?(?:jee\s*(?:main|advanced)?\s*)?(?:(physics|chemistry|maths|mathematics)\s+)?(?:jee\s*(?:main|advanced)?\s*)?practice(?:\s+session|\s+mode|\s+questions?)?(?:\s+(?:on|for|in)\s+([a-z\s]+))?/i
  );
  if (sessionMatch) {
    const subjRaw = sessionMatch[1];
    const subject: JeeSubject | undefined = subjRaw
      ? /phys/i.test(subjRaw)
        ? 'Physics'
        : /chem/i.test(subjRaw)
        ? 'Chemistry'
        : 'Mathematics'
      : undefined;
    const chapter = sessionMatch[2]?.trim() || undefined;
    return { type: 'open_practice', subject, chapter };
  }

  // Weak chapters query
  if (/\b(what are my weak chapters|weak chapters|weak topics|my weaknesses)\b/i.test(lower)) {
    return { type: 'report_weak_chapters' };
  }

  // Explain last mistake
  if (/\b(explain my last mistake|what was my last mistake|last mistake)\b/i.test(lower)) {
    return { type: 'explain_last_mistake' };
  }

  // Daily study mission
  if (/\b(what should i study (?:today|now)|today'?s? mission|study plan|what should i do next)\b/i.test(lower)) {
    return { type: 'daily_mission' };
  }

  // Harder question
  if (/\b(give me a harder question|harder question|increase difficulty|tougher question)\b/i.test(lower)) {
    return { type: 'open_practice', difficultyDelta: 1 };
  }

  // Revision
  if (/\b(revise today'?s? topics|due for revision|open revision|start revision)\b/i.test(lower) || lower === '/revision') {
    return { type: 'open_revision' };
  }

  // PYQs
  if (/\b(open pyq|show pyqs|previous year questions|pyq explorer)\b/i.test(lower) || lower === '/pyq') {
    return { type: 'open_pyq' };
  }

  // Formula library
  if (/\b(formula library|open formulas|show formulas|jee tricks|jee shortcuts)\b/i.test(lower) || lower === '/formulas') {
    return { type: 'open_formulas' };
  }

  // Analytics / Profile
  if (/\b(analytics|my profile|jee profile|my accuracy|my progress|study progress)\b/i.test(lower) || lower === '/analytics') {
    return { type: 'open_analytics' };
  }

  // "give me a JEE Main question" / "test me on rotation" / "give me 10 chemistry questions" / "practice physics"
  const qMatch = lower.match(
    /(?:give me|test me on|ask me|practice)\s+(?:(\d+)\s+)?(?:(physics|chemistry|maths|mathematics)\s+)?(?:jee\s*(?:main|advanced)?\s*)?(?:questions?|mcqs?|problems?|practice)?(?:\s+on\s+([a-z\s]+))?/i
  );
  const testOnMatch = lower.match(/^test me on\s+([a-z\s]+)$/i);

  if (
    (qMatch && (qMatch[1] || qMatch[2] || qMatch[3] || /\b(questions?|mcqs?|problems?|practice)\b/i.test(lower))) ||
    testOnMatch
  ) {
    const subjRaw = qMatch?.[2];
    const subject: JeeSubject | undefined = subjRaw
      ? /phys/i.test(subjRaw)
        ? 'Physics'
        : /chem/i.test(subjRaw)
        ? 'Chemistry'
        : 'Mathematics'
      : undefined;
    const chapter = (qMatch?.[3] || testOnMatch?.[1] || '').trim() || undefined;
    const count = qMatch?.[1] ? Math.max(1, Math.min(20, Number(qMatch[1]))) : 1;
    return { type: 'open_practice', subject, chapter, count };
  }

  return null;
}

export function getSuggestedPracticeQuestion(params: {
  subject?: JeeSubject;
  chapter?: string;
  targetDifficulty?: number;
  excludeIds?: string[];
}): JeeQuestion {
  const excluded = new Set(params.excludeIds || []);
  let pool = JEE_QUESTION_BANK.filter((q) => !excluded.has(q.id));
  if (pool.length === 0) pool = [...JEE_QUESTION_BANK];

  if (params.subject) {
    const subjPool = pool.filter((q) => q.subject === params.subject);
    if (subjPool.length > 0) pool = subjPool;
  }
  if (params.chapter) {
    const ch = params.chapter.toLowerCase();
    const chPool = pool.filter(
      (q) => q.chapter.toLowerCase().includes(ch) || q.topic.toLowerCase().includes(ch)
    );
    if (chPool.length > 0) pool = chPool;
  }
  if (params.targetDifficulty) {
    const diffPool = pool.filter((q) => Math.abs(q.difficulty - params.targetDifficulty!) <= 1);
    if (diffPool.length > 0) pool = diffPool;
  }

  return pool[Math.floor(Math.random() * pool.length)] || JEE_QUESTION_BANK[0];
}

export { getJeeQuestionById };
