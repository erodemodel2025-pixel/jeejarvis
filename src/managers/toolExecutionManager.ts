/**
 * JEE JARVIS 3.0 — Phase 2: Tool Execution Manager
 *
 * Centralizes deterministic tool intent detection, safe recursive-descent arithmetic
 * expression evaluation (zero eval/Function()), physics/cutoff calculators, MCQ generation,
 * and schema-validated tool execution.
 */

export interface ToolExecutionResult {
  toolName: string;
  success: boolean;
  data: any;
  explanation: string;
}

type Token =
  | { type: 'number'; value: number }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '%' | '^' }
  | { type: 'ident'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenizeMath(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = expr.trim();

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < s.length && /[0-9.]/.test(s[i])) {
        if (s[i] === '.') {
          dotCount++;
          if (dotCount > 1) throw new Error('Malformed decimal number');
        }
        numStr += s[i++];
      }
      if (s[i] === 'e' || s[i] === 'E') {
        const next = s[i + 1];
        if (next && (/[0-9]/.test(next) || ((next === '+' || next === '-') && /[0-9]/.test(s[i + 2] || '')))) {
          numStr += s[i++];
          if (s[i] === '+' || s[i] === '-') numStr += s[i++];
          while (i < s.length && /[0-9]/.test(s[i])) numStr += s[i++];
        }
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error('Invalid number literal');
      tokens.push({ type: 'number', value: val });
      continue;
    }

    if (ch === '*' && s[i + 1] === '*') {
      tokens.push({ type: 'op', value: '^' });
      i += 2;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) {
        ident += s[i++];
      }
      tokens.push({ type: 'ident', value: ident.toLowerCase() });
      continue;
    }

    throw new Error(`Unsupported symbol "${ch}"`);
  }

  return tokens;
}

/**
 * Recursive-descent safe arithmetic & scientific expression evaluator.
 * Supports: + - * / % ^ (**), unary +/-, parentheses, pi, e,
 * sqrt, abs, sin, cos, tan, log (base-10), ln (natural log), exp, cbrt.
 */
export function safeEvaluateMathExpression(rawExpression: string): number {
  const preNormalized = rawExpression
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .trim();

  if (!preNormalized || preNormalized.length > 240) {
    throw new Error('Expression must be non-empty and under 240 characters');
  }

  const tokens = tokenizeMath(preNormalized);
  if (tokens.length === 0) throw new Error('Empty expression');

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpression = (): number => {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek() as any).value in { '+': 1, '-': 1 }) {
      const op = (consume() as any).value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (peek()?.type === 'op' && ((peek() as any).value === '*' || (peek() as any).value === '/' || (peek() as any).value === '%')) {
      const op = (consume() as any).value;
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) {
        throw new Error('Division by zero');
      }
      if (op === '*') left *= right;
      else if (op === '/') left /= right;
      else left %= right;
    }
    return left;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    if (peek()?.type === 'op' && (peek() as any).value === '^') {
      consume();
      const exp = parsePower(); // right-associative
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek()?.type === 'op' && ((peek() as any).value === '+' || (peek() as any).value === '-')) {
      const op = (consume() as any).value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');

    if (tok.type === 'number') {
      consume();
      return tok.value;
    }

    if (tok.type === 'lparen') {
      consume();
      const val = parseExpression();
      const close = peek();
      if (!close || close.type !== 'rparen') {
        throw new Error('Mismatched parentheses');
      }
      consume();
      return val;
    }

    if (tok.type === 'ident') {
      consume();
      if (tok.value === 'pi') return Math.PI;
      if (tok.value === 'e') return Math.E;

      const openParen = peek();
      if (!openParen || openParen.type !== 'lparen') {
        throw new Error(`Unknown identifier "${tok.value}"`);
      }
      consume();
      const arg = parseExpression();
      const closeParen = peek();
      if (!closeParen || closeParen.type !== 'rparen') {
        throw new Error(`Missing closing parenthesis for ${tok.value}(...)`);
      }
      consume();

      switch (tok.value) {
        case 'sqrt':
          if (arg < 0) throw new Error('Square root of negative number');
          return Math.sqrt(arg);
        case 'cbrt':
          return Math.cbrt(arg);
        case 'abs':
          return Math.abs(arg);
        case 'sin':
          return Math.sin(arg);
        case 'cos':
          return Math.cos(arg);
        case 'tan':
          return Math.tan(arg);
        case 'log':
        case 'log10':
          if (arg <= 0) throw new Error('Logarithm argument must be positive');
          return Math.log10(arg);
        case 'ln':
          if (arg <= 0) throw new Error('Natural logarithm argument must be positive');
          return Math.log(arg);
        case 'exp':
          return Math.exp(arg);
        default:
          throw new Error(`Unsupported function "${tok.value}"`);
      }
    }

    throw new Error('Unexpected token in expression');
  };

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing tokens in expression');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result is undefined or infinite');
  }
  return result;
}

