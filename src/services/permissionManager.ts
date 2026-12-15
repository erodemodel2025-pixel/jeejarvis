import type { PermissionId, PermissionItemState, PermissionStatusKind } from '../types';
import { getGmailAuthState, disconnectGmail } from './gmailAuthService';
import { companionClientService } from './companionClientService';
import { indexedDbStore } from './indexedDbStore';
import { requestNotificationPermissionSafely } from './platformBridge';

const STORAGE_FALLBACK_FOLDER_KEY = 'jeejarvis_fallback_folder_preview';
const STORAGE_PERMISSION_TIMESTAMP_KEY = 'jeejarvis_permission_timestamps';

export interface DirectoryEntryPreview {
  name: string;
  kind: 'file' | 'directory';
}

export interface DirectoryAccessSnapshot {
  granted: boolean;
  folderName: string | null;
  mode: 'file_system_access' | 'webkitdirectory_fallback' | 'none';
  entries: DirectoryEntryPreview[];
  supportedPicker: boolean;
  note: string;
}

function recordPermissionTimestamp(id: PermissionId): string {
  const now = new Date().toISOString();
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(STORAGE_PERMISSION_TIMESTAMP_KEY);
      const map = raw ? JSON.parse(raw) : {};
      map[id] = now;
      window.localStorage.setItem(STORAGE_PERMISSION_TIMESTAMP_KEY, JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
  }
  return now;
}

async function readDirectoryHandleEntries(handle: any, limit: number = 30): Promise<DirectoryEntryPreview[]> {
  const entries: DirectoryEntryPreview[] = [];
  if (!handle || typeof handle.values !== 'function') return entries;
  try {
    for await (const entry of handle.values()) {
      entries.push({
        name: String(entry?.name || 'item'),
        kind: entry?.kind === 'directory' ? 'directory' : 'file',
      });
      if (entries.length >= limit) break;
    }
  } catch {
    // ignore iteration errors
  }
  return entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1));
}

export function isFileSystemPickerSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as any).showDirectoryPicker === 'function';
}

export async function getDirectoryAccessSnapshot(): Promise<DirectoryAccessSnapshot> {
  const supportedPicker = isFileSystemPickerSupported();
  const handles = await indexedDbStore.getDirectoryHandles();
  if (handles.length > 0 && handles[0]?.handle) {
    const rec = handles[0];
    let perm: PermissionState = 'prompt';
    try {
      perm = await rec.handle.queryPermission?.({ mode: 'read' });
    } catch {
      perm = 'prompt';
    }
    const granted = perm === 'granted';
    const entries = granted ? await readDirectoryHandleEntries(rec.handle, 30) : [];
    return {
      granted,
      folderName: rec.name,
      mode: 'file_system_access',
      entries,
      supportedPicker,
      note: granted
        ? `Folder "${rec.name}" authorized (${entries.length} top-level entries indexed).`
        : `Folder "${rec.name}" saved; click Re-verify Folder to restore browser read permission.`,
    };
  }

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(STORAGE_FALLBACK_FOLDER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.folderName) {
          return {
            granted: true,
            folderName: String(parsed.folderName),
            mode: 'webkitdirectory_fallback',
            entries: Array.isArray(parsed.entries) ? parsed.entries : [],
            supportedPicker,
            note: `Folder "${parsed.folderName}" loaded via read-only file list fallback.`,
          };
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    granted: false,
    folderName: null,
    mode: 'none',
    entries: [],
    supportedPicker,
    note: supportedPicker
      ? 'No workspace folder selected yet. Web apps only access folders you explicitly pick.'
      : 'Native directory picker is restricted in this browser/iframe; you can still attach a folder via fallback picker.',
  };
}

/**
 * Queries real browser / service permission states without EVER triggering a permission popup.
 */
