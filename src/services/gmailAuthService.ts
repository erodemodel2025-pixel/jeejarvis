/**
 * JEE JARVIS — Client Gmail OAuth 2.0 Session Bridge
 *
 * Security design:
 * - Zero access tokens, refresh tokens, or client secrets in browser JS, localStorage, or sessionStorage.
 * - Relies strictly on server-issued HttpOnly AES-256-GCM session cookies and server-side OAuth 2.0 + PKCE.
 */

import type { GmailUserProfile } from '../types';
import { memoryService } from './memoryService';
import { hybridSyncClient } from './hybridSyncClient';

export const GMAIL_READONLY_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/contacts.other.readonly',
];

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
export const GMAIL_COMPOSE_SCOPE = 'https://www.googleapis.com/auth/gmail.compose';
export const GMAIL_MODIFY_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
export const CALENDAR_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
export const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

export interface GmailAuthState {
  configured: boolean;
  connected: boolean;
  hasActiveToken: boolean;
  needsReconnect: boolean;
  isSigningIn: boolean;
  canSend: boolean;
  canReadCalendar: boolean;
  canWriteCalendar: boolean;
  user: GmailUserProfile | null;
  error: string | null;
  redirectUri: string | null;
  pendingAuthUrl: string | null;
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
  canReadCalendar: false,
  canWriteCalendar: false,
  user: null,
  error: null,
  redirectUri: null,
  pendingAuthUrl: null,
  scopes: [],
};

let activeOAuthPollTimer: number | null = null;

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

function stopOAuthPolling() {
  if (typeof window !== 'undefined' && activeOAuthPollTimer !== null) {
    window.clearInterval(activeOAuthPollTimer);
    activeOAuthPollTimer = null;
  }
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

    if (connected) {
      stopOAuthPolling();
    }

    state = {
      configured: data.configured !== false,
      connected,
      hasActiveToken: connected,
      needsReconnect: Boolean(data.needsReconnect),
      isSigningIn: connected ? false : state.isSigningIn,
      canSend:
        Boolean(data.canSend) ||
        scopes.includes(GMAIL_SEND_SCOPE) ||
        scopes.includes(GMAIL_COMPOSE_SCOPE) ||
        scopes.includes(GMAIL_MODIFY_SCOPE),
      canReadCalendar:
        Boolean(data.canReadCalendar) ||
        scopes.includes(CALENDAR_READONLY_SCOPE) ||
        scopes.includes(CALENDAR_EVENTS_SCOPE),
      canWriteCalendar:
        Boolean(data.canWriteCalendar) ||
        scopes.includes(CALENDAR_EVENTS_SCOPE),
      user:
        connected && email
          ? {
              email,
              displayName,
              photoUrl: null,
              uid: email,
            }
          : null,
      error: connected
        ? null
        : typeof data.error === 'string' && data.error
        ? data.error
        : state.error,
      redirectUri: typeof data.redirectUri === 'string' ? data.redirectUri : state.redirectUri,
      pendingAuthUrl: connected ? null : state.pendingAuthUrl,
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
        isSigningIn: false,
        error: authMsg || 'Could not complete Gmail connection. Please try again.',
      };
    } else if (authStatus === 'connected') {
      state = {
        ...state,
        isSigningIn: false,
        pendingAuthUrl: null,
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

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('jeejarvis_gmail_oauth');
      ch.addEventListener('message', (ev) => {
        const msg = ev?.data;
        if (!msg || msg.type !== 'jeejarvis_gmail_oauth') return;
        stopOAuthPolling();
        if (msg.ok) {
          state = { ...state, isSigningIn: false, pendingAuthUrl: null, error: null };
          notify();
          void refreshGmailStatus();
        } else {
          state = {
            ...state,
            isSigningIn: false,
            pendingAuthUrl: null,
            error: msg.error || 'Could not complete Gmail connection.',
          };
          notify();
        }
      });
    }
    window.addEventListener('message', (ev) => {
      if (ev.origin !== window.location.origin) return;
      const msg = ev.data;
      if (!msg || msg.type !== 'jeejarvis_gmail_oauth') return;
      stopOAuthPolling();
      if (msg.ok) {
        state = { ...state, isSigningIn: false, pendingAuthUrl: null, error: null };
        notify();
        void refreshGmailStatus();
      } else {
        state = {
          ...state,
          isSigningIn: false,
          pendingAuthUrl: null,
          error: msg.error || 'Could not complete Gmail connection.',
        };
        notify();
      }
    });
  } catch {
    // ignore listener registration failure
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
  if (!state.error && !state.pendingAuthUrl) return;
  state = { ...state, error: null, pendingAuthUrl: null };
  notify();
}

function startOAuthStatusPolling() {
  if (typeof window === 'undefined') return;
  stopOAuthPolling();
  let attempts = 0;
  activeOAuthPollTimer = window.setInterval(async () => {
    attempts += 1;
    const latest = await refreshGmailStatus();
    if (latest.connected || attempts >= 40) {
      stopOAuthPolling();
      if (!latest.connected && state.isSigningIn) {
        state = { ...state, isSigningIn: false };
        notify();
      }
    }
  }, 1500);
}

export async function connectGmail(includeSend: boolean = false, includeCalendar: boolean = false): Promise<GmailAuthState> {
  state = {
    ...state,
    isSigningIn: true,
    error: null,
    pendingAuthUrl: null,
  };
  notify();

  if (typeof window === 'undefined') return { ...state };

  const insideIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const startPath = `/api/auth/google?includeSend=${includeSend ? '1' : '0'}&includeCalendar=${includeCalendar ? '1' : '0'}${insideIframe ? '&popup=1' : ''}`;

  try {
    const probeRes = await fetch(`${startPath}&mode=json`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    const probeData: any = await probeRes.json().catch(() => null);

    if (!probeRes.ok || probeData?.configured === false || probeData?.ok === false) {
      const fallbackCallback = `${window.location.origin}/api/auth/google/callback`;
      state = {
        ...state,
        configured: probeData?.configured !== false,
        isSigningIn: false,
        redirectUri: probeData?.redirectUri || fallbackCallback,
        error:
          probeData?.error ||
          `Google OAuth is not configured on this server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET with authorized redirect URI: ${probeData?.redirectUri || fallbackCallback}`,
      };
      notify();
      return { ...state };
    }

    if (insideIframe) {
      // Launch in a new first-party tab via synthetic anchor click (never window.open or iframe navigation to accounts.google.com)
      const anchor = document.createElement('a');
      anchor.href = startPath;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      state = {
        ...state,
        configured: true,
        isSigningIn: true,
        pendingAuthUrl: startPath,
        redirectUri: probeData?.redirectUri || null,
      };
      notify();
      startOAuthStatusPolling();
      return { ...state };
    }

    if (typeof probeData?.authUrl === 'string' && probeData.authUrl.startsWith('https://accounts.google.com/')) {
      window.location.assign(probeData.authUrl);
      return { ...state };
    }

    window.location.assign(startPath);
    return { ...state };
  } catch {
    state = {
      ...state,
      isSigningIn: false,
      error: 'Unable to reach the authentication server right now. Please retry.',
    };
    notify();
    return { ...state };
  }
}

export async function disconnectGmail(): Promise<void> {
  stopOAuthPolling();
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
    canReadCalendar: false,
    canWriteCalendar: false,
    user: null,
    error: null,
    pendingAuthUrl: null,
    scopes: [],
  };
  memoryService.setActiveUserId('default');
  notify();
}

export function getScopedAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = hybridSyncClient.getAuthHeaders(extra);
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
