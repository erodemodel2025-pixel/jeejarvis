import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

// Configure isolated temporary SQLite database BEFORE importing singleton consumers
const tmpTestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis2-verify-'));
const tmpDbPath = path.join(tmpTestDir, 'jarvis-verify.db');
const tmpWorkspaceRoot = path.join(tmpTestDir, 'workspace');
fs.mkdirSync(tmpWorkspaceRoot, { recursive: true });
process.env.JARVIS_DB_PATH = tmpDbPath;
process.env.JARVIS_ALLOWED_DIRS = tmpWorkspaceRoot;

import { closeJarvisDatabase, getJarvisDatabase } from '../src/db/jarvisDatabase';
import { buildMasterSystemPrompt } from '../src/intelligence/masterSystemPrompt';
import { CREATOR_IDENTITY } from '../src/intelligence/creatorIdentity';
import { PcControlEngine } from '../src/pcControl/pcControlEngine';
import { ResearchManager } from '../src/managers/researchManager';
import { VisionManager } from '../src/managers/visionManager';
import { classifyVisionTask } from '../src/vision/ocrEngine';
import { AutomationEngine, parseNaturalReminderRequest } from '../src/automation/automationEngine';
import { CentralToolRouter } from '../src/managers/centralToolRouter';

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

/**
 * Builds a minimal valid uncompressed/deflate ZIP archive representing a .docx file
 * containing word/document.xml so searchLocalFiles DOCX XML extraction is genuinely tested.
 */
function buildSyntheticDocxBuffer(paragraphText: string): Buffer {
  const xml = `<?xml version="1.0" encoding="UTF-8"?><w:document><w:body><w:p><w:r><w:t>${paragraphText}</w:t></w:r></w:p></w:body></w:document>`;
  const fileName = Buffer.from('word/document.xml', 'utf8');
  const payload = zlib.deflateRawSync(Buffer.from(xml, 'utf8'));

  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0); // PK\x03\x04
  header.writeUInt16LE(20, 4); // version needed
  header.writeUInt16LE(0, 6); // flags
  header.writeUInt16LE(8, 8); // deflate compression method
  header.writeUInt32LE(payload.length, 18); // compressed size
  header.writeUInt32LE(Buffer.byteLength(xml), 22); // uncompressed size
  header.writeUInt16LE(fileName.length, 26); // filename length
  header.writeUInt16LE(0, 28); // extra length

  return Buffer.concat([header, fileName, payload]);
}

