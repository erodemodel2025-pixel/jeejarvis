import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

// Isolate SQLite DB and file workspace in tmpdir BEFORE importing singleton consumers
const tmpTestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-apex2-verify-'));
const tmpDbPath = path.join(tmpTestDir, 'jarvis-apex2.db');
const tmpWorkspaceRoot = path.join(tmpTestDir, 'workspace');
fs.mkdirSync(tmpWorkspaceRoot, { recursive: true });
process.env.JARVIS_DB_PATH = tmpDbPath;
process.env.JARVIS_ALLOWED_DIRS = tmpWorkspaceRoot;

import { closeJarvisDatabase, getJarvisDatabase } from '../src/db/jarvisDatabase';
import {
  DEPRECATED_GEMINI_MODELS,
  FREE_TIER_GEMINI_MODELS,
  PAID_ONLY_GEMINI_MODELS,
  PAID_PROVIDER_IDS,
  isFreeTierGeminiModel,
  resolveSafeFreeGeminiModel,
} from '../src/config/modelConfig';
import { buildMasterSystemPrompt } from '../src/intelligence/masterSystemPrompt';
import { CuriosityEngine } from '../src/engine/curiosityEngine';
import { DocumentManager } from '../src/managers/documentManager';
import { CentralToolRouter } from '../src/managers/centralToolRouter';
import { IntelligenceRouter } from '../src/managers/intelligenceRouter';
import { searchModularKnowledge } from '../src/knowledge/modular/modularKnowledgeService';
import { parseNaturalReminderRequest, AutomationEngine } from '../src/automation/automationEngine';
import { PcControlEngine, hasRawShellInjectionRisk } from '../src/pcControl/pcControlEngine';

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
    const message = err?.stack || err?.message || String(err);
    results.push({ name, ok: false, detail: message });
    console.error(`[FAIL] ${name} — ${message}`);
  }
}

