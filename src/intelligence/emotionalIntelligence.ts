/**
 * JEE JARVIS 3.0 — Emotional Intelligence & Tone Adaptation Engine
 *
 * Detects conversational mood/stress cues cautiously without fabricating human emotions.
 * Adapts tone, explanation pacing, and teaching strategy while staying calm and accurate.
 */

export type EmotionalState =
  | 'frustrated'
  | 'confused'
  | 'stressed'
  | 'disappointed'
  | 'nervous'
  | 'excited'
  | 'happy'
  | 'curious'
  | 'confident'
  | 'neutral';

export interface EmotionalAnalysisResult {
  primaryState: EmotionalState;
  confidence: number;
  toneGuidance: string;
  adaptationSummary: string;
}

const SIGNAL_RULES: Array<{
  state: EmotionalState;
  pattern: RegExp;
  baseConfidence: number;
  guidance: string;
}> = [
  {
    state: 'frustrated',
    pattern:
      /\b(still broken|not working|why won'?t this|annoying|frustrated|useless|wasting time|keep failing|ugh|wtf|stuck again|nothing works|puriyave illa|gaandu)\b/i,
    baseConfidence: 0.78,
    guidance:
      'User sounds frustrated. Skip pleasantries, acknowledge friction concisely without over-apologizing, isolate the single clearest next step, and keep tone steady and practical.',
  },
  {
    state: 'stressed',
    pattern:
      /\b(overwhelmed|too much|panic|panicking|exam tomorrow|running out of time|burnt out|burned out|exhausted|can'?t cope|anxious|tension)\b/i,
    baseConfidence: 0.76,
    guidance:
      'User sounds stressed or pressed for time. Lower cognitive load: organize into small, calm, numbered steps and prioritize high-leverage clarity first.',
  },
  {
    state: 'confused',
    pattern:
      /\b(confused|don'?t understand|do not understand|lost me|makes no sense|puriyala|samajh nahi|explain simpler|what does that even mean|how is that possible)\b/i,
    baseConfidence: 0.8,
    guidance:
      'User sounds confused. Change the explanation strategy: lead with a single everyday intuition and one concrete mini-example before any formal symbols.',
  },
  {
    state: 'disappointed',
    pattern:
      /\b(low score|failed|messed up|disappointed|bad marks|didn'?t clear|went badly|bombed)\b/i,
    baseConfidence: 0.72,
    guidance:
      'User sounds disappointed. Stay respectful, constructive, and encouraging without fake cheerfulness—help identify one concrete recovery step.',
  },
  {
    state: 'nervous',
    pattern:
      /\b(nervous|scared|worried|afraid|unsure if i can|interview tomorrow|viva)\b/i,
    baseConfidence: 0.72,
    guidance:
      'User sounds nervous. Be reassuring, crisp, and practical—focus on what can be checked or practiced calmly right now.',
  },
  {
    state: 'excited',
    pattern:
      /\b(awesome|amazing|worked!|finally got it|cracked it|so hyped|super cool|let'?s go|yesss|yay)\b/i,
    baseConfidence: 0.75,
    guidance:
      'User sounds pleased or energized. Match their positive momentum concisely without exaggeration and offer a clean logical next step.',
  },
  {
    state: 'curious',
    pattern:
      /\b(wonder why|curious|fascinating|how does .* actually work|deep dive|why does nature)\b/i,
    baseConfidence: 0.7,
    guidance:
      'User is genuinely curious. Provide crisp core mechanics first, then highlight one insightful non-obvious detail.',
  },
];

export function analyzeEmotionalContext(
  userText: string,
  recentHistory: Array<{ role: string; content: string }> = []
): EmotionalAnalysisResult {
  const clean = (userText || '').trim();
  if (!clean) {
    return {
      primaryState: 'neutral',
      confidence: 0.4,
      toneGuidance: '',
      adaptationSummary: 'Neutral baseline tone.',
    };
  }

  for (const rule of SIGNAL_RULES) {
    if (rule.pattern.test(clean)) {
      return {
        primaryState: rule.state,
        confidence: rule.baseConfidence,
        toneGuidance: rule.guidance,
        adaptationSummary: `Detected tentative ${rule.state} signal; adapting pacing and clarity.`,
      };
    }
  }

  // Check brief recent user follow-up cues (e.g. repeated short corrections)
  const lastUserMsg = [...recentHistory].reverse().find((m) => m.role === 'user')?.content || '';
  if (
    lastUserMsg &&
    /^(no|wrong|again|still no|what\?|huh\??)$/i.test(clean)
  ) {
    return {
      primaryState: 'confused',
      confidence: 0.68,
      toneGuidance:
        'Brief corrective follow-up suggests prior explanation missed the mark. Reset cleanly, double-check assumptions, and explain from a simpler angle.',
      adaptationSummary: 'Detected corrective follow-up; switching explanation angle.',
    };
  }

  return {
    primaryState: 'neutral',
    confidence: 0.5,
    toneGuidance: '',
    adaptationSummary: 'Balanced, calm, direct tone.',
  };
}
