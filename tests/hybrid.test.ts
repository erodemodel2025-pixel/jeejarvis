import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Isolate SQLite test DB before importing modules that open getJarvisDatabase()
const tmpHybridDbPath = path.join(os.tmpdir(), `jeejarvis-hybrid-test-${Date.now()}.sqlite`);
process.env.JARVIS_DB_PATH = tmpHybridDbPath;

import worker, { type WorkerEnv } from '../src/worker';
import { getJarvisDatabase } from '../src/db/jarvisDatabase';
import { orchestrateQuery } from '../src/intelligence/agentOrchestrator';
import { JaceEngine } from '../src/intelligence/jaceEngine';
import { WorkflowFlowEngine } from '../src/services/workflowFlowEngine';
import { KnowledgeGraphService } from '../src/services/knowledgeGraphService';
import { SystemIntelligenceService } from '../src/services/systemIntelligenceService';

const WORKER_TEST_ENV: WorkerEnv = {
  GEMINI_API_KEY: '',
  ALLOWED_ORIGINS: 'https://jeejarvis.erodemodel2025.workers.dev',
};

test('Hybrid Account Auth: createAccount, duplicate protection, password hashing, sessions & revocation', () => {
  const db = getJarvisDatabase();

  const weakRes = db.createAccount({ email: 'weak@example.com', password: '123' });
  assert.equal(weakRes.ok, false);
  if (!weakRes.ok) assert.equal(weakRes.code, 'INVALID_INPUT');

  const aliceRes = db.createAccount({
    email: 'Alice.Jarvis@example.com',
    password: 'StrongPassword#2026',
    displayName: 'Alice',
  });
  assert.equal(aliceRes.ok, true);
  assert.ok(aliceRes.ok && aliceRes.account.id.startsWith('acct_'));
  assert.equal(aliceRes.ok && aliceRes.account.email, 'alice.jarvis@example.com');

  const dupRes = db.createAccount({
    email: 'alice.jarvis@example.com',
    password: 'AnotherPassword#2026',
  });
  assert.equal(dupRes.ok, false);
  if (!dupRes.ok) assert.equal(dupRes.code, 'EMAIL_EXISTS');

  const wrongPw = db.authenticateAccount({ email: 'alice.jarvis@example.com', password: 'wrong' });
  assert.equal(wrongPw, null);

  const authed = db.authenticateAccount({
    email: 'ALICE.JARVIS@example.com',
    password: 'StrongPassword#2026',
  });
  assert.ok(authed);
  assert.equal(authed?.displayName, 'Alice');

  const sess = db.createAuthSession({
    accountId: authed!.id,
    email: authed!.email,
    displayName: authed!.displayName,
    deviceId: 'dev_alice_win',
  });
  assert.ok(sess.token.startsWith('jvs_'));

  const resolved = db.getAuthSessionByToken(sess.token);
  assert.ok(resolved);
  assert.equal(resolved?.accountId, authed!.id);
  assert.equal(resolved?.deviceId, 'dev_alice_win');

  const revoked = db.revokeAuthSession(sess.token);
  assert.equal(revoked, true);
  assert.equal(db.getAuthSessionByToken(sess.token), null);

  // Expired sessions must be rejected immediately
  const expired = db.createAuthSession({
    accountId: authed!.id,
    email: authed!.email,
    displayName: authed!.displayName,
    ttlMs: -5000,
  });
  assert.equal(db.getAuthSessionByToken(expired.token), null);
});

