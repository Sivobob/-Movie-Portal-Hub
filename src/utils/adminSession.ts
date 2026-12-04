import { auth } from '../firebase';
import { buildApiUrl } from './apiConfig';

const ADMIN_SESSION_STORAGE_KEY = 'mp_admin_session_token';
const LEGACY_UNLOCK_KEY = 'admin_unlocked_session';

export function clearLegacyAdminStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(LEGACY_UNLOCK_KEY);
  } catch {}
}

export function getStoredAdminSessionToken(): string {
  if (typeof window === 'undefined') return '';
  clearLegacyAdminStorage();
  try {
    return (sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setStoredAdminSessionToken(token: string): void {
  if (typeof window === 'undefined') return;
  clearLegacyAdminStorage();
  try {
    if (token && token.trim()) {
      sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, token.trim());
    }
  } catch {}
}

export function clearStoredAdminSessionToken(): void {
  if (typeof window === 'undefined') return;
  clearLegacyAdminStorage();
  try {
    sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
  } catch {}
}

export function hasAdminAccess(isFirebaseAdmin: boolean): boolean {
  return Boolean(isFirebaseAdmin || getStoredAdminSessionToken());
}

export async function getAdminAuthorizationHeader(): Promise<string | null> {
  try {
    const liveToken = await auth.currentUser?.getIdToken();
    if (liveToken) {
      return `Bearer ${liveToken}`;
    }
  } catch {}

  const sessionToken = getStoredAdminSessionToken();
  if (sessionToken) {
    return `Bearer ${sessionToken}`;
  }
  return null;
}

export async function unlockAdminWithPasscode(
  passcode: string
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = String(passcode || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Please enter the administrator passcode.' };
  }

  try {
    const resp = await fetch(buildApiUrl('/api/admin/unlock'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: trimmed }),
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data?.token) {
      setStoredAdminSessionToken(String(data.token));
      return { ok: true };
    }
    return {
      ok: false,
      error: data?.error || 'Incorrect administrator passcode or server unlock not configured.',
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach server for passcode verification. Sign in with an authorized admin account instead.',
    };
  }
}
