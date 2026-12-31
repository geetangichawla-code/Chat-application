import type { AuthSession } from '../types';

const STORAGE_KEY = 'chatSession';

/** Reads the JWT payload without verifying it (the server remains the authority). */
export function isTokenExpired(token: string, skewMs = 5000): boolean {
  try {
    const payload = token.split('.')[1];
    if (!payload) return true;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const data = JSON.parse(atob(padded)) as { exp?: unknown };
    if (typeof data.exp !== 'number') return false;
    return data.exp * 1000 <= Date.now() + skewMs;
  } catch {
    return true;
  }
}

export function loadStoredSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof parsed.id !== 'number' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.token !== 'string' ||
      !parsed.username ||
      !parsed.token
    ) {
      clearStoredSession();
      return null;
    }
    if (isTokenExpired(parsed.token)) {
      clearStoredSession();
      return null;
    }
    return { id: parsed.id, username: parsed.username, token: parsed.token };
  } catch {
    return null;
  }
}

export function saveStoredSession(session: AuthSession): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Storage may be unavailable (private mode/quota); the in-memory session still works.
  }
}

export function clearStoredSession(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors on logout.
  }
}