test('Strict user_id Isolation across accounts for conversations, memory, reminders, tasks, and preferences', () => {
  const db = getJarvisDatabase();

  const aRes = db.createAccount({ email: 'user-a@example.com', password: 'PasswordA!123', displayName: 'User A' });
  const bRes = db.createAccount({ email: 'user-b@example.com', password: 'PasswordB!123', displayName: 'User B' });
  assert.equal(aRes.ok, true);
  assert.equal(bRes.ok, true);
  if (!aRes.ok || !bRes.ok) return;

  const uidA = aRes.account.id;
  const uidB = bRes.account.id;

  // Conversations & messages (even with identical sessionId 'shared_session')
  db.ensureConversation('shared_session', uidA);
  db.appendMessage({
    conversationId: 'shared_session',
    userId: uidA,
    role: 'user',
    content: 'Secret note for User A',
  });
  assert.equal(db.getConversationMessages('shared_session', 20, uidA).length, 1);
  assert.equal(db.getConversationMessages('shared_session', 20, uidB).length, 0);

  // Memory isolation
  db.saveUserMemory('exam_target', 'JEE Advanced Rank < 500', 'study', ['jee'], uidA);
  assert.equal(db.listUserMemory(undefined, uidA).some((m) => m.factKey === 'exam_target'), true);
  assert.equal(db.listUserMemory(undefined, uidB).some((m) => m.factKey === 'exam_target'), false);

  // Reminders isolation + identical dedupe per distinct user
  const due = new Date(Date.now() + 3600_000).toISOString();
  const remA = db.createReminder({ title: 'Revise Electrostatics', dueAt: due, userId: uidA });
  const remB = db.createReminder({ title: 'Revise Electrostatics', dueAt: due, userId: uidB });
  assert.equal(remA.created, true);
  assert.equal(remB.created, true);
  assert.equal(db.listReminders('all', 20, uidA).some((r) => r.id === remB.reminder.id), false);
  assert.equal(db.deleteReminder(remA.reminder.id, uidB), false);

  // Tasks isolation & ownership guard on same task ID
  const taskA = db.upsertProductivityTask({ id: 'task_shared_id', userId: uidA, title: 'User A Private Task' });
  assert.equal(taskA.userId, uidA);
  const taskBAttempt = db.upsertProductivityTask({ id: 'task_shared_id', userId: uidB, title: 'Overwrite Attempt' });
  assert.equal(taskBAttempt.title, 'User A Private Task'); // B cannot overwrite A's row via WHERE guard
  assert.equal(db.listProductivityTasks(uidB).some((t) => t.id === 'task_shared_id'), false);

  // Preferences & personalityStyle isolation
  db.updateUserPreferences({ personalityStyle: 'technical', preferredLanguage: 'ta' }, uidA);
  db.updateUserPreferences({ personalityStyle: 'concise', preferredLanguage: 'en' }, uidB);
  assert.equal(db.getUserPreferences(uidA).personalityStyle, 'technical');
  assert.equal(db.getUserPreferences(uidB).personalityStyle, 'concise');
});

test('Hybrid Sync: idempotent clientMutationId, LWW conflict detection, and seq delta pull', () => {
  const db = getJarvisDatabase();
  const acctRes = db.createAccount({ email: 'sync-user@example.com', password: 'SyncUserPass#123' });
  assert.equal(acctRes.ok, true);
  if (!acctRes.ok) return;
  const uid = acctRes.account.id;

  const tNewer = new Date(Date.now() + 60_000).toISOString();
  const tOlder = new Date(Date.now() - 120_000).toISOString();

  const firstPush = db.applySyncMutation({
    userId: uid,
    entityType: 'memory',
    entityId: 'favorite_editor',
    action: 'upsert',
    payload: { factKey: 'favorite_editor', factValue: 'Neovim', category: 'tools' },
    clientMutationId: 'mut_idempotent_1',
    originDeviceId: 'dev_win',
    updatedAt: tNewer,
  });
  assert.equal(firstPush.applied, true);
  assert.equal(firstPush.deduplicated, false);
  assert.equal(firstPush.conflict, false);

  // Exact replay with same clientMutationId must deduplicate
  const replayPush = db.applySyncMutation({
    userId: uid,
    entityType: 'memory',
    entityId: 'favorite_editor',
    action: 'upsert',
    payload: { factKey: 'favorite_editor', factValue: 'VS Code', category: 'tools' },
    clientMutationId: 'mut_idempotent_1',
    originDeviceId: 'dev_win',
    updatedAt: tNewer,
  });
  assert.equal(replayPush.deduplicated, true);
  assert.equal(replayPush.syncEvent.seq, firstPush.syncEvent.seq);

  // Stale mutation from another device with older timestamp triggers LWW conflict without overwriting newer data
  const stalePush = db.applySyncMutation({
    userId: uid,
    entityType: 'memory',
    entityId: 'favorite_editor',
    action: 'upsert',
    payload: { factKey: 'favorite_editor', factValue: 'Notepad', category: 'tools' },
    clientMutationId: 'mut_stale_2',
    originDeviceId: 'dev_android',
    updatedAt: tOlder,
  });
  assert.equal(stalePush.conflict, true);
  assert.equal(stalePush.applied, false);
  assert.equal(
    db.listUserMemory(undefined, uid).find((m) => m.factKey === 'favorite_editor')?.factValue,
    'Neovim'
  );

  // Delta pull strictly returns events after sinceSeq
  const eventsSince0 = db.listSyncEventsSince(uid, 0, 50);
  assert.equal(eventsSince0.length, 1);
  assert.equal(db.listSyncEventsSince(uid, firstPush.syncEvent.seq, 50).length, 0);
});

