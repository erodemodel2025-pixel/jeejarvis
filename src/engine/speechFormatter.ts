/**
 * JEE JARVIS 3.0 — Human-Like Speech Formatting Layer (Section 23)
 * 
 * Pre-processes assistant responses before passing to Text-to-Speech:
 * 1. Verbalizes mathematical formulas (e.g. "F = ma" -> "F equals m a", "1/2" -> "half")
 * 2. Removes raw markdown syntax (asterisks, hashtags, backticks, bullet symbols)
 * 3. Expands standard engineering abbreviations into conversational equivalents
 * 4. Strips URLs and technical citations from spoken audio
 */

export class SpeechFormatter {
  /**
   * Cleans and verbalizes assistant responses specifically for voice synthesis:
   * 1. Preserves Tamil and Tanglish unicode without corrupting non-Latin scripts.
   * 2. Transforms LaTeX and mathematical formulas (e.g. v = √(2gh) -> "v equals root two g h").
   * 3. Pronounces chemical formulas naturally (e.g. NaCl -> "sodium chloride", H2O -> "H 2 O").
   * 4. Verbalizes Greek symbols, calculus notation, and engineering units.
   * 5. Strips code blocks, URLs, and markdown formatting.
   * 6. Removes repetitive artificial affirmations ("Sure!", "Of course!", "Absolutely!").
   */
  static formatForSpeech(text: string, allowSummarization = false): string {
    if (!text) return '';

    let formatted = text;

    // Optional spoken summarization for lengthy responses
    if (allowSummarization && formatted.length > 450) {
      formatted = this.getSpokenSummary(formatted, 380);
    }

    // 1. Remove conversational filler phrases at response onset
    formatted = formatted.replace(/^(Sure!|Of course!|Absolutely!|Certainly!|No problem!)\s*/i, '');

    // 2. Remove code blocks, JSON payloads, and internal routing tags safely
    formatted = formatted.replace(/```[\s\S]*?```/g, ' Code snippet shown on screen. ');
    formatted = formatted.replace(/`([^`]+)`/g, '$1');
    formatted = formatted.replace(/\[(?:ROUTED|API|ERR|STATUS)[^\]]*\]/gi, '');

    // 3. Remove markdown headers, bold, italics, bullets, blockquotes
    formatted = formatted.replace(/[*_~#]/g, '');
    formatted = formatted.replace(/^\s*[-•>]\s+/gm, '');

    // 4. Strip URLs from spoken voice
    formatted = formatted.replace(/https?:\/\/\S+/gi, 'the official reference portal');

    // 5. Specific Physics & Mathematics Equation Verbalization
    formatted = formatted
      // v = √(2gh) and general roots
      .replace(/v\s*=\s*√\(?2gh\)?/gi, 'v equals root two g h')
      .replace(/√\(([^)]+)\)/g, 'root of $1')
      .replace(/√(\w+)/g, 'root $1')
      // F = ma, F = dp/dt
      .replace(/\bF\s*=\s*m\s*a\b/gi, 'F equals m a')
      .replace(/\bF\s*=\s*dp\/dt\b/gi, 'F equals d p by d t')
      // Trigonometric powers
      .replace(/\bsin²\s*θ|\bsin\^2\s*θ|\bsin²\(?theta\)?|\bsin\^2\(?theta\)?/gi, 'sine squared theta')
      .replace(/\bcos²\s*θ|\bcos\^2\s*θ|\bcos²\(?theta\)?|\bcos\^2\(?theta\)?/gi, 'cosine squared theta')
      .replace(/\btan²\s*θ|\btan\^2\s*θ|\btan²\(?theta\)?|\btan\^2\(?theta\)?/gi, 'tangent squared theta')
      // Standard Calculus
      .replace(/\bdy\/dx\b/gi, 'd y by d x')
      .replace(/\bd²y\/dx²\b/gi, 'd squared y by d x squared')
      .replace(/∫/g, 'integral of ')
      .replace(/lim\s+([a-zA-Z])\s*->\s*0/gi, 'limit of $1 approaching zero')
      // Chemistry compounds
      .replace(/\bNaCl\b/g, 'sodium chloride')
      .replace(/\bH2O\b/g, 'H 2 O')
      .replace(/\bCO2\b/g, 'carbon dioxide')
      .replace(/\bH2SO4\b/g, 'sulfuric acid')
      .replace(/\bHCl\b/g, 'hydrochloric acid')
      .replace(/\bCaCO3\b/g, 'calcium carbonate')
      .replace(/\bNaOH\b/g, 'sodium hydroxide')
      // Greek letters
      .replace(/\btheta\b/gi, 'theta')
      .replace(/θ/g, 'theta')
      .replace(/π/g, 'pi')
      .replace(/ε₀|ε0/g, 'epsilon naught')
      .replace(/σ/g, 'sigma')
      .replace(/μ/g, 'mu')
      .replace(/λ/g, 'lambda')
      .replace(/ω/g, 'omega')
      .replace(/Δ/g, 'delta ')
      .replace(/α/g, 'alpha')
      .replace(/β/g, 'beta')
      .replace(/γ/g, 'gamma')
      .replace(/Ω/g, 'Ohms')
      // Fractions & Subscripts
      .replace(/\bt₁\/₂|t1\/2\b/gi, 't half')
      .replace(/\b1\/2\b/g, 'one half')
      .replace(/\b1\/4\b/g, 'one quarter')
      .replace(/\ba_x\b/gi, 'a sub x')
      .replace(/\ba_y\b/gi, 'a sub y')
      .replace(/\bv_x\b/gi, 'v sub x')
      .replace(/\bv_y\b/gi, 'v sub y')
      .replace(/\bC₀|C_0|C naught\b/gi, 'C naught')
      .replace(/\bE₀|E_0|E naught\b/gi, 'E naught')
      .replace(/\bR₀|R_0|R naught\b/gi, 'R naught')
      // Mathematical relations
      .replace(/≠/g, ' is not equal to ')
      .replace(/≈/g, ' is approximately ')
      .replace(/≤/g, ' is less than or equal to ')
      .replace(/≥/g, ' is greater than or equal to ')
      .replace(/±/g, ' plus or minus ')
      .replace(/×/g, ' times ')
      .replace(/÷/g, ' divided by ')
      .replace(/\^2\b/g, ' squared')
      .replace(/\^3\b/g, ' cubed')
      // Engineering Units
      .replace(/\bm\/s\^2|\bm\/s²\b/gi, 'meters per second squared')
      .replace(/\bm\/s\b/gi, 'meters per second')
      .replace(/\bkm\/h\b/gi, 'kilometers per hour')
      .replace(/\bkm\/s\b/gi, 'kilometers per second')
      .replace(/\bkg\b/gi, 'kilograms')
      .replace(/\bN\b(?=\s|[.,]|$)/g, 'Newtons')
      .replace(/\bJ\b(?=\s|[.,]|$)/g, 'Joules')
      .replace(/\bW\b(?=\s|[.,]|$)/g, 'Watts')
      .replace(/\bPa\b(?=\s|[.,]|$)/g, 'Pascals')
      .replace(/\bHz\b(?=\s|[.,]|$)/g, 'Hertz')
      .replace(/\bLPA\b/g, 'Lakhs per annum')
      .replace(/\bB\.Tech\b/gi, 'B-Tech')
      .replace(/\bM\.Tech\b/gi, 'M-Tech')
      // Citations and badges
      .replace(/\[(?:VID-\d+|TOOL-[^\]]+|NCERT-[^\]]+)\]/gi, '')
      .replace(/\(Source:[^)]+\)/gi, '');

    // 6. Clean up whitespace while preserving Tamil Unicode and proper sentence punctuation
    formatted = formatted
      .replace(/\s+/g, ' ')
      .replace(/\s+([.,!?;:])/g, '$1')
      .trim();

    return formatted;
  }

  /**
   * Generates a concise spoken summary for voice responses
   * Keeps JARVIS speaking concise, high-value answers without overwhelming the audio stream.
   */
  static getSpokenSummary(text: string, maxChars = 380): string {
    const clean = text.replace(/```[\s\S]*?```/g, '').trim();
    if (clean.length <= maxChars) return clean;

    const sentences = clean.split(/(?<=[.?!।])\s+|\n+/);
    let summary = '';

    for (const sentence of sentences) {
      const part = sentence.trim();
      if (!part) continue;
      if ((summary + ' ' + part).length > maxChars) break;
      summary += (summary ? ' ' : '') + part;
    }

    if (!summary && sentences.length > 0) {
      summary = sentences[0].trim().slice(0, maxChars) + '...';
    }

    return summary;
  }
}
