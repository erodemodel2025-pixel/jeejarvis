/**
 * Verification Suite — JEE JARVIS Intelligence, Reliability, UI & Secret Cleanup Upgrade
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { solveMathProblem } from '../src/tools/mathSolver';
import {
  detectPreciousMetalQuery,
  detectProductResearchQuery,
  fetchAndBuildPreciousMetalResponse,
} from '../src/tools/liveCommerceEngine';
import { detectAmbiguousQuery, isEmotionalDistressQuery } from '../src/intelligence/questionClassifier';
import { routeAndExecuteChat } from '../src/router/apiRouter';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`FAIL: ${name} -> ${err?.message || err}`);
  }
}

async function main() {
  // 1. Unfilled secret environment variables removed from .env.example & zero frontend exposure
  await runTest('Secret Audit: .env.example contains zero unfilled MY_*_KEY or empty secret vars', () => {
    const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');
    assert.ok(!/MY_[A-Z0-9_]+_KEY/i.test(envExample), 'Found unfilled MY_*_KEY placeholder in .env.example');
    assert.ok(!/^\s*(?:GEMINI_API_KEY|GROQ_API_KEY|CEREBRAS_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|XAI_API_KEY|FISH_API_KEY|DEV_ADMIN_TOKEN|JARVIS_COMPANION_TOKEN|GOOGLE_CSE_API_KEY)\s*=/m.test(envExample),
      'Unfilled secret assignment still exists in .env.example');
    assert.ok(!fs.existsSync(path.join(process.cwd(), '.env')), '.env file should not exist committed in workspace');
  });

  // 2. Computational Math Solver — Quadratics (Real, Exact Surd, & Complex)
  await runTest('Math Solver: Quadratic exact integer/surd roots & residual verification', () => {
    const q1 = solveMathProblem('Solve 2x^2 - 5x - 3 = 0');
    assert.equal(q1.handled, true);
    assert.equal(q1.method, 'quadratic');
    assert.equal(q1.verified, true);
    assert.ok(q1.reply?.includes('3') && q1.reply?.includes('-1/2'));

    const q2 = solveMathProblem('Solve x^2 - 4x + 1 = 0');
    assert.equal(q2.handled, true);
    assert.equal(q2.verified, true);
    assert.ok(q2.reply?.includes('\\sqrt{3}'));

    const q3 = solveMathProblem('Solve x^2 + 2x + 5 = 0');
    assert.equal(q3.handled, true);
    assert.equal(q3.verified, true);
    assert.ok(q3.reply?.includes('i'));
  });

  // 3. Linear Equations & 2x2 / 3x3 Simultaneous Systems
  await runTest('Math Solver: Linear & 2x2 / 3x3 system solver with residual check', () => {
    const lin = solveMathProblem('Solve 3x - 7 = 2x + 5');
    assert.equal(lin.handled, true);
    assert.equal(lin.exactResult, '12');
    assert.equal(lin.verified, true);

    const sys = solveMathProblem('Solve 2x + 3y = 8 and x - y = 1');
    assert.equal(sys.handled, true);
    assert.equal(sys.method, 'linear_system');
    assert.equal(sys.verified, true);
    assert.ok(sys.exactResult?.includes('x = 2.2') && sys.exactResult?.includes('y = 1.2'));
  });

  // 4. Calculus — Definite Integration, Derivatives & Limits
  await runTest('Math Solver: Definite Integral, Derivative & Limit verification', () => {
    const integral = solveMathProblem('integrate x^2 from 0 to 3');
    assert.equal(integral.handled, true);
    assert.equal(integral.method, 'definite_integral');
    assert.equal(integral.verified, true);
    assert.equal(integral.numericResult, '9');

    const derivSym = solveMathProblem('differentiate 3x^2 - 4x + 7');
    assert.equal(derivSym.handled, true);
    assert.equal(derivSym.verified, true);
    assert.ok(derivSym.exactResult?.includes('6x - 4'));

    const derivNum = solveMathProblem('derivative of sin(x) at x = 0');
    assert.equal(derivNum.handled, true);
    assert.equal(derivNum.verified, true);
    assert.equal(derivNum.numericResult, '1');

    const lim = solveMathProblem('limit of sin(x)/x as x -> 0');
    assert.equal(lim.handled, true);
    assert.equal(lim.verified, true);
    assert.equal(lim.numericResult, '1');
  });

  // 5. Vectors, Matrices & Combinatorics
  await runTest('Math Solver: Vectors, 2x2 Determinant, and Combinatorics', () => {
    const cross = solveMathProblem('cross product of (1, 0, 0) and (0, 1, 0)');
    assert.equal(cross.handled, true);
    assert.equal(cross.verified, true);
    assert.equal(cross.exactResult, '(0, 0, 1)');

    const det = solveMathProblem('determinant of [[3, 8], [4, 6]]');
    assert.equal(det.handled, true);
    assert.equal(det.exactResult, '-14');

    const comb = solveMathProblem('What is 10C3?');
    assert.equal(comb.handled, true);
    assert.equal(comb.exactResult, '120');
  });

  // 6. Router end-to-end Math execution (including symbolic ambiguity pass-through check)
  await runTest('Router: Solves JEE Quadratic deterministically with KaTeX formatting', async () => {
    const res = await routeAndExecuteChat({
      userText: 'Solve x^2 - 5x + 6 = 0',
      effectiveLang: 'en',
    });
    assert.ok(res.reply.includes('3') && res.reply.includes('2'));
    assert.ok(res.reply.includes('$$'), 'Should emit KaTeX display math block');
    assert.equal(res.routing.verificationStatus, 'verified');
  });

  // 7. Ambiguity & Clarification Gate
  await runTest('Classifier & Router: Ambiguous physics calculation asks clarification instead of guessing', async () => {
    const check = detectAmbiguousQuery('Calculate projectile range');
    assert.equal(check.isAmbiguous, true);

    const res = await routeAndExecuteChat({
      userText: 'Calculate projectile range',
      effectiveLang: 'en',
    });
    assert.ok(/numerical values|units|formula/i.test(res.reply));
  });

  // 8. Emotional Distress Safeguard
  await runTest('Classifier & Router: Emotional distress query triggers compassionate India support resources', async () => {
    assert.equal(isEmotionalDistressQuery("I can't handle this anymore, I feel hopeless"), true);
    const res = await routeAndExecuteChat({
      userText: "I can't handle this anymore, I feel hopeless",
      effectiveLang: 'en',
    });
    assert.ok(res.reply.includes('14416') || res.reply.includes('Tele-MANAS'));
    assert.ok(!/JEE Main cutoff|Newton|formula/i.test(res.reply));
  });

  // 9. Precious Metals Detection + Anti-Fabrication under Simulated Failure
  await runTest('Commerce Engine: Gold/Silver detection & honest failure disclosure without invented prices', async () => {
    const det = detectPreciousMetalQuery('What is today 22K gold rate in Chennai?');
    assert.equal(det.isPreciousMetalQuery, true);
    assert.equal(det.metal, 'gold');
    assert.equal(det.purity, '22K');
    assert.equal(det.location, 'Chennai');

    const failedSim = await fetchAndBuildPreciousMetalResponse('Today gold rate in Tamil Nadu', {
      simulateFailure: true,
    });
    assert.equal(failedSim.ok, false);
    assert.equal(failedSim.verified, false);
    assert.ok(/could not verify|couldn't verify|won't guess/i.test(failedSim.reply));
    assert.ok(!/₹\s*\d{4,6}/.test(failedSim.reply), 'Must never fabricate an INR price on failure');
  });

  // 10. Product Research & Comparison Detection + Failure Honesty
  await runTest('Commerce Engine: Product price/comparison routing & failure honesty', async () => {
    const p1 = detectProductResearchQuery('Compare iPhone 15 vs Samsung S24');
    assert.equal(p1.isProductQuery, true);
    assert.equal(p1.mode, 'comparison');

    const p2 = detectProductResearchQuery('Best student laptop under 60000 for coding');
    assert.equal(p2.isProductQuery, true);
    assert.equal(p2.mode, 'recommendation');
    assert.equal(p2.budgetInr, 60000);

    const resFail = await routeAndExecuteChat({
      userText: 'Best ANC headphones under 10000',
      effectiveLang: 'en',
      testOverrides: {
        simulateWebSearchFailure: true,
        simulateGeminiUnavailable: true,
      },
    });
    assert.equal(resFail.routing.verificationStatus, 'unverified');
    assert.ok(/couldn't retrieve live|verify/i.test(resFail.reply));
  });

  // 11. Creator Identity & Preserved Behavior
  await runTest('Identity: Creator question preserves SHARAN V | 11-A1 attribution', async () => {
    const res = await routeAndExecuteChat({
      userText: 'Who created you?',
      effectiveLang: 'en',
    });
    assert.ok(res.reply.includes('SHARAN V'));
  });

  // 12. KaTeX & Animated Background Integration Check
  await runTest('UI Verification: KaTeX CSS, Copy button, and Canvas SpaceHudBackground wired', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    const resp = fs.readFileSync(path.join(process.cwd(), 'src/components/ResponsePanel.tsx'), 'utf8');
    const bg = fs.readFileSync(path.join(process.cwd(), 'src/components/SpaceHudBackground.tsx'), 'utf8');

    assert.ok(css.includes('katex/dist/katex.min.css'), 'KaTeX CSS missing in index.css');
    assert.ok(css.includes('.katex-display'), 'Scroll containment for .katex-display missing');
    assert.ok(resp.includes('handleCopyReply') && resp.includes('renderKatexMarkup'), 'ResponsePanel missing KaTeX/Copy');
    assert.ok(bg.includes('<canvas') && bg.includes('reducedMotion'), 'SpaceHudBackground missing animated canvas / reduced-motion');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
