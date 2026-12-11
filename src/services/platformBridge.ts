/**
 * JEE JARVIS 2.0 — Cross-Platform Bridge (Web, Android/iOS PWA, Windows Tauri 2 Desktop)
 *
 * Detects the active runtime environment cleanly, persists a stable client device ID,
 * and delivers native notifications via Tauri when available or Service Worker / Web Notifications.
 */

import type { ClientPlatformType } from '../types';

const DEVICE_ID_STORAGE_KEY = 'jeejarvis_device_id_v1';
const DEVICE_NAME_STORAGE_KEY = 'jeejarvis_device_name_v1';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean((window as any).__TAURI_INTERNALS__ || (window as any).__TAURI__);
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
    Boolean((navigator as any)?.standalone)
  );
}

export function detectClientPlatform(): ClientPlatformType {
  if (typeof window === 'undefined') return 'web';
  if (isTauriRuntime()) return 'tauri_windows';
  const ua = (navigator.userAgent || '').toLowerCase();
  const isIos = /iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && navigator.maxTouchPoints > 1);
  const isAndroid = /android/.test(ua);
  if (isStandalonePWA()) {
    if (isAndroid) return 'pwa_android';
    if (isIos) return 'pwa_ios';
    return 'pwa_desktop';
  }
  return 'web';
}

export function getPersistentDeviceId(): string {
  if (typeof window === 'undefined') return 'dev_server';
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 6) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
        : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'dev_browser';
  }
}

export function getDeviceDisplayName(): string {
  if (typeof window === 'undefined') return 'J.A.R.V.I.S. Client';
  try {
    const custom = localStorage.getItem(DEVICE_NAME_STORAGE_KEY);
    if (custom && custom.trim()) return custom.trim().slice(0, 64);
  } catch {
    // ignore
  }
  const platform = detectClientPlatform();
  if (platform === 'tauri_windows') return 'Windows Desktop (Tauri)';
  const ua = (navigator.userAgent || '').toLowerCase();
  if (platform === 'pwa_android') return 'Android App (PWA)';
  if (platform === 'pwa_ios') return 'iPhone/iPad App (PWA)';
  if (platform === 'pwa_desktop') return 'Desktop App (PWA)';
  if (/android/.test(ua)) return 'Android Browser';
  if (/iphone|ipad|ipod/.test(ua)) return 'iOS Browser';
  if (/windows/.test(ua)) return 'Windows Browser';
  if (/mac/.test(ua)) return 'macOS Browser';
  return 'Web Browser';
}

export function setDeviceDisplayName(name: string): string {
  const clean = name.trim().slice(0, 64) || getDeviceDisplayName();
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(DEVICE_NAME_STORAGE_KEY, clean);
    } catch {
      // ignore
    }
  }
  return clean;
}

export function getPlatformBadgeLabel(platform: ClientPlatformType = detectClientPlatform()): string {
  switch (platform) {
    case 'tauri_windows':
      return 'Windows Desktop App';
    case 'pwa_android':
      return 'Android PWA';
    case 'pwa_ios':
      return 'iOS PWA';
    case 'pwa_desktop':
      return 'Desktop PWA';
    default:
      return 'Web Browser';
  }
}

export async function requestNotificationPermissionSafely(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined') return 'unsupported';
  if (isTauriRuntime()) return 'granted';
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const res = await Notification.requestPermission();
    return res === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function sendCrossPlatformNotification(title: string, body: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const cleanTitle = String(title || 'J.A.R.V.I.S.').slice(0, 100);
  const cleanBody = String(body || '').slice(0, 280);

  if (isTauriRuntime()) {
    try {
      const invoke = (window as any).__TAURI_INTERNALS__?.invoke || (window as any).__TAURI__?.core?.invoke;
      if (typeof invoke === 'function') {
        await invoke('send_desktop_notification', { title: cleanTitle, body: cleanBody });
        return true;
      }
    } catch {
      // fallback to web Notification
    }
  }

  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(cleanTitle, {
            body: cleanBody,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: 'jarvis-alert',
          });
          return true;
        }
      }
      new Notification(cleanTitle, { body: cleanBody, icon: '/pwa-192x192.png' });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
