import { BillingAccount, Payment } from '../app/core/billing/billing.models';

/** Sample billing service answers shared by the tests. */
export const ACCOUNT: BillingAccount = {
  status: 'trial',
  trialEndsAt: '2027-01-09T12:00:00Z',
  paidUntil: null,
  activeUntil: '2027-01-09T12:00:00Z',
  creditCents: 120,
  ownsDevice: false,
  prices: {
    deviceCents: 15000,
    monthlyCents: 500,
    trialDays: 30,
    currency: 'USD',
    minimumCents: 0,
    provider: 'Fake',
  },
};

export const PAYMENT: Payment = {
  id: 'pay1',
  kind: 'subscription',
  months: 3,
  priceCents: 1500,
  creditCents: 120,
  amountCents: 1380,
  currency: 'USD',
  status: 'succeeded',
  sponsored: false,
  paidByMe: true,
  failureReason: null,
  createdAt: '2026-12-10T10:00:00Z',
  completedAt: '2026-12-10T10:01:00Z',
};