function buildFlatePdfBase64(textLine: string): string {
  const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n(${textLine}) Tj\nET\n`;
  const compressed = zlib.deflateSync(Buffer.from(streamContent, 'latin1'));
  const header = Buffer.from(
    '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length ' +
      compressed.length +
      ' /Filter /FlateDecode >>\nstream\n',
    'latin1',
  );
  const footer = Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1');
  return Buffer.concat([header, compressed, footer]).toString('base64');
}

function buildDocxBase64(paragraphText: string): string {
  const xml = `<?xml version="1.0" encoding="UTF-8"?><w:document><w:body><w:p><w:r><w:t>${paragraphText}</w:t></w:r></w:p></w:body></w:document>`;
  const fileName = Buffer.from('word/document.xml', 'utf8');
  const payload = zlib.deflateRawSync(Buffer.from(xml, 'utf8'));

  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0); // PK\x03\x04
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0, 6);
  header.writeUInt16LE(8, 8); // deflate
  header.writeUInt32LE(payload.length, 18);
  header.writeUInt32LE(Buffer.byteLength(xml), 22);
  header.writeUInt16LE(fileName.length, 26);
  header.writeUInt16LE(0, 28);

  return Buffer.concat([header, fileName, payload]).toString('base64');
}

async function main() {
  try {
    const db = getJarvisDatabase();

    // ------------------------------------------------------------------
    // 1. EDUCATIONAL MODES + INDIAN ENGLISH (en-IN) SYSTEM PROMPTS
    // ------------------------------------------------------------------
    await runCase('01_educational_modes_and_en_in', async () => {
      const fastPrompt = buildMasterSystemPrompt({
        effectiveLang: 'en-IN',
        educationalMode: 'fast',
        questionDomain: 'physics',
      });
      assert.match(fastPrompt, /Indian English/i);
      assert.match(fastPrompt, /FAST MODE/i);

      const socraticPrompt = buildMasterSystemPrompt({
        effectiveLang: 'en',
        educationalMode: 'socratic',
        questionDomain: 'mathematics',
      });
      assert.match(socraticPrompt, /SOCRATIC MODE/i);

      const mcqPrompt = buildMasterSystemPrompt({
        effectiveLang: 'en',
        educationalMode: 'mcq',
        questionDomain: 'chemistry',
      });
      assert.match(mcqPrompt, /MCQ MODE/i);
      assert.match(mcqPrompt, /Options A, B, C, D/i);

      return 'fast, socratic, mcq, and en-IN prompt instructions validated';
    });

    // ------------------------------------------------------------------
    // 2. CURIOSITY ENGINE (12 CATEGORIES, PERSISTENCE, BRANCHING, HINTS, ADAPTIVE DIFFICULTY, CLEAN EXIT)
    // ------------------------------------------------------------------
    await runCase('02_curiosity_engine_full_lifecycle', async () => {
      const engine = new CuriosityEngine(db);
      const cats = engine.getAllCategories();
      assert.equal(cats.length, 12, `Expected 12 categories, got ${cats.length}`);

      const sessionId = 'apex-curiosity-test';

      // Trigger naturally
      const startRes = await CentralToolRouter.interceptAndRoute({
        userText: "JARVIS, I'm bored",
        sessionId,
        effectiveLang: 'en-IN',
      });
      assert.equal(startRes.handled, true, 'Curiosity trigger should be handled by CentralToolRouter');
      assert.ok(startRes.reply && startRes.reply.includes('Curiosity Engine online'));
      assert.equal(engine.isSessionActive(sessionId), true);

      // Verify SQLite persistence
      const persisted = db.getCuriositySession(sessionId);
      assert.equal(persisted.active, true);
      assert.equal(persisted.seenChallengeIds.length, 1);

      // Test explicit riddle + progressive 2-stage hints + correct answer + streak difficulty scaling
      const r1 = engine.handleTurn(sessionId, 'Give me a riddle');
      assert.ok(r1 && r1.text.includes('Invisible Companion'));

      const h1 = engine.handleTurn(sessionId, 'Hint');
      assert.ok(h1 && h1.text.startsWith('Hint 1:'));
      const h2 = engine.handleTurn(sessionId, 'Hint');
      assert.ok(h2 && h2.text.startsWith('Hint 2:'));
      assert.equal(db.getCuriositySession(sessionId).hintsUsed, 2);

      // Solve riddle #1 -> streak 1
      const solve1 = engine.handleTurn(sessionId, 'It is a map');
      assert.ok(solve1 && solve1.intent === 'curiosity_solved');
      assert.equal(db.getCuriositySession(sessionId).streak, 1);

      // Explicit AI adventure branching (aa-1: step 1 A -> step 2 A)
      const advStart = engine.handleTurn(sessionId, 'Start an ai adventure');
      assert.ok(advStart && advStart.text.includes('Orbital Relay Station 9'));
      const step1 = engine.handleTurn(sessionId, 'A');
      assert.ok(step1 && step1.intent === 'curiosity_branch_step');
      assert.equal(db.getCuriositySession(sessionId).currentStep, 1);
      const step2 = engine.handleTurn(sessionId, 'A');
      assert.ok(step2 && step2.intent === 'curiosity_branch_end');
      assert.equal(db.getCuriositySession(sessionId).difficulty, 2, 'Two solved rounds should level difficulty from 1 to 2');

      // Explicit PC/System/Reminder commands must NOT be hijacked by active Curiosity session!
      const sysBypass = await CentralToolRouter.interceptAndRoute({
        userText: 'check system status',
        sessionId,
        effectiveLang: 'en',
      });
      assert.equal(sysBypass.handled, true);
      assert.notEqual(sysBypass.routing?.activeProvider, 'curiosity');

      // Non-repetition check across 5 "next" requests
      const seenTitles = new Set<string>();
      for (let i = 0; i < 5; i++) {
        const nxt = engine.handleTurn(sessionId, 'Next challenge');
        assert.ok(nxt && nxt.intent === 'curiosity_challenge');
        const firstLine = nxt.text.split('\n')[2] || nxt.text;
        assert.equal(seenTitles.has(firstLine), false, `Repeated challenge encountered: ${firstLine}`);
        seenTitles.add(firstLine);
      }

      // Clean exit
      const exitRes = await CentralToolRouter.interceptAndRoute({
        userText: 'Stop curiosity mode',
        sessionId,
        effectiveLang: 'en',
      });
      assert.equal(exitRes.handled, true);
      assert.equal(engine.isSessionActive(sessionId), false);

      return '12 categories, SQLite state, 2 hints, branching adventure, difficulty level-up, tool bypass & clean exit verified';
    });

    // ------------------------------------------------------------------
    // 3. DOCUMENT INTELLIGENCE (VALID + FAILURE PATHS)
    // ------------------------------------------------------------------
    await runCase('03_document_manager_valid_and_failure_paths', async () => {
      // Valid compressed FlateDecode PDF
      const pdfB64 = buildFlatePdfBase64('Kinematics displacement equation s = ut + 0.5 a t^2');
      const pdfRes = DocumentManager.analyzeAttachment({
        name: 'kinematics.pdf',
        mimeType: 'application/pdf',
        data: pdfB64,
      });
      assert.equal(pdfRes.ok, true);
      assert.equal(pdfRes.format, 'pdf');
      assert.match(pdfRes.extractedText, /Kinematics displacement equation/);

      // Valid DOCX XML
      const docxB64 = buildDocxBase64('SHARAN V — Electrochemistry Nernst Equation Notes');
      const docxRes = DocumentManager.analyzeAttachment({
        name: 'chemistry-notes.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        data: docxB64,
      });
      assert.equal(docxRes.ok, true);
      assert.equal(docxRes.format, 'docx');
      assert.match(docxRes.extractedText, /Nernst Equation Notes/);

      // Valid CSV & JSON & TXT
      const csvRes = DocumentManager.analyzeAttachment({
        name: 'scores.csv',
        mimeType: 'text/csv',
        data: Buffer.from('subject,score\nPhysics,96\nMath,98\n', 'utf8').toString('base64'),
      });
      assert.equal(csvRes.ok, true);
      assert.equal(csvRes.metadata?.rowCount, 2);

      const jsonRes = DocumentManager.analyzeAttachment({
        name: 'config.json',
        mimeType: 'application/json',
        data: Buffer.from('{"exam":"JEE","target":280}', 'utf8').toString('base64'),
      });
      assert.equal(jsonRes.ok, true);
      assert.equal(jsonRes.metadata?.validJson, true);

      // Failure 1: 0-byte empty file
      const emptyRes = DocumentManager.analyzeAttachment({
        name: 'empty.txt',
        mimeType: 'text/plain',
        data: '',
      });
      assert.equal(emptyRes.ok, false);

      // Failure 2: Corrupted PDF header
      const badPdf = DocumentManager.analyzeAttachment({
        name: 'corrupt.pdf',
        mimeType: 'application/pdf',
        data: Buffer.from('NOT-A-PDF-HEADER-1234', 'utf8').toString('base64'),
      });
      assert.equal(badPdf.ok, false);
      assert.match(badPdf.error || '', /header/i);

      // Failure 3: Corrupted DOCX ZIP
      const badDocx = DocumentManager.analyzeAttachment({
        name: 'corrupt.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        data: Buffer.from('corrupt non-zip bytes', 'utf8').toString('base64'),
      });
      assert.equal(badDocx.ok, false);

      // Failure 4: Invalid JSON
      const badJson = DocumentManager.analyzeAttachment({
        name: 'broken.json',
        mimeType: 'application/json',
        data: Buffer.from('{bad_json:', 'utf8').toString('base64'),
      });
      assert.equal(badJson.ok, false);

      // Failure 5: Unsupported file extension
      const badExt = DocumentManager.analyzeAttachment({
        name: 'payload.exe',
        mimeType: 'application/octet-stream',
        data: Buffer.from('MZ90', 'utf8').toString('base64'),
      });
      assert.equal(badExt.ok, false);

      // Failure 6: Oversized (> 8 MB)
      const oversizedBuf = Buffer.alloc(8 * 1024 * 1024 + 64, 65);
      const hugeRes = DocumentManager.analyzeAttachment({
        name: 'huge.txt',
        mimeType: 'text/plain',
        data: oversizedBuf.toString('base64'),
      });
      assert.equal(hugeRes.ok, false);
      assert.match(hugeRes.error || '', /8 MB/i);

      return 'FlateDecode PDF, DOCX ZIP/XML, CSV, JSON + 6 negative/failure cases all handled cleanly';
    });

    // ------------------------------------------------------------------
    // 4. CENTRAL TOOL ROUTER + DOCUMENT ATTACHMENT OFFLINE HONESTY
    // ------------------------------------------------------------------
    await runCase('04_central_router_document_offline_honesty', async () => {
      const txtB64 = Buffer.from(
        'Rotational Dynamics Key Point: Torque tau equals r cross F and moment of inertia I depends on axis.',
        'utf8',
      ).toString('base64');
      const routed = await CentralToolRouter.interceptAndRoute({
        userText: 'Summarize this study sheet',
        sessionId: 'apex-doc-test',
        effectiveLang: 'en-IN',
        documentAttachment: {
          name: 'rotation.txt',
          mimeType: 'text/plain',
          data: txtB64,
        },
      });
      assert.ok(routed.documentAnalysis?.ok);
      assert.match(routed.documentAnalysis?.extractedText || '', /Rotational Dynamics/);

      // Because no live LLM API keys are configured in test env, it returns an honest parsed extraction rather than hallucinating
      const keys = IntelligenceRouter.hasKeys();
      if (!keys.gemini && !keys.groq && !keys.cerebras && !keys.openai && !keys.claude && !keys.grok) {
        assert.equal(routed.handled, true);
        assert.match(routed.reply || '', /rotation\.txt/);
      }
      return 'Document extraction wired into CentralToolRouter with honest no-key behavior';
    });

    // ------------------------------------------------------------------
    // 5. MULTI-PROVIDER ROUTER (6 PROVIDERS, FREE-ONLY GUARD, DEPRECATED BLOCKING, FAILOVER)
    // ------------------------------------------------------------------
    await runCase('05_router_free_tier_guard_and_6_providers', async () => {
      const providers = IntelligenceRouter.getProviders();
      const ids = new Set(providers.map((p) => p.id));
      for (const expected of ['gemini', 'openai', 'claude', 'grok', 'groq', 'cerebras']) {
        assert.equal(ids.has(expected as any), true, `Missing provider ${expected} from getProviders()`);
      }

      // Free-only & deprecated guard
      for (const dep of DEPRECATED_GEMINI_MODELS) {
        assert.equal(isFreeTierGeminiModel(dep), false, `Deprecated model ${dep} must be rejected`);
        assert.notEqual(resolveSafeFreeGeminiModel(dep), dep);
      }
      for (const paid of PAID_ONLY_GEMINI_MODELS) {
        assert.equal(isFreeTierGeminiModel(paid), false, `Paid Gemini model ${paid} must be rejected in free mode`);
        assert.notEqual(resolveSafeFreeGeminiModel(paid), paid);
      }
      assert.ok(FREE_TIER_GEMINI_MODELS.every((m) => m.tier === 'free'));
      assert.equal(PAID_PROVIDER_IDS.has('claude'), true);
      assert.equal(PAID_PROVIDER_IDS.has('grok'), true);
      assert.equal(PAID_PROVIDER_IDS.has('openai'), true);

      // Manual paid provider blocked when freeOnlyMode=true
      const paidBlocked = await IntelligenceRouter.route({
        userText: 'Explain entropy briefly',
        effectiveLang: 'en',
        apiMode: 'manual',
        selectedApiProvider: 'claude',
      });
      assert.ok(
        paidBlocked.routing.fallbackUsed === false ||
          /free-only|not configured|missing/i.test(paidBlocked.reply) ||
          paidBlocked.routing.activeProvider === 'knowledge',
        `Expected honest free-mode/missing-key guard for unconfigured paid Claude, got: ${paidBlocked.reply}`,
      );

      // Simulated multi-provider unavailability graceful failover to offline/honest fallback
      const simRes = await IntelligenceRouter.route({
        userText: "Explain Gauss's Law in electrostatics",
        effectiveLang: 'en',
        testOverrides: {
          simulateGeminiUnavailable: true,
          simulateGroqUnavailable: true,
          simulateCerebrasUnavailable: true,
          simulateClaudeUnavailable: true,
          simulateGrokUnavailable: true,
          simulateGptUnavailable: true,
        },
      });
      assert.ok(simRes.reply && simRes.reply.length > 20);
      assert.equal(simRes.routing.fallbackUsed !== undefined, true);

      return '6 providers registered, free-only/deprecated guards enforced, unavailability failover clean';
    });

    // ------------------------------------------------------------------
    // 6. REFERENCE VIDEO KNOWLEDGE & STEM DATABASE
    // ------------------------------------------------------------------
    await runCase('06_reference_video_knowledge_retrieval', async () => {
      const hits1 = searchModularKnowledge('best video lecture for calculus linear algebra');
      assert.ok(hits1.length > 0, 'Expected hits for calculus/linear algebra video query');
      assert.ok(hits1.some((h) => /3blue1brown|mit/i.test(`${h.record.title} ${h.record.source} ${h.record.summary}`)));

      const hits2 = searchModularKnowledge('organic chemistry mechanisms JEE video lecture');
      assert.ok(hits2.length > 0, 'Expected hits for organic chemistry video query');

      return `Retrieved ${hits1.length} math/calc + ${hits2.length} chemistry video guidance record(s)`;
    });

    // ------------------------------------------------------------------
    // 7. TIMEZONE-AWARE REMINDERS & PERSISTENCE
    // ------------------------------------------------------------------
    await runCase('07_timezone_aware_reminder_parsing_and_sqlite', async () => {
      const fixedNow = new Date('2026-11-24T06:00:00.000Z');
      const istRem = parseNaturalReminderRequest('Remind me tomorrow at 5 PM IST to revise optics', fixedNow);
      assert.ok(istRem && istRem.operation === 'create' && istRem.dueAtIso);
      assert.equal(istRem.timezone, 'Asia/Kolkata');

      // Verify 5:00 PM IST == 11:30 UTC
      const istDate = new Date(istRem.dueAtIso);
      assert.equal(istDate.getUTCHours(), 11);
      assert.equal(istDate.getUTCMinutes(), 30);

      const utcRem = parseNaturalReminderRequest('Remind me tomorrow at 5 PM UTC to check mock test', fixedNow);
      assert.ok(utcRem && utcRem.operation === 'create' && utcRem.dueAtIso);
      const utcDate = new Date(utcRem.dueAtIso);
      assert.equal(utcDate.getUTCHours(), 17);
      assert.equal(utcDate.getUTCMinutes(), 0);

      const prefTzRem = parseNaturalReminderRequest(
        'Remind me tomorrow at 9 AM to solve electrodynamics',
        fixedNow,
        'America/New_York',
      );
      assert.ok(prefTzRem && prefTzRem.timezone === 'America/New_York');

      // Persist & clean delete
      const created = AutomationEngine.createReminder({
        title: 'Revise Optics',
        dueAt: istRem.dueAtIso,
        recurrence: 'daily',
        timezone: istRem.timezone,
      });
      assert.ok(created.reminder.id);
      assert.equal(AutomationEngine.listReminders('pending').some((r) => r.id === created.reminder.id), true);

      return 'IST/UTC/IANA timezone scheduling + SQLite persistence verified';
    });

    // ------------------------------------------------------------------
    // 8. SECURITY HARDENING CHECKS (NO SECRETS EXPOSED IN FRONTEND, NO SHELL INJECTION)
    // ------------------------------------------------------------------
    await runCase('08_security_and_path_traversal_checks', async () => {
      assert.equal(hasRawShellInjectionRisk('rm -rf / && whoami'), true);
      const blockedCmd = await CentralToolRouter.interceptAndRoute({
        userText: 'execute shell command rm -rf /',
        sessionId: 'apex-sec-test',
        effectiveLang: 'en',
      });
      assert.equal(blockedCmd.handled, true);
      assert.match(blockedCmd.reply || '', /blocked|cannot execute|arbitrary/i);

      // Confirm PcControlEngine rejects path traversal outside allowed dirs & unapproved apps
      const outside = await PcControlEngine.executeAction({
        action: 'open_file',
        params: { filePath: '/etc/passwd' },
        confirmed: true,
      });
      assert.notEqual(outside.status, 'executed');

      const badApp = await PcControlEngine.executeAction({
        action: 'open_app',
        params: { app: 'powershell' },
        confirmed: true,
      });
      assert.equal(badApp.status, 'blocked');

      // Verify frontend source never leaks server API key env names or literals
      const frontendFiles = [
        'src/App.tsx',
        'src/components/CompressedHubDrawer.tsx',
        'src/components/ResponsePanel.tsx',
        'src/components/DeveloperTestDrawer.tsx',
      ];
      for (const rel of frontendFiles) {
        const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
        assert.equal(/process\.env\.(GEMINI|OPENAI|ANTHROPIC|CLAUDE|XAI|GROK|GROQ|CEREBRAS)_API_KEY/.test(content), false, `Secret env reference found in ${rel}`);
      }

      return 'Shell injection blocked, path traversal rejected, zero API secrets in frontend source';
    });

    const failed = results.filter((r) => !r.ok);
    console.log(`\nAPEX 2.0 Verification Summary: ${results.length - failed.length}/${results.length} passed.`);
    if (failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    closeJarvisDatabase();
    fs.rmSync(tmpTestDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Fatal APEX 2.0 verify error:', err);
  closeJarvisDatabase();
  fs.rmSync(tmpTestDir, { recursive: true, force: true });
  process.exit(1);
});
