import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { DatasetsPage } from './dataset-list.page';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { DatasetPage } from '../../core/catalog/catalog.models';
import { fakeAuth } from '../../../testing/auth';
import { Role } from '../../core/auth/auth.models';
import { translocoTesting } from '../../../testing/i18n';
import { later } from '../../../testing/later';

const twoDatasets: DatasetPage = {
  items: [
    { id: 'd1', name: 'Кухня', status: 'Draft', classCount: 3, updatedAt: '2026-12-01T10:00:00Z' },
    { id: 'd2', name: 'Гроші', status: 'Ready', classCount: 7, updatedAt: '2026-11-30T10:00:00Z' },
  ],
  total: 2,
  page: 1,
  pageSize: 20,
};

describe('DatasetsPage', () => {
  const api = { listDatasets: vi.fn() };

  async function setup(
    query: Record<string, string> = {},
    result: Promise<DatasetPage> = Promise.resolve(twoDatasets),
    mode: Role = 'helper',
  ) {
    api.listDatasets.mockReset().mockReturnValue(result);
    await TestBed.configureTestingModule({
      imports: [DatasetsPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: CatalogApi, useValue: api },
        { provide: AuthService, useValue: fakeAuth(mode) },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
        },
      ],
    }).compileComponents();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(DatasetsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, router };
  }

  it('shows the newest datasets first with translated statuses and a spoken summary', async () => {
    const { el } = await setup();
    expect(api.listDatasets).toHaveBeenCalledWith({
      kind: 'training',
      sort: '-updatedAt',
      page: 1,
      pageSize: 20,
    });
    const rows = el.querySelectorAll('a.set');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Кухня');
    expect(rows[0].textContent).toContain('Збираєте фото');
    expect(rows[1].textContent).toContain('Готовий');
    expect(rows[0].getAttribute('href')).toBe('/datasets/d1');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Знайдено датасетів: 2');
  });

  it('says which dataset came back from the check', async () => {
    const [first] = twoDatasets.items;
    const page = { ...twoDatasets, items: [{ ...first, returned: true }] };
    const { el } = await setup({}, Promise.resolve(page as DatasetPage));
    expect(el.querySelector('a.set')!.textContent).toContain('Треба виправити');
  });

  it('restores search, filter, sorting and page from the address bar', async () => {
    await setup({ search: 'кух', status: 'Ready', sort: 'name', page: '2' });
    expect(api.listDatasets).toHaveBeenCalledWith({
      kind: 'training',
      search: 'кух',
      status: 'Ready',
      sort: 'name',
      page: 2,
      pageSize: 20,
    });
  });

  it('searches from the first page and keeps the filters in the address bar', async () => {
    const { fixture, el, router } = await setup({ page: '3' });
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = 'гроші';
    input.dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(api.listDatasets).toHaveBeenLastCalledWith({
      kind: 'training',
      search: 'гроші',
      sort: '-updatedAt',
      page: 1,
      pageSize: 20,
    });
    expect(router.navigate).toHaveBeenLastCalledWith([], {
      queryParams: { search: 'гроші', status: null, sort: null, page: null },
      replaceUrl: true,
    });
  });

  it('shows the answer to the last question, also when an earlier one comes later', async () => {
    const { fixture, el } = await setup();
    const slow = later<DatasetPage>();
    const [kitchen, money] = twoDatasets.items;
    api.listDatasets
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce({ ...twoDatasets, items: [money], total: 1 });
    const search = async (text: string) => {
      const input = el.querySelector<HTMLInputElement>('input[type="search"]')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
    };

    await search('кухня');
    await search('гроші');
    slow.resolve({ ...twoDatasets, items: [kitchen], total: 1 });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('a.set')!.textContent).toContain('Гроші');
  });

  it('filters by status as soon as it is chosen', async () => {
    const { fixture, el } = await setup();
    const select = el.querySelector<HTMLSelectElement>('select')!;
    select.value = 'Labeling';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(api.listDatasets).toHaveBeenLastCalledWith({
      kind: 'training',
      status: 'Labeling',
      sort: '-updatedAt',
      page: 1,
      pageSize: 20,
    });
  });

  it('goes to the last page there is when this one has become empty', async () => {
    const first = later<DatasetPage>();
    const { fixture, el, router } = await setup({ page: '3' }, first.promise);
    api.listDatasets.mockResolvedValue({ ...twoDatasets, total: 40, page: 2 });
    first.resolve({ items: [], total: 40, page: 3, pageSize: 20 });
    await fixture.whenStable();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.listDatasets).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    expect(router.navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: expect.objectContaining({ page: 2 }) }),
    );
    expect(el.querySelector('.empty')).toBeNull();
  });

  it('explains when there is nothing yet', async () => {
    const { el } = await setup({}, Promise.resolve({ items: [], total: 0, page: 1, pageSize: 20 }));
    expect(el.textContent).toContain('Тут будуть ваші датасети');
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('.empty a')!.getAttribute('href')).toBe('/datasets/new');
  });

  it('reports a failure as an alert', async () => {
    const { el } = await setup({}, Promise.reject(new HttpErrorResponse({ status: 503 })));
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('тимчасово недоступний');
  });
});
