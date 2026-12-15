/**
 * JEE JARVIS — Centralized Gmail & Google OAuth Error Classifier + Retry Helper
 * Edge & Node compatible (zero Node-only imports).
 */

export type GmailErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'SESSION_EXPIRED'
  | 'SESSION_REVOKED'
  | 'MISSING_OAUTH_CONFIG'
  | 'INSUFFICIENT_SCOPE'
  | 'QUOTA_EXCEEDED'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'UNKNOWN';

export interface StructuredGmailError {
  code: GmailErrorCode;
  status: number;
  userMessage: string;
  developerDetail: string;
  needsReconnect: boolean;
  needsScopeUpgrade: boolean;
  retryable: boolean;
}

export interface ClassifyGmailErrorInput {
  status?: number;
  rawMessage?: string;
  reason?: string;
  isNetworkError?: boolean;
  missingOAuthConfig?: boolean;
  expired?: boolean;
  revoked?: boolean;
}

export function classifyGmailError(input: ClassifyGmailErrorInput): StructuredGmailError {
  const raw = String(input.rawMessage || '').trim();
  const reason = String(input.reason || '').trim().toLowerCase();
  const lower = `${raw} ${reason}`.toLowerCase();
  const status = Number(input.status || 0);

  if (input.missingOAuthConfig) {
    return {
      code: 'MISSING_OAUTH_CONFIG',
      status: 503,
      userMessage: 'Google OAuth is not configured on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
      developerDetail: raw || 'Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET or valid redirect URI.',
      needsReconnect: false,
      needsScopeUpgrade: false,
      retryable: false,
    };
  }

  if (input.isNetworkError || status === 0) {
    return {
      code: 'NETWORK_ERROR',
      status: 502,
      userMessage: 'Network error while reaching Gmail. Please check connectivity and try again.',
      developerDetail: raw || 'Fetch request failed or timed out before reaching googleapis.com.',
      needsReconnect: false,
      needsScopeUpgrade: false,
      retryable: true,
    };
  }

  if (input.revoked || lower.includes('invalid_grant') || lower.includes('token has been expired or revoked')) {
    return {
      code: 'SESSION_REVOKED',
      status: 401,
      userMessage: 'Your Google Gmail access expired or was revoked. Please click Connect Gmail again.',
      developerDetail: raw || 'OAuth refresh_token rejected (invalid_grant).',
      needsReconnect: true,
      needsScopeUpgrade: false,
      retryable: false,
    };
  }

  if (status === 401 || input.expired || lower.includes('invalid credentials') || lower.includes('unauthenticated')) {
    return {
      code: input.expired ? 'SESSION_EXPIRED' : 'UNAUTHORIZED',
      status: 401,
      userMessage: 'Your Gmail session expired or is not connected. Please reconnect Gmail.',
      developerDetail: raw || 'HTTP 401 from Gmail API or missing OAuth session.',
      needsReconnect: true,
      needsScopeUpgrade: false,
      retryable: false,
    };
  }

  if (status === 403) {
    if (
      lower.includes('insufficient') ||
      lower.includes('permission') ||
      lower.includes('scope') ||
      reason === 'insufficientpermissions'
    ) {
      return {
        code: 'INSUFFICIENT_SCOPE',
        status: 403,
        userMessage: 'Additional Gmail permission is required for this action. Reconnect and grant Send/Modify permissions.',
        developerDetail: raw || 'HTTP 403 insufficientPermissions from Gmail API.',
        needsReconnect: false,
        needsScopeUpgrade: true,
        retryable: false,
      };
    }
    if (
      lower.includes('rate') ||
      lower.includes('quota') ||
      lower.includes('userratelimitexceeded') ||
      lower.includes('dailylimitexceeded')
    ) {
      return {
        code: 'QUOTA_EXCEEDED',
        status: 403,
        userMessage: 'Gmail API quota or rate limit was reached temporarily. Please wait a moment and try again.',
        developerDetail: raw || 'HTTP 403 quota/rateLimitExceeded from Gmail API.',
        needsReconnect: false,
        needsScopeUpgrade: false,
        retryable: true,
      };
    }
    return {
      code: 'INSUFFICIENT_SCOPE',
      status: 403,
      userMessage: 'Gmail denied access for this operation. Verify granted account permissions and retry.',
      developerDetail: raw || 'HTTP 403 Forbidden from Gmail API.',
      needsReconnect: false,
      needsScopeUpgrade: true,
      retryable: false,
    };
  }

  if (status === 404 || lower.includes('requested entity was not found')) {
    return {
      code: 'NOT_FOUND',
      status: 404,
      userMessage: 'That email, draft, or attachment could not be found (it may have been deleted).',
      developerDetail: raw || 'HTTP 404 Not Found from Gmail API.',
      needsReconnect: false,
      needsScopeUpgrade: false,
      retryable: false,
    };
  }

  if (status === 409) {
    return {
      code: 'CONFLICT',
      status: 409,
      userMessage: raw || 'This Gmail request conflicted with an earlier operation (e.g., duplicate send).',
      developerDetail: raw || 'HTTP 409 Conflict.',
      needsReconnect: false,
      needsScopeUpgrade: false,
      retryable: false,
    };
  }

  if (status === 413) {
    return {
      code: 'PAYLOAD_TOO_LARGE',
      status: 413,
      userMessage: 'The email or attachment exceeds the 5 MB safety limit.',
      developerDetail: raw || 'HTTP 413 Payload Too Large.',
      needsReconnect: false,
      needsScopeUpgrade: false,
      retryable: false,
    };
  }

  if (status === 429) {
    return {
      code: 'RATE_LIMITED',
      status: 429,
      userMessage: 'Gmail API is temporarily rate-limiting requests. Please retry in a few seconds.',
      developerDetail: raw || 'HTTP 429 Too Many Requests from Gmail API.',
      needsReconnect: false,
      needsScopeUpgrade: false,
      retryable: true,
    };
  }

  if (status === 400) {
    return {
      code: 'BAD_REQUEST',
      status: 400,
      userMessage: 'Invalid Gmail search syntax, recipient address, or message identifier.',
      developerDetail: raw || 'HTTP 400 Bad Request from Gmail API.',
      needsReconnect: false,
      needsScopeUpgrade: false,
      retryable: false,
    };
  }

  if (status >= 500) {
    return {
      code: 'SERVER_ERROR',
      status,
      userMessage: 'Google Gmail service is temporarily unavailable. Please try again shortly.',
      developerDetail: raw || `HTTP ${status} from Gmail API.`,
      needsReconnect: false,
      needsScopeUpgrade: false,
      retryable: true,
    };
  }

  return {
    code: 'UNKNOWN',
    status: status || 500,
    userMessage: 'Unable to complete the Gmail request right now.',
    developerDetail: raw || `Unexpected Gmail HTTP status ${status || 'unknown'}.`,
    needsReconnect: false,
    needsScopeUpgrade: false,
    retryable: false,
  };
}

export async function fetchWithGmailRetry(
  url: string,
  init: RequestInit = {},
  opts: { maxRetries?: number; timeoutMs?: number; retryOnMethods?: string[] } = {}
): Promise<Response> {
  const method = String(init.method || 'GET').toUpperCase();
  const allowedRetryMethods = new Set(opts.retryOnMethods || ['GET', 'HEAD']);
  const maxRetries = allowedRetryMethods.has(method) ? Math.max(0, Math.min(3, opts.maxRetries ?? 2)) : 0;
  const timeoutMs = opts.timeoutMs ?? 12000;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: init.signal || AbortSignal.timeout(timeoutMs),
      });
      const shouldRetryStatus = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
      if (!shouldRetryStatus || attempt === maxRetries) {
        return res;
      }
    } catch (err) {
      lastErr = err;
      if (attempt === maxRetries) {
        throw err;
      }
    }
    const backoffMs = Math.min(1800, 220 * Math.pow(2, attempt) + Math.floor(Math.random() * 80));
    await new Promise((r) => setTimeout(r, backoffMs));
  }
  throw lastErr instanceof Error ? lastErr : new Error('Gmail network request failed');
}
