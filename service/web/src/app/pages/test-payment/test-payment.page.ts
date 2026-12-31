import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { BillingApi } from '../../core/billing/billing-api';
import { billingErrorKey } from '../../core/billing/billing-errors';

/**
 * Stands in for the payment provider's page in the local cluster (billing's Fake provider):
 * nothing is charged, the tester picks the result (`/billing/test-payment`).
 */
@Component({
  selector: 'app-test-payment-page',
  imports: [MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'testPayment.title' | transloco }}</h1>
    <p>{{ 'testPayment.intro' | transloco }}</p>
    @if (description || amount) {
      <p class="order">
        {{ description }}
        @if (description && amount) {
          ·
        }
        @if (amount) {
          <strong>{{ amount }} {{ currency }}</strong>
        }
      </p>
    }
    @if (error(); as e) {
      <p role="alert" class="error">{{ e | transloco }}</p>
    }
    <div class="actions">
      <button
        mat-flat-button
        type="button"
        class="succeed"
        [disabled]="busy()"
        disabledInteractive
        (click)="report('success')"
      >
        {{ 'testPayment.succeed' | transloco }}
      </button>
      <button
        mat-stroked-button
        type="button"
        class="decline"
        [disabled]="busy()"
        disabledInteractive
        (click)="report('failure')"
      >
        {{ 'testPayment.decline' | transloco }}
      </button>
    </div>
  `,
  styles: `
    .actions {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
    }
    .error {
      color: var(--mat-sys-error, #b3261e);
    }
  `,
})
export class TestPaymentPage {
  private readonly api = inject(BillingApi);
  private readonly router = inject(Router);
  private readonly params = inject(ActivatedRoute).snapshot.queryParamMap;

  protected readonly orderId = this.params.get('order_id') ?? '';
  protected readonly amount = this.params.get('amount') ?? '';
  protected readonly currency = this.params.get('currency') ?? '';
  protected readonly description = this.params.get('description') ?? '';
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async report(status: 'success' | 'failure'): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.reportTestPayment(this.orderId, status);
      await this.router.navigate(['/billing'], { queryParams: { paid: status } });
    } catch (e) {
      this.error.set(billingErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
