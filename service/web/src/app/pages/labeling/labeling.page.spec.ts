import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { CheckSummary } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';
import { LabelingPage } from './labeling.page';

describe('LabelingPage', () => {
  async function setup(summary: CheckSummary) {
    TestBed.configureTestingModule({
      imports: [LabelingPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: CatalogApi, useValue: { checkSummary: async () => summary } },
      ],
    });
    const fixture = TestBed.createComponent(LabelingPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('offers two things: to check and to look at the history', async () => {
    const el = await setup({ waiting: 37, ownWaiting: 0, accepted: 5, refused: 2 });
    const ways = [...el.querySelectorAll('a')];
    expect(ways.map((a) => a.getAttribute('href'))).toEqual([
      '/labeling/photo',
      '/labeling/history',
    ]);
    expect(ways[0].textContent).toContain('37');
    expect(ways[1].textContent).toContain('Прийнято: 5, відхилено: 2.');
  });

  it('says that others check the own photos', async () => {
    const el = await setup({ waiting: 0, ownWaiting: 3, accepted: 0, refused: 0 });
    expect(el.querySelector('.begin')).toBeNull();
    const text = el.querySelector('.done')!.textContent;
    expect(text).toContain('Чекають лише ваші фото: 3');
  });

  it('is calm and offers no button when nothing waits', async () => {
    const el = await setup({ waiting: 0, ownWaiting: 0, accepted: 0, refused: 0 });
    expect(el.querySelector('.begin')).toBeNull();
    expect(el.querySelector('.done h2')!.textContent).toContain('Усе перевірено');
  });

  it('asks again while nothing waits, and stops once there is something to check', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const nothing = { waiting: 0, ownWaiting: 0, accepted: 0, refused: 0 };
      const checkSummary = vi
        .fn<() => Promise<CheckSummary>>()
        .mockResolvedValueOnce(nothing)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ ...nothing, waiting: 2 });
      TestBed.configureTestingModule({
        imports: [LabelingPage, translocoTesting()],
        providers: [provideRouter([]), { provide: CatalogApi, useValue: { checkSummary } }],
      });
      const fixture = TestBed.createComponent(LabelingPage);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.begin')).toBeNull();

      await vi.advanceTimersByTimeAsync(30_000);
      await fixture.whenStable();
      expect(el.querySelector('[role=alert]')).toBeNull();

      await vi.advanceTimersByTimeAsync(30_000);
      await fixture.whenStable();
      expect(el.querySelector('.begin')!.textContent).toContain('2');

      await vi.advanceTimersByTimeAsync(90_000);
      expect(checkSummary).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
