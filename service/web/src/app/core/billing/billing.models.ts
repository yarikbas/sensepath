/** Mirrors the billing service API (`service/billing/src/SensePath.Billing.Api/Endpoints`). */

export const BILLING_API = '/api/billing';

export type SubscriptionStatus = 'trial' | 'active' | 'expired';

export interface Prices {
  deviceCents: number;
  monthlyCents: number;
  trialDays: number;
  currency: string;
}

export interface BillingAccount {
  status: SubscriptionStatus;
  trialEndsAt: string;
  paidUntil: string | null;
  activeUntil: string;
  creditCents: number;
  ownsDevice: boolean;
  prices: Prices;
}

export interface Subscribe {
  months: number;
  useCredits: boolean;
  /** Pay for someone else; null pays for yourself. */
  beneficiaryEmail: string | null;
}

export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'refunded';

export interface Payment {
  id: string;
  kind: 'device' | 'subscription';
  months: number;
  priceCents: number;
  creditCents: number;
  amountCents: number;
  currency: string;
  status: PaymentStatus;
  sponsored: boolean;
  paidByMe: boolean;
  failureReason: string | null;
  createdAt: string;
  completedAt: string | null;
}

/** A form the browser posts to the payment provider. */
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
  const credits = useCredits ? Math.min(creditCents, price) : 0;
  return { price, credits, amount: price - credits };
}

/** Money in the page language, e.g. "5,00 USD" in Ukrainian. */
export function formatMoney(cents: number, currency: string, lang: string): string {
  return new Intl.NumberFormat(lang, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
  }).format(cents / 100);
}
