import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, type User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { GmailUserProfile } from '../types';
import { memoryService } from './memoryService';

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/contacts.other.readonly',
];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'consent select_account' });

// Security rule: keep OAuth access token STRICTLY in JS memory — NEVER in localStorage or sessionStorage.
let cachedAccessToken: string | null = null;
let isSigningIn = false;
let currentUser: User | null = null;
let lastAuthError: string | null = null;
let needsReconnect = false;

export interface GmailAuthState {
  connected: boolean;
  hasActiveToken: boolean;
  needsReconnect: boolean;
  isSigningIn: boolean;
  user: GmailUserProfile | null;
  error: string | null;
  scopes: string[];
}

type AuthListener = (state: GmailAuthState) => void;
const listeners = new Set<AuthListener>();

function buildState(): GmailAuthState {
  return {
    connected: Boolean(currentUser && cachedAccessToken),
    hasActiveToken: Boolean(cachedAccessToken),
    needsReconnect: Boolean(currentUser && !cachedAccessToken) || needsReconnect,
    isSigningIn,
    user: currentUser
      ? {
          email: currentUser.email || '',
          displayName: currentUser.displayName || null,
          photoUrl: currentUser.photoURL || null,
          uid: currentUser.uid,
        }
      : null,
    error: lastAuthError,
    scopes: GMAIL_SCOPES,
  };
}

function notify() {
  const snapshot = buildState();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

if (typeof window !== 'undefined') {
  onAuthStateChanged(auth, (user) => {
    currentUser = user;
    if (user) {
      memoryService.setActiveUserId(user.email || user.uid);
      if (!cachedAccessToken && !isSigningIn) {
        needsReconnect = true;
      }
    } else {
      cachedAccessToken = null;
      needsReconnect = false;
      memoryService.setActiveUserId('default');
    }
    notify();
  });
}

export function subscribeGmailAuth(listener: AuthListener): () => void {
  listeners.add(listener);
  listener(buildState());
  return () => listeners.delete(listener);
}

export function getGmailAuthState(): GmailAuthState {
  return buildState();
}

export function getGmailAccessToken(): string | null {
  return cachedAccessToken;
}

export function markGmailTokenExpired(reason?: string): void {
  cachedAccessToken = null;
  needsReconnect = true;
  lastAuthError = reason || 'Your Gmail session expired. Please reconnect with Google.';
  notify();
}

export async function connectGmail(): Promise<GmailAuthState> {
  isSigningIn = true;
  lastAuthError = null;
  notify();
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google sign-in succeeded but no Gmail access token was issued. Please allow Gmail permissions.');
    }
    cachedAccessToken = credential.accessToken;
    currentUser = result.user;
    needsReconnect = false;
    memoryService.setActiveUserId(result.user.email || result.user.uid);
    notify();
    return buildState();
  } catch (err: any) {
    lastAuthError = err?.message || 'Google sign-in cancelled or failed.';
    notify();
    throw err;
  } finally {
    isSigningIn = false;
    notify();
  }
}

export async function disconnectGmail(): Promise<void> {
  cachedAccessToken = null;
  currentUser = null;
  needsReconnect = false;
  lastAuthError = null;
  try {
    await auth.signOut();
  } catch {
    // ignore signOut failure
  }
  memoryService.setActiveUserId('default');
  notify();
}

export function getScopedAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    ...(extra || {}),
  };
  if (currentUser?.email || currentUser?.uid) {
    headers['X-Jarvis-User-Id'] = (currentUser.email || currentUser.uid).toLowerCase();
  }
  if (currentUser?.email) {
    headers['X-Jarvis-User-Email'] = currentUser.email;
  }
  if (cachedAccessToken) {
    headers.Authorization = `Bearer ${cachedAccessToken}`;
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
    headers: getScopedAuthHeaders(incomingHeaders),
  });

  if (res.status === 401) {
    markGmailTokenExpired('Gmail access token expired or missing. Please click Sign in with Google to reconnect.');
  }
  return res;
}
