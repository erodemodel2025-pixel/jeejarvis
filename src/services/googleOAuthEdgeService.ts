/**
 * Google OAuth 2.0 + AES-256-GCM Session Token Service (Edge & Node Compatible)
 *
 * Security design:
 * - Uses official Google OAuth 2.0 Authorization Code flow with PKCE (S256) and CSRF state cookie.
 * - Keeps GOOGLE_CLIENT_SECRET strictly server-side; never exposes secrets, tokens, or codes to frontend JS.
 * - Encrypts OAuth token bundles with AES-256-GCM (Web Crypto API) before persisting in HttpOnly cookies,
 *   Cloudflare KV, or SQLite.
 * - Requests minimal scopes initially (gmail.readonly + openid/email/profile), with optional opt-in for gmail.send.
 */

export const GMAIL_READONLY_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/contacts.other.readonly',
] as const;

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send' as const;
export const GMAIL_COMPOSE_SCOPE = 'https://www.googleapis.com/auth/gmail.compose' as const;
export const GMAIL_MODIFY_SCOPE = 'https://www.googleapis.com/auth/gmail.modify' as const;
export const GMAIL_WRITE_SCOPES = [GMAIL_MODIFY_SCOPE, GMAIL_COMPOSE_SCOPE, GMAIL_SEND_SCOPE] as const;

export const CALENDAR_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly' as const;
export const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events' as const;
export const CALENDAR_SCOPES = [CALENDAR_READONLY_SCOPE, CALENDAR_EVENTS_SCOPE] as const;

export const OAUTH_STATE_COOKIE = 'jeejarvis_oauth_state';
export const GMAIL_SESSION_COOKIE_SECURE = '__Host-jeejarvis_gmail';
export const GMAIL_SESSION_COOKIE_DEV = 'jeejarvis_gmail';

export interface StoredGmailTokenBundle {
  sessionId: string;
  jarvisUserKey: string;
  email: string;
  displayName: string | null;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number; // epoch ms
  scopes: string[];
  connectedAt: number;
}

export interface GoogleOAuthConfigResult {
  configured: boolean;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  encryptionSecret: string;
  error?: string;
}

