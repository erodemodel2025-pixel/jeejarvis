/**
 * JEEJARVIS — Mathematical Completeness Guard, Auto-Continuation & Trigonometry Pedagogy Engine
 *
 * Edge-safe (zero Node built-ins) so it runs identically on Express, Cloudflare Worker, and React UI.
 * Prevents truncated equations, unclosed KaTeX/code blocks, raw internal telemetry leaks,
 * and ensures mathematically rigorous trig/calculus/algebra formatting.
 */

export interface CompletenessCheckResult {
  isComplete: boolean;
  needsContinuation: boolean;
  reasons: string[];
}

const MATH_OR_STEM_QUERY_REGEX =
  /\b(math|maths|mathematics|trig|trigonometr(?:y|ic)|general\s+solution|principal\s+solution|sin|cos|tan|cot|sec|cosec|csc|arcsin|arccos|arctan|radian|radians|degree|degrees|solve|equation|derive|derivation|prove|proof|theorem|formula|integral|integrate|differentiate|derivative|calculus|limit|limits|summation|sigma|matrix|matrices|determinant|eigen|vector|quadratic|polynomial|logarithm|binomial|probability|permutation|combination|complex\s+number|parabola|ellipse|hyperbola|geometry|algebra|arithmetic|fraction|fractions)\b|[\u0B80-\u0BFF].*(?:sin|cos|tan|கணக்கு|சமன்பாடு|தீர்வு|வகைக்கெழு|தொகையீடு)/i;

export function isMathOrStemQuery(userText: string, domain?: string): boolean {
  if (domain === 'mathematics' || domain === 'physics' || domain === 'chemistry' || domain === 'engineering_jee') {
    return true;
  }
  return MATH_OR_STEM_QUERY_REGEX.test(userText || '');
}

/**
 * Strips any internal diagnostic/telemetry/thinking tags that must never reach users.
 */
export function sanitizePublicMathAndText(text: string): string {
  return String(text || '')
    .replace(/\uFFFD/g, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/\[(?:ROUTED|API|DEBUG|INTERNAL|EVALUATOR|TTFT|LATENCY)[^\]]*\]/gi, '')
    .replace(/^\s*(?:TTFT|Generation Latency|Model Routing|Internal Evaluator|Token Stats)\s*:[^\n]*\n?/gim, '')
    .trim();
}

function countRegexMatches(text: string, rx: RegExp): number {
  const m = text.match(rx);
  return m ? m.length : 0;
}

function stripFencedCodeBlocks(text: string): string {
  return text.replace(/```[\s\S]*?```/g, ' ');
}

function countUnescapedInlineDollars(textWithoutDisplayOrCode: string): number {
  // Remove $$...$$ first, then count unescaped single $
  const noDisplay = textWithoutDisplayOrCode.replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/\$\$/g, '');
  let count = 0;
  for (let i = 0; i < noDisplay.length; i++) {
    if (noDisplay[i] === '$' && (i === 0 || noDisplay[i - 1] !== '\\')) {
      count += 1;
    }
  }
  return count;
}

/**
 * Checks finishReason AND structural/mathematical completeness of a generated response.
 */
