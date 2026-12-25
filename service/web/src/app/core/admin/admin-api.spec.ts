import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AdminApi } from './admin-api';
import { seriesSummary } from './admin.models';
import { STATS, USERS, days } from '../../../testing/admin';

describe('AdminApi', () => {
  let api: AdminApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(AdminApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads the combined statistics', async () => {
    const stats = api.stats({ from: '2026-12-01', to: '2026-12-10' });
    http.expectOne('/api/admin/stats?from=2026-12-01&to=2026-12-10').flush(STATS);
    expect((await stats).unavailable).toEqual(['catalog']);
  });

  it('lists users with a search and a page, and replaces roles', async () => {
    const page = api.users('ole', 2);
    http.expectOne('/api/identity/admin/users?search=ole&page=2&pageSize=20').flush(USERS);
    expect((await page).total).toBe(2);

    const all = api.users('', 1);
    http.expectOne('/api/identity/admin/users?page=1&pageSize=20').flush(USERS);
    await all;

    const saved = api.setRoles('u1', ['user', 'support']);
    const req = http.expectOne('/api/identity/admin/users/u1/roles');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ roles: ['user', 'support'] });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await saved;
  });

  it('blocks a person and takes the block back', async () => {
    const blocked = api.setBlocked('u1', true);
    const put = http.expectOne('/api/identity/admin/users/u1/block');
    expect(put.request.method).toBe('PUT');
    put.flush(null, { status: 204, statusText: 'No Content' });
    await blocked;

    const unblocked = api.setBlocked('u1', false);
    const del = http.expectOne('/api/identity/admin/users/u1/block');
    expect(del.request.method).toBe('DELETE');
    del.flush(null, { status: 204, statusText: 'No Content' });
    await unblocked;
  });

  it('summarises a series for people who cannot see the chart', () => {
    expect(seriesSummary(days([1, 0, 3]))).toEqual({
      total: 4,
      best: { day: '2026-12-10', value: 3 },
    });
    expect(seriesSummary(days([]))).toEqual({ total: 0, best: null });
  });
});
