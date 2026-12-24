import { InjectionToken } from '@angular/core';

/**
 * Port for keeping the refresh token between visits.
 * The access token is never persisted: it lives in memory only.
 *
 * The stored session binds the refresh token to the account it belongs to, as one record,
 * so a tab that is showing one account never silently adopts a session another tab started
 * for a different account (the refresh token is shared across tabs of the browser).
 */
export interface TokenStorage {
  getRefreshToken(): string | null;
  /** Stores the refresh token together with the account it belongs to, as one bound record. */
  setRefreshToken(token: string, accountId?: string | null): void;
  /** The account the stored session belongs to, or null when unknown (e.g. a token from an older version). */
  getAccountId(): string | null;
  clear(): void;
}

const KEY = 'sensepath.refreshToken';

interface StoredSession {
  t: string;
  a: string | null;
}

/** Parses a stored value, tolerating a bare token written by an older version. */
function parse(raw: string): StoredSession {
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object' && typeof (value as StoredSession).t === 'string') {
      const session = value as StoredSession;
      return { t: session.t, a: typeof session.a === 'string' ? session.a : null };
    }
  } catch {
    // Not JSON: a bare refresh token stored before the account was bound.
  }
  return { t: raw, a: null };
}

/** Adapter: browser localStorage (survives reloads and PWA restarts). */
export class LocalTokenStorage implements TokenStorage {
  getRefreshToken(): string | null {
    try {
      const raw = localStorage.getItem(KEY);
      return raw === null ? null : parse(raw).t;
    } catch {
      return null;
    }
  }

  setRefreshToken(token: string, accountId: string | null = null): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ t: token, a: accountId } satisfies StoredSession));
    } catch {
      // Storage may be blocked (private mode); the session then lasts until reload.
    }
  }

  getAccountId(): string | null {
    try {
      const raw = localStorage.getItem(KEY);
      return raw === null ? null : parse(raw).a;
    } catch {
      return null;
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // ignore
    }
  }
}

/** Adapter for tests and for browsers where storage is unavailable. */
export class MemoryTokenStorage implements TokenStorage {
  private token: string | null = null;
  private account: string | null = null;
  getRefreshToken(): string | null {
    return this.token;
  }
  setRefreshToken(token: string, accountId: string | null = null): void {
    this.token = token;
    this.account = accountId;
  }
  getAccountId(): string | null {
    return this.account;
  }
  clear(): void {
    this.token = null;
    this.account = null;
  }
}

export const TOKEN_STORAGE = new InjectionToken<TokenStorage>('TOKEN_STORAGE', {
  providedIn: 'root',
  factory: () => new LocalTokenStorage(),
});
