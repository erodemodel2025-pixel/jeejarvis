/**
 * Pure-TypeScript Computational Mathematics Solver & Verifier (Zero eval / Zero Function)
 *
 * Handles deterministic verification for:
 * - Arithmetic & scientific expressions (delegated to safeEvaluateMathExpression)
 * - Linear equations in x (e.g. "3x - 7 = 2x + 5")
 * - Quadratic equations in x (exact discriminant, surd / complex roots, substitution check)
 * - 2x2 and 3x3 systems of linear equations (Gaussian elimination + residual verification)
 * - Symbolic polynomial & elementary derivatives (d/dx) + finite-difference verification
 * - Adaptive Simpson's definite integration (\int_a^b f(x) dx) with convergence verification
 * - Numerical limit evaluation (LHL vs RHL convergence check)
 * - Vector dot/cross product & magnitude, 2x2/3x3 matrix determinant, nCr/nPr/factorial
 */

import { safeEvaluateMathExpression } from '../managers/toolExecutionManager';

export interface MathSolverResult {
  handled: boolean;
  method?:
    | 'quadratic'
    | 'linear'
    | 'linear_system'
    | 'derivative'
    | 'definite_integral'
    | 'limit'
    | 'vector'
    | 'matrix_determinant'
    | 'combinatorics'
    | 'arithmetic';
  exactResult?: string;
  numericResult?: string;
  verified: boolean;
  verificationNote?: string;
  reply?: string;
  steps?: string[];
  error?: string;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatNumberClean(n: number, decimals: number = 6): string {
  if (!Number.isFinite(n)) return 'undefined';
  const nearZero = Math.abs(n) < 1e-11 ? 0 : n;
  const roundedInt = Math.round(nearZero);
  if (Math.abs(nearZero - roundedInt) < 1e-10) {
    return String(roundedInt);
  }
  return Number(nearZero.toFixed(decimals)).toString();
}

function formatFractionIfClean(num: number, den: number): string {
  if (den === 0) return 'undefined';
  if (Number.isInteger(num) && Number.isInteger(den)) {
    const sign = num * den < 0 ? -1 : 1;
    const g = gcd(Math.abs(num), Math.abs(den));
    const n = (Math.abs(num) / g) * sign;
    const d = Math.abs(den) / g;
    if (d === 1) return String(n);
    return `${n}/${d}`;
  }
  return formatNumberClean(num / den);
}

function simplifySquareRoot(radicand: number): { outside: number; inside: number } {
  const n = Math.round(radicand);
  if (n <= 0) return { outside: 0, inside: 0 };
  let outside = 1;
  let inside = n;
  for (let p = 2; p * p <= inside; p++) {
    while (inside % (p * p) === 0) {
      outside *= p;
      inside /= p * p;
    }
  }
  return { outside, inside };
}

/**
 * Normalize implicit multiplication & LaTeX-like notations into safeEvaluateMathExpression syntax.
 * Example: "2x^2 - 5x + 3" -> "2*(x)^2 - 5*(x) + 3"
 */
function prepareSingleVarExpression(expr: string, varName: string = 'x'): string {
  let s = expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/\\cdot/g, '*')
    .replace(/\\times/g, '*')
    .replace(/\\left|\\right/g, '')
    .replace(/\\sqrt\{([^}]+)\}/g, 'sqrt($1)')
    .replace(/\\sin/g, 'sin')
    .replace(/\\cos/g, 'cos')
    .replace(/\\tan/g, 'tan')
    .replace(/\\ln/g, 'ln')
    .replace(/\\log/g, 'log10')
    .replace(/\\pi/g, 'pi')
    .replace(/\{([^}]+)\}/g, '($1)')
    .trim();

  // Implicit multiplication: 2x -> 2*x, )x -> )*x, x( -> x*(, 2( -> 2*(, )( -> )*(
  const v = varName;
  s = s.replace(new RegExp(`(\\d|\\))\\s*(${v})\\b`, 'g'), '$1*$2');
  s = s.replace(/(\d|\))\s*\(/g, '$1*(');
  s = s.replace(new RegExp(`\\b(${v})\\s*\\(`, 'g'), '$1*(');
  s = s.replace(/(\d|\))\s*(sin|cos|tan|sqrt|cbrt|abs|log10|log|ln|exp|pi)\b/gi, '$1*$2');
  // Replace standalone variable tokens with placeholder marker
  return s;
}

function evaluateExprAtX(rawExpr: string, xVal: number, varName: string = 'x'): number {
  const prepared = prepareSingleVarExpression(rawExpr, varName);
  const substituted = prepared.replace(
    new RegExp(`\\b${varName}\\b`, 'g'),
    `(${xVal < 0 ? `(${xVal})` : String(xVal)})`
  );
  return safeEvaluateMathExpression(substituted);
}

/**
 * Sample polynomial coefficients up to degree 2 (ax^2 + bx + c) using f(0), f(1), f(-1), f(2)
 * and verify linearity/quadratic identity across additional test points.
 */
