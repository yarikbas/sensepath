import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BillingApi } from './billing-api';
import { billingErrorKey } from './billing-errors';
import { formatMoney, subscriptionCost } from './billing.models';
import { ACCOUNT, PAYMENT } from '../../../testing/billing';

describe('BillingApi', () => {
  let api: BillingApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(BillingApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads the account and starts a checkout', async () => {
    const account = api.account();
    http.expectOne('/api/billing/account').flush(ACCOUNT);
    expect(await account).toEqual(ACCOUNT);

    const body = { months: 3, useCredits: true, beneficiaryEmail: null, language: 'uk' };
    const started = api.subscribe(body);
    const req = http.expectOne('/api/billing/subscription');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(body);
    req.flush({ payment: PAYMENT, checkout: null });
    expect((await started).payment.id).toBe('pay1');
  });

  it('cancels a payment that was not finished', async () => {
    const cancelled = api.cancelPayment('pay1');
    const req = http.expectOne('/api/billing/payments/pay1/cancel');
    expect(req.request.method).toBe('POST');
    req.flush({ ...PAYMENT, status: 'failed' });
    expect((await cancelled).status).toBe('failed');
  });

  it('asks for the result of a checkout the payer has come back from', async () => {
    const paid = api.confirmPayment('cs_test_1');
    const req = http.expectOne('/api/billing/payments/confirm');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ reference: 'cs_test_1' });
    req.flush(PAYMENT);
    expect((await paid).status).toBe('succeeded');
  });

  it('reports a test payment as a form, like a provider callback', async () => {
    const done = api.reportTestPayment('pay9', 'success');
    const req = http.expectOne('/api/billing/payments/callback');
    expect(req.request.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
    expect(req.request.body).toBe('order_id=pay9&status=success');
    req.flush('');
    await done;
  });
});

describe('billing helpers', () => {
  it('applies the discount up to the whole price', () => {
    expect(subscriptionCost(1, ACCOUNT.prices, 120, true)).toEqual({
      price: 500,
      credits: 120,
      amount: 380,
    });
    expect(subscriptionCost(1, ACCOUNT.prices, 900, true).amount).toBe(0);
    expect(subscriptionCost(3, ACCOUNT.prices, 120, false).amount).toBe(1500);
  });

  it('leaves nothing to pay or enough for the provider', () => {
    const prices = { ...ACCOUNT.prices, minimumCents: 50 };

    expect(subscriptionCost(1, prices, 120, true).amount).toBe(380);
    expect(subscriptionCost(1, prices, 480, true)).toEqual({
      price: 500,
      credits: 450,
      amount: 50,
    });
    expect(subscriptionCost(1, prices, 500, true).amount).toBe(0);
    expect(subscriptionCost(1, { ...prices, minimumCents: 600 }, 480, true).credits).toBe(0);
  });

  it('formats money in the page language', () => {
    expect(formatMoney(1380, 'USD', 'en')).toMatch(/^USD\s13\.80$/);
  });

  it('maps errors and recognises an ended subscription', () => {
    const problem = (status: number, code?: string) =>
      new HttpErrorResponse({ status, error: code ? { code } : null });
    expect(billingErrorKey(problem(429, 'x'))).toBe('billingErrors.TooManyAttempts');
    expect(billingErrorKey(problem(400, 'BeneficiaryNotFound'))).toBe(
      'billingErrors.BeneficiaryNotFound',
    );
    expect(billingErrorKey(problem(503, 'PaymentProviderUnavailable'))).toBe(
      'billingErrors.PaymentProviderUnavailable',
    );
    expect(billingErrorKey(problem(422))).toBe('billingErrors.Unknown');
  });
});