export class ToolExecutionManager {
  static extractMathExpression(rawMessage: string): string | null {
    if (!rawMessage) return null;

    let text = rawMessage
      .trim()
      .replace(/[?!.,]+$/g, '')
      .replace(/^(?:please\s+)?(?:can you\s+|could you\s+)?(?:calculate|compute|solve|eval|evaluate|what\s+is|what's|find|tell\s+me)\s+/i, '')
      .replace(/^(?:the\s+value\s+of\s+|the\s+result\s+of\s+|value\s+of\s+)/i, '')
      .trim();

    text = text
      .replace(/\bsquare\s+root\s+of\s+(-?\d+(?:\.\d+)?|\([^)]+\))/gi, 'sqrt($1)')
      .replace(/\bsqrt\s+of\s+(-?\d+(?:\.\d+)?|\([^)]+\))/gi, 'sqrt($1)')
      .replace(/\bcube\s+root\s+of\s+(-?\d+(?:\.\d+)?)/gi, 'cbrt($1)')
      .replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/gi, '(($1 / 100) * $2)')
      .replace(/\b(\d+(?:\.\d+)?)\s+percent\s+of\s+(\d+(?:\.\d+)?)/gi, '(($1 / 100) * $2)')
      .replace(/\bto\s+the\s+power\s+of\b/gi, '^')
      .replace(/\braised\s+to\s+(?:the\s+power\s+of\s+)?/gi, '^')
      .replace(/\bsquared\b/gi, '^2')
      .replace(/\bcubed\b/gi, '^3')
      .replace(/\bmultiplied\s+by\b/gi, '*')
      .replace(/\btimes\b/gi, '*')
      .replace(/\binto\b/gi, '*')
      .replace(/\bdivided\s+by\b/gi, '/')
      .replace(/\bover\b/gi, '/')
      .replace(/\bplus\b/gi, '+')
      .replace(/\badded\s+to\b/gi, '+')
      .replace(/\bminus\b/gi, '-')
      .replace(/\bsubtract\b/gi, '-')
      .replace(/\bmodulo\b|\bmod\b/gi, '%')
      .replace(/(\d+(?:\.\d+)?)\s*[xX×]\s*(\d+(?:\.\d+)?)/g, '$1 * $2')
      .replace(/÷/g, '/');

    text = text.replace(/\s+(?:please|equals|equal to)$/i, '').trim();

    const hasDigits = /\d/.test(text);
    const hasOperatorOrFunc = /[+\-*/^%]|\b(?:sqrt|cbrt|abs|sin|cos|tan|log|log10|ln|exp)\s*\(/i.test(text);
    if (!hasDigits || !hasOperatorOrFunc) {
      return null;
    }

    if (/[a-zA-Z]{4,}/.test(text.replace(/\b(?:sqrt|cbrt|abs|sin|cos|tan|log10|log|ln|exp|pi)\b/gi, ''))) {
      return null;
    }

    return text;
  }

  static calculateMath(expression: string): ToolExecutionResult {
    try {
      const normalized = this.extractMathExpression(expression) || expression;
      const numResult = safeEvaluateMathExpression(normalized);

      const roundedNearInt = Math.abs(numResult - Math.round(numResult)) < 1e-10 ? Math.round(numResult) : numResult;
      const formatted = Number.isInteger(roundedNearInt)
        ? roundedNearInt.toString()
        : Number(roundedNearInt.toFixed(6)).toString();

      return {
        toolName: 'calculateMath',
        success: true,
        data: {
          expression: normalized,
          result: formatted,
          numeric: roundedNearInt,
        },
        explanation: `${normalized} equals ${formatted}.`,
      };
    } catch (err) {
      return {
        toolName: 'calculateMath',
        success: false,
        data: null,
        explanation: `Arithmetic computation error: ${err instanceof Error ? err.message : 'Syntax error'}.`,
      };
    }
  }

