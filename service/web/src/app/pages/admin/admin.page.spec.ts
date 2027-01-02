import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AdminApi } from '../../core/admin/admin-api';
import { AdminAction, AdminStats } from '../../core/admin/admin.models';
import { STATS } from '../../../testing/admin';
import { translocoTesting } from '../../../testing/i18n';
import { AdminPage } from './admin.page';

const act = (kind: AdminAction['kind'], subject: string, details: string | null = null) => ({
  at: '2026-12-10T10:00:00Z',
  adminId: 'u2',
  kind,
  subject,
  details,
});

describe('AdminPage', () => {
  const api = { stats: vi.fn(), journal: vi.fn(), names: vi.fn() };

  async function setup(
    stats: AdminStats | HttpErrorResponse = STATS,
    journal: AdminAction[] | HttpErrorResponse = [],
    next: string | null = null,
  ) {
    api.stats.mockReset().mockImplementation(async () => {
      if (stats instanceof HttpErrorResponse) throw stats;
      return stats;
    });
    api.journal.mockReset().mockImplementation(async () => {
      if (journal instanceof HttpErrorResponse) throw journal;
      return { actions: journal, next };
    });
    api.names.mockReset().mockResolvedValue({ u2: 'Адмін' });
    TestBed.configureTestingModule({
      imports: [AdminPage, translocoTesting()],
      providers: [provideRouter([]), { provide: AdminApi, useValue: api }],
    });
    const fixture = TestBed.createComponent(AdminPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('says that nothing waits, and shows the main numbers with the last 30 days', async () => {
    const { el } = await setup();
    expect(el.querySelector('.calm')!.textContent).toContain('Нічого не чекає');
    const people = el.querySelector('[data-number=people]')!.textContent!;
    expect(people).toContain('12');
    expect(people).toContain('нових за 30 днів: 4');
    expect(el.querySelector('[data-number=paying]')!.textContent).toContain('15,00');
    // A service that does not answer is named, not shown as zero.
    expect(el.querySelector('[data-number=photos]')).toBeNull();
    expect(el.querySelector('.unavailable')!.textContent).toContain('Датасети');
  });

  it('leads to what waits for the admin', async () => {
    const { identity } = STATS.services;
    const { el } = await setup({
      ...STATS,
      services: {
        ...STATS.services,
        identity: { ...identity!, counters: { ...identity!.counters, annotatorRequests: 2 } },
        support: { counters: { open: 9, waitingForAdmin: 5, failedEvents: 1 }, daily: {} },
        catalog: { counters: { failedEvents: 2 }, daily: {} },
      },
    });
    const waiting = [...el.querySelectorAll('.waiting a')];
    expect(waiting.map((a) => a.getAttribute('href'))).toEqual([
      '/admin/users?requests=true',
      '/admin/support',
      '/admin/statistics',
    ]);
    expect(waiting[0].textContent).toContain('2');
    expect(waiting[1].textContent).toContain('5');
    expect(waiting[2].textContent).toContain('Збої обміну між сервісами');
    expect(waiting[2].textContent).toContain('3');
  });

  it('tells in words who changed what', async () => {
    const { el } = await setup(STATS, [
      act('rolesChanged', 'olena@example.com', '+annotator -user'),
      act('modelTakenDown', 'Дім', 'Плутає речі'),
      act('pricesChanged', 'USD', '500 30 750 14'),
      { ...act('blocked', 'x@example.com'), adminId: 'gone' },
    ]);
    const rows = [...el.querySelectorAll('.journal li')].map((r) => r.textContent!);
    expect(rows[0]).toContain('Адмін');
    expect(rows[0]).toContain('додано «Розмітник», забрано «Користувач пристрою»');
    expect(rows[1]).toContain('Причина: Плутає речі');
    expect(rows[2]).toContain('7,50');
    expect(rows[2]).toContain('пробний період був 30 дн., став 14 дн.');
    expect(rows[3]).toContain('Адміністратор · заблоковано x@example.com');
    expect(api.names).toHaveBeenCalledWith(['u2', 'gone']);
  });

  it('shows a few actions, and more on request', async () => {
    const { fixture, el } = await setup(
      STATS,
      Array.from({ length: 12 }, (_, i) => act('blocked', `${i}@example.com`)),
    );
    expect(el.querySelectorAll('.journal li').length).toBe(8);
    el.querySelector<HTMLButtonElement>('button.more')!.click();
    await fixture.whenStable();
    expect(el.querySelectorAll('.journal li').length).toBe(12);
    expect(el.querySelector('button.more')).toBeNull();
  });

  it('asks for older actions when those it knows run out', async () => {
    const { fixture, el } = await setup(
      STATS,
      Array.from({ length: 10 }, (_, i) => act('blocked', `${i}@example.com`)),
      '2026-12-10T09:00:00Z',
    );
    const more = async () => {
      el.querySelector<HTMLButtonElement>('button.more')!.click();
      await fixture.whenStable();
    };
    api.journal.mockRejectedValueOnce(new HttpErrorResponse({ status: 503 }));
    await more();
    expect(el.querySelectorAll('.journal li').length).toBe(10);
    expect(el.querySelector('[role=alert]')!.textContent).toContain('давніші дії');

    api.journal.mockResolvedValueOnce({
      actions: [{ ...act('unblocked', 'old@example.com'), adminId: 'u3' }],
      next: null,
    });
    api.names.mockResolvedValue({ u3: 'Друга адміністраторка' });
    await more();
    expect(api.journal).toHaveBeenLastCalledWith('2026-12-10T09:00:00Z');
    const rows = [...el.querySelectorAll('.journal li')].map((r) => r.textContent!);
    expect(rows.length).toBe(11);
    expect(rows[0]).toContain('Адмін');
    expect(rows[10]).toContain('Друга адміністраторка');
    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(el.querySelector('button.more')).toBeNull();
  });

  it('shows one half when the other does not answer', async () => {
    const down = new HttpErrorResponse({ status: 400 });
    const { el } = await setup(STATS, down);
    expect(el.querySelector('[data-number=people]')).not.toBeNull();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('дії адміністраторів');
  });
});
