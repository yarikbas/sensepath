import { InjectionToken } from '@angular/core';

/**
 * Port for keeping the refresh token between visits.
 * The access token is never persisted: it lives in memory only.
 */
export interface TokenStorage {
  getRefreshToken(): string | null;
  setRefreshToken(token: string): void;
  clear(): void;
}

const KEY = 'sensepath.refreshToken';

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
  getRefreshToken(): string | null {
    return this.token;
  }
  setRefreshToken(token: string): void {
    this.token = token;
  }
  clear(): void {
    this.token = null;
  }
}

export const TOKEN_STORAGE = new InjectionToken<TokenStorage>('TOKEN_STORAGE', {
  providedIn: 'root',
  factory: () => new LocalTokenStorage(),
});