export async function inspectAllPermissions(): Promise<PermissionItemState[]> {
  const now = new Date().toISOString();

  // 1. Notifications
  let notifStatus: PermissionStatusKind = 'unavailable';
  let notifLabel = 'Unsupported';
  if (typeof window !== 'undefined' && 'Notification' in window) {
    const perm = Notification.permission;
    notifStatus = perm === 'granted' ? 'granted' : perm === 'denied' ? 'denied' : 'prompt';
    notifLabel = perm === 'granted' ? 'Granted' : perm === 'denied' ? 'Denied in Browser' : 'Not Requested';
  }

  // 2. Microphone (passive query ONLY; never calls getUserMedia automatically)
  let micStatus: PermissionStatusKind = 'prompt';
  let micLabel = 'Prompt on Use';
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    micStatus = 'unavailable';
    micLabel = 'Unavailable';
  } else if (navigator.permissions?.query) {
    try {
      const statusObj = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      micStatus = statusObj.state === 'granted' ? 'granted' : statusObj.state === 'denied' ? 'denied' : 'prompt';
      micLabel =
        statusObj.state === 'granted'
          ? 'Granted'
          : statusObj.state === 'denied'
          ? 'Blocked in Browser'
          : 'Not Granted Yet';
    } catch {
      micStatus = 'prompt';
      micLabel = 'Prompt on Click';
    }
  }

  // 3. Directory / Workspace Folder Access
  const dirSnap = await getDirectoryAccessSnapshot();
  const dirStatus: PermissionStatusKind = dirSnap.granted
    ? 'granted'
    : !dirSnap.supportedPicker
    ? 'prompt'
    : 'prompt';
  const dirLabel = dirSnap.granted
    ? `Granted (${dirSnap.folderName || 'Folder'})`
    : dirSnap.supportedPicker
    ? 'Not Selected'
    : 'Fallback Picker Ready';

  // 4. Persistent Storage & Cache
  let storageStatus: PermissionStatusKind = 'prompt';
  let storageLabel = 'Standard Browser Storage';
  let storageDetail = '';
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      const usedMb = est.usage ? (est.usage / (1024 * 1024)).toFixed(2) : '0.00';
      const quotaMb = est.quota ? Math.round(est.quota / (1024 * 1024)) : null;
      const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
      storageStatus = persisted ? 'granted' : 'prompt';
      storageLabel = persisted ? 'Persistent Storage Granted' : 'Best-Effort Storage';
      storageDetail = quotaMb ? `${usedMb} MB used of ~${quotaMb} MB quota` : `${usedMb} MB used`;
    } catch {
      // ignore storage estimate error
    }
  } else {
    storageStatus = 'unavailable';
    storageLabel = 'Unavailable';
  }

  // 5. Gmail / Calendar OAuth
  const gmail = getGmailAuthState();
  const gmailStatus: PermissionStatusKind = gmail.connected
    ? 'connected'
    : gmail.configured === false
    ? 'not_configured'
    : 'prompt';
  const gmailLabel = gmail.connected
    ? `Connected (${gmail.canSend ? 'Read + Send' : 'Read-Only'}${gmail.canReadCalendar ? ' + Calendar' : ''})`
    : gmail.configured === false
    ? 'OAuth Not Configured'
    : 'Not Connected';

  // 6. Local Windows Companion
  const companion = companionClientService.getState();
  const companionStatus: PermissionStatusKind = companion.online
    ? 'connected'
    : companion.paired
    ? 'prompt'
    : 'not_configured';
  const companionLabel = companion.online
    ? `Online (${companion.url})`
    : companion.paired
    ? 'Paired (Offline)'
    : 'Not Paired';

  return [
    {
      id: 'notifications',
      title: 'Desktop & Gmail Notifications',
      status: notifStatus,
      statusLabel: notifLabel,
      purpose: 'Show alerts for reminders and opt-in unread Gmail notifications.',
      limitationNote: 'Browsers require an explicit user click and will not prompt inside blocked iframes.',
      revokeInstructions: 'Browser Site Settings → Notifications → Block / Reset.',
      lastCheckedAt: now,
    },
    {
      id: 'microphone',
      title: 'Voice Microphone',
      status: micStatus,
      statusLabel: micLabel,
      purpose: 'Hands-free voice questions, wake word, and speech recognition.',
      limitationNote: 'Testing opens the mic briefly and closes all audio tracks immediately afterward.',
      revokeInstructions: 'Browser Site Settings → Microphone → Block / Reset.',
      lastCheckedAt: now,
    },
    {
      id: 'directory',
      title: 'Selected Folder / Workspace Access',
      status: dirStatus,
      statusLabel: dirLabel,
      purpose: 'Browse and inspect files inside a folder you explicitly choose.',
      limitationNote: 'Web sandboxes cannot scan your whole hard drive silently; Chromium File System Access or a read-only folder picker is used.',
      revokeInstructions: 'Click Revoke Folder here or clear Site Permissions in your browser.',
      lastCheckedAt: now,
      detail: dirSnap.note,
    },
    {
      id: 'storage',
      title: 'Browser Storage & Local Cache',
      status: storageStatus,
      statusLabel: storageLabel,
      purpose: 'Store saved preferences, notes, voice selection, and offline records cleanly.',
      limitationNote: 'Eviction protection depends on your browser storage quota policy.',
      revokeInstructions: 'Click Clear App Cache or clear site data from browser settings.',
      lastCheckedAt: now,
      detail: storageDetail,
    },
    {
      id: 'gmail',
      title: 'Google Gmail & Calendar OAuth',
      status: gmailStatus,
      statusLabel: gmailLabel,
      purpose: 'Read inbox/starred/sent mail, draft replies, and send only with explicit confirmation.',
      limitationNote: 'Connects least-privilege read-only first unless you opt in to Send or Calendar.',
      revokeInstructions: 'Click Disconnect here or revoke access at myaccount.google.com/permissions.',
      lastCheckedAt: now,
      detail: gmail.user?.email || undefined,
    },
    {
      id: 'companion',
      title: 'Local Windows Companion Bridge',
      status: companionStatus,
      statusLabel: companionLabel,
      purpose: 'Required for safe OS-level actions (launching approved desktop apps, local PC actions) with token pairing.',
      limitationNote: 'Browser apps alone cannot control Windows OS settings without pairing the local companion agent.',
      revokeInstructions: 'Click Unpair Companion in Settings.',
      lastCheckedAt: now,
      detail: companion.online ? companion.url : undefined,
    },
  ];
}

