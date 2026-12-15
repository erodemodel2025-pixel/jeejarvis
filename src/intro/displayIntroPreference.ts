export const DISPLAY_INTRO_STORAGE_KEY = 'jeejarvis_display_intro';
export const DISPLAY_INTRO_SESSION_KEY = 'jeejarvis_intro_played_session';
export const ONBOARDING_DONE_STORAGE_KEY = 'jeejarvis_onboarding_done';

/**
 * Display Intro defaults to ENABLED on first visit (when unset in localStorage)
 * so new users experience the Rajini-style dot matrix + BGM intro once per session.
 * Setting it to false in Settings persists across future visits.
 */
export function readDisplayIntroPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(DISPLAY_INTRO_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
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

export function hasIntroPlayedThisSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(DISPLAY_INTRO_SESSION_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markIntroPlayedThisSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DISPLAY_INTRO_SESSION_KEY, 'true');
  } catch {
    // ignore storage errors
  }
}

export function clearIntroPlayedThisSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(DISPLAY_INTRO_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export function hasCompletedFirstRunOnboarding(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(ONBOARDING_DONE_STORAGE_KEY) === 'true';
  } catch {
    return true;
  }
}

export function markFirstRunOnboardingCompleted(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ONBOARDING_DONE_STORAGE_KEY, 'true');
  } catch {
    // ignore
  }
}

export function resetFirstRunOnboarding(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ONBOARDING_DONE_STORAGE_KEY);
  } catch {
    // ignore
  }
}
