import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { NEWS_GAP_MS, NEWS_POLL_MS, News } from './news.service';
import { AuthService } from '../auth/auth.service';
import { CatalogApi } from '../catalog/catalog-api';
import { DevicesApi } from '../devices/devices-api';
import { SupportApi } from '../support/support-api';
import { fakeAuth } from '../../../testing/auth';
import { CONFIGURATION } from '../../../testing/devices';
import { SUMMARY } from '../../../testing/support';

describe('News', () => {
  const support = { mine: vi.fn() };
  const catalog = { listDatasets: vi.fn() };
  const devices = { configurations: vi.fn() };
  const auth = fakeAuth('helper', 'user');
  const user = signal<{ id: string } | null>(null);
  const dataset = { id: 'd1', name: 'Кухня', status: 'Labeling', classCount: 1, updatedAt: '' };

  async function setup(gap = 0, poll = 60_000) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { ...auth, user } },
        { provide: SupportApi, useValue: support },
        { provide: CatalogApi, useValue: catalog },
        { provide: DevicesApi, useValue: devices },
        { provide: NEWS_GAP_MS, useValue: gap },
        { provide: NEWS_POLL_MS, useValue: poll },
      ],
    });
    const news = TestBed.inject(News);
    await settle();
    return news;
  }

  async function settle() {
    TestBed.tick();
    await new Promise((r) => setTimeout(r, 0));
  }

  beforeEach(() => {
    localStorage.clear();
    auth.mode.set('helper');
    user.set({ id: 'u1' });
    devices.configurations.mockReset().mockResolvedValue([]);
    support.mine.mockReset().mockResolvedValue([SUMMARY, { ...SUMMARY, id: 't2', status: 'open' }]);
    catalog.listDatasets.mockReset().mockResolvedValue({
      items: [
        { ...dataset, returned: true },
        { ...dataset, id: 'd2', returned: false },
      ],
      total: 2,
      page: 1,
      pageSize: 100,
    });
  });

  it('finds answers from support and datasets sent back by an admin', async () => {
    const news = await setup();
    expect(news.answers().map((t) => t.id)).toEqual(['t1']);
    expect(news.returned().map((d) => d.id)).toEqual(['d1']);
  });

  it('tells about a request that was closed, with an answer or without one', async () => {
    const closed = { ...SUMMARY, status: 'closed', updatedAt: new Date().toISOString() };
    support.mine.mockResolvedValue([
      { ...closed, id: 'answered', lastFromStaff: true },
      { ...closed, id: 'silent', lastFromStaff: false },
      { ...closed, id: 'old', updatedAt: '2020-01-01T00:00:00Z' },
    ]);
    auth.mode.set('user');
    const news = await setup();
    expect(news.all().map((n) => [n.path, n.key])).toEqual([
      ['/support/answered', 'news.answered'],
      ['/support/silent', 'news.closed'],
    ]);
  });

  it('asks only the services the person uses', async () => {
    auth.mode.set('user');
    await setup();
    expect(support.mine).toHaveBeenCalled();
    expect(catalog.listDatasets).not.toHaveBeenCalled();
  });

  it('tells that a model has finished learning, until the configuration is opened', async () => {
    auth.mode.set('user');
    const finishedAt = new Date().toISOString();
    const training = { things: ['x'], expectedAt: finishedAt, finishedAt, demo: true };
    devices.configurations.mockResolvedValue([
      { ...CONFIGURATION, training },
      { ...CONFIGURATION, id: 'c2', training: { ...training, finishedAt: null } },
      { ...CONFIGURATION, id: 'c3', training: { ...training, finishedAt: '2020-01-01T00:00:00Z' } },
      { ...CONFIGURATION, id: 'c4', training: null },
    ]);
    support.mine.mockResolvedValue([]);
    const news = await setup();
    expect(news.all()).toEqual([
      expect.objectContaining({
        key: 'news.learnedDemo',
        path: `/configurations/${CONFIGURATION.id}`,
      }),
    ]);

    news.read(CONFIGURATION.id, finishedAt);
    expect(news.all()).toEqual([]);
  });

  it('looks by itself while the person stays on one page', async () => {
    await setup(60_000, 5);
    await new Promise((r) => setTimeout(r, 30));
    expect(support.mine.mock.calls.length).toBeGreaterThan(1);
  });

  it('asks nothing for a guest and forgets the news after logout', async () => {
    user.set(null);
    const news = await setup();
    expect(support.mine).not.toHaveBeenCalled();

    user.set({ id: 'u1' });
    await settle();
    expect(news.answers().length).toBe(1);

    user.set(null);
    await settle();
    expect(news.answers()).toEqual([]);
    expect(news.returned()).toEqual([]);
  });

  it('forgets an answer once it was read, until support writes again', async () => {
    const news = await setup();
    news.read('t1', SUMMARY.updatedAt);
    expect(news.answers()).toEqual([]);

    await news.refresh();
    expect(news.answers()).toEqual([]);

    support.mine.mockResolvedValue([{ ...SUMMARY, updatedAt: '2026-12-11T09:00:00Z' }]);
    await news.refresh();
    expect(news.answers().length).toBe(1);
  });

  it('looks again when another page opens, but not too often', async () => {
    await setup(60_000);
    expect(support.mine).toHaveBeenCalledTimes(1);
    await TestBed.inject(Router).navigateByUrl('/');
    await settle();
    expect(support.mine).toHaveBeenCalledTimes(1);

    TestBed.resetTestingModule();
    support.mine.mockClear();
    await setup(0);
    await TestBed.inject(Router).navigateByUrl('/');
    await settle();
    expect(support.mine).toHaveBeenCalledTimes(2);
  });

  it('keeps what it knows when a service does not answer', async () => {
    const news = await setup();
    support.mine.mockRejectedValue(new Error('down'));
    catalog.listDatasets.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 100 });
    await news.refresh();
    expect(news.answers().length).toBe(1);
    expect(news.returned()).toEqual([]);
  });

  it('drops an answer that belongs to the previous person', async () => {
    let answer: (v: unknown) => void = () => undefined;
    support.mine.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const news = await setup();
    support.mine.mockResolvedValue([]);
    user.set({ id: 'u2' });
    await settle();
    answer([SUMMARY]);
    await settle();
    expect(news.answers()).toEqual([]);
  });
});