export async function requestNotificationPermissionFromUser(): Promise<{
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  message: string;
}> {
  recordPermissionTimestamp('notifications');
  const perm = await requestNotificationPermissionSafely();
  if (perm === 'granted') {
    return { ok: true, permission: perm, message: 'Desktop notifications are enabled.' };
  }
  if (perm === 'denied') {
    return {
      ok: false,
      permission: perm,
      message: 'Notifications are blocked in your browser settings. Enable them from the address-bar lock icon.',
    };
  }
  if (perm === 'unsupported') {
    return { ok: false, permission: perm, message: 'Browser Notification API is not supported here.' };
  }
  return { ok: false, permission: perm, message: 'Notification permission prompt was dismissed.' };
}

export async function requestAndVerifyMicrophone(): Promise<{
  ok: boolean;
  message: string;
}> {
  recordPermissionTimestamp('microphone');
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { ok: false, message: 'Microphone capture API is unavailable in this browser.' };
  }
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const tracks = stream.getAudioTracks();
    const label = tracks[0]?.label || 'Default microphone';
    return {
      ok: true,
      message: `Microphone verified (${label}). Audio stream closed cleanly.`,
    };
  } catch (err: any) {
    const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
    return {
      ok: false,
      message: denied
        ? 'Microphone access was denied. Enable Microphone permission in your browser site settings.'
        : err?.message || 'Could not access microphone device.',
    };
  } finally {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
  }
}

export async function requestWorkspaceDirectoryAccess(): Promise<{
  ok: boolean;
  snapshot?: DirectoryAccessSnapshot;
  needsFallbackInput?: boolean;
  message: string;
}> {
  recordPermissionTimestamp('directory');
  if (!isFileSystemPickerSupported()) {
    return {
      ok: false,
      needsFallbackInput: true,
      message: 'Direct folder picker is unavailable here; using read-only folder upload picker.',
    };
  }
  try {
    const dirHandle = await (window as any).showDirectoryPicker({ mode: 'read' });
    const perm = await dirHandle.requestPermission?.({ mode: 'read' });
    if (perm && perm !== 'granted') {
      return { ok: false, message: 'Folder read permission was not granted.' };
    }
    const id = `folder:${dirHandle.name || 'workspace'}`;
    await indexedDbStore.saveDirectoryHandle({
      id,
      name: dirHandle.name || 'Workspace Folder',
      handle: dirHandle,
      updatedAt: Date.now(),
    });
    const snapshot = await getDirectoryAccessSnapshot();
    return {
      ok: true,
      snapshot,
      message: `Authorized folder "${dirHandle.name}" (${snapshot.entries.length} top-level entries).`,
    };
  } catch (err: any) {
    const cancelled = err?.name === 'AbortError';
    return {
      ok: false,
      needsFallbackInput: !cancelled && err?.name === 'SecurityError',
      message: cancelled
        ? 'Folder selection cancelled.'
        : err?.name === 'SecurityError'
        ? 'Browser sandbox blocked showDirectoryPicker in this iframe; using read-only folder picker instead.'
        : err?.message || 'Unable to open folder picker.',
    };
  }
}