test('Devices & Notification Preferences: registration, cross-user unlink protection & defaults', () => {
  const db = getJarvisDatabase();
  const u1 = db.createAccount({ email: 'dev1@example.com', password: 'PasswordDev1!' });
  const u2 = db.createAccount({ email: 'dev2@example.com', password: 'PasswordDev2!' });
  assert.equal(u1.ok && u2.ok, true);
  if (!u1.ok || !u2.ok) return;

  const dev = db.registerDevice({
    userId: u1.account.id,
    deviceId: 'dev_sharan_win11',
    deviceName: 'Sharan Windows PC',
    platform: 'tauri_windows',
  });
  assert.equal(dev.platform, 'tauri_windows');
  assert.equal(db.listDevices(u1.account.id).length, 1);
  assert.equal(db.listDevices(u2.account.id).length, 0);

  // User 2 cannot delete User 1's device
  assert.equal(db.deleteDevice(dev.id, u2.account.id), false);
  assert.equal(db.listDevices(u1.account.id).length, 1);
  assert.equal(db.deleteDevice(dev.id, u1.account.id), true);

  const notifDefaults = db.getNotificationPreferences(u1.account.id);
  assert.equal(notifDefaults.enabled, true);
  assert.equal(notifDefaults.desktopNative, true);
  const updatedNotif = db.updateNotificationPreferences(u1.account.id, {
    syncAlertsEnabled: true,
    remindersEnabled: false,
  });
  assert.equal(updatedNotif.syncAlertsEnabled, true);
  assert.equal(updatedNotif.remindersEnabled, false);
});

test('Cloudflare Worker Hybrid Auth Routes strictly reject unauthenticated callers with 401', async () => {
  const protectedPaths = [
    '/api/account/me',
    '/api/devices',
    '/api/notifications/preferences',
    '/api/sync/events?sinceSeq=0',
    '/api/sync/stream',
  ];

  for (const pathname of protectedPaths) {
    const res = await worker.fetch(
      new Request(`https://jeejarvis.erodemodel2025.workers.dev${pathname}`),
      WORKER_TEST_ENV
    );
    assert.equal(res.status, 401, `${pathname} should return 401 when unauthenticated`);
  }
});

test('Next Evolution Engines: J.A.C.E., Workflow DAG, Knowledge Graph & Digital Twin operational sanity', () => {
  const plan = orchestrateQuery({
    userText: 'Compare quicksort vs mergesort stability and build a TypeScript example',
    requestedMode: 'coding',
  });
  assert.equal(plan.intelligenceMode, 'coding');
  assert.equal(plan.agentId, 'coding');

  const suggestions = JaceEngine.evaluateProactiveOpportunities({
    sessionId: 'test_jace_sess',
    userId: 'default',
    eventType: 'periodic_check',
  });
  assert.ok(Array.isArray(suggestions));

  const dagCheck = WorkflowFlowEngine.validateDag(
    [
      { id: 'n1', type: 'trigger', label: 'Start', config: {} },
      { id: 'n2', type: 'summarize', label: 'Summarize', config: {} },
    ],
    [{ id: 'e1', from: 'n1', to: 'n2' }]
  );
  assert.equal(dagCheck.ok, true);
  assert.deepEqual(dagCheck.orderedIds, ['n1', 'n2']);

  const graphStats = KnowledgeGraphService.rebuildGraphFromSystem('default');
  assert.ok(Array.isArray(graphStats.nodes));
  assert.ok(Array.isArray(graphStats.edges));

  const twin = SystemIntelligenceService.buildDigitalTwinSnapshot({ apiRoutesCount: 55, widgetCount: 18 });
  assert.equal(twin.widgetCount, 18);
  assert.equal(twin.agentCount, 15);
  assert.equal(twin.runtime, 'node_express');
});

