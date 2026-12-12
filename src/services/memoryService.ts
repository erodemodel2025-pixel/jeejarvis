import {
  AdaptiveProfile,
  ConversationSummaryRecord,
  ConversationThreadMeta,
  UserMemory,
  UserPreferences,
} from '../types';
import { DEFAULT_USER_PREFERENCES } from '../config/modelConfig';
import { indexedDbStore, type IndexedMemoryItem } from './indexedDbStore';
import { hybridSyncClient } from './hybridSyncClient';

export interface ServerMemoryRecord {
  id: number;
  factKey: string;
  factValue: string;
  category: string;
  tags: string[];
  approvedByUser: boolean;
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEY = 'jarvis_approved_memory_v2';

const DEFAULT_MEMORY: UserMemory = {
  savedNotes: [],
  pinnedTopics: [],
  preferredLanguage: 'auto',
  lastActiveSession: Date.now(),
};

type MemoryListener = (memory: UserMemory) => void;

class MemoryService {
  private currentMemory: UserMemory;
  private cachedRecords: ServerMemoryRecord[] = [];
  private listeners: Set<MemoryListener> = new Set();
  private activeUserId: string = 'default';

  constructor() {
    this.currentMemory = this.loadFromStorage();
    void this.hydrateFromIndexedDb();
  }

  public setActiveUserId(userId: string | null | undefined): void {
    const clean = (userId || '').trim().toLowerCase().replace(/[^a-z0-9_.@-]/g, '').slice(0, 120) || 'default';
    if (this.activeUserId !== clean) {
      this.activeUserId = clean;
      void this.syncFromServer();
    }
  }

  public getActiveUserId(): string {
    return this.activeUserId;
  }

  private getScopedHeaders(extra?: Record<string, string>): Record<string, string> {
    return hybridSyncClient.getAuthHeaders({
      'X-Jarvis-User-Id': this.activeUserId,
      ...(extra || {}),
    });
  }

