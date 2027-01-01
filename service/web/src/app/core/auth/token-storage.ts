import { InjectionToken } from '@angular/core';

/**
 * Port for keeping the refresh token between visits.
 * The access token is never persisted: it lives in memory only.
 *
 * The stored session binds the refresh token to the account it belongs to, so a tab that is showing one
 * account never silently adopts a session another tab started for a different account (the refresh token
 * is shared across tabs of the browser). The token itself is kept in its own key as a plain string, the
 * same shape an older version of the app reads and writes, so during an upgrade a still-open old tab can
 * keep refreshing instead of misreading the value and clearing a newer tab's session.
 */
export interface TokenStorage {
  getRefreshToken(): string | null;
  /** Stores the refresh token together with the account it belongs to, as one bound session. */
  setRefreshToken(token: string, accountId?: string | null): void;
  /** The account the stored session belongs to, or null when unknown (e.g. a token from an older version). */
  getAccountId(): string | null;
  clear(): void;
  /** Another tab of this browser has signed out. Returns how to stop listening. */
  onCleared(listener: () => void): () => void;
}

// The token keeps its historic key and plain-string shape so older tabs stay compatible during an upgrade.
const KEY = 'sensepath.refreshToken';
// The owning account lives in a separate key an older tab ignores. It records the exact token it belongs to,
// so if an older tab rewrites only the token key, the now-mismatched owner is treated as unknown, not trusted.
const ACCOUNT_KEY = 'sensepath.refreshOwner';

interface OwnerRecord {
  t: string;
  a: string;
}

/** Adapter: browser localStorage (survives reloads and PWA restarts). */
export class LocalTokenStorage implements TokenStorage {
  getRefreshToken(): string | null {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  }

  setRefreshToken(token: string, accountId: string | null = null): void {
    try {
      localStorage.setItem(KEY, token);
      if (accountId === null) {
        localStorage.removeItem(ACCOUNT_KEY);
      } else {
        localStorage.setItem(
          ACCOUNT_KEY,
          JSON.stringify({ t: token, a: accountId } satisfies OwnerRecord),
        );
      }
    } catch {
      // Storage may be blocked (private mode); the session then lasts until reload.
    }
  }

  getAccountId(): string | null {
    try {
      const token = localStorage.getItem(KEY);
      const raw = localStorage.getItem(ACCOUNT_KEY);
      if (token === null || raw === null) {
        return null;
      }
      const record: unknown = JSON.parse(raw);
      // Trust the owner only when it still describes the token actually stored now. If an older tab (or
      // another version) replaced the token without the owner, the mismatch reads as unknown owner.
      return record &&
        typeof record === 'object' &&
        (record as OwnerRecord).t === token &&
        typeof (record as OwnerRecord).a === 'string'
        ? (record as OwnerRecord).a
        : null;
    } catch {
      return null;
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

  onCleared(listener: () => void): () => void {
    // The browser tells only the other tabs; without a key the whole storage was emptied.
    const heard = ({ key, newValue }: StorageEvent) => {
      if ((key === KEY && newValue === null) || key === null) {
        listener();
      }
    };
    window.addEventListener('storage', heard);
    return () => window.removeEventListener('storage', heard);
  }
}

/** Adapter for tests and for browsers where storage is unavailable. */
export class MemoryTokenStorage implements TokenStorage {
  private token: string | null = null;
  private account: string | null = null;
  private readonly listeners = new Set<() => void>();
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
  onCleared(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  /** What another tab would do. */
  clearElsewhere(): void {
    this.clear();
    this.listeners.forEach((listener) => listener());
  }
}

export const TOKEN_STORAGE = new InjectionToken<TokenStorage>('TOKEN_STORAGE', {
  providedIn: 'root',
  factory: () => new LocalTokenStorage(),
});