test('Cloudflare Worker exposes /api/capabilities (>= 1000), /api/system/performance, /api/diagnostics/recover & SSE stream', async () => {
  const capRes = await worker.fetch(
    new Request('https://jeejarvis.erodemodel2025.workers.dev/api/capabilities?limit=5&q=Gauss'),
    WORKER_TEST_ENV
  );
  assert.equal(capRes.status, 200);
  const capJson: any = await capRes.json();
  assert.equal(capJson.ok, true);
  assert.ok(capJson.stats.total >= 1000);
  assert.ok(Array.isArray(capJson.capabilities) && capJson.capabilities.length >= 1);

  const perfRes = await worker.fetch(
    new Request('https://jeejarvis.erodemodel2025.workers.dev/api/system/performance'),
    WORKER_TEST_ENV
  );
  assert.equal(perfRes.status, 200);
  const perfJson: any = await perfRes.json();
  assert.equal(perfJson.ok, true);
  assert.equal(perfJson.performance.runtime, 'cloudflare_worker');

  const recoverRes = await worker.fetch(
    new Request('https://jeejarvis.erodemodel2025.workers.dev/api/diagnostics/recover', { method: 'POST' }),
    WORKER_TEST_ENV
  );
  assert.equal(recoverRes.status, 200);
  const recoverJson: any = await recoverRes.json();
  assert.equal(recoverJson.ok, true);
  assert.equal(recoverJson.dbOk, true);

  const streamRes = await worker.fetch(
    new Request('https://jeejarvis.erodemodel2025.workers.dev/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Calculate 15 * 4 + 2' }),
    }),
    WORKER_TEST_ENV
  );
  assert.equal(streamRes.status, 200);
  assert.match(streamRes.headers.get('Content-Type') || '', /text\/event-stream/);
  const sseText = await streamRes.text();
  assert.ok(sseText.includes('"meta"'));
  assert.ok(sseText.includes('"done":true'));
});

test('Cloudflare Worker /api/tts strictly forwards selected voiceId and isolates cache across voices', async () => {
  const originalFetch = globalThis.fetch;
  const upstreamRefs: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr === 'https://api.fish.audio/v1/tts') {
      const payload = JSON.parse(String(init?.body || '{}'));
      upstreamRefs.push(payload.reference_id);
      return new Response(Buffer.from(`WORKER_MP3_${payload.reference_id}_`.repeat(20)), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const fishEnv: WorkerEnv = {
    ...WORKER_TEST_ENV,
    FISH_API_KEY: 'fish_test_worker_secret_key_123456',
    FISH_AUDIO_MODEL: 's3-pro',
  };

  try {
    // Reject default/empty voiceId with 400
    const badRes = await worker.fetch(
      new Request('https://jeejarvis.erodemodel2025.workers.dev/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Test phrase', voiceId: 'default' }),
      }),
      fishEnv
    );
    assert.equal(badRes.status, 400);

    const voiceA = '76de3cc618454f5a9bb50863db63e409';
    const voiceB = '0585ed24e8aa4074ab462a1ad78751e5';
    const text = 'Unique worker cache test phrase';

    const resA = await worker.fetch(
      new Request('https://jeejarvis.erodemodel2025.workers.dev/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceId: voiceA }),
      }),
      fishEnv
    );
    assert.equal(resA.status, 200);
    assert.equal(resA.headers.get('X-Fish-Voice-Id'), voiceA);
    assert.equal(resA.headers.get('Cache-Control'), 'no-store');
    assert.match(await resA.text(), new RegExp(`WORKER_MP3_${voiceA}`));

    const resB = await worker.fetch(
      new Request('https://jeejarvis.erodemodel2025.workers.dev/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceId: voiceB }),
      }),
      fishEnv
    );
    assert.equal(resB.status, 200);
    assert.equal(resB.headers.get('X-Fish-Voice-Id'), voiceB);
    assert.match(await resB.text(), new RegExp(`WORKER_MP3_${voiceB}`));

    assert.deepEqual(upstreamRefs, [voiceA, voiceB]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test.after(() => {
  try {
    getJarvisDatabase().close();
  } catch {
    // ignore
  }
  try {
    if (fs.existsSync(tmpHybridDbPath)) fs.unlinkSync(tmpHybridDbPath);
  } catch {
    // ignore
  }
});

