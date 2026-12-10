import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ReviewListPage } from './review-list.page';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { DatasetSummary } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';

describe('ReviewListPage', () => {
  const api = { reviewQueue: vi.fn() };

  async function setup(queue: DatasetSummary[]) {
    api.reviewQueue.mockReset().mockResolvedValue(queue);
    await TestBed.configureTestingModule({
      imports: [ReviewListPage, translocoTesting()],
      providers: [provideRouter([]), { provide: CatalogApi, useValue: api }],
    }).compileComponents();
    const fixture = TestBed.createComponent(ReviewListPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists the datasets waiting for review, each linking to its review', async () => {
    const el = await setup([
      {
        id: 'd1',
        name: 'Кухня',
        status: 'InReview',
        classCount: 2,
        updatedAt: '2026-12-10T10:00:00Z',
      },
    ]);

    const link = el.querySelector<HTMLAnchorElement>('main a, a.review-item, li a')!;
    expect(link.textContent).toContain('Кухня');
    expect(link.getAttribute('href')).toBe('/review/d1');
  });

  it('says when nothing waits', async () => {
    const el = await setup([]);

    expect(el.textContent).toContain('Нічого не чекає на перевірку');
  });
});