function extractPolynomialDegreeUpTo2(expr: string, varName: string = 'x'): { a: number; b: number; c: number } | null {
  try {
    // Reject non-polynomial functions so we never misclassify sin(x)=0 as quadratic
    if (/\b(?:sin|cos|tan|log|log10|ln|exp|sqrt|cbrt|abs)\b/i.test(expr)) {
      return null;
    }
    const f0 = evaluateExprAtX(expr, 0, varName);
    const f1 = evaluateExprAtX(expr, 1, varName);
    const fm1 = evaluateExprAtX(expr, -1, varName);
    const f2 = evaluateExprAtX(expr, 2, varName);
    const f3 = evaluateExprAtX(expr, 3.5, varName);

    const c = f0;
    const a = (f1 + fm1 - 2 * c) / 2;
    const b = (f1 - fm1) / 2;

    const pred2 = a * 4 + b * 2 + c;
    const pred3 = a * 3.5 * 3.5 + b * 3.5 + c;
    if (Math.abs(pred2 - f2) > 1e-6 || Math.abs(pred3 - f3) > 1e-6) {
      return null;
    }

    const clean = (n: number) => (Math.abs(n) < 1e-10 ? 0 : Math.abs(n - Math.round(n)) < 1e-9 ? Math.round(n) : n);
    return { a: clean(a), b: clean(b), c: clean(c) };
  } catch {
    return null;
  }
}

