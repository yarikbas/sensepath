import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { CheckedPhoto } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';
import { CheckHistoryPage } from './check-history.page';

const PHOTO: CheckedPhoto = {
  id: 'p1',
  thumbnailUrl: 'http://storage/p1.thumb',
  classes: ['Парасоля'],
  check: 'Accepted',
  refusal: null,
  refusalNote: null,
  checkedAt: '2026-12-20T10:00:00Z',
  canChange: true,
};

describe('CheckHistoryPage', () => {
  const api = { checkHistory: vi.fn() };

  async function setup(items: CheckedPhoto[], total = items.length) {
    api.checkHistory.mockReset().mockResolvedValue({ items, total, page: 1, pageSize: 24 });
    TestBed.configureTestingModule({
      imports: [CheckHistoryPage, translocoTesting()],
      providers: [provideRouter([]), { provide: CatalogApi, useValue: api }],
    });
    const fixture = TestBed.createComponent(CheckHistoryPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the decisions with the reasons, and which can still be corrected', async () => {
    const { el } = await setup([
      PHOTO,
      { ...PHOTO, id: 'p2', check: 'Refused', refusal: 'Unclear', canChange: false },
      { ...PHOTO, id: 'p3', check: 'Refused', refusal: 'Other', refusalNote: 'Це чохол' },
    ]);
    const [first, second, third] = [...el.querySelectorAll('li')];
    expect(first.textContent).toContain('Прийнято');
    expect(first.querySelector('a')!.getAttribute('href')).toBe('/labeling/history/p1');
    expect(second.textContent).toContain('Розмито або темно');
    expect(second.querySelector('a')).toBeNull();
    expect(third.textContent).toContain('Це чохол');
  });

  it('does not show again a photo that nobody has to see', async () => {
    const { el } = await setup([
      { ...PHOTO, thumbnailUrl: null, check: 'Refused', refusal: 'Unsuitable' },
    ]);
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('.hidden-photo')).not.toBeNull();
  });

  it('turns the pages', async () => {
    const { fixture, el } = await setup([PHOTO], 60);
    el.querySelector<HTMLButtonElement>('.mat-mdc-paginator-navigation-next')!.click();
    await fixture.whenStable();
    expect(api.checkHistory).toHaveBeenLastCalledWith(2);
  });

  it('offers to begin when there is nothing', async () => {
    const { el } = await setup([]);
    expect(el.querySelector('.empty a')!.getAttribute('href')).toBe('/labeling/photo');
  });
});
