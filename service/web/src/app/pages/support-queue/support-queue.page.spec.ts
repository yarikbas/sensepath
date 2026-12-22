import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SupportQueuePage } from './support-queue.page';
import { SupportApi } from '../../core/support/support-api';
import { SUMMARY } from '../../../testing/support';
import { translocoTesting } from '../../../testing/i18n';

describe('SupportQueuePage', () => {
  const api = { queue: vi.fn(), stats: vi.fn() };

  async function setup() {
    Object.values(api).forEach((f) => f.mockReset());
    api.queue.mockResolvedValue([{ ...SUMMARY, status: 'open', lastFromStaff: false }]);
    api.stats.mockResolvedValue({ open: 4, answered: 2, closed: 9, total: 15 });
    await TestBed.configureTestingModule({
      imports: [SupportQueuePage, translocoTesting()],
      providers: [provideRouter([]), { provide: SupportApi, useValue: api }],
    }).compileComponents();
    const fixture = TestBed.createComponent(SupportQueuePage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('starts with tickets waiting for support and shows the counts', async () => {
    const { el } = await setup();
    expect(api.queue).toHaveBeenCalledWith('open');
    expect(el.querySelector('.stats')?.textContent).toContain('4');
    expect(el.querySelector('.stats')?.textContent).toContain('15');
    const row = el.querySelector('table tbody tr')!;
    expect(row.textContent).toContain('Олена');
    expect(row.querySelector('a')?.getAttribute('href')).toBe('/support/t1');
  });

  it('filters by state, or shows all', async () => {
    const { fixture, el } = await setup();
    const select = el.querySelector<HTMLSelectElement>('select#status')!;
    select.value = 'closed';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(api.queue).toHaveBeenLastCalledWith('closed');

    select.value = '';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(api.queue).toHaveBeenLastCalledWith(null);
  });
});
