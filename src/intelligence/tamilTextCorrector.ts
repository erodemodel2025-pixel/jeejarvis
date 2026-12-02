/**
 * Context-Aware Tamil Spelling, Script & Transliteration Corrector
 * ----------------------------------------------------------------
 * Fixes frequent Tamil speech-recognition / transliteration errors (such as
 * confusing "கலகம்" [revolt/commotion/uprising] with "கழகம்" [organization/association/party])
 * WITHOUT applying destructive blind global replacements.
 *
 * Always preserves both originalText and correctedText so the UI can show
 * when a correction was applied.
 */

export interface TamilCorrectionEntry {
  from: string;
  to: string;
  reason: string;
}

export interface TamilTextCorrectionResult {
  originalText: string;
  correctedText: string;
  correctionApplied: boolean;
  corrections: TamilCorrectionEntry[];
}

const REVOLT_CONTEXT_PATTERNS: RegExp[] = [
  /\b(?:1857|1806|1858|1799|1942|1946)\b/,
  /(?:^|[\s.,!?;:'"()\-—/])(?:சிப்பாய்|வேலூர்|பாளையக்காரர்|ஆங்கிலேய|பிரிட்டிஷ்|கிழக்கிந்திய|புரட்சி|போராட்டம்|எழுச்சி|கலவரம்|குழப்பம்|அமைதியின்மை|மோதல்|எதிர்ப்பு|கிளர்ச்சி|வெடித்தது|நடந்தது|ஏற்பட்டது|தூண்டிய|அடக்கிய|தொடங்கிய)/,
  /\b(?:sepoy|vellore|mutiny|revolt|rebellion|uprising|insurrection|riot|unrest|commotion|clash|kalagam|1857|1806)\b/i,
];

const ORGANIZATION_CONTEXT_PATTERNS: RegExp[] = [
  /(?:^|[\s.,!?;:'"()\-—/])(?:தமிழ்\s*சங்க|சங்கம்?|மாணவர்|திராவிட|அமைப்பு|கல்வி|வாரியம்|கூட்டுறவு|இலக்கிய|கட்சி|இயக்கம்|மகளிர்|இளைஞர்|தி\.?மு\.?க|அ\.?தி\.?மு\.?க|அண்ணா|நற்பணி|மன்றம்|நிறுவனம்|குழுமம்|பல்கலை)/,
  /\b(?:dmk|aiadmk|kazhagam|association|society|organization|organisation|federation|party|board|council|club|university|sangam)\b/i,
];

// Matches standalone inflected forms of கழகம் with safe Tamil token boundaries
// Never matches inside compound nouns like "பல்கலைக்கழகம்" or "அமைப்புக்கழகம்".
const KAZHAGAM_TOKEN_RE =
  /(^|[\s.,!?;:'"()\-—/])(கழக(?:ம்|த்தை|த்தின்|த்தில்|த்திற்கு|த்தால்|ங்கள்|க்)?)(?=$|[\s.,!?;:'"()\-—/])/g;

const JEE_TAMIL_PHONETIC_FIXES: Array<{ regex: RegExp; to: string; reason: string }> = [
  {
    regex: /(^|[\s.,!?;:'"()\-—/])(?:ஜே\.?\s*இ\.?\s*இ|ஜெ\.?\s*இ\.?\s*இ|ஜேஇஇ|ஜெஇஇ)(?=$|[\s.,!?;:'"()\-—/])/g,
    to: '$1JEE',
    reason: 'Normalized Tamil phonetic JEE acronym',
  },
  {
    regex: /(^|[\s.,!?;:'"()\-—/])(?:என்\.?\s*சி\.?\s*இ\.?\s*ஆர்\.?\s*டி|என்சிஇஆர்டி)(?=$|[\s.,!?;:'"()\-—/])/g,
    to: '$1NCERT',
    reason: 'Normalized Tamil phonetic NCERT acronym',
  },
  {
    regex: /(^|[\s.,!?;:'"()\-—/])(?:ஐ\.?\s*ஐ\.?\s*டி|ஐஐடி)(?=$|[\s.,!?;:'"()\-—/])/g,
    to: '$1IIT',
    reason: 'Normalized Tamil phonetic IIT acronym',
  },
];

function inflectKazhagamToKalagam(matched: string): string {
  // Replace only the leading stem "கழக" -> "கலக" while preserving suffix (-ம், -த்தை, -த்தின், -த்தில், -க், -ங்கள்)
  if (matched.startsWith('கழக')) {
    return 'கலக' + matched.slice(3);
  }
  return matched;
}

export function correctTamilTranscript(input: string): TamilTextCorrectionResult {
  const originalText = (input || '').trim();
  if (!originalText) {
    return {
      originalText: '',
      correctedText: '',
      correctionApplied: false,
      corrections: [],
    };
  }

  let working = originalText;
  const corrections: TamilCorrectionEntry[] = [];

  // 1. Safe standalone acronym normalization for Tamil STT (e.g., ஜே இ இ -> JEE)
  for (const rule of JEE_TAMIL_PHONETIC_FIXES) {
    const next = working.replace(rule.regex, rule.to);
    if (next !== working) {
      corrections.push({
        from: working,
        to: next,
        reason: rule.reason,
      });
      working = next;
    }
  }

  // 2. Context-aware disambiguation: கழகம் -> கலகம் ONLY in revolt/riot/commotion contexts
  if (/கழக/.test(working)) {
    const revoltScore = REVOLT_CONTEXT_PATTERNS.reduce(
      (score, re) => (re.test(working) ? score + 1 : score),
      0
    );
    const orgScore = ORGANIZATION_CONTEXT_PATTERNS.reduce(
      (score, re) => (re.test(working) ? score + 1 : score),
      0
    );

    // Only rewrite standalone கழகம் forms when historical/revolt/commotion evidence clearly wins over org cues
    if (revoltScore > 0 && revoltScore > orgScore) {
      const next = working.replace(KAZHAGAM_TOKEN_RE, (_full, prefix: string, token: string) => {
        const replacement = inflectKazhagamToKalagam(token);
        if (replacement !== token) {
          corrections.push({
            from: token,
            to: replacement,
            reason: 'Context indicates revolt/uprising/commotion ("கலகம்") rather than organization ("கழகம்")',
          });
        }
        return `${prefix}${replacement}`;
      });
      working = next;
    }
  }

  return {
    originalText,
    correctedText: working,
    correctionApplied: working !== originalText,
    corrections,
  };
}