export async function saveWebkitDirectoryFallback(files: FileList | null): Promise<{
  ok: boolean;
  snapshot?: DirectoryAccessSnapshot;
  message: string;
}> {
  recordPermissionTimestamp('directory');
  if (!files || files.length === 0) {
    return { ok: false, message: 'No folder files were selected.' };
  }
  const firstRel = (files[0] as any)?.webkitRelativePath || files[0].name;
  const rootName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Selected Folder';
  const entries: DirectoryEntryPreview[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < files.length && entries.length < 30; i++) {
    const rel = String((files[i] as any).webkitRelativePath || files[i].name);
    const trimmed = rel.startsWith(`${rootName}/`) ? rel.slice(rootName.length + 1) : rel;
    const top = trimmed.split('/')[0] || trimmed;
    const isDir = trimmed.includes('/');
    const key = `${isDir ? 'd' : 'f'}:${top}`;
    if (!seen.has(key)) {
      seen.add(key);
      entries.push({ name: top, kind: isDir ? 'directory' : 'file' });
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        STORAGE_FALLBACK_FOLDER_KEY,
        JSON.stringify({ folderName: rootName, entries })
      );
    } catch {
      // ignore
    }
  }
  const snapshot = await getDirectoryAccessSnapshot();
  return {
    ok: true,
    snapshot,
    message: `Loaded read-only preview for "${rootName}" (${files.length} files).`,
  };
}

export async function reverifySavedDirectoryPermission(): Promise<{
  ok: boolean;
  snapshot?: DirectoryAccessSnapshot;
  message: string;
}> {
  const handles = await indexedDbStore.getDirectoryHandles();
  if (handles.length === 0 || !handles[0]?.handle) {
    return { ok: false, message: 'No saved directory handle to re-verify.' };
  }
  try {
    const perm = await handles[0].handle.requestPermission?.({ mode: 'read' });
    const snapshot = await getDirectoryAccessSnapshot();
    if (perm === 'granted') {
      return { ok: true, snapshot, message: `Folder "${handles[0].name}" access restored.` };
    }
    return { ok: false, snapshot, message: 'Folder read permission was denied.' };
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Unable to re-verify saved folder handle.' };
  }
}

export async function revokeWorkspaceDirectoryAccess(): Promise<void> {
  const handles = await indexedDbStore.getDirectoryHandles();
  for (const h of handles) {
    await indexedDbStore.removeDirectoryHandle(h.id);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_FALLBACK_FOLDER_KEY);
    } catch {
      // ignore
    }
  }
}

export async function requestPersistentBrowserStorage(): Promise<{ ok: boolean; persisted: boolean; message: string }> {
  recordPermissionTimestamp('storage');
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return { ok: false, persisted: false, message: 'Persistent storage request API is unavailable in this browser.' };
  }
  try {
    const persisted = await navigator.storage.persist();
    return {
      ok: persisted,
      persisted,
      message: persisted
        ? 'Persistent browser storage granted.'
        : 'Browser kept best-effort storage policy (no persistence lock granted).',
    };
  } catch {
    return { ok: false, persisted: false, message: 'Failed to request persistent browser storage.' };
  }
}

export async function clearLocalAppDataCache(): Promise<void> {
  await indexedDbStore.clearAllAppStores();
  if (typeof window !== 'undefined') {
    try {
      const preserveKeys = new Set([
        'jeejarvis_display_intro',
        'jeejarvis_onboarding_done',
        'jeejarvis_fish_voice_id',
        'jeejarvis_custom_fish_voices',
      ]);
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('jeejarvis_') && !preserveKeys.has(k)) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // ignore
    }
  }
}

export async function revokePermissionById(id: PermissionId): Promise<string> {
  if (id === 'directory') {
    await revokeWorkspaceDirectoryAccess();
    return 'Saved folder access revoked from app.';
  }
  if (id === 'gmail') {
    await disconnectGmail();
    return 'Google Gmail session disconnected.';
  }
  if (id === 'companion') {
    companionClientService.disconnect();
    return 'Windows companion bridge unpaired.';
  }
  if (id === 'storage') {
    await clearLocalAppDataCache();
    return 'Local app cache and IndexedDB stores cleared.';
  }
  return 'Browser-managed permissions (Notifications / Microphone) can be revoked anytime from your browser site settings icon.';
}
