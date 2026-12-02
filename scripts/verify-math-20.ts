import { solveMathProblem } from '../src/tools/mathSolver';
import { safeEvaluateMathExpression } from '../src/managers/toolExecutionManager';

interface TestCase {
  id: string;
  category: string;
  input: string;
  kind: 'solver' | 'expr' | 'invalid_expr';
  check: (out: any) => { pass: boolean; detail: string };
}

const cases: TestCase[] = [
  // 1. Linear equations
  {
    id: 'M01',
    category: 'Linear Equation',
    input: 'Solve 3x - 7 = 2x + 5',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'linear' && r.exactResult === '12' && r.verified === true,
      detail: `handled=${r.handled} method=${r.method} exact=${r.exactResult} verified=${r.verified}`,
    }),
  },
  {
    id: 'M02',
    category: 'Linear Equation (Fractional + No Solution Edge)',
    input: '2(x + 3) = 2x + 9',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'linear' && r.exactResult === 'No solution' && r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult}`,
    }),
  },
  // 2. Quadratic equations
  {
    id: 'M03',
    category: 'Quadratic (Rational Roots)',
    input: '2x^2 - 5x - 3 = 0',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'quadratic' && r.exactResult === '3, -0.5' && r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult} verified=${r.verified}`,
    }),
  },
  {
    id: 'M04',
    category: 'Quadratic (Irrational Surd Roots)',
    input: 'x^2 - 4x + 1 = 0',
    kind: 'solver',
    check: (r) => ({
      pass:
        r.handled &&
        r.method === 'quadratic' &&
        r.verified === true &&
        typeof r.reply === 'string' &&
        r.reply.includes('\\sqrt{3}'),
      detail: `handled=${r.handled} exact=${r.exactResult} hasSurd=${r.reply?.includes('\\sqrt{3}')}`,
    }),
  },
  {
    id: 'M05',
    category: 'Quadratic (Equal Roots)',
    input: 'x^2 - 6x + 9 = 0',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'quadratic' && r.exactResult === '3' && r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult} verified=${r.verified}`,
    }),
  },
  {
    id: 'M06',
    category: 'Quadratic (Complex Conjugate Roots)',
    input: 'x^2 + 2x + 5 = 0',
    kind: 'solver',
    check: (r) => ({
      pass:
        r.handled &&
        r.method === 'quadratic' &&
        r.exactResult === '-1 +/- 2i' &&
        r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult} verified=${r.verified}`,
    }),
  },
  // 3. Simultaneous equations
  {
    id: 'M07',
    category: 'Simultaneous Equations (2x2)',
    input: '2x + 3y = 8 and x - y = 1',
    kind: 'solver',
    check: (r) => ({
      pass:
        r.handled &&
        r.method === 'linear_system' &&
        r.exactResult === 'x = 2.2, y = 1.2' &&
        r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult} verified=${r.verified}`,
    }),
  },
  {
    id: 'M08',
    category: 'Simultaneous Equations (3x3)',
    input: 'x + y + z = 6, 2x - y + z = 3, x + 2y - z = 2',
    kind: 'solver',
    check: (r) => ({
      pass:
        r.handled &&
        r.method === 'linear_system' &&
        r.exactResult === 'x = 1, y = 2, z = 3' &&
        r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult} verified=${r.verified}`,
    }),
  },
  {
    id: 'M09',
    category: 'Simultaneous Equations (Singular / Parallel)',
    input: 'x + 2y = 5 and 2x + 4y = 9',
    kind: 'solver',
    check: (r) => ({
      pass:
        r.handled &&
        r.method === 'linear_system' &&
        /Singular system/i.test(r.exactResult || ''),
      detail: `handled=${r.handled} exact=${r.exactResult}`,
    }),
  },
  // 4. Trigonometric equations (must defer cleanly to LLM instead of mis-solving)
  {
    id: 'M10',
    category: 'Trigonometric Equation (Honest Deferral)',
    input: 'Solve sin(x) + cos(x) = 1',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled === false,
      detail: `handled=${r.handled} (expected false so LLM solves full general solution)`,
    }),
  },
  // 5. Differentiation
  {
    id: 'M11',
    category: 'Differentiation (Symbolic Polynomial)',
    input: 'differentiate 3x^3 - 4x + 7',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'derivative' && r.exactResult === '9x^2 - 4' && r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult} verified=${r.verified}`,
    }),
  },
  {
    id: 'M12',
    category: 'Differentiation (Numeric at Point)',
    input: 'd/dx of sin(x) * exp(x) at x = 0',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'derivative' && Math.abs(Number(r.numericResult) - 1) < 1e-5 && r.verified === true,
      detail: `handled=${r.handled} numeric=${r.numericResult} verified=${r.verified}`,
    }),
  },
  // 6. Integration
  {
    id: 'M13',
    category: 'Integration (Definite Polynomial)',
    input: 'integrate x^2 from 0 to 3',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'definite_integral' && Math.abs(Number(r.numericResult) - 9) < 1e-6 && r.verified === true,
      detail: `handled=${r.handled} numeric=${r.numericResult} verified=${r.verified}`,
    }),
  },
  {
    id: 'M14',
    category: 'Integration (Definite Trig)',
    input: 'integrate sin(x) from 0 to pi',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'definite_integral' && Math.abs(Number(r.numericResult) - 2) < 1e-6 && r.verified === true,
      detail: `handled=${r.handled} numeric=${r.numericResult} verified=${r.verified}`,
    }),
  },
  {
    id: 'M15',
    category: 'Integration (Indefinite — Honest Deferral)',
    input: 'integrate x * sin(x) dx',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled === false,
      detail: `handled=${r.handled} (expected false — symbolic indefinite integral deferred to AI)`,
    }),
  },
  // 7. Limits
  {
    id: 'M16',
    category: 'Limits (Indeterminate 0/0)',
    input: 'limit of (sin(x)) / x as x -> 0',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'limit' && Math.abs(Number(r.numericResult) - 1) < 1e-5 && r.verified === true,
      detail: `handled=${r.handled} numeric=${r.numericResult} verified=${r.verified}`,
    }),
  },
  {
    id: 'M17',
    category: 'Limits (Jump Discontinuity -> DNE)',
    input: 'limit of abs(x)/x as x -> 0',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'limit' && /Does not exist/i.test(r.exactResult || ''),
      detail: `handled=${r.handled} exact=${r.exactResult}`,
    }),
  },
  {
    id: 'M18',
    category: 'Limits (Divergent 1/x^2 — Must NOT Return Finite 10^12)',
    input: 'limit of 1 / x^2 as x -> 0',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled === false || /does not exist|diverg/i.test(r.exactResult || ''),
      detail: `handled=${r.handled} exact=${r.exactResult} numeric=${r.numericResult} verified=${r.verified}`,
    }),
  },
  // 8. Matrices & Determinants
  {
    id: 'M19',
    category: 'Matrix Determinant (3x3)',
    input: 'determinant of [[2, -1, 0], [1, 3, 2], [-1, 0, 4]]',
    kind: 'solver',
    check: (r) => ({
      // det = 2*(12-0) - (-1)*(4 - (-2)) + 0 = 24 + 6 = 30
      pass: r.handled && r.method === 'matrix_determinant' && r.exactResult === '30' && r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult}`,
    }),
  },
  // 9. Vectors
  {
    id: 'M20',
    category: 'Vector Cross Product + Orthogonality',
    input: 'cross product of (1, 2, -1) and (2, -1, 3)',
    kind: 'solver',
    check: (r) => ({
      // (2*3 - (-1)*(-1), (-1)*2 - 1*3, 1*(-1) - 2*2) = (5, -5, -5)
      pass: r.handled && r.method === 'vector' && r.exactResult === '(5, -5, -5)' && r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult} verified=${r.verified}`,
    }),
  },
  // 10. Complex numbers & Combinatorics / JEE Main
  {
    id: 'M21',
    category: 'Complex Arithmetic (Pure Complex Expression Deferral)',
    input: 'Evaluate (3 + 4i) / (1 - 2i)',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled === false,
      detail: `handled=${r.handled} (complex number arithmetic deferred cleanly to AI instead of mis-evaluating i)`,
    }),
  },
  {
    id: 'M22',
    category: 'JEE Main Definite Integral Numeric Check',
    input: 'integrate (x^3 + 2x) / (x^2 + 1) from 0 to 1',
    kind: 'solver',
    // Exact = int_0^1 [ x + x/(x^2+1) ] dx = [x^2/2 + 0.5*ln(x^2+1)]_0^1 = 0.5 + 0.5*ln(2) = 0.84657359
    check: (r) => ({
      pass:
        r.handled &&
        r.method === 'definite_integral' &&
        Math.abs(Number(r.numericResult) - (0.5 + 0.5 * Math.LN2)) < 1e-6 &&
        r.verified === true,
      detail: `handled=${r.handled} numeric=${r.numericResult} expected=0.846574 verified=${r.verified}`,
    }),
  },
  {
    id: 'M23',
    category: 'JEE Advanced Parametric Quadratic (Must Defer)',
    input: 'Find values of k for which x^2 + kx + 1 = 0 has real roots',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled === false,
      detail: `handled=${r.handled} (symbolic parameter k deferred cleanly to AI)`,
    }),
  },
  {
    id: 'M24',
    category: 'Combinatorics (10C3)',
    input: 'Calculate 10C3',
    kind: 'solver',
    check: (r) => ({
      pass: r.handled && r.method === 'combinatorics' && r.exactResult === '120' && r.verified === true,
      detail: `handled=${r.handled} exact=${r.exactResult}`,
    }),
  },
  // 11. Invalid Expressions / Edge Cases
  {
    id: 'M25',
    category: 'Invalid Expression (Division by Zero)',
    input: '1 / 0',
    kind: 'invalid_expr',
    check: (errMsg) => ({
      pass: typeof errMsg === 'string' && /division by zero/i.test(errMsg),
      detail: `error="${errMsg}"`,
    }),
  },
  {
    id: 'M26',
    category: 'Invalid Expression (Negative Sqrt + Mismatched Parens)',
    input: 'sqrt(-4) + (2',
    kind: 'invalid_expr',
    check: (errMsg) => ({
      pass: typeof errMsg === 'string' && errMsg.length > 0,
      detail: `error="${errMsg}"`,
    }),
  },
];

let passed = 0;
let failed = 0;

console.log('=== JEE JARVIS MATH VERIFICATION SUITE (26 CASES) ===\n');
for (const tc of cases) {
  let out: any;
  if (tc.kind === 'solver') {
    out = solveMathProblem(tc.input);
  } else if (tc.kind === 'expr') {
    out = safeEvaluateMathExpression(tc.input);
  } else {
    try {
      const v = safeEvaluateMathExpression(tc.input);
      out = `UNEXPECTED_VALUE:${v}`;
    } catch (e: any) {
      out = e?.message || String(e);
    }
  }
  const res = tc.check(out);
  if (res.pass) passed++;
  else failed++;
  console.log(`[${res.pass ? 'PASS' : 'FAIL'}] ${tc.id} (${tc.category}): ${tc.input}\n       -> ${res.detail}`);
}

console.log(`\nSummary: ${passed}/${cases.length} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