  static verifyTneaCutoff(maths: number, physics: number, chemistry: number): ToolExecutionResult {
    const m = Number(maths);
    const p = Number(physics);
    const c = Number(chemistry);

    if (!Number.isFinite(m) || !Number.isFinite(p) || !Number.isFinite(c) || m < 0 || m > 100 || p < 0 || p > 100 || c < 0 || c > 100) {
      return {
        toolName: 'verifyTneaCutoff',
        success: false,
        data: null,
        explanation: 'Board marks must be valid numbers strictly between 0 and 100.',
      };
    }

    const pNorm = p / 2;
    const cNorm = c / 2;
    const totalCutoff = Number((m + pNorm + cNorm).toFixed(2));

    let prospects = 'Eligible for accredited regional engineering institutions across Tamil Nadu.';
    if (totalCutoff >= 195) {
      prospects = 'Strongly competitive for top closing ranks in CSE, IT, and ECE at CEG Anna University, MIT Chromepet, and PSG Tech.';
    } else if (totalCutoff >= 185) {
      prospects = 'Strong eligibility for premier circuit and core branches at SSN, CIT Coimbatore, and GCT.';
    }

    return {
      toolName: 'verifyTneaCutoff',
      success: true,
      data: {
        maths,
        physics,
        chemistry,
        mathsWeightage: m,
        physicsNormalized: pNorm,
        chemistryNormalized: cNorm,
        aggregateCutoff: totalCutoff,
        numerical: totalCutoff,
        scale: 200,
      },
      explanation: `Verified Cutoff: Maths (${m}) + Physics (${p}/2 = ${pNorm}) + Chemistry (${c}/2 = ${cNorm}) = ${totalCutoff} out of 200. ${prospects}`,
    };
  }

