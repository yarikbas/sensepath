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
    const stats = api.stats();
    http.expectOne('/api/admin/stats').flush(STATS);
    expect((await stats).unavailable).toEqual(['catalog']);
  });

  it('lists users with a search and a page, and replaces roles', async () => {
    const page = api.users('ole', 2);
    http.expectOne('/api/identity/admin/users?search=ole&page=2&pageSize=20').flush(USERS);
    expect((await page).total).toBe(2);

    const all = api.users('', 1);
    http.expectOne('/api/identity/admin/users?page=1&pageSize=20').flush(USERS);
    await all;

    const saved = api.setRoles('u1', ['user', 'annotator']);
    const req = http.expectOne('/api/identity/admin/users/u1/roles');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ roles: ['user', 'annotator'] });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await saved;
  });

  it('summarises a series for people who cannot see the chart', () => {
    expect(seriesSummary(days([1, 0, 3]))).toEqual({
      total: 4,
      best: { day: '2026-12-10', value: 3 },
    });
    expect(seriesSummary(days([]))).toEqual({ total: 0, best: null });
  });
});