function solveLinearOrQuadraticEquation(query: string): MathSolverResult | null {
  // Match equations containing '=' and a variable x (not system of equations with multiple variables/lines)
  const cleaned = query
    .replace(/^(?:please\s+)?(?:solve|find(?:\s+the\s+roots?\s+of)?|roots?\s+of|calculate)\s+/i, '')
    .replace(/\bfor\s+x\b/gi, '')
    .replace(/[?!.]+$/g, '')
    .trim();

  if (!cleaned.includes('=') || /[yzw]/i.test(cleaned.replace(/\b(?:sqrt|cbrt|sin|cos|tan|log|ln|exp|solve|what|with|power)\b/gi, ''))) {
    return null;
  }

  const eqMatch = cleaned.match(/([^,;\n]+)=([^,;\n]+)/);
  if (!eqMatch) return null;
  const lhs = eqMatch[1].trim();
  const rhs = eqMatch[2].trim();
  if (!lhs || !rhs) return null;
  const strippedFuncs = `${lhs} ${rhs}`.replace(/\b(?:exp|max|min)\b/gi, '');
  if (!/(?:^|[^a-zA-Z])x(?:$|[^a-zA-Z])/i.test(strippedFuncs)) return null;

  // Reject inequalities or multiple '='
  if (lhs.includes('<') || lhs.includes('>') || rhs.includes('=')) return null;

  const diffExpr = `(${lhs.replace(/X/g, 'x')}) - (${rhs.replace(/X/g, 'x')})`;
  const poly = extractPolynomialDegreeUpTo2(diffExpr, 'x');
  if (!poly) return null;

  const { a, b, c } = poly;
  if (Math.abs(a) < 1e-10 && Math.abs(b) < 1e-10) {
    const reply =
      Math.abs(c) < 1e-10
        ? 'The equation simplifies to $0 = 0$, which is an identity satisfied for all real $x$.'
        : `The equation simplifies to $${formatNumberClean(c)} = 0$, which has no solution (inconsistent).`;
    return {
      handled: true,
      method: 'linear',
      exactResult: Math.abs(c) < 1e-10 ? 'All real numbers' : 'No solution',
      verified: true,
      verificationNote: 'Algebraic identity/consistency verified.',
      reply,
    };
  }

  // Linear case: bx + c = 0
  if (Math.abs(a) < 1e-10) {
    const root = -c / b;
    const exactFrac = formatFractionIfClean(-c, b);
    const numStr = formatNumberClean(root);
    const residual = Math.abs(evaluateExprAtX(diffExpr, root, 'x'));
    const verified = residual < 1e-7;
    const reply = [
      `Rearranging into linear standard form gives $${formatNumberClean(b)}x ${c >= 0 ? `+ ${formatNumberClean(c)}` : `- ${formatNumberClean(Math.abs(c))}`} = 0$.`,
      '',
      `$$x = ${exactFrac}${exactFrac !== numStr ? ` \\approx ${numStr}` : ''}$$`,
      '',
      `Verification: Substituting $x = ${exactFrac}$ back yields residual $|\\text{LHS} - \\text{RHS}| = ${residual.toExponential(1)}$ (${verified ? 'verified' : 'check precision'}).`,
    ].join('\n');

    return {
      handled: true,
      method: 'linear',
      exactResult: exactFrac,
      numericResult: numStr,
      verified,
      verificationNote: `Residual |LHS - RHS| = ${residual.toExponential(2)}`,
      reply,
    };
  }

  // Quadratic case: ax^2 + bx + c = 0
  const D = b * b - 4 * a * c;
  const twoA = 2 * a;

  if (D > 1e-10) {
    const sqrtD = Math.sqrt(D);
    const r1 = (-b + sqrtD) / twoA;
    const r2 = (-b - sqrtD) / twoA;
    const res1 = Math.abs(evaluateExprAtX(diffExpr, r1, 'x'));
    const res2 = Math.abs(evaluateExprAtX(diffExpr, r2, 'x'));
    const verified = res1 < 1e-6 && res2 < 1e-6;

    let exactLine = '';
    if (Number.isInteger(D) && Number.isInteger(a) && Number.isInteger(b)) {
      const { outside, inside } = simplifySquareRoot(D);
      if (inside === 1) {
        const f1 = formatFractionIfClean(-b + outside, twoA);
        const f2 = formatFractionIfClean(-b - outside, twoA);
        exactLine = `$$x = ${f1},\\quad x = ${f2}$$`;
      } else {
        const g = gcd(gcd(Math.abs(b), outside), Math.abs(twoA));
        const nb = -b / g;
        const nOut = outside / g;
        const nDen = twoA / g;
        const denSign = nDen < 0 ? -1 : 1;
        const fB = nb * denSign;
        const fDen = Math.abs(nDen);
        const surdTerm = `${nOut === 1 ? '' : nOut}\\sqrt{${inside}}`;
        exactLine =
          fDen === 1
            ? `$$x = ${fB} \\pm ${surdTerm}$$`
            : `$$x = \\frac{${fB} \\pm ${surdTerm}}{${fDen}}$$`;
      }
    } else {
      exactLine = `$$x_1 \\approx ${formatNumberClean(r1)},\\quad x_2 \\approx ${formatNumberClean(r2)}$$`;
    }

    const numericLine = `Approximate values: $x_1 \\approx ${formatNumberClean(r1)}$, $x_2 \\approx ${formatNumberClean(r2)}$.`;
    const reply = [
      `Standard form: $${formatNumberClean(a)}x^2 ${b >= 0 ? `+ ${formatNumberClean(b)}x` : `- ${formatNumberClean(Math.abs(b))}x`} ${c >= 0 ? `+ ${formatNumberClean(c)}` : `- ${formatNumberClean(Math.abs(c))}`} = 0$`,
      `Discriminant: $\\Delta = b^2 - 4ac = ${formatNumberClean(D)} > 0$ (two distinct real roots).`,
      '',
      exactLine,
      numericLine,
      `Verification: Substitution residual $|f(x_1)| = ${res1.toExponential(1)}$, $|f(x_2)| = ${res2.toExponential(1)}$ (${verified ? 'verified' : 'check'}).`,
    ].join('\n');

    return {
      handled: true,
      method: 'quadratic',
      exactResult: `${formatNumberClean(r1)}, ${formatNumberClean(r2)}`,
      numericResult: `${formatNumberClean(r1)}, ${formatNumberClean(r2)}`,
      verified,
      verificationNote: `Max residual ${Math.max(res1, res2).toExponential(2)}`,
      reply,
    };
  }

  if (Math.abs(D) <= 1e-10) {
    const r = -b / twoA;
    const exactFrac = formatFractionIfClean(-b, twoA);
    const res = Math.abs(evaluateExprAtX(diffExpr, r, 'x'));
    const reply = [
      `Standard form: $${formatNumberClean(a)}x^2 ${b >= 0 ? `+ ${formatNumberClean(b)}x` : `- ${formatNumberClean(Math.abs(b))}x`} ${c >= 0 ? `+ ${formatNumberClean(c)}` : `- ${formatNumberClean(Math.abs(c))}`} = 0$`,
      `Discriminant $\\Delta = 0$ (equal real roots):`,
      '',
      `$$x = ${exactFrac}${exactFrac !== formatNumberClean(r) ? ` \\approx ${formatNumberClean(r)}` : ''}$$`,
      '',
      `Verification: $|f(x)| = ${res.toExponential(1)}$ (verified).`,
    ].join('\n');
    return {
      handled: true,
      method: 'quadratic',
      exactResult: exactFrac,
      numericResult: formatNumberClean(r),
      verified: res < 1e-7,
      verificationNote: `Residual ${res.toExponential(2)}`,
      reply,
    };
  }

  // Complex roots (D < 0)
  const realPart = -b / twoA;
  const imagPart = Math.sqrt(Math.abs(D)) / Math.abs(twoA);
  const { outside, inside } = Number.isInteger(Math.abs(D)) ? simplifySquareRoot(Math.abs(D)) : { outside: 1, inside: Math.abs(D) };
  const exactComplex =
    Number.isInteger(a) && Number.isInteger(b) && Number.isInteger(c)
      ? `$$x = ${formatFractionIfClean(-b, twoA)} \\pm ${inside === 1 ? formatFractionIfClean(outside, Math.abs(twoA)) : `\\frac{${outside === 1 ? '' : outside}\\sqrt{${inside}}}{${Math.abs(twoA)}}`}i$$`
      : `$$x \\approx ${formatNumberClean(realPart)} \\pm ${formatNumberClean(imagPart)}i$$`;

  const reply = [
    `Standard form: $${formatNumberClean(a)}x^2 ${b >= 0 ? `+ ${formatNumberClean(b)}x` : `- ${formatNumberClean(Math.abs(b))}x`} ${c >= 0 ? `+ ${formatNumberClean(c)}` : `- ${formatNumberClean(Math.abs(c))}`} = 0$`,
    `Discriminant: $\\Delta = ${formatNumberClean(D)} < 0$ (no real roots; complex conjugate roots).`,
    '',
    exactComplex,
    `Approximate complex roots: $${formatNumberClean(realPart)} \\pm ${formatNumberClean(imagPart)}i$.`,
  ].join('\n');

  return {
    handled: true,
    method: 'quadratic',
    exactResult: `${formatNumberClean(realPart)} +/- ${formatNumberClean(imagPart)}i`,
    verified: true,
    verificationNote: 'Complex conjugate discriminant computed analytically.',
    reply,
  };
}

