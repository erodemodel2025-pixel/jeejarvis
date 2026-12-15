import type { GmailMessageSummary, GmailNotificationSettings } from '../types';
import { gmailApiFetch } from './gmailAuthService';
import { sendCrossPlatformNotification } from './platformBridge';
import { soundEffects } from './soundEffects';

const STORAGE_GMAIL_NOTIF_KEY = 'jeejarvis_gmail_notif_settings';
const STORAGE_SEEN_IDS_KEY = 'jeejarvis_gmail_seen_ids';
const MAX_SEEN_IDS = 120;

export const DEFAULT_GMAIL_NOTIFICATION_SETTINGS: GmailNotificationSettings = {
  enabled: false,
  unreadOnly: true,
  senderFilter: '',
  soundEnabled: true,
  hidePreview: false,
  pollIntervalMs: 45_000,
};

export function readGmailNotificationSettings(): GmailNotificationSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_GMAIL_NOTIFICATION_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_GMAIL_NOTIF_KEY);
    if (!raw) return { ...DEFAULT_GMAIL_NOTIFICATION_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed?.enabled),
      unreadOnly: parsed?.unreadOnly !== false,
      senderFilter: typeof parsed?.senderFilter === 'string' ? parsed.senderFilter : '',
      soundEnabled: parsed?.soundEnabled !== false,
      hidePreview: Boolean(parsed?.hidePreview),
      pollIntervalMs:
        typeof parsed?.pollIntervalMs === 'number' && parsed.pollIntervalMs >= 15_000
          ? Math.min(300_000, parsed.pollIntervalMs)
          : 45_000,
    };
  } catch {
    return { ...DEFAULT_GMAIL_NOTIFICATION_SETTINGS };
  }
}

export function saveGmailNotificationSettings(
  patch: Partial<GmailNotificationSettings>
): GmailNotificationSettings {
  const next: GmailNotificationSettings = {
    ...readGmailNotificationSettings(),
    ...patch,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_GMAIL_NOTIF_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

function readSeenIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(STORAGE_SEEN_IDS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeSeenIds(ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = Array.from(ids).slice(-MAX_SEEN_IDS);
    window.localStorage.setItem(STORAGE_SEEN_IDS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

export function filterGmailNotificationCandidates(
  messages: GmailMessageSummary[],
  settings: GmailNotificationSettings,
  seenIds: Set<string>
): GmailMessageSummary[] {
  const filterTokens = settings.senderFilter
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return messages.filter((msg) => {
    if (!msg?.id || seenIds.has(msg.id)) return false;
    const isUnread = msg.unread ?? msg.isUnread ?? msg.labelIds?.includes('UNREAD') ?? false;
    if (settings.unreadOnly && !isUnread) return false;
    if (filterTokens.length > 0) {
      const hay = `${msg.from || ''} ${msg.subject || ''}`.toLowerCase();
      if (!filterTokens.some((tok) => hay.includes(tok))) return false;
    }
    return true;
  });
}

export function formatGmailAlertPayload(
  msg: GmailMessageSummary,
  hidePreview: boolean
): { title: string; body: string } {
  if (hidePreview) {
    return {
      title: 'New Gmail Message',
      body: 'A matching email arrived in your connected Gmail inbox.',
    };
  }
  const sender = msg.from ? msg.from.replace(/<[^>]+>/g, '').trim() : 'Gmail';
  const subject = msg.subject || '(No Subject)';
  return {
    title: `Mail from ${sender || 'Gmail'}`,
    body: msg.snippet ? `${subject} — ${msg.snippet.slice(0, 110)}` : subject,
  };
}

let isFirstSeed = true;

/**
 * Checks connected Gmail inbox for new matching messages.
 * First baseline poll seeds seen message IDs quietly so enabling alerts never spams old mail.
 */
export async function checkForNewGmailMessages(options: {
  gmailConnected: boolean;
  onAlert?: (info: { title: string; body: string; count: number; messageId?: string }) => void;
  forceSeedOnly?: boolean;
}): Promise<{ ok: boolean; newCount: number; error?: string }> {
  if (!options.gmailConnected) {
    return { ok: false, newCount: 0, error: 'Gmail is not connected.' };
  }

  const settings = readGmailNotificationSettings();
  const seenIds = readSeenIds();
  const labelParam = settings.unreadOnly ? 'INBOX,UNREAD' : 'INBOX';

  try {
    const res = await gmailApiFetch(`/api/gmail/messages?label=${encodeURIComponent(labelParam)}&maxResults=10`);
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      return { ok: false, newCount: 0, error: data?.error || 'Could not check Gmail notifications.' };
    }

    const list: GmailMessageSummary[] = Array.isArray(data.messages) ? data.messages : [];
    const hadBaseline = seenIds.size > 0 && !isFirstSeed;
    isFirstSeed = false;

    const candidates = filterGmailNotificationCandidates(list, settings, seenIds);
    for (const m of list) {
      if (m?.id) seenIds.add(m.id);
    }
    writeSeenIds(seenIds);

    if (options.forceSeedOnly || !hadBaseline) {
      return { ok: true, newCount: 0 };
    }

    if (candidates.length > 0) {
      const latest = candidates[0];
      const payload = formatGmailAlertPayload(latest, settings.hidePreview);
      if (settings.soundEnabled) {
        try {
          soundEffects.playSpeechStart();
        } catch {
          // ignore audio playback restrictions
        }
      }
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        void sendCrossPlatformNotification(
          payload.title,
          candidates.length > 1
            ? `${payload.body} (+${candidates.length - 1} more)`
            : payload.body
        );
      }
      options.onAlert?.({
        title: payload.title,
        body: payload.body,
        count: candidates.length,
        messageId: latest.id,
      });
    }

    return { ok: true, newCount: candidates.length };
  } catch (err: any) {
    return { ok: false, newCount: 0, error: err?.message || 'Gmail check failed.' };
  }
}

export async function triggerSampleGmailAlert(): Promise<{ ok: boolean; deliveredNative: boolean }> {
  const settings = readGmailNotificationSettings();
  const title = 'JEE JARVIS Gmail Alert Preview';
  const body = settings.hidePreview
    ? 'A matching email arrived in your connected Gmail inbox.'
    : 'Notifications are active for matching unread Gmail messages.';
  if (settings.soundEnabled) {
    try {
      soundEffects.playSpeechStart();
    } catch {
      // ignore
    }
  }
  const deliveredNative = await sendCrossPlatformNotification(title, body);
  return { ok: true, deliveredNative };
}
