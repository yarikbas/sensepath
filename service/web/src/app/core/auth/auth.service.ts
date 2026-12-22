import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { IDENTITY_API, RegisterRequest, Role, TokenResponse, UserProfile } from './auth.models';
import { TOKEN_STORAGE } from './token-storage';

const REFRESH_LOCK = 'sensepath-refresh';

/**
 * Session state of the signed-in person.
 * - access token: memory only (short-lived, not reachable after reload);
 * - refresh token: TokenStorage port (rotated on every refresh by the identity service).
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly storage = inject(TOKEN_STORAGE);

  private readonly token = signal<string | null>(null);
  private readonly profile = signal<UserProfile | null>(null);
  private refreshInFlight: Promise<boolean> | null = null;

  readonly accessToken = this.token.asReadonly();
  readonly user = this.profile.asReadonly();
  readonly isAuthenticated = computed(() => this.token() !== null);
  readonly roles = computed<readonly Role[]>(() => this.profile()?.roles ?? []);

  hasAnyRole(roles: readonly Role[]): boolean {
    const mine = this.roles();
    return roles.some((r) => mine.includes(r));
  }

  async login(email: string, password: string): Promise<void> {
    const tokens = await firstValueFrom(
      this.http.post<TokenResponse>(`${IDENTITY_API}/auth/login`, { email, password }),
    );
    this.accept(tokens);
    await this.loadProfile();
  }

  /** Creates the account; the identity service then emails a link that sets the password. */
  async register(request: RegisterRequest): Promise<void> {
    await firstValueFrom(this.http.post(`${IDENTITY_API}/auth/register`, request));
  }

  /** Called from the link in a letter (new account or forgotten password); signs the person in. */
  async setPassword(userId: string, token: string, password: string): Promise<void> {
    const tokens = await firstValueFrom(
      this.http.post<TokenResponse>(`${IDENTITY_API}/auth/set-password`, {
        userId,
        token,
        password,
      }),
    );
    this.accept(tokens);
    await this.loadProfile();
  }

  /** The server answers the same way whether or not the address exists (no account enumeration). */
  async sendLink(email: string): Promise<void> {
    await firstValueFrom(this.http.post(`${IDENTITY_API}/auth/send-link`, { email }));
  }

  /**
   * Exchanges the stored refresh token for a new pair. Concurrent callers share one request, and tabs
   * take turns: the identity service treats a second use of the same token as theft.
   */
  refresh(): Promise<boolean> {
    this.refreshInFlight ??= this.inTurn(() => this.doRefresh()).finally(
      () => (this.refreshInFlight = null),
    );
    return this.refreshInFlight;
  }

  /** Called once at start-up: silently signs the person back in if a refresh token is stored. */
  async restoreSession(): Promise<void> {
    if (await this.refresh()) {
      try {
        await this.loadProfile();
      } catch (error) {
        this.forget(isRefusal(error));
      }
    }
  }

  async logout(): Promise<void> {
    const refreshToken = this.storage.getRefreshToken();
    this.forget();
    if (refreshToken) {
      try {
        await firstValueFrom(this.http.post(`${IDENTITY_API}/auth/logout`, { refreshToken }));
      } catch {
        // The token expires on its own; local logout must never fail.
      }
    }
  }

  /** What the person does on the site; it decides what the site shows them from now on. */
  async chooseRoles(roles: readonly Role[]): Promise<void> {
    await firstValueFrom(this.http.put(`${IDENTITY_API}/users/me/roles`, { roles }));
    await this.reloadRoles();
  }

  /** After the own roles changed: new tokens for the services, the new profile for the menu. */
  async reloadRoles(): Promise<void> {
    await this.refresh();
    await this.loadProfile();
  }

  /** Deletes the account and tells every service to delete its data; the session ends here. */
  async deleteAccount(password: string): Promise<void> {
    await firstValueFrom(this.http.post(`${IDENTITY_API}/users/me/delete`, { password }));
    this.forget();
  }

  private async inTurn(action: () => Promise<boolean>): Promise<boolean> {
    // Missing on plain http (except localhost) and in old browsers.
    const locks = navigator.locks as LockManager | undefined;
    return locks ? locks.request(REFRESH_LOCK, action) : action();
  }

  private async doRefresh(): Promise<boolean> {
    const refreshToken = this.storage.getRefreshToken();
    if (!refreshToken) {
      return false;
    }
    try {
      const tokens = await firstValueFrom(
        this.http.post<TokenResponse>(`${IDENTITY_API}/auth/refresh`, { refreshToken }),
      );
      this.accept(tokens);
      return true;
    } catch (error) {
      // A busy or unreachable server says nothing about the session: keep it and try again later.
      if (isRefusal(error)) {
        this.forget(this.storage.getRefreshToken() === refreshToken);
      }
      return false;
    }
  }

  private async loadProfile(): Promise<void> {
    this.profile.set(await firstValueFrom(this.http.get<UserProfile>(`${IDENTITY_API}/users/me`)));
  }

  private accept(tokens: TokenResponse): void {
    this.token.set(tokens.accessToken);
    this.storage.setRefreshToken(tokens.refreshToken);
  }

  private forget(forgetStored = true): void {
    this.token.set(null);
    this.profile.set(null);
    if (forgetStored) {
      this.storage.clear();
    }
  }
}

function isRefusal(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 401;
}
