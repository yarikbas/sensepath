import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { BillingPage, OPEN_CHECKOUT } from './billing.page';
import { AuthService } from '../../core/auth/auth.service';
import { Role } from '../../core/auth/auth.models';
import { BillingApi } from '../../core/billing/billing-api';
import { Payment, PaymentStatus, Prices, formatMoney } from '../../core/billing/billing.models';
import { ACCOUNT, PAYMENT } from '../../../testing/billing';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';

const usd = (cents: number) => formatMoney(cents, 'USD', 'uk');

describe('BillingPage', () => {
  const api = {
    account: vi.fn(),
    payments: vi.fn(),
    contributions: vi.fn(),
    subscribe: vi.fn(),
    confirmPayment: vi.fn(),
    cancelPayment: vi.fn(),
  };
  const openCheckout = vi.fn();

  async function setup(
    account = ACCOUNT,
    query: Record<string, string> = {},
    payment = PAYMENT,
    confirm: () => Promise<Payment> = () => Promise.reject(new Error('nothing to confirm')),
    mode: Role = 'user',
    cancel: () => Promise<Payment> = () => Promise.reject(new Error('nothing to cancel')),
  ) {
    Object.values(api).forEach((f) => f.mockReset());
    api.cancelPayment.mockImplementation(cancel);
    api.confirmPayment.mockImplementation(confirm);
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
        { provide: AuthService, useValue: fakeAuth(mode) },
        { provide: OPEN_CHECKOUT, useValue: openCheckout },
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: new BehaviorSubject(convertToParamMap(query)) },
        },
      ],
    }).compileComponents();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(BillingPage);
    await settle(fixture);
    return { fixture, navigate, el: fixture.nativeElement as HTMLElement };
  }

  async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 4; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 0));
    }
    fixture.detectChanges();
  }

  it('shows the trial, the discount, and the history', async () => {
    const { el } = await setup();

    expect(el.querySelector('.status')?.textContent).toContain('Пробний період до');
    expect(el.querySelector('.credits')?.textContent).toContain(usd(120));
    expect(el.querySelector('ul.payments li')?.textContent).toContain('3 міс.');
    expect(el.querySelector('ul.payments li')?.textContent).toContain(usd(1380));
  });

  it('shows a helper what the discount is made of', async () => {
    const { el } = await setup(ACCOUNT, {}, PAYMENT, undefined, 'helper');
    expect(el.querySelector('.contributions')?.textContent).toContain('120');
  });

  it.each([
    ['user' as Role, false, 'завантажувати на пристрій конфігурації'],
    ['helper' as Role, true, 'навчати моделі'],
  ])('shows a %s only what they pay for and earn', async (role, earns, intro) => {
    const { el } = await setup(ACCOUNT, {}, PAYMENT, undefined, role);
    expect(el.querySelector('#contributions-heading') !== null).toBe(earns);
    expect(api.contributions).toHaveBeenCalledTimes(earns ? 1 : 0);
    expect(el.textContent).toContain(intro);
  });

  it('cancels an unfinished payment that holds the discount', async () => {
    const pending: Payment = { ...PAYMENT, status: 'pending' };
    const { fixture, el } = await setup({ ...ACCOUNT, creditCents: 0 }, {}, pending);
    expect(el.querySelector('.unfinished')?.textContent).toContain(usd(120));
    const cancelled: Payment = { ...pending, status: 'failed', failureReason: 'cancelled' };
    api.cancelPayment.mockResolvedValue(cancelled);
    api.payments.mockResolvedValue([cancelled]);
    api.account.mockResolvedValue(ACCOUNT);

    el.querySelector<HTMLButtonElement>('.unfinished button')!.click();
    await settle(fixture);

    expect(api.cancelPayment).toHaveBeenCalledWith('pay1');
    expect(el.querySelector('[role=status]')?.textContent).toContain('Оплату скасовано');
    expect(el.querySelector('.unfinished')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.state'));
    expect(el.querySelector('.credits')?.textContent).toContain(usd(120));
    expect(el.querySelector('ul.payments li')?.textContent).toContain('Ви скасували цю оплату.');
  });

  it('closes an unfinished payment before a new one, and stops when it turns out to be paid', async () => {
    const pending: Payment = { ...PAYMENT, status: 'pending' };
    const { fixture, el } = await setup(ACCOUNT, {}, pending);
    api.cancelPayment.mockResolvedValue({ ...pending, status: 'succeeded' });
    api.payments.mockResolvedValue([{ ...pending, status: 'succeeded' }]);
    el.querySelector<HTMLButtonElement>('button.pay')!.click();
    await settle(fixture);
    expect(api.cancelPayment).toHaveBeenCalledWith('pay1');
    expect(api.subscribe).not.toHaveBeenCalled();
    expect(el.querySelector('[role=status]')?.textContent).toContain('Оплата пройшла');
  });

  it('tells an older unfinished payment from the one that has just been paid', async () => {
    const { el } = await setup(ACCOUNT, { paid: 'success' }, { ...PAYMENT, status: 'pending' });
    expect(el.querySelector('[role=status]')?.textContent).toContain('Оплата пройшла');
    expect(el.querySelector('.unfinished')?.textContent).toContain('Є ще одна оплата');
  });

  it('does not offer to cancel what somebody else pays', async () => {
    const { el } = await setup(ACCOUNT, {}, { ...PAYMENT, status: 'pending', paidByMe: false });
    expect(el.querySelector('.unfinished')).toBeNull();
  });

  it.each([
    ['cancelled', 'failed' as PaymentStatus, 'Оплату скасовано'],
    [null, 'succeeded' as PaymentStatus, 'Оплата пройшла'],
  ])('settles the payment left on the page of Stripe (%s)', async (failureReason, status, said) => {
    const answer = { ...PAYMENT, status, failureReason };
    const { el, navigate } = await setup(
      ACCOUNT,
      { paid: 'cancelled', payment: 'pay1' },
      answer,
      undefined,
      'user',
      () => Promise.resolve(answer),
    );

    expect(api.cancelPayment).toHaveBeenCalledWith('pay1');
    expect(el.querySelector('[role=status]')?.textContent).toContain(said);
    expect(navigate).toHaveBeenCalledWith([], { queryParams: {}, replaceUrl: true });
  });

  it('tells why a payment did not go through and how much came back', async () => {
    const failed: Payment = { ...PAYMENT, status: 'failed', failureReason: 'wrongSum' };
    const first = await setup(ACCOUNT, {}, failed);
    expect(first.el.querySelector('ul.payments li')?.textContent).toContain('Надійшла інша сума');
    TestBed.resetTestingModule();

    const { el } = await setup(ACCOUNT, {}, { ...failed, failureReason: 'something new' });
    expect(el.querySelector('ul.payments li')?.textContent).not.toContain('something new');
    TestBed.resetTestingModule();

    const part = await setup(ACCOUNT, {}, { ...PAYMENT, refundedCents: 200 });
    expect(part.el.querySelector('ul.payments li')?.textContent).toContain(usd(200));
  });

  it('says that the money was returned', async () => {
    const { el } = await setup(ACCOUNT, {}, { ...PAYMENT, status: 'refunded' });

    expect(el.querySelector('ul.payments li')?.textContent).toContain('Гроші повернено');
  });

  it('explains what stops working when the subscription has ended', async () => {
    const { el } = await setup({ ...ACCOUNT, status: 'expired' });
    expect(el.querySelector('.status.bad')?.textContent).toContain(
      'змінити щось чи навчити модель не можна',
    );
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
    el.querySelector<HTMLButtonElement>('button.pay[data-voice-confirm]')!.click();
    await settle(fixture);

    expect(api.subscribe).toHaveBeenCalledWith({
      months: 3,
      useCredits: true,
      beneficiaryEmail: null,
      language: 'uk',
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
      language: 'uk',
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

  it('sells no device, but keeps an earlier purchase in the history', async () => {
    const { el } = await setup(ACCOUNT, {}, { ...PAYMENT, kind: 'device', months: 0 });
    expect(el.textContent).not.toContain('Купити пристрій');
    expect(el.querySelector('.payments h3')!.textContent).toContain('Пристрій');
  });

  it('reports the result after returning from the payment page', async () => {
    const { el } = await setup(ACCOUNT, { paid: 'failure' });
    expect(el.querySelector('[role="status"]')?.textContent).toContain('не пройшла');
  });

  it.each<[PaymentStatus, string]>([
    ['succeeded', 'Оплата пройшла'],
    ['failed', 'не пройшла'],
    ['pending', 'ще обробляє'],
  ])('asks for the result when the payer comes back: %s', async (status, text) => {
    const { el, navigate } = await setup(ACCOUNT, { session_id: 'cs_test_1' }, PAYMENT, () =>
      Promise.resolve({ ...PAYMENT, status }),
    );

    expect(api.confirmPayment).toHaveBeenCalledExactlyOnceWith('cs_test_1');
    expect(el.querySelector('[role="status"]')?.textContent).toContain(text);
    expect(api.confirmPayment.mock.invocationCallOrder[0]).toBeLessThan(
      api.account.mock.invocationCallOrder[0],
    );
    // While Stripe is still working, the address keeps the reference: reloading asks again.
    expect(navigate.mock.calls).toEqual(
      status === 'pending' ? [] : [[[], { queryParams: {}, replaceUrl: true }]],
    );
  });

  it('keeps the address when the provider does not answer, so reloading asks again', async () => {
    const { el, navigate } = await setup(ACCOUNT, { session_id: 'cs_test_1' }, PAYMENT, () =>
      Promise.reject(
        new HttpErrorResponse({ status: 503, error: { code: 'PaymentProviderUnavailable' } }),
      ),
    );

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Оновіть сторінку');
    expect(el.querySelector('.status')?.textContent).toContain('Пробний період до');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('says that nothing was charged when the payer turned back', async () => {
    const { el } = await setup(ACCOUNT, { paid: 'cancelled' }, { ...PAYMENT, status: 'pending' });

    expect(el.querySelector('.unfinished')?.textContent).toContain('не завершили');
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(api.cancelPayment).not.toHaveBeenCalled();
  });

  it('tells which card to type only when Stripe is in test mode', async () => {
    const prices: Prices = { ...ACCOUNT.prices, provider: 'Stripe', minimumCents: 50 };
    const stripe = await setup({ ...ACCOUNT, prices });
    expect(stripe.el.querySelector('.test-mode')?.textContent).toContain('4242 4242 4242 4242');

    TestBed.resetTestingModule();
    const fake = await setup();
    expect(fake.el.querySelector('.test-mode')).toBeNull();
  });
});

describe('OPEN_CHECKOUT', () => {
  const assign = vi.fn();
  const navigate = vi.fn();

  function open(url: string, fields: Record<string, string>) {
    TestBed.configureTestingModule({
      providers: [
        { provide: DOCUMENT, useValue: { location: { assign } } },
        { provide: Router, useValue: { navigate } },
      ],
    });
    TestBed.inject(OPEN_CHECKOUT)({ url, fields });
  }

  it('follows a link when the provider needs no form', () => {
    open('https://checkout.stripe.com/c/pay/cs_test_1#open', {});

    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_1#open');
  });

  it('opens our own test page without leaving the site', () => {
    open('/billing/test-payment', { order_id: 'pay9' });

    expect(navigate).toHaveBeenCalledWith(['/billing/test-payment'], {
      queryParams: { order_id: 'pay9' },
    });
  });
});