export function inspectResponseCompleteness(
  rawText: string,
  finishReason?: string | null
): CompletenessCheckResult {
  const text = String(rawText || '').trim();
  const reasons: string[] = [];

  if (!text) {
    return {
      isComplete: false,
      needsContinuation: false,
      reasons: ['Empty response text.'],
    };
  }

  const normalizedReason = String(finishReason || '').trim().toUpperCase();
  if (
    normalizedReason === 'MAX_TOKENS' ||
    normalizedReason === 'LENGTH' ||
    normalizedReason === 'MAX_OUTPUT_TOKENS'
  ) {
    reasons.push(`Model stopped at token limit (${finishReason}).`);
  }

  // 1. Code fence balance
  const codeFenceCount = countRegexMatches(text, /```/g);
  if (codeFenceCount % 2 !== 0) {
    reasons.push('Unclosed fenced code block.');
  }

  const textNoCode = stripFencedCodeBlocks(text);

  // 2. Display math $$...$$ balance
  const doubleDollarCount = countRegexMatches(textNoCode, /(?<!\\)\$\$/g);
  if (doubleDollarCount % 2 !== 0) {
    reasons.push('Unclosed $$ display math block.');
  }

  // 3. \[ ... \] balance
  const openBracketMath = countRegexMatches(textNoCode, /\\\[/g);
  const closeBracketMath = countRegexMatches(textNoCode, /\\\]/g);
  if (openBracketMath > closeBracketMath) {
    reasons.push('Unclosed \\[...\\] display math expression.');
  }

  // 4. \( ... \) balance
  const openParenMath = countRegexMatches(textNoCode, /\\\(/g);
  const closeParenMath = countRegexMatches(textNoCode, /\\\)/g);
  if (openParenMath > closeParenMath) {
    reasons.push('Unclosed \\(...\\) inline math expression.');
  }

  // 5. Single $ inline math balance
  const inlineDollarCount = countUnescapedInlineDollars(textNoCode);
  if (inlineDollarCount % 2 !== 0) {
    reasons.push('Unclosed inline $...$ math delimiter.');
  }

  // 6. LaTeX \begin{env} ... \end{env} balance
  const beginEnvs = textNoCode.match(/\\begin\{([a-zA-Z*]+)\}/g) || [];
  const endEnvs = textNoCode.match(/\\end\{([a-zA-Z*]+)\}/g) || [];
  if (beginEnvs.length > endEnvs.length) {
    reasons.push('Unclosed LaTeX environment (\\begin{...} missing \\end{...}).');
  }

  // 7. Check inside display math blocks for unbalanced braces {}
  const displayBlocks = textNoCode.match(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g) || [];
  for (const blk of displayBlocks) {
    let depth = 0;
    for (let i = 0; i < blk.length; i++) {
      if (blk[i] === '{' && blk[i - 1] !== '\\') depth += 1;
      else if (blk[i] === '}' && blk[i - 1] !== '\\') depth -= 1;
    }
    if (depth !== 0) {
      reasons.push('Unbalanced curly braces inside LaTeX math block.');
      break;
    }
  }

  // 8. Check abrupt trailing cut-off (trailing operator, open paren, trailing colon, dangling LaTeX command)
  const tail = text.slice(-80).trimEnd();
  if (
    /(?:=|\+|-|\\pm|\\mp|\\times|\\cdot|\\div|\\frac\{[^}]*\}?|\\sqrt\{[^}]*|\\left[\(\[\{.]?|\\in|\\implies|\\Rightarrow|,|:|\(|\[)\s*$/.test(
      tail
    )
  ) {
    reasons.push('Response ended abruptly with a trailing operator, delimiter, or unfinished equation.');
  }

  const needsContinuation = reasons.length > 0;
  return {
    isComplete: !needsContinuation,
    needsContinuation,
    reasons,
  };
}

/**
 * Merges a continuation chunk onto the existing prefix without duplicating overlapping tail text.
 */
export function mergeContinuationReply(existing: string, continuation: string): string {
  const base = existing.trimEnd();
  const next = continuation.trimStart();
  if (!next) return base;
  if (!base) return next;

  const maxCheck = Math.min(80, base.length, next.length);
  let overlapLen = 0;
  for (let len = maxCheck; len >= 4; len--) {
    if (base.slice(-len) === next.slice(0, len)) {
      overlapLen = len;
      break;
    }
  }
  const cleanNext = overlapLen > 0 ? next.slice(overlapLen) : next;
  if (!cleanNext.trim()) return base;

  // Preserve clean boundary spacing/newline
  const needsNewline =
    base.endsWith('$$') ||
    base.endsWith('\\]') ||
    cleanNext.startsWith('$$') ||
    cleanNext.startsWith('#') ||
    cleanNext.startsWith('- ');
  const sep = needsNewline
    ? '\n\n'
    : /^\s/.test(cleanNext) || /^[.,;:!?)\]}]/.test(cleanNext) || /[(\[{_=^]$/.test(base)
    ? ''
    : ' ';
  return `${base}${sep}${cleanNext}`;
}

/**
 * Builds specialized mathematics teaching instructions for the LLM so answers are direct,
 * mathematically accurate, properly formatted in KaTeX LaTeX, and free of principal/general confusion.
 */
export function buildMathTeachingGuidance(userText: string): string {
  const q = (userText || '').toLowerCase();
  const asksTrig = /\b(sin|cos|tan|cot|sec|cosec|csc|trigonometr|general solution|principal solution)\b/i.test(q);
  const asksDegrees = /\bdegree|degrees|°\b/i.test(q);

  const lines = [
    '[MATHEMATICS & LATEX FORMATTING DIRECTIVE]:',
    '- Give the direct mathematical formula or answer FIRST, followed by a clear explanation in simple language.',
    '- Use valid KaTeX LaTeX delimiters: $...$ for inline math and $$...$$ for standalone display equations.',
    '- Properly close every $, $$, \\(, \\), \\[, \\], and \\begin{...}/\\end{...} environment. Never leave equations unfinished.',
    '- Explain the meaning of symbols clearly (for example, explain that $n \\in \\mathbb{Z}$ means $n$ can be any integer: $\\dots, -2, -1, 0, 1, 2, \\dots$).',
    '- When solving a problem or introducing a formula, include at least one clear worked example.',
    '- Never include internal model names, token stats, latency, or debugging notes.',
  ];

  if (asksTrig) {
    lines.push(
      '- TRIGONOMETRIC GENERAL SOLUTIONS RULES:',
      '  * Clearly distinguish General Solution (all infinitely many angles satisfying the equation using $n \\in \\mathbb{Z}$) from Principal Solution (solutions restricted to one principal interval such as $[0, 2\\pi)$).',
      '  * State clearly that standard general-solution formulas use RADIANS unless degrees are used.',
      '  * Verified formulas (radians):',
      '    - $\\sin(x) = \\sin(a) \\implies x = n\\pi + (-1)^n a$, where $n \\in \\mathbb{Z}$ (Special case $\\sin(x) = 0 \\implies x = n\\pi$).',
      '    - $\\cos(x) = \\cos(a) \\implies x = 2n\\pi \\pm a$, where $n \\in \\mathbb{Z}$ (Special case $\\cos(x) = 0 \\implies x = (2n + 1)\\frac{\\pi}{2}$).',
      '    - $\\tan(x) = \\tan(a) \\implies x = n\\pi + a$, where $n \\in \\mathbb{Z}$ (Special case $\\tan(x) = 0 \\implies x = n\\pi$).',
      asksDegrees
        ? '  * Since the user asked about degrees, also provide exact degree equivalents ($180^\\circ$ for $\\pi$, $360^\\circ$ for $2\\pi$, $(2n+1)90^\\circ$ for $(2n+1)\\pi/2$).'
        : '  * Mention that these formulas use radians (and degree equivalents use $360^\\circ n$ or $180^\\circ n$ if converted to degrees).'
    );
  }

  return lines.join('\n');
}

/**
 * Deterministic verified mathematical synthesis for trigonometric general solutions
 * when offline / free-quota exhausted / provider fallback is needed.
 */
export function synthesizeTrigGeneralSolutionFallback(
  userText: string,
  effectiveLang: string = 'en'
): { matched: boolean; reply: string } {
  const q = (userText || '').trim();
  if (!q) return { matched: false, reply: '' };

  const asksGeneralTrig =
    /\bgeneral\s+solutions?\b/i.test(q) &&
    /\b(sin|cos|tan|sine|cosine|tangent|trig|trigonometric)\b/i.test(q);
  if (!asksGeneralTrig) {
    return { matched: false, reply: '' };
  }

  const wantsSin = /\b(sin|sine)\b/i.test(q);
  const wantsCos = /\b(cos|cosine)\b/i.test(q);
  const wantsTan = /\b(tan|tangent)\b/i.test(q);
  const wantsDegrees = /\b(degree|degrees|°)\b/i.test(q);
  const includeAll = !wantsSin && !wantsCos && !wantsTan;

  const sections: string[] = [];

  if (effectiveLang === 'ta' || effectiveLang === 'tanglish') {
    sections.push(
      effectiveLang === 'ta'
        ? '**முக்கோணவியல் பொதுத் தீர்வுகள் (Trigonometric General Solutions — Radians)**\n\nகீழே உள்ள அனைத்து சூத்திரங்களும் **ரேடியன்களில் (radians)** உள்ளன. இங்கு $n \\in \\mathbb{Z}$ என்பது $n$ எந்தவொரு முழு எண்ணாகவும் ($\\dots, -2, -1, 0, 1, 2, \\dots$) இருக்கலாம் என்பதைக் குறிக்கிறது.'
        : '**Trigonometric General Solutions (Radians)**\n\nAll standard general solution formulas use **radians**. In every formula below, $n \\in \\mathbb{Z}$ means $n$ can be any integer ($\\dots, -2, -1, 0, 1, 2, \\dots$).'
    );
  } else {
    sections.push(
      'Here are the standard **trigonometric general solutions** in **radians** (where $n \\in \\mathbb{Z}$ means $n$ can be any integer: $\\dots, -2, -1, 0, 1, 2, \\dots$). Note that a **general solution** gives every angle across all rotations, whereas a **principal solution** gives only the angle(s) inside a single cycle like $[0, 2\\pi)$.'
    );
  }

  if (wantsSin || includeAll) {
    sections.push(
      [
        '### GENERAL SOLUTION OF SINE',
        'If $\\sin(x) = \\sin(a)$:',
        '$$x = n\\pi + (-1)^n a, \\quad \\text{where } n \\in \\mathbb{Z}$$',
        '**Special case — $\\sin(x) = 0$:**',
        '$$x = n\\pi, \\quad n \\in \\mathbb{Z}$$',
        wantsDegrees ? '*In degrees:* $x = 180^\\circ n + (-1)^n a$ (and $x = 180^\\circ n$ when $\\sin(x) = 0$).' : '',
      ]
        .filter(Boolean)
        .join('\n\n')
    );
  }

  if (wantsCos || includeAll) {
    sections.push(
      [
        '### GENERAL SOLUTION OF COSINE',
        'If $\\cos(x) = \\cos(a)$:',
        '$$x = 2n\\pi \\pm a, \\quad \\text{where } n \\in \\mathbb{Z}$$',
        '*Why this works:* $\\cos(x)$ repeats every full $2\\pi$ rotation and is symmetric about $0$ ($\\cos(-a) = \\cos(a)$).',
        wantsDegrees ? '*In degrees:* $x = 360^\\circ n \\pm a$, where $n \\in \\mathbb{Z}$.' : '',
      ]
        .filter(Boolean)
        .join('\n\n')
    );
  }

  if (wantsTan || includeAll) {
    sections.push(
      [
        '### GENERAL SOLUTION OF TANGENT',
        'If $\\tan(x) = \\tan(a)$ (with $\\cos(a) \\neq 0$):',
        '$$x = n\\pi + a, \\quad \\text{where } n \\in \\mathbb{Z}$$',
        '*Why this works:* $\\tan(x)$ has a period of $\\pi$, so adding any integer multiple of $\\pi$ gives the exact same tangent value.',
        wantsDegrees ? '*In degrees:* $x = 180^\\circ n + a$, where $n \\in \\mathbb{Z}$.' : '',
      ]
        .filter(Boolean)
        .join('\n\n')
    );
  }

  if (wantsCos || wantsTan || includeAll) {
    const specialLines = ['### SPECIAL CASES'];
    if (wantsCos || includeAll) {
      specialLines.push(
        '**$\\cos(x) = 0$:**\n$$x = (2n + 1)\\frac{\\pi}{2}, \\quad n \\in \\mathbb{Z}$$' +
          (wantsDegrees ? '\n*(In degrees: $x = (2n + 1)90^\\circ$, $n \\in \\mathbb{Z}$)*' : '')
      );
    }
    if (wantsTan || includeAll) {
      specialLines.push(
        '**$\\tan(x) = 0$:**\n$$x = n\\pi, \\quad n \\in \\mathbb{Z}$$' +
          (wantsDegrees ? '\n*(In degrees: $x = 180^\\circ n$, $n \\in \\mathbb{Z}$)*' : '')
      );
    }
    sections.push(specialLines.join('\n\n'));
  }

  // Worked Example
  const exParts: string[] = ['### WORKED EXAMPLE'];
  if (wantsCos || (!wantsSin && !wantsTan)) {
    exParts.push(
      'Solve $\\cos(x) = \\frac{1}{2}$:\n1. Find the principal angle $a = \\frac{\\pi}{3}$ since $\\cos\\left(\\frac{\\pi}{3}\\right) = \\frac{1}{2}$.\n2. Apply the cosine general solution formula:\n$$x = 2n\\pi \\pm \\frac{\\pi}{3}, \\quad n \\in \\mathbb{Z}$$'
    );
  }
  if (wantsTan) {
    exParts.push(
      'Solve $\\tan(x) = 1$:\n1. Since $\\tan\\left(\\frac{\\pi}{4}\\right) = 1$, take $a = \\frac{\\pi}{4}$.\n2. Apply the tangent general solution formula:\n$$x = n\\pi + \\frac{\\pi}{4}, \\quad n \\in \\mathbb{Z}$$'
    );
  }
  if (wantsSin && !wantsCos && !wantsTan) {
    exParts.push(
      'Solve $\\sin(x) = \\frac{1}{2}$:\n1. Take $a = \\frac{\\pi}{6}$ since $\\sin\\left(\\frac{\\pi}{6}\\right) = \\frac{1}{2}$.\n2. Apply the sine general solution formula:\n$$x = n\\pi + (-1)^n \\frac{\\pi}{6}, \\quad n \\in \\mathbb{Z}$$'
    );
  }
  if (!wantsDegrees) {
    exParts.push(
      '*Note:* All formulas above are in **radians**. If you need **degree** equivalents, ask for degrees ($2\\pi \\to 360^\\circ$ and $\\pi \\to 180^\\circ$).'
    );
  }
  sections.push(exParts.join('\n\n'));

  return {
    matched: true,
    reply: sections.join('\n\n'),
  };
}
