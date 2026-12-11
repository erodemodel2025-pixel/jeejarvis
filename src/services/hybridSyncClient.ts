/**
 * JEE JARVIS 2.0 — Hybrid Account, Device & Real-Time Delta Sync Client
 *
 * Manages unified authentication, device registration, WebSocket (/ws/sync) with
 * automatic SSE (/api/sync/stream) fallback, offline mutation queueing, and
 * incremental delta synchronization across Web, PWA, and Windows Tauri clients.
 */

import {
  detectClientPlatform,
  getDeviceDisplayName,
  getPersistentDeviceId,
} from './platformBridge';
import type {
  DeviceRegistrationRecord,
  JarvisAccountProfile,
  NotificationPreferencesRecord,
  SyncEntityType,
  SyncEventRecord,
} from '../types';

const TOKEN_STORAGE_KEY = 'jeejarvis_acct_token_v1';
const SEQ_STORAGE_KEY = 'jeejarvis_sync_seq_v1';
const OFFLINE_QUEUE_KEY = 'jarvis_offline_sync_queue_v1';

export interface OfflineSyncMutation {
  entityType: SyncEntityType;
  entityId: string;
  action: 'upsert' | 'delete';
  payload: Record<string, any>;
  clientMutationId: string;
  originDeviceId: string;
  updatedAt: string;
}

export interface HybridSyncState {
  account: JarvisAccountProfile | null;
  devices: DeviceRegistrationRecord[];
  notificationPreferences: NotificationPreferencesRecord | null;
  connectedTransport: 'websocket' | 'sse' | 'polling' | 'offline' | 'signed_out';
  latestSeq: number;
  pendingMutationsCount: number;
  lastSyncedAt: string | null;
  authLoading: boolean;
  authError: string | null;
}

type StateListener = (state: HybridSyncState) => void;
type SyncEventListener = (event: SyncEventRecord) => void;

class HybridSyncClient {
  private state: HybridSyncState = {
    account: null,
    devices: [],
    notificationPreferences: null,
    connectedTransport: 'signed_out',
    latestSeq: this.loadLastSeq(),
    pendingMutationsCount: this.loadOfflineQueue().length,
    lastSyncedAt: null,
    authLoading: false,
    authError: null,
  };

  private stateListeners = new Set<StateListener>();
  private eventListeners = new Set<SyncEventListener>();
  private ws: WebSocket | null = null;
  private sse: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private initialized = false;

  private loadToken(): string | null {
    if (typeof window === 'undefined') return null;
    try {
      const tok = localStorage.getItem(TOKEN_STORAGE_KEY);
      return tok && tok.startsWith('jvs_') ? tok : null;
    } catch {
      return null;
    }
  }

  private saveToken(token: string | null): void {
    if (typeof window === 'undefined') return;
    try {
      if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
      else localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  private loadLastSeq(): number {
    if (typeof window === 'undefined') return 0;
    try {
      return Math.max(0, Number(localStorage.getItem(SEQ_STORAGE_KEY) || 0) || 0);
    } catch {
      return 0;
    }
  }

  private saveLastSeq(seq: number): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(SEQ_STORAGE_KEY, String(Math.max(0, Math.floor(seq))));
    } catch {
      // ignore
    }
  }