interface OAuthStatePayload {
  state: string;
  codeVerifier: string;
  jarvisUserKey: string;
  includeSend: boolean;
  includeCalendar?: boolean;
  isPopup?: boolean;
  redirectUri: string;
  createdAt: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function randomUrlSafeString(byteLen = 32): string {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return toBase64Url(buf);
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveAesKey(secret: string, purpose: string): Promise<CryptoKey> {
  const material = textEncoder.encode(`${purpose}::${secret}`);
  const digest = await crypto.subtle.digest('SHA-256', material);
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function sealEncryptedJson(payload: unknown, secret: string, purpose = 'gmail_session'): Promise<string> {
  const key = await deriveAesKey(secret, purpose);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plainBytes = textEncoder.encode(JSON.stringify(payload));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  return `v1.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(cipherBuf))}`;
}

export async function unsealEncryptedJson<T = any>(
  sealed: string,
  secret: string,
  purpose = 'gmail_session'
): Promise<T | null> {
  try {
    if (!sealed || !sealed.startsWith('v1.')) return null;
    const parts = sealed.split('.');
    if (parts.length !== 3) return null;
    const iv = fromBase64Url(parts[1]);
    const cipherBytes = fromBase64Url(parts[2]);
    if (iv.length !== 12 || cipherBytes.length < 16) return null;
    const key = await deriveAesKey(secret, purpose);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipherBytes as BufferSource
    );
    return JSON.parse(textDecoder.decode(plainBuf)) as T;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader?: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const val = pair.slice(eq + 1).trim();
    if (name) {
      try {
        out[name] = decodeURIComponent(val);
      } catch {
        out[name] = val;
      }
    }
  }
  return out;
}

export function isHttpsRequest(requestUrl: string, headers?: { get?(k: string): string | null } | Record<string, any>): boolean {
  try {
    const u = new URL(requestUrl);
    if (u.protocol === 'https:') return true;
  } catch {
    // ignore
  }
  const proto =
    typeof (headers as any)?.get === 'function'
      ? (headers as any).get('x-forwarded-proto')
      : (headers as any)?.['x-forwarded-proto'];
  return String(proto || '').toLowerCase().includes('https');
}

export function getGmailSessionCookieName(isHttps: boolean): string {
  return isHttps ? GMAIL_SESSION_COOKIE_SECURE : GMAIL_SESSION_COOKIE_DEV;
}

export function buildSetCookieHeader(
  name: string,
  value: string,
  opts: { maxAgeSeconds: number; isHttps: boolean; sameSite?: 'Lax' | 'Strict' | 'None' }
): string {
  const effectiveSameSite = opts.sameSite || (opts.isHttps ? 'None' : 'Lax');
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${effectiveSameSite}`,
    `Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`,
  ];
  if (opts.isHttps || effectiveSameSite === 'None') {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function renderOAuthPopupResultHtml(params: {
  ok: boolean;
  email?: string | null;
  error?: string | null;
  origin: string;
}): string {
  const safePayload = JSON.stringify({
    type: 'jeejarvis_gmail_oauth',
    ok: Boolean(params.ok),
    email: params.email || null,
    error: params.error || null,
    ts: Date.now(),
  }).replace(/</g, '\\u003c');
  const safeTitle = params.ok ? 'Gmail Connected' : 'Gmail Connection Error';
  const safeHeading = params.ok ? 'Gmail Connected to JEE JARVIS' : 'Could Not Connect Gmail';
  const safeBody = params.ok
    ? params.email
      ? `Connected as ${params.email.replace(/[<>&"']/g, '')}. You can close this tab and return to JEE JARVIS.`
      : 'Your Google account is connected. You can close this tab and return to JEE JARVIS.'
    : String(params.error || 'Google authentication did not complete.').replace(/[<>&"']/g, '');
  const safeBackHref = `${params.origin.replace(/["'<>]/g, '')}/?gmail_auth=${params.ok ? 'connected' : 'error'}`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle} — JEE JARVIS</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #030712; color: #e2e8f0; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .card { max-width: 440px; width: 100%; background: #091326; border: 1px solid rgba(56,189,248,0.3); border-radius: 16px; padding: 24px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    h1 { font-size: 18px; margin: 0 0 10px; color: ${params.ok ? '#67e8f9' : '#fca5a5'}; }
    p { font-size: 14px; line-height: 1.5; color: #cbd5e1; margin: 0 0 18px; }
    .btn { display: inline-block; padding: 10px 18px; border-radius: 10px; background: #0891b2; color: #fff; text-decoration: none; font-weight: 600; font-size: 13px; border: none; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeHeading}</h1>
    <p>${safeBody}</p>
    <a class="btn" href="${safeBackHref}" onclick="try{window.close();}catch(e){}">Return to JEE JARVIS</a>
  </div>
  <script>
    (function () {
      var msg = ${safePayload};
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          var ch = new BroadcastChannel('jeejarvis_gmail_oauth');
          ch.postMessage(msg);
          ch.close();
        }
      } catch (e) {}
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(msg, window.location.origin);
        }
      } catch (e) {}
      if (msg.ok) {
        setTimeout(function () { try { window.close(); } catch (e) {} }, 900);
      }
    })();
  </script>
</body>
</html>`;
}

function cleanSecret(raw?: string | null): string {
  return (raw || '').trim().replace(/^["']|["']$/g, '').trim();
}

function getHeaderValueFromAny(
  headers: { get?(k: string): string | null } | Record<string, any> | undefined,
  key: string
): string {
  if (!headers) return '';
  if (typeof (headers as any).get === 'function') {
    return String((headers as any).get(key) || '').trim();
  }
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(headers as Record<string, any>)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? String(v[0] || '') : String(v || '');
    }
  }
  return '';
}

export function resolveGoogleOAuthConfig(
  env: {
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    GOOGLE_REDIRECT_URI?: string;
    GMAIL_TOKEN_ENCRYPTION_KEY?: string;
    APP_URL?: string;
  },
  requestUrl: string,
  requestHeaders?: { get?(k: string): string | null } | Record<string, any>
): GoogleOAuthConfigResult {
  const clientId = cleanSecret(env.GOOGLE_CLIENT_ID);
  const clientSecret = cleanSecret(env.GOOGLE_CLIENT_SECRET);
  const envRedirect = cleanSecret(env.GOOGLE_REDIRECT_URI);
  const https = isHttpsRequest(requestUrl, requestHeaders);

  let redirectUri = '';
  if (envRedirect) {
    try {
      const parsed = new URL(envRedirect);
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (parsed.protocol === 'https:' || (isLocal && parsed.protocol === 'http:')) {
        redirectUri = parsed.toString().replace(/\/$/, '');
      }
    } catch {
      redirectUri = '';
    }
  }

  if (!redirectUri) {
    try {
      const reqUrl = new URL(requestUrl);
      const xfHost = getHeaderValueFromAny(requestHeaders, 'x-forwarded-host').split(',')[0].trim();
      const effectiveHost = xfHost || reqUrl.host;
      const effectiveHostname = effectiveHost.split(':')[0].toLowerCase();
      const isEffectiveLocal = effectiveHostname === 'localhost' || effectiveHostname === '127.0.0.1';
      const appUrlRaw = cleanSecret(env.APP_URL);

      if (https && !isEffectiveLocal) {
        redirectUri = `https://${effectiveHost}/api/auth/google/callback`;
      } else if (appUrlRaw && isEffectiveLocal) {
        try {
          const parsedApp = new URL(appUrlRaw);
          redirectUri = `${parsedApp.origin}/api/auth/google/callback`;
        } catch {
          redirectUri = `${reqUrl.protocol}//${effectiveHost}/api/auth/google/callback`;
        }
      } else if (isEffectiveLocal) {
        redirectUri = `${reqUrl.protocol}//${effectiveHost}/api/auth/google/callback`;
      } else if (appUrlRaw) {
        const parsedApp = new URL(appUrlRaw);
        redirectUri = `${parsedApp.origin}/api/auth/google/callback`;
      }
    } catch {
      redirectUri = '';
    }
  }

  const encryptionSecret =
    cleanSecret(env.GMAIL_TOKEN_ENCRYPTION_KEY) ||
    (clientSecret ? `jeejarvis-oauth-enc::${clientSecret}` : '');

  if (!clientId || !clientSecret) {
    return {
      configured: false,
      clientId: '',
      clientSecret: '',
      redirectUri,
      encryptionSecret,
      error: 'Google authentication is not configured yet. Please add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
    };
  }

  if (!redirectUri) {
    return {
      configured: false,
      clientId,
      clientSecret,
      redirectUri: '',
      encryptionSecret,
      error: 'Google OAuth redirect URI could not be validated safely.',
    };
  }

  return {
    configured: true,
    clientId,
    clientSecret,
    redirectUri,
    encryptionSecret,
  };
}

export async function createPkceChallenge(verifier: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', textEncoder.encode(verifier));
  return toBase64Url(new Uint8Array(hash));
}

export async function createOAuthAuthorizationRequest(params: {
  config: GoogleOAuthConfigResult;
  jarvisUserKey: string;
  includeSend?: boolean;
  includeCalendar?: boolean;
  isPopup?: boolean;
}): Promise<{ authUrl: string; stateCookieValue: string }> {
  const state = randomUrlSafeString(32);
  const codeVerifier = randomUrlSafeString(48);
  const codeChallenge = await createPkceChallenge(codeVerifier);

  const scopes: string[] = [...GMAIL_READONLY_SCOPES];
  if (params.includeSend) {
    for (const s of GMAIL_WRITE_SCOPES) {
      if (!scopes.includes(s)) scopes.push(s);
    }
  }
  if (params.includeCalendar) {
    for (const s of CALENDAR_SCOPES) {
      if (!scopes.includes(s)) scopes.push(s);
    }
  }

  const statePayload: OAuthStatePayload = {
    state,
    codeVerifier,
    jarvisUserKey: (params.jarvisUserKey || 'default').slice(0, 120),
    includeSend: Boolean(params.includeSend),
    includeCalendar: Boolean(params.includeCalendar),
    isPopup: Boolean(params.isPopup),
    redirectUri: params.config.redirectUri,
    createdAt: Date.now(),
  };

  const stateCookieValue = await sealEncryptedJson(
    statePayload,
    params.config.encryptionSecret,
    'oauth_csrf_state'
  );

  const authParams = new URLSearchParams({
    client_id: params.config.clientId,
    redirect_uri: params.config.redirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent select_account',
  });

  return {
    authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}`,
    stateCookieValue,
  };
}

export async function validateOAuthCallbackState(params: {
  stateCookieValue?: string | null;
  returnedState?: string | null;
  encryptionSecret: string;
}): Promise<{ ok: boolean; payload?: OAuthStatePayload; error?: string }> {
  if (!params.stateCookieValue || !params.returnedState) {
    return { ok: false, error: 'Missing OAuth verification state. Please try connecting Gmail again.' };
  }
  const decoded = await unsealEncryptedJson<OAuthStatePayload>(
    params.stateCookieValue,
    params.encryptionSecret,
    'oauth_csrf_state'
  );
  if (!decoded || !decoded.state || !decoded.codeVerifier) {
    return { ok: false, error: 'Invalid or expired OAuth verification state. Please try again.' };
  }
  if (!constantTimeEqual(decoded.state, params.returnedState)) {
    return { ok: false, error: 'OAuth security verification failed (state mismatch). Please retry.' };
  }
  if (Date.now() - decoded.createdAt > 10 * 60 * 1000) {
    return { ok: false, error: 'Google sign-in took too long and expired. Please try connecting Gmail again.' };
  }
  return { ok: true, payload: decoded };
}

export function mapSafeGoogleOAuthError(errorCode?: string | null, status?: number): string {
  const code = String(errorCode || '').toLowerCase();
  if (code === 'access_denied') {
    return 'Google sign-in was cancelled. No Gmail access was granted.';
  }
  if (code === 'invalid_client' || code === 'unauthorized_client') {
    return 'Google authentication is not configured correctly. Please check the JEEJarvis administrator configuration.';
  }
  if (code === 'redirect_uri_mismatch') {
    return 'Google OAuth redirect URI does not match the configured Google Cloud callback URL.';
  }
  if (code === 'invalid_grant') {
    return 'Google authorization expired or was revoked. Please click Connect Gmail again.';
  }
  if (status === 429) {
    return 'Google authentication is temporarily rate-limited. Please wait a moment and try again.';
  }
  return 'Could not complete Google Gmail authorization. Please try again.';
}

export async function exchangeGoogleAuthorizationCode(params: {
  config: GoogleOAuthConfigResult;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<{
  ok: boolean;
  accessToken?: string;
  refreshToken?: string | null;
  expiresAt?: number;
  scopes?: string[];
  error?: string;
}> {
  try {
    const body = new URLSearchParams({
      code: params.code,
      client_id: params.config.clientId,
      client_secret: params.config.clientSecret,
      redirect_uri: params.redirectUri,
      code_verifier: params.codeVerifier,
      grant_type: 'authorization_code',
    });

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(12000),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.access_token) {
      return {
        ok: false,
        error: mapSafeGoogleOAuthError(data?.error, res.status),
      };
    }

    const expiresInSec = Number(data.expires_in || 3600);
    const scopes =
      typeof data.scope === 'string' && data.scope.trim()
        ? data.scope.trim().split(/\s+/)
        : [...GMAIL_READONLY_SCOPES];

    return {
      ok: true,
      accessToken: String(data.access_token),
      refreshToken: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : null,
      expiresAt: Date.now() + Math.max(60, expiresInSec - 45) * 1000,
      scopes,
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach Google authentication service. Please check network connectivity and retry.',
    };
  }
}

export async function refreshGoogleOAuthToken(params: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<{
  ok: boolean;
  accessToken?: string;
  expiresAt?: number;
  scopes?: string[];
  revoked?: boolean;
  error?: string;
}> {
  try {
    const body = new URLSearchParams({
      client_id: params.clientId,
      client_secret: params.clientSecret,
      refresh_token: params.refreshToken,
      grant_type: 'refresh_token',
    });

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(12000),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.access_token) {
      const revoked = String(data?.error || '').toLowerCase() === 'invalid_grant';
      return {
        ok: false,
        revoked,
        error: mapSafeGoogleOAuthError(data?.error, res.status),
      };
    }

    const expiresInSec = Number(data.expires_in || 3600);
    const scopes =
      typeof data.scope === 'string' && data.scope.trim() ? data.scope.trim().split(/\s+/) : undefined;

    return {
      ok: true,
      accessToken: String(data.access_token),
      expiresAt: Date.now() + Math.max(60, expiresInSec - 45) * 1000,
      scopes,
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to refresh your Gmail session right now. Please try again.',
    };
  }
}

export async function revokeGoogleOAuthToken(token: string): Promise<boolean> {
  if (!token) return false;
  try {
    const res = await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchGoogleAccountProfile(accessToken: string): Promise<{
  ok: boolean;
  email?: string;
  displayName?: string | null;
  error?: string;
}> {
  try {
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (infoRes.ok) {
      const info: any = await infoRes.json().catch(() => ({}));
      if (typeof info?.email === 'string' && info.email.includes('@')) {
        return {
          ok: true,
          email: info.email.toLowerCase(),
          displayName: typeof info?.name === 'string' ? info.name : null,
        };
      }
    }

    const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (gmailRes.ok) {
      const prof: any = await gmailRes.json().catch(() => ({}));
      if (typeof prof?.emailAddress === 'string' && prof.emailAddress.includes('@')) {
        return { ok: true, email: prof.emailAddress.toLowerCase(), displayName: null };
      }
    }

    return { ok: false, error: 'Could not verify connected Gmail email address.' };
  } catch {
    return { ok: false, error: 'Unable to reach Google profile service.' };
  }
}

export function mergeRefreshedCredentialBundle(
  nextBundle: StoredGmailTokenBundle,
  previousSession?: StoredGmailTokenBundle | null
): StoredGmailTokenBundle {
  if (!previousSession) return nextBundle;
  const sameAccount =
    !nextBundle.email ||
    !previousSession.email ||
    nextBundle.email.toLowerCase() === previousSession.email.toLowerCase();
  return {
    ...nextBundle,
    refreshToken: nextBundle.refreshToken || (sameAccount ? previousSession.refreshToken : null) || null,
    scopes:
      nextBundle.scopes && nextBundle.scopes.length > 0
        ? Array.from(new Set([...(sameAccount ? previousSession.scopes || [] : []), ...nextBundle.scopes]))
        : previousSession.scopes || [],
  };
}

const refreshInFlightMap = new Map<
  string,
  Promise<{
    ok: boolean;
    session?: StoredGmailTokenBundle;
    refreshed: boolean;
    revoked?: boolean;
    error?: string;
  }>
>();

export async function ensureFreshGmailToken(
  session: StoredGmailTokenBundle,
  config: GoogleOAuthConfigResult,
  opts: { forceRefresh?: boolean } = {}
): Promise<{
  ok: boolean;
  session?: StoredGmailTokenBundle;
  refreshed: boolean;
  revoked?: boolean;
  error?: string;
}> {
  if (!opts.forceRefresh && session.accessToken && session.expiresAt > Date.now() + 30_000) {
    return { ok: true, session, refreshed: false };
  }
  if (!session.refreshToken) {
    return {
      ok: false,
      refreshed: false,
      revoked: true,
      error: 'Your Gmail session expired. Please reconnect your Gmail account.',
    };
  }
  if (!config.configured) {
    return {
      ok: false,
      refreshed: false,
      error: config.error || 'Google authentication is not configured.',
    };
  }

  const cacheKey = `${session.sessionId}:${session.refreshToken.slice(-10)}`;
  const existing = refreshInFlightMap.get(cacheKey);
  if (existing) {
    return existing;
  }

  const refreshPromise = (async () => {
    try {
      const refreshRes = await refreshGoogleOAuthToken({
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        refreshToken: session.refreshToken!,
      });

      if (!refreshRes.ok || !refreshRes.accessToken) {
        return {
          ok: false,
          refreshed: false,
          revoked: refreshRes.revoked,
          error: refreshRes.error || 'Failed to refresh Gmail access token.',
        };
      }

      return {
        ok: true,
        refreshed: true,
        session: {
          ...session,
          accessToken: refreshRes.accessToken,
          expiresAt: refreshRes.expiresAt || Date.now() + 3500_000,
          scopes: refreshRes.scopes || session.scopes,
        },
      };
    } finally {
      refreshInFlightMap.delete(cacheKey);
    }
  })();

  refreshInFlightMap.set(cacheKey, refreshPromise);
  return refreshPromise;
}