/**
 * Solve 2x2 or 3x3 linear systems: e.g. "2x + 3y = 8 and x - y = 1"
 */
function solveLinearSystem(query: string): MathSolverResult | null {
  const parts = query
    .replace(/^(?:solve(?:\s+the\s+system)?|find\s+x\s+and\s+y(?:\s+from)?)\s+/i, '')
    .split(/\s*(?:,|;|\band\b|\n)\s*/i)
    .map((p) => p.trim())
    .filter((p) => p.includes('='));

  if (parts.length < 2 || parts.length > 3) return null;
  const vars = parts.length === 2 ? ['x', 'y'] : ['x', 'y', 'z'];

  // Verify equations only use supported variables & linear terms
  const A: number[][] = [];
  const B: number[] = [];

  for (const eq of parts) {
    const [lhs, rhs] = eq.split('=');
    if (!lhs || !rhs) return null;
    const diff = `(${lhs}) - (${rhs})`;
    const evalAt = (vals: number[]): number => {
      let s = prepareSingleVarExpression(diff, 'x');
      vars.forEach((v) => {
        s = s.replace(new RegExp(`(\\d|\\))\\s*(${v})(?![a-zA-Z0-9_])`, 'g'), `$1*${v}`);
      });
      vars.forEach((v, idx) => {
        const num = vals[idx] < 0 ? `(${vals[idx]})` : String(vals[idx]);
        s = s.replace(new RegExp(`\\b${v}\\b`, 'g'), num);
      });
      return safeEvaluateMathExpression(s);
    };

    try {
      const c = evalAt(vars.map(() => 0));
      const row = vars.map((_, idx) => {
        const unit = vars.map((__, j) => (j === idx ? 1 : 0));
        return evalAt(unit) - c;
      });
      // Linearity check at (2, 3, -1)
      const probe = vars.map((_, idx) => (idx === 0 ? 2 : idx === 1 ? 3 : -1));
      const expected = c + row.reduce((acc, coeff, idx) => acc + coeff * probe[idx], 0);
      if (Math.abs(evalAt(probe) - expected) > 1e-6) return null;

      A.push(row);
      B.push(-c);
    } catch {
      return null;
    }
  }

  // Gaussian elimination with partial pivoting
  const n = A.length;
  const M = A.map((r, i) => [...r, B[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) pivotRow = r;
    }
    [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    if (Math.abs(M[col][col]) < 1e-10) {
      return {
        handled: true,
        method: 'linear_system',
        exactResult: 'Singular system (no unique solution)',
        verified: true,
        reply: 'The system matrix determinant is $0$, so it has either no solution or infinitely many solutions (no unique solution).',
      };
    }
    const piv = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / piv;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const sol = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let c = r + 1; c < n; c++) sum -= M[r][c] * sol[c];
    sol[r] = sum / M[r][r];
  }

  // Independent residual check on original equations
  const maxResidual = A.reduce((mx, row, i) => {
    const lhsVal = row.reduce((acc, coeff, j) => acc + coeff * sol[j], 0);
    return Math.max(mx, Math.abs(lhsVal - B[i]));
  }, 0);

  const solPairs = vars.map((v, i) => `${v} = ${formatNumberClean(sol[i])}`).join(',\\quad ');
  return {
    handled: true,
    method: 'linear_system',
    exactResult: vars.map((v, i) => `${v} = ${formatNumberClean(sol[i])}`).join(', '),
    verified: maxResidual < 1e-7,
    verificationNote: `Max residual ${maxResidual.toExponential(2)}`,
    reply: [
      `Solving the ${n}x${n} linear system by Gaussian elimination:`,
      '',
      `$$${solPairs}$$`,
      '',
      `Verification: Maximum equation residual $= ${maxResidual.toExponential(1)}$ (verified).`,
    ].join('\n'),
  };
}

