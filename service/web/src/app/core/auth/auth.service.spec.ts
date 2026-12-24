import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';
import { Letter } from './letter';
import { MemoryTokenStorage, TOKEN_STORAGE } from './token-storage';
import { Role, TokenResponse, UserProfile } from './auth.models';
import { nextRequest } from '../../../testing/http';

const tokens = (n: number): TokenResponse => ({
  accessToken: `access-${n}`,
  accessTokenExpiresAt: '2030-01-01T00:00:00Z',
  refreshToken: `refresh-${n}`,
  refreshTokenExpiresAt: '2030-01-01T00:00:00Z',
  tokenType: 'Bearer',
});

const profile: UserProfile = {
  id: '1',
  email: 'olena@example.com',
  displayName: 'Олена',
  preferredLanguage: 'uk',
  roles: ['user'],
};

describe('AuthService', () => {
  let auth: AuthService;
  let letter: Letter;
  let http: HttpTestingController;
  let storage: MemoryTokenStorage;

  beforeEach(() => {
    localStorage.clear();
    storage = new MemoryTokenStorage();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TOKEN_STORAGE, useValue: storage },
      ],
    });
    auth = TestBed.inject(AuthService);
    letter = TestBed.inject(Letter);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function flushProfile(): Promise<void> {
    (await nextRequest(http, '/api/identity/users/me')).flush(profile);
  }

  it('logs in, keeps the access token in memory and loads the profile', async () => {
    const done = auth.login('olena@example.com', 'Secret123');
    const req = http.expectOne('/api/identity/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'olena@example.com', password: 'Secret123' });
    req.flush(tokens(1));
    await flushProfile();
    await done;

    expect(auth.accessToken()).toBe('access-1');
    expect(storage.getRefreshToken()).toBe('refresh-1');
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.user()?.displayName).toBe('Олена');
    expect(auth.hasAnyRole(['user'])).toBe(true);
    expect(auth.hasAnyRole(['admin'])).toBe(false);
  });

  it('propagates a failed login without changing state', async () => {
    const done = auth.login('x@example.com', 'bad');
    http
      .expectOne('/api/identity/auth/login')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    await expect(done).rejects.toBeTruthy();
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('registers without signing in, and remembers the letter', async () => {
    const done = auth.register({
      email: 'a@example.com',
      displayName: 'А',
      preferredLanguage: 'uk',
    });
    const req = http.expectOne('/api/identity/auth/register');
    expect(req.request.body.preferredLanguage).toBe('uk');
    req.flush({ codeId: 'code-1' }, { status: 202, statusText: 'Accepted' });
    await done;
    expect(auth.isAuthenticated()).toBe(false);
    expect(letter.sent()).toMatchObject({ codeId: 'code-1', email: 'a@example.com' });
  });

  async function signInAs(...roles: Role[]): Promise<void> {
    const done = auth.login('olena@example.com', 'Secret123');
    http.expectOne('/api/identity/auth/login').flush(tokens(1));
    (await nextRequest(http, '/api/identity/users/me')).flush({ ...profile, roles });
    await done;
  }

  it('gets the role with the first switch to helping, then shows only that part', async () => {
    await signInAs('user');
    expect(auth.mode()).toBe('user');

    const done = auth.switchMode('helper');
    const req = http.expectOne('/api/identity/users/me/roles');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ roles: ['user', 'helper'] });
    req.flush(null, { status: 204, statusText: 'No Content' });
    (await nextRequest(http, '/api/identity/auth/refresh')).flush(tokens(2));
    (await nextRequest(http, '/api/identity/users/me')).flush({
      ...profile,
      roles: ['user', 'helper'],
    });
    await done;

    expect(auth.mode()).toBe('helper');
    expect(auth.hasAnyRole(['user'])).toBe(false);

    await auth.switchMode('user'); // no request: the person has this role
    expect(auth.hasAnyRole(['user'])).toBe(true);
  });

  it('stays in the old mode when the new role did not arrive', async () => {
    await signInAs('user');
    const done = auth.switchMode('helper');
    http.expectOne('/api/identity/users/me/roles').flush(null);
    (await nextRequest(http, '/api/identity/auth/refresh')).flush(null, {
      status: 503,
      statusText: 'Unavailable',
    });
    await expect(done).rejects.toBeTruthy();
    expect(auth.mode()).toBe('user');
  });

  it('remembers the mode of each person, and forgets one whose role is gone', async () => {
    await signInAs('user', 'admin');
    expect(auth.mode()).toBe('admin');
    await auth.switchMode('user');
    await signInAs('user', 'admin');
    expect(auth.mode()).toBe('user');

    await auth.switchMode('admin');
    await signInAs('user');
    expect(auth.mode()).toBe('user');
  });

  it('signs in with the words from the letter this browser asked for', async () => {
    const asked = auth.askForCode('a@example.com');
    const letterRequest = http.expectOne('/api/identity/auth/code');
    expect(letterRequest.request.body).toEqual({ email: 'a@example.com' });
    letterRequest.flush({ codeId: 'code-1' });
    await asked;

    const wrong = auth.confirmCode('не ті слова');
    http
      .expectOne('/api/identity/auth/code/confirm')
      .flush(null, { status: 400, statusText: 'Bad Request' });
    await expect(wrong).rejects.toBeTruthy();
    expect(letter.sent()).not.toBeNull();

    const done = auth.confirmCode('яблуко море літак');
    const req = http.expectOne('/api/identity/auth/code/confirm');
    expect(req.request.body).toEqual({ codeId: 'code-1', code: 'яблуко море літак' });
    req.flush(tokens(1));
    await flushProfile();
    await done;
    expect(auth.isAuthenticated()).toBe(true);
    expect(letter.sent()).toBeNull();
  });

  it('sets a password with the words from the letter and signs in', async () => {
    letter.keep('code-1', 'a@example.com');
    const done = auth.setPassword('яблуко море літак', 'Secret123');
    const req = http.expectOne('/api/identity/auth/set-password');
    expect(req.request.body).toEqual({
      codeId: 'code-1',
      code: 'яблуко море літак',
      password: 'Secret123',
    });
    req.flush(tokens(1));
    await flushProfile();
    await done;
    expect(auth.isAuthenticated()).toBe(true);
  });

  it('refreshes tokens once even when asked concurrently', async () => {
    storage.setRefreshToken('refresh-0');
    const a = auth.refresh();
    const b = auth.refresh();
    const req = http.expectOne('/api/identity/auth/refresh');
    expect(req.request.body).toEqual({ refreshToken: 'refresh-0' });
    req.flush(tokens(2));
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    expect(auth.accessToken()).toBe('access-2');
    expect(storage.getRefreshToken()).toBe('refresh-2');
  });

  it('clears the session when refresh is rejected', async () => {
    storage.setRefreshToken('stolen');
    const result = auth.refresh();
    http
      .expectOne('/api/identity/auth/refresh')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(await result).toBe(false);
    expect(storage.getRefreshToken()).toBeNull();
    expect(auth.isAuthenticated()).toBe(false);
  });

  it.each([
    [429, 'Too Many Requests'],
    [409, 'Conflict'],
    [503, 'Service Unavailable'],
  ])('keeps the session when the server answers %i', async (status, statusText) => {
    storage.setRefreshToken('refresh-1');
    const refreshing = auth.refresh();
    http.expectOne('/api/identity/auth/refresh').flush(null, { status, statusText });

    expect(await refreshing).toBe(false);
    expect(storage.getRefreshToken()).toBe('refresh-1');
  });

  it('keeps the session when there is no network', async () => {
    storage.setRefreshToken('refresh-1');
    const refreshing = auth.refresh();
    http.expectOne('/api/identity/auth/refresh').error(new ProgressEvent('error'));

    expect(await refreshing).toBe(false);
    expect(storage.getRefreshToken()).toBe('refresh-1');
  });

  it('keeps the stored session when the profile cannot be loaded at start-up', async () => {
    storage.setRefreshToken('refresh-0');
    const done = auth.restoreSession();
    http.expectOne('/api/identity/auth/refresh').flush(tokens(3));
    (await nextRequest(http, '/api/identity/users/me')).flush(null, {
      status: 503,
      statusText: 'Service Unavailable',
    });
    await done;

    expect(auth.isAuthenticated()).toBe(false);
    expect(storage.getRefreshToken()).toBe('refresh-3');
  });

  it('does not erase a session that another tab has started meanwhile', async () => {
    storage.setRefreshToken('refresh-1');
    const refreshing = auth.refresh();
    const req = http.expectOne('/api/identity/auth/refresh');
    storage.setRefreshToken('refresh-from-another-tab');
    req.flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(await refreshing).toBe(false);
    expect(storage.getRefreshToken()).toBe('refresh-from-another-tab');
  });

  it('signs this tab out instead of adopting an account another tab signed in', async () => {
    await signInAs('user');
    expect(storage.getAccountId()).toBe('1');

    // Another tab signs a different account into the browser (shared refresh token + account marker).
    storage.setRefreshToken('refresh-from-account-2');
    storage.rememberAccount('2');

    const refreshing = auth.refresh();
    http.expectNone('/api/identity/auth/refresh');

    expect(await refreshing).toBe(false);
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.user()).toBeNull();
    // The other account's stored session is left untouched for the tab that owns it.
    expect(storage.getRefreshToken()).toBe('refresh-from-account-2');
    expect(storage.getAccountId()).toBe('2');
  });

  it('refreshes when the stored session still belongs to the same account', async () => {
    await signInAs('user');

    // Another tab of the same account rotated the shared refresh token.
    storage.setRefreshToken('refresh-rotated');

    const refreshing = auth.refresh();
    const req = await nextRequest(http, '/api/identity/auth/refresh');
    expect(req.request.body).toEqual({ refreshToken: 'refresh-rotated' });
    req.flush(tokens(9));

    expect(await refreshing).toBe(true);
    expect(auth.accessToken()).toBe('access-9');
    expect(storage.getRefreshToken()).toBe('refresh-9');
  });

  it('waits for another tab and then uses the token that tab has received', async () => {
    let otherTabIsDone!: () => void;
    const otherTab = new Promise<void>((resolve) => (otherTabIsDone = resolve));
    const request = vi.fn(async (_name: string, action: () => Promise<boolean>) => {
      await otherTab;
      return action();
    });
    vi.stubGlobal('navigator', { ...navigator, locks: { request } });
    try {
      storage.setRefreshToken('refresh-1');
      const refreshing = auth.refresh();
      http.expectNone('/api/identity/auth/refresh');

      storage.setRefreshToken('refresh-2');
      otherTabIsDone();
      const req = await nextRequest(http, '/api/identity/auth/refresh');
      expect(req.request.body).toEqual({ refreshToken: 'refresh-2' });
      req.flush(tokens(3));
      expect(await refreshing).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not call the server when there is no refresh token', async () => {
    expect(await auth.refresh()).toBe(false);
  });

  it('restores a session from the stored refresh token', async () => {
    storage.setRefreshToken('refresh-0');
    const done = auth.restoreSession();
    http.expectOne('/api/identity/auth/refresh').flush(tokens(3));
    await flushProfile();
    await done;
    expect(auth.user()?.email).toBe('olena@example.com');
  });

  it('logs out: revokes the refresh token and forgets everything', async () => {
    storage.setRefreshToken('refresh-0');
    const r = auth.refresh();
    http.expectOne('/api/identity/auth/refresh').flush(tokens(1));
    await r;

    const done = auth.logout();
    const req = await nextRequest(http, '/api/identity/auth/logout');
    expect(req.request.body).toEqual({ refreshToken: 'refresh-1' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await done;

    expect(auth.accessToken()).toBeNull();
    expect(storage.getRefreshToken()).toBeNull();
    expect(auth.user()).toBeNull();
  });

  it('ends the session when the account is deleted, but not when the password is wrong', async () => {
    storage.setRefreshToken('refresh-0');
    letter.keep('code-1', 'olena@example.com');
    const refused = auth.deleteAccount('не ті слова');
    (await nextRequest(http, '/api/identity/users/me/delete')).flush(null, {
      status: 400,
      statusText: 'Bad Request',
    });
    await expect(refused).rejects.toThrow();
    expect(storage.getRefreshToken()).toBe('refresh-0');

    const done = auth.deleteAccount('яблуко море літак');
    const req = await nextRequest(http, '/api/identity/users/me/delete');
    expect(req.request.body).toEqual({ codeId: 'code-1', code: 'яблуко море літак' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(storage.getRefreshToken()).toBeNull();
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('still logs out locally when the server is unreachable', async () => {
    storage.setRefreshToken('refresh-0');
    const done = auth.logout();
    (await nextRequest(http, '/api/identity/auth/logout')).error(new ProgressEvent('error'));
    await done;
    expect(storage.getRefreshToken()).toBeNull();
  });
});
