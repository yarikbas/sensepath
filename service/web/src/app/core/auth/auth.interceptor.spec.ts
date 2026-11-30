import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { signal } from '@angular/core';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { nextRequest } from '../../../testing/http';

class FakeAuth {
  readonly accessToken = signal<string | null>('old');
  refreshResult = true;
  refreshCalls = 0;
  async refresh(): Promise<boolean> {
    this.refreshCalls++;
    if (this.refreshResult) {
      this.accessToken.set('new');
    }
    return this.refreshResult;
  }
}

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let auth: FakeAuth;

  beforeEach(() => {
    auth = new FakeAuth();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('adds the bearer token to API calls', async () => {
    const result = firstValueFrom(http.get('/api/identity/users/me'));
    const req = backend.expectOne('/api/identity/users/me');
    expect(req.request.headers.get('Authorization')).toBe('Bearer old');
    req.flush({});
    await result;
  });

  it('does not send the token to other hosts or static files', async () => {
    const result = firstValueFrom(http.get('/i18n/uk.json'));
    const req = backend.expectOne('/i18n/uk.json');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
    await result;
  });

  it('does not attach the token to auth endpoints', async () => {
    const result = firstValueFrom(http.post('/api/identity/auth/login', {}));
    const req = backend.expectOne('/api/identity/auth/login');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
    await result;
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    const result = firstValueFrom(http.get('/api/identity/users/me'));
    backend
      .expectOne('/api/identity/users/me')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    const retry = await nextRequest(backend, '/api/identity/users/me');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new');
    retry.flush({ ok: true });
    expect(await result).toEqual({ ok: true });
    expect(auth.refreshCalls).toBe(1);
  });

  it('gives up with the original 401 when refresh fails', async () => {
    auth.refreshResult = false;
    const result = firstValueFrom(http.get('/api/identity/users/me'));
    backend
      .expectOne('/api/identity/users/me')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    const error = await result.catch((e: unknown) => e);
    expect((error as HttpErrorResponse).status).toBe(401);
  });

  it('never tries to refresh a failing refresh call', async () => {
    const result = firstValueFrom(http.post('/api/identity/auth/refresh', {}));
    backend
      .expectOne('/api/identity/auth/refresh')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    await result.catch(() => undefined);
    expect(auth.refreshCalls).toBe(0);
  });
});
