/**
 * JEE JARVIS 2.0 — Browser-to-Windows Local Companion Client Bridge
 *
 * Allows the web frontend (even when hosted at https://jeejarvis.ai.studio/)
 * to connect directly to http://127.0.0.1:8765 on the user's Windows PC.
 * Pairing token is stored STRICTLY in browser session memory (never hardcoded or saved to localStorage).
 */

import type { PcControlActionType } from '../types';

export interface CompanionBridgeState {
  url: string;
  paired: boolean;
  online: boolean;
  capabilities: string[];
  serviceName: string | null;
  lastError: string | null;
  systemSnapshot: any | null;
  lastCheckedAt: string | null;
}

const URL_STORAGE_KEY = 'jeejarvis_companion_url';

let memoryPairingToken: string | null = null;
let bridgeState: CompanionBridgeState = {
  url: typeof window !== 'undefined' ? localStorage.getItem(URL_STORAGE_KEY) || 'http://127.0.0.1:8765' : 'http://127.0.0.1:8765',
  paired: false,
  online: false,
  capabilities: [],
  serviceName: null,
  lastError: null,
  systemSnapshot: null,
  lastCheckedAt: null,
};

type CompanionListener = (state: CompanionBridgeState) => void;
const listeners = new Set<CompanionListener>();

function emit() {
  const snap = { ...bridgeState };
  listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // ignore
    }
  });
}

function isLoopbackUrl(url: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(url.trim().replace(/\/$/, ''));
}

