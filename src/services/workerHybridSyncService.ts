/**
 * JEE JARVIS 2.0 — Cloudflare Worker (D1 + WebCrypto) Hybrid Auth, Devices, Notifications & Sync
 *
 * Pure Web Standards implementation (no node:* imports) using WebCrypto PBKDF2-HMAC-SHA256,
 * SHA-256 session token hashes, HttpOnly / Bearer tokens, and D1 persistence.
 */

import { buildSetCookieHeader, parseCookies } from './googleOAuthEdgeService';
import type { ClientPlatformType, SyncEntityType } from '../types';

export interface HybridWorkerEnv {
  DB?: {
    prepare(sql: string): {
      bind(...values: any[]): {
        first<T = any>(): Promise<T | null>;
        all<T = any>(): Promise<{ results: T[] }>;
        run(): Promise<{ success?: boolean; meta?: { changes?: number; last_row_id?: number } }>;
      };
    };
  };
}

let schemaBootstrapped = false;

function jsonResp(data: unknown, status = 200, extraHeaders: Record<string, string | string[]> = {}): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else {
      headers.set(k, v);
    }
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(new Uint8Array(digest));
}

async function hashPasswordWebCrypto(password: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMat = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const saltBytes = fromHex(saltHex);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes as BufferSource, iterations: 100_000, hash: 'SHA-256' },
    keyMat,
    256
  );
  return toHex(new Uint8Array(bits));
}

function randomToken(prefix: string, bytesLen = 24): string {
  const bytes = new Uint8Array(bytesLen);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64u = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${prefix}${b64u}`;
}

export async function ensureHybridTables(db: NonNullable<HybridWorkerEnv['DB']>): Promise<void> {
  if (schemaBootstrapped) return;
  const statements = [
    `CREATE TABLE IF NOT EXISTS jarvis_accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS jarvis_auth_sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, email TEXT NOT NULL, display_name TEXT NOT NULL, device_id TEXT, expires_at TEXT NOT NULL, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS user_account_preferences (user_id TEXT NOT NULL, pref_key TEXT NOT NULL, pref_value_json TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, pref_key))`,
    `CREATE TABLE IF NOT EXISTS notification_preferences (user_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, desktop_native INTEGER NOT NULL DEFAULT 1, push_enabled INTEGER NOT NULL DEFAULT 0, reminders_enabled INTEGER NOT NULL DEFAULT 1, sync_alerts_enabled INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS device_registrations (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, device_name TEXT NOT NULL, platform TEXT NOT NULL, user_agent TEXT, push_subscription_json TEXT, last_sync_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS sync_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}', client_mutation_id TEXT, origin_device_id TEXT, updated_at TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS user_adaptive_profiles (user_id TEXT PRIMARY KEY, preferred_lang TEXT NOT NULL DEFAULT 'en', technical_level TEXT NOT NULL DEFAULT 'intermediate', preferred_length TEXT NOT NULL DEFAULT 'normal', explanation_style TEXT NOT NULL DEFAULT 'balanced', common_subjects_json TEXT NOT NULL DEFAULT '[]', coding_preferences_json TEXT NOT NULL DEFAULT '[]', signal_count INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)`,
  ];
  for (const sql of statements) {
    await db.prepare(sql).bind().run();
  }
  schemaBootstrapped = true;
}

function extractWorkerAccountToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization') || '';
  const m = authHeader.match(/^Bearer\s+(jvs_[A-Za-z0-9_-]+)$/i);
  if (m?.[1]) return m[1];
  const hdrTok = request.headers.get('x-jarvis-account-token');
  if (hdrTok && hdrTok.startsWith('jvs_')) return hdrTok.trim();
  const cookies = parseCookies(request.headers.get('cookie'));
  const cookieTok = cookies['__Host-jeejarvis_acct'] || cookies['jeejarvis_acct'];
  if (cookieTok && cookieTok.startsWith('jvs_')) return cookieTok;
  return null;
}

