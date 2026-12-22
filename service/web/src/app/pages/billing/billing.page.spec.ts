import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { BillingPage, OPEN_CHECKOUT } from './billing.page';
import { BillingApi } from '../../core/billing/billing-api';
import { formatMoney } from '../../core/billing/billing.models';
import { ACCOUNT, PAYMENT } from '../../../testing/billing';
import { translocoTesting } from '../../../testing/i18n';

const usd = (cents: number) => formatMoney(cents, 'USD', 'uk');

describe('BillingPage', () => {
  const api = {
    account: vi.fn(),
    payments: vi.fn(),
    contributions: vi.fn(),
    subscribe: vi.fn(),
    buyDevice: vi.fn(),
  };
  const openCheckout = vi.fn();

  async function setup(account = ACCOUNT, query: Record<string, string> = {}, payment = PAYMENT) {
    Object.values(api).forEach((f) => f.mockReset());
    openCheckout.mockReset();
    api.account.mockResolvedValue(account);
    api.payments.mockResolvedValue([payment]);
    api.contributions.mockResolvedValue([
      {
        datasetId: 'd1',
        kind: 'labeledPhotos',
        count: 120,
        creditCents: 120,
        earnedAt: '2026-12-09T10:00:00Z',
      },
    ]);
    await TestBed.configureTestingModule({
      imports: [BillingPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: BillingApi, useValue: api },
        { provide: OPEN_CHECKOUT, useValue: openCheckout },
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: new BehaviorSubject(convertToParamMap(query)) },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(BillingPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 4; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 0));
    }
    fixture.detectChanges();
  }

  it('shows the trial, the discount, the history and what discounts are made of', async () => {
    const { el } = await setup();

    expect(el.querySelector('.status')?.textContent).toContain('Пробний період до');
    expect(el.querySelector('.credits')?.textContent).toContain(usd(120));
    expect(el.querySelector('table.payments tbody tr')?.textContent).toContain('3 міс.');
    expect(el.querySelector('table.payments tbody tr')?.textContent).toContain(usd(1380));
    expect(el.querySelector('.contributions')?.textContent).toContain('120');
  });

  it('says that the money was returned', async () => {
    const { el } = await setup(ACCOUNT, {}, { ...PAYMENT, status: 'refunded' });

    expect(el.querySelector('table.payments tbody tr')?.textContent).toContain('Гроші повернено');
  });

  it('explains what stops working when the subscription has ended', async () => {
    const { el } = await setup({ ...ACCOUNT, status: 'expired' });
    expect(el.querySelector('.status')?.textContent).toContain('працює з останнім пакетом');
  });

  it('shows the price with the discount and pays through the provider', async () => {
    const { fixture, el } = await setup();
    const months = el.querySelector<HTMLSelectElement>('select#months')!;
    months.value = '3';
    months.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.querySelector('button.pay')?.textContent).toContain(usd(1500 - 120));

    const form = { url: '/billing/test-payment', fields: { order_id: 'pay9' } };
    api.subscribe.mockResolvedValue({
      payment: { ...PAYMENT, id: 'pay9', status: 'pending' },
      checkout: form,
    });
    el.querySelector<HTMLButtonElement>('button.pay')!.click();
    await settle(fixture);

    expect(api.subscribe).toHaveBeenCalledWith({
      months: 3,
      useCredits: true,
      beneficiaryEmail: null,
    });
    expect(openCheckout).toHaveBeenCalledWith(form);
  });

  it('pays for someone else by email and explains an unknown email', async () => {
    const { fixture, el } = await setup();
    const email = el.querySelector<HTMLInputElement>('input#beneficiary')!;
    email.value = ' friend@example.com ';
    email.dispatchEvent(new Event('input'));
    api.subscribe.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { code: 'BeneficiaryNotFound' } }),
    );

    el.querySelector<HTMLButtonElement>('button.pay')!.click();
    await settle(fixture);

    expect(api.subscribe).toHaveBeenCalledWith({
      months: 1,
      useCredits: true,
      beneficiaryEmail: 'friend@example.com',
    });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('немає користувача');
  });

  it('says so when the discount paid for everything', async () => {
    const { fixture, el } = await setup({ ...ACCOUNT, creditCents: 600 });
    api.subscribe.mockResolvedValue({ payment: { ...PAYMENT, amountCents: 0 }, checkout: null });
    api.account.mockResolvedValue({ ...ACCOUNT, status: 'active', creditCents: 100 });

    el.querySelector<HTMLButtonElement>('button.pay')!.click();
    await settle(fixture);

    expect(openCheckout).not.toHaveBeenCalled();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('знижкою');
  });

  it('offers the device until it is bought', async () => {
    const { fixture, el } = await setup();
    api.buyDevice.mockResolvedValue({
      payment: PAYMENT,
      checkout: { url: 'https://pay.test', fields: {} },
    });

    el.querySelector<HTMLButtonElement>('button.buy-device')!.click();
    await settle(fixture);
    expect(openCheckout).toHaveBeenCalled();

    const owned = await (async () => {
      TestBed.resetTestingModule();
      return setup({ ...ACCOUNT, ownsDevice: true });
    })();
    expect(owned.el.querySelector('button.buy-device')).toBeNull();
  });

  it('reports the result after returning from the payment page', async () => {
    const { el } = await setup(ACCOUNT, { paid: 'failure' });
    expect(el.querySelector('[role="status"]')?.textContent).toContain('не пройшла');
  });
});
