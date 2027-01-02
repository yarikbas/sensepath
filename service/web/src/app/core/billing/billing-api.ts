import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  BILLING_API,
  BillingAccount,
  ChangePrices,
  CheckoutResult,
  Contribution,
  Payment,
  Prices,
  Subscribe,
} from './billing.models';

/** Typed client of the billing service (through the gateway). */
@Injectable({ providedIn: 'root' })
export class BillingApi {
  private readonly http = inject(HttpClient);

  prices(): Promise<Prices> {
    return firstValueFrom(this.http.get<Prices>(`${BILLING_API}/prices`));
  }

  /** Admin: from now on for everybody; payments that have begun keep their price. */
  changePrices(body: ChangePrices): Promise<Prices> {
    return firstValueFrom(this.http.put<Prices>(`${BILLING_API}/admin/prices`, body));
  }

  account(): Promise<BillingAccount> {
    return firstValueFrom(this.http.get<BillingAccount>(`${BILLING_API}/account`));
  }

  subscribe(body: Subscribe): Promise<CheckoutResult> {
    return firstValueFrom(this.http.post<CheckoutResult>(`${BILLING_API}/subscription`, body));
  }

  payments(): Promise<Payment[]> {
    return firstValueFrom(this.http.get<Payment[]>(`${BILLING_API}/payments`));
  }

  /** The payer is back from the provider's page: `reference` is what the provider calls the checkout. */
  confirmPayment(reference: string): Promise<Payment> {
    return firstValueFrom(
      this.http.post<Payment>(`${BILLING_API}/payments/confirm`, { reference }),
    );
  }

  /** The payer does not want to pay after all: the discount is free again. The answer tells if the money came anyway. */
  cancelPayment(id: string): Promise<Payment> {
    return firstValueFrom(
      this.http.post<Payment>(`${BILLING_API}/payments/${encodeURIComponent(id)}/cancel`, null),
    );
  }

  contributions(): Promise<Contribution[]> {
    return firstValueFrom(this.http.get<Contribution[]>(`${BILLING_API}/contributions`));
  }

  /** The test payment page reports its result the way a real provider calls back (local cluster only). */
  async reportTestPayment(orderId: string, status: 'success' | 'failure'): Promise<void> {
    const body = new HttpParams().set('order_id', orderId).set('status', status);
    await firstValueFrom(
      this.http.post(`${BILLING_API}/payments/callback`, body.toString(), {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        responseType: 'text',
      }),
    );
  }
}