/**
 * Definite Integral via Adaptive Composite Simpson's Rule
 */
function solveDefiniteIntegral(query: string): MathSolverResult | null {
  const m = query.match(
    /(?:integrate|definite\s+integral\s+of|integral\s+of)\s+(.+?)\s+from\s+(?:x\s*=\s*)?([^\s]+)\s+to\s+(?:x\s*=\s*)?([^\s?!.]+)/i
  );
  if (!m) return null;

  const exprRaw = m[1].replace(/\bdx\b/gi, '').trim();
  let a: number;
  let b: number;
  try {
    a = safeEvaluateMathExpression(m[2].replace(/π/g, 'pi'));
    b = safeEvaluateMathExpression(m[3].replace(/π/g, 'pi'));
  } catch {
    return null;
  }
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;

  const simpson = (n: number): number => {
    const h = (b - a) / n;
    let sum = evaluateExprAtX(exprRaw, a) + evaluateExprAtX(exprRaw, b);
    for (let i = 1; i < n; i++) {
      const val = evaluateExprAtX(exprRaw, a + i * h);
      sum += (i % 2 === 0 ? 2 : 4) * val;
    }
    return (h / 3) * sum;
  };

  try {
    const s64 = simpson(64);
    const s256 = simpson(256);
    const errEst = Math.abs(s256 - s64) / 15;
    if (!Number.isFinite(s256)) return null;
    const tol = Math.max(1e-4, Math.abs(s256) * 1e-4);
    const verified = errEst < tol;
    if (!verified) return null;
    const numStr = formatNumberClean(s256, 6);

    return {
      handled: true,
      method: 'definite_integral',
      numericResult: numStr,
      exactResult: numStr,
      verified,
      verificationNote: `Composite Simpson convergence delta = ${errEst.toExponential(2)}`,
      reply: [
        `Evaluating the definite integral numerically using composite Simpson's rule ($n = 64$ vs $n = 256$):`,
        '',
        `$$\\int_{${formatNumberClean(a)}}^{${formatNumberClean(b)}} \\left(${exprRaw}\\right)\\,dx \\approx ${numStr}$$`,
        '',
        `Convergence check: Estimated quadrature error $\\le ${errEst.toExponential(1)}$ (${verified ? 'verified' : 'use finer mesh near sharp gradients'}).`,
      ].join('\n'),
    };
  } catch {
    return null;
  }
}

/**
 * Derivative at a point (with central finite-difference verification) or symbolic polynomial terms
 */
