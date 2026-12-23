import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AdminPage } from './admin.page';
import { AdminApi } from '../../core/admin/admin-api';
import { formatMoney } from '../../core/billing/billing.models';
import { STATS } from '../../../testing/admin';
import { translocoTesting } from '../../../testing/i18n';

describe('AdminPage', () => {
  const api = { stats: vi.fn() };

  async function setup() {
    api.stats.mockReset();
    api.stats.mockResolvedValue(STATS);
    await TestBed.configureTestingModule({
      imports: [AdminPage, translocoTesting()],
      providers: [provideRouter([]), { provide: AdminApi, useValue: api }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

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
