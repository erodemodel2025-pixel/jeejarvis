export const DISPLAY_INTRO_STORAGE_KEY = 'jeejarvis_display_intro';

export function readDisplayIntroPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DISPLAY_INTRO_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeDisplayIntroPreference(enabled: boolean): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(DISPLAY_INTRO_STORAGE_KEY, enabled ? 'true' : 'false');
    return true;
  } catch {
    return false;
  }
}
