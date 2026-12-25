import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AdminPage } from './admin.page';
import { AdminApi } from '../../core/admin/admin-api';
import { formatMoney } from '../../core/billing/billing.models';
import { SAVE_FILE } from '../../core/ui/save-file';
import { STATS } from '../../../testing/admin';
import { translocoTesting } from '../../../testing/i18n';

describe('AdminPage', () => {
  const api = { stats: vi.fn() };
  const save = vi.fn();

  async function setup() {
    vi.useFakeTimers({ now: new Date('2026-12-10T12:00:00Z'), toFake: ['Date'] });
    api.stats.mockReset();
    save.mockReset();
    api.stats.mockResolvedValue(STATS);
    await TestBed.configureTestingModule({
      imports: [AdminPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AdminApi, useValue: api },
        { provide: SAVE_FILE, useValue: save },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPage);
    await fixture.whenStable();
    fixture.detectChanges();
    show = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return fixture.nativeElement as HTMLElement;
  }

  let show: () => Promise<void>;
  afterEach(() => vi.useRealTimers());

  async function choose(el: HTMLElement, choice: string, dates: Record<string, string> = {}) {
    const select = el.querySelector<HTMLSelectElement>('select[name=period]')!;
    select.value = choice;
    select.dispatchEvent(new Event('change'));
    await show();
    for (const [name, value] of Object.entries(dates)) {
      const input = el.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await show();
  }

  it('begins with the last thirty days and says so', async () => {
    const el = await setup();
    expect(api.stats).toHaveBeenCalledExactlyOnceWith({ from: '2026-11-11', to: '2026-12-10' });
    const shown = el.querySelector('.shown')?.textContent;
    expect(shown).toContain('11 листопада 2026');
    expect(shown).toContain('10 грудня 2026');
  });

  it('shows another period, ready-made or with own dates', async () => {
    const el = await setup();
    await choose(el, 'lastMonth');
    expect(api.stats).toHaveBeenLastCalledWith({ from: '2026-11-01', to: '2026-11-30' });
    await choose(el, 'own', { from: '2026-12-01', to: '2026-12-05' });
    expect(api.stats).toHaveBeenLastCalledWith({ from: '2026-12-01', to: '2026-12-05' });
    expect(el.querySelector('.shown')?.textContent).toContain('5 грудня 2026');
  });

  it('explains dates that make no period and keeps what was shown', async () => {
    const el = await setup();
    await choose(el, 'own', { from: '2026-12-05', to: '2026-12-01' });
    expect(api.stats).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[role=alert]')?.textContent).toContain('366');
    expect(el.querySelector('.shown')?.textContent).toContain('10 грудня 2026');
  });

  it('saves what is shown as a table', async () => {
    const el = await setup();
    el.querySelector<HTMLButtonElement>('button.download')!.click();
    const [file, name] = save.mock.calls[0] as [Blob, string];
    expect(name).toBe('sensepath-2026-11-11-2026-12-10.csv');
    const rows = (await file.text()).split('\r\n');
    expect(rows[0]).toContain('День;Реєстрації;"Дохід, USD"');
    expect(rows).toHaveLength(33);
    expect(rows[30]).toBe('2026-12-10;3;10,00');
    expect(rows[31]).toBe('Разом;4;15,00');
  });

  it('keeps the numbers when the next period cannot be loaded', async () => {
    const el = await setup();
    api.stats.mockRejectedValueOnce(new Error('500'));
    await choose(el, 'year');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Не вдалося');
    expect(el.querySelector('.shown')?.textContent).toContain('11 листопада 2026');
  });

  it('shows each service with its named counters, money as money', async () => {
    const el = await setup();
    const identity = el.querySelector('section.identity')!;
    expect(identity.querySelector('h2')?.textContent).toContain('Користувачі');
    expect(identity.querySelector('dl')?.textContent).toContain('Усього користувачів');
    expect(identity.querySelector('dl')?.textContent).toContain('12');
    expect(el.querySelector('section.billing dl')?.textContent).toContain(
      formatMoney(1500, 'USD', 'uk'),
    );
  });

  it('names the services that did not answer', async () => {
    const el = await setup();
    expect(el.querySelector('.unavailable')?.textContent).toContain('Датасети');
    expect(el.querySelector('section.catalog')).toBeNull();
  });

  it('draws a bar per day with a spoken summary', async () => {
    const el = await setup();
    const chart = el.querySelector('section.identity svg')!;
    expect(chart.querySelectorAll('rect.bar').length).toBe(30);
    const label = chart.getAttribute('aria-label')!;
    expect(label).toContain('Реєстрації');
    expect(label).toContain('4');
    expect(label).toContain('3');
  });

  it('links to the users and to the prices', async () => {
    const el = await setup();
    expect(el.querySelector('a.users')?.getAttribute('href')).toBe('/admin/users');
    expect(el.querySelector('a.prices')?.getAttribute('href')).toBe('/admin/prices');
  });
});
