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
    const page = api.users({ search: ' ole ', page: 2 });
    http.expectOne('/api/identity/admin/users?page=2&pageSize=20&search=ole').flush(USERS);
    expect((await page).total).toBe(2);

    const all = api.users({ role: 'admin' });
    http.expectOne('/api/identity/admin/users?page=1&pageSize=20&role=admin').flush(USERS);
    await all;

    const saved = api.setRoles('u1', ['user', 'support']);
    const req = http.expectOne('/api/identity/admin/users/u1/roles');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ roles: ['user', 'support'] });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await saved;
  });

  it('asks how people are called', async () => {
    const names = api.names(['u1', 'u2']);
    http.expectOne('/api/identity/admin/users/names?ids=u1&ids=u2').flush({ u1: 'Олена' });
    expect(await names).toEqual({ u1: 'Олена' });
  });

  it('finds those who ask to become annotators, and declines', async () => {
    const asking = api.users({ annotatorRequests: true });
    http
      .expectOne('/api/identity/admin/users?page=1&pageSize=20&annotatorRequests=true')
      .flush(USERS);
    await asking;

    const declined = api.declineAnnotator('u1');
    const del = http.expectOne('/api/identity/admin/users/u1/annotator-request');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
    await declined;
  });

  it('puts the journals of the services together, without the one that does not answer', async () => {
    const action = (at: string) => ({ at, adminId: 'u2', kind: 'blocked', subject: 'x' });
    const journal = api.journal();
    http.expectOne('/api/identity/admin/journal').flush([action('2026-12-01T10:00:00Z')]);
    http.expectOne('/api/training/admin/journal').flush([action('2026-12-02T10:00:00Z')]);
    http
      .expectOne('/api/billing/admin/journal')
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    const { actions, next } = await journal;
    expect(actions.map((a) => a.at)).toEqual(['2026-12-02T10:00:00Z', '2026-12-01T10:00:00Z']);
    expect(next).toBeNull();
  });

  it('tells the journal in parts and skips nothing between them', async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();
    const action = (minute: number) => ({
      at: at(minute),
      adminId: 'u2',
      kind: 'blocked',
      subject: 'x',
    });
    const first = api.journal();
    // A full answer reaches back to the minute 100; whatever is older there is not known yet.
    http
      .expectOne('/api/identity/admin/journal')
      .flush(Array.from({ length: 100 }, (_, i) => action(199 - i)));
    http.expectOne('/api/training/admin/journal').flush([action(150), action(50)]);
    http.expectOne('/api/billing/admin/journal').flush([]);
    const { actions, next } = await first;
    expect(actions.length).toBe(101);
    expect(next).toBe(at(100));

    const second = api.journal(next!);
    const before = encodeURIComponent(at(100)).replaceAll('%3A', ':');
    http.expectOne(`/api/identity/admin/journal?before=${before}`).flush([action(99)]);
    http.expectOne(`/api/training/admin/journal?before=${before}`).flush([action(50)]);
    http.expectOne(`/api/billing/admin/journal?before=${before}`).flush([]);
    expect(await second).toEqual({ actions: [action(99), action(50)], next: null });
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