  private loadFromStorage(): UserMemory {
    if (typeof window === 'undefined') return { ...DEFAULT_MEMORY };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_MEMORY };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_MEMORY,
        ...parsed,
        savedNotes: Array.isArray(parsed?.savedNotes) ? parsed.savedNotes : [],
        lastActiveSession: Date.now(),
      };
    } catch {
      return { ...DEFAULT_MEMORY };
    }
  }

  private async hydrateFromIndexedDb(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      const idbMemories = await indexedDbStore.getAllMemories();
      const legacyNotes = this.currentMemory.savedNotes || [];
      if (idbMemories.length === 0 && legacyNotes.length > 0) {
        const migrated: IndexedMemoryItem[] = legacyNotes.map((n) => ({
          id: n.id,
          factKey: `note_${n.id}`,
          factValue: n.text,
          category: 'general',
          tags: [],
          updatedAt: n.timestamp || Date.now(),
        }));
        await indexedDbStore.putMemories(migrated);
      } else if (idbMemories.length > 0 && legacyNotes.length === 0) {
        this.currentMemory = {
          ...this.currentMemory,
          savedNotes: idbMemories.map((m) => ({
            id: m.id,
            text: m.factKey.startsWith('fact_') || m.factKey.startsWith('note_')
              ? m.factValue
              : `${m.factKey.replace(/_/g, ' ')}: ${m.factValue}`,
            timestamp: m.updatedAt,
          })),
        };
        this.notifyListeners();
      }
    } catch {
      // ignore IndexedDB unavailable
    }
  }

  private saveToStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentMemory));
      this.notifyListeners();
    } catch {
      // ignore storage errors
    }
  }

  public getMemory(): UserMemory {
    return { ...this.currentMemory };
  }

  public getCachedRecords(): ServerMemoryRecord[] {
    return [...this.cachedRecords];
  }

  public async syncFromServer(): Promise<ServerMemoryRecord[]> {
    if (typeof window === 'undefined') return [];
    try {
      const res = await fetch('/api/memory', {
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (!res.ok) return this.cachedRecords;
      const data = await res.json();
      const items: ServerMemoryRecord[] = Array.isArray(data?.memories) ? data.memories : [];
      this.cachedRecords = items;

      this.currentMemory = {
        ...this.currentMemory,
        savedNotes: items.map((m) => ({
          id: String(m.id),
          text: m.factKey.startsWith('fact_') ? m.factValue : `${m.factKey.replace(/_/g, ' ')}: ${m.factValue}`,
          timestamp: Date.parse(m.updatedAt) || Date.now(),
        })),
        lastActiveSession: Date.now(),
      };
      this.saveToStorage();

      await indexedDbStore.putMemories(
        items.map((m) => ({
          id: String(m.id),
          factKey: m.factKey,
          factValue: m.factValue,
          category: m.category || 'general',
          tags: Array.isArray(m.tags) ? m.tags : [],
          updatedAt: Date.parse(m.updatedAt) || Date.now(),
        })),
        true
      );
      return items;
    } catch {
      return this.cachedRecords;
    }
  }

  public async searchMemories(query: string, category?: string): Promise<ServerMemoryRecord[]> {
    const clean = query.trim();
    try {
      const params = new URLSearchParams();
      if (clean) params.set('q', clean);
      if (category) params.set('category', category);
      const res = await fetch(`/api/memory/search?${params.toString()}`, {
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.memories)) return data.memories;
      }
    } catch {
      // fall back to IndexedDB/local filtering
    }

    const lower = clean.toLowerCase();
    const idbItems = await indexedDbStore.getAllMemories();
    return idbItems
      .filter((m) => (!category || m.category === category) && (!lower || `${m.factKey} ${m.factValue} ${m.category}`.toLowerCase().includes(lower)))
      .map((m, idx) => ({
        id: Number(m.id) || idx + 1,
        factKey: m.factKey,
        factValue: m.factValue,
        category: m.category,
        tags: m.tags,
        approvedByUser: true,
        createdAt: new Date(m.updatedAt).toISOString(),
        updatedAt: new Date(m.updatedAt).toISOString(),
      }));
  }

  public async approveAndSaveFact(
    factText: string,
    category: string = 'general',
    tags: string[] = []
  ): Promise<ServerMemoryRecord | null> {
    const trimmed = factText.trim();
    if (!trimmed) return null;

    let factKey = `fact_${Date.now()}`;
    let factValue = trimmed;
    const eqMatch = trimmed.match(/^([A-Za-z0-9 _-]{2,40})\s*(?:is|:|=)\s*(.+)$/);
    if (eqMatch) {
      factKey = eqMatch[1].trim().toLowerCase().replace(/\s+/g, '_');
      factValue = eqMatch[2].trim();
    }

    try {
      const res = await fetch('/api/memory', {
        method: 'POST',
        credentials: 'include',
        headers: this.getScopedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ factKey, factValue, category, tags }),
      });
      if (res.ok) {
        const data = await res.json();
        await this.syncFromServer();
        return data.memory || null;
      }
    } catch {
      // fallback to local + IndexedDB + sync queue if offline
    }

    this.addNote(trimmed);
    await indexedDbStore.putMemories([
      {
        id: `local-${Date.now()}`,
        factKey,
        factValue,
        category,
        tags,
        updatedAt: Date.now(),
      },
    ]);
    void hybridSyncClient.enqueueOrPushMutation('memory', factKey, 'upsert', {
      factKey,
      factValue,
      category,
      tags,
    });
    return null;
  }

  public async editMemory(
    id: number,
    patch: { factKey?: string; factValue?: string; category?: string; tags?: string[] }
  ): Promise<ServerMemoryRecord | null> {
    try {
      const res = await fetch(`/api/memory/${encodeURIComponent(String(id))}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: this.getScopedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json();
        await this.syncFromServer();
        return data.memory || null;
      }
    } catch {
      if (patch.factKey) {
        void hybridSyncClient.enqueueOrPushMutation('memory', patch.factKey, 'upsert', patch);
      }
    }
    return null;
  }

  public async removeFact(idOrText: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/memory?target=${encodeURIComponent(idOrText)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        await indexedDbStore.deleteMemory(idOrText);
        await this.syncFromServer();
        return true;
      }
    } catch {
      void hybridSyncClient.enqueueOrPushMutation('memory', idOrText, 'delete', { target: idOrText });
    }
    return false;
  }

  public async clearAllMemories(): Promise<boolean> {
    try {
      const res = await fetch('/api/memory/clear', {
        method: 'POST',
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        await indexedDbStore.putMemories([], true);
        this.clearMemory();
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  public async loadPreferences(): Promise<UserPreferences> {
    try {
      const res = await fetch('/api/preferences', {
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.preferences) {
          await indexedDbStore.putPreference('user_preferences', data.preferences);
          return { ...DEFAULT_USER_PREFERENCES, ...data.preferences };
        }
      }
    } catch {
      // offline fallback to IndexedDB
    }
    const cached = await indexedDbStore.getPreference<UserPreferences>('user_preferences');
    return cached ? { ...DEFAULT_USER_PREFERENCES, ...cached } : { ...DEFAULT_USER_PREFERENCES };
  }

  public async savePreferences(patch: Partial<UserPreferences>): Promise<UserPreferences> {
    try {
      const res = await fetch('/api/preferences', {
        method: 'PATCH',
        credentials: 'include',
        headers: this.getScopedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.preferences) {
          await indexedDbStore.putPreference('user_preferences', data.preferences);
          return { ...DEFAULT_USER_PREFERENCES, ...data.preferences };
        }
      }
    } catch {
      void hybridSyncClient.enqueueOrPushMutation('preferences', 'preferences', 'upsert', patch as Record<string, any>);
    }
    const existing = await this.loadPreferences();
    const merged = { ...existing, ...patch };
    await indexedDbStore.putPreference('user_preferences', merged);
    return merged;
  }

  public async listConversations(): Promise<ConversationThreadMeta[]> {
    try {
      const res = await fetch('/api/conversations', {
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.conversations)) return data.conversations;
      }
    } catch {
      // ignore
    }
    return [];
  }

  public async listConversationsPaged(params?: {
    limit?: number;
    offset?: number;
    q?: string;
  }): Promise<{ conversations: ConversationThreadMeta[]; total: number; hasMore: boolean }> {
    try {
      const qs = new URLSearchParams();
      if (params?.limit) qs.set('limit', String(params.limit));
      if (params?.offset) qs.set('offset', String(params.offset));
      if (params?.q?.trim()) qs.set('q', params.q.trim());
      const res = await fetch(`/api/conversations?${qs.toString()}`, {
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        const conversations = Array.isArray(data?.conversations) ? data.conversations : [];
        return {
          conversations,
          total: typeof data?.total === 'number' ? data.total : conversations.length,
          hasMore: Boolean(data?.hasMore),
        };
      }
    } catch {
      // ignore
    }
    return { conversations: [], total: 0, hasMore: false };
  }

  public async renameConversation(sessionId: string, title: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(sessionId)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: this.getScopedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ title }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async deleteConversation(sessionId: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        await indexedDbStore.deleteConversation(sessionId);
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  public async exportWorkspaceData(): Promise<Record<string, any> | null> {
    try {
      const res = await fetch('/api/memory/export', {
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.exported || data;
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async getAdaptiveProfile(): Promise<AdaptiveProfile | null> {
    try {
      const res = await fetch('/api/profile/adaptive', {
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.profile || null;
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async resetAdaptiveProfile(): Promise<AdaptiveProfile | null> {
    try {
      const res = await fetch('/api/profile/adaptive', {
        method: 'DELETE',
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.profile || null;
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async getConversationSummary(sessionId: string): Promise<ConversationSummaryRecord | null> {
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(sessionId)}/summary`, {
        credentials: 'include',
        headers: this.getScopedHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.summary || null;
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async regenerateSummary(sessionId: string, useAi: boolean = true): Promise<ConversationSummaryRecord | null> {
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(sessionId)}/summarize`, {
        method: 'POST',
        credentials: 'include',
        headers: this.getScopedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ useAi }),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.summary || null;
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async saveConversationTurnLocally(
    sessionId: string,
    msg: { role: 'user' | 'assistant'; content: string; timestamp?: number },
    title?: string,
    summary?: string
  ): Promise<void> {
    const existing = await indexedDbStore.getConversation(sessionId);
    const messages = [
      ...(existing?.messages || []),
      { role: msg.role, content: msg.content, timestamp: msg.timestamp || Date.now() },
    ].slice(-60);
    await indexedDbStore.putConversation({
      sessionId,
      title: title || existing?.title || `Session ${sessionId.slice(-6)}`,
      summary: summary || existing?.summary || '',
      messages,
      updatedAt: Date.now(),
    });
  }

  public async clearLocalConversation(sessionId: string): Promise<void> {
    await indexedDbStore.deleteConversation(sessionId);
  }

  public addNote(text: string): void {
    if (!text.trim()) return;
    const newNote = {
      id: `note-${Date.now()}`,
      text: text.trim(),
      timestamp: Date.now(),
    };
    const currentNotes = this.currentMemory.savedNotes || [];
    this.currentMemory = {
      ...this.currentMemory,
      savedNotes: [newNote, ...currentNotes].slice(0, 50),
      lastActiveSession: Date.now(),
    };
    this.saveToStorage();
  }

  public clearMemory(): void {
    this.currentMemory = { ...DEFAULT_MEMORY, savedNotes: [], lastActiveSession: Date.now() };
    this.cachedRecords = [];
    this.saveToStorage();
  }

  public subscribe(listener: MemoryListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(): void {
    this.listeners.forEach((l) => l(this.getMemory()));
  }

  public getRelevantContextForQuery(query: string, activeTopic?: string | null): string {
    const notes = this.currentMemory.savedNotes || [];
    if (notes.length === 0) return '';
    const tokens = new Set(
      `${query} ${activeTopic || ''}`
        .toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );

    const scored = notes.map((n, idx) => {
      const lower = n.text.toLowerCase();
      let score = Math.max(0, 8 - idx);
      for (const tok of tokens) {
        if (lower.includes(tok)) score += 15;
      }
      return { text: n.text, score };
    });
    scored.sort((a, b) => b.score - a.score);

    return scored
      .slice(0, 8)
      .map((s) => `- ${s.text}`)
      .join('\n')
      .slice(0, 1100);
  }

  public getFormattedContextForPrompt(): string {
    const notes = this.currentMemory.savedNotes || [];
    if (notes.length === 0) return '';
    return notes
      .slice(0, 8)
      .map((n) => `- ${n.text}`)
      .join('\n')
      .slice(0, 1100);
  }
}

export const memoryService = new MemoryService();
