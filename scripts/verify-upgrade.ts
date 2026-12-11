import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { normalizeUserQuery } from '../src/intelligence/queryNormalizer';
import { classifyQuestionDomain } from '../src/intelligence/questionClassifier';
import { validateAnswerQuality } from '../src/intelligence/answerQualityControl';
import {
  getModularKnowledgeIndex,
  getModularKnowledgeStats,
  searchModularKnowledge,
} from '../src/knowledge/modular/modularKnowledgeService';
import { allKnowledgeEntries } from '../src/knowledge/knowledgeRepository';
import { COLLEGES_DATA } from '../src/knowledge/modular/datasets/colleges';
import {
  getQuestionBankStats,
  getQuestionClassification,
  JEE_QUESTION_BANK,
  queryJeeQuestions,
} from '../src/jee/jeeQuestionBank';
import { ToolExecutionEngine } from '../src/services/toolExecutionEngine';
import { JarvisDatabase } from '../src/db/jarvisDatabase';
import { routeAndExecuteChat } from '../src/router/apiRouter';

interface TestResult {
  name: string;
  ok: boolean;
  detail: string;
}

const results: TestResult[] = [];

async function runCase(name: string, fn: () => Promise<string> | string) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail });
    console.log(`[PASS] ${name} — ${detail}`);
  } catch (err: any) {
    const message = err?.message || String(err);
    results.push({ name, ok: false, detail: message });
    console.error(`[FAIL] ${name} — ${message}`);
  }
}

