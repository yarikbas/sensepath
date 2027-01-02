/** Mirrors the billing service API (`service/billing/src/SensePath.Billing.Api/Endpoints`). */

export const BILLING_API = '/api/billing';

export type SubscriptionStatus = 'trial' | 'active' | 'expired';

export interface Prices {
  monthlyCents: number;
  trialDays: number;
  currency: string;
  /** A discount never leaves less than this to pay (0: no limit). */
  minimumCents: number;
  /** Who takes the money. Stripe runs in test mode only. */
  provider: 'Fake' | 'Stripe' | 'LiqPay';
}

export type ChangePrices = Pick<Prices, 'monthlyCents' | 'trialDays'>;

export interface BillingAccount {
  status: SubscriptionStatus;
  trialEndsAt: string;
  paidUntil: string | null;
  activeUntil: string;
  creditCents: number;
  prices: Prices;
}

export interface Subscribe {
  months: number;
  useCredits: boolean;
  /** Pay for someone else; null pays for yourself. */
  beneficiaryEmail: string | null;
  /** Of the words on the payment page. */
  language: string;
}

export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'refunded';

/** Why a payment did not go through. The service may learn new words before the site does. */
export const PAYMENT_FAILURES = [
  'declined',
  'wrongSum',
  'pageFailed',
  'notPaid',
  'cancelled',
] as const;

export interface Payment {
  id: string;
  /** The device was sold on the site before 2027. */
  kind: 'device' | 'subscription';
  months: number;
  priceCents: number;
  creditCents: number;
  amountCents: number;
  currency: string;
  status: PaymentStatus;
  sponsored: boolean;
  paidByMe: boolean;
  /** One of `PAYMENT_FAILURES`. */
  failureReason: string | null;
  /** What the payer got back so far. */
  refundedCents: number;
  createdAt: string;
  completedAt: string | null;
}

/** Where the browser goes to pay: a form to post, or a plain link when there are no fields. */
export interface CheckoutForm {
  url: string;
  fields: Record<string, string>;
}

export interface CheckoutResult {
  payment: Payment;
  /** Null when credits covered the whole price (already paid). */
  checkout: CheckoutForm | null;
}

export interface Contribution {
  datasetId: string;
  kind: 'labeledPhotos' | 'verifiedBoxes';
  count: number;
  creditCents: number;
  earnedAt: string;
}

export const MONTH_CHOICES = [1, 3, 6, 12] as const;

/** What a subscription would cost now, credits applied (the service computes the same). */
export function subscriptionCost(
  months: number,
  prices: Prices,
  creditCents: number,
  useCredits: boolean,
): { price: number; credits: number; amount: number } {
  const price = months * prices.monthlyCents;
  let credits = useCredits ? Math.min(creditCents, price) : 0;
  const rest = price - credits;
  if (rest > 0 && rest < prices.minimumCents) {
    credits = Math.max(0, price - prices.minimumCents);
  }
  return { price, credits, amount: price - credits };
}

/** What a person typed as a sum ("5", "5,5", "5.50") in cents, or null. */
export function parseMoney(text: string): number | null {
  const found = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  return found ? Number(found[1]) * 100 + Number((found[2] ?? '').padEnd(2, '0')) : null;
}

/** Money in the page language, e.g. "5,00 USD" in Ukrainian. */
export function formatMoney(cents: number, currency: string, lang: string): string {
  return new Intl.NumberFormat(lang, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
  }).format(cents / 100);
}
