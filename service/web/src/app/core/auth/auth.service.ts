import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Observable, Subject, firstValueFrom } from 'rxjs';
import { SELF_CHOSEN } from './access';
import {
  IDENTITY_API,
  LetterResponse,
  RegisterRequest,
  Role,
  TokenResponse,
  UserProfile,
} from './auth.models';
import { Letter } from './letter';
import { TOKEN_STORAGE } from './token-storage';

const REFRESH_LOCK = 'sensepath-refresh';
const DEFAULT_MODES: readonly Role[] = ['admin', 'support', 'annotator', 'user', 'helper'];

/**
 * Session state of the signed-in person.
 * - access token: memory only (short-lived, not reachable after reload);
 * - refresh token: TokenStorage port (rotated on every refresh by the identity service).
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly storage = inject(TOKEN_STORAGE);
  private readonly letter = inject(Letter);

  private readonly token = signal<string | null>(null);
  private readonly profile = signal<UserProfile | null>(null);
  private refreshInFlight: Promise<boolean> | null = null;
  /**
   * The account this tab is operating as, taken from the access token's subject. Tab-local and
   * kept even after a rejected refresh clears the session, so a tab that refused another account's
   * session does not adopt it on the next 401. Cleared only on explicit sign-out or a dead session.
   */
  private sessionAccount: string | null = null;

  private readonly ended = new Subject<void>();
  /**
   * The session of a signed-in person ended on its own — a refresh the server refused, or another
   * tab that signed a different account into this browser — not an explicit sign-out. Something must
   * take the person to the login page and tell them, or a blind person is left on a dead page with
   * no sign that anything happened.
   */
  readonly sessionEnded: Observable<void> = this.ended.asObservable();

  readonly accessToken = this.token.asReadonly();
  readonly user = this.profile.asReadonly();
  readonly isAuthenticated = computed(() => this.token() !== null);
  /** A session is stored, but the server did not answer: the person looks signed out and is not. */
  readonly unreachable = signal(false);
  readonly roles = computed<readonly Role[]>(() => this.profile()?.roles ?? []);

  private readonly chosenMode = signal<Role | null>(null);
  /** The one role the site works for now: the last choice in this browser, else staff work, else the device. */
  readonly mode = computed<Role | null>(() => {
    const mine = this.roles();
    const chosen = this.chosenMode();
    return chosen && mine.includes(chosen)
      ? chosen
      : (DEFAULT_MODES.find((r) => mine.includes(r)) ?? null);
  });

  constructor() {
    const stop = this.storage.onCleared(() => this.signedOutElsewhere());
    inject(DestroyRef).onDestroy(stop);
  }

  /** Whether the current mode is one of these; other roles of the person do not count. */
  hasAnyRole(roles: readonly Role[]): boolean {
    const mode = this.mode();
    return mode !== null && roles.includes(mode);
  }

  async login(email: string, password: string): Promise<void> {
    await this.askForLetter('login', { email, password });
  }

  /**
   * Another letter in place of the last one, for the same thing. After a login or a registration the server ties it
   * to what was typed then, so the password is not asked again.
   */
  async resendLetter(): Promise<void> {
    const sent = this.letter.sent();
    if (!sent) return;
    if (sent.purpose === 'deletion') {
      await this.askForDeletionCode();
    } else if (sent.purpose === 'login') {
      const { codeId } = await firstValueFrom(
        this.http.post<LetterResponse>(`${IDENTITY_API}/auth/login/resend`, {
          codeId: sent.codeId,
        }),
      );
      this.letter.keep(codeId, sent.email, sent.isNew, 'login');
    } else {
      await this.askForCode(sent.email);
    }
  }

  /** The letter whose words delete the own account. */
  async askForDeletionCode(): Promise<void> {
    const email = this.profile()?.email ?? this.letter.sent()?.email ?? '';
    const { codeId } = await firstValueFrom(
      this.http.post<LetterResponse>(`${IDENTITY_API}/users/me/delete/code`, null),
    );
    this.letter.keep(codeId, email, true, 'deletion');
  }

  /** Creates the account; the identity service then emails three words that confirm this device. */
  async register(request: RegisterRequest): Promise<void> {
    await this.askForLetter('register', request);
  }

  /** The server answers the same way whether or not the address exists (no account enumeration). */
  async askForCode(email: string): Promise<void> {
    await this.askForLetter('code', { email });
  }

  /** The words from the letter, said in the browser that asked for them, sign the person in. */
  async confirmCode(code: string): Promise<void> {
    await this.enterWithLetter('code/confirm', { code });
  }

  /** Recovery ends the current session. Signing in requires a new letter. */
  async setPassword(code: string, password: string): Promise<void> {
    const codeId = this.letter.sent()?.codeId;
    await firstValueFrom(
      this.http.post<void>(`${IDENTITY_API}/auth/set-password`, { codeId, code, password }),
    );
    this.letter.forget();
    this.forget();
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

  /**
   * Silently signs the person back in if a refresh token is stored: at start-up, and again when the person asks after
   * the server did not answer.
   */
  async restoreSession(): Promise<void> {
    if (await this.refresh()) {
      try {
        await this.loadProfile();
      } catch (error) {
        this.forget(isRefusal(error));
        this.unreachable.set(!isRefusal(error));
      }
    }
  }

  /** Another tab may have signed the person in while this one was still waiting for the words. */
  async joinSession(): Promise<boolean> {
    if (this.isAuthenticated() || !this.storage.getRefreshToken()) {
      return false;
    }
    await this.restoreSession();
    return this.isAuthenticated();
  }

  /** The language of the letters. They come all the same when this fails, only in the old language. */
  async setLanguage(language: string): Promise<void> {
    try {
      await firstValueFrom(this.http.put(`${IDENTITY_API}/users/me/language`, { language }));
      this.profile.update((now) => now && { ...now, preferredLanguage: language });
    } catch {
      // Asked again with the next visit.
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

  /** Shows another part of the site; the first time it also asks the server for the role behind it. */
  async switchMode(mode: Role): Promise<void> {
    if (!this.roles().includes(mode)) {
      const roles = SELF_CHOSEN.filter((r) => r === mode || this.roles().includes(r));
      await firstValueFrom(this.http.put(`${IDENTITY_API}/users/me/roles`, { roles }));
      await this.reloadRoles();
    }
    this.chosenMode.set(mode);
    saveMode(this.profile()?.id, mode);
  }

  /** After the own roles changed: new tokens for the services, the new profile for the menu. */
  async reloadRoles(): Promise<void> {
    if (!(await this.refresh())) {
      throw new Error('No new tokens');
    }
    await this.loadProfile();
  }

  /** An admin may have given or taken a role; it works only with new tokens. */
  async checkRoles(): Promise<void> {
    const before = [...this.roles()].sort().join();
    await this.loadProfile();
    if ([...this.roles()].sort().join() !== before) {
      await this.refresh();
    }
  }

  /** Asks an admin for the role of an annotator, or takes the request back. */
  async requestAnnotator(wanted: boolean): Promise<void> {
    const url = `${IDENTITY_API}/users/me/annotator-request`;
    await firstValueFrom(wanted ? this.http.put(url, null) : this.http.delete(url));
    await this.loadProfile();
  }

  /** Deletes the account and tells every service to delete its data; the session ends here. */
  async deleteAccount(code: string): Promise<void> {
    const codeId = this.letter.sent()?.codeId;
    await firstValueFrom(this.http.post(`${IDENTITY_API}/users/me/delete`, { codeId, code }));
    this.letter.forget();
    this.forget();
  }

  private async askForLetter(
    path: string,
    request: { email: string; password?: string },
  ): Promise<void> {
    const { codeId } = await firstValueFrom(
      this.http.post<LetterResponse>(`${IDENTITY_API}/auth/${path}`, request),
    );
    const last = this.letter.sent();
    const isNew = path === 'register' || (last?.email === request.email && last.isNew);
    this.letter.keep(codeId, request.email, isNew, path === 'code' ? 'password' : 'login');
  }

  private async enterWithLetter(path: string, words: Record<string, string>): Promise<void> {
    const codeId = this.letter.sent()?.codeId;
    const tokens = await firstValueFrom(
      this.http.post<TokenResponse>(`${IDENTITY_API}/auth/${path}`, { codeId, ...words }),
    );
    this.letter.forget();
    this.accept(tokens);
    try {
      await this.loadProfile();
    } catch (error) {
      // Not half signed in: without the profile the site knows nothing about the person. The stored session stays.
      this.token.set(null);
      this.unreachable.set(!isRefusal(error));
      throw error;
    }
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
    // Whether a live session is ending here: a start-up restore (no access token yet) that fails is
    // not an interruption and must not bounce a fresh visitor to the login page.
    const wasActive = this.isAuthenticated();
    // The refresh token is shared across tabs of the browser. If another tab has signed a
    // different account into this browser, do not silently adopt its session: sign this tab
    // out and keep it out (sessionAccount survives this), leaving the other account untouched.
    const owner = this.storage.getAccountId();
    if (this.sessionAccount && owner && owner !== this.sessionAccount) {
      this.forget(false);
      this.endSession(wasActive);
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
        this.endSession(wasActive);
      } else if (!wasActive && isOutage(error)) {
        this.unreachable.set(true);
      }
      return false;
    }
  }

  /** Who signs out on a shared computer means the whole browser, not one of its tabs. */
  private signedOutElsewhere(): void {
    const wasActive = this.isAuthenticated();
    this.forget();
    this.endSession(wasActive);
  }

  /** Announces that a live session just ended on its own, so a listener can take the person to login. */
  private endSession(wasActive: boolean): void {
    if (wasActive) {
      this.ended.next();
    }
  }

  private async loadProfile(): Promise<void> {
    const profile = await firstValueFrom(this.http.get<UserProfile>(`${IDENTITY_API}/users/me`));
    this.chosenMode.set(loadMode(profile.id));
    this.profile.set(profile);
  }

  private accept(tokens: TokenResponse): void {
    const account = subjectOf(tokens.accessToken);
    this.sessionAccount = account;
    this.token.set(tokens.accessToken);
    this.unreachable.set(false);
    // Token and owner are stored as one record, so a delayed response never relabels a token
    // another tab has since replaced.
    this.storage.setRefreshToken(tokens.refreshToken, account);
  }

  private forget(forgetStored = true): void {
    this.token.set(null);
    this.profile.set(null);
    if (forgetStored) {
      // A full sign-out (explicit logout, or a dead session): this tab no longer belongs to the account.
      this.sessionAccount = null;
      this.storage.clear();
      this.unreachable.set(false);
    }
  }
}

/** No answer, a busy server or its own failure. 409 is only another tab refreshing at this moment. */
function isOutage(error: unknown): boolean {
  return error instanceof HttpErrorResponse && ![401, 409].includes(error.status);
}

/** The account id from a JWT access token's `sub` claim, or null when it cannot be read. */
function subjectOf(accessToken: string): string | null {
  const payload = accessToken.split('.')[1];
  if (!payload) {
    return null;
  }
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const sub = (JSON.parse(atob(padded)) as { sub?: unknown }).sub;
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

const modeKey = (userId: string) => `sensepath.mode.${userId}`;

function loadMode(userId: string): Role | null {
  try {
    return localStorage.getItem(modeKey(userId)) as Role | null;
  } catch {
    return null;
  }
}

function saveMode(userId: string | undefined, mode: Role): void {
  try {
    if (userId) {
      localStorage.setItem(modeKey(userId), mode);
    }
  } catch {
    // Storage may be blocked (private mode); the mode then lasts until reload.
  }
}

function isRefusal(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 401;
}