async function main() {
  // 1. Simple general science / GK classification & non-engineering boundary
  await runCase('01_general_question_classification', () => {
    const cls = classifyQuestionDomain('What is photosynthesis?');
    assert.equal(cls.detailedIntent, 'science');
    assert.equal(cls.domain, 'science_research');
    assert.equal(cls.shouldUseCareerKb, false);
    return `intent=${cls.detailedIntent}, domain=${cls.domain}`;
  });

  // 2. Tamil Unicode query normalization & language detection
  await runCase('02_tamil_query_normalization', () => {
    const norm = normalizeUserQuery('நியூட்டனின் இரண்டாம் விதி என்ன?');
    assert.equal(norm.detectedLanguage, 'ta');
    return `lang=${norm.detectedLanguage}, difficulty=${norm.difficultyLevel}`;
  });

  // 3. Tanglish query normalization, typo/shorthand handling & physics classification
  await runCase('03_tanglish_query_classification', () => {
    const cls = classifyQuestionDomain('Projectile motion formula simple-a sollu');
    assert.equal(cls.normalized.detectedLanguage, 'tanglish');
    assert.equal(cls.detailedIntent, 'physics');
    assert.equal(cls.difficultyLevel, 'BEGINNER');
    return `lang=${cls.normalized.detectedLanguage}, intent=${cls.detailedIntent}, level=${cls.difficultyLevel}`;
  });

  // 4. Contextual follow-up resolution ("Tell me about Mechanical Engineering" -> "salary?")
  await runCase('04_contextual_followup_resolution', () => {
    const cls = classifyQuestionDomain('salary?', [
      { role: 'user', content: 'Tell me about Mechanical Engineering' },
      { role: 'assistant', content: 'Mechanical Engineering covers thermodynamics, design, and manufacturing.' },
    ]);
    assert.equal(cls.isGenuineFollowUp, true);
    assert.equal(cls.shouldIncludePriorContext, true);
    assert.match(cls.normalized.resolvedQuery, /Mechanical Engineering/i);
    return `resolvedQuery="${cls.normalized.resolvedQuery}"`;
  });

  // 5. Deterministic Math, TNEA Cutoff & Physics Formula verification
  await runCase('05_math_and_physics_calculation', () => {
    const mul = ToolExecutionEngine.calculateMath('25 * 48');
    assert.equal(mul.success, true);
    assert.equal(mul.data.numeric, 1200);

    const pct = ToolExecutionEngine.calculateMath('15% of 240');
    assert.equal(pct.success, true);
    assert.equal(pct.data.numeric, 36);

    const tnea = ToolExecutionEngine.verifyTneaCutoff(95, 90, 92);
    assert.equal(tnea.success, true);
    assert.equal(tnea.data.aggregateCutoff, 186);

    const proj = ToolExecutionEngine.verifyPhysicsFormula('projectile_range', { u: 20, thetaDeg: 45, g: 10 });
    assert.equal(proj.success, true);
    assert.equal(proj.data.rangeMeters, 40);

    return `25*48=${mul.data.numeric}, 15%240=${pct.data.numeric}, TNEA=${tnea.data.aggregateCutoff}, R=${proj.data.rangeMeters}m`;
  });

  // 6. Physics / JEE conceptual trap routing & difficulty detection
  await runCase('06_jee_numerical_and_concept_trap_routing', () => {
    const cls = classifyQuestionDomain('JEE Advanced level electrostatic capacitor energy loss trap question kudu');
    assert.equal(cls.difficultyLevel, 'ADVANCED');
    assert.equal(cls.domain, 'physics');
    return `domain=${cls.domain}, difficulty=${cls.difficultyLevel}, intent=${cls.detailedIntent}`;
  });

  // 7. Comprehensive Engineering Branches (30+) & Entrance Exams (20+) modular retrieval
  await runCase('07_engineering_branches_and_exams_coverage', () => {
    const index = getModularKnowledgeIndex();
    const branches = index.getAll('engineering_branches');
    const exams = index.getAll('entrance_exams');
    assert.ok(branches.length >= 30, `Expected >=30 branches, got ${branches.length}`);
    assert.ok(exams.length >= 20, `Expected >=20 exams, got ${exams.length}`);

    const aero = searchModularKnowledge('Aerospace Engineering scope', { limit: 3 });
    assert.ok(aero.length > 0 && /Aerospace/i.test(aero[0].record.title));

    const ugee = searchModularKnowledge('IIIT-H UGEE exam pattern', { limit: 3 });
    assert.ok(ugee.length > 0 && /UGEE/i.test(ugee[0].record.title));

    const vlsi = searchModularKnowledge('VLSI embedded systems engineering', { limit: 3 });
    assert.ok(vlsi.length > 0);

    return `branches=${branches.length}, exams=${exams.length}, topAero="${aero[0].record.title}"`;
  });

  // 8. Anti-hallucination verification on colleges & salary claims (No hardcoded NIRF ranks / LPA packages)
  await runCase('08_college_data_anti_hallucination', () => {
    const collegeEntries = allKnowledgeEntries.filter((e) => e.id.startsWith('EXT-COL-'));
    assert.ok(collegeEntries.length >= 20, `Expected >=20 college entries, got ${collegeEntries.length}`);
    for (const c of collegeEntries) {
      assert.ok(!/NIRF Rank #\d+/i.test(c.answer), `Unexpected hardcoded NIRF rank in ${c.subcategory}`);
      assert.ok(!/\b\d+\s*-\s*\d+\s*LPA\b/i.test(c.answer), `Unexpected hardcoded LPA package in ${c.subcategory}`);
    }
    for (const col of COLLEGES_DATA) {
      const joined = [col.summary, ...col.details].join(' ');
      assert.ok(!/\bNIRF\s*#\d+/i.test(joined), `Unexpected hardcoded NIRF rank in modular college ${col.id}`);
      assert.ok(!/\b\d+\s*LPA\b/i.test(joined), `Unexpected hardcoded LPA package in modular college ${col.id}`);
    }
    const qcReject = validateAnswerQuality({
      userText: 'What is the exact 2026 closing rank for IIT Bombay CSE?',
      reply: 'The exact 2026 closing rank for IIT Bombay CSE is 68 with 36 LPA median package.',
      domain: 'engineering_jee',
      hasVerifiedEvidence: false,
    });
    assert.equal(qcReject.passed, false);
    return `Checked ${collegeEntries.length + COLLEGES_DATA.length} college records; quality guard blocked fabricated rank`;
  });

  // 9. JEE question bank & PYQ classification integrity
  await runCase('09_jee_question_bank_and_pyq_integrity', () => {
    const stats = getQuestionBankStats();
    assert.ok(stats.realPyqCount >= 10, `Expected >=10 REAL_PYQ items, got ${stats.realPyqCount}`);
    assert.ok(stats.practiceCount >= 4, `Expected >=4 PRACTICE_QUESTION items, got ${stats.practiceCount}`);

    for (const q of JEE_QUESTION_BANK) {
      const cls = getQuestionClassification(q);
      if (cls === 'REAL_PYQ') {
        assert.ok(Boolean(q.exam && q.year), `REAL_PYQ "${q.id}" missing exam or year`);
      }
      if (/PRACTICE QUESTION/i.test(q.sourceLabel)) {
        assert.equal(cls, 'PRACTICE_QUESTION', `Practice question "${q.id}" mislabeled as ${cls}`);
      }
    }

    const pyqFiltered = queryJeeQuestions({ classification: 'REAL_PYQ', limit: 50 });
    assert.equal(pyqFiltered.total, stats.realPyqCount);
    return `total=${stats.totalQuestions}, realPYQ=${stats.realPyqCount}, practice=${stats.practiceCount}`;
  });

  // 10. Unknown/uncertain honesty guard & non-STEM personal question boundary
  await runCase('10_honesty_guard_and_personal_question_boundary', async () => {
    const personalQc = validateAnswerQuality({
      userText: 'How to impress someone I like?',
      reply: 'Love is like thermodynamics and electrostatic attraction governed by entropy equilibrium.',
      domain: 'personal_social',
      hasVerifiedEvidence: false,
    });
    assert.equal(personalQc.passed, false);

    const webFailResult = await routeAndExecuteChat({
      userText: 'Who is the President of India?',
      effectiveLang: 'en',
      testOverrides: { simulateWebSearchFailure: true },
    });
    assert.equal(webFailResult.routing.verificationStatus, 'unverified');
    assert.match(webFailResult.reply, /couldn't reach live|cannot verify|web retrieval/i);
    return `personalQc blocked STEM metaphor; webFail status=${webFailResult.routing.verificationStatus}`;
  });

  // 11. Graceful failover when all external LLMs are simulated unavailable
  await runCase('11_provider_failover_and_knowledge_fallback', async () => {
    const branchFallback = await routeAndExecuteChat({
      userText: 'Tell me about Aerospace Engineering',
      effectiveLang: 'en',
      testOverrides: {
        simulateGeminiUnavailable: true,
        simulateGroqUnavailable: true,
        simulateCerebrasUnavailable: true,
        simulateGptUnavailable: true,
      },
    });
    assert.ok(branchFallback.reply.length > 30);
    assert.equal(branchFallback.routing.activeProvider, 'knowledge');

    const generalFallback = await routeAndExecuteChat({
      userText: 'Explain why the sky looks blue',
      effectiveLang: 'en',
      testOverrides: {
        simulateGeminiUnavailable: true,
        simulateGroqUnavailable: true,
        simulateCerebrasUnavailable: true,
        simulateGptUnavailable: true,
      },
    });
    assert.ok(generalFallback.reply.length > 15);
    assert.ok(!/api[_-]?key|stack|Error:/i.test(generalFallback.reply));
    return `branchProvider=${branchFallback.routing.activeProvider}, sanitized general fallback verified`;
  });

  // 12. Knowledge index deduplication & validation report
  await runCase('12_knowledge_validation_and_dedupe', () => {
    const report = getModularKnowledgeStats();
    assert.equal(report.valid, true, `Validation warnings found: ${report.warnings.join('; ')}`);
    assert.ok(report.uniqueRecords >= 65, `Expected >=65 unique records, got ${report.uniqueRecords}`);
    const ids = getModularKnowledgeIndex().getAll().map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length, 'Duplicate IDs found in modular knowledge index');
    return `unique=${report.uniqueRecords}, merged=${report.mergedDuplicates}, valid=${report.valid}`;
  });

  // 13. Isolated SQLite persistence (session_context, verified_knowledge, jee_profile, jee_attempts)
  await runCase('13_sqlite_persistence_and_session_context', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jeejarvis-test-'));
    const tmpDbPath = path.join(tmpDir, 'test-jarvis.db');
    const testDb = new JarvisDatabase(tmpDbPath);
    try {
      const selfTest = testDb.runSelfTest();
      assert.equal(selfTest.ok, true, selfTest.details);

      testDb.upsertSessionContext({
        sessionId: 'sess-alpha',
        activeTopic: 'Aerospace Engineering',
        activeEntities: ['Aerospace Engineering'],
        lastIntent: 'engineering_branches',
        lastDomain: 'engineering_jee',
        lastDifficulty: 'JEE',
        rollingSummary: 'Explained propulsion, aerodynamics, and ISRO/DRDO pathways.',
      });

      const loaded = testDb.getSessionContext('sess-alpha');
      assert.ok(loaded);
      assert.equal(loaded.activeTopic, 'Aerospace Engineering');
      assert.deepEqual(loaded.activeEntities, ['Aerospace Engineering']);
      assert.equal(loaded.lastIntent, 'engineering_branches');

      const profile = testDb.updateJeeProfile({ studentName: 'Test Aspirant', targetExam: 'JEE Advanced' });
      assert.equal(profile.studentName, 'Test Aspirant');
      assert.equal(profile.targetExam, 'JEE Advanced');

      const attempt = testDb.recordJeeAttempt({
        questionId: 'PYQ-PHY-2023-ROT-01',
        subject: 'Physics',
        chapter: 'Rotational Motion',
        topic: 'Rolling on Inclined Plane',
        difficulty: 2,
        questionType: 'JEE_MAIN_MCQ',
        sourceLabel: 'JEE Main PYQ — 2023',
        isCorrect: true,
        userAnswer: '0',
        timeSpentSec: 32,
        mode: 'jee',
      });
      assert.ok(attempt.newAdaptiveDifficulty >= 1 && attempt.newAdaptiveDifficulty <= 3);
      return `selfTest=${selfTest.ok}, sessionTopic="${loaded.activeTopic}", profile="${profile.targetExam}"`;
    } finally {
      testDb.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});
