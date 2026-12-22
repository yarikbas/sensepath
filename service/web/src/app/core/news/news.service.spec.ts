import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { NEWS_GAP_MS, News } from './news.service';
import { AuthService } from '../auth/auth.service';
import { CatalogApi } from '../catalog/catalog-api';
import { SupportApi } from '../support/support-api';
import { fakeAuth } from '../../../testing/auth';
import { SUMMARY } from '../../../testing/support';

describe('News', () => {
  const support = { mine: vi.fn() };
  const catalog = { listDatasets: vi.fn() };
  const auth = fakeAuth('user', 'helper');
  const user = signal<{ id: string } | null>(null);
  const dataset = { id: 'd1', name: 'Кухня', status: 'Labeling', classCount: 1, updatedAt: '' };

  async function setup(gap = 0) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user, hasAnyRole: auth.hasAnyRole } },
        { provide: SupportApi, useValue: support },
        { provide: CatalogApi, useValue: catalog },
        { provide: NEWS_GAP_MS, useValue: gap },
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
    auth.roles.set(['user', 'helper']);
    user.set({ id: 'u1' });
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

  it('asks only the services the person uses', async () => {
    auth.roles.set(['user']);
    await setup();
    expect(support.mine).toHaveBeenCalled();
    expect(catalog.listDatasets).not.toHaveBeenCalled();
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
