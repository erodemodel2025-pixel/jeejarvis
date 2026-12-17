import { QuestionDomain } from '../types';
import { inspectResponseCompleteness } from './mathResponseGuard';

export interface QualityCheckResult {
  passed: boolean;
  issues: string[];
  correctiveInstruction?: string;
}

const UNREQUESTED_STEM_METAPHOR_PATTERNS = [
  /\b(thermodynamics|enthalpy|entropy|equilibrium constant|doppler|calculus|derivative|integral|momentum|velocity vector|stoichiometry|quantum mechanics|newton'?s law)\b/i,
];

const GENERIC_FILLER_OPENERS = [
  /^(?:great question!|that's an interesting question!|as an ai(?: language model)?,|certainly! i would be happy to)/i,
];

// Detect overly specific fabricated-sounding numeric claims when not backed by verified context
const SPECIFIC_DYNAMIC_NUMBER_PATTERNS = [
  /\b(?:closing|opening)\s+rank\b[^.]{0,50}\b(?:is|was|will be|around)\s+\d{1,6}\b/i,
  /\b(?:exact|expected)\s+cutoff\b[^.]{0,40}\b(?:is|was|will be)\s+\d{1,3}\b/i,
  /\b(?:nirf|rank(?:ed)?)\s*#?\s*\d{1,3}\s+in\s+202[4-9]\b/i,
  /\b\d+(?:\.\d+)?\s*(?:-\s*\d+(?:\.\d+)?\s*)?lpa\s+(?:median|average|highest)\s+package\b|\b(?:median|average)\s+package\s+(?:is|of)\s+(?:₹|rs\.?\s*)?\d+(?:\.\d+)?\s*lpa\b/i,
];

export function validateAnswerQuality(params: {
  userText: string;
  reply: string;
  domain: QuestionDomain;
  hasVerifiedEvidence?: boolean;
}): QualityCheckResult {
  const { userText, reply, domain, hasVerifiedEvidence } = params;
  const issues: string[] = [];
  const trimmedReply = reply.trim();

  if (!trimmedReply || trimmedReply.length < 4) {
    issues.push('Reply is empty or too short.');
  }

  // 0. Check mathematical / LaTeX / block completeness
  const completeness = inspectResponseCompleteness(trimmedReply);
  if (!completeness.isComplete) {
    issues.push(...completeness.reasons);
  }

  // 1. Prevent forcing STEM analogies into everyday / personal / social conversations
  if (domain === 'personal_social' || domain === 'everyday_conversation') {
    const userAskedStem = /\b(physics|chemistry|math|calculus|quantum|newton|thermodynamics)\b/i.test(userText);
    if (!userAskedStem) {
      for (const rx of UNREQUESTED_STEM_METAPHOR_PATTERNS) {
        if (rx.test(trimmedReply)) {
          issues.push('Unrequested STEM/engineering jargon forced into personal or everyday reply.');
          break;
        }
      }
    }
  }

  // 2. Reject robotic generic AI openers
  for (const rx of GENERIC_FILLER_OPENERS) {
    if (rx.test(trimmedReply)) {
      issues.push('Robotic filler phrase detected at start of reply.');
      break;
    }
  }

  // 3. Reject potentially fabricated specific dynamic cutoffs/ranks unless verified live/KB context provided
  if (!hasVerifiedEvidence && (domain === 'career_guidance' || domain === 'engineering_jee')) {
    for (const rx of SPECIFIC_DYNAMIC_NUMBER_PATTERNS) {
      if (rx.test(trimmedReply)) {
        issues.push('Unverified exact dynamic cutoff/rank figure stated without live official verification.');
        break;
      }
    }
  }

  // 4. Keep short conversational queries proportional unless user asked for detail
  const isShortUser = userText.trim().split(/\s+/).length <= 5;
  const askedDetail = /\b(explain|detail|step by step|derive|why|list|compare|roadmap|syllabus)\b/i.test(userText);
  if (domain === 'everyday_conversation' && isShortUser && !askedDetail && trimmedReply.length > 520) {
    issues.push('Reply overly verbose for a short everyday query.');
  }

  if (issues.length === 0) {
    return { passed: true, issues: [] };
  }

  return {
    passed: false,
    issues,
    correctiveInstruction: `REWRITE INSTRUCTION: Fix these quality issues: ${issues.join(
      ' '
    )}. Answer directly, completely close every LaTeX/math and code delimiter, never truncate equations, and NEVER fabricate unverified cutoffs, ranks, or dates.`,
  };
}
