import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../../core/auth/auth.service';
import { SupportApi } from '../../core/support/support-api';
import { StaffSupportApi } from '../../core/support/staff-support-api';
import { StaffTicket } from '../../core/support/support.models';
import { translocoTesting } from '../../../testing/i18n';
import { STAFF_ROW, STAFF_TICKET } from '../../../testing/support';
import { Box, LIST_POLL_MS, SupportDeskPage } from './support-desk.page';

@Component({ template: '' })
class Anywhere {}

const row = (id: string, o: Partial<StaffTicket> = {}): StaffTicket => ({
  ...STAFF_ROW,
  ...o,
  ticket: { ...STAFF_ROW.ticket, id, ...o.ticket },
});

describe('SupportDeskPage', () => {
  const staff = {
    waiting: vi.fn(),
    forAdmin: vi.fn(),
    history: vi.fn(),
    quickReplies: vi.fn(),
    person: vi.fn(),
    take: vi.fn(),
  };
  const support = { get: vi.fn(), close: vi.fn() };

  async function setup(box: Box, ticket?: string, rows = [row('t1'), row('t2')]) {
    [...Object.values(staff), ...Object.values(support)].forEach((f) => f.mockReset());
    staff.waiting.mockResolvedValue(rows);
    staff.forAdmin.mockResolvedValue(rows);
    staff.history.mockResolvedValue({ items: rows, total: 60, page: 1, pageSize: 25 });
    staff.quickReplies.mockResolvedValue([]);
    staff.person.mockResolvedValue({ devices: [], configuration: null });
    support.get.mockResolvedValue(STAFF_TICKET);
    staff.take.mockResolvedValue({
      ...STAFF_TICKET,
      staff: { ...STAFF_TICKET.staff!, assigneeId: 's1', mine: true },
    });
    support.close.mockResolvedValue({ ...STAFF_TICKET, status: 'closed' });
    TestBed.configureTestingModule({
      imports: [SupportDeskPage, translocoTesting()],
      providers: [
        provideRouter([{ path: '**', component: Anywhere }]),
        { provide: StaffSupportApi, useValue: staff },
        { provide: SupportApi, useValue: support },
        {
          provide: AuthService,
          useValue: { ...fakeAuth('support'), user: signal({ id: 's1', displayName: 'Марія' }) },
        },
      ],
    });
    const fixture = TestBed.createComponent(SupportDeskPage);
    fixture.componentRef.setInput('box', box);
    fixture.componentRef.setInput('ticket', ticket);
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await fixture.whenStable();
        fixture.detectChanges();
      }
    };
    await settle();
    return { el: fixture.nativeElement as HTMLElement, settle, fixture };
  }

  afterEach(() => vi.useRealTimers());
  beforeEach(() => sessionStorage.clear());

  it('lists what waits, and says what is urgent and who answers', async () => {
    const { el } = await setup('answer', undefined, [
      row('t1', { ticket: { ...STAFF_ROW.ticket, id: 't1', urgent: true } }),
      row('t2', { assigneeId: 's2', assigneeName: 'Марко' }),
      row('t3', { assigneeId: 's1', mine: true }),
    ]);
    const rows = [...el.querySelectorAll('nav a')];
    expect(rows.map((a) => a.getAttribute('href'))).toEqual([
      '/support-queue/answer?ticket=t1',
      '/support-queue/answer?ticket=t2',
      '/support-queue/answer?ticket=t3',
    ]);
    expect(rows[0].textContent).toContain('Терміново');
    expect(rows[1].textContent).toContain('Відповідає: Марко');
    expect(rows[2].textContent).toContain('Моє');
    expect(staff.take).not.toHaveBeenCalled();
  });

  it('says that nobody waits', async () => {
    const { el } = await setup('answer', undefined, []);
    expect(el.querySelector('.empty')?.textContent).toContain('Ніхто не чекає');
  });

  it('asks again every half a minute', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { fixture } = await setup('answer');
    staff.waiting.mockClear();
    vi.advanceTimersByTime(LIST_POLL_MS);
    expect(staff.waiting).toHaveBeenCalledTimes(1);
    fixture.destroy();
    vi.advanceTimersByTime(LIST_POLL_MS);
    expect(staff.waiting).toHaveBeenCalledTimes(1);
  });

  it('stays on the open page of the history when it asks again', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { el, settle } = await setup('history');
    el.querySelector<HTMLButtonElement>('.mat-mdc-paginator-navigation-next')!.click();
    await settle();
    staff.history.mockClear();
    vi.advanceTimersByTime(LIST_POLL_MS);
    expect(staff.history).toHaveBeenCalledWith({ everybody: false, search: '', page: 2 });
  });

  it('searches the history, of the whole team if asked, page by page', async () => {
    const { el, settle } = await setup('history');
    expect(staff.history).toHaveBeenLastCalledWith({ everybody: false, search: '', page: 1 });
    el.querySelector<HTMLInputElement>('.everybody input')!.click();
    await settle();
    expect(staff.history).toHaveBeenLastCalledWith({ everybody: true, search: '', page: 1 });
    el.querySelector<HTMLButtonElement>('.mat-mdc-paginator-navigation-next')!.click();
    await settle();
    expect(staff.history).toHaveBeenLastCalledWith({ everybody: true, search: '', page: 2 });
    el.querySelector<HTMLInputElement>('input[type=search]')!.value = ' заряд ';
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(staff.history).toHaveBeenLastCalledWith({ everybody: true, search: 'заряд', page: 1 });
  });

  it('goes to the next own ticket when one is closed', async () => {
    const { el, settle } = await setup('answer', 't1', [
      row('t1', { mine: true, assigneeId: 's1' }),
      row('t2', { assigneeId: 's2' }),
      row('t3'),
      row('t4', { mine: true, assigneeId: 's1' }),
    ]);
    await TestBed.inject(Router).navigateByUrl('/support-queue/answer?ticket=t1');
    el.querySelector<HTMLButtonElement>('.send-close')!.click();
    await settle();
    expect(support.close).toHaveBeenCalledWith('t1');
    expect(TestBed.inject(Router).url).toBe('/support-queue/answer?ticket=t4');
    expect(el.querySelector('.flash')?.textContent).toBe('Звернення закрито.');
  });

  it('does not have the whole list told again while a ticket is open', async () => {
    const list = async (ticket?: string) =>
      (await setup('answer', ticket, [row('t1')])).el.querySelector('nav.list')!;
    expect((await list()).hasAttribute('data-unsaid')).toBe(false);
    TestBed.resetTestingModule();
    expect((await list('t1')).hasAttribute('data-unsaid')).toBe(true);
  });

  it('leaves a free ticket to whoever opens it', async () => {
    const { el, settle } = await setup('answer', 't1', [row('t1', { mine: true }), row('t2')]);
    await TestBed.inject(Router).navigateByUrl('/support-queue/answer?ticket=t1');
    el.querySelector<HTMLButtonElement>('.send-close')!.click();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/support-queue/answer');
  });

  it('says once that the last ticket is closed and starts from the top of the page', async () => {
    const { el, settle } = await setup('answer', 't1', [row('t1', { mine: true })]);
    document.body.append(el);
    await TestBed.inject(Router).navigateByUrl('/support-queue/answer?ticket=t1');
    el.querySelector<HTMLButtonElement>('.send-close')!.click();
    await settle();
    const statuses = [...el.querySelectorAll('[role=status]')].map((s) => s.textContent?.trim());
    expect(statuses.filter((text) => text === 'Звернення закрито.')).toHaveLength(1);
    expect(document.activeElement).toBe(el.querySelector('h1'));
    el.remove();
  });

  it('shows an admin only what support asked about', async () => {
    const { el } = await setup('admin', 't1');
    expect(staff.forAdmin).toHaveBeenCalled();
    expect(staff.waiting).not.toHaveBeenCalled();
    expect(staff.take).not.toHaveBeenCalled();
    expect(el.querySelector('.note')).not.toBeNull();
  });
});