  static verifyPhysicsFormula(
    formulaType: 'projectile_range' | 'projectile_height' | 'kinetic_energy' | 'ohms_law' | 'capacitor_energy_loss',
    params: Record<string, number>
  ): ToolExecutionResult {
    const g = Number.isFinite(params.g) ? params.g : 9.8;
    switch (formulaType) {
      case 'projectile_range': {
        const u = params.u;
        const thetaDeg = params.thetaDeg;
        if (!Number.isFinite(u) || !Number.isFinite(thetaDeg) || u < 0) {
          return { toolName: 'verifyPhysicsFormula', success: false, data: null, explanation: 'Valid speed u >= 0 and angle thetaDeg required.' };
        }
        const rad = (2 * thetaDeg * Math.PI) / 180;
        const range = Number(((u * u * Math.sin(rad)) / g).toFixed(4));
        return {
          toolName: 'verifyPhysicsFormula',
          success: true,
          data: { rangeMeters: range, formula: 'R = u^2 * sin(2*theta) / g', g },
          explanation: `Horizontal range R = ${range} m (using u = ${u} m/s, theta = ${thetaDeg} deg, g = ${g} m/s^2).`,
        };
      }
      case 'projectile_height': {
        const u = params.u;
        const thetaDeg = params.thetaDeg;
        if (!Number.isFinite(u) || !Number.isFinite(thetaDeg) || u < 0) {
          return { toolName: 'verifyPhysicsFormula', success: false, data: null, explanation: 'Valid speed u >= 0 and angle thetaDeg required.' };
        }
        const sinT = Math.sin((thetaDeg * Math.PI) / 180);
        const hMax = Number(((u * u * sinT * sinT) / (2 * g)).toFixed(4));
        return {
          toolName: 'verifyPhysicsFormula',
          success: true,
          data: { maxHeightMeters: hMax, formula: 'H = u^2 * sin^2(theta) / (2g)', g },
          explanation: `Maximum height H = ${hMax} m (using u = ${u} m/s, theta = ${thetaDeg} deg, g = ${g} m/s^2).`,
        };
      }
      case 'kinetic_energy': {
        const m = params.m;
        const v = params.v;
        if (!Number.isFinite(m) || !Number.isFinite(v) || m < 0) {
          return { toolName: 'verifyPhysicsFormula', success: false, data: null, explanation: 'Valid mass m >= 0 and speed v required.' };
        }
        const ke = Number((0.5 * m * v * v).toFixed(4));
        return {
          toolName: 'verifyPhysicsFormula',
          success: true,
          data: { kineticEnergyJoules: ke, formula: 'KE = 0.5 * m * v^2' },
          explanation: `Kinetic energy KE = ${ke} J.`,
        };
      }
      case 'ohms_law': {
        const { V, I, R } = params;
        if (Number.isFinite(I) && Number.isFinite(R)) {
          const calcV = Number((I * R).toFixed(4));
          return { toolName: 'verifyPhysicsFormula', success: true, data: { V: calcV, I, R }, explanation: `Voltage V = I*R = ${calcV} V.` };
        }
        if (Number.isFinite(V) && Number.isFinite(R) && R > 0) {
          const calcI = Number((V / R).toFixed(4));
          return { toolName: 'verifyPhysicsFormula', success: true, data: { V, I: calcI, R }, explanation: `Current I = V/R = ${calcI} A.` };
        }
        if (Number.isFinite(V) && Number.isFinite(I) && I !== 0) {
          const calcR = Number((V / I).toFixed(4));
          return { toolName: 'verifyPhysicsFormula', success: true, data: { V, I, R: calcR }, explanation: `Resistance R = V/I = ${calcR} Ohms.` };
        }
        return { toolName: 'verifyPhysicsFormula', success: false, data: null, explanation: 'Provide any two valid non-zero values among V, I, R.' };
      }
      case 'capacitor_energy_loss': {
        const { C1, C2, V1, V2 = 0 } = params;
        if (!Number.isFinite(C1) || !Number.isFinite(C2) || C1 <= 0 || C2 <= 0 || !Number.isFinite(V1)) {
          return { toolName: 'verifyPhysicsFormula', success: false, data: null, explanation: 'Valid positive C1, C2 and voltage V1 required.' };
        }
        const deltaU = Number((0.5 * ((C1 * C2) / (C1 + C2)) * (V1 - V2) * (V1 - V2)).toFixed(4));
        return {
          toolName: 'verifyPhysicsFormula',
          success: true,
          data: { energyLost: deltaU, formula: 'dU = 0.5 * (C1*C2/(C1+C2)) * (V1 - V2)^2' },
          explanation: `Energy dissipated = ${deltaU} (in matching capacitor units, e.g. uJ if C is uF).`,
        };
      }
      default:
        return { toolName: 'verifyPhysicsFormula', success: false, data: null, explanation: 'Unsupported physics formula type.' };
    }
  }

  static generateMcq(subject: 'Physics' | 'Chemistry' | 'Mathematics' | 'Biology', topic: string): ToolExecutionResult {
    const mcqBank: Record<string, Array<{ question: string; options: string[]; answer: number; rationale: string }>> = {
      Physics: [
        {
          question: 'A solid sphere and a hollow sphere of equal mass and radius roll down an inclined plane from rest without slipping. Which reaches the bottom first?',
          options: ['Solid sphere', 'Hollow sphere', 'Both reach simultaneously', 'Depends on the angle of inclination'],
          answer: 0,
          rationale: 'Acceleration down an incline is a = (g sin θ) / (1 + k²/R²). Solid sphere has smaller k²/R² (0.4 vs 0.67), so it has greater linear acceleration.',
        },
        {
          question: 'In photoelectric effect, stopping potential depends upon which property of the incident radiation?',
          options: ['Intensity of light', 'Frequency of light', 'Angle of incidence', 'Distance from the source'],
          answer: 1,
          rationale: "By Einstein's photoelectric equation eV_s = hν - Φ, stopping potential V_s depends linearly on frequency ν above threshold.",
        },
      ],
      Chemistry: [
        {
          question: 'Which of the following molecules has a paramagnetism explained by Molecular Orbital Theory?',
          options: ['N₂', 'O₂', 'C₂', 'F₂'],
          answer: 1,
          rationale: 'O₂ (16 electrons) places two unpaired electrons in degenerate π*2p orbitals, making it paramagnetic.',
        },
      ],
      Mathematics: [
        {
          question: 'What is the value of ∫[0 to π/2] (sin x) / (sin x + cos x) dx?',
          options: ['π', 'π/2', 'π/4', '1'],
          answer: 2,
          rationale: "Using King's property ∫f(x)dx = ∫f(a-x)dx gives 2I = π/2, hence I = π/4.",
        },
      ],
      Biology: [
        {
          question: 'Which enzyme synthesizes RNA primers during DNA replication?',
          options: ['DNA Polymerase I', 'DNA Ligase', 'Primase (RNA Polymerase)', 'Topoisomerase'],
          answer: 2,
          rationale: "Primase synthesizes a short RNA primer supplying the free 3'-OH group for DNA Polymerase elongation.",
        },
      ],
    };

    const list = mcqBank[subject] || mcqBank.Physics;
    const selected = list[Math.floor(Math.random() * list.length)];

    return {
      toolName: 'generateMcq',
      success: true,
      data: { ...selected, topic: topic || 'Core Syllabus' },
      explanation: `Generated high-yield ${subject} MCQ on ${topic || 'Core Syllabus'}.`,
    };
  }