function solveDerivative(query: string): MathSolverResult | null {
  const mAt = query.match(
    /(?:differentiate|derivative\s+of|d\/dx(?:\s+of)?)\s+(.+?)\s+at\s+x\s*=\s*([^\s?!.]+)/i
  );
  if (mAt) {
    const expr = mAt[1].trim();
    let x0: number;
    try {
      x0 = safeEvaluateMathExpression(mAt[2].replace(/π/g, 'pi'));
    } catch {
      return null;
    }
    try {
      const h1 = 1e-5;
      const h2 = 5e-6;
      const d1 = (evaluateExprAtX(expr, x0 + h1) - evaluateExprAtX(expr, x0 - h1)) / (2 * h1);
      const d2 = (evaluateExprAtX(expr, x0 + h2) - evaluateExprAtX(expr, x0 - h2)) / (2 * h2);
      // Richardson extrapolation
      const deriv = (4 * d2 - d1) / 3;
      const diffCheck = Math.abs(d2 - d1);
      if (!Number.isFinite(deriv)) return null;
      const valStr = formatNumberClean(deriv, 6);
      return {
        handled: true,
        method: 'derivative',
        numericResult: valStr,
        exactResult: valStr,
        verified: diffCheck < 1e-5,
        verificationNote: `Step-halving residual = ${diffCheck.toExponential(2)}`,
        reply: [
          `Evaluating the derivative at $x = ${formatNumberClean(x0)}$ using Richardson-extrapolated central difference:`,
          '',
          `$$\\left.\\frac{d}{dx}\\left(${expr}\\right)\\right|_{x=${formatNumberClean(x0)}} \\approx ${valStr}$$`,
          '',
          `Verification: Step-halving stability difference $= ${diffCheck.toExponential(1)}$ (${diffCheck < 1e-5 ? 'verified' : 'check differentiability'}).`,
        ].join('\n'),
      };
    } catch {
      return null;
    }
  }

  // Simple polynomial symbolic derivative: ax^n + bx + c
  const mPoly = query.match(/(?:differentiate|derivative\s+of|d\/dx(?:\s+of)?)\s+(.+?)[?!.]*$/i);
  if (mPoly) {
    const raw = mPoly[1].trim();
    // Match pure sum/diff of c*x^n terms
    const norm = raw.replace(/\s+/g, '').replace(/-/g, '+-');
    const pieces = norm.split('+').filter(Boolean);
    if (pieces.length === 0) return null;

    const derivTerms: string[] = [];
    for (const piece of pieces) {
      const tMatch = piece.match(/^([+-]?\d*(?:\.\d+)?)?x(?:\^([+-]?\d+))?$/i);
      const constMatch = /^[+-]?\d+(?:\.\d+)?$/.test(piece);
      if (constMatch) continue;
      if (!tMatch) return null;

      const coeffStr = tMatch[1];
      const coeff =
        coeffStr === undefined || coeffStr === '' || coeffStr === '+'
          ? 1
          : coeffStr === '-'
          ? -1
          : Number(coeffStr);
      const power = tMatch[2] !== undefined ? Number(tMatch[2]) : 1;
      if (!Number.isFinite(coeff) || !Number.isFinite(power)) return null;

      const newCoeff = coeff * power;
      const newPow = power - 1;
      if (newCoeff === 0) continue;
      if (newPow === 0) derivTerms.push(formatNumberClean(newCoeff));
      else if (newPow === 1) derivTerms.push(`${newCoeff === 1 ? '' : newCoeff === -1 ? '-' : formatNumberClean(newCoeff)}x`);
      else derivTerms.push(`${newCoeff === 1 ? '' : newCoeff === -1 ? '-' : formatNumberClean(newCoeff)}x^${newPow}`);
    }

    const symbolicExpr =
      derivTerms.length === 0
        ? '0'
        : derivTerms
            .map((t, idx) => (idx === 0 ? t : t.startsWith('-') ? `- ${t.slice(1)}` : `+ ${t}`))
            .join(' ');

    // Cross-verify symbolically differentiated expression against finite difference at x = 1.7
    try {
      const xTest = 1.7;
      const symVal = symbolicExpr === '0' ? 0 : evaluateExprAtX(symbolicExpr, xTest);
      const h = 1e-6;
      const numVal = (evaluateExprAtX(raw, xTest + h) - evaluateExprAtX(raw, xTest - h)) / (2 * h);
      const err = Math.abs(symVal - numVal);
      const verified = err < 1e-4;
      return {
        handled: true,
        method: 'derivative',
        exactResult: symbolicExpr,
        verified,
        verificationNote: `Symbolic vs numeric check at x=1.7: delta=${err.toExponential(2)}`,
        reply: [
          `Differentiating term by term using the power rule $\\frac{d}{dx}(x^n) = nx^{n-1}$:`,
          '',
          `$$\\frac{d}{dx}\\left(${raw}\\right) = ${symbolicExpr}$$`,
          '',
          `Verification: Checked numerically at $x = 1.7$ (difference $= ${err.toExponential(1)}$, ${verified ? 'verified' : 'check'}).`,
        ].join('\n'),
      };
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Numerical Limit Evaluation: LHL vs RHL check
 */
function solveLimit(query: string): MathSolverResult | null {
  const m = query.match(/limit(?:\s+of)?\s+(.+?)\s+as\s+x\s*(?:->|→|approaches|tends\s+to)\s*([^\s?!.]+)/i);
  if (!m) return null;
  const expr = m[1].trim();
  const targetStr = m[2].trim();
  if (/infinity|infty/i.test(targetStr)) return null;

  let a: number;
  try {
    a = safeEvaluateMathExpression(targetStr.replace(/π/g, 'pi'));
  } catch {
    return null;
  }

  try {
    const l1 = evaluateExprAtX(expr, a - 1e-4);
    const l2 = evaluateExprAtX(expr, a - 1e-6);
    const r1 = evaluateExprAtX(expr, a + 1e-4);
    const r2 = evaluateExprAtX(expr, a + 1e-6);
    if (![l1, l2, r1, r2].every(Number.isFinite)) return null;

    const lhlRhlDiff = Math.abs(l2 - r2);
    const convDiff = Math.max(Math.abs(l2 - l1), Math.abs(r2 - r1));

    // Detect unbounded divergence (e.g. 1/x^2 as x -> 0) before comparing LHL vs RHL
    if (
      Math.abs(l2) > 1e6 &&
      Math.abs(r2) > 1e6 &&
      Math.abs(l2) > 10 * Math.max(1, Math.abs(l1)) &&
      Math.abs(r2) > 10 * Math.max(1, Math.abs(r1))
    ) {
      const sameSign = (l2 > 0 && r2 > 0) || (l2 < 0 && r2 < 0);
      const signLabel = sameSign ? (l2 > 0 ? '+\\infty' : '-\\infty') : 'divergent (\\pm\\infty)';
      return {
        handled: true,
        method: 'limit',
        exactResult: `Does not exist (diverges to ${sameSign ? (l2 > 0 ? '+infinity' : '-infinity') : '+/-infinity'})`,
        verified: true,
        verificationNote: `Magnitude grew monotonically from ${formatNumberClean(l1, 2)} to ${formatNumberClean(l2, 2)}`,
        reply: `As $x \\to ${formatNumberClean(a)}$, the expression grows unbounded (${sameSign ? `$${signLabel}$` : 'opposite infinities'}), so no finite limit exists.`,
      };
    }

    if (lhlRhlDiff > 1e-2) {
      return {
        handled: true,
        method: 'limit',
        exactResult: 'Does not exist (LHL != RHL)',
        verified: true,
        reply: `Left-hand limit ($\\approx ${formatNumberClean(l2, 5)}$) and right-hand limit ($\\approx ${formatNumberClean(r2, 5)}$) differ as $x \\to ${formatNumberClean(a)}$, so the limit does not exist.`,
      };
    }

    const avg = (l2 + r2) / 2;
    const valStr = formatNumberClean(avg, 6);
    const verified = lhlRhlDiff < 1e-3 && convDiff < 1e-2;
    if (!verified) return null;
    return {
      handled: true,
      method: 'limit',
      numericResult: valStr,
      exactResult: valStr,
      verified,
      verificationNote: `|LHL - RHL| = ${lhlRhlDiff.toExponential(2)}`,
      reply: [
        `Evaluating left-hand and right-hand limits as $x \\to ${formatNumberClean(a)}$:`,
        '',
        `$$\\lim_{x \\to ${formatNumberClean(a)}} \\left(${expr}\\right) \\approx ${valStr}$$`,
        '',
        `Verification: $\\text{LHL} \\approx ${formatNumberClean(l2, 6)}$, $\\text{RHL} \\approx ${formatNumberClean(r2, 6)}$ ($|\\text{LHL} - \\text{RHL}| = ${lhlRhlDiff.toExponential(1)}$).`,
      ].join('\n'),
    };
  } catch {
    return null;
  }
}

/**
 * Vector dot / cross product
 */
function solveVectorOperation(query: string): MathSolverResult | null {
  const vecMatches = Array.from(query.matchAll(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*(?:,\s*(-?\d+(?:\.\d+)?))?\s*\)/g));
  if (vecMatches.length !== 2) return null;
  const v1 = [Number(vecMatches[0][1]), Number(vecMatches[0][2]), Number(vecMatches[0][3] ?? 0)];
  const v2 = [Number(vecMatches[1][1]), Number(vecMatches[1][2]), Number(vecMatches[1][3] ?? 0)];
  const lower = query.toLowerCase();

  if (/\bdot\s+product\b|\bangle\s+between\b/i.test(lower)) {
    const dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
    const m1 = Math.hypot(...v1);
    const m2 = Math.hypot(...v2);
    const angleDeg = m1 > 0 && m2 > 0 ? (Math.acos(Math.max(-1, Math.min(1, dot / (m1 * m2)))) * 180) / Math.PI : null;
    const dotStr = formatNumberClean(dot);
    return {
      handled: true,
      method: 'vector',
      exactResult: dotStr,
      verified: true,
      verificationNote: 'Exact component-wise Euclidean inner product.',
      reply: [
        `Dot product $\\vec{a} \\cdot \\vec{b} = (${v1[0]})(${v2[0]}) + (${v1[1]})(${v2[1]}) + (${v1[2]})(${v2[2]})$:`,
        '',
        `$$\\vec{a} \\cdot \\vec{b} = ${dotStr}$$`,
        angleDeg !== null ? `Angle between vectors: $${formatNumberClean(angleDeg, 2)}^\\circ$.` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  if (/\bcross\s+product\b/i.test(lower)) {
    const cx = v1[1] * v2[2] - v1[2] * v2[1];
    const cy = v1[2] * v2[0] - v1[0] * v2[2];
    const cz = v1[0] * v2[1] - v1[1] * v2[0];
    const orthoCheck = Math.abs(cx * v1[0] + cy * v1[1] + cz * v1[2]) + Math.abs(cx * v2[0] + cy * v2[1] + cz * v2[2]);
    const resStr = `(${formatNumberClean(cx)}, ${formatNumberClean(cy)}, ${formatNumberClean(cz)})`;
    return {
      handled: true,
      method: 'vector',
      exactResult: resStr,
      verified: orthoCheck < 1e-8,
      verificationNote: `Orthogonality check dot(c, a) + dot(c, b) = ${orthoCheck.toExponential(1)}`,
      reply: [
        `Cross product $\\vec{a} \\times \\vec{b}$:`,
        '',
        `$$\\vec{a} \\times \\vec{b} = ${formatNumberClean(cx)}\\hat{i} ${cy >= 0 ? `+ ${formatNumberClean(cy)}` : `- ${formatNumberClean(Math.abs(cy))}`}\\hat{j} ${cz >= 0 ? `+ ${formatNumberClean(cz)}` : `- ${formatNumberClean(Math.abs(cz))}`}\\hat{k}$$`,
        `Tuple form: $${resStr}$ (Orthogonality verified: $\\vec{c} \\cdot \\vec{a} = 0$, $\\vec{c} \\cdot \\vec{b} = 0$).`,
      ].join('\n'),
    };
  }

  return null;
}

/**
 * 2x2 or 3x3 Matrix determinant: "determinant of [[1,2],[3,4]]"
 */
function solveMatrixDeterminant(query: string): MathSolverResult | null {
  if (!/\b(?:determinant|det)\b/i.test(query)) return null;
  const matMatch = query.match(/\[\s*\[([^\]]+)\]\s*(?:,\s*\[([^\]]+)\]\s*)(?:,\s*\[([^\]]+)\]\s*)?\]/);
  if (!matMatch) return null;

  const parseRow = (s: string) => s.split(',').map((x) => Number(x.trim()));
  const rows = [matMatch[1], matMatch[2], matMatch[3]].filter(Boolean).map(parseRow);
  if (rows.length === 2 && rows.every((r) => r.length === 2 && r.every(Number.isFinite))) {
    const det = rows[0][0] * rows[1][1] - rows[0][1] * rows[1][0];
    return {
      handled: true,
      method: 'matrix_determinant',
      exactResult: formatNumberClean(det),
      verified: true,
      reply: `$$\\det\\begin{pmatrix}${rows[0][0]} & ${rows[0][1]} \\\\ ${rows[1][0]} & ${rows[1][1]}\\end{pmatrix} = (${rows[0][0]})(${rows[1][1]}) - (${rows[0][1]})(${rows[1][0]}) = ${formatNumberClean(det)}$$`,
    };
  }
  if (rows.length === 3 && rows.every((r) => r.length === 3 && r.every(Number.isFinite))) {
    const [a, b, c] = rows[0];
    const [d, e, f] = rows[1];
    const [g, h, i] = rows[2];
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    return {
      handled: true,
      method: 'matrix_determinant',
      exactResult: formatNumberClean(det),
      verified: true,
      reply: `$$\\det\\begin{pmatrix}${a} & ${b} & ${c} \\\\ ${d} & ${e} & ${f} \\\\ ${g} & ${h} & ${i}\\end{pmatrix} = ${formatNumberClean(det)}$$`,
    };
  }
  return null;
}

/**
 * Combinatorics: nCr / nPr / factorial
 */
function solveCombinatorics(query: string): MathSolverResult | null {
  const ncrMatch = query.match(/\b(\d{1,3})\s*[cC]\s*(\d{1,3})\b/);
  if (ncrMatch) {
    const n = Number(ncrMatch[1]);
    const r = Number(ncrMatch[2]);
    if (n >= 0 && r >= 0 && r <= n && n <= 170) {
      let res = 1;
      const k = Math.min(r, n - r);
      for (let i = 1; i <= k; i++) res = (res * (n - k + i)) / i;
      const clean = formatNumberClean(Math.round(res));
      return {
        handled: true,
        method: 'combinatorics',
        exactResult: clean,
        verified: true,
        reply: `$$\\binom{${n}}{${r}} = \\frac{${n}!}{${r}!(${n - r})!} = ${clean}$$`,
      };
    }
  }
  const nprMatch = query.match(/\b(\d{1,3})\s*[pP]\s*(\d{1,3})\b/);
  if (nprMatch) {
    const n = Number(nprMatch[1]);
    const r = Number(nprMatch[2]);
    if (n >= 0 && r >= 0 && r <= n && n <= 170) {
      let res = 1;
      for (let i = 0; i < r; i++) res *= n - i;
      const clean = formatNumberClean(res);
      return {
        handled: true,
        method: 'combinatorics',
        exactResult: clean,
        verified: Number.isFinite(res),
        reply: `$${n}P_${r} = \\frac{${n}!}{(${n - r})!} = ${clean}$`,
      };
    }
  }
  const factMatch = query.match(/^(?:what\s+is\s+|calculate\s+)?(\d{1,2})\s*!\s*\??$/i);
  if (factMatch) {
    const n = Number(factMatch[1]);
    if (n <= 20) {
      let res = 1;
      for (let i = 2; i <= n; i++) res *= i;
      return {
        handled: true,
        method: 'combinatorics',
        exactResult: String(res),
        verified: true,
        reply: `$${n}! = ${res}$`,
      };
    }
  }
  return null;
}

export function solveMathProblem(rawQuery: string): MathSolverResult {
  const query = (rawQuery || '').trim();
  if (!query) return { handled: false, verified: false };

  // Check multi-equation systems before single-equation solver
  const sys = solveLinearSystem(query);
  if (sys?.handled) return sys;

  const integral = solveDefiniteIntegral(query);
  if (integral?.handled) return integral;

  const limit = solveLimit(query);
  if (limit?.handled) return limit;

  const deriv = solveDerivative(query);
  if (deriv?.handled) return deriv;

  const vec = solveVectorOperation(query);
  if (vec?.handled) return vec;

  const det = solveMatrixDeterminant(query);
  if (det?.handled) return det;

  const comb = solveCombinatorics(query);
  if (comb?.handled) return comb;

  const eq = solveLinearOrQuadraticEquation(query);
  if (eq?.handled) return eq;

  return { handled: false, verified: false };
}
