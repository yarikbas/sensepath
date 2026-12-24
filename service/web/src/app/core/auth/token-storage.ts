import { InjectionToken } from '@angular/core';

/**
 * Port for keeping the refresh token between visits.
 * The access token is never persisted: it lives in memory only.
 *
 * The stored session also remembers which account it belongs to, so a tab that
 * is showing one account never silently adopts a session another tab started
 * for a different account (the refresh token is shared across tabs of the browser).
 */
export interface TokenStorage {
  getRefreshToken(): string | null;
  setRefreshToken(token: string): void;
  /** The account the stored session belongs to, or null when unknown. */
  getAccountId(): string | null;
  /** Records which account the stored session belongs to, set once the profile is known. */
  rememberAccount(accountId: string): void;
  clear(): void;
}

const KEY = 'sensepath.refreshToken';
const ACCOUNT_KEY = 'sensepath.account';

/** Adapter: browser localStorage (survives reloads and PWA restarts). */
export class LocalTokenStorage implements TokenStorage {
  getRefreshToken(): string | null {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  }

  setRefreshToken(token: string): void {
    try {
      localStorage.setItem(KEY, token);
    } catch {
      // Storage may be blocked (private mode); the session then lasts until reload.
    }
  }

  getAccountId(): string | null {
    try {
      return localStorage.getItem(ACCOUNT_KEY);
    } catch {
      return null;
    }
  }

  rememberAccount(accountId: string): void {
    try {
      localStorage.setItem(ACCOUNT_KEY, accountId);
    } catch {
      // Storage may be blocked (private mode); the account check then does not apply.
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(ACCOUNT_KEY);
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
  setRefreshToken(token: string): void {
    this.token = token;
  }
  getAccountId(): string | null {
    return this.account;
  }
  rememberAccount(accountId: string): void {
    this.account = accountId;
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