  static parseIntent(message: string): { intent: string; parameters?: any } {
    const trimmed = message.trim();
    const lower = trimmed.toLowerCase();

    if (
      /\b(today'?s date|current date|what is the date|what day is today|what day is it|what is the time|what time is it|current time)\b/i.test(lower)
    ) {
      const wantsTime = /\b(time)\b/i.test(lower);
      const wantsDate = /\b(date|day|today)\b/i.test(lower);
      return { intent: 'get_datetime', parameters: { wantsDate, wantsTime } };
    }

    if (
      /\b(weather|temperature|forecast|humidity|wind speed|is it raining|is it sunny|will it rain|climate today|climate right now)\b/i.test(lower) &&
      !/\b(carnot|doppler radar|climate change causes|what is climate)\b/i.test(lower)
    ) {
      const isClimateConfusion = /\bclimate\b/i.test(lower);
      const isTomorrow = /\btomorrow\b/i.test(lower);
      const cityMatch = trimmed.match(/\b(?:in|at|for|of)\s+([A-Za-z][A-Za-z\s]{1,30}?)(?:\s+(?:today|tomorrow|right now|now))?[?.!]*$/i);
      let city: string | undefined = cityMatch?.[1]?.trim();
      if (city && /^(my area|my location|here|right now|today|tomorrow|this city)$/i.test(city)) {
        city = undefined;
      }
      return {
        intent: 'get_weather',
        parameters: { city, isClimateConfusion, isTomorrow },
      };
    }

    if (/\b(latest space news|space news|isro news|nasa news|rocket launch news|astronomy news)\b/i.test(lower)) {
      return { intent: 'get_space_news', parameters: {} };
    }

    const extractedMath = this.extractMathExpression(trimmed);
    if (extractedMath) {
      return { intent: 'calculate_math', parameters: { expression: extractedMath } };
    }

    if (/\b(tnea|cutoff|cut off)\b/.test(lower) && /\b(maths|physics|chem|marks|\d{2,3})\b/.test(lower)) {
      const numbers = message.match(/\b\d{2,3}\b/g);
      if (numbers && numbers.length >= 3) {
        return {
          intent: 'verify_tnea_cutoff',
          parameters: {
            maths: Number(numbers[0]),
            physics: Number(numbers[1]),
            chemistry: Number(numbers[2]),
          },
        };
      }
    }

    if (/\b(quiz|mcq|test me|practice question|question bank)\b/.test(lower)) {
      let subj: 'Physics' | 'Chemistry' | 'Mathematics' | 'Biology' = 'Physics';
      if (/chem/i.test(lower)) subj = 'Chemistry';
      else if (/math/i.test(lower)) subj = 'Mathematics';
      else if (/bio/i.test(lower)) subj = 'Biology';
      return { intent: 'generate_mcq', parameters: { subject: subj, topic: 'Core Syllabus' } };
    }

    return { intent: 'general_conversational' };
  }
}
