/**
 * JEE JARVIS — Client Gmail OAuth 2.0 Session Bridge
 *
 * Security design:
 * - Zero access tokens, refresh tokens, or client secrets in browser JS, localStorage, or sessionStorage.
 * - Relies strictly on server-issued HttpOnly AES-256-GCM session cookies and server-side OAuth 2.0 + PKCE.
 */

import type { GmailUserProfile } from '../types';
import { memoryService } from './memoryService';

export const GMAIL_READONLY_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.readonly',
];

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

export interface GmailAuthState {
  configured: boolean;
  connected: boolean;
  hasActiveToken: boolean;
  needsReconnect: boolean;
  isSigningIn: boolean;
  canSend: boolean;
  user: GmailUserProfile | null;
  error: string | null;
  scopes: string[];
}

type AuthListener = (state: GmailAuthState) => void;
const listeners = new Set<AuthListener>();

let state: GmailAuthState = {
  configured: true,
  connected: false,
  hasActiveToken: false,
  needsReconnect: false,
  isSigningIn: false,
  canSend: false,
  user: null,
  error: null,
  scopes: [],
};

function notify() {
  const snapshot: GmailAuthState = { ...state };
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

export async function refreshGmailStatus(): Promise<GmailAuthState> {
  if (typeof window === 'undefined') return state;
  try {
    const res = await fetch('/api/gmail/status', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) {
      return state;
    }
    const data: any = await res.json().catch(() => null);
    if (!data) return state;

    const connected = Boolean(data.connected);
    const email = typeof data.email === 'string' && data.email ? data.email : '';
    const displayName = typeof data.displayName === 'string' ? data.displayName : null;
    const scopes = Array.isArray(data.scopes) ? data.scopes.map(String) : [];

    state = {
      configured: data.configured !== false,
      connected,
      hasActiveToken: connected,
      needsReconnect: Boolean(data.needsReconnect),
      isSigningIn: false,
      canSend: Boolean(data.canSend) || scopes.includes(GMAIL_SEND_SCOPE),
      user:
        connected && email
          ? {
              email,
              displayName,
              photoUrl: null,
              uid: email,
            }
          : null,
      error: typeof data.error === 'string' && data.error ? data.error : state.error,
      scopes,
    };

    if (connected && email) {
      memoryService.setActiveUserId(email);
    } else if (!connected) {
      memoryService.setActiveUserId('default');
    }
    notify();
    return { ...state };
  } catch {
    return { ...state };
  }
}

if (typeof window !== 'undefined') {
  try {
    const params = new URLSearchParams(window.location.search);
    const authStatus = params.get('gmail_auth');
    const authMsg = params.get('message');
    if (authStatus === 'error') {
      state = {
        ...state,
        error: authMsg || 'Could not complete Gmail connection. Please try again.',
      };
    } else if (authStatus === 'connected') {
      state = {
        ...state,
        error: null,
      };
    }
    if (authStatus) {
      params.delete('gmail_auth');
      params.delete('message');
      const cleanSearch = params.toString();
      const nextUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash || ''}`;
      window.history.replaceState({}, document.title, nextUrl);
    }
  } catch {
    // ignore URL cleanup error
  }
  void refreshGmailStatus();
}

export function subscribeGmailAuth(listener: AuthListener): () => void {
  listeners.add(listener);
  listener({ ...state });
  return () => listeners.delete(listener);
}

export function getGmailAuthState(): GmailAuthState {
  return { ...state };
}

/**
 * Tokens are stored exclusively server-side in AES-256-GCM encrypted sessions behind HttpOnly cookies.
 */
export function getGmailAccessToken(): string | null {
  return null;
}

export function markGmailTokenExpired(reason?: string): void {
  state = {
    ...state,
    connected: false,
    hasActiveToken: false,
    needsReconnect: true,
    isSigningIn: false,
    error: reason || 'Your Gmail session expired. Please reconnect with Google.',
  };
  notify();
}

export function clearGmailAuthError(): void {
  if (!state.error) return;
  state = { ...state, error: null };
  notify();
}

export async function connectGmail(includeSend: boolean = false): Promise<GmailAuthState> {
  state = {
    ...state,
    isSigningIn: true,
    error: null,
  };
  notify();

  const startUrl = includeSend ? '/api/auth/google?includeSend=1' : '/api/auth/google';
  if (typeof window !== 'undefined') {
    window.location.assign(startUrl);
  }
  return { ...state };
}

export async function disconnectGmail(): Promise<void> {
  try {
    await fetch('/api/auth/google/disconnect', {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // ignore disconnect network failure
  }
  state = {
    ...state,
    connected: false,
    hasActiveToken: false,
    needsReconnect: false,
    isSigningIn: false,
    canSend: false,
    user: null,
    error: null,
    scopes: [],
  };
  memoryService.setActiveUserId('default');
  notify();
}

export function getScopedAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    ...(extra || {}),
  };
  if (state.user?.email) {
    headers['X-Jarvis-User-Id'] = state.user.email.toLowerCase();
    headers['X-Jarvis-User-Email'] = state.user.email;
  }
  return headers;
}

export async function gmailApiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const incomingHeaders =
    init.headers instanceof Headers
      ? Object.fromEntries(init.headers.entries())
      : Array.isArray(init.headers)
      ? Object.fromEntries(init.headers)
      : (init.headers as Record<string, string> | undefined);

  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: getScopedAuthHeaders(incomingHeaders),
  });

  if (res.status === 401) {
    markGmailTokenExpired('Gmail session expired or not connected. Please click Connect Gmail to reconnect.');
  }
  return res;
}