export async function resolveWorkerSession(
  request: Request,
  env: HybridWorkerEnv
): Promise<{ accountId: string; email: string; displayName: string; deviceId: string | null; rawToken: string } | null> {
  const rawToken = extractWorkerAccountToken(request);
  if (!rawToken || !env.DB) return null;
  await ensureHybridTables(env.DB);
  const tokenHash = await sha256Hex(rawToken);
  const row = await env.DB
    .prepare('SELECT * FROM jarvis_auth_sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .first<any>();
  if (!row) return null;
  if (Date.parse(String(row.expires_at)) <= Date.now()) {
    await env.DB.prepare('DELETE FROM jarvis_auth_sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  return {
    accountId: String(row.account_id),
    email: String(row.email),
    displayName: String(row.display_name),
    deviceId: row.device_id ? String(row.device_id) : null,
    rawToken,
  };
}

export async function handleWorkerHybridRoutes(
  request: Request,
  url: URL,
  env: HybridWorkerEnv,
  isHttps: boolean
): Promise<Response | null> {
  const path = url.pathname;
  const isHybridRoute =
    path.startsWith('/api/account/') ||
    path === '/api/devices' ||
    path.startsWith('/api/devices/') ||
    path === '/api/notifications/preferences' ||
    path.startsWith('/api/sync/');

  if (!isHybridRoute) return null;

  const cookieName = isHttps ? '__Host-jeejarvis_acct' : 'jeejarvis_acct';

  if (path === '/api/account/register' && request.method === 'POST') {
    if (!env.DB) {
      return jsonResp({ ok: false, error: 'Cloudflare D1 binding (DB) is required for accounts.' }, 503);
    }
    await ensureHybridTables(env.DB);
    const body: any = await request.json().catch(() => ({}));
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResp({ ok: false, error: 'Please provide a valid email address.' }, 400);
    }
    if (password.length < 8 || password.length > 256) {
      return jsonResp({ ok: false, error: 'Password must be between 8 and 256 characters.' }, 400);
    }
    const existing = await env.DB.prepare('SELECT id FROM jarvis_accounts WHERE email = ?').bind(email).first<any>();
    if (existing) {
      return jsonResp({ ok: false, error: 'An account with this email already exists.' }, 409);
    }

    const id = `acct_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
    const saltBytes = new Uint8Array(16);
    crypto.getRandomValues(saltBytes);
    const saltHex = toHex(saltBytes);
    const passwordHash = await hashPasswordWebCrypto(password, saltHex);
    const displayName = String(body?.displayName || '').trim().slice(0, 80) || email.split('@')[0].slice(0, 40) || 'JEE JARVIS User';
    const nowIso = new Date().toISOString();

    await env.DB
      .prepare('INSERT INTO jarvis_accounts (id, email, display_name, password_hash, password_salt, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, email, displayName, passwordHash, saltHex, nowIso, nowIso)
      .run();

    await env.DB
      .prepare('INSERT OR IGNORE INTO notification_preferences (user_id, enabled, desktop_native, push_enabled, reminders_enabled, sync_alerts_enabled, updated_at) VALUES (?, 1, 1, 0, 1, 0, ?)')
      .bind(id, nowIso)
      .run();

    const rawToken = randomToken('jvs_', 32);
    const tokenHash = await sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await env.DB
      .prepare('INSERT INTO jarvis_auth_sessions (token_hash, account_id, email, display_name, device_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(tokenHash, id, email, displayName, body?.deviceId ? String(body.deviceId).slice(0, 80) : null, expiresAt, nowIso, nowIso)
      .run();

    const cookie = buildSetCookieHeader(cookieName, rawToken, { isHttps, maxAgeSeconds: 30 * 24 * 60 * 60 });
    return jsonResp(
      {
        ok: true,
        account: { id, email, displayName, createdAt: nowIso, updatedAt: nowIso },
        token: rawToken,
        expiresAt,
      },
      201,
      { 'Set-Cookie': cookie }
    );
  }

  if (path === '/api/account/login' && request.method === 'POST') {
    if (!env.DB) {
      return jsonResp({ ok: false, error: 'Cloudflare D1 binding (DB) is required for accounts.' }, 503);
    }
    await ensureHybridTables(env.DB);
    const body: any = await request.json().catch(() => ({}));
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const row = email ? await env.DB.prepare('SELECT * FROM jarvis_accounts WHERE email = ?').bind(email).first<any>() : null;
    if (!row) {
      return jsonResp({ ok: false, error: 'Invalid email or password.' }, 401);
    }
    const computed = await hashPasswordWebCrypto(password, String(row.password_salt));
    if (!constantTimeEqualHex(computed, String(row.password_hash))) {
      return jsonResp({ ok: false, error: 'Invalid email or password.' }, 401);
    }

    const rawToken = randomToken('jvs_', 32);
    const tokenHash = await sha256Hex(rawToken);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await env.DB
      .prepare('INSERT INTO jarvis_auth_sessions (token_hash, account_id, email, display_name, device_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(tokenHash, String(row.id), String(row.email), String(row.display_name), body?.deviceId ? String(body.deviceId).slice(0, 80) : null, expiresAt, nowIso, nowIso)
      .run();

    const cookie = buildSetCookieHeader(cookieName, rawToken, { isHttps, maxAgeSeconds: 30 * 24 * 60 * 60 });
    return jsonResp(
      {
        ok: true,
        account: {
          id: String(row.id),
          email: String(row.email),
          displayName: String(row.display_name),
          createdAt: String(row.created_at),
          updatedAt: String(row.updated_at),
        },
        token: rawToken,
        expiresAt,
      },
      200,
      { 'Set-Cookie': cookie }
    );
  }

  if (path === '/api/account/logout' && request.method === 'POST') {
    const rawToken = extractWorkerAccountToken(request);
    if (rawToken && env.DB) {
      await ensureHybridTables(env.DB);
      await env.DB.prepare('DELETE FROM jarvis_auth_sessions WHERE token_hash = ?').bind(await sha256Hex(rawToken)).run();
    }
    return jsonResp(
      { ok: true },
      200,
      {
        'Set-Cookie': [
          buildSetCookieHeader('__Host-jeejarvis_acct', '', { isHttps: true, maxAgeSeconds: 0 }),
          buildSetCookieHeader('jeejarvis_acct', '', { isHttps, maxAgeSeconds: 0 }),
        ],
      }
    );
  }

  // All remaining hybrid endpoints require an authenticated session
  const session = await resolveWorkerSession(request, env);
  if (!session) {
    return jsonResp({ ok: false, error: 'Authentication required.' }, 401);
  }
  const db = env.DB!;

  if (path === '/api/account/me' && request.method === 'GET') {
    const profile = await db
      .prepare('SELECT id, email, display_name, created_at, updated_at FROM jarvis_accounts WHERE id = ?')
      .bind(session.accountId)
      .first<any>();
    if (!profile) return jsonResp({ ok: false, error: 'Account not found.' }, 401);
    const devs = await db
      .prepare('SELECT * FROM device_registrations WHERE user_id = ? ORDER BY last_sync_at DESC LIMIT 50')
      .bind(session.accountId)
      .all<any>();
    const notif = await db
      .prepare('SELECT * FROM notification_preferences WHERE user_id = ?')
      .bind(session.accountId)
      .first<any>();
    const seqRow = await db.prepare('SELECT MAX(seq) as max_seq FROM sync_events WHERE user_id = ?').bind(session.accountId).first<any>();
    return jsonResp({
      ok: true,
      account: {
        id: String(profile.id),
        email: String(profile.email),
        displayName: String(profile.display_name),
        createdAt: String(profile.created_at),
        updatedAt: String(profile.updated_at),
      },
      devices: (devs.results || []).map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        deviceName: String(r.device_name),
        platform: String(r.platform) as ClientPlatformType,
        userAgent: r.user_agent ? String(r.user_agent) : null,
        hasPushSubscription: Boolean(r.push_subscription_json),
        lastSyncAt: String(r.last_sync_at),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      })),
      notificationPreferences: notif
        ? {
            userId: session.accountId,
            enabled: Boolean(notif.enabled),
            desktopNative: Boolean(notif.desktop_native),
            pushEnabled: Boolean(notif.push_enabled),
            remindersEnabled: Boolean(notif.reminders_enabled),
            syncAlertsEnabled: Boolean(notif.sync_alerts_enabled),
            updatedAt: String(notif.updated_at),
          }
        : {
            userId: session.accountId,
            enabled: true,
            desktopNative: true,
            pushEnabled: false,
            remindersEnabled: true,
            syncAlertsEnabled: false,
            updatedAt: new Date().toISOString(),
          },
      latestSyncSeq: Number(seqRow?.max_seq ?? 0),
    });
  }

  if (path === '/api/devices' && request.method === 'GET') {
    const devs = await db
      .prepare('SELECT * FROM device_registrations WHERE user_id = ? ORDER BY last_sync_at DESC LIMIT 50')
      .bind(session.accountId)
      .all<any>();
    return jsonResp({ ok: true, devices: devs.results || [] });
  }

  if (path === '/api/devices' && request.method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const id = String(body?.deviceId || `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`).slice(0, 80);
    const nowIso = new Date().toISOString();
    const deviceName = String(body?.deviceName || 'Device').trim().slice(0, 80) || 'Device';
    const platform = String(body?.platform || 'web').slice(0, 32);
    await db
      .prepare(
        `INSERT INTO device_registrations (id, user_id, device_name, platform, user_agent, push_subscription_json, last_sync_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           device_name = excluded.device_name,
           platform = excluded.platform,
           last_sync_at = excluded.last_sync_at,
           updated_at = excluded.updated_at
         WHERE device_registrations.user_id = excluded.user_id`
      )
      .bind(id, session.accountId, deviceName, platform, request.headers.get('user-agent') || null, body?.pushSubscription ? JSON.stringify(body.pushSubscription) : null, nowIso, nowIso, nowIso)
      .run();
    const devs = await db
      .prepare('SELECT * FROM device_registrations WHERE user_id = ? ORDER BY last_sync_at DESC LIMIT 50')
      .bind(session.accountId)
      .all<any>();
    return jsonResp({ ok: true, devices: devs.results || [] });
  }

  if (path.startsWith('/api/devices/') && request.method === 'DELETE') {
    const deviceId = decodeURIComponent(path.slice('/api/devices/'.length)).trim();
    const res = await db.prepare('DELETE FROM device_registrations WHERE id = ? AND user_id = ?').bind(deviceId, session.accountId).run();
    const deleted = Number(res.meta?.changes ?? 0) > 0;
    if (!deleted) return jsonResp({ ok: false, error: 'Device not found for this account.' }, 404);
    return jsonResp({ ok: true, id: deviceId });
  }

  if (path === '/api/notifications/preferences' && request.method === 'GET') {
    const row = await db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').bind(session.accountId).first<any>();
    return jsonResp({
      ok: true,
      preferences: row
        ? {
            userId: session.accountId,
            enabled: Boolean(row.enabled),
            desktopNative: Boolean(row.desktop_native),
            pushEnabled: Boolean(row.push_enabled),
            remindersEnabled: Boolean(row.reminders_enabled),
            syncAlertsEnabled: Boolean(row.sync_alerts_enabled),
            updatedAt: String(row.updated_at),
          }
        : {
            userId: session.accountId,
            enabled: true,
            desktopNative: true,
            pushEnabled: false,
            remindersEnabled: true,
            syncAlertsEnabled: false,
            updatedAt: new Date().toISOString(),
          },
    });
  }

  if (path === '/api/notifications/preferences' && request.method === 'PUT') {
    const body: any = await request.json().catch(() => ({}));
    const nowIso = new Date().toISOString();
    const cur = await db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').bind(session.accountId).first<any>();
    const next = {
      userId: session.accountId,
      enabled: body?.enabled !== undefined ? Boolean(body.enabled) : cur ? Boolean(cur.enabled) : true,
      desktopNative: body?.desktopNative !== undefined ? Boolean(body.desktopNative) : cur ? Boolean(cur.desktop_native) : true,
      pushEnabled: body?.pushEnabled !== undefined ? Boolean(body.pushEnabled) : cur ? Boolean(cur.push_enabled) : false,
      remindersEnabled: body?.remindersEnabled !== undefined ? Boolean(body.remindersEnabled) : cur ? Boolean(cur.reminders_enabled) : true,
      syncAlertsEnabled: body?.syncAlertsEnabled !== undefined ? Boolean(body.syncAlertsEnabled) : cur ? Boolean(cur.sync_alerts_enabled) : false,
      updatedAt: nowIso,
    };
    await db
      .prepare(
        `INSERT INTO notification_preferences (user_id, enabled, desktop_native, push_enabled, reminders_enabled, sync_alerts_enabled, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           enabled = excluded.enabled,
           desktop_native = excluded.desktop_native,
           push_enabled = excluded.push_enabled,
           reminders_enabled = excluded.reminders_enabled,
           sync_alerts_enabled = excluded.sync_alerts_enabled,
           updated_at = excluded.updated_at`
      )
      .bind(session.accountId, next.enabled ? 1 : 0, next.desktopNative ? 1 : 0, next.pushEnabled ? 1 : 0, next.remindersEnabled ? 1 : 0, next.syncAlertsEnabled ? 1 : 0, nowIso)
      .run();
    return jsonResp({ ok: true, preferences: next });
  }

  if (path === '/api/sync/events' && request.method === 'GET') {
    const sinceSeq = Math.max(0, Number(url.searchParams.get('sinceSeq') || 0) || 0);
    const limit = Math.max(1, Math.min(300, Number(url.searchParams.get('limit') || 100) || 100));
    const rows = await db
      .prepare('SELECT * FROM sync_events WHERE user_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?')
      .bind(session.accountId, sinceSeq, limit)
      .all<any>();
    const seqRow = await db.prepare('SELECT MAX(seq) as max_seq FROM sync_events WHERE user_id = ?').bind(session.accountId).first<any>();
    return jsonResp({
      ok: true,
      userId: session.accountId,
      sinceSeq,
      latestSeq: Number(seqRow?.max_seq ?? 0),
      events: (rows.results || []).map((r) => ({
        seq: Number(r.seq),
        eventId: String(r.event_id),
        userId: String(r.user_id),
        entityType: String(r.entity_type),
        entityId: String(r.entity_id),
        action: r.action === 'delete' ? 'delete' : 'upsert',
        payload: JSON.parse(String(r.payload_json || '{}')),
        clientMutationId: r.client_mutation_id ? String(r.client_mutation_id) : null,
        originDeviceId: r.origin_device_id ? String(r.origin_device_id) : null,
        updatedAt: String(r.updated_at),
        createdAt: String(r.created_at),
      })),
    });
  }

  if (path === '/api/sync/push' && request.method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const validEntities: SyncEntityType[] = ['conversation', 'message', 'memory', 'reminder', 'task', 'preferences'];
    const rawMutations = Array.isArray(body?.mutations) ? body.mutations.slice(0, 50) : [body];
    const originDeviceId = body?.originDeviceId ? String(body.originDeviceId).slice(0, 80) : request.headers.get('x-jarvis-device-id');
    const results = [];
    for (const m of rawMutations) {
      if (!m || !validEntities.includes(m.entityType) || !m.entityId) continue;
      const clientMutId = m.clientMutationId ? String(m.clientMutationId).slice(0, 96) : null;
      if (clientMutId) {
        const existing = await db
          .prepare('SELECT * FROM sync_events WHERE user_id = ? AND client_mutation_id = ?')
          .bind(session.accountId, clientMutId)
          .first<any>();
        if (existing) {
          results.push({ applied: false, deduplicated: true, conflict: false, syncEvent: { seq: Number(existing.seq), eventId: String(existing.event_id) } });
          continue;
        }
      }
      const eventId = `sev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      const nowIso = new Date().toISOString();
      await db
        .prepare('INSERT INTO sync_events (event_id, user_id, entity_type, entity_id, action, payload_json, client_mutation_id, origin_device_id, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(
          eventId,
          session.accountId,
          m.entityType,
          String(m.entityId).slice(0, 120),
          m.action === 'delete' ? 'delete' : 'upsert',
          JSON.stringify(m.payload && typeof m.payload === 'object' ? m.payload : {}),
          clientMutId,
          originDeviceId,
          typeof m.updatedAt === 'string' ? m.updatedAt : nowIso,
          nowIso
        )
        .run();
      const inserted = await db.prepare('SELECT * FROM sync_events WHERE event_id = ?').bind(eventId).first<any>();
      results.push({
        applied: true,
        deduplicated: false,
        conflict: false,
        syncEvent: inserted
          ? {
              seq: Number(inserted.seq),
              eventId: String(inserted.event_id),
              userId: String(inserted.user_id),
              entityType: String(inserted.entity_type),
              entityId: String(inserted.entity_id),
              action: inserted.action,
              payload: JSON.parse(String(inserted.payload_json || '{}')),
              clientMutationId: inserted.client_mutation_id,
              originDeviceId: inserted.origin_device_id,
              updatedAt: String(inserted.updated_at),
              createdAt: String(inserted.created_at),
            }
          : null,
      });
    }
    const seqRow = await db.prepare('SELECT MAX(seq) as max_seq FROM sync_events WHERE user_id = ?').bind(session.accountId).first<any>();
    return jsonResp({ ok: true, results, latestSeq: Number(seqRow?.max_seq ?? 0) });
  }

  if (path === '/api/sync/stream' && request.method === 'GET') {
    const sinceSeq = Math.max(0, Number(url.searchParams.get('sinceSeq') || 0) || 0);
    const rows = await db
      .prepare('SELECT * FROM sync_events WHERE user_id = ? AND seq > ? ORDER BY seq ASC LIMIT 100')
      .bind(session.accountId, sinceSeq)
      .all<any>();
    const chunks = [
      `event: connected\ndata: ${JSON.stringify({ type: 'connected', accountId: session.accountId })}\n\n`,
      ...(rows.results || []).map((r) => `event: sync_event\ndata: ${JSON.stringify({ type: 'sync_event', event: r })}\n\n`),
    ].join('');
    return new Response(chunks, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
      },
    });
  }

  return jsonResp({ ok: false, error: 'Hybrid endpoint method not supported.' }, 405);
}
