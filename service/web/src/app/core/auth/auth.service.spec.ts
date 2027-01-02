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

// A real JWT access token, so the service can read the account from its `sub` claim.
const jwt = (sub: string) => `header.${btoa(JSON.stringify({ sub }))}.signature`;
const sessionFor = (n: number, sub: string): TokenResponse => ({
  ...tokens(n),
  accessToken: jwt(sub),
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
    req.flush({ codeId: 'c1' });
    await done;
    expect(auth.isAuthenticated()).toBe(false);
    expect(storage.getRefreshToken()).toBeNull();
    const confirmed = auth.confirmCode('яблуко море літак');
    http.expectOne('/api/identity/auth/code/confirm').flush(tokens(1));
    await flushProfile();
    await confirmed;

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
      password: 'Secret123',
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
    http.expectOne('/api/identity/auth/login').flush({ codeId: 'c1' });
    await done;
    const confirmed = auth.confirmCode('яблуко море літак');
    http.expectOne('/api/identity/auth/code/confirm').flush(tokens(1));
    (await nextRequest(http, '/api/identity/users/me')).flush({ ...profile, roles });
    await confirmed;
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
    const asked = auth.login('a@example.com', 'Secret123');
    http.expectOne('/api/identity/auth/login').flush({ codeId: 'initial' });
    await asked;
    const resent = auth.resendLetter();
    const letterRequest = http.expectOne('/api/identity/auth/login/resend');
    expect(letterRequest.request.body).toEqual({ codeId: 'initial' });
    letterRequest.flush({ codeId: 'code-1' });
    await resent;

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

  it('remembers that the account of a letter is new, also after another letter to it', async () => {
    const ask = async (asked: Promise<void>, path: string) => {
      http.expectOne(`/api/identity/auth/${path}`).flush({ codeId: path });
      await asked;
      return letter.sent();
    };
    const person = {
      email: 'a@example.com',
      displayName: 'A',
      preferredLanguage: 'uk',
      password: 'Secret123',
    };
    expect(await ask(auth.register(person), 'register')).toMatchObject({ isNew: true });
    expect(await ask(auth.askForCode('a@example.com'), 'code')).toMatchObject({ isNew: true });
    expect(await ask(auth.askForCode('b@example.com'), 'code')).toMatchObject({ isNew: false });
  });

  it('sets a password without signing in', async () => {
    letter.keep('code-1', 'a@example.com');
    const done = auth.setPassword('яблуко море літак', 'Secret123');
    const req = http.expectOne('/api/identity/auth/set-password');
    expect(req.request.body).toEqual({
      codeId: 'code-1',
      code: 'яблуко море літак',
      password: 'Secret123',
    });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(auth.isAuthenticated()).toBe(false);
    expect(letter.sent()).toBeNull();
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

  it('announces the end of a live session when a refresh is refused', async () => {
    await signInAs('user');
    let ended = 0;
    auth.sessionEnded.subscribe(() => ended++);

    const result = auth.refresh();
    http
      .expectOne('/api/identity/auth/refresh')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(await result).toBe(false);

    expect(auth.isAuthenticated()).toBe(false);
    expect(ended).toBe(1);
  });

  it('stays quiet when a start-up restore fails: no live session was interrupted', async () => {
    let ended = 0;
    auth.sessionEnded.subscribe(() => ended++);

    storage.setRefreshToken('refresh-0');
    const done = auth.restoreSession();
    http.expectOne('/api/identity/auth/refresh').flush(null, {
      status: 401,
      statusText: 'Unauthorized',
    });
    await done;

    expect(auth.isAuthenticated()).toBe(false);
    expect(ended).toBe(0);
  });

  it('stays quiet when the server is busy and the session is kept', async () => {
    await signInAs('user');
    let ended = 0;
    auth.sessionEnded.subscribe(() => ended++);

    const result = auth.refresh();
    http.expectOne('/api/identity/auth/refresh').flush(null, {
      status: 503,
      statusText: 'Service Unavailable',
    });
    expect(await result).toBe(false);

    expect(ended).toBe(0);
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
    // Or the person would be asked "do you have an account?".
    expect(auth.unreachable()).toBe(status !== 409);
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

  it('signs out together with the other tabs of the browser', async () => {
    const entered = auth.confirmCode('яблуко море літак');
    http.expectOne('/api/identity/auth/code/confirm').flush(tokens(1));
    await flushProfile();
    await entered;
    let ended = 0;
    auth.sessionEnded.subscribe(() => ended++);

    storage.clearElsewhere();

    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.user()).toBeNull();
    expect(ended).toBe(1);
  });

  it('joins the session that another tab has started, and only then', async () => {
    expect(await auth.joinSession()).toBe(false);

    storage.setRefreshToken('refresh-1');
    const joined = auth.joinSession();
    (await nextRequest(http, '/api/identity/auth/refresh')).flush(tokens(2));
    await flushProfile();
    expect(await joined).toBe(true);

    // Wrong words of somebody who is signed in already stay wrong.
    expect(await auth.joinSession()).toBe(false);
  });

  it('tells the server the language of the letters', async () => {
    const entered = auth.confirmCode('яблуко море літак');
    http.expectOne('/api/identity/auth/code/confirm').flush(tokens(1));
    await flushProfile();
    await entered;

    const changed = auth.setLanguage('en');
    const request = http.expectOne('/api/identity/users/me/language');
    expect(request.request.body).toEqual({ language: 'en' });
    request.flush(null);
    await changed;
    expect(auth.user()?.preferredLanguage).toBe('en');

    const failed = auth.setLanguage('uk');
    http
      .expectOne('/api/identity/users/me/language')
      .flush(null, { status: 503, statusText: 'Down' });
    await failed;
    expect(auth.user()?.preferredLanguage).toBe('en');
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

  async function signInAsAccount(sub: string): Promise<void> {
    const done = auth.login('a@example.com', 'Secret123');
    http.expectOne('/api/identity/auth/login').flush({ codeId: 'c1' });
    await done;
    const confirmed = auth.confirmCode('яблуко море літак');
    http.expectOne('/api/identity/auth/code/confirm').flush(sessionFor(1, sub));
    await flushProfile();
    await confirmed;
  }

  it('signs this tab out and keeps it out instead of adopting an account another tab signed in', async () => {
    await signInAsAccount('A');
    expect(storage.getAccountId()).toBe('A');

    // Another tab signs account B into the browser; the token and its owner are stored together.
    storage.setRefreshToken('refresh-B', 'B');

    // Silent refresh: rejected without a server call; this tab signs out; B's session is untouched.
    const first = auth.refresh();
    http.expectNone('/api/identity/auth/refresh');
    expect(await first).toBe(false);
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.user()).toBeNull();
    expect(storage.getRefreshToken()).toBe('refresh-B');
    expect(storage.getAccountId()).toBe('B');

    // The next 401 must still be rejected, not adopted now that the profile has been cleared.
    const second = auth.refresh();
    http.expectNone('/api/identity/auth/refresh');
    expect(await second).toBe(false);
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('refreshes when the stored session still belongs to the same account', async () => {
    await signInAsAccount('A');

    // Another tab of the same account rotated the shared refresh token.
    storage.setRefreshToken('refresh-rotated', 'A');

    const refreshing = auth.refresh();
    const req = await nextRequest(http, '/api/identity/auth/refresh');
    expect(req.request.body).toEqual({ refreshToken: 'refresh-rotated' });
    req.flush(sessionFor(9, 'A'));

    expect(await refreshing).toBe(true);
    expect(auth.isAuthenticated()).toBe(true);
    expect(storage.getAccountId()).toBe('A');
  });

  it('binds the account from the token when restoring a session at start-up', async () => {
    storage.setRefreshToken('refresh-0', 'A');
    const done = auth.restoreSession();
    http.expectOne('/api/identity/auth/refresh').flush(sessionFor(3, 'A'));
    await flushProfile();
    await done;

    expect(auth.isAuthenticated()).toBe(true);
    expect(storage.getAccountId()).toBe('A');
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

  it('says that the server does not answer, so the person does not seem signed out for no reason', async () => {
    storage.setRefreshToken('refresh-0');

    const done = auth.restoreSession();
    (await nextRequest(http, '/api/identity/auth/refresh')).flush(null, {
      status: 503,
      statusText: 'Unavailable',
    });
    await done;

    expect(auth.unreachable()).toBe(true);
    const again = auth.restoreSession();
    (await nextRequest(http, '/api/identity/auth/refresh')).flush(tokens(1));
    await flushProfile();
    await again;
    expect(auth.unreachable()).toBe(false);
    expect(auth.isAuthenticated()).toBe(true);
  });

  it('is not left half signed in when the profile does not arrive after the words', async () => {
    letter.keep('c1', 'olena@example.com', false, 'login');
    const done = auth.confirmCode('яблуко море літак');
    (await nextRequest(http, '/api/identity/auth/code/confirm')).flush(tokens(1));
    (await nextRequest(http, '/api/identity/users/me')).flush(null, {
      status: 503,
      statusText: 'Unavailable',
    });

    await expect(done).rejects.toBeTruthy();

    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.unreachable()).toBe(true);
    expect(storage.getRefreshToken()).toBe('refresh-1');
  });

  it('asks for the letter that deletes the account, and for another one in its place', async () => {
    const asked = auth.askForDeletionCode();
    (await nextRequest(http, '/api/identity/users/me/delete/code')).flush({ codeId: 'd1' });
    await asked;
    expect(letter.sent()).toMatchObject({ codeId: 'd1', purpose: 'deletion' });

    const again = auth.resendLetter();
    (await nextRequest(http, '/api/identity/users/me/delete/code')).flush({ codeId: 'd2' });
    await again;
    expect(letter.sent()).toMatchObject({ codeId: 'd2', purpose: 'deletion' });
  });

  it('forgets that the server did not answer once the person is signed in another way', async () => {
    storage.setRefreshToken('refresh-0');
    const start = auth.restoreSession();
    (await nextRequest(http, '/api/identity/auth/refresh')).flush(null, {
      status: 503,
      statusText: 'Unavailable',
    });
    await start;

    letter.keep('c1', 'olena@example.com', false, 'login');
    const done = auth.confirmCode('яблуко море літак');
    (await nextRequest(http, '/api/identity/auth/code/confirm')).flush(tokens(1));
    await flushProfile();
    await done;

    expect(auth.unreachable()).toBe(false);
  });

  it('does not blame the server when another tab is refreshing at the same moment', async () => {
    storage.setRefreshToken('refresh-0');
    const start = auth.restoreSession();
    (await nextRequest(http, '/api/identity/auth/refresh')).flush(null, {
      status: 409,
      statusText: 'Conflict',
    });
    await start;

    expect(auth.unreachable()).toBe(false);
  });
});
