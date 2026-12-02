/**
 * JEE JARVIS 3.0 — Phase 4: Browser IndexedDB Persistence Store
 *
 * Provides offline-resilient client-side persistence across sessions for:
 * - memories (user notes, goals, study preferences)
 * - conversations (multi-turn transcripts + summaries)
 * - preferences (user & model router preferences cache)
 *
 * Degrades cleanly to no-ops if IndexedDB is unavailable (SSR / private browsing restrictions).
 */

const DB_NAME = 'jeejarvis_core_v1';
const DB_VERSION = 1;

export interface IndexedMemoryItem {
  id: string;
  factKey: string;
  factValue: string;
  category: string;
  tags: string[];
  updatedAt: number;
}

export interface IndexedConversationRecord {
  sessionId: string;
  title: string;
  summary: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string; timestamp: number }>;
  updatedAt: number;
}

class IndexedDbStore {
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  private open(): Promise<IDBDatabase | null> {
    if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('memories')) {
            db.createObjectStore('memories', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('conversations')) {
            db.createObjectStore('conversations', { keyPath: 'sessionId' });
          }
          if (!db.objectStoreNames.contains('preferences')) {
            db.createObjectStore('preferences', { keyPath: 'key' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  public async getAllMemories(): Promise<IndexedMemoryItem[]> {
    const db = await this.open();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('memories', 'readonly');
        const req = tx.objectStore('memories').getAll();
        req.onsuccess = () => {
          const items = Array.isArray(req.result) ? (req.result as IndexedMemoryItem[]) : [];
          resolve(items.sort((a, b) => b.updatedAt - a.updatedAt));
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  public async putMemories(items: IndexedMemoryItem[], clearExisting: boolean = false): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction('memories', 'readwrite');
        const store = tx.objectStore('memories');
        if (clearExisting) store.clear();
        for (const item of items) {
          store.put(item);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public async deleteMemory(id: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction('memories', 'readwrite');
        tx.objectStore('memories').delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public async getConversation(sessionId: string): Promise<IndexedConversationRecord | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('conversations', 'readonly');
        const req = tx.objectStore('conversations').get(sessionId);
        req.onsuccess = () => resolve((req.result as IndexedConversationRecord) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  public async putConversation(record: IndexedConversationRecord): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction('conversations', 'readwrite');
        tx.objectStore('conversations').put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public async deleteConversation(sessionId: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction('conversations', 'readwrite');
        tx.objectStore('conversations').delete(sessionId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public async getPreference<T>(key: string): Promise<T | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('preferences', 'readonly');
        const req = tx.objectStore('preferences').get(key);
        req.onsuccess = () => resolve(req.result ? (req.result.value as T) : null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  public async putPreference<T>(key: string, value: T): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction('preferences', 'readwrite');
        tx.objectStore('preferences').put({ key, value, updatedAt: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export const indexedDbStore = new IndexedDbStore();