  private loadOfflineQueue(): OfflineSyncMutation[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveOfflineQueue(items: OfflineSyncMutation[]): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items.slice(0, 100)));
    } catch {
      // ignore
    }
    this.state = { ...this.state, pendingMutationsCount: items.length };
    this.emitState();
  }

  public getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      'X-Jarvis-Device-Id': getPersistentDeviceId(),
      ...(extra || {}),
    };
    const tok = this.loadToken();
    if (tok) {
      headers['Authorization'] = `Bearer ${tok}`;
    }
    return headers;
  }

  private emitState(): void {
    const snapshot = { ...this.state };
    this.stateListeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch {
        // ignore listener errors
      }
    });
  }

  private emitSyncEvent(ev: SyncEventRecord): void {
    if (ev.seq > this.state.latestSeq) {
      this.state.latestSeq = ev.seq;
      this.saveLastSeq(ev.seq);
    }
    this.state.lastSyncedAt = new Date().toISOString();
    this.emitState();
    this.eventListeners.forEach((fn) => {
      try {
        fn(ev);
      } catch {
        // ignore
      }
    });
  }

  public getState(): HybridSyncState {
    return { ...this.state };
  }

  public subscribe(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.getState());
    return () => this.stateListeners.delete(listener);
  }

  public onSyncEvent(listener: SyncEventListener): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  public async initialize(): Promise<void> {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    window.addEventListener('online', () => {
      if (this.state.account) {
        void this.flushOfflineQueue();
        void this.pullMissedEvents();
        this.connectRealtimeTransport();
      }
    });
    window.addEventListener('offline', () => {
      this.disconnectTransport();
      this.state = { ...this.state, connectedTransport: this.state.account ? 'offline' : 'signed_out' };
      this.emitState();
    });
    await this.refreshSession();
  }

  public async refreshSession(): Promise<JarvisAccountProfile | null> {
    if (typeof window === 'undefined') return null;
    try {
      const res = await fetch('/api/account/me', {
        method: 'GET',
        credentials: 'include',
        headers: this.getAuthHeaders(),
        cache: 'no-store',
      });
      if (!res.ok) {
        if (res.status === 401) {
          this.saveToken(null);
          this.disconnectTransport();
          this.state = {
            ...this.state,
            account: null,
            devices: [],
            notificationPreferences: null,
            connectedTransport: 'signed_out',
            authError: null,
          };
          this.emitState();
        }
        return null;
      }
      const data: any = await res.json();
      if (data?.account) {
        this.state = {
          ...this.state,
          account: data.account,
          devices: Array.isArray(data.devices) ? data.devices : [],
          notificationPreferences: data.notificationPreferences || this.state.notificationPreferences,
          latestSeq: Math.max(this.state.latestSeq, Number(data.latestSyncSeq ?? 0) || 0),
          authError: null,
        };
        this.emitState();
        await this.registerCurrentDevice();
        await this.flushOfflineQueue();
        await this.pullMissedEvents();
        this.connectRealtimeTransport();
        return data.account;
      }
    } catch {
      if (this.state.account) {
        this.state = { ...this.state, connectedTransport: 'offline' };
        this.emitState();
      }
    }
    return null;
  }

  public async register(input: { email: string; password: string; displayName?: string }): Promise<{ ok: boolean; error?: string }> {
    this.state = { ...this.state, authLoading: true, authError: null };
    this.emitState();
    try {
      const res = await fetch('/api/account/register', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Jarvis-Device-Id': getPersistentDeviceId(),
        },
        body: JSON.stringify({ ...input, deviceId: getPersistentDeviceId() }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.account) {
        const error = data?.error || 'Could not create account.';
        this.state = { ...this.state, authLoading: false, authError: error };
        this.emitState();
        return { ok: false, error };
      }
      if (typeof data.token === 'string') this.saveToken(data.token);
      this.state = {
        ...this.state,
        account: data.account,
        notificationPreferences: data.notificationPreferences || null,
        authLoading: false,
        authError: null,
      };
      this.emitState();
      await this.registerCurrentDevice();
      await this.flushOfflineQueue();
      this.connectRealtimeTransport();
      return { ok: true };
    } catch (err: any) {
      const error = err?.message || 'Network error while creating account.';
      this.state = { ...this.state, authLoading: false, authError: error };
      this.emitState();
      return { ok: false, error };
    }
  }

  public async login(input: { email: string; password: string }): Promise<{ ok: boolean; error?: string }> {
    this.state = { ...this.state, authLoading: true, authError: null };
    this.emitState();
    try {
      const res = await fetch('/api/account/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Jarvis-Device-Id': getPersistentDeviceId(),
        },
        body: JSON.stringify({ ...input, deviceId: getPersistentDeviceId() }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.account) {
        const error = data?.error || 'Invalid email or password.';
        this.state = { ...this.state, authLoading: false, authError: error };
        this.emitState();
        return { ok: false, error };
      }
      if (typeof data.token === 'string') this.saveToken(data.token);
      this.state = {
        ...this.state,
        account: data.account,
        notificationPreferences: data.notificationPreferences || null,
        authLoading: false,
        authError: null,
      };
      this.emitState();
      await this.refreshSession();
      return { ok: true };
    } catch (err: any) {
      const error = err?.message || 'Network error while signing in.';
      this.state = { ...this.state, authLoading: false, authError: error };
      this.emitState();
      return { ok: false, error };
    }
  }

  public async logout(): Promise<void> {
    try {
      await fetch('/api/account/logout', {
        method: 'POST',
        credentials: 'include',
        headers: this.getAuthHeaders(),
      });
    } catch {
      // ignore offline logout error
    }
    this.saveToken(null);
    this.disconnectTransport();
    this.state = {
      ...this.state,
      account: null,
      devices: [],
      notificationPreferences: null,
      connectedTransport: 'signed_out',
      authError: null,
    };
    this.emitState();
  }

  public async registerCurrentDevice(customName?: string): Promise<void> {
    if (!this.state.account) return;
    try {
      const res = await fetch('/api/devices', {
        method: 'POST',
        credentials: 'include',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          deviceId: getPersistentDeviceId(),
          deviceName: customName || getDeviceDisplayName(),
          platform: detectClientPlatform(),
        }),
      });
      if (res.ok) {
        const data: any = await res.json();
        if (Array.isArray(data?.devices)) {
          this.state = { ...this.state, devices: data.devices };
          this.emitState();
        }
      }
    } catch {
      // ignore offline
    }
  }

  public async removeDevice(deviceId: string): Promise<boolean> {
    if (!this.state.account) return false;
    try {
      const res = await fetch(`/api/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: this.getAuthHeaders(),
      });
      if (res.ok) {
        this.state = {
          ...this.state,
          devices: this.state.devices.filter((d) => d.id !== deviceId),
        };
        this.emitState();
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  public async updateNotificationPreferences(
    patch: Partial<Omit<NotificationPreferencesRecord, 'userId' | 'updatedAt'>>
  ): Promise<NotificationPreferencesRecord | null> {
    if (!this.state.account) return null;
    try {
      const res = await fetch('/api/notifications/preferences', {
        method: 'PUT',
        credentials: 'include',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data: any = await res.json();
        if (data?.preferences) {
          this.state = { ...this.state, notificationPreferences: data.preferences };
          this.emitState();
          return data.preferences;
        }
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async enqueueOrPushMutation(
    entityType: SyncEntityType,
    entityId: string,
    action: 'upsert' | 'delete',
    payload: Record<string, any> = {}
  ): Promise<void> {
    const mutation: OfflineSyncMutation = {
      entityType,
      entityId,
      action,
      payload,
      clientMutationId: `mut_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`,
      originDeviceId: getPersistentDeviceId(),
      updatedAt: new Date().toISOString(),
    };

    if (!this.state.account || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const nextQueue = [...this.loadOfflineQueue(), mutation];
      this.saveOfflineQueue(nextQueue);
      return;
    }

    try {
      const res = await fetch('/api/sync/push', {
        method: 'POST',
        credentials: 'include',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(mutation),
      });
      if (!res.ok) throw new Error('sync push failed');
      const data: any = await res.json();
      if (typeof data?.latestSeq === 'number' && data.latestSeq > this.state.latestSeq) {
        this.state.latestSeq = data.latestSeq;
        this.saveLastSeq(data.latestSeq);
      }
      this.state.lastSyncedAt = new Date().toISOString();
      this.emitState();
    } catch {
      const nextQueue = [...this.loadOfflineQueue(), mutation];
      this.saveOfflineQueue(nextQueue);
    }
  }

  public async flushOfflineQueue(): Promise<void> {
    if (!this.state.account || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    const queue = this.loadOfflineQueue();
    if (queue.length === 0) return;

    try {
      const res = await fetch('/api/sync/push', {
        method: 'POST',
        credentials: 'include',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          originDeviceId: getPersistentDeviceId(),
          mutations: queue.slice(0, 50),
        }),
      });
      if (res.ok) {
        const remaining = queue.slice(50);
        this.saveOfflineQueue(remaining);
        this.state.lastSyncedAt = new Date().toISOString();
        this.emitState();
      }
    } catch {
      // keep queued for next online window
    }
  }

  public async pullMissedEvents(): Promise<SyncEventRecord[]> {
    if (!this.state.account) return [];
    try {
      const res = await fetch(`/api/sync/events?sinceSeq=${this.state.latestSeq}&limit=100`, {
        method: 'GET',
        credentials: 'include',
        headers: this.getAuthHeaders(),
        cache: 'no-store',
      });
      if (!res.ok) return [];
      const data: any = await res.json();
      const events: SyncEventRecord[] = Array.isArray(data?.events) ? data.events : [];
      for (const ev of events) {
        this.emitSyncEvent(ev);
      }
      if (typeof data?.latestSeq === 'number' && data.latestSeq > this.state.latestSeq) {
        this.state.latestSeq = data.latestSeq;
        this.saveLastSeq(data.latestSeq);
        this.emitState();
      }
      return events;
    } catch {
      return [];
    }
  }

  private disconnectTransport(): void {
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.sse) {
      try {
        this.sse.close();
      } catch {
        // ignore
      }
      this.sse = null;
    }
  }

  private connectRealtimeTransport(): void {
    if (typeof window === 'undefined' || !this.state.account) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.state = { ...this.state, connectedTransport: 'offline' };
      this.emitState();
      return;
    }
    this.disconnectTransport();

    const token = this.loadToken();
    const deviceId = getPersistentDeviceId();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/sync?deviceId=${encodeURIComponent(deviceId)}${
      token ? `&token=${encodeURIComponent(token)}` : ''
    }`;

    let opened = false;
    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.onopen = () => {
        opened = true;
        this.state = { ...this.state, connectedTransport: 'websocket' };
        this.emitState();
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data || '{}'));
          if (msg?.type === 'sync_event' && msg.event) {
            this.emitSyncEvent(msg.event);
          }
        } catch {
          // ignore
        }
      };
      ws.onerror = () => {
        if (!opened) {
          this.ws = null;
          this.connectSseFallback();
        }
      };
      ws.onclose = () => {
        this.ws = null;
        if (!opened) {
          this.connectSseFallback();
        } else if (this.state.account) {
          this.reconnectTimer = window.setTimeout(() => {
            this.connectRealtimeTransport();
          }, 5000);
        }
      };
    } catch {
      this.connectSseFallback();
    }
  }

  private connectSseFallback(): void {
    if (typeof window === 'undefined' || !this.state.account) return;
    if (this.sse) return;
    const deviceId = getPersistentDeviceId();
    const sseUrl = `/api/sync/stream?sinceSeq=${this.state.latestSeq}&deviceId=${encodeURIComponent(deviceId)}`;
    try {
      const es = new EventSource(sseUrl, { withCredentials: true });
      this.sse = es;
      es.addEventListener('connected', () => {
        this.state = { ...this.state, connectedTransport: 'sse' };
        this.emitState();
      });
      es.addEventListener('sync_event', (evt: MessageEvent) => {
        try {
          const msg = JSON.parse(String(evt.data || '{}'));
          if (msg?.event) this.emitSyncEvent(msg.event);
        } catch {
          // ignore
        }
      });
      es.onerror = () => {
        es.close();
        this.sse = null;
        if (this.state.account) {
          this.state = { ...this.state, connectedTransport: 'polling' };
          this.emitState();
        }
      };
    } catch {
      this.state = { ...this.state, connectedTransport: 'polling' };
      this.emitState();
    }
  }
}

export const hybridSyncClient = new HybridSyncClient();