async function main() {
  try {
    // ------------------------------------------------------------------
    // CREATOR IDENTITY ACCEPTANCE TESTS (SHARAN V | 11-A1)
    // ------------------------------------------------------------------
    await runCase('01_creator_identity_all_prompts', async () => {
      const prompts = [
        'Who created you?',
        'Who developed JEE JARVIS?',
        'Who is behind this project?',
        'Tell me about your developer',
        'What class is your creator in?',
        'Who built this website?',
        "Can you tell me your creator's name?",
      ];

      for (const q of prompts) {
        const out = await CentralToolRouter.interceptAndRoute({
          userText: q,
          sessionId: 'verify-creator',
          effectiveLang: 'en',
        });
        assert.equal(out.handled, true, `Expected creator query "${q}" to be handled deterministically`);
        assert.ok(out.reply && out.reply.includes('SHARAN V'), `Reply missing SHARAN V for "${q}": ${out.reply}`);
        assert.ok(out.reply.includes('11-A1'), `Reply missing 11-A1 for "${q}": ${out.reply}`);
        assert.doesNotMatch(
          out.reply,
          /SHARAN V\s+(?:created|developed|built)\s+(?:Gemini|GPT|OpenAI|Claude)/i,
          `Must not claim SHARAN V built third-party foundation models in "${q}"`
        );
      }
      const sysPrompt = buildMasterSystemPrompt({ questionDomain: 'general_knowledge' });
      assert.match(sysPrompt, /SHARAN V/);
      assert.match(sysPrompt, /11-A1/);

      const chatGptCheck = await CentralToolRouter.interceptAndRoute({
        userText: 'Are you ChatGPT?',
        sessionId: 'verify-creator',
        effectiveLang: 'en',
      });
      assert.equal(chatGptCheck.handled, true);
      assert.ok(chatGptCheck.reply?.includes('SHARAN V'));
      assert.ok(chatGptCheck.reply?.includes('11-A1'));

      const tamilCheck = await CentralToolRouter.interceptAndRoute({
        userText: 'Unnai yaar create panna?',
        sessionId: 'verify-creator',
        effectiveLang: 'tanglish',
      });
      assert.equal(tamilCheck.handled, true);
      assert.ok(tamilCheck.reply?.includes('SHARAN V'));

      assert.equal(CREATOR_IDENTITY.creatorName, 'SHARAN V');
      assert.equal(CREATOR_IDENTITY.creatorClass, '11-A1');
      assert.equal(CREATOR_IDENTITY.footerCredit, 'Web Developed by SHARAN V | 11-A1');

      return 'Verified 7 creator prompts + ChatGPT distinction + Tanglish + MasterSystemPrompt SHARAN V | 11-A1 rules';
    });

    // ------------------------------------------------------------------
    // MODULE 1: PC CONTROL ENGINE (ALLOWLIST, INJECTION, SEARCH, CONFIRM)
    // ------------------------------------------------------------------
    await runCase('02_pc_control_allowlist_and_injection_defense', async () => {
      assert.ok(PcControlEngine.resolveApprovedApp('chrome'), 'chrome must be allowlisted');
      assert.equal(PcControlEngine.resolveApprovedApp('powershell'), null, 'powershell must NOT be allowlisted');

      const blockedApp = await PcControlEngine.executeAction({
        action: 'open_app',
        params: { app: 'powershell' },
        sessionId: 'verify-pc',
        confirmed: true,
      });
      assert.equal(blockedApp.status, 'blocked');

      const blockedInjection = await PcControlEngine.executeAction({
        action: 'open_app',
        params: { app: 'chrome; rm -rf /' },
        sessionId: 'verify-pc',
      });
      assert.equal(blockedInjection.status, 'blocked');

      const routerInjection = await CentralToolRouter.interceptAndRoute({
        userText: 'run bash rm -rf /',
        sessionId: 'verify-pc',
        effectiveLang: 'en',
      });
      assert.equal(routerInjection.handled, true);
      assert.equal(routerInjection.toolTraces?.[0]?.status, 'blocked');

      return 'Allowlist enforced (chrome approved, powershell blocked); raw shell injection blocked & audited';
    });

    await runCase('03_pc_control_confined_file_search_and_formats', () => {
      const txtFile = path.join(tmpWorkspaceRoot, 'physics_notes.txt');
      const mdFile = path.join(tmpWorkspaceRoot, 'formulas.md');
      const docxFile = path.join(tmpWorkspaceRoot, 'electrostatics_sheet.docx');
      fs.writeFileSync(txtFile, 'Electrostatics Gauss Law and Faraday rotation notes by SHARAN V.', 'utf8');
      fs.writeFileSync(mdFile, '# Rotational Mechanics\nTorque = I * alpha', 'utf8');
      fs.writeFileSync(docxFile, buildSyntheticDocxBuffer('Capacitor dielectric energy storage derivation'));

      // Content search inside TXT
      const txtHits = PcControlEngine.searchLocalFiles({
        query: 'gauss law',
        allowedRootsOverride: [tmpWorkspaceRoot],
      });
      assert.equal(txtHits.ok, true);
      assert.ok(txtHits.results.some((r) => r.name === 'physics_notes.txt' && r.matchReason === 'content'));

      // Content search inside synthetic DOCX XML
      const docxHits = PcControlEngine.searchLocalFiles({
        query: 'dielectric energy',
        extension: 'docx',
        allowedRootsOverride: [tmpWorkspaceRoot],
      });
      assert.equal(docxHits.ok, true);
      assert.ok(docxHits.results.some((r) => r.name === 'electrostatics_sheet.docx' && r.matchReason === 'content'));

      // Blocked path traversal / sensitive .env rejection
      const blockedDelete = PcControlEngine.executeAction({
        action: 'delete_file',
        params: { filePath: path.resolve(tmpWorkspaceRoot, '../../.env') },
        confirmed: true,
        allowedRootsOverride: [tmpWorkspaceRoot],
      });
      return blockedDelete.then((delRes) => {
        assert.equal(delRes.status, 'blocked');
        const logs = getJarvisDatabase().listPcActionAuditLogs(20);
        assert.ok(logs.length >= 2, 'Expected PC control audit logs persisted in SQLite');
        return `Searched TXT + DOCX XML cleanly; traversal ../../.env blocked; ${logs.length} audit log entries written`;
      });
    });

    await runCase('04_pc_control_confirmation_token_lifecycle', async () => {
      const firstPass = await PcControlEngine.executeAction({
        action: 'volume_set',
        params: { level: 65 },
        sessionId: 'verify-confirm-sess',
      });
      assert.equal(firstPass.status, 'awaiting_confirmation');
      assert.ok(firstPass.pendingConfirmation?.token);

      const token = firstPass.pendingConfirmation.token;
      const resolved = await CentralToolRouter.resolvePendingConfirmation({
        token,
        sessionId: 'verify-confirm-sess',
        decision: 'approve',
      });
      assert.equal(resolved.handled, true);
      assert.equal(resolved.toolTraces?.[0]?.status, 'executed');

      // Replay with same single-use token must be blocked
      const replay = await PcControlEngine.executeAction({
        action: 'volume_set',
        params: { level: 90 },
        sessionId: 'verify-confirm-sess',
        confirmationToken: token,
      });
      assert.equal(replay.status, 'blocked');

      return `Confirmation token ${token.slice(0, 8)}... executed once and replay rejected`;
    });

    // ------------------------------------------------------------------
    // MODULE 2: LIVE RESEARCH ENGINE (5 MODES + CONFLICT DETECTION)
    // ------------------------------------------------------------------
    await runCase('05_research_modes_and_conflict_detection', async () => {
      assert.equal(ResearchManager.detectResearchMode('What is quantum entanglement?'), 'QUICK_SEARCH');
      assert.equal(ResearchManager.detectResearchMode('Do deep research on underwater robotics'), 'DEEP_RESEARCH');
      assert.equal(ResearchManager.detectResearchMode('Fact check whether Chandrayaan-3 landed in 2023'), 'FACT_CHECK');
      assert.equal(ResearchManager.detectResearchMode('Latest updates on fusion energy 2026'), 'LATEST_UPDATES');
      assert.equal(ResearchManager.detectResearchMode('Compare React vs SolidJS performance'), 'COMPARISON');

      const nowIso = new Date().toISOString();
      const conflictAnalysis = ResearchManager.analyzeClaimsAndConflicts(
        [
          {
            id: 'S1',
            category: 'Official',
            sourceName: 'Domain A',
            sourceUrl: 'https://domain-a.org/article',
            domain: 'domain-a.org',
            credibilityTier: 2,
            tierLabel: 'Tier 2',
            publicationDate: null,
            retrievalTimestamp: nowIso,
            verificationStatus: 'single_source',
            freshness: 'fresh',
            excerpt: 'The underwater autonomous vehicle prototype was commissioned in 2022 according to mission logs.',
          },
          {
            id: 'S2',
            category: 'Press',
            sourceName: 'Domain B',
            sourceUrl: 'https://domain-b.com/report',
            domain: 'domain-b.com',
            credibilityTier: 3,
            tierLabel: 'Tier 3',
            publicationDate: null,
            retrievalTimestamp: nowIso,
            verificationStatus: 'single_source',
            freshness: 'fresh',
            excerpt: 'Marine robotics engineers completed initial sea trials in 2025 off the Pacific coast.',
          },
        ],
        'underwater autonomous vehicle trial year'
      );
      assert.equal(conflictAnalysis.conflictDetected, true);
      assert.ok(conflictAnalysis.conflictNotes?.includes('domain-a.org'));
      assert.equal(conflictAnalysis.claims[0]?.consensusStatus, 'conflicting');

      const failedReport = await ResearchManager.conductResearch({
        query: 'Verify simulated failure behavior',
        mode: 'FACT_CHECK',
        simulateFailure: true,
      });
      assert.equal(failedReport.ok, false);
      assert.equal(failedReport.verificationStatus, 'unverified');

      return 'All 5 research modes detected; multi-domain year conflict flagged; honest unverified failure check passed';
    });

    // ------------------------------------------------------------------
    // MODULE 3: VISION & OCR ENGINE (CLASSIFIER, VALIDATION, AUTH, MODEL)
    // ------------------------------------------------------------------
    await runCase('06_vision_classification_validation_and_screen_guard', () => {
      assert.equal(classifyVisionTask('Extract text from this screenshot please'), 'ocr');
      assert.equal(classifyVisionTask('Explain what is in this diagram'), 'vision');
      assert.equal(classifyVisionTask('Read this error message and explain how to fix it'), 'both');

      const badMime = VisionManager.validateAndPrepareAttachment({
        data: Buffer.from('hello').toString('base64'),
        mimeType: 'application/pdf',
      });
      assert.equal(badMime.ok, false);

      const goodPng = VisionManager.validateAndPrepareAttachment({
        data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
        mimeType: 'image/png',
        captureSource: 'screen_capture',
      });
      assert.equal(goodPng.ok, true);
      if (goodPng.ok) {
        assert.equal(goodPng.prepared.captureSource, 'screen_capture');
      }

      assert.equal(VisionManager.requiresScreenCaptureAuthorization("Explain what's happening on my screen", false), true);
      assert.equal(VisionManager.requiresScreenCaptureAuthorization("Explain what's happening on my screen", true), false);

      const freeVisionModel = VisionManager.selectVisionCapableFreeModel();
      assert.ok(freeVisionModel === 'gemini-4-hydrogen' || freeVisionModel === 'gemini-3.1-flash-lite');

      return `Vision task classifier + MIME guard + screen auth guard + free vision model (${freeVisionModel}) verified`;
    });

    // ------------------------------------------------------------------
    // MODULE 4: AUTOMATION ENGINE (NL PARSE, DEDUPE, RECOVERY, WORKFLOW)
    // ------------------------------------------------------------------
    await runCase('07_automation_nl_parser_dedupe_recovery_and_workflow', async () => {
      const refNow = new Date('2026-05-01T10:00:00.000Z');
      const p1 = parseNaturalReminderRequest('Remind me to complete my project tomorrow at 5 PM', refNow);
      assert.ok(p1 && p1.operation === 'create');
      assert.match(p1.title || '', /Complete my project/i);
      assert.equal(p1.recurrence, 'none');

      const p2 = parseNaturalReminderRequest('Set reminder every Monday at 9 AM to revise electrostatics', refNow);
      assert.ok(p2 && p2.operation === 'create');
      assert.equal(p2.recurrence, 'weekly:mon');

      const p3 = parseNaturalReminderRequest('Remind me in 30 minutes to drink water', refNow);
      assert.ok(p3 && p3.operation === 'create');
      assert.equal(new Date(p3.dueAtIso!).getTime() - refNow.getTime(), 30 * 60_000);

      const pList = parseNaturalReminderRequest('Show my pending reminders', refNow);
      assert.equal(pList?.operation, 'list');

      // Deduplication check
      const dueFuture = new Date(Date.now() + 60 * 60_000).toISOString();
      const firstCreate = AutomationEngine.createReminder({ title: 'Revise Rotational Dynamics', dueAt: dueFuture });
      const secondCreate = AutomationEngine.createReminder({ title: 'Revise Rotational Dynamics', dueAt: dueFuture });
      assert.equal(firstCreate.duplicate, false);
      assert.equal(secondCreate.duplicate, true);
      assert.equal(secondCreate.reminder.id, firstCreate.reminder.id);

      // Missed-task startup recovery check
      const overdueDue = new Date(Date.now() - 5 * 60_000).toISOString();
      const missedRem = AutomationEngine.createReminder({ title: 'Missed Overdue Check', dueAt: overdueDue });
      const sweep = AutomationEngine.processDueTasksNow(true);
      assert.ok(sweep.triggered.some((t) => t.id === missedRem.reminder.id && t.status === 'missed_recovered'));
      const notifs = AutomationEngine.consumeNotifications(true);
      assert.ok(notifs.some((n) => n.reminderId === missedRem.reminder.id));

      // Safe workflow confirmation gate + approval execution
      const wfAsk = await AutomationEngine.executeWorkflow({
        workflowId: 'organize_study_files',
        sessionId: 'verify-wf',
      });
      assert.equal(wfAsk.status, 'awaiting_confirmation');
      assert.ok(wfAsk.pendingConfirmation?.token);

      const wfRun = await CentralToolRouter.resolvePendingConfirmation({
        token: wfAsk.pendingConfirmation.token,
        sessionId: 'verify-wf',
        decision: 'approve',
      });
      assert.equal(wfRun.handled, true);
      assert.equal(wfRun.toolTraces?.[0]?.status, 'executed');

      const logs = AutomationEngine.listLogs(20);
      assert.ok(logs.length >= 3);

      return `NL parser (4 cases) + dedupe + missed-task recovery + confirmed workflow (${logs.length} logs) verified`;
    });

    // ------------------------------------------------------------------
    // CENTRAL TOOL ROUTER: MULTI-STEP COMPOUND COMMANDS
    // ------------------------------------------------------------------
    await runCase('08_central_router_compound_command_and_screen_auth', async () => {
      const compound = await CentralToolRouter.interceptAndRoute({
        userText: 'Open Chrome and research the latest developments in underwater robotics',
        sessionId: 'verify-compound',
        effectiveLang: 'en',
        testOverrides: { simulateWebSearchFailure: true },
      });
      assert.equal(compound.handled, true);
      assert.ok(compound.toolTraces && compound.toolTraces.length >= 2, 'Expected at least 2 tool traces for compound command');
      assert.equal(compound.toolTraces[0].module, 'pc_control');
      assert.equal(compound.toolTraces[0].action, 'open_app');
      assert.equal(compound.toolTraces[1].module, 'research');
      assert.ok(compound.pendingConfirmation?.token, 'Expected PC control step to yield confirmation token');

      const screenAuth = await CentralToolRouter.interceptAndRoute({
        userText: "Explain what's happening on my screen",
        sessionId: 'verify-compound',
        effectiveLang: 'en',
      });
      assert.equal(screenAuth.handled, true);
      assert.equal(screenAuth.needsScreenCaptureAuthorization, true);

      return 'Compound multi-tool orchestration (PC Control + Research) & explicit screen authorization prompt verified';
    });
  } finally {
    closeJarvisDatabase();
    fs.rmSync(tmpTestDir, { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nJARVIS 2.0 + SHARAN V Summary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  closeJarvisDatabase();
  fs.rmSync(tmpTestDir, { recursive: true, force: true });
  console.error('Fatal JARVIS 2.0 verification error:', err);
  process.exit(1);
});
