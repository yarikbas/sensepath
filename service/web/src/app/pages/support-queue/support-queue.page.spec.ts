import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { StaffSupportApi } from '../../core/support/staff-support-api';
import { translocoTesting } from '../../../testing/i18n';
import { SupportQueuePage } from './support-queue.page';

const STATS = {
  open: 4,
  answered: 2,
  closed: 9,
  total: 15,
  urgent: 1,
  waitingForAdmin: 0,
  helped: 5,
  notHelped: 1,
};

describe('SupportQueuePage', () => {
  async function setup(stats: () => Promise<unknown>) {
    TestBed.configureTestingModule({
      imports: [SupportQueuePage, translocoTesting()],
      providers: [provideRouter([]), { provide: StaffSupportApi, useValue: { stats } }],
    });
    const fixture = TestBed.createComponent(SupportQueuePage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('offers two things: to answer and to look at the history', async () => {
    const ways = [...(await setup(async () => STATS)).querySelectorAll('a')];
    expect(ways.map((a) => a.getAttribute('href'))).toEqual([
      '/support-queue/answer',
      '/support-queue/history',
    ]);
    expect(ways[0].textContent).toContain('Чекають на відповідь: 4.');
    expect(ways[0].textContent).toContain('Термінових: 1.');
    expect(ways[1].textContent).toContain('Відповідь допомогла: 5 із 6.');
  });

  it('says that nobody waits', async () => {
    const el = await setup(async () => ({ ...STATS, open: 0, urgent: 0 }));
    expect(el.querySelector('.begin')!.textContent).toContain('ніхто не чекає');
  });

  it('works without the numbers', async () => {
    const el = await setup(() => Promise.reject(new Error('down')));
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    expect(el.querySelectorAll('.ways a')).toHaveLength(2);
  });
});