export const companionClientService = {
  subscribe(listener: CompanionListener): () => void {
    listeners.add(listener);
    listener({ ...bridgeState });
    return () => listeners.delete(listener);
  },

  getState(): CompanionBridgeState {
    return { ...bridgeState };
  },

  hasPairingToken(): boolean {
    return Boolean(memoryPairingToken);
  },

  async connect(url: string, token: string): Promise<{ ok: boolean; error?: string; state: CompanionBridgeState }> {
    const cleanUrl = url.trim().replace(/\/$/, '') || 'http://127.0.0.1:8765';
    const cleanToken = token.trim();
    if (!isLoopbackUrl(cleanUrl)) {
      bridgeState = {
        ...bridgeState,
        online: false,
        paired: false,
        lastError: 'Companion URL must stay on http://127.0.0.1 or http://localhost for security.',
      };
      emit();
      return { ok: false, error: bridgeState.lastError || undefined, state: this.getState() };
    }
    if (!cleanToken) {
      return { ok: false, error: 'Pairing token matching JARVIS_COMPANION_TOKEN is required.', state: this.getState() };
    }

    bridgeState.url = cleanUrl;
    memoryPairingToken = cleanToken;
    try {
      localStorage.setItem(URL_STORAGE_KEY, cleanUrl);
    } catch {
      // ignore
    }
    const ok = await this.probe();
    return { ok, error: bridgeState.lastError || undefined, state: this.getState() };
  },

  disconnect(): void {
    memoryPairingToken = null;
    bridgeState = {
      ...bridgeState,
      paired: false,
      online: false,
      capabilities: [],
      serviceName: null,
      systemSnapshot: null,
      lastError: null,
    };
    emit();
  },

  async probe(): Promise<boolean> {
    if (!memoryPairingToken || !isLoopbackUrl(bridgeState.url)) {
      bridgeState = { ...bridgeState, paired: false, online: false };
      emit();
      return false;
    }
    try {
      const res = await fetch(`${bridgeState.url}/health`, {
        headers: { Authorization: `Bearer ${memoryPairingToken}` },
        signal: AbortSignal.timeout(2500),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        bridgeState = {
          ...bridgeState,
          paired: true,
          online: false,
          lastError: json?.error || `Companion HTTP ${res.status}`,
          lastCheckedAt: new Date().toISOString(),
        };
        emit();
        return false;
      }

      let sysData: any = null;
      try {
        const sysRes = await fetch(`${bridgeState.url}/pc/system`, {
          headers: { Authorization: `Bearer ${memoryPairingToken}` },
          signal: AbortSignal.timeout(2500),
        });
        if (sysRes.ok) sysData = await sysRes.json();
      } catch {
        // ignore optional telemetry sub-call error
      }

      bridgeState = {
        ...bridgeState,
        paired: true,
        online: true,
        capabilities: Array.isArray(json.capabilities) ? json.capabilities : [],
        serviceName: json.service || 'JEE JARVIS Local Companion',
        systemSnapshot: sysData,
        lastError: null,
        lastCheckedAt: new Date().toISOString(),
      };
      emit();
      return true;
    } catch (err: any) {
      bridgeState = {
        ...bridgeState,
        paired: Boolean(memoryPairingToken),
        online: false,
        lastError: err?.message || 'Unable to reach 127.0.0.1:8765 — start companion/jarvis_companion.py on your PC.',
        lastCheckedAt: new Date().toISOString(),
      };
      emit();
      return false;
    }
  },

  async call<T = any>(path: string, body?: any): Promise<{ ok: boolean; data?: T; error?: string }> {
    if (!memoryPairingToken) {
      return { ok: false, error: 'Local Windows Companion not paired.' };
    }
    try {
      const res = await fetch(`${bridgeState.url}${path}`, {
        method: body !== undefined ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${memoryPairingToken}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(5000),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        return { ok: false, error: json?.error || `Companion HTTP ${res.status}` };
      }
      return { ok: true, data: json as T };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Companion unreachable' };
    }
  },

  async executeApprovedAction(action: PcControlActionType, params: Record<string, any> = {}): Promise<{ ok: boolean; data?: any; message: string }> {
    switch (action) {
      case 'open_app': {
        const res = await this.call('/pc/open-app', { appId: params.appId || params.app });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'App action completed.' };
      }
      case 'close_app': {
        const res = await this.call('/pc/close-app', { appId: params.appId || params.app });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Close action completed.' };
      }
      case 'switch_app':
      case 'minimize_app':
      case 'maximize_app': {
        const mode = action === 'minimize_app' ? 'minimize' : action === 'maximize_app' ? 'maximize' : 'switch';
        const res = await this.call('/pc/window', { appId: params.appId || params.app, mode });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || `Window ${mode} completed.` };
      }
      case 'open_website': {
        const rawTarget = String(params.url || params.website || '').trim();
        const url = rawTarget.startsWith('http://') || rawTarget.startsWith('https://') ? rawTarget : rawTarget ? `https://${rawTarget}` : '';
        const res = await this.call('/pc/open-website', { url });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Website action completed.' };
      }
      case 'open_file': {
        const res = await this.call('/pc/open-file', { path: params.filePath || params.path });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'File open completed.' };
      }
      case 'open_folder': {
        const res = await this.call('/pc/open-folder', { path: params.folderPath || params.path });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Folder open completed.' };
      }
      case 'create_folder': {
        const res = await this.call('/pc/files/create-folder', { path: params.folderPath || params.path });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Folder created.' };
      }
      case 'create_file': {
        const res = await this.call('/pc/files/create-file', {
          path: params.filePath || params.path,
          content: params.content || '',
          overwrite: Boolean(params.overwrite),
        });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'File created.' };
      }
      case 'rename_file': {
        const res = await this.call('/pc/files/rename', { sourcePath: params.sourcePath, newName: params.newName });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Renamed.' };
      }
      case 'copy_file': {
        const res = await this.call('/pc/files/copy', { sourcePath: params.sourcePath, destPath: params.destPath, overwrite: Boolean(params.overwrite) });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Copied.' };
      }
      case 'move_file': {
        const res = await this.call('/pc/files/move', { sourcePath: params.sourcePath, destPath: params.destPath, overwrite: Boolean(params.overwrite) });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Moved.' };
      }
      case 'open_project':
      case 'run_project': {
        const res = await this.call('/pc/projects/run', { path: params.project?.path || params.path, mode: action === 'run_project' ? 'run' : 'open' });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Project action completed.' };
      }
      case 'volume_set':
      case 'volume_mute':
      case 'volume_unmute': {
        const res = await this.call('/pc/volume', { action, level: params.level ?? 75, muted: action === 'volume_mute' ? true : action === 'volume_unmute' ? false : Boolean(params.muted) });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Volume updated on Windows.' };
      }
      case 'brightness_set': {
        const res = await this.call('/pc/brightness', { level: params.level ?? 70 });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Brightness updated.' };
      }
      case 'keyboard_type':
      case 'keyboard_shortcut':
      case 'mouse_move':
      case 'mouse_scroll':
      case 'mouse_click':
      case 'mouse_double_click':
      case 'mouse_right_click': {
        const res = await this.call('/pc/input', { action, ...params });
        return { ok: res.ok, data: res.data, message: res.data?.message || res.error || 'Input action executed.' };
      }
      default:
        return { ok: false, message: `Unsupported browser-bridge action: ${action}` };
    }
  },

  async getActiveWindow(): Promise<{ ok: boolean; title?: string; processName?: string; pid?: number; error?: string }> {
    const res = await this.call<{ ok: boolean; title?: string; processName?: string; pid?: number; error?: string }>('/pc/active-window');
    return res.ok && res.data ? { ...res.data, ok: true } : { ok: false, error: res.error };
  },

  async inspectUi(limit = 15): Promise<{ ok: boolean; focused?: any; controls?: any[]; error?: string }> {
    const res = await this.call<{ ok: boolean; focused?: any; controls?: any[]; error?: string }>(`/pc/ui/inspect?limit=${limit}`);
    return res.ok && res.data ? { ok: true, focused: res.data.focused, controls: res.data.controls || [] } : { ok: false, error: res.error };
  },

  async readConfinedFile(path: string, maxChars = 8000): Promise<{ ok: boolean; content?: string; name?: string; truncated?: boolean; error?: string }> {
    const res = await this.call<{ ok: boolean; content?: string; name?: string; truncated?: boolean; error?: string }>('/pc/files/read', {
      path,
      maxChars,
    });
    return res.ok && res.data ? { ok: true, content: res.data.content, name: res.data.name, truncated: res.data.truncated } : { ok: false, error: res.error };
  },

  async findDuplicateFiles(directory = ''): Promise<{ ok: boolean; duplicateGroups?: any[]; reclaimableBytes?: number; error?: string }> {
    const res = await this.call<{ ok: boolean; duplicateGroups?: any[]; reclaimableBytes?: number; error?: string }>('/pc/files/duplicates', {
      directory,
    });
    return res.ok && res.data ? { ok: true, duplicateGroups: res.data.duplicateGroups || [], reclaimableBytes: res.data.reclaimableBytes || 0 } : { ok: false, error: res.error };
  },

  async capturePermittedScreen(permitted: boolean): Promise<{ ok: boolean; mimeType?: string; imageBase64?: string; width?: number; height?: number; error?: string }> {
    if (!permitted) {
      return { ok: false, error: 'Explicit user permission is required before capturing the screen.' };
    }
    const res = await this.call<{ ok: boolean; mimeType?: string; imageBase64?: string; width?: number; height?: number; error?: string }>('/pc/screen/capture', {
      permitted: true,
    });
    return res.ok && res.data ? { ...res.data, ok: true } : { ok: false, error: res.error };
  },

  async checkOllamaStatus(): Promise<{ ok: boolean; running: boolean; models: string[]; error?: string }> {
    if (memoryPairingToken && bridgeState.online) {
      const res = await this.call<{ ok: boolean; running: boolean; models: string[]; error?: string }>('/ollama/status');
      if (res.ok && res.data) {
        return {
          ok: true,
          running: Boolean(res.data.running),
          models: Array.isArray(res.data.models) ? res.data.models : [],
          error: res.data.error,
        };
      }
    }
    try {
      const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1500) });
      if (!res.ok) {
        return { ok: false, running: false, models: [], error: `Ollama HTTP ${res.status}` };
      }
      const data: any = await res.json().catch(() => ({}));
      const models = Array.isArray(data?.models) ? data.models.map((m: any) => String(m?.name || '')).filter(Boolean) : [];
      return { ok: true, running: true, models };
    } catch {
      return {
        ok: false,
        running: false,
        models: [],
        error: 'Ollama not detected on 127.0.0.1:11434. Start Ollama locally or connect the Windows Desktop Companion.',
      };
    }
  },

  async chatWithOllama(params: {
    model: string;
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  }): Promise<{ ok: boolean; reply?: string; model?: string; error?: string }> {
    if (memoryPairingToken && bridgeState.online) {
      const res = await this.call<{ ok: boolean; reply?: string; model?: string; error?: string }>('/ollama/chat', params);
      if (res.ok && res.data?.reply) {
        return { ok: true, reply: res.data.reply, model: res.data.model || params.model };
      }
      if (res.error) return { ok: false, error: res.error };
    }
    try {
      const res = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({ model: params.model, messages: params.messages, stream: false }),
      });
      if (!res.ok) {
        return { ok: false, error: `Ollama HTTP ${res.status}` };
      }
      const data: any = await res.json().catch(() => ({}));
      const reply = String(data?.message?.content || '').trim();
      if (!reply) return { ok: false, error: 'Ollama returned an empty response.' };
      return { ok: true, reply, model: params.model };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Unable to reach local Ollama on 127.0.0.1:11434.',
      };
    }
  },
};
